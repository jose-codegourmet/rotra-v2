package queuewrites_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// A Same person move racing the commands that end a session (BL-71). The move locks the sessions it changes before anything else, so a
// session ends wholly before the move, and everything of it stays on the moved record (Hal), or wholly after it, and everything is on the kept
// one (Una). A deliberate difference from the TypeScript, whose move locks no session (owner's decision, 2026-12-24).

const (
	moveRounds   = 20
	moveGateHost = "a5200000-0000-4000-8000-0000000000d1" // Jo's host row in the live session, frozen after Hal's (the freeze goes by id)
	moveJo       = "c6000000-0000-4000-8000-000000000009"
	moveUnaEmail = `SELECT pg_advisory_xact_lock(hashtext('email:una@example.test'))` // LockEmailAddress of Una's email
)

// moveEnding is a command that ends the live session, and whether Hal is a current host of it.
type moveEnding struct {
	name, state string
	host        bool
	end         func(e *writetest.Env, t *testing.T) writetest.Request
}

func moveEndings() []moveEnding {
	done := func(e *writetest.Env, t *testing.T) writetest.Request { return finalizeRequest(e, t, finalizeCmd1) }
	invalid := func(e *writetest.Env, t *testing.T) writetest.Request {
		return clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)
	}
	return []moveEnding{
		{name: "Session done, Hal a host", state: "completed", host: true, end: done},
		{name: "Session done, Hal no host", state: "completed", end: done},
		{name: "Mark session invalid, Hal a host", state: "invalid", host: true, end: invalid},
		{name: "Mark session invalid, Hal no host", state: "invalid", end: invalid},
	}
}

// moveRaceEnv is a night with games (the played scenario), Jo a host of it and Hal too when host is set; reseed puts it back.
func moveRaceEnv(t *testing.T, host bool) (e *writetest.Env, reseed func()) {
	t.Helper()
	var cf writetest.CaseFile
	writetest.ReadJSON(t, "testdata", "finalize.cases.json", &cf)
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	e = finalizeEnv(t, "played")
	hosts := func() {
		assigned := *at("2026-11-18T10:00:00Z")
		insertHosts(t, e, hostRow{id: moveGateHost, session: liveSession, player: moveJo, name: "Jo Guest", assigned: assigned})
		if host {
			insertHosts(t, e, hostRow{id: hostHal, session: liveSession, player: halSaved, name: "Hal Guest", assigned: assigned})
		}
	}
	hosts()
	return e, func() {
		e.Reseed(t, seed, cf.Scenarios["played"])
		hosts()
	}
}

// send runs a request on its own goroutine.
func send(e *writetest.Env, r writetest.Request) chan *httptest.ResponseRecorder {
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(r) }()
	return done
}

func answerOf(t *testing.T, what string, done chan *httptest.ResponseRecorder) *httptest.ResponseRecorder {
	t.Helper()
	select {
	case w := <-done:
		return w
	case <-time.After(15 * time.Second):
		t.Fatalf("%s never answered", what)
		return nil
	}
}

// waitBlocked waits until a transaction other than those of not waits on the one of pid, and answers its pid. The request must not answer first.
func waitBlocked(t *testing.T, e *writetest.Env, what string, done chan *httptest.ResponseRecorder, pid int, not ...int) int {
	t.Helper()
	blocked := 0
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("%s answered without waiting: %d %s", what, w.Code, w.Body)
		default:
		}
		blocked = count(t, e, `SELECT COALESCE(min(pid), 0)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid)) AND pid <> ALL($2::int[])`, pid, append([]int{}, not...))
		return blocked != 0
	})
	return blocked
}

// hold opens a transaction that runs a locking statement and answers its pid. The test commits it to let the others go on.
func hold(t *testing.T, e *writetest.Env, sql string, args ...any) (pgx.Tx, int) {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(e.Ctx) })
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	tag, err := tx.Exec(e.Ctx, sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	if tag.RowsAffected() != 1 {
		t.Fatalf("%s locked %d rows, want 1", sql, tag.RowsAffected())
	}
	return tx, pid
}

func letGo(t *testing.T, e *writetest.Env, tx pgx.Tx) {
	t.Helper()
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
}

