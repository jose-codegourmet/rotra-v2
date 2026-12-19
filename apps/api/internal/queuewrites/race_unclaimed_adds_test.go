package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// One session at a time for an unclaimed player (D-2026-11-29-02): Eve has no ROTRA account, only a shared entry (one RTR ID) that
// both Smash and Other Club know her by. Two clubs' adds of Eve to S1 and S9 (overlapping planned times) at the same instant must not
// both pass the one-session check: each takes the join lock of her shared entry first, so one is added and the other gets the
// warning. A guest has no identity across clubs: no lock, never checked.

const (
	ufEve        = "a6000000-0000-4000-8000-000000000009"
	ufEveEmail   = "eve@example.test"
	ufEveLink    = "https://facebook.com/eve.open"
	ufEveSmash   = "c6000000-0000-4000-8000-000000000951"
	ufEveOther   = "c6000000-0000-4000-8000-000000000952"
	ufGuestSmash = "c6000000-0000-4000-8000-000000000953"
	ufRounds     = 25
)

func ufRecord(id, club, name string) string {
	return `INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
	 ('` + id + `', '` + club + `', NULL, '` + name + `', '` + ufEve + `', TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
}

var (
	// ufLink gives Eve's entry a social link key, so a New player add by the link finds her.
	ufLink = `UPDATE shared_player_entries SET social_key = 'facebook.com/eve.open' WHERE id = '` + ufEve + `'`
	// ufSmashOnly: Smash saved Eve; Other Club has not (it adds her from Player lookup or as a New player).
	ufSmashOnly = []string{ufLink, ufRecord(ufEveSmash, pdSmashClub, "Eve Smash")}
	// ufBoth: both clubs saved Eve.
	ufBoth = []string{ufLink, ufRecord(ufEveSmash, pdSmashClub, "Eve Smash"), ufRecord(ufEveOther, osOtherClub, "Eve Other")}
)

// ufHeldIn is how many of S1 and S9 hold Eve now, through any club's record of her shared entry.
func ufHeldIn(t *testing.T, e *writetest.Env) int {
	return count(t, e, `WITH saved AS (SELECT id FROM club_players WHERE shared_entry_id = $1)
	SELECT count(DISTINCT session_id)::int FROM (
	  SELECT session_id FROM session_players WHERE club_player_id IN (SELECT id FROM saved) AND released_at IS NULL AND no_show_at IS NULL
	  UNION ALL SELECT session_id FROM session_waitlist WHERE club_player_id IN (SELECT id FROM saved)
	) h WHERE session_id IN ($2, $3)`, ufEve, session1, osSession9)
}

// ufBatchOf is a roster batch of the given adds (each gets its operation id and level).
func ufBatchOf(e *writetest.Env, t *testing.T, subject, session string, op int, adds ...map[string]any) writetest.Request {
	t.Helper()
	ops := make([]map[string]any, len(adds))
	for i, a := range adds {
		ops[i] = map[string]any{"op": "add", "operationId": fmt.Sprintf("b2000000-0000-4000-8000-%012d", op*10+i), "level": level}
		for k, v := range a {
			ops[i][k] = v
		}
	}
	body, err := json.Marshal(map[string]any{"operations": ops})
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/roster/batch", App: "club", Bearer: e.ClubPass(t, subject), Body: string(body)}
}

// ufOtherAdds are the ways Other Club's Queue Master can name Eve: every add path that can name a shared entry. ok is the status
// of a success.
func ufOtherAdds(e *writetest.Env, t *testing.T) []struct {
	name     string
	scenario []string
	other    func(i int, extra map[string]any) writetest.Request
	ok       int
} {
	single := func(op int, fields, extra map[string]any) writetest.Request {
		all := map[string]any{}
		for k, v := range fields {
			all[k] = v
		}
		for k, v := range extra {
			all[k] = v
		}
		return osAdd(e, t, op, all)
	}
	batch := func(op int, fields, extra map[string]any) writetest.Request {
		all := map[string]any{}
		for k, v := range fields {
			all[k] = v
		}
		for k, v := range extra {
			all[k] = v
		}
		return ufBatchOf(e, t, osOtherSubject, osSession9, op, all)
	}
	saved := map[string]any{"source": "saved", "clubPlayerId": ufEveOther}
	directory := map[string]any{"source": "directory", "playerId": ufEve, "name": "Eve Other"}
	byEmail := map[string]any{"source": "new", "name": "Eve Other", "email": ufEveEmail}
	byLink := map[string]any{"source": "new", "name": "Eve Other", "socialLink": ufEveLink}
	return []struct {
		name     string
		scenario []string
		other    func(i int, extra map[string]any) writetest.Request
		ok       int
	}{
		{"batch saved", ufBoth, func(i int, x map[string]any) writetest.Request { return batch(1000+i, saved, x) }, http.StatusOK},
		{"batch player lookup", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return batch(1100+i, directory, x) }, http.StatusOK},
		{"batch new player by email", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return batch(1200+i, byEmail, x) }, http.StatusOK},
		{"batch new player by social link", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return batch(1300+i, byLink, x) }, http.StatusOK},
		{"single saved", ufBoth, func(i int, x map[string]any) writetest.Request { return single(1400+i, saved, x) }, http.StatusCreated},
		{"single player lookup", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return single(1500+i, directory, x) }, http.StatusCreated},
		{"single new player by email", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return single(1600+i, byEmail, x) }, http.StatusCreated},
		{"single new player by social link", ufSmashOnly, func(i int, x map[string]any) writetest.Request { return single(1700+i, byLink, x) }, http.StatusCreated},
	}
}

// F1: Smash adds Eve to S1 from its saved players while Other Club adds her to S9, at the same instant, by every add path that can
// name her shared entry: one is added, the other gets the warning.
func TestRaceTwoClubsAddTheSameUnclaimedPlayer(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for _, v := range ufOtherAdds(e, t) {
		t.Run(v.name, func(t *testing.T) {
			wins := map[string]int{}
			for i := range ufRounds {
				e.Reseed(t, seed, v.scenario)
				got := e.DoAll([]writetest.Request{osBatch(e, t, smash, session1, 2000+2*i, nil, ufEveSmash), v.other(i, nil)})
				noServerError(t, i, got)
				smashAdd, otherAdd := got[0], got[1]
				var refused *httptest.ResponseRecorder
				switch {
				case smashAdd.Code == http.StatusOK && otherAdd.Code == http.StatusForbidden:
					refused = otherAdd
					wins["smash"]++
				case smashAdd.Code == http.StatusForbidden && otherAdd.Code == v.ok:
					refused = smashAdd
					wins["other"]++
				default:
					t.Fatalf("round %d: Smash %d %s | Other Club %d %s, want exactly one added", i, smashAdd.Code, smashAdd.Body.String(), otherAdd.Code, otherAdd.Body.String())
				}
				if _, ok := errorFields(t, refused)["otherSession"]; !ok {
					t.Fatalf("round %d: the refusal has no otherSession: %s", i, refused.Body.String())
				}
				if n := ufHeldIn(t, e); n != 1 {
					t.Fatalf("round %d: Eve held in %d sessions, want 1", i, n)
				}
			}
			t.Logf("%d rounds: %v", ufRounds, wins)
		})
	}
}

// F2: with Add anyway on both, both clubs add Eve at the same instant, by every path.
func TestRaceTwoClubsAddTheSameUnclaimedPlayerAnyway(t *testing.T) {
	e, seed := oneSessionEnv(t)
	anyway := map[string]any{"allowOtherSession": true}
	for _, v := range ufOtherAdds(e, t) {
		t.Run(v.name, func(t *testing.T) {
			for i := range ufRounds {
				e.Reseed(t, seed, v.scenario)
				got := e.DoAll([]writetest.Request{osBatch(e, t, smash, session1, 3000+2*i, anyway, ufEveSmash), v.other(i, anyway)})
				noServerError(t, i, got)
				if got[0].Code != http.StatusOK || got[1].Code != v.ok {
					t.Fatalf("round %d: Smash %d %s | Other Club %d %s, want both added", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
				}
				if n := ufHeldIn(t, e); n != 2 {
					t.Fatalf("round %d: Eve held in %d sessions, want 2", i, n)
				}
			}
		})
	}
}

// Two clubs add one brand-new person at the same instant, by the same new email or the same new social link: the first add makes her
// shared entry, which needs no join lock (nobody else can find it before it commits); the second waits for the email or link lock,
// finds the entry, takes its join lock and gets the warning. Never a server error.
func TestRaceTwoClubsAddOneNewPerson(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for _, v := range []struct{ name, field, value string }{
		{"new email", "email", "fresh.person@example.test"},
		{"new social link", "socialLink", "https://facebook.com/fresh.person"},
	} {
		t.Run(v.name, func(t *testing.T) {
			wins := map[string]int{}
			for i := range ufRounds {
				e.Reseed(t, seed, nil)
				person := map[string]any{"source": "new", "name": "Fresh Person", v.field: v.value}
				got := e.DoAll([]writetest.Request{
					ufBatchOf(e, t, smash, session1, 4000+2*i, person),
					ufBatchOf(e, t, osOtherSubject, osSession9, 4001+2*i, person),
				})
				noServerError(t, i, got)
				if codes := statuses(got); !slices.Equal(codes, []int{http.StatusOK, http.StatusForbidden}) {
					t.Fatalf("round %d: statuses %v (%s | %s), want one 200 and one 403", i, codes, got[0].Body.String(), got[1].Body.String())
				}
				if got[0].Code == http.StatusOK {
					wins["smash"]++
				} else {
					wins["other"]++
				}
				if n := count(t, e, `SELECT count(*)::int FROM shared_player_entries WHERE email = $1 OR social_key = 'facebook.com/fresh.person'`, "fresh.person@example.test"); n != 1 {
					t.Fatalf("round %d: %d shared entries for the new person, want 1", i, n)
				}
			}
			t.Logf("%d rounds: %v", ufRounds, wins)
		})
	}
}

// F4: two batches name Ann (registered) and Eve (unclaimed) in opposite orders at two clubs: every lock is taken in one order, so
// neither waits on the other for ever. One batch lands; the other is refused with the warning.
func TestRaceBatchesOfRegisteredAndUnclaimedInOppositeOrderNeverDeadlock(t *testing.T) {
	e, seed := oneSessionEnv(t)
	scenario := append(slices.Clone(osSaved), ufBoth...)
	for i := range ufRounds {
		e.Reseed(t, seed, scenario)
		got := e.DoAll([]writetest.Request{
			osBatch(e, t, smash, session1, 5000+2*i, nil, osAnnSmash, ufEveSmash),
			osBatch(e, t, osOtherSubject, osSession9, 5001+2*i, nil, ufEveOther, osAnnOther),
		})
		noServerError(t, i, got)
		if codes := statuses(got); !slices.Equal(codes, []int{http.StatusOK, http.StatusForbidden}) {
			t.Fatalf("round %d: statuses %v (%s | %s), want one 200 and one 403", i, codes, got[0].Body.String(), got[1].Body.String())
		}
		if a, b := heldIn(t, e, osAnn), ufHeldIn(t, e); a != 1 || b != 1 {
			t.Fatalf("round %d: Ann held in %d sessions, Eve in %d, want 1 each", i, a, b)
		}
	}
}

// F1 made certain: Other Club's add of Eve is in flight (her entry's join lock taken, her place written, not committed) when Smash's
// Queue Master adds her to S1. The add waits for it, then sees her place: the warning.
func TestAddWaitsForAnotherClubsUnclaimedAddInFlight(t *testing.T) {
	e, seed := oneSessionEnv(t)
	for i := range ufRounds {
		e.Reseed(t, seed, ufBoth)
		tx, err := e.Pool.Begin(e.Ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, stmt := range []string{
			`SELECT pg_advisory_xact_lock(hashtextextended('shared-entry-join:` + ufEve + `', 0))`,
			`SELECT id FROM queue_sessions WHERE id = '` + osSession9 + `' FOR UPDATE`,
			`INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at, revision) VALUES
			 ('a7000000-0000-4000-8000-000000000952', '` + osOtherClub + `', '` + osSession9 + `', '` + ufEveOther + `', 'Eve Other', false, TIMESTAMPTZ '2026-11-19 04:00:00+00', 3, TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', 1)`,
		} {
			if _, err := tx.Exec(e.Ctx, stmt); err != nil {
				_ = tx.Rollback(e.Ctx)
				t.Fatal(err)
			}
		}
		var pid int
		if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
			t.Fatal(err)
		}
		done := make(chan *httptest.ResponseRecorder, 1)
		go func() { done <- e.Do(osBatch(e, t, smash, session1, 6000+i, nil, ufEveSmash)) }()
		// The add waits on Other Club's add; answering first is the race.
		waitFor(t, e, func() bool {
			select {
			case w := <-done:
				_ = tx.Rollback(e.Ctx)
				t.Fatalf("round %d: the add answered while Other Club's add was in flight: %d %s", i, w.Code, w.Body.String())
			default:
			}
			return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
		})
		if err := tx.Commit(e.Ctx); err != nil {
			t.Fatal(err)
		}
		select {
		case w := <-done:
			if w.Code != http.StatusForbidden {
				t.Fatalf("round %d: the add: %d %s, want the 403 warning", i, w.Code, w.Body.String())
			}
			if _, ok := errorFields(t, w)["otherSession"]; !ok {
				t.Fatalf("round %d: the refusal has no otherSession: %s", i, w.Body.String())
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("round %d: the add never answered", i)
		}
		if n := ufHeldIn(t, e); n != 1 {
			t.Fatalf("round %d: Eve held in %d sessions, want 1", i, n)
		}
	}
}

