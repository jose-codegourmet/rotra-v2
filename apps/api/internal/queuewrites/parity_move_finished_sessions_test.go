package queuewrites_test

import (
	"encoding/json"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A Same person move never changes a Queue Session that is done (completed), invalid or cancelled (BL-70, BL-71; owner's decision, 2026-12-24).
// The waitlist spots and the pending join requests are a deliberate difference from the TypeScript (club-player-move.ts), which re-points or
// deletes them in ended sessions too. The sessions that end while the move runs are in race_move_finished_sessions_test.go and, for the join
// requests, race_move_join_requests_test.go.

const (
	moveKai       = "c6000000-0000-4000-8000-000000000011" // a guest on the live session's waitlist in the seed, with a pending request there
	moveKaiSpot   = "a3300000-0000-4000-8000-000000000002"
	moveKaiAsk    = "a3400000-0000-4000-8000-000000000008"
	moveDoneSess  = "a3000000-0000-4000-8000-000000000004" // Last Week, completed
	moveNoonSess  = "a3000000-0000-4000-8000-000000000006" // Noon Break, prepared, with nobody on its roster
	moveHalPrep   = "a7000000-0000-4000-8000-000000000001" // Hal's roster row in the prepared session1
	moveHalLive   = "a7000000-0000-4000-8000-000000000004" // Hal's roster row in the live session
	moveHalDone   = "a7000000-0000-4000-8000-000000000007" // Hal's roster row in Last Week
	moveSpotMoved = "a3300000-0000-4000-8000-0000000000d1"
	moveSpotKept  = "a3300000-0000-4000-8000-0000000000d2"
	moveSpotGus   = "a3300000-0000-4000-8000-0000000000d3"
	moveSpotGail  = "a3300000-0000-4000-8000-0000000000d4"
	moveSlotKept  = "a7000000-0000-4000-8000-0000000000d1"
)

func moveEnv(t *testing.T) *writetest.Env {
	t.Helper()
	e := writetest.NewEnv(t, clock, buildWithPublicPage)
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	return e
}

func moveRequest(e *writetest.Env, t *testing.T, moved string) writetest.Request {
	t.Helper()
	return clubRequest(e, t, "POST", "/api/club/players/"+moved+"/move", `{"intoClubPlayerId":"`+unaSaved+`","email":"una@example.test"}`)
}

func mustAnswer200(t *testing.T, what string, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("%s answered %d: %s", what, w.Code, w.Body)
	}
}

func moveInsertSpot(t *testing.T, e *writetest.Env, id, session, player, added string) {
	t.Helper()
	e.Exec(t, `INSERT INTO session_waitlist (id, club_id, session_id, club_player_id, skill_level_id, added_at, created_at, updated_at)
VALUES ($1, $2, $3, $4, 3, $5, $5, $5)`, id, smashClub, session, player, *at(added))
}

func moveInsertSlot(t *testing.T, e *writetest.Env, id, session, player, name string) {
	t.Helper()
	e.Exec(t, `INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at)
VALUES ($1, $2, $3, $4, $5, false, $6, 3, $6, $6, $6, $6)`, id, smashClub, session, player, name, *at("2026-11-12T10:00:00Z"))
}

// spotRow is a whole waitlist row as text.
func spotRow(t *testing.T, e *writetest.Env, id string) string {
	t.Helper()
	var row string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT to_jsonb(w)::text FROM session_waitlist w WHERE id = $1`, id).Scan(&row); err != nil {
		t.Fatalf("read spot %s: %v", id, err)
	}
	return row
}

// spotOwner is the saved player a waitlist spot belongs to, or "" when the row is gone.
func spotOwner(t *testing.T, e *writetest.Env, id string) string {
	t.Helper()
	var owner string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT COALESCE((SELECT club_player_id::text FROM session_waitlist WHERE id = $1), '')`, id).Scan(&owner); err != nil {
		t.Fatal(err)
	}
	return owner
}

func rosterOwner(t *testing.T, e *writetest.Env, id string) (player, name string) {
	t.Helper()
	if err := e.Pool.QueryRow(e.Ctx, `SELECT club_player_id::text, name_snapshot FROM session_players WHERE id = $1`, id).Scan(&player, &name); err != nil {
		t.Fatal(err)
	}
	return player, name
}

