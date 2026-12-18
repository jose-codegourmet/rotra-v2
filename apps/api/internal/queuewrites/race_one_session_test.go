package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// One session at a time under simultaneous requests (D-2026-11-29-02). A Queue Master's add or confirm and the Player's own join
// each check the player's holds under their own session's lock; the Player's join lock, which every one of them takes first, is
// what keeps two of them at two sessions from both passing. S1 (Smash) and S9 (Other Club) are prepared for the same planned
// times, so a place in one holds the player against the other.

const (
	osOtherClub    = "c9000000-0000-4000-8000-000000000003"
	osOtherSubject = "c7000000-0000-4000-8000-000000000003"
	osBenSubject   = "f4000000-0000-4000-8000-000000000002"
	osAnn, osBen   = "d4000000-0000-4000-8000-000000000001", "d4000000-0000-4000-8000-000000000002"
	osAnnSmash     = "c6000000-0000-4000-8000-000000000003"
	osBenSmash     = "c6000000-0000-4000-8000-000000000004"
	osAnnOther     = "c6000000-0000-4000-8000-000000000903"
	osBenOther     = "c6000000-0000-4000-8000-000000000904"
	osSession9     = "a3000000-0000-4000-8000-000000000009"
	osRounds       = 25
)

// osSaved saves Ann and Ben at Other Club too, so its Queue Master can add them.
var osSaved = []string{`INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
 ('` + osAnnOther + `', '` + osOtherClub + `', '` + osAnn + `', 'Ann Reyes', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00'),
 ('` + osBenOther + `', '` + osOtherClub + `', '` + osBen + `', 'Ben Santos', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`}

func oneSessionEnv(t *testing.T) (*writetest.Env, string) {
	t.Helper()
	e := writetest.NewEnv(t, clock, build)
	e.Clubs = true
	e.Players = true
	return e, writetest.ReadSeed(t, "testdata", "queue.seed.sql")
}

// osBatch is a Queue Master's roster batch of saved-player adds; extra goes into every add (Add anyway).
func osBatch(e *writetest.Env, t *testing.T, subject, session string, op int, extra map[string]any, clubPlayers ...string) writetest.Request {
	t.Helper()
	ops := make([]map[string]any, len(clubPlayers))
	for i, cp := range clubPlayers {
		ops[i] = map[string]any{"op": "add", "source": "saved", "operationId": fmt.Sprintf("b0000000-0000-4000-8000-%012d", op*10+i), "clubPlayerId": cp, "level": level}
		for k, v := range extra {
			ops[i][k] = v
		}
	}
	body, err := json.Marshal(map[string]any{"operations": ops})
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/roster/batch", App: "club", Bearer: e.ClubPass(t, subject), Body: string(body)}
}

// osJoin is Ben's own join from a session page.
func osJoin(e *writetest.Env, t *testing.T, slug string) writetest.Request {
	return writetest.Request{Method: "POST", Path: "/api/public-sessions/" + slug + "/join", App: "player", Bearer: e.PlayerPass(t, osBenSubject),
		Headers: map[string]string{"Origin": "http://localhost:9001"}, Body: `{}`}
}

// heldIn is how many of S1 and S9 hold the player now: a live roster place, a waitlist place or a pending join request, through
// any club's saved player of theirs.
func heldIn(t *testing.T, e *writetest.Env, player string) int {
	return count(t, e, `WITH saved AS (SELECT id FROM club_players WHERE player_id = $1)
	SELECT count(DISTINCT session_id)::int FROM (
	  SELECT session_id FROM session_players WHERE club_player_id IN (SELECT id FROM saved) AND released_at IS NULL AND no_show_at IS NULL
	  UNION ALL SELECT session_id FROM session_waitlist WHERE club_player_id IN (SELECT id FROM saved)
	  UNION ALL SELECT session_id FROM session_join_requests WHERE player_id = $1 AND status = 'pending'
	) h WHERE session_id IN ($2, $3)`, player, session1, osSession9)
}

// osAdd is Other Club's Queue Master's single Add player (POST roster, 201) of Ben to S9, by a source other than Saved players.
func osAdd(e *writetest.Env, t *testing.T, op int, fields map[string]any) writetest.Request {
	t.Helper()
	body := map[string]any{"operationId": fmt.Sprintf("b1000000-0000-4000-8000-%012d", op), "level": level}
	for k, v := range fields {
		body[k] = v
	}
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + osSession9 + "/roster", App: "club", Bearer: e.ClubPass(t, osOtherSubject), Body: string(raw)}
}

