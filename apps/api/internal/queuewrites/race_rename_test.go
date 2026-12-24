package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Rename, Delete saved player and the Same person move on one saved player, and the move and the delete on the record it moves into (BL-75).
// Each pair must end as if one had run after the other. The tests take that literally: they run the two orders with nothing beside them and
// keep the answers and every row of the club's saved players and open places (the clock stands still, so two equal runs leave equal rows),
// and a race must give one of the two, to the last column.

const (
	unaSlot = "a7000000-0000-4000-8000-0000000000c1" // Una's prepared slot in Midnight Run, where Hal waits
	unaSpot = "a3300000-0000-4000-8000-0000000000c1" // Una's spot in Noon Break, where Hal waits too
	unaHost = "a5200000-0000-4000-8000-0000000000c1"
	unaAsk  = "a3400000-0000-4000-8000-0000000000c1"
)

func renameRequest(e *writetest.Env, t *testing.T, player string) writetest.Request {
	t.Helper()
	return clubRequest(e, t, "PATCH", "/api/club/players/"+player+"/name", `{"fullName":"Newly Named","nickname":"Newt"}`)
}

// unaBeside gives Una places of her own in prepared sessions, one of them shared with Hal, beside those of halEverywhere.
func unaBeside(t *testing.T, e *writetest.Env) {
	t.Helper()
	halEverywhere(t, e)
	moveInsertSlot(t, e, unaSlot, moveMidnight, unaSaved, "Una Alonzo")
	moveInsertSpot(t, e, unaSpot, moveNoonSess, unaSaved, "2026-11-18T09:00:00Z")
	insertHosts(t, e, hostRow{id: unaHost, session: moveMidnight, player: unaSaved, name: "Una Alonzo", assigned: *at("2026-11-18T10:00:00Z")})
	insertAsk(t, e, unaAsk, moveNoonSess, unaSaved, "Una Alonzo")
}

// placeRows is every row of the club's saved players, sessions, places, assessments, hosts, requests and shared entries, by table and id, and the
// number of events.
func placeRows(t *testing.T, e *writetest.Env) map[string]string {
	t.Helper()
	parts := []string{`SELECT 'live_update_events', 'count', count(*)::text FROM live_update_events`,
		`SELECT 'shared_player_entries', id::text, to_jsonb(r)::text FROM shared_player_entries r`}
	for _, table := range []string{"club_players", "session_players", "session_waitlist", "club_assessments", "session_hosts", "session_join_requests", "session_match_requests"} {
		parts = append(parts, `SELECT '`+table+`', id::text, to_jsonb(r)::text FROM `+table+` r WHERE club_id = '`+smashClub+`'`)
	}
	// A session's latest_event_id only numbers the events in the order they came.
	parts = append(parts, `SELECT 'queue_sessions', id::text, (to_jsonb(r) - 'latest_event_id')::text FROM queue_sessions r WHERE club_id = '`+smashClub+`'`)
	rows, err := e.Pool.Query(e.Ctx, strings.Join(parts, " UNION ALL "))
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var table, id, row string
		if err := rows.Scan(&table, &id, &row); err != nil {
			t.Fatal(err)
		}
		out[table+" "+id] = row
	}
	if rows.Err() != nil {
		t.Fatal(rows.Err())
	}
	return out
}

// ending is how two commands ended: what each answered, and the rows after both.
type ending struct {
	first, second string
	rows          map[string]string
}

func answerText(w *httptest.ResponseRecorder) string {
	var body any
	if json.Unmarshal(w.Body.Bytes(), &body) != nil {
		return fmt.Sprintf("%d %s", w.Code, w.Body)
	}
	raw, _ := json.Marshal(body)
	return fmt.Sprintf("%d %s", w.Code, raw)
}