func wantSessionState(t *testing.T, e *writetest.Env, session, want string) {
	t.Helper()
	var state string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT state::text FROM queue_sessions WHERE id = $1`, session).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != want {
		t.Fatalf("session state %q, want %q", state, want)
	}
}

// moveShownWaitlists is the waitlist of a session as the operator's roster read (in order, by saved player) and the public page (as sent) show it.
func moveShownWaitlists(t *testing.T, e *writetest.Env, session, slug string) (players []string, page string) {
	t.Helper()
	w := e.Do(clubRequest(e, t, "GET", "/api/sessions/"+session+"/roster", ""))
	mustAnswer200(t, "GET roster", w)
	var roster struct {
		Waitlist []struct {
			ClubPlayerID string `json:"clubPlayerId"`
		} `json:"waitlist"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &roster); err != nil {
		t.Fatal(err)
	}
	for _, spot := range roster.Waitlist {
		players = append(players, spot.ClubPlayerID)
	}
	w = e.Do(writetest.Request{Method: "GET", Path: "/api/public-sessions/" + slug})
	mustAnswer200(t, "GET public page", w)
	var public struct {
		Waitlist json.RawMessage `json:"waitlist"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &public); err != nil {
		t.Fatal(err)
	}
	return players, string(public.Waitlist)
}

// BL-70: a waitlist spot of a session that ended before the move stays on the moved record, the same row in the same position, whether the kept
// record has a spot there, a live roster slot there, or neither. The roster read and the public page show the waitlist they showed before.
func TestMoveLeavesWaitlistSpotsOfEndedSessions(t *testing.T) {
	e := moveEnv(t)
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, s := range []struct {
		state, session, slug string
		spot                 string // Kai's spot there: the seed's, or one the test inserts
		end                  func() writetest.Request
	}{
		{state: "completed", session: moveDoneSess, slug: "last-week", spot: moveSpotMoved},
		{state: "invalid", session: liveSession, slug: "live-now", spot: moveKaiSpot, end: func() writetest.Request {
			return clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)
		}},
		{state: "cancelled", session: session1, slug: "prep-open", spot: moveSpotMoved, end: func() writetest.Request {
			return clubRequest(e, t, "POST", "/api/sessions/"+session1+"/cancel", `{"reason":null}`)
		}},
	} {
		for _, kept := range []string{"neither", "spot", "slot"} {
			t.Run(s.state+"/kept record has "+kept, func(t *testing.T) {
				e.Reseed(t, seed, nil)
				if s.spot == moveSpotMoved {
					moveInsertSpot(t, e, moveSpotMoved, s.session, moveKai, "2026-11-19T00:00:00Z")
				}
				// Somebody before Kai and somebody after, so that a changed position shows.
				moveInsertSpot(t, e, moveSpotGus, s.session, gus, "2026-11-12T10:00:00Z")
				moveInsertSpot(t, e, moveSpotGail, s.session, gail, "2026-11-19T02:00:00Z")
				switch kept {
				case "spot":
					moveInsertSpot(t, e, moveSpotKept, s.session, unaSaved, "2026-11-19T01:00:00Z")
				case "slot":
					moveInsertSlot(t, e, moveSlotKept, s.session, unaSaved, "Una Alonzo")
				}
				if s.end != nil {
					mustAnswer200(t, "ending the session", e.Do(s.end()))
				}
				wantSessionState(t, e, s.session, s.state)
				row := spotRow(t, e, s.spot)
				players, page := moveShownWaitlists(t, e, s.session, s.slug)
				if !slices.Contains(players, moveKai) {
					t.Fatalf("roster read before the move: waitlist %v, want Kai in it", players)
				}

				mustAnswer200(t, "move", e.Do(moveRequest(e, t, moveKai)))
				wantSessionState(t, e, s.session, s.state)
				if got := spotRow(t, e, s.spot); got != row {
					t.Errorf("Kai's spot changed:\n%s\nwas\n%s", got, row)
				}
				gotPlayers, gotPage := moveShownWaitlists(t, e, s.session, s.slug)
				if !slices.Equal(gotPlayers, players) {
					t.Errorf("roster read: waitlist %v, want it as before the move, %v", gotPlayers, players)
				}
				if gotPage != page {
					t.Errorf("public page: waitlist %s, want it as before the move, %s", gotPage, page)
				}
				if kept == "spot" {
					if got := spotOwner(t, e, moveSpotKept); got != unaSaved {
						t.Errorf("the kept record's spot belongs to %q, want Una", got)
					}
				}
				// Kai's pending join request is of the live session: it stays on him where that is the one that ended, and moves where it is still open.
				asker := unaSaved
				if s.session == liveSession {
					asker = moveKai
				}
				if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND club_player_id = $2`, moveKaiAsk, asker); n != 1 {
					t.Errorf("the pending join request: %s, want it on %s", rowOf(t, e, "session_join_requests", moveKaiAsk), asker)
				}
			})
		}
	}
}