// The unclaimed player becomes known only after the first read: Smash's add reads a guest record (no lock to take) and waits on S1's
// row; meanwhile the record is pointed at Eve's shared entry, and Other Club's add of Eve is in flight (her entry's join lock taken, her
// place written). Under the session lock the add finds Eve's entry, whose lock it did not take: it runs again with that lock, so it
// waits for Other Club's add and then sees her place (the warning).
func TestAddFindsAnUnclaimedPlayerItDidNotLock(t *testing.T) {
	e, seed := oneSessionEnv(t)
	guest := `INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
	 ('` + ufGuestSmash + `', '` + pdSmashClub + `', NULL, 'Eve Alias', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
	e.Reseed(t, seed, []string{ufRecord(ufEveOther, osOtherClub, "Eve Other"), guest})
	row, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = row.Rollback(e.Ctx) }()
	if _, err := row.Exec(e.Ctx, `SELECT id FROM queue_sessions WHERE id = '`+session1+`' FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	add := osBatch(e, t, smash, session1, 7000, nil, ufGuestSmash)
	go func() { done <- e.Do(add) }()
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("the add answered while S1 was locked: %d %s", w.Code, w.Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_locks WHERE NOT granted`) > 0
	})
	e.Exec(t, `UPDATE club_players SET shared_entry_id = '`+ufEve+`' WHERE id = '`+ufGuestSmash+`'`)
	other, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = other.Rollback(e.Ctx) }()
	for _, stmt := range []string{
		`SELECT pg_advisory_xact_lock(hashtextextended('shared-entry-join:` + ufEve + `', 0))`,
		`INSERT INTO session_players (id, club_id, session_id, club_player_id, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at, revision) VALUES
		 ('a7000000-0000-4000-8000-000000000952', '` + osOtherClub + `', '` + osSession9 + `', '` + ufEveOther + `', 'Eve Other', false, TIMESTAMPTZ '2026-11-19 04:00:00+00', 3, TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', TIMESTAMPTZ '2026-11-19 04:00:00+00', 1)`,
	} {
		if _, err := other.Exec(e.Ctx, stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := row.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-done:
		t.Fatalf("the add answered while Other Club's add of Eve was in flight: %d %s", w.Code, w.Body.String())
	case <-time.After(time.Second):
	}
	if err := other.Commit(e.Ctx); err != nil {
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
	if n := ufHeldIn(t, e); n != 1 {
		t.Fatalf("Eve held in %d sessions, want 1", n)
	}
}

// F3: a guest takes no join lock. Smash's add of a saved guest and of a New player with a name only wait on S1's row holding no
// advisory lock, and are added.
func TestGuestAddTakesNoLock(t *testing.T) {
	e, seed := oneSessionEnv(t)
	guest := `INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
	 ('` + ufGuestSmash + `', '` + pdSmashClub + `', NULL, 'Gwen Guest', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`
	for _, c := range []struct {
		name string
		add  func() writetest.Request
	}{
		{"saved guest", func() writetest.Request { return osBatch(e, t, smash, session1, 8000, nil, ufGuestSmash) }},
		{"new guest", func() writetest.Request {
			return ufBatchOf(e, t, smash, session1, 8001, map[string]any{"source": "new", "name": "Gary Guest"})
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			e.Reseed(t, seed, []string{guest})
			row, err := e.Pool.Begin(e.Ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = row.Rollback(e.Ctx) }()
			var pid int
			if err := row.QueryRow(e.Ctx, `SELECT pg_backend_pid() FROM queue_sessions WHERE id = '`+session1+`' FOR UPDATE`).Scan(&pid); err != nil {
				t.Fatal(err)
			}
			done := make(chan *httptest.ResponseRecorder, 1)
			add := c.add()
			go func() { done <- e.Do(add) }()
			waitFor(t, e, func() bool {
				return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
			})
			if n := count(t, e, `SELECT count(*)::int FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
			  WHERE l.locktype = 'advisory' AND $1::int = ANY(pg_blocking_pids(a.pid))`, pid); n != 0 {
				t.Fatalf("the guest's add holds %d advisory locks, want none", n)
			}
			if err := row.Commit(e.Ctx); err != nil {
				t.Fatal(err)
			}
			if w := <-done; w.Code != http.StatusOK {
				t.Fatalf("the guest's add: %d %s", w.Code, w.Body.String())
			}
		})
	}
}
