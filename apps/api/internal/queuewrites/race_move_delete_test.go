package queuewrites_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Delete saved player racing a Same person move and the commands of the sessions the record is in (BL-72). Both take the sessions of the
// record first, the same ones in the same order, so one of the two waits for the other to finish and then finds the record removed. Without
// that, the delete changed the live roster row first and the prepared ones after it, the move went by row id, and Postgres ended one of
// them as a deadlock (a 500). A record in no open session has no session to wait at: there they wait at the record's own lock (LockSavedPlayer),
// and the second finds the record removed.

const (
	deleteMoveRounds = 100
	deleteRounds     = 20

	moveLee        = "c6000000-0000-4000-8000-000000000012" // a guest in no session, with no pending request
	moveHalPrep2   = "a7000000-0000-4000-8000-000000000002" // Hal's roster row in the prepared session2
	moveIvyPrep2   = "a7000000-0000-4000-8000-000000000003"
	moveIvyLive    = "a7000000-0000-4000-8000-000000000005"
	moveMidnight   = "a3000000-0000-4000-8000-000000000005" // Midnight Run, prepared, with nobody on its roster
	moveHalRequest = "a3700000-0000-4000-8000-000000000001" // Hal's open match request in the live session: a delete of Hal closes it
	moveHalAsk     = "a3400000-0000-4000-8000-0000000000f1"
	moveHalNight   = "a3300000-0000-4000-8000-0000000000f2" // Hal's spot in Midnight Run: its id is after that of his spot in Noon Break
	moveHalNoon    = "a3300000-0000-4000-8000-0000000000f1"
)

func deleteRequest(e *writetest.Env, t *testing.T, player string) writetest.Request {
	t.Helper()
	return clubRequest(e, t, "DELETE", "/api/club/players/"+player, "")
}

// insertAsk is a pending request of a guest record to join a session from its waitlist.
func insertAsk(t *testing.T, e *writetest.Env, id, session, player, name string) {
	t.Helper()
	e.Exec(t, `INSERT INTO session_join_requests (id, club_id, session_id, name, stated_band, placement, status, requested_at, club_player_id, created_at, updated_at, revision)
VALUES ($1, $2, $3, $4, 'unsure', 'from_waitlist', 'pending', $6, $5, $6, $6, 1)`, id, smashClub, session, name, player, *at("2026-11-19T02:00:00Z"))
}

// rowOf is a whole row as text.
func rowOf(t *testing.T, e *writetest.Env, table, id string) string {
	t.Helper()
	var row string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT to_jsonb(r)::text FROM `+table+` r WHERE id = $1`, id).Scan(&row); err != nil {
		t.Fatalf("read %s of %s: %v", id, table, err)
	}
	return row
}

// deadlocksOf is how many deadlocks Postgres has ended in the test's database. A connection reports its own late (up to 10 seconds while it is
// idle) but always before it is gone, so the pool's connections are closed first.
func deadlocksOf(t *testing.T, e *writetest.Env) int {
	t.Helper()
	e.Pool.Reset()
	waitFor(t, e, func() bool {
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()`) == 0
	})
	return count(t, e, `SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`)
}

func wantNoDeadlockSince(t *testing.T, e *writetest.Env, before int) {
	t.Helper()
	if n := deadlocksOf(t, e) - before; n != 0 {
		t.Errorf("Postgres ended %d deadlocks, want none", n)
	}
}