// endingOf is how two commands ended, as it stands now. The two ids the API draws at random, of an assessment and of a new shared entry, are replaced
// everywhere by what they are the id of (the operation, the RTR ID), so that two runs compare and a reference to another row still shows.
func endingOf(t *testing.T, e *writetest.Env, a, b *httptest.ResponseRecorder) ending {
	t.Helper()
	rows, err := e.Pool.Query(e.Ctx, `SELECT id::text, 'assessment-of-' || source_operation_id FROM club_assessments
UNION ALL SELECT id::text, 'entry-of-' || rtr_id FROM shared_player_entries`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var id, name string
		if err := rows.Scan(&id, &name); err != nil {
			t.Fatal(err)
		}
		names = append(names, id, name)
	}
	if rows.Err() != nil {
		t.Fatal(rows.Err())
	}
	named := strings.NewReplacer(names...)
	out := ending{named.Replace(answerText(a)), named.Replace(answerText(b)), map[string]string{}}
	for key, row := range placeRows(t, e) {
		out.rows[named.Replace(key)] = named.Replace(row)
	}
	return out
}

func (o ending) answers() string { return o.first + " | " + o.second }

// differences lists the rows that differ, a few of them.
func (o ending) differences(want ending) string {
	var b strings.Builder
	for key := range want.rows {
		if o.rows[key] != want.rows[key] {
			fmt.Fprintf(&b, "\n%s:\n  got  %s\n  want %s", key, o.rows[key], want.rows[key])
		}
	}
	for key := range o.rows {
		if _, ok := want.rows[key]; !ok {
			fmt.Fprintf(&b, "\n%s:\n  got  %s\n  want no row", key, o.rows[key])
		}
	}
	return b.String()
}

// recordPair is two commands on one saved player.
type recordPair struct {
	name         string
	setup        func(t *testing.T, e *writetest.Env)
	aName, bName string
	a, b         func(e *writetest.Env, t *testing.T) writetest.Request
	// aSecond and bSecond are how the answer of each begins when it comes second.
	aSecond, bSecond string
	// deleted is the record of the delete, if one of the two is a delete.
	deleted string
	// gateA and gateB hold a command after it took its locks: a locking statement on the row with the id.
	gateA, gateB [2]string
	// sameEnd is a pair whose two orders end the same, in answers and rows: its race shows only that both go through whole, with no deadlock. The
	// first of the two may be refused.
	sameEnd bool
	// rounds is how many rounds its race runs; 0 is deleteMoveRounds.
	rounds int
	// broken says what is wrong with the rows after answers a and b, whatever the two orders say; "" is nothing.
	broken func(t *testing.T, e *writetest.Env, a, b *httptest.ResponseRecorder) string
}

const (
	gateRecord = `SELECT 1 FROM club_players WHERE id = $1 FOR NO KEY UPDATE`
	gateSlot   = `SELECT 1 FROM session_players WHERE id = $1 FOR NO KEY UPDATE`
	gateAsk    = `SELECT 1 FROM session_match_requests WHERE id = $1 FOR UPDATE`
)

// What a command that comes second answers: that of a removed record, or its own.
const (
	answers200  = `200 {"clubPlayerId":`
	removed404  = `404 {"error":{"code":"not_found","message":"Not found."}}`
	noTarget404 = `404 {"error":{"code":"not_found","fields":{"player":"Player not available."},"message":"Not found."}}`
)