// wantEndedOn checks that everything of Hal in the ended live session is on one record, player: his roster row and its name, his frozen host
// row if he was a host, and after Session done the match facts and the summary of the roster row. The move itself went through.
func wantEndedOn(t *testing.T, e *writetest.Env, ending moveEnding, player string) {
	t.Helper()
	name := map[string]string{halSaved: "Hal Guest", unaSaved: "Una Alonzo"}[player]
	wantSessionState(t, e, liveSession, ending.state)
	if got, gotName := rosterOwner(t, e, moveHalLive); got != player || gotName != name {
		t.Errorf("roster row of the ended session: on %s as %q, want %s as %q", got, gotName, player, name)
	}
	if ending.host {
		if got := readHost(t, e, hostHal); got.Player != player || got.Name != name || got.Frozen == nil || got.Removed != nil {
			t.Errorf("host row of the ended session: %+v, want it frozen on %s as %q", got, player, name)
		}
	}
	if ending.state == "completed" {
		for _, table := range []string{"player_match_facts", "club_session_player_summaries"} {
			all := count(t, e, `SELECT count(*)::int FROM `+table+` WHERE session_player_id = $1`, moveHalLive)
			on := count(t, e, `SELECT count(*)::int FROM `+table+` WHERE session_player_id = $1 AND club_player_id = $2`, moveHalLive, player)
			if all == 0 || on != all {
				t.Errorf("%s of the roster row: %d of %d on %s, want all of them", table, on, all, player)
			}
		}
	}
	if got, _ := rosterOwner(t, e, moveHalPrep); got != unaSaved {
		t.Errorf("roster row of the prepared session: on %s, want it on Una", got)
	}
}

// The end first: it holds the session's lock and waits on Jo's host row, which the test holds and the end freezes after it changed the state.
// The move, started then, waits for the end, finds the session ended and leaves all of it on Hal.
func TestMoveWaitsForASessionThatIsEnding(t *testing.T) {
	for _, ending := range moveEndings() {
		t.Run(ending.name, func(t *testing.T) {
			e, _ := moveRaceEnv(t, ending.host)
			end, move := ending.end(e, t), moveRequest(e, t, halSaved)
			tx, pid := hold(t, e, `SELECT 1 FROM session_hosts WHERE id = $1 FOR UPDATE`, moveGateHost)
			ended := send(e, end)
			endPid := waitBlocked(t, e, "ending the session", ended, pid)
			moved := send(e, move)
			waitBlocked(t, e, "the move", moved, endPid)
			letGo(t, e, tx)
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			mustAnswer200(t, "move", answerOf(t, "the move", moved))
			wantEndedOn(t, e, ending, halSaved)
		})
	}
}

// The move first: it holds the session's lock and waits on Hal's roster row there, which the test holds. The end, started then, waits for
// the move and ends the session with all of it on Una.
func TestSessionEndWaitsForAMove(t *testing.T) {
	for _, ending := range moveEndings() {
		t.Run(ending.name, func(t *testing.T) {
			e, _ := moveRaceEnv(t, ending.host)
			end, move := ending.end(e, t), moveRequest(e, t, halSaved)
			tx, pid := hold(t, e, `SELECT 1 FROM session_players WHERE id = $1 FOR NO KEY UPDATE`, moveHalLive)
			moved := send(e, move)
			movePid := waitBlocked(t, e, "the move", moved, pid)
			ended := send(e, end)
			waitBlocked(t, e, "ending the session", ended, movePid)
			letGo(t, e, tx)
			mustAnswer200(t, "move", answerOf(t, "the move", moved))
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			wantEndedOn(t, e, ending, unaSaved)
		})
	}
}

// together sends the move and the other request and answers what they got, or fails when one never answers. Every other round starts them at the
// same instant. The other request tends to reach the session first, so the rounds between give the move a head start of 2 to 10 milliseconds.
func together(t *testing.T, e *writetest.Env, round int, move, other writetest.Request) (moved, answered *httptest.ResponseRecorder) {
	t.Helper()
	first := send(e, move)
	if round%2 == 1 {
		time.Sleep(time.Duration(round%10+1) * time.Millisecond)
	}
	second := send(e, other)
	return answerOf(t, "the move", first), answerOf(t, "the other request", second)
}