// waitsForSession checks that the transaction of pid waits for a session row: at a session command's lock, or at the first statement of a move or a
// delete. It must be called while the test still blocks them.
func waitsForSession(t *testing.T, e *writetest.Env, what string, pid int) {
	t.Helper()
	var query string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT query FROM pg_stat_activity WHERE pid = $1`, pid).Scan(&query); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(query, "name: LockQueueSession ") && !strings.Contains(query, "name: LockSessionsOf") {
		t.Errorf("%s does not wait at the session's lock but at %.60q", what, query)
	}
}

// wantDeleted404 and wantMoved404 are the answers of the one that came second: those for a record that is removed.
func wantDeleted404(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != http.StatusNotFound || len(errorFields(t, w)) != 0 {
		t.Errorf("delete after the move: %d %s, want 404 with no field", w.Code, w.Body)
	}
}

func wantMoved404(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != http.StatusNotFound || errorFields(t, w)["player"] != "Player not available." {
		t.Errorf("move after the delete: %d %s, want 404 Player not available.", w.Code, w.Body)
	}
}

// halEverywhere gives Hal, who has roster rows in two prepared sessions and the live one, a waitlist spot in two more prepared sessions, and the
// live session's host row and a pending request there.
func halEverywhere(t *testing.T, e *writetest.Env) {
	t.Helper()
	moveInsertSpot(t, e, moveHalNight, moveMidnight, halSaved, "2026-11-18T10:00:00Z")
	moveInsertSpot(t, e, moveHalNoon, moveNoonSess, halSaved, "2026-11-18T10:00:00Z")
	insertHosts(t, e, hostRow{id: hostHal, session: liveSession, player: halSaved, name: "Hal Guest", assigned: *at("2026-11-18T10:00:00Z")})
	insertAsk(t, e, moveHalAsk, liveSession, halSaved, "Hal Guest")
}

// halRows is every row of Hal that a move or a delete may change, each in a few words.
func halRows(t *testing.T, e *writetest.Env) map[string]string {
	t.Helper()
	rows, err := e.Pool.Query(e.Ctx, `
SELECT id::text, concat_ws(' ', club_player_id, name_snapshot, 'present=' || present, 'released=' || COALESCE(release_reason::text, 'no'), 'r' || revision) FROM session_players WHERE id = ANY($1)
UNION ALL SELECT id::text, club_player_id::text FROM session_waitlist WHERE id = ANY($1)
UNION ALL SELECT id::text, concat_ws(' ', club_player_id, name_snapshot, 'ended=' || (removed_at IS NOT NULL), 'r' || revision) FROM session_hosts WHERE id = ANY($1)
UNION ALL SELECT id::text, concat_ws(' ', club_player_id, status, 'r' || revision) FROM session_join_requests WHERE id = ANY($1)
UNION ALL SELECT id::text, concat_ws(' ', 'removed=' || (removed_at IS NOT NULL), 'linked=' || COALESCE(linked_to_club_player_id::text, 'no'), 'r' || revision) FROM club_players WHERE id = ANY($1)`,
		[]string{moveHalPrep, moveHalPrep2, moveHalLive, moveHalDone, moveHalNight, moveHalNoon, hostHal, moveHalAsk, halSaved})
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, row string
		if err := rows.Scan(&id, &row); err != nil {
			t.Fatal(err)
		}
		out[id] = row
	}
	if rows.Err() != nil {
		t.Fatal(rows.Err())
	}
	return out
}

// wantHalRows checks all of Hal's rows of halEverywhere after a move and a delete of him: as the move alone leaves them, or as the delete alone does. In
// the seed his prepared rows are at revision 2, the live and the finished one at 3.
func wantHalRows(t *testing.T, e *writetest.Env, movedFirst bool) {
	t.Helper()
	want := map[string]string{
		moveHalPrep:  halSaved + " Hal Guest present=false released=removed r3",
		moveHalPrep2: halSaved + " Hal Guest present=false released=removed r3",
		moveHalLive:  halSaved + " Hal Guest present=false released=no r4",
		moveHalDone:  halSaved + " Hal Guest present=true released=no r3",
		hostHal:      halSaved + " Hal Guest ended=false r1",
		moveHalAsk:   halSaved + " pending r1",
		halSaved:     "removed=true linked=no r2",
	}
	onUna := 0
	if movedFirst {
		want = map[string]string{
			moveHalPrep:  unaSaved + " Una Alonzo present=false released=no r3",
			moveHalPrep2: unaSaved + " Una Alonzo present=false released=no r3",
			moveHalLive:  unaSaved + " Una Alonzo present=true released=no r4",
			moveHalDone:  halSaved + " Hal Guest present=true released=no r3",
			moveHalNight: unaSaved,
			moveHalNoon:  unaSaved,
			hostHal:      unaSaved + " Una Alonzo ended=false r2",
			moveHalAsk:   unaSaved + " pending r2",
			halSaved:     "removed=true linked=" + unaSaved + " r2",
		}
		onUna = 7
	}
	got := halRows(t, e)
	for id := range want {
		if got[id] != want[id] {
			t.Errorf("row %s: %q, want %q", id, got[id], want[id])
		}
	}
	for id := range got {
		if want[id] == "" {
			t.Errorf("row %s: %q, want it gone", id, got[id])
		}
	}
	if n := count(t, e, `SELECT (SELECT count(*) FROM session_players WHERE club_player_id = $1)::int + (SELECT count(*) FROM session_waitlist WHERE club_player_id = $1)::int
 + (SELECT count(*) FROM session_hosts WHERE club_player_id = $1)::int + (SELECT count(*) FROM session_join_requests WHERE club_player_id = $1)::int`, unaSaved); n != onUna {
		t.Errorf("%d rows on Una, want %d", n, onUna)
	}
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NULL AND revision = 1`, unaSaved); n != 1 {
		t.Error("Una's own record changed")
	}
}

