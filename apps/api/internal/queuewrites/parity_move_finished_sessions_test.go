package queuewrites_test

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Evidence for BL-70 and BL-71: what a Same person move does TODAY to Queue Sessions that are done, invalid or cancelled. These tests pin the
// present behaviour, right or wrong; the rule is the owner's to decide, and they change with it.

const (
	moveKai       = "c6000000-0000-4000-8000-000000000011" // a guest on the live session's waitlist in the seed, with a pending request there
	moveKaiSpot   = "a3300000-0000-4000-8000-000000000002"
	moveKaiAsk    = "a3400000-0000-4000-8000-000000000008"
	moveDoneSess  = "a3000000-0000-4000-8000-000000000004" // Last Week, completed
	moveHalLive   = "a7000000-0000-4000-8000-000000000004" // Hal's roster row in the live session
	moveHalDone   = "a7000000-0000-4000-8000-000000000007" // Hal's roster row in Last Week
	moveSpotMoved = "a3300000-0000-4000-8000-0000000000d1"
	moveSpotKept  = "a3300000-0000-4000-8000-0000000000d2"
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

func moveInsertSpot(t *testing.T, e *writetest.Env, id, session, player string) {
	t.Helper()
	added := *at("2026-11-12T10:00:00Z")
	e.Exec(t, `INSERT INTO session_waitlist (id, club_id, session_id, club_player_id, skill_level_id, added_at, created_at, updated_at)
VALUES ($1, $2, $3, $4, 3, $5, $5, $5)`, id, smashClub, session, player, added)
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

// BL-70, re-pointed: the spot of a completed session changes owner, and the finished session's operator roster read and public page both show it.
func TestTodayMoveRepointsWaitlistSpotOfCompletedSession(t *testing.T) {
	e := moveEnv(t)
	moveInsertSpot(t, e, moveSpotMoved, moveDoneSess, gus)
	wantSessionState(t, e, moveDoneSess, "completed")
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, gus)))
	wantSessionState(t, e, moveDoneSess, "completed")
	if got := spotOwner(t, e, moveSpotMoved); got != unaSaved {
		t.Errorf("spot of the completed session belongs to %q, want Una", got)
	}

	w := e.Do(clubRequest(e, t, "GET", "/api/sessions/"+moveDoneSess+"/roster", ""))
	mustAnswer200(t, "GET roster", w)
	var roster struct {
		Waitlist []struct {
			ID           string `json:"id"`
			ClubPlayerID string `json:"clubPlayerId"`
		} `json:"waitlist"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &roster); err != nil {
		t.Fatal(err)
	}
	if len(roster.Waitlist) != 1 || roster.Waitlist[0].ID != moveSpotMoved || roster.Waitlist[0].ClubPlayerID != unaSaved {
		t.Errorf("roster read of the completed session: waitlist %+v, want the one spot on Una", roster.Waitlist)
	}

	w = e.Do(writetest.Request{Method: "GET", Path: "/api/public-sessions/last-week"})
	mustAnswer200(t, "GET public page", w)
	var page struct {
		Status   string `json:"status"`
		Waitlist []struct {
			Name string `json:"name"`
		} `json:"waitlist"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if page.Status != "completed" || len(page.Waitlist) != 1 || !strings.HasPrefix(page.Waitlist[0].Name, "U") {
		t.Errorf("public page of the completed session: %+v, want one waitlisted person, Una (masked)", page)
	}
}

// BL-70, deleted: where the kept record already has a spot in the completed session, the moved record's spot is deleted.
func TestTodayMoveDeletesWaitlistSpotOfCompletedSession(t *testing.T) {
	e := moveEnv(t)
	moveInsertSpot(t, e, moveSpotMoved, moveDoneSess, gus)
	moveInsertSpot(t, e, moveSpotKept, moveDoneSess, unaSaved)
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, gus)))
	wantSessionState(t, e, moveDoneSess, "completed")
	if got := spotOwner(t, e, moveSpotMoved); got != "" {
		t.Errorf("moved record's spot still there, on %q; want it deleted", got)
	}
	if got := spotOwner(t, e, moveSpotKept); got != unaSaved {
		t.Errorf("kept record's spot belongs to %q, want Una", got)
	}
}