// The move and the end together, for many rounds, with nothing held: no deadlock, both answer 200 and Hal's rows of the ended session
// are on one record, whichever went first.
func TestRaceMoveAndSessionEnd(t *testing.T) {
	for _, ending := range moveEndings() {
		if !ending.host {
			continue
		}
		t.Run(ending.name, func(t *testing.T) {
			e, reseed := moveRaceEnv(t, true)
			first := map[string]int{}
			for i := range moveRounds {
				reseed()
				moved, ended := together(t, e, i, moveRequest(e, t, halSaved), ending.end(e, t))
				if moved.Code != http.StatusOK || ended.Code != http.StatusOK {
					t.Fatalf("round %d: move %d %s | end %d %s, want both 200", i, moved.Code, moved.Body, ended.Code, ended.Body)
				}
				player, _ := rosterOwner(t, e, moveHalLive)
				if wantEndedOn(t, e, ending, player); t.Failed() {
					t.Fatalf("round %d", i)
				}
				first[map[string]string{halSaved: "end", unaSaved: "move"}[player]]++
			}
			t.Logf("%d rounds, who went first: %v", moveRounds, first)
		})
	}
}

// moveAndAdd is a move of Hal and a New player add, with the email of the move, to the live session Hal is on. The add is refused: the
// email is Una's.
func moveAndAdd(e *writetest.Env, t *testing.T, op int) (move, add writetest.Request) {
	t.Helper()
	return moveRequest(e, t, halSaved), ufBatchOf(e, t, smash, liveSession, op, map[string]any{"source": "new", "name": "Una Again", "email": "una@example.test"})
}

func wantMovedAndRefused(t *testing.T, round int, moved, added *httptest.ResponseRecorder) {
	t.Helper()
	if moved.Code != http.StatusOK || added.Code != http.StatusConflict {
		t.Fatalf("round %d: move %d %s | add %d %s, want 200 and 409", round, moved.Code, moved.Body, added.Code, added.Body)
	}
	if _, ok := errorFields(t, added)["email"]; !ok {
		t.Fatalf("round %d: the refusal does not name the email: %s", round, added.Body)
	}
}

// A New player add takes the email's lock under its session's lock, and the move takes the two in the same order.
func TestRaceMoveAndNewPlayerWithTheSameEmail(t *testing.T) {
	e, reseed := moveRaceEnv(t, false)
	for i := range moveRounds {
		reseed()
		move, add := moveAndAdd(e, t, 9000+i)
		moved, added := together(t, e, i, move, add)
		wantMovedAndRefused(t, i, moved, added)
	}
}

// The same made certain: the test holds the email's lock until the move waits for it and the add waits too. The move holds the session by
// then, so the add waits behind it. A move that took the email's lock first would wait for the session the add holds, and the add for the email.
func TestMoveLocksTheSessionBeforeTheEmail(t *testing.T) {
	e, _ := moveRaceEnv(t, false)
	move, add := moveAndAdd(e, t, 9100)
	tx, pid := hold(t, e, moveUnaEmail)
	moved := send(e, move)
	movePid := waitBlocked(t, e, "the move", moved, pid)
	added := send(e, add)
	waitBlocked(t, e, "the add", added, movePid)
	letGo(t, e, tx)
	wantMovedAndRefused(t, 0, answerOf(t, "the move", moved), answerOf(t, "the add", added))
}

// A row of Kai that appears in another open session after the move locked its sessions: the move runs again, holds that session too and moves
// the row. That it holds the session shows in Cancel session, which waits for the move at the session's lock while the test holds the new row.
func TestMoveRunsAgainForASessionItDidNotLock(t *testing.T) {
	const row = "a7000000-0000-4000-8000-0000000000e1"
	for _, c := range []struct {
		name, table string
		insert      func(t *testing.T, e *writetest.Env)
	}{
		{"roster row", "session_players", func(t *testing.T, e *writetest.Env) {
			moveInsertSlot(t, e, row, moveNoonSess, moveKai, "Kai Guest")
		}},
		{"waitlist spot", "session_waitlist", func(t *testing.T, e *writetest.Env) {
			moveInsertSpot(t, e, row, moveNoonSess, moveKai, "2026-11-19T00:00:00Z")
		}},
		{"host row", "session_hosts", func(t *testing.T, e *writetest.Env) {
			insertHosts(t, e, hostRow{id: row, session: moveNoonSess, player: moveKai, name: "Kai Guest", assigned: *at("2026-11-18T10:00:00Z")})
		}},
		{"join request", "session_join_requests", func(t *testing.T, e *writetest.Env) {
			insertAsk(t, e, row, moveNoonSess, moveKai, "Kai Guest")
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			e := moveEnv(t)
			move := moveRequest(e, t, moveKai)
			cancel := clubRequest(e, t, "POST", "/api/sessions/"+moveNoonSess+"/cancel", `{"reason":null}`)
			email, emailPid := hold(t, e, moveUnaEmail)
			moved := send(e, move)
			waitBlocked(t, e, "the move", moved, emailPid) // its sessions are locked; Noon Break is not one of them
			c.insert(t, e)
			held, heldPid := hold(t, e, `SELECT 1 FROM `+c.table+` WHERE id = $1 FOR NO KEY UPDATE`, row)
			letGo(t, e, email)
			movePid := waitBlocked(t, e, "the move", moved, heldPid)
			cancelled := send(e, cancel)
			waitsForSession(t, e, "Cancel session", waitBlocked(t, e, "Cancel session", cancelled, movePid))
			letGo(t, e, held)
			mustAnswer200(t, "move", answerOf(t, "the move", moved))
			mustAnswer200(t, "Cancel session", answerOf(t, "Cancel session", cancelled))
			if n := count(t, e, `SELECT count(*)::int FROM `+c.table+` WHERE id = $1 AND club_player_id = $2`, row, unaSaved); n != 1 {
				t.Errorf("the %s that appeared during the move is not on Una", c.name)
			}
			if got := spotOwner(t, e, moveKaiSpot); got != unaSaved {
				t.Errorf("Kai's spot in the live session belongs to %q, want Una", got)
			}
			wantSessionState(t, e, moveNoonSess, "cancelled")
		})
	}
}