func recordPairs() []recordPair {
	on := func(make func(*writetest.Env, *testing.T, string) writetest.Request, player string) func(*writetest.Env, *testing.T) writetest.Request {
		return func(e *writetest.Env, t *testing.T) writetest.Request { return make(e, t, player) }
	}
	nowhere := func(*testing.T, *writetest.Env) {}
	return []recordPair{
		{name: "Rename and Delete of a record", setup: halEverywhere, deleted: halSaved,
			aSecond: removed404, bSecond: answers200,
			aName: "rename", a: on(renameRequest, halSaved), gateA: [2]string{gateRecord, halSaved},
			bName: "delete", b: on(deleteRequest, halSaved), gateB: [2]string{gateAsk, moveHalRequest}},
		{name: "Rename and Same person move of a record", setup: halEverywhere,
			aSecond: removed404, bSecond: answers200,
			aName: "rename", a: on(renameRequest, halSaved), gateA: [2]string{gateRecord, halSaved},
			bName: "move", b: on(moveRequest, halSaved), gateB: [2]string{gateSlot, moveHalLive}},
		{name: "Rename and Same person move into the record", setup: halEverywhere,
			aSecond: answers200, bSecond: answers200,
			aName: "rename", a: on(renameRequest, unaSaved), gateA: [2]string{gateRecord, unaSaved},
			bName: "move", b: on(moveRequest, halSaved), gateB: [2]string{gateSlot, moveHalLive}},
		{name: "Rename and Same person move into the record with places", setup: unaBeside,
			aSecond: answers200, bSecond: answers200,
			aName: "rename", a: on(renameRequest, unaSaved), gateA: [2]string{gateRecord, unaSaved},
			bName: "move", b: on(moveRequest, halSaved), gateB: [2]string{gateSlot, moveHalLive}},
		{name: "Rename and Delete of a record in no session", setup: nowhere, deleted: moveLee,
			aSecond: removed404, bSecond: answers200,
			aName: "rename", a: on(renameRequest, moveLee), gateA: [2]string{gateRecord, moveLee},
			bName: "delete", b: on(deleteRequest, moveLee), gateB: [2]string{gateRecord, moveLee}},
		{name: "Rename and Same person move of a record in no session", setup: nowhere,
			aSecond: removed404, bSecond: answers200,
			aName: "rename", a: on(renameRequest, moveLee), gateA: [2]string{gateRecord, moveLee},
			bName: "move", b: on(moveRequest, moveLee), gateB: [2]string{gateRecord, moveLee}},
		{name: "Same person move into a record and Delete of it", setup: halEverywhere, deleted: unaSaved,
			aSecond: noTarget404, bSecond: answers200,
			aName: "move", a: on(moveRequest, halSaved), gateA: [2]string{gateSlot, moveHalLive},
			bName: "delete", b: on(deleteRequest, unaSaved), gateB: [2]string{gateRecord, unaSaved}},
		{name: "Same person move into a record with places and Delete of it", setup: unaBeside, deleted: unaSaved,
			aSecond: noTarget404, bSecond: answers200,
			aName: "move", a: on(moveRequest, halSaved), gateA: [2]string{gateSlot, moveHalLive},
			bName: "delete", b: on(deleteRequest, unaSaved), gateB: [2]string{gateRecord, unaSaved}},
	}
}

// reset puts the club back as the pair starts and forgets the events.
func (p recordPair) reset(t *testing.T, e *writetest.Env, seed string) {
	t.Helper()
	e.Reseed(t, seed, nil)
	e.Exec(t, `DELETE FROM live_update_events`)
	p.setup(t, e)
}

// inTurn runs the two one after the other: how a race may end. A record that is gone answers the second as it always did.
func (p recordPair) inTurn(t *testing.T, e *writetest.Env, seed string) (aFirst, bFirst ending) {
	t.Helper()
	p.reset(t, e, seed)
	a := e.Do(p.a(e, t))
	b := e.Do(p.b(e, t))
	aFirst = endingOf(t, e, a, b)
	p.reset(t, e, seed)
	b = e.Do(p.b(e, t))
	a = e.Do(p.a(e, t))
	bFirst = endingOf(t, e, a, b)
	same := aFirst.answers() == bFirst.answers() && maps.Equal(aFirst.rows, bFirst.rows)
	if p.sameEnd {
		if !same {
			t.Fatalf("the two orders end differently: %s, and %s%s", aFirst.answers(), bFirst.answers(), bFirst.differences(aFirst))
		}
		return aFirst, bFirst
	}
	for _, got := range []string{aFirst.first, bFirst.second} {
		if !strings.HasPrefix(got, "200 ") && !strings.HasPrefix(got, "201 ") {
			t.Fatalf("the first of the two answered %s with nothing beside it", got)
		}
	}
	if !strings.HasPrefix(aFirst.second, p.bSecond) || !strings.HasPrefix(bFirst.first, p.aSecond) {
		t.Fatalf("the second of the two answered %s | %s, want %s | %s", bFirst.first, aFirst.second, p.aSecond, p.bSecond)
	}
	if same {
		t.Fatal("the two orders end the same: the race shows nothing")
	}
	return aFirst, bFirst
}

