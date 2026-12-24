package queuewrites_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Adding a saved player from the saved list (the single add and the roster batch) beside Delete saved player, Rename and the Same person move of
// that record (BL-75). The add puts the record in a session it was not in, so no session makes the two wait: they wait for each other at the record's
// own lock. Before, a delete or a move left a live slot on the removed record, and a rename left the new entry the old name.

const (
	leeNoon     = "a7000000-0000-4000-8000-0000000000e3"                // a slot of Lee in Noon Break, for a rename of him to wait on
	freshEmail  = "newcomer@example.test"                               // nobody's email
	gateForAdd  = `SELECT 1 FROM club_players WHERE id = $1 FOR UPDATE` // the add's inserts refer to the record: only FOR UPDATE holds them
	gateEmail   = `SELECT pg_advisory_xact_lock(hashtext('email:' || $1::text))`
	gateLock    = `SELECT pg_advisory_xact_lock(hashtextextended('club-player:' || $1::text, 0))` // LockSavedPlayer
	addedAnswer = `201 {"rosterEntry":`
	batchAnswer = `200 {"results":`
)

// savedAdd is Smash's add of a saved player to a session, by the single route or as a batch of one.
func savedAdd(session, player string, batch bool) func(*writetest.Env, *testing.T) writetest.Request {
	return func(e *writetest.Env, t *testing.T) writetest.Request {
		if batch {
			return osBatch(e, t, smash, session, 9400, nil, player)
		}
		return clubRequest(e, t, "POST", "/api/sessions/"+session+"/roster",
			`{"source":"saved","operationId":"b1000000-0000-4000-8000-000000009400","clubPlayerId":"`+player+`","level":"`+level+`"}`)
	}
}

// waitQuick polls every 2 milliseconds, for up to 5 seconds: the rounds of a race wait too often for waitFor.
func waitQuick(t *testing.T, ready func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); !ready(); time.Sleep(2 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting")
		}
	}
}

// overlap is headStart with the overlap made certain in every round: the first command (a in even rounds, b in odd ones) waits half way on its gate,
// which the test holds, when the second starts. The gate opens 0 to 2 milliseconds later, or, in three rounds of five, when the second has gone as far
// as it can: it answered, or waits too.
func (p recordPair) overlap(t *testing.T, e *writetest.Env, round int, a, b writetest.Request) (*httptest.ResponseRecorder, *httptest.ResponseRecorder) {
	t.Helper()
	first, second, gate := a, b, p.gateA
	if round%2 == 1 {
		first, second, gate = b, a, p.gateB
	}
	tx, pid := hold(t, e, gate[0], gate[1])
	one := send(e, first)
	onePid := 0
	waitQuick(t, func() bool {
		if len(one) != 0 {
			t.Fatalf("round %d: the first command answered without waiting at its gate", round)
		}
		onePid = count(t, e, `SELECT COALESCE(min(pid), 0)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid)
		return onePid != 0
	})
	two := send(e, second)
	if step := round / 2 % 5; step < 2 {
		time.Sleep(time.Duration(2*step) * time.Millisecond)
	} else {
		waitQuick(t, func() bool {
			return len(two) != 0 || count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE pid <> $1 AND datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`, onePid) != 0
		})
	}
	letGo(t, e, tx)
	x, y := answerOf(t, "the first command", one), answerOf(t, "the second command", two)
	if round%2 == 1 {
		return y, x
	}
	return x, y
}

// nothingOn says that a removed record holds no place in an open session.
func nothingOn(player string) func(*testing.T, *writetest.Env, *httptest.ResponseRecorder, *httptest.ResponseRecorder) string {
	return func(t *testing.T, e *writetest.Env, _, b *httptest.ResponseRecorder) string {
		if b.Code != http.StatusOK {
			return ""
		}
		if n := leftOn(t, e, player); n != 0 {
			return fmt.Sprintf("%d places in open sessions on the removed record, want none", n)
		}
		return ""
	}
}

// entryRenamed says that the entry the add made has the name of the rename.
func entryRenamed(session, player string) func(*testing.T, *writetest.Env, *httptest.ResponseRecorder, *httptest.ResponseRecorder) string {
	return func(t *testing.T, e *writetest.Env, a, b *httptest.ResponseRecorder) string {
		if a.Code >= 300 || b.Code != http.StatusOK {
			return fmt.Sprintf("the add answered %d and the rename %d, want both to go through", a.Code, b.Code)
		}
		if n := count(t, e, `SELECT count(*)::int FROM session_players WHERE session_id = $1 AND club_player_id = $2 AND released_at IS NULL AND name_snapshot = 'Newly Named'`, session, player); n != 1 {
			return "the new entry does not have the new name"
		}
		return ""
	}
}