// The spots of open sessions still move: in a prepared and an active session Kai's spot goes to Una with its place in the list, and is deleted
// where she has a spot or a live roster slot already.
func TestMoveTakesWaitlistSpotsOfOpenSessions(t *testing.T) {
	e := moveEnv(t)
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	spots := map[string]string{session1: moveSpotMoved, liveSession: moveKaiSpot}
	for _, kept := range []string{"neither", "spot", "slot"} {
		t.Run("kept record has "+kept, func(t *testing.T) {
			e.Reseed(t, seed, nil)
			moveInsertSpot(t, e, moveSpotMoved, session1, moveKai, "2026-11-19T00:00:00Z")
			want := unaSaved
			switch kept {
			case "spot":
				moveInsertSpot(t, e, moveSpotKept, session1, unaSaved, "2026-11-19T01:00:00Z")
				moveInsertSpot(t, e, moveSpotGus, liveSession, unaSaved, "2026-11-19T01:00:00Z")
				want = ""
			case "slot":
				moveInsertSlot(t, e, moveSlotKept, session1, unaSaved, "Una Alonzo")
				moveInsertSlot(t, e, "a7000000-0000-4000-8000-0000000000d2", liveSession, unaSaved, "Una Alonzo")
				want = ""
			}
			mustAnswer200(t, "move", e.Do(moveRequest(e, t, moveKai)))
			for session, spot := range spots {
				if got := spotOwner(t, e, spot); got != want {
					t.Errorf("Kai's spot in session %s belongs to %q, want %q", session, got, want)
				}
				if want != "" && count(t, e, `SELECT count(*)::int FROM session_waitlist WHERE id = $1 AND added_at = '2026-11-19T00:00:00Z'`, spot) != 1 {
					t.Errorf("the spot in session %s lost its place in the list", session)
				}
			}
		})
	}
}

// A pending join request of a session that ended before the move stays on the moved record, the same row. Session done and Mark session invalid
// leave a request pending. Cancel session closes it, so the cancelled session gets one after it ended.
func TestMoveLeavesJoinRequestsOfEndedSessions(t *testing.T) {
	const ask = "a3400000-0000-4000-8000-0000000000d1"
	for _, s := range []struct {
		state, session, ask string
		end                 string // the command that ends the session, and its body
		body                string
	}{
		{state: "completed", session: moveDoneSess, ask: ask},
		{state: "invalid", session: liveSession, ask: moveKaiAsk, end: "invalid", body: `{"reason":"Power cut"}`},
		{state: "cancelled", session: session1, ask: ask, end: "cancel", body: `{"reason":null}`},
	} {
		t.Run(s.state, func(t *testing.T) {
			e := moveEnv(t)
			if s.end != "" {
				mustAnswer200(t, "ending the session", e.Do(clubRequest(e, t, "POST", "/api/sessions/"+s.session+"/"+s.end, s.body)))
			}
			wantSessionState(t, e, s.session, s.state)
			if s.ask == ask {
				insertAsk(t, e, ask, s.session, moveKai, "Kai Guest")
			}
			if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND club_player_id = $2`, s.ask, moveKai); n != 1 {
				t.Fatalf("before the move: %s, want it pending on Kai", rowOf(t, e, "session_join_requests", s.ask))
			}
			row := rowOf(t, e, "session_join_requests", s.ask)
			mustAnswer200(t, "move", e.Do(moveRequest(e, t, moveKai)))
			if got := rowOf(t, e, "session_join_requests", s.ask); got != row {
				t.Errorf("Kai's request changed:\n%s\nwas\n%s", got, row)
			}
		})
	}
}

// The pending requests of open sessions still move, in a prepared and an active session. One that was decided stays.
func TestMoveTakesJoinRequestsOfOpenSessions(t *testing.T) {
	const prepared, declined = "a3400000-0000-4000-8000-0000000000d1", "a3400000-0000-4000-8000-0000000000d2"
	e := moveEnv(t)
	insertAsk(t, e, prepared, session1, moveKai, "Kai Guest")
	insertAsk(t, e, declined, session2, moveKai, "Kai Guest")
	e.Exec(t, `UPDATE session_join_requests SET status = 'declined', decided_at = requested_at WHERE id = $1`, declined)
	row := rowOf(t, e, "session_join_requests", declined)
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, moveKai)))
	for _, id := range []string{prepared, moveKaiAsk} {
		if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND club_player_id = $2 AND revision = 2 AND updated_at = $3`, id, unaSaved, clock); n != 1 {
			t.Errorf("request of an open session: %s, want it on Una at revision 2", rowOf(t, e, "session_join_requests", id))
		}
	}
	if got := rowOf(t, e, "session_join_requests", declined); got != row {
		t.Errorf("the declined request changed:\n%s\nwas\n%s", got, row)
	}
}

// Control for BL-71: roster rows of sessions that finished BEFORE the move stay on the moved record, with their name, in done and invalid sessions.
func TestMoveLeavesRosterRowsOfSessionsFinishedBeforeIt(t *testing.T) {
	e := moveEnv(t)
	mustAnswer200(t, "Mark session invalid", e.Do(clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)))
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, halSaved)))
	for what, id := range map[string]string{"completed": moveHalDone, "invalid": moveHalLive} {
		if player, name := rosterOwner(t, e, id); player != halSaved || name != "Hal Guest" {
			t.Errorf("roster row of the %s session: on %s as %q, want it left on Hal", what, player, name)
		}
	}
	// The move did run: Hal's row of a prepared session is Una's now.
	if player, name := rosterOwner(t, e, moveHalPrep); player != unaSaved || name != "Una Alonzo" {
		t.Errorf("roster row of the prepared session: on %s as %q, want it on Una", player, name)
	}
}