// wantNothingLeftOn checks a deleted record by itself, whatever the two orders say: no live prepared slot and no spot in an open session, and in the
// live session it is away.
func wantNothingLeftOn(t *testing.T, e *writetest.Env, player string) {
	t.Helper()
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE id = $1 AND removed_at IS NOT NULL`, player); n != 1 {
		t.Error("the deleted record is not removed")
	}
	if n := leftOn(t, e, player); n != 0 {
		t.Errorf("%d live prepared slots, waitlist spots and present roster rows left on the deleted record, want none", n)
	}
}

// leftOn is how many places in open sessions a record holds: live prepared slots, waitlist spots and the present roster row of the live session.
func leftOn(t *testing.T, e *writetest.Env, player string) int {
	t.Helper()
	return count(t, e, `SELECT (SELECT count(*) FROM session_players p JOIN queue_sessions s ON s.id = p.session_id WHERE p.club_player_id = $1 AND p.released_at IS NULL
 AND (s.state = 'prepared' OR (s.state = 'active' AND p.present)))::int
 + (SELECT count(*) FROM session_waitlist w JOIN queue_sessions s ON s.id = w.session_id WHERE w.club_player_id = $1 AND s.state IN ('prepared', 'active'))::int`, player)
}

// Both together, for many rounds, with nothing held.
func TestRaceTwoCommandsOnOneRecord(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range recordPairs() {
		t.Run(p.name, func(t *testing.T) {
			p.race(t, seed, headStart)
		})
	}
}

// race is the rounds of one pair; start sends the two of a round and answers what they got.
func (p recordPair) race(t *testing.T, seed string, start func(t *testing.T, e *writetest.Env, round int, a, b writetest.Request) (*httptest.ResponseRecorder, *httptest.ResponseRecorder)) {
	t.Helper()
	e := moveEnv(t)
	aFirst, bFirst := p.inTurn(t, e, seed)
	t.Logf("%s first: %s\n%s first: %s", p.aName, aFirst.answers(), p.bName, bFirst.answers())
	before := deadlocksOf(t, e)
	first, crashes, wrong, broken := map[string]int{}, 0, 0, 0
	rounds := p.rounds
	if rounds == 0 {
		rounds = deleteMoveRounds
	}
	for i := range rounds {
		p.reset(t, e, seed)
		a, b := start(t, e, i, p.a(e, t), p.b(e, t))
		got := endingOf(t, e, a, b)
		switch {
		case a.Code >= http.StatusInternalServerError || b.Code >= http.StatusInternalServerError:
			crashes++
		case got.answers() == aFirst.answers() && maps.Equal(got.rows, aFirst.rows):
			first[p.aName]++
		case got.answers() == bFirst.answers() && maps.Equal(got.rows, bFirst.rows):
			first[p.bName]++
		default:
			if wrong++; wrong == 1 {
				want := aFirst
				if got.answers() == bFirst.answers() {
					want = bFirst
				}
				t.Errorf("round %d ended as neither order does: %s%s", i, got.answers(), got.differences(want))
			}
		}
		if p.deleted != "" && b.Code == http.StatusOK && wrong == 0 {
			wantNothingLeftOn(t, e, p.deleted)
		}
		if p.broken != nil {
			if what := p.broken(t, e, a, b); what != "" {
				if broken++; broken == 1 {
					t.Errorf("round %d: %s", i, what)
				}
			}
		}
	}
	t.Logf("who went first: %v; server errors: %d; ended as neither order: %d; broken by itself: %d", first, crashes, wrong, broken)
	if crashes != 0 || wrong != 0 {
		t.Errorf("%d server errors and %d wrong endings in %d rounds, want none", crashes, wrong, rounds)
	}
	wantNoDeadlockSince(t, e, before)
}

// waitsForRecord checks that the transaction of pid waits at one of the first two locks of a rename, a delete or a move, its sessions or its record, or
// at the record's lock of an edit or an add from the saved list.
func waitsForRecord(t *testing.T, e *writetest.Env, what string, pid int) {
	t.Helper()
	var query string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT query FROM pg_stat_activity WHERE pid = $1`, pid).Scan(&query); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(query, "name: LockSessionsOfClubPlayer ") && !strings.Contains(query, "name: LockSavedPlayer ") {
		t.Errorf("%s does not wait at its first locks but at %.60q", what, query)
	}
}