// The deadlock made certain, the delete first: it waits on Hal's match request, which the test holds, after it changed his live roster row. The
// move started then must wait for the delete before it touches a row. Let go, the delete goes through and the move finds Hal removed.
func TestMoveWaitsForADelete(t *testing.T) {
	e := moveEnv(t)
	halEverywhere(t, e)
	before := deadlocksOf(t, e)
	del, move := deleteRequest(e, t, halSaved), moveRequest(e, t, halSaved)
	tx, pid := hold(t, e, `SELECT 1 FROM session_match_requests WHERE id = $1 FOR UPDATE`, moveHalRequest)
	deleted := send(e, del)
	deletePid := waitBlocked(t, e, "the delete", deleted, pid)
	moved := send(e, move)
	waitsForSession(t, e, "the move", waitBlocked(t, e, "the move", moved, deletePid))
	letGo(t, e, tx)
	dw, mw := answerOf(t, "the delete", deleted), answerOf(t, "the move", moved)
	if dw.Code != http.StatusOK {
		t.Errorf("delete: %d %s, want 200", dw.Code, dw.Body)
	}
	wantMoved404(t, mw)
	wantHalRows(t, e, false)
	wantNoDeadlockSince(t, e, before)
}

// The other way round: the move waits on Hal's live roster row, the last of the three it moves, and the delete started then waits for the move.
func TestDeleteWaitsForAMove(t *testing.T) {
	e := moveEnv(t)
	halEverywhere(t, e)
	before := deadlocksOf(t, e)
	del, move := deleteRequest(e, t, halSaved), moveRequest(e, t, halSaved)
	tx, pid := hold(t, e, `SELECT 1 FROM session_players WHERE id = $1 FOR NO KEY UPDATE`, moveHalLive)
	moved := send(e, move)
	movePid := waitBlocked(t, e, "the move", moved, pid)
	deleted := send(e, del)
	waitsForSession(t, e, "the delete", waitBlocked(t, e, "the delete", deleted, movePid))
	letGo(t, e, tx)
	mw, dw := answerOf(t, "the move", moved), answerOf(t, "the delete", deleted)
	if mw.Code != http.StatusOK {
		t.Errorf("move: %d %s, want 200", mw.Code, mw.Body)
	}
	wantDeleted404(t, dw)
	wantHalRows(t, e, true)
	wantNoDeadlockSince(t, e, before)
}