// savedAddPairs are an add of a record and another command on it. Hal has places in three other sessions; Lee has none. One pair of each kind runs
// the full rounds, its variants recordRounds.
func savedAddPairs() []recordPair {
	on := func(make func(*writetest.Env, *testing.T, string) writetest.Request, player string) func(*writetest.Env, *testing.T) writetest.Request {
		return func(e *writetest.Env, t *testing.T) writetest.Request { return make(e, t, player) }
	}
	nowhere := func(*testing.T, *writetest.Env) {}
	leeInNoon := func(t *testing.T, e *writetest.Env) {
		moveInsertSlot(t, e, leeNoon, moveNoonSess, moveLee, "Lee Guest")
	}
	add := func(what, session, player string, batch bool, second string) recordPair {
		return recordPair{name: what, setup: nowhere, aName: "add", a: savedAdd(session, player, batch), aSecond: second, gateA: [2]string{gateForAdd, player}, bSecond: answers200}
	}
	with := func(p recordPair, name string, b func(*writetest.Env, *testing.T) writetest.Request, gate, row string) recordPair {
		p.bName, p.b, p.gateB = name, b, [2]string{gate, row}
		return p
	}
	var out []recordPair
	for _, c := range []struct {
		what, session, player string
		batch                 bool
	}{
		{"Add of Hal to a prepared session and Delete", moveMidnight, halSaved, false},
		{"Batch add of Hal to a prepared session and Delete", moveNoonSess, halSaved, true},
		{"Add of Lee, in no session, to the live one and Delete", liveSession, moveLee, false},
		{"Batch add of Lee, in no session, to a prepared one and Delete", moveMidnight, moveLee, true},
	} {
		p := with(add(c.what, c.session, c.player, c.batch, removed404), "delete", on(deleteRequest, c.player), gateRecord, c.player)
		p.deleted, p.broken = c.player, nothingOn(c.player)
		if c.batch || c.player != halSaved {
			p.rounds = recordRounds
		}
		out = append(out, p)
	}
	for _, c := range []struct {
		what, session, player string
		batch                 bool
		slot                  string // one the rename changes after it has listed them all
	}{
		{"Add of Hal to a prepared session and Rename", moveMidnight, halSaved, false, moveHalLive},
		{"Batch add of Hal to a prepared session and Rename", moveNoonSess, halSaved, true, moveHalLive},
		{"Batch add of Lee to the live session and Rename", liveSession, moveLee, true, leeNoon},
	} {
		second := addedAnswer
		if c.batch {
			second = batchAnswer
		}
		p := with(add(c.what, c.session, c.player, c.batch, second), "rename", on(renameRequest, c.player), gateSlot, c.slot)
		p.broken = entryRenamed(c.session, c.player)
		if c.batch {
			p.rounds = recordRounds
		}
		if c.player == moveLee {
			p.setup = leeInNoon
		}
		out = append(out, p)
	}
	moved := with(add("Add of Hal to a prepared session and Same person move of him", moveMidnight, halSaved, false, removed404), "move", on(moveRequest, halSaved), gateSlot, moveHalLive)
	moved.broken = nothingOn(halSaved)
	movedLee := with(add("Batch add of Lee, in no session, to the live one and Same person move of him", liveSession, moveLee, true, removed404), "move", on(moveRequest, moveLee), gateRecord, moveLee)
	movedLee.broken, movedLee.rounds = nothingOn(moveLee), recordRounds
	// Una's add and a move into her touch no common session, so the two orders end the same.
	target := with(add("Add of Una to a prepared session and Same person move into her", moveNoonSess, unaSaved, false, addedAnswer), "move", on(moveRequest, halSaved), gateSlot, moveHalLive)
	target.sameEnd, target.rounds = true, recordRounds
	twice := with(add("Add of Lee to two sessions", moveMidnight, moveLee, false, addedAnswer), "other add", savedAdd(moveNoonSess, moveLee, true), gateForAdd, moveLee)
	twice.sameEnd = true
	return append(out, moved, movedLee, target, twice)
}

func TestRaceSavedAddAndARecordCommand(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range savedAddPairs() {
		t.Run(p.name, func(t *testing.T) { p.race(t, seed, p.overlap) })
	}
}

func TestEachOrderOfASavedAddAndARecordCommand(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range savedAddPairs() {
		p.eachOrder(t, seed)
	}
}

// newThenSaved is a batch that adds a new player by an email and then a saved player.
func newThenSaved(session, email, player string) func(*writetest.Env, *testing.T) writetest.Request {
	return func(e *writetest.Env, t *testing.T) writetest.Request {
		return ufBatchOf(e, t, smash, session, 9500,
			map[string]any{"source": "new", "name": "Nina New", "email": email}, map[string]any{"source": "saved", "clubPlayerId": player})
	}
}