// Each order made certain: the first command holds its locks and waits on a row the test holds; the second, started then, must wait for the first
// before it reads or writes anything. Let go, the two end as they do one after the other.
func TestEachOrderOfTwoCommandsOnOneRecord(t *testing.T) {
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	for _, p := range recordPairs() {
		p.eachOrder(t, seed)
	}
}

func (p recordPair) eachOrder(t *testing.T, seed string) {
	t.Helper()
	t.Run(p.name, func(t *testing.T) {
		e := moveEnv(t)
		afterA, afterB := p.inTurn(t, e, seed)
		for _, bFirst := range []bool{false, true} {
			firstName, secondName, gate := p.aName, p.bName, p.gateA
			if bFirst {
				firstName, secondName, gate = p.bName, p.aName, p.gateB
			}
			t.Run(secondName+" waits for "+firstName, func(t *testing.T) {
				want, first, second := afterA, p.a, p.b
				if bFirst {
					want, first, second = afterB, p.b, p.a
				}
				p.reset(t, e, seed)
				before := deadlocksOf(t, e)
				firstReq, secondReq := first(e, t), second(e, t)
				tx, pid := hold(t, e, gate[0], gate[1])
				one := send(e, firstReq)
				onePid := waitBlocked(t, e, "the "+firstName, one, pid)
				two := send(e, secondReq)
				waitsForRecord(t, e, "the "+secondName, waitBlocked(t, e, "the "+secondName, two, onePid))
				letGo(t, e, tx)
				a, b := answerOf(t, "the "+firstName, one), answerOf(t, "the "+secondName, two)
				if bFirst {
					a, b = b, a
				}
				got := endingOf(t, e, a, b)
				if got.answers() != want.answers() {
					t.Errorf("answers %s, want %s", got.answers(), want.answers())
				}
				if diff := got.differences(want); diff != "" {
					t.Errorf("rows differ from the %s first:%s", firstName, diff)
				}
				if p.deleted != "" && b.Code == http.StatusOK {
					wantNothingLeftOn(t, e, p.deleted)
				}
				if p.broken != nil {
					if what := p.broken(t, e, a, b); what != "" {
						t.Error(what)
					}
				}
				wantNoDeadlockSince(t, e, before)
			})
		}
	})
}

// Two moves the opposite way, of Lee into Una and of Una into Lee, take the locks of the two records in one order. The test holds Lee's: the first has
// Una's by then and waits for Lee's, so the second waits for Una's and holds nothing. In the order of each request the two would wait for each other.
func TestMovesOppositeWaysLockTheRecordsInOneOrder(t *testing.T) {
	e := moveEnv(t)
	before := deadlocksOf(t, e)
	there := moveRequest(e, t, moveLee)
	back := clubRequest(e, t, "POST", "/api/club/players/"+unaSaved+"/move", `{"intoClubPlayerId":"`+moveLee+`","email":"una@example.test"}`)
	tx, pid := hold(t, e, `SELECT pg_advisory_xact_lock(hashtextextended('club-player:' || $1::text, 0))`, moveLee)
	one := send(e, there)
	onePid := waitBlocked(t, e, "the first move", one, pid)
	two := send(e, back)
	waitsForRecord(t, e, "the second move", waitBlocked(t, e, "the second move", two, onePid))
	letGo(t, e, tx)
	mustAnswer200(t, "the first move", answerOf(t, "the first move", one))
	wantMoved404(t, answerOf(t, "the second move", two))
	wantNoDeadlockSince(t, e, before)
}