// headStart sends the two requests, a first in even rounds and b first in odd ones, the second 0 to 4 milliseconds later, and answers what they got.
func headStart(t *testing.T, e *writetest.Env, round int, a, b writetest.Request) (first, second *httptest.ResponseRecorder) {
	t.Helper()
	wait := time.Duration(round/2%5) * time.Millisecond
	if round%2 == 1 {
		bs := send(e, b)
		time.Sleep(wait)
		as := send(e, a)
		return answerOf(t, "the first request", as), answerOf(t, "the second request", bs)
	}
	as := send(e, a)
	time.Sleep(wait)
	bs := send(e, b)
	return answerOf(t, "the first request", as), answerOf(t, "the second request", bs)
}

// Both together, for many rounds, with nothing held: one goes through whole and the other finds Hal removed, and no row is left half way.
func TestRaceMoveAndDeleteOfOneRecord(t *testing.T) {
	e := moveEnv(t)
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	before := deadlocksOf(t, e)
	first, crashes := map[string]int{}, 0
	for i := range deleteMoveRounds {
		e.Reseed(t, seed, nil)
		halEverywhere(t, e)
		moved, deleted := headStart(t, e, i, moveRequest(e, t, halSaved), deleteRequest(e, t, halSaved))
		switch {
		case moved.Code >= 500 || deleted.Code >= 500:
			t.Errorf("round %d: move %d, delete %d", i, moved.Code, deleted.Code)
			crashes++
		case moved.Code == http.StatusOK:
			first["move"]++
			wantDeleted404(t, deleted)
			wantHalRows(t, e, true)
		case deleted.Code == http.StatusOK:
			first["delete"]++
			wantMoved404(t, moved)
			wantHalRows(t, e, false)
		default:
			t.Errorf("round %d: move %d %s | delete %d %s, want one 200", i, moved.Code, moved.Body, deleted.Code, deleted.Body)
		}
		// A round with wrong rows does not stop the race at once, so that a deadlock shows as well, as the server error it is.
		if t.Failed() && (crashes == 3 || i >= 20) {
			t.Errorf("stopped after round %d", i)
			break
		}
	}
	t.Logf("who went first: %v; server errors: %d", first, crashes)
	if !t.Failed() && (first["move"] == 0 || first["delete"] == 0) {
		t.Errorf("one of the two always went first: %v", first)
	}
	wantNoDeadlockSince(t, e, before)
}