// The runs are bounded: when each of the five finds a spot of Lee in one more open session, the move answers a server error and changes nothing.
// Each run waits for the email's lock after it locked its sessions; the test adds the next spot meanwhile and queues for the lock behind the move.
func TestMoveStopsAfterItsLastRun(t *testing.T) {
	const lee = "c6000000-0000-4000-8000-000000000012"
	sessions := []string{session1, session2, liveSession, "a3000000-0000-4000-8000-000000000005", moveNoonSess}
	e := moveEnv(t)
	leeSpots := func(player string) int {
		return count(t, e, `SELECT count(*)::int FROM session_waitlist WHERE club_player_id = $1 AND added_at = '2026-11-18T10:00:00Z'`, player)
	}
	events := count(t, e, `SELECT count(*)::int FROM live_update_events`)
	move := moveRequest(e, t, lee)
	tx, pid := hold(t, e, moveUnaEmail)
	moved := send(e, move)
	for i, session := range sessions {
		movePid := waitBlocked(t, e, "the move", moved, pid)
		moveInsertSpot(t, e, "a3300000-0000-4000-8000-0000000000e"+string(rune('1'+i)), session, lee, "2026-11-18T10:00:00Z")
		if i == len(sessions)-1 {
			break
		}
		next, err := e.Pool.Begin(e.Ctx)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = next.Rollback(e.Ctx) })
		var nextPid int
		if err := next.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&nextPid); err != nil {
			t.Fatal(err)
		}
		got := make(chan error, 1)
		go func() {
			_, err := next.Exec(e.Ctx, moveUnaEmail)
			got <- err
		}()
		waitBlocked(t, e, "the move", moved, pid, movePid)
		letGo(t, e, tx)
		select {
		case err := <-got:
			if err != nil {
				t.Fatal(err)
			}
		case <-time.After(15 * time.Second):
			t.Fatalf("run %d of the move never let the email's lock go", i+1)
		}
		tx, pid = next, nextPid
	}
	letGo(t, e, tx)
	if w := answerOf(t, "the move", moved); w.Code != http.StatusInternalServerError {
		t.Fatalf("the move answered %d: %s, want 500", w.Code, w.Body)
	}
	if n := leeSpots(lee); n != len(sessions) {
		t.Errorf("%d spots on Lee, want all %d", n, len(sessions))
	}
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NULL AND linked_to_club_player_id IS NULL`, lee); n != 1 {
		t.Error("Lee's record was hidden by a move that failed")
	}
	if n := count(t, e, `SELECT count(*)::int FROM live_update_events`); n != events {
		t.Errorf("%d live update events after a move that failed, want %d", n, events)
	}
	// With nothing added meanwhile, the same move goes through and adds its one event.
	mustAnswer200(t, "move", e.Do(move))
	if n := leeSpots(unaSaved); n != len(sessions) {
		t.Errorf("%d spots on Una, want all %d", n, len(sessions))
	}
	if n := count(t, e, `SELECT count(*)::int FROM live_update_events`); n != events+1 {
		t.Errorf("%d live update events after the move, want %d", n, events+1)
	}
}