// moveByEmail is the move of Hal into Una with an email that may be another's, which refuses it.
func moveByEmail(email string) func(*writetest.Env, *testing.T) writetest.Request {
	return func(e *writetest.Env, t *testing.T) writetest.Request {
		return clubRequest(e, t, "POST", "/api/club/players/"+halSaved+"/move", `{"intoClubPlayerId":"`+unaSaved+`","email":"`+email+`"}`)
	}
}

// Batches that would wait in a circle with each other, or with a move, if they locked their records one by one: with nothing held, for many rounds. In
// each pair the two orders end the same.
func TestRaceBatchesOfSeveralRecords(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	nowhere := func(*testing.T, *writetest.Env) {}
	for _, p := range []recordPair{
		{name: "two batches with the same two records in opposite order", aName: "batch", bName: "other batch",
			a: func(e *writetest.Env, t *testing.T) writetest.Request {
				return osBatch(e, t, smash, moveMidnight, 9600, nil, moveLee, moveKai)
			},
			b: func(e *writetest.Env, t *testing.T) writetest.Request {
				return osBatch(e, t, smash, moveNoonSess, 9601, nil, moveKai, moveLee)
			}},
		// The batch goes through; the move is refused, because the email is nobody's or the new player's.
		{name: "a batch with a new email and Hal, and a move of Hal by that email", aName: "batch", bName: "move",
			a: newThenSaved(moveMidnight, freshEmail, halSaved), b: moveByEmail(freshEmail)},
		// The move goes through; the batch is refused, because the club saved the email's owner.
		{name: "a batch with Una's email and Hal, and a move of Hal into her", aName: "batch", bName: "move",
			a: newThenSaved(moveMidnight, "una@example.test", halSaved), b: moveByEmail("una@example.test")},
	} {
		p.setup, p.sameEnd, p.rounds = nowhere, true, recordRounds
		t.Run(p.name, func(t *testing.T) { p.race(t, seed, headStart) })
	}
}

// Two batches that name Lee and Kai in opposite order take the locks of the two in one order. The test holds Lee's: the first batch has Kai's by then
// and waits for Lee's, so the second waits for Kai's. In the order of each request the two would wait for each other.
func TestBatchesLockTheirRecordsInOneOrder(t *testing.T) {
	e := moveEnv(t)
	before := deadlocksOf(t, e)
	there := osBatch(e, t, smash, moveMidnight, 9600, nil, moveLee, moveKai)
	back := osBatch(e, t, smash, moveNoonSess, 9601, nil, moveKai, moveLee)
	tx, pid := hold(t, e, gateLock, moveLee)
	one := send(e, there)
	onePid := waitBlocked(t, e, "the first batch", one, pid)
	two := send(e, back)
	waitsForRecord(t, e, "the second batch", waitBlocked(t, e, "the second batch", two, onePid))
	letGo(t, e, tx)
	mustAnswer200(t, "the first batch", answerOf(t, "the first batch", one))
	mustAnswer200(t, "the second batch", answerOf(t, "the second batch", two))
	wantNoDeadlockSince(t, e, before)
}

// A batch locks its records before its first operation, so before the email of a new player that comes first in it: a move takes the record and then the
// email. The test holds Hal's lock, the move waits for it, and the batch behind the move has no advisory lock yet. With the email's it would have the
// move wait for it and wait for the move.
func TestABatchLocksItsRecordsBeforeANewEmail(t *testing.T) {
	e := moveEnv(t)
	before := deadlocksOf(t, e)
	move, batch := moveByEmail(freshEmail)(e, t), newThenSaved(moveMidnight, freshEmail, halSaved)(e, t)
	tx, pid := hold(t, e, gateLock, halSaved)
	moved := send(e, move)
	movePid := waitBlocked(t, e, "the move", moved, pid)
	added := send(e, batch)
	addPid := waitBlocked(t, e, "the batch", added, movePid)
	waitsForRecord(t, e, "the batch", addPid)
	if n := count(t, e, `SELECT count(*)::int FROM pg_locks WHERE locktype = 'advisory' AND granted AND pid = $1`, addPid); n != 0 {
		t.Errorf("the batch holds %d advisory locks while it waits for the record, want none", n)
	}
	letGo(t, e, tx)
	if w := answerOf(t, "the move", moved); w.Code != http.StatusConflict {
		t.Errorf("the move: %d %s, want 409", w.Code, w.Body)
	}
	mustAnswer200(t, "the batch", answerOf(t, "the batch", added))
	wantNoDeadlockSince(t, e, before)
}