// Lee is in no open session, so no session row makes the two wait. The test holds Lee's record, the last thing the first of them writes; the second
// waits for the first at the record's own lock. The first goes through and the other changes nothing.
func TestMoveAndDeleteOfARecordInNoSession(t *testing.T) {
	for _, first := range []string{"move", "delete"} {
		t.Run(first+" first", func(t *testing.T) {
			e := moveEnv(t)
			reqs := map[string]writetest.Request{"move": moveRequest(e, t, moveLee), "delete": deleteRequest(e, t, moveLee)}
			second := map[string]string{"move": "delete", "delete": "move"}[first]
			events := count(t, e, `SELECT count(*)::int FROM live_update_events`)
			tx, pid := hold(t, e, `SELECT 1 FROM club_players WHERE id = $1 FOR NO KEY UPDATE`, moveLee)
			a := send(e, reqs[first])
			aPid := waitBlocked(t, e, "the "+first, a, pid)
			b := send(e, reqs[second])
			waitBlocked(t, e, "the "+second, b, aPid)
			letGo(t, e, tx)
			mustAnswer200(t, first, answerOf(t, "the "+first, a))
			bw := answerOf(t, "the "+second, b)
			link := "no"
			if first == "move" {
				link = unaSaved
				wantDeleted404(t, bw)
			} else {
				wantMoved404(t, bw)
			}
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL AND COALESCE(linked_to_club_player_id::text, 'no') = $2 AND revision = 2`, moveLee, link); n != 1 {
				t.Errorf("Lee's record: %s, want it as the %s left it", rowOf(t, e, "club_players", moveLee), first)
			}
			if n := count(t, e, `SELECT count(*)::int FROM live_update_events`); n != events+1 {
				t.Errorf("%d live update events, want the one of the %s", n-events, first)
			}
		})
	}
}

// A row of Lee that appears in another open session after the delete locked its sessions: the delete runs again, holds that session too and
// takes the row away. The test holds Lee's one session until the delete waits for it, adds the row meanwhile, and shows that the delete
// holds the other session with a command of that session, which waits for the delete at its lock.
func TestDeleteRunsAgainForASessionItDidNotLock(t *testing.T) {
	const (
		row  = "a7000000-0000-4000-8000-0000000000e1"
		spot = "a3300000-0000-4000-8000-0000000000e2" // Lee's spot in the prepared session1
	)
	cancel := func(e *writetest.Env, t *testing.T) writetest.Request {
		return clubRequest(e, t, "POST", "/api/sessions/"+moveNoonSess+"/cancel", `{"reason":null}`)
	}
	for _, c := range []struct {
		name, table string
		insert      func(t *testing.T, e *writetest.Env)
		other       func(e *writetest.Env, t *testing.T) writetest.Request
		left        string // how many rows the delete leaves as it should
	}{
		{"prepared roster row", "session_players", func(t *testing.T, e *writetest.Env) {
			moveInsertSlot(t, e, row, moveNoonSess, moveLee, "Lee Guest")
		}, cancel, `SELECT count(*)::int FROM session_players WHERE id = $1 AND release_reason = 'removed'`},
		{"live roster row", "session_players", func(t *testing.T, e *writetest.Env) {
			moveInsertSlot(t, e, row, liveSession, moveLee, "Lee Guest")
			e.Exec(t, `UPDATE session_players SET present = true WHERE id = $1`, row)
		}, func(e *writetest.Env, t *testing.T) writetest.Request {
			return clubRequest(e, t, "POST", "/api/sessions/"+liveSession+"/invalid", `{"reason":"Power cut"}`)
		}, `SELECT count(*)::int FROM session_players WHERE id = $1 AND NOT present AND released_at IS NULL`},
		{"waitlist spot", "session_waitlist", func(t *testing.T, e *writetest.Env) {
			moveInsertSpot(t, e, row, moveNoonSess, moveLee, "2026-11-19T00:00:00Z")
		}, cancel, `SELECT 1 - count(*)::int FROM session_waitlist WHERE id = $1`},
	} {
		t.Run(c.name, func(t *testing.T) {
			e := moveEnv(t)
			moveInsertSpot(t, e, spot, session1, moveLee, "2026-11-18T10:00:00Z")
			del, other := deleteRequest(e, t, moveLee), c.other(e, t)
			session, sessionPid := hold(t, e, `SELECT 1 FROM queue_sessions WHERE id = $1 FOR NO KEY UPDATE`, session1)
			deleted := send(e, del)
			waitBlocked(t, e, "the delete", deleted, sessionPid) // its first statement began, and does not see the row that comes now
			c.insert(t, e)
			held, heldPid := hold(t, e, `SELECT 1 FROM `+c.table+` WHERE id = $1 FOR NO KEY UPDATE`, row)
			letGo(t, e, session)
			deletePid := waitBlocked(t, e, "the delete", deleted, heldPid)
			answered := send(e, other)
			waitsForSession(t, e, "the other command", waitBlocked(t, e, "the other command", answered, deletePid))
			letGo(t, e, held)
			mustAnswer200(t, "delete", answerOf(t, "the delete", deleted))
			mustAnswer200(t, "the other command", answerOf(t, "the other command", answered))
			if n := count(t, e, c.left, row); n != 1 {
				t.Errorf("the %s that appeared during the delete was not taken away", c.name)
			}
			if got := spotOwner(t, e, spot); got != "" {
				t.Errorf("Lee's spot in session1 is still there, on %s", got)
			}
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL`, moveLee); n != 1 {
				t.Error("Lee's record was not removed")
			}
		})
	}
}

