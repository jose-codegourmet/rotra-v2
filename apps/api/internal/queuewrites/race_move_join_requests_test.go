package queuewrites_test

import (
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A Same person move of a record that has nothing in the live session but a pending join request, racing the commands that end the session. The
// move locks that session too, so the request stays on the moved record (Kai) as it is when the session ended first, and is on the kept one
// (Una) when the move came first. Session done and Mark session invalid both leave the request pending.

// askOnlyEnv is moveRaceEnv with Kai's waitlist spot gone: his pending request is his only row in the live session.
func askOnlyEnv(t *testing.T) *writetest.Env {
	t.Helper()
	e, _ := moveRaceEnv(t, false)
	e.Exec(t, `DELETE FROM session_waitlist WHERE id = $1`, moveKaiSpot)
	if n := count(t, e, `SELECT (SELECT count(*) FROM session_players WHERE club_player_id = $1)::int + (SELECT count(*) FROM session_waitlist WHERE club_player_id = $1)::int
 + (SELECT count(*) FROM session_hosts WHERE club_player_id = $1)::int`, moveKai); n != 0 {
		t.Fatalf("Kai has %d roster rows, waitlist spots and host rows, want none", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND session_id = $2 AND club_player_id = $3 AND status = 'pending'`, moveKaiAsk, liveSession, moveKai); n != 1 {
		t.Fatal("Kai has no pending request in the live session")
	}
	return e
}

// The end first: it changed the state and waits on Jo's host row, which the test holds. The move waits for it and leaves the request alone.
func TestMoveOfAJoinRequestWaitsForASessionThatIsEnding(t *testing.T) {
	for _, ending := range moveEndings() {
		if ending.host {
			continue
		}
		t.Run(ending.name, func(t *testing.T) {
			e := askOnlyEnv(t)
			end, move := ending.end(e, t), moveRequest(e, t, moveKai)
			row := rowOf(t, e, "session_join_requests", moveKaiAsk)
			tx, pid := hold(t, e, `SELECT 1 FROM session_hosts WHERE id = $1 FOR UPDATE`, moveGateHost)
			ended := send(e, end)
			endPid := waitBlocked(t, e, "ending the session", ended, pid)
			moved := send(e, move)
			waitsForSession(t, e, "the move", waitBlocked(t, e, "the move", moved, endPid))
			letGo(t, e, tx)
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			mustAnswer200(t, "move", answerOf(t, "the move", moved))
			wantSessionState(t, e, liveSession, ending.state)
			if got := rowOf(t, e, "session_join_requests", moveKaiAsk); got != row {
				t.Errorf("the request of the ended session changed:\n%s\nwas\n%s", got, row)
			}
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND linked_to_club_player_id = $2`, moveKai, unaSaved); n != 1 {
				t.Error("Kai's record does not point to Una")
			}
		})
	}
}

// The move first: it re-pointed the request and waits on Kai's record, which the test holds. The end waits for the move at the session's lock.
func TestSessionEndWaitsForAMoveOfAJoinRequest(t *testing.T) {
	for _, ending := range moveEndings() {
		if ending.host {
			continue
		}
		t.Run(ending.name, func(t *testing.T) {
			e := askOnlyEnv(t)
			end, move := ending.end(e, t), moveRequest(e, t, moveKai)
			tx, pid := hold(t, e, `SELECT 1 FROM club_players WHERE id = $1 FOR NO KEY UPDATE`, moveKai)
			moved := send(e, move)
			movePid := waitBlocked(t, e, "the move", moved, pid)
			ended := send(e, end)
			waitsForSession(t, e, "ending the session", waitBlocked(t, e, "ending the session", ended, movePid))
			letGo(t, e, tx)
			mustAnswer200(t, "move", answerOf(t, "the move", moved))
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			wantSessionState(t, e, liveSession, ending.state)
			if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'pending' AND club_player_id = $2 AND revision = 2`, moveKaiAsk, unaSaved); n != 1 {
				t.Errorf("the request: %s, want it pending on Una at revision 2", rowOf(t, e, "session_join_requests", moveKaiAsk))
			}
		})
	}
}

// A Player cancels a request without a lock on its session, so the move can list it as pending and then wait for the cancel. It stays cancelled,
// on the moved record, as the cancel left it.
func TestMoveLeavesAJoinRequestCancelledMeanwhile(t *testing.T) {
	e := askOnlyEnv(t)
	move := moveRequest(e, t, moveKai)
	tx, pid := hold(t, e, `UPDATE session_join_requests SET status = 'cancelled', decided_at = requested_at, revision = revision + 1 WHERE id = $1`, moveKaiAsk)
	moved := send(e, move)
	waitBlocked(t, e, "the move", moved, pid)
	letGo(t, e, tx)
	mustAnswer200(t, "move", answerOf(t, "the move", moved))
	if n := count(t, e, `SELECT count(*)::int FROM session_join_requests WHERE id = $1 AND status = 'cancelled' AND club_player_id = $2 AND revision = 2`, moveKaiAsk, moveKai); n != 1 {
		t.Errorf("the request: %s, want it cancelled on Kai at revision 2", rowOf(t, e, "session_join_requests", moveKaiAsk))
	}
}
