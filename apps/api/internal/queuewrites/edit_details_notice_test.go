package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Edit details that links a saved record to a registered player tells them the club added them, with the notice a Player lookup add
// sends (updateDetails and notifySavedPlayer). Ben is registered and Other Club has not saved him; Pia is Other Club's saved record,
// a name only unless the scenario says otherwise; Eve is unclaimed.

const (
	enPia      = "c6000000-0000-4000-8000-000000000971"
	enPiaPhone = "+639175550171"
)

func enRecord(entry string) string {
	return `INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
	 ('` + enPia + `', '` + osOtherClub + `', NULL, 'Pia', ` + entry + `, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
}

var (
	enNameOnly = []string{enRecord("NULL")}
	// enPhoneOnly is an older record: a phone on file and no email.
	enPhoneOnly = []string{enRecord("NULL"), `INSERT INTO club_player_private_inputs (club_player_id, club_id, phone_e164, state, captured_at, created_at, updated_at) VALUES
	 ('` + enPia + `', '` + osOtherClub + `', '` + enPiaPhone + `', 'pending', TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`}
	// enEmailOnFile: the record is Eve's, whose email is on file.
	enEmailOnFile = []string{enRecord("'" + ufEve + "'")}
	// enLinkOnly: the record is Eve's, saved with a social link and no email.
	enLinkOnly = []string{`UPDATE shared_player_entries SET email = NULL, social_key = 'facebook.com/eve.open' WHERE id = '` + ufEve + `'`, enRecord("'" + ufEve + "'")}
	enHideBen  = `UPDATE players SET hidden_from_directory = true WHERE id = '` + osBen + `'`
)

// enEdit is Other Club's Queue Master saving Edit details of Pia; extra goes over the form.
func enEdit(t *testing.T, e *writetest.Env, extra map[string]any) writetest.Request {
	t.Helper()
	body := map[string]any{"fullName": "Pia", "nickname": "", "socialLinks": map[string]any{"facebook": ufEveLink}}
	maps.Copy(body, extra)
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "PATCH", Path: "/api/club/players/" + enPia, App: "club", Bearer: e.ClubPass(t, osOtherSubject), Body: string(raw)}
}

// enLinkedTo counts Pia's record pointing at the player.
func enLinkedTo(t *testing.T, e *writetest.Env, player string) int {
	t.Helper()
	return count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND player_id = $2`, enPia, player)
}

// One notice, the same as a lookup add's, with Hide me off and on. The record is the player's own from then on, so a second save is
// refused and adds none.
func TestEditDetailsNoticeForARegisteredPlayersEmail(t *testing.T) {
	e, seed := oneSessionEnv(t)
	e.Reseed(t, seed, nil)
	anSend(t, e, anRoutes(e, t)[0].request(8400, map[string]any{"source": "directory", "playerId": osBen}), http.StatusCreated)
	want := anOnlyNotice(t, e)
	for _, c := range []struct {
		name     string
		scenario []string
	}{{"a name-only record", enNameOnly}, {"a record with a phone and no email", enPhoneOnly}} {
		for _, hidden := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, Hide me %t", c.name, hidden), func(t *testing.T) {
				e.Reseed(t, seed, c.scenario)
				if hidden {
					e.Exec(t, enHideBen)
				}
				for attempt, status := range []int{http.StatusOK, http.StatusForbidden} {
					anSend(t, e, enEdit(t, e, map[string]any{"email": anBenEmail}), status)
					if got := anOnlyNotice(t, e); got != want {
						t.Errorf("attempt %d: notice %+v, want %+v", attempt, got, want)
					}
				}
				if enLinkedTo(t, e, osBen) != 1 {
					t.Error("the record is not linked to Ben")
				}
			})
		}
	}
	// The same save twice at once links once and tells him once.
	t.Run("the same save twice at once", func(t *testing.T) {
		e.Reseed(t, seed, enNameOnly)
		save := enEdit(t, e, map[string]any{"email": anBenEmail})
		codes := map[int]int{}
		for _, w := range e.DoAll([]writetest.Request{save, save}) {
			codes[w.Code]++
		}
		if codes[http.StatusOK] != 1 || codes[http.StatusForbidden] != 1 {
			t.Errorf("answers %v, want one 200 and one 403", codes)
		}
		if got := anOnlyNotice(t, e); got != want {
			t.Errorf("notice %+v, want %+v", got, want)
		}
	})
}

func TestNoEditDetailsNotice(t *testing.T) {
	e, seed := oneSessionEnv(t)
	benSaved := append([]string{enRecord("NULL")}, osSaved...)
	linked := append([]string{enRecord("NULL")}, `UPDATE club_players SET player_id = '`+osBen+`' WHERE id = '`+enPia+`'`)
	for _, c := range []struct {
		name     string
		scenario []string
		form     map[string]any
		status   int
		field    string // the refusal's field
	}{
		{"no email typed", enNameOnly, map[string]any{"fullName": "Pia Renamed"}, http.StatusOK, ""},
		{"a new email", enNameOnly, map[string]any{"email": "nobody.yet@example.test"}, http.StatusOK, ""},
		{"an unclaimed person's email", enNameOnly, map[string]any{"email": ufEveEmail}, http.StatusOK, ""},
		{"another saved player's email", benSaved, map[string]any{"email": anBenEmail}, http.StatusOK, ""},
		// The email on file is never changed here, and a social link wins over an email: neither links Ben.
		{"an email on file", enEmailOnFile, map[string]any{"email": anBenEmail}, http.StatusOK, ""},
		{"a record with a social link only", enLinkOnly, map[string]any{"email": anBenEmail}, http.StatusOK, ""},
		{"already linked", linked, map[string]any{"fullName": "Pia Renamed", "email": anBenEmail}, http.StatusForbidden, "player"},
		{"a refused name", enNameOnly, map[string]any{"fullName": " ", "email": anBenEmail}, http.StatusUnprocessableEntity, "fullName"},
		{"a refused level", enNameOnly, map[string]any{"level": "wizard", "email": anBenEmail}, http.StatusUnprocessableEntity, "level"},
	} {
		t.Run(c.name, func(t *testing.T) {
			e.Reseed(t, seed, c.scenario)
			before := enLinkedTo(t, e, osBen)
			w := e.Do(enEdit(t, e, c.form))
			if w.Code != c.status {
				t.Fatalf("%d %s, want %d", w.Code, w.Body.String(), c.status)
			}
			if c.field != "" && errorFields(t, w)[c.field] == nil {
				t.Errorf("the refusal has no %s: %s", c.field, w.Body.String())
			}
			if n := anNotices(t, e); n != 0 {
				t.Errorf("%d added you notices, want none", n)
			}
			if after := enLinkedTo(t, e, osBen); after != before {
				t.Errorf("%d records linked to Ben, want %d as before", after, before)
			}
		})
	}
}