// BL-70 on an invalid session, all through the API on seeded rows: Mark session invalid leaves the waitlist (and a pending join request that is
// still open) in place, and a later move re-points both.
func TestTodayMoveRepointsWaitlistSpotAndPendingRequestOfInvalidSession(t *testing.T) {
	e := moveEnv(t)
	mustAnswer200(t, "Mark session invalid", e.Do(clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)))
	wantSessionState(t, e, liveSession, "invalid")
	if got := spotOwner(t, e, moveKaiSpot); got != moveKai {
		t.Fatalf("after Mark session invalid the spot belongs to %q, want Kai still", got)
	}
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, moveKai)))
	if got := spotOwner(t, e, moveKaiSpot); got != unaSaved {
		t.Errorf("spot of the invalid session belongs to %q, want Una", got)
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND club_player_id = $2`, moveKaiAsk, unaSaved); n != 1 {
		t.Errorf("pending join request of the invalid session was not re-pointed to Una")
	}
}

// A cancelled session is not finished, but its record is read-only too: its spots are re-pointed the same way.
func TestTodayMoveRepointsWaitlistSpotOfCancelledSession(t *testing.T) {
	e := moveEnv(t)
	moveInsertSpot(t, e, moveSpotMoved, session1, gus)
	mustAnswer200(t, "Cancel session", e.Do(clubRequest(e, t, "POST", "/api/sessions/"+session1+"/cancel", `{"reason":null}`)))
	wantSessionState(t, e, session1, "cancelled")
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, gus)))
	if got := spotOwner(t, e, moveSpotMoved); got != unaSaved {
		t.Errorf("spot of the cancelled session belongs to %q, want Una", got)
	}
}

// Control for BL-71: roster rows of sessions that finished BEFORE the move stay on the moved record, with their name, in done and invalid sessions.
func TestTodayMoveLeavesRosterRowsOfSessionsFinishedBeforeIt(t *testing.T) {
	e := moveEnv(t)
	mustAnswer200(t, "Mark session invalid", e.Do(clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)))
	mustAnswer200(t, "move", e.Do(moveRequest(e, t, halSaved)))
	for what, id := range map[string]string{"completed": moveHalDone, "invalid": moveHalLive} {
		if player, name := rosterOwner(t, e, id); player != halSaved || name != "Hal Guest" {
			t.Errorf("roster row of the %s session: on %s as %q, want it left on Hal", what, player, name)
		}
	}
	// The move did run: Hal's row of a prepared session is Una's now.
	if player, name := rosterOwner(t, e, "a7000000-0000-4000-8000-000000000001"); player != unaSaved || name != "Una Alonzo" {
		t.Errorf("roster row of the prepared session: on %s as %q, want it on Una", player, name)
	}
}

// moveWhileSessionEnds runs a move of Hal and, between its read of the roster rows and its update of the live session's row, ends that session
// through the API. The test holds a lock on that one roster row, as any other write on it would, so the move waits there; end must answer 200
// meanwhile. The row is locked FOR NO KEY UPDATE, which lets the end insert rows that reference it. It answers the move's reply.
func moveWhileSessionEnds(t *testing.T, e *writetest.Env, endedState string, end writetest.Request) *httptest.ResponseRecorder {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid() FROM session_players WHERE id = $1 FOR NO KEY UPDATE`, moveHalLive).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	move := moveRequest(e, t, halSaved)
	moved := make(chan *httptest.ResponseRecorder, 1)
	go func() { moved <- e.Do(move) }()
	waitFor(t, e, func() bool {
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
	})

	ended := make(chan *httptest.ResponseRecorder, 1)
	go func() { ended <- e.Do(end) }()
	select {
	case w := <-ended:
		mustAnswer200(t, "ending the session", w)
	case <-time.After(10 * time.Second):
		t.Fatal("ending the session never answered while the move waited")
	}
	wantSessionState(t, e, liveSession, endedState)
	if player, _ := rosterOwner(t, e, moveHalLive); player != halSaved {
		t.Fatalf("roster row is on %s when the session ended, want Hal still", player)
	}
	select {
	case w := <-moved:
		t.Fatalf("the move answered before the session ended: %d %s", w.Code, w.Body)
	default:
	}

	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-moved:
		return w
	case <-time.After(10 * time.Second):
		t.Fatal("the move never answered")
		return nil
	}
}

// BL-71 with Mark session invalid: the session is invalid by the time the move updates its roster row, and the row is re-pointed with a 200.
func TestTodayMoveRepointsRosterRowOfSessionMarkedInvalidDuringIt(t *testing.T) {
	e := moveEnv(t)
	w := moveWhileSessionEnds(t, e, "invalid", clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`))
	mustAnswer200(t, "move", w)
	wantSessionState(t, e, liveSession, "invalid")
	if player, name := rosterOwner(t, e, moveHalLive); player != unaSaved || name != "Una Alonzo" {
		t.Errorf("roster row of the session that ended: on %s as %q, want Una", player, name)
	}
	if player, _ := rosterOwner(t, e, moveHalDone); player != halSaved {
		t.Errorf("roster row of the session done last week moved to %s", player)
	}
}

// BL-71 with Session done, on a night with games: the roster row goes to the kept record while the match facts and the session summary written
// for that same row stay on the moved one.
func TestTodayMoveRepointsRosterRowOfSessionDoneDuringIt(t *testing.T) {
	e := finalizeEnv(t, "played")
	w := moveWhileSessionEnds(t, e, "completed", finalizeRequest(e, t, finalizeCmd1))
	mustAnswer200(t, "move", w)
	wantSessionState(t, e, liveSession, "completed")
	if player, name := rosterOwner(t, e, moveHalLive); player != unaSaved || name != "Una Alonzo" {
		t.Errorf("roster row of the session that ended: on %s as %q, want Una", player, name)
	}
	for _, table := range []string{"player_match_facts", "club_session_player_summaries"} {
		on := func(player string) int {
			return count(t, e, `SELECT count(*)::int FROM `+table+` WHERE session_player_id = $1 AND club_player_id = $2`, moveHalLive, player)
		}
		if hal, una := on(halSaved), on(unaSaved); hal == 0 || una != 0 {
			t.Errorf("%s of that roster row: %d on Hal and %d on Una, want all on Hal", table, hal, una)
		}
	}
}