// deletedHal checks what a delete of Hal leaves whatever ran beside it: his prepared slots released, no spot, his record removed and not linked.
func deletedHal(t *testing.T, e *writetest.Env) {
	t.Helper()
	for sql, want := range map[string]int{
		`SELECT count(*)::int FROM session_players p JOIN queue_sessions s ON s.id = p.session_id WHERE p.club_player_id = $1 AND s.state = 'prepared' AND p.release_reason = 'removed'`: 2,
		`SELECT count(*)::int FROM session_players p JOIN queue_sessions s ON s.id = p.session_id WHERE p.club_player_id = $1 AND s.state = 'prepared' AND p.released_at IS NULL`:        0,
		`SELECT count(*)::int FROM session_waitlist WHERE club_player_id = $1`:                                                                                                           0,
		`SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL AND linked_to_club_player_id IS NULL AND revision = 2`:                                          1,
	} {
		if got := count(t, e, sql, halSaved); got != want {
			t.Errorf("%s: %d, want %d", sql, got, want)
		}
	}
}

// Delete and the end of the live session, the end first: it changed the state and waits on Jo's host row, which the test holds. The delete waits
// for it, and leaves the ended session's roster row as the end left it.
func TestDeleteWaitsForASessionThatIsEnding(t *testing.T) {
	for _, ending := range moveEndings() {
		if !ending.host {
			continue
		}
		t.Run(ending.name, func(t *testing.T) {
			e, _ := moveRaceEnv(t, true)
			end, del := ending.end(e, t), deleteRequest(e, t, halSaved)
			row := rowOf(t, e, "session_players", moveHalLive)
			tx, pid := hold(t, e, `SELECT 1 FROM session_hosts WHERE id = $1 FOR UPDATE`, moveGateHost)
			ended := send(e, end)
			endPid := waitBlocked(t, e, "ending the session", ended, pid)
			deleted := send(e, del)
			waitsForSession(t, e, "the delete", waitBlocked(t, e, "the delete", deleted, endPid))
			letGo(t, e, tx)
			mustAnswer200(t, "ending the session", answerOf(t, "ending the session", ended))
			mustAnswer200(t, "delete", answerOf(t, "the delete", deleted))
			wantSessionState(t, e, liveSession, ending.state)
			if got := rowOf(t, e, "session_players", moveHalLive); got != row {
				t.Errorf("Hal's roster row of the ended session changed:\n%s\nwas\n%s", got, row)
			}
			deletedHal(t, e)
		})
	}
}

