package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A New player add whose email is a registered player's tells them the club added them, with the notice a Player lookup add sends
// (createClubPlayer and notifySavedPlayer). Ben is registered (an account, so an inbox) and Other Club has not saved him; Eve is
// unclaimed.

const anBenEmail = "ben@example.test"

type anRoute struct {
	name string
	ok   int
	// request is Other Club's Queue Master's add; the same op is the same operation id.
	request func(op int, add map[string]any) writetest.Request
}

// anRoutes are the three routes that create a New player.
func anRoutes(e *writetest.Env, t *testing.T) []anRoute {
	return []anRoute{
		{"saved players", http.StatusCreated, func(op int, add map[string]any) writetest.Request {
			body := map[string]any{"operationId": fmt.Sprintf("b3000000-0000-4000-8000-%012d", op)}
			maps.Copy(body, add)
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			return writetest.Request{Method: "POST", Path: "/api/club/players", App: "club", Bearer: e.ClubPass(t, osOtherSubject), Body: string(raw)}
		}},
		{"single roster add", http.StatusCreated, func(op int, add map[string]any) writetest.Request { return osAdd(e, t, op, add) }},
		{"roster batch", http.StatusOK, func(op int, add map[string]any) writetest.Request {
			return ufBatchOf(e, t, osOtherSubject, osSession9, op, add)
		}},
	}
}

func anNew(name, email string) map[string]any {
	return map[string]any{"source": "new", "name": name, "email": email}
}

func anSend(t *testing.T, e *writetest.Env, r writetest.Request, want int) {
	t.Helper()
	if w := e.Do(r); w.Code != want {
		t.Fatalf("%d %s, want %d", w.Code, w.Body.String(), want)
	}
}

type anNotice struct{ kind, title, body, target string }

// anOnlyNotice is Ben's "added you" notice, the only one anybody has.
func anOnlyNotice(t *testing.T, e *writetest.Env) anNotice {
	t.Helper()
	if n := anNotices(t, e); n != 1 {
		t.Fatalf("%d added you notices, want 1", n)
	}
	var n anNotice
	if err := e.Pool.QueryRow(e.Ctx, `SELECT kind::text, title, body, target FROM player_notifications WHERE player_id = $1 AND source_type = 'club_player_add'`, osBen).
		Scan(&n.kind, &n.title, &n.body, &n.target); err != nil {
		t.Fatal(err)
	}
	return n
}

// anNotices counts everybody's "added you" notices.
func anNotices(t *testing.T, e *writetest.Env) int {
	t.Helper()
	return count(t, e, `SELECT count(*)::int FROM player_notifications WHERE source_type = 'club_player_add'`)
}

// One notice, the same as a lookup add's on the same route, with Hide me off and on; the same operation sent again adds none.
func TestAddedYouNoticeForANewPlayersEmail(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for _, route := range anRoutes(e, t) {
		e.Reseed(t, seed, nil)
		anSend(t, e, route.request(8300, map[string]any{"source": "directory", "playerId": osBen}), route.ok)
		want := anOnlyNotice(t, e)
		if want.title != "Other Club added you" || want.target != "/clubs/"+osOtherClub {
			t.Fatalf("the lookup add's notice is %+v", want)
		}
		for _, hidden := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, Hide me %t", route.name, hidden), func(t *testing.T) {
				e.Reseed(t, seed, nil)
				e.Exec(t, `UPDATE players SET hidden_from_directory = $2 WHERE id = $1`, osBen, hidden)
				for attempt := range 2 {
					anSend(t, e, route.request(8301, anNew("Benjie", anBenEmail)), route.ok)
					if got := anOnlyNotice(t, e); got != want {
						t.Errorf("attempt %d: notice %+v, want %+v", attempt, got, want)
					}
				}
			})
		}
	}
}

func TestNoAddedYouNotice(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for _, route := range anRoutes(e, t) {
		for _, c := range []struct {
			name     string
			scenario []string
			email    string
			status   int
			field    string // the refusal's field
		}{
			{"a new email", nil, "nobody.yet@example.test", route.ok, ""},
			{"an unclaimed person's email", nil, ufEveEmail, route.ok, ""},
			{"already in the saved players", osSaved, anBenEmail, http.StatusConflict, "email"},
		} {
			t.Run(route.name+", "+c.name, func(t *testing.T) {
				e.Reseed(t, seed, c.scenario)
				w := e.Do(route.request(8310, anNew("Newcomer", c.email)))
				if w.Code != c.status {
					t.Fatalf("%d %s, want %d", w.Code, w.Body.String(), c.status)
				}
				if c.field != "" && errorFields(t, w)[c.field] == nil {
					t.Errorf("the refusal has no %s: %s", c.field, w.Body.String())
				}
				if n := anNotices(t, e); n != 0 {
					t.Errorf("%d added you notices, want none", n)
				}
			})
		}
	}
	// Ben is in Smash's session at the same time, so placing him is refused after his record is created: both are rolled back.
	for _, route := range anRoutes(e, t)[1:] {
		t.Run(route.name+", refused by the session", func(t *testing.T) {
			e.Reseed(t, seed, nil)
			anSend(t, e, osBatch(e, t, smash, session1, 8320, nil, osBenSmash), http.StatusOK)
			w := e.Do(route.request(8321, anNew("Benjie", anBenEmail)))
			if w.Code != http.StatusForbidden || errorFields(t, w)["otherSession"] == nil {
				t.Fatalf("%d %s, want 403 with otherSession", w.Code, w.Body.String())
			}
			if n := anNotices(t, e); n != 0 {
				t.Errorf("%d added you notices, want none", n)
			}
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE club_id = $1 AND (player_id = $2 OR display_name = 'Benjie')`, osOtherClub, osBen); n != 0 {
				t.Errorf("%d records of Ben at Other Club, want none", n)
			}
		})
	}
}