// errorFields reads an error answer's fields.
func errorFields(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var body struct {
		Error struct {
			Fields map[string]any `json:"fields"`
		} `json:"error"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("%d %s: %v", w.Code, w.Body.String(), err)
	}
	return body.Error.Fields
}

func noServerError(t *testing.T, round int, got []*httptest.ResponseRecorder) {
	t.Helper()
	for _, w := range got {
		if w.Code >= 500 {
			t.Fatalf("round %d: %d %s", round, w.Code, w.Body.String())
		}
	}
}

// Two clubs' Queue Masters add Ben to S1 and S9 at the same instant: one is added, the other gets the warning. Smash adds him from
// its saved players by a batch; Other Club adds him from its saved players (batch, 200), from Player lookup (single add, 201; he is
// not saved there yet) or as a New player with his email (single add, 201; the email links his account).
func TestRaceTwoClubsAddTheSamePlayer(t *testing.T) {
	e, seed := oneSessionEnv(t)
	variants := []struct {
		name     string
		scenario []string
		other    func(i int) writetest.Request
		otherOK  int
	}{
		{"saved", osSaved, func(i int) writetest.Request {
			return osBatch(e, t, osOtherSubject, osSession9, 101+2*i, nil, osBenOther)
		}, http.StatusOK},
		{"directory", nil, func(i int) writetest.Request {
			return osAdd(e, t, 200+i, map[string]any{"source": "directory", "playerId": osBen})
		}, http.StatusCreated},
		{"new player by email", nil, func(i int) writetest.Request {
			return osAdd(e, t, 300+i, map[string]any{"source": "new", "name": "Benjie", "email": "ben@example.test"})
		}, http.StatusCreated},
	}
	for _, v := range variants {
		t.Run(v.name, func(t *testing.T) {
			wins := map[string]int{}
			for i := range osRounds {
				e.Reseed(t, seed, v.scenario)
				got := e.DoAll([]writetest.Request{osBatch(e, t, smash, session1, 100+2*i, nil, osBenSmash), v.other(i)})
				noServerError(t, i, got)
				smashAdd, otherAdd := got[0], got[1]
				var refused *httptest.ResponseRecorder
				switch {
				case smashAdd.Code == http.StatusOK && otherAdd.Code == http.StatusForbidden:
					refused = otherAdd
					wins["smash"]++
				case smashAdd.Code == http.StatusForbidden && otherAdd.Code == v.otherOK:
					refused = smashAdd
					wins["other"]++
				default:
					t.Fatalf("round %d: Smash %d %s | Other Club %d %s, want exactly one added", i, smashAdd.Code, smashAdd.Body.String(), otherAdd.Code, otherAdd.Body.String())
				}
				if _, ok := errorFields(t, refused)["otherSession"]; !ok {
					t.Fatalf("round %d: the refusal has no otherSession: %s", i, refused.Body.String())
				}
				if n := heldIn(t, e, osBen); n != 1 {
					t.Fatalf("round %d: Ben held in %d sessions, want 1", i, n)
				}
			}
			t.Logf("%d rounds: %v", osRounds, wins)
		})
	}
}

// Ben joins S1 himself while Other Club's Queue Master adds him to S9: never both. The join's success is a pending request (S1 asks
// for requests), which holds him too.
func TestRaceJoinAndAnotherClubsAdd(t *testing.T) {
	e, seed := oneSessionEnv(t)
	wins := map[string]int{}
	for i := range osRounds {
		e.Reseed(t, seed, osSaved)
		got := e.DoAll([]writetest.Request{osJoin(e, t, "prep-open"), osBatch(e, t, osOtherSubject, osSession9, 300+i, nil, osBenOther)})
		noServerError(t, i, got)
		join, add := got[0], got[1]
		switch {
		case join.Code == http.StatusOK && add.Code == http.StatusForbidden:
			if _, ok := errorFields(t, add)["otherSession"]; !ok {
				t.Fatalf("round %d: the add's refusal has no otherSession: %s", i, add.Body.String())
			}
			wins["join"]++
		case join.Code == http.StatusConflict && add.Code == http.StatusOK:
			if _, ok := errorFields(t, join)["heldJoin"]; !ok {
				t.Fatalf("round %d: the join's refusal has no heldJoin: %s", i, join.Body.String())
			}
			wins["add"]++
		default:
			t.Fatalf("round %d: join %d %s | add %d %s, want exactly one through", i, join.Code, join.Body.String(), add.Code, add.Body.String())
		}
		if n := heldIn(t, e, osBen); n != 1 {
			t.Fatalf("round %d: Ben held in %d sessions, want 1", i, n)
		}
	}
	t.Logf("%d rounds: %v", osRounds, wins)
}

// Ben's join and Smash's add of Ben to the same session at once take the same two locks in the same order: both finish.
func TestRaceJoinAndAddOnOneSessionNeverDeadlock(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for i := range osRounds {
		e.Reseed(t, seed, osSaved)
		got := e.DoAll([]writetest.Request{osJoin(e, t, "prep-open"), osBatch(e, t, smash, session1, 500+i, nil, osBenSmash)})
		noServerError(t, i, got)
		if got[1].Code != http.StatusOK && got[1].Code != http.StatusConflict {
			t.Fatalf("round %d: add %d %s", i, got[1].Code, got[1].Body.String())
		}
	}
}

// Two batches name Ann and Ben in opposite orders at two clubs: the locks are taken in one order, so neither waits on the other
// for ever. One batch lands; the other is refused with the warning.
func TestRaceTwoBatchesInOppositeOrderNeverDeadlock(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for i := range osRounds {
		e.Reseed(t, seed, osSaved)
		got := e.DoAll([]writetest.Request{
			osBatch(e, t, smash, session1, 700+2*i, nil, osAnnSmash, osBenSmash),
			osBatch(e, t, osOtherSubject, osSession9, 701+2*i, nil, osBenOther, osAnnOther),
		})
		noServerError(t, i, got)
		if codes := statuses(got); codes[0] != http.StatusOK || codes[1] != http.StatusForbidden {
			t.Fatalf("round %d: statuses %v, want one 200 and one 403", i, codes)
		}
		if a, b := heldIn(t, e, osAnn), heldIn(t, e, osBen); a != 1 || b != 1 {
			t.Fatalf("round %d: Ann held in %d sessions, Ben in %d, want 1 each", i, a, b)
		}
	}
}

// Add anyway still adds while another club holds the player: one after the other, and at the same instant as that club's add.
func TestAddAnywayWhileAnotherClubHoldsThePlayer(t *testing.T) {
	e, seed := oneSessionEnv(t)
	anyway := map[string]any{"allowOtherSession": true}
	e.Reseed(t, seed, osSaved)
	if w := e.Do(osBatch(e, t, osOtherSubject, osSession9, 900, nil, osBenOther)); w.Code != http.StatusOK {
		t.Fatalf("Other Club's add: %d %s", w.Code, w.Body.String())
	}
	if w := e.Do(osBatch(e, t, smash, session1, 901, nil, osBenSmash)); w.Code != http.StatusForbidden {
		t.Fatalf("Smash's add: %d %s, want the 403 warning", w.Code, w.Body.String())
	}
	if w := e.Do(osBatch(e, t, smash, session1, 902, anyway, osBenSmash)); w.Code != http.StatusOK {
		t.Fatalf("Smash's Add anyway: %d %s", w.Code, w.Body.String())
	}
	if n := heldIn(t, e, osBen); n != 2 {
		t.Fatalf("Ben held in %d sessions, want 2", n)
	}
	for i := range osRounds {
		e.Reseed(t, seed, osSaved)
		got := e.DoAll([]writetest.Request{
			osBatch(e, t, osOtherSubject, osSession9, 1000+2*i, nil, osBenOther),
			osBatch(e, t, smash, session1, 1001+2*i, anyway, osBenSmash),
		})
		if got[1].Code != http.StatusOK {
			t.Fatalf("round %d: Add anyway %d %s", i, got[1].Code, got[1].Body.String())
		}
		noServerError(t, i, got)
	}
}

// The other side of the join race, made certain: Ben's own join to S9 is in flight (his join lock taken, his request written, not
// committed) when Smash's Queue Master adds him to S1. The add waits for the join and then sees its request: the warning.
func TestAddWaitsForTheJoinInFlight(t *testing.T) {
	e, seed := oneSessionEnv(t)
	e.Reseed(t, seed, osSaved)
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	for _, stmt := range []string{
		`SELECT pg_advisory_xact_lock(hashtextextended('player-join:` + osBen + `', 0))`,
		`SELECT id FROM queue_sessions WHERE id = '` + osSession9 + `' FOR UPDATE`,
		`INSERT INTO session_join_requests (id, club_id, session_id, name, stated_band, placement, status, requested_at, player_id, created_at, updated_at, revision) VALUES
		 ('a3400000-0000-4000-8000-000000000901', '` + osOtherClub + `', '` + osSession9 + `', 'Ben Santos', 'unsure', 'slot', 'pending', TIMESTAMPTZ '2026-11-19 04:00:00+00', '` + osBen + `', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', 1)`,
	} {
		if _, err := tx.Exec(e.Ctx, stmt); err != nil {
			t.Fatal(err)
		}
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(osBatch(e, t, smash, session1, 1200, nil, osBenSmash)) }()
	select {
	case w := <-done:
		t.Fatalf("the add answered while the join was in flight: %d %s", w.Code, w.Body.String())
	case <-time.After(time.Second):
	}
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-done:
		if w.Code != http.StatusForbidden {
			t.Fatalf("the add: %d %s, want the 403 warning", w.Code, w.Body.String())
		}
		if _, ok := errorFields(t, w)["otherSession"]; !ok {
			t.Fatalf("the refusal has no otherSession: %s", w.Body.String())
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the add never answered")
	}
	if n := heldIn(t, e, osBen); n != 1 {
		t.Fatalf("Ben held in %d sessions, want 1", n)
	}
}

// The player becomes known only after the first read. Smash's add reads its record, finds no ROTRA account (no lock to take) and waits
// on S1's row; meanwhile the record becomes Gil's, and Gil's own join to S9 is in flight (his join lock taken, his request written). Under
// the session lock the add finds Gil, whose lock it did not take: it runs again with that lock, so it waits for the join and then sees
// its request (the warning). Two ways the record becomes Gil's: a saved record claimed by him, and a New player's email that becomes his.
func TestAddFindsAPlayerItDidNotLock(t *testing.T) {
	const (
		gil      = "d4000000-0000-4000-8000-000000000006"
		record   = "c6000000-0000-4000-8000-000000000950"
		newEmail = "gil.new@example.test"
	)
	unclaimed := `INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
	 ('` + record + `', 'c9000000-0000-4000-8000-000000000001', NULL, 'Gil Alias', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
	e, seed := oneSessionEnv(t)
	variants := []struct {
		name     string
		scenario []string
		add      func() writetest.Request
		becomes  string
	}{
		{"saved record claimed", []string{unclaimed}, func() writetest.Request { return osBatch(e, t, smash, session1, 1300, nil, record) }, `UPDATE club_players SET player_id = '` + gil + `' WHERE id = '` + record + `'`},
		{"new player's email becomes his", nil,
			func() writetest.Request {
				return writetest.Request{Method: "POST", Path: "/api/sessions/" + session1 + "/roster", App: "club", Bearer: e.ClubPass(t, smash),
					Body: `{"source":"new","operationId":"b1000000-0000-4000-8000-000000001301","level":"` + level + `","name":"Gil New","email":"` + newEmail + `"}`}
			},
			`UPDATE player_private_contacts SET email = '` + newEmail + `' WHERE player_id = '` + gil + `'`},
	}
	for _, v := range variants {
		t.Run(v.name, func(t *testing.T) {
			e.Reseed(t, seed, v.scenario)
			row, err := e.Pool.Begin(e.Ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = row.Rollback(e.Ctx) }()
			if _, err := row.Exec(e.Ctx, `SELECT id FROM queue_sessions WHERE id = '`+session1+`' FOR UPDATE`); err != nil {
				t.Fatal(err)
			}
			add := v.add()
			done := make(chan *httptest.ResponseRecorder, 1)
			go func() { done <- e.Do(add) }()
			// The add has read the record and waits on S1's row.
			waitFor(t, e, func() bool {
				select {
				case w := <-done:
					t.Fatalf("the add answered while S1 was locked: %d %s", w.Code, w.Body.String())
				default:
				}
				return count(t, e, `SELECT count(*)::int FROM pg_locks WHERE NOT granted`) > 0
			})
			e.Exec(t, v.becomes)
			join, err := e.Pool.Begin(e.Ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = join.Rollback(e.Ctx) }()
			for _, stmt := range []string{
				`SELECT pg_advisory_xact_lock(hashtextextended('player-join:` + gil + `', 0))`,
				`INSERT INTO session_join_requests (id, club_id, session_id, name, stated_band, placement, status, requested_at, player_id, created_at, updated_at, revision) VALUES
				 ('a3400000-0000-4000-8000-000000000906', '` + osOtherClub + `', '` + osSession9 + `', 'Gil Gomez', 'unsure', 'slot', 'pending', TIMESTAMPTZ '2026-11-19 04:00:00+00', '` + gil + `', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', 1)`,
			} {
				if _, err := join.Exec(e.Ctx, stmt); err != nil {
					t.Fatal(err)
				}
			}
			if err := row.Commit(e.Ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case w := <-done:
				t.Fatalf("the add answered while Gil's join was in flight: %d %s", w.Code, w.Body.String())
			case <-time.After(time.Second):
			}
			if err := join.Commit(e.Ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case w := <-done:
				if w.Code != http.StatusForbidden {
					t.Fatalf("the add: %d %s, want the 403 warning", w.Code, w.Body.String())
				}
				if _, ok := errorFields(t, w)["otherSession"]; !ok {
					t.Fatalf("the refusal has no otherSession: %s", w.Body.String())
				}
			case <-time.After(10 * time.Second):
				t.Fatal("the add never answered")
			}
			if n := heldIn(t, e, gil); n != 1 {
				t.Fatalf("Gil held in %d sessions, want 1", n)
			}
		})
	}
}

// waitFor polls until ready, for up to 5 seconds.
func waitFor(t *testing.T, e *writetest.Env, ready func() bool) {
	t.Helper()
	for range 100 {
		if ready() {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("timed out waiting")
}