// Delete beside each command that shares its sessions, for many rounds with nothing held: both always go through, with no deadlock.
func TestRaceDeleteAndOtherCommands(t *testing.T) {
	type race struct {
		name  string
		other func(e *writetest.Env, t *testing.T, round int) writetest.Request
		check func(t *testing.T, e *writetest.Env, round int)
		ends  bool // the other command ends the live session, so a delete that comes after it leaves Hal's roster row there alone
	}
	email := func(round int) string { return "new" + string(rune('a'+round)) + "@example.test" }
	races := []race{
		{name: "New player add", other: func(e *writetest.Env, t *testing.T, round int) writetest.Request {
			return ufBatchOf(e, t, smash, liveSession, 9200+round, map[string]any{"source": "new", "name": "Nia New", "email": email(round)})
		}, check: func(t *testing.T, e *writetest.Env, round int) {
			if n := count(t, e, `SELECT count(*)::int FROM club_players c JOIN shared_player_entries s ON s.id = c.shared_entry_id WHERE s.email = $1 AND c.removed_at IS NULL
 AND EXISTS (SELECT 1 FROM session_players p WHERE p.club_player_id = c.id AND p.session_id = $2 UNION ALL SELECT 1 FROM session_waitlist w WHERE w.club_player_id = c.id AND w.session_id = $2)`, email(round), liveSession); n != 1 {
				t.Errorf("%d new players with a place in the live session, want 1", n)
			}
		}},
		{name: "Delete of another player of the same sessions", other: func(e *writetest.Env, t *testing.T, _ int) writetest.Request {
			return deleteRequest(e, t, ivySaved)
		}, check: func(t *testing.T, e *writetest.Env, _ int) {
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL`, ivySaved); n != 1 {
				t.Error("Ivy's record was not removed")
			}
			if n := count(t, e, `SELECT count(*)::int FROM session_players WHERE id = $1 AND release_reason = 'removed'`, moveIvyPrep2); n != 1 {
				t.Error("Ivy's prepared slot was not released")
			}
			if n := count(t, e, `SELECT count(*)::int FROM session_players WHERE id = $1 AND NOT present AND released_at IS NULL`, moveIvyLive); n != 1 {
				t.Error("Ivy is not away in the live session")
			}
		}},
		{name: "Same person move of another player of the same sessions", other: func(e *writetest.Env, t *testing.T, _ int) writetest.Request {
			return moveRequest(e, t, ivySaved)
		}, check: func(t *testing.T, e *writetest.Env, _ int) {
			for _, id := range []string{moveIvyPrep2, moveIvyLive} {
				if player, name := rosterOwner(t, e, id); player != unaSaved || name != "Una Alonzo" {
					t.Errorf("Ivy's roster row %s: on %s as %q, want it on Una", id, player, name)
				}
			}
			if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL AND linked_to_club_player_id = $2`, ivySaved, unaSaved); n != 1 {
				t.Error("Ivy's record does not point to Una")
			}
		}},
	}
	for _, ending := range moveEndings() {
		if ending.host {
			races = append(races, race{
				name: ending.name, ends: true,
				other: func(e *writetest.Env, t *testing.T, _ int) writetest.Request { return ending.end(e, t) },
				check: func(t *testing.T, e *writetest.Env, _ int) { wantSessionState(t, e, liveSession, ending.state) },
			})
		}
	}
	for _, r := range races {
		t.Run(r.name, func(t *testing.T) {
			e, reseed := moveRaceEnv(t, true)
			before := deadlocksOf(t, e)
			away, kept := 0, 0
			for i := range deleteRounds {
				reseed()
				row := rowOf(t, e, "session_players", moveHalLive)
				events := count(t, e, `SELECT COALESCE(max(id), 0)::int FROM live_update_events`)
				deleted, other := headStart(t, e, i, deleteRequest(e, t, halSaved), r.other(e, t, i))
				if deleted.Code != http.StatusOK || other.Code != http.StatusOK {
					t.Errorf("round %d: delete %d %s | %s %d %s, want both 200", i, deleted.Code, deleted.Body, r.name, other.Code, other.Body)
					break
				}
				// The delete marks Hal away once (the seed's revision 3 becomes 4), or came after the end and left the row alone. Each adds its event
				// while it holds the session, so the events show who came first.
				endFirst := r.ends && count(t, e, `SELECT count(*)::int FROM live_update_events d WHERE d.id > $1 AND d.session_id IS NULL
 AND d.id > (SELECT min(s.id) FROM live_update_events s WHERE s.id > $1 AND s.session_id = $2)`, events, liveSession) > 0
				if endFirst {
					kept++
					if got := rowOf(t, e, "session_players", moveHalLive); got != row {
						t.Errorf("Hal's roster row of a session that ended first changed:\n%s\nwas\n%s", got, row)
					}
				} else {
					away++
					if n := count(t, e, `SELECT count(*)::int FROM session_players WHERE id = $1 AND club_player_id = $2 AND NOT present AND released_at IS NULL AND revision = 4`, moveHalLive, halSaved); n != 1 {
						t.Errorf("Hal's live roster row: %s, want him away", rowOf(t, e, "session_players", moveHalLive))
					}
				}
				deletedHal(t, e)
				if r.check(t, e, i); t.Failed() {
					t.Fatalf("round %d", i)
				}
			}
			t.Logf("the delete marked Hal away in %d rounds, and came after the end in %d", away, kept)
			wantNoDeadlockSince(t, e, before)
		})
	}
}
