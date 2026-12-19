package queuewrites_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Two clubs' Auto Queue fills, each placing two matches, that share two registered players in crossed order (D-2026-11-29-02).
// Smash's S3 has two free courts and two waiting matches: match A1 is Ann vs Gus (a guest), A2 is Ben vs Gail (a guest). Lapsed
// Club's S8 has two free courts and two waiting matches: B1 is Ben vs Larry (a guest), B2 is Ann vs Lia (a guest). holdOrder orders
// the holds of one placement; a fill writes each placement's holds in turn. If Smash writes A1's hold on Ann and Lapsed writes B1's
// hold on Ben before either writes its second placement, Smash's A2 waits on Ben's uncommitted hold while Lapsed's B2 waits on Ann's:
// a deadlock, which Postgres breaks by aborting one of the two commands (40P01).

const (
	afA1        = "a4000000-0000-4000-8000-000000000931"
	afA2        = "a4000000-0000-4000-8000-000000000932"
	afB1        = "a4000000-0000-4000-8000-000000000941"
	afB2        = "a4000000-0000-4000-8000-000000000942"
	afCourt8b   = "a2c00000-0000-4000-8000-000000000918"
	afGusS3     = "a7000000-0000-4000-8000-000000000020"
	afGailS3    = "a7000000-0000-4000-8000-000000000021"
	afBenLapsed = "a7000000-0000-4000-8000-000000000920"
	afLarry     = "a7000000-0000-4000-8000-000000000921"
	afLiaSaved  = "c6000000-0000-4000-8000-000000000923"
	afLia       = "a7000000-0000-4000-8000-000000000923"
	afRounds    = 25
)

// afScenario is pdScenario (both sessions in Auto Queue, Ann and Ben registered in S3 and on S8's roster) with every waiting match
// replaced by the four crossed matches above, a second court for S8 and a fourth player (Lia, no account) on S8's roster.
func afScenario(t *testing.T) []string {
	t.Helper()
	base := pdScenario(t, true)
	stmts := []string{}
	for _, s := range base {
		if !slices.ContainsFunc([]string{aqMatch1, aqMatch2, aqMatch3, aqLapsedMatch}, func(id string) bool { return strings.Contains(s, "'"+id+"'") }) {
			stmts = append(stmts, s)
		}
	}
	// S3: three matches and two participations each; S8: its match and one statement of both participations.
	if len(base)-len(stmts) != 11 {
		t.Fatalf("dropped %d match statements, want 11", len(base)-len(stmts))
	}
	match := func(club, session, id string, no int, teamA, teamB string) []string {
		tail := id[len(id)-3:]
		return []string{
			`INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, created_at, updated_at, revision) VALUES
			 ('` + id + `', '` + club + `', '` + session + `', ` + fmt.Sprint(no) + `, 'waiting', 'singles', ` + fmt.Sprint(no) + `, 'manual', false, 'a4100000-0000-4000-8000-000000000` + tail + `', TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00', 1)`,
			`INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES
			 ('a4200000-0000-4000-8000-000000000` + tail + `', '` + club + `', '` + session + `', '` + id + `', '` + teamA + `', 'A', 1, 'a4300000-0000-4000-8000-000000000` + tail + `', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00'),
			 ('a4200000-0000-4000-8000-000000001` + tail + `', '` + club + `', '` + session + `', '` + id + `', '` + teamB + `', 'B', 1, 'a4300000-0000-4000-8000-000000000` + tail + `', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00')`,
		}
	}
	stmts = append(stmts,
		`INSERT INTO session_courts (id, club_id, session_id, label, position, created_at, updated_at) VALUES
		 ('`+afCourt8b+`', '`+pdLapsedClb+`', '`+aqS8+`', 'Court 2', 2, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`,
		`INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
		 ('`+afLiaSaved+`', '`+pdLapsedClb+`', NULL, 'Lia Lapsed', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`,
		`INSERT INTO session_players (id, club_id, session_id, club_player_id, player_id_at_entry, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at, revision) VALUES
		 ('`+afLia+`', '`+pdLapsedClb+`', '`+aqS8+`', '`+afLiaSaved+`', NULL, 'Lia', true, TIMESTAMPTZ '2026-11-19 01:00:00+00', 3, TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', 1)`,
	)
	stmts = append(stmts, match(pdSmashClub, aqS3, afA1, 1, pdAnnS3, afGusS3)...)
	stmts = append(stmts, match(pdSmashClub, aqS3, afA2, 2, pdBenS3, afGailS3)...)
	stmts = append(stmts, match(pdLapsedClb, aqS8, afB1, 1, afBenLapsed, afLarry)...)
	stmts = append(stmts, match(pdLapsedClb, aqS8, afB2, 2, pdAnnLapsed, afLia)...)
	return stmts
}

func afSmashFill(e *writetest.Env, t *testing.T) writetest.Request {
	return aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
}

func afLapsedFill(e *writetest.Env, t *testing.T) writetest.Request {
	return aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8, afCourt8b)
}

// afOnCourt is the session's matches On court, in match order.
func afOnCourt(t *testing.T, e *writetest.Env, session string) []string {
	t.Helper()
	rows, err := e.Pool.Query(e.Ctx, `SELECT id::text FROM matches WHERE session_id = $1 AND state = 'on_court' ORDER BY match_no`, session)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return ids
}

// afProblems checks one round (got is Smash's answer, then Lapsed Club's) and says what is wrong: a command that answered 500 or
// surfaced a Postgres deadlock, Ann or Ben not held exactly once, a match On court without all its holds, or a hold of a match not On
// court. It answers no problems for a round that came out right, whichever club won.
func afProblems(t *testing.T, e *writetest.Env, got []*httptest.ResponseRecorder) []string {
	t.Helper()
	problems := []string{}
	for i, name := range []string{"Smash's court fill (S3)", "Lapsed Club's court fill (S8)"} {
		w := got[i]
		body := w.Body.String()
		if w.Code >= 500 || strings.Contains(body, "40P01") || strings.Contains(strings.ToLower(body), "deadlock") {
			problems = append(problems, fmt.Sprintf("%s answered %d %s", name, w.Code, body))
			continue
		}
		if w.Code != http.StatusOK {
			problems = append(problems, fmt.Sprintf("%s answered %d %s, want 200", name, w.Code, body))
			continue
		}
		session := []string{aqS3, aqS8}[i]
		if placed, on := placedIDs(t, w), afOnCourt(t, e, session); !slices.Equal(placed, on) {
			problems = append(problems, fmt.Sprintf("%s answered placed %v, but %v are On court", name, placed, on))
		}
	}
	for _, p := range []struct{ name, id string }{{"Ann", osAnn}, {"Ben", osBen}} {
		if n := count(t, e, `SELECT count(DISTINCT match_id)::int FROM active_player_holds WHERE player_id = $1`, p.id); n != 1 {
			problems = append(problems, fmt.Sprintf("%s is held by %d matches, want 1", p.name, n))
		}
	}
	if n := count(t, e, `SELECT count(*)::int FROM matches m WHERE m.session_id IN ($1, $2) AND m.state = 'on_court'
	  AND (SELECT count(*) FROM active_player_holds h WHERE h.match_id = m.id)
	   <> (SELECT count(*) FROM match_participations p WHERE p.match_id = m.id AND p.left_at IS NULL)`, aqS3, aqS8); n != 0 {
		problems = append(problems, fmt.Sprintf("%d matches On court without all their player holds", n))
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds h JOIN matches m ON m.id = h.match_id
	  WHERE h.session_id IN ($1, $2) AND m.state <> 'on_court'`, aqS3, aqS8); n != 0 {
		problems = append(problems, fmt.Sprintf("%d player holds of matches not On court", n))
	}
	return problems
}

// afWinner names the club whose two matches went On court in a round that came out right.
func afWinner(t *testing.T, e *writetest.Env) string {
	s3, s8 := afOnCourt(t, e, aqS3), afOnCourt(t, e, aqS8)
	switch {
	case slices.Equal(s3, []string{afA1, afA2}) && len(s8) == 0:
		return "smash"
	case slices.Equal(s8, []string{afB1, afB2}) && len(s3) == 0:
		return "lapsed"
	}
	return fmt.Sprintf("S3 %v, S8 %v", s3, s8)
}

// G1: both clubs' fills released at the same instant (DoAll's start channel), a fresh scenario each round.
func TestRaceTwoClubsAutoQueueFillsCrossingTwoPlayers(t *testing.T) {
	stmts := afScenario(t)
	e, seed := aqEnv(t, stmts)

	// Controls: alone, each club's fill places both its matches, first then second, so the two fills really cross.
	if w := e.Do(afSmashFill(e, t)); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{afA1, afA2}) {
		t.Fatalf("Smash's fill alone: %d %s", w.Code, w.Body.String())
	}
	e.Reseed(t, seed, stmts)
	if w := e.Do(afLapsedFill(e, t)); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{afB1, afB2}) {
		t.Fatalf("Lapsed Club's fill alone: %d %s", w.Code, w.Body.String())
	}

	outcomes := map[string]int{}
	for i := range afRounds {
		e.Reseed(t, seed, stmts)
		start := time.Now()
		got := e.DoAll([]writetest.Request{afSmashFill(e, t), afLapsedFill(e, t)})
		took := time.Since(start)
		if problems := afProblems(t, e, got); len(problems) > 0 {
			outcomes["failed"]++
			t.Errorf("round %d (%v): %s", i, took.Round(time.Millisecond), strings.Join(problems, "; "))
			continue
		}
		outcomes[afWinner(t, e)]++
	}
	t.Logf("%d rounds: %v", afRounds, outcomes)
}

// G2: the cross order forced every round, with both clubs' real commands. A third connection locks the two second matches' rows
// (A2, B2) FOR UPDATE before the fills are sent. Each fill puts its first match On court and writes its hold (Ann for Smash, Ben for
// Lapsed Club), then blocks on the UPDATE of its second match (PlaceQueueMatchOnCourt). Once both are blocked there, each holding a
// RowExclusiveLock on active_player_holds (only the hold insert takes it in a fill), the gate is rolled back: both go on to their
// second placement's hold at once, each on the player the other holds uncommitted.
func TestAutoQueueFillsInCrossedOrderNeverDeadlock(t *testing.T) {
	stmts := afScenario(t)
	e, seed := aqEnv(t, stmts)
	outcomes := map[string]int{}
	for i := range afRounds {
		e.Reseed(t, seed, stmts)
		start := time.Now()
		got := afPinned(t, e, i)
		took := time.Since(start)
		if problems := afProblems(t, e, got); len(problems) > 0 {
			outcomes["failed"]++
			t.Errorf("round %d (%v after the gate): %s", i, took.Round(time.Millisecond), strings.Join(problems, "; "))
			continue
		}
		outcomes[afWinner(t, e)]++
	}
	t.Logf("%d rounds: %v", afRounds, outcomes)
}

// afPinned runs one pinned round (see TestAutoQueueFillsInCrossedOrderNeverDeadlock) and answers Smash's and Lapsed Club's responses.
func afPinned(t *testing.T, e *writetest.Env, round int) []*httptest.ResponseRecorder {
	t.Helper()
	gate, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = gate.Rollback(e.Ctx) }()
	if _, err := gate.Exec(e.Ctx, `SELECT id FROM matches WHERE id IN ($1, $2) FOR UPDATE`, afA2, afB2); err != nil {
		t.Fatal(err)
	}
	var pid int
	if err := gate.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	reqs := []writetest.Request{afSmashFill(e, t), afLapsedFill(e, t)}
	got := make([]*httptest.ResponseRecorder, len(reqs))
	done := make(chan int, len(reqs))
	for i := range reqs {
		go func() {
			got[i] = e.Do(reqs[i])
			done <- i
		}()
	}
	// Both fills stop at their second match, after their first placement's holds.
	waitFor(t, e, func() bool {
		select {
		case i := <-done:
			t.Fatalf("round %d: request %d answered before the gate opened: %d %s", round, i, got[i].Code, got[i].Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
		  AND query LIKE '%UPDATE matches SET state = ''on_court''%'`, pid) == 2
	})
	if n := count(t, e, `SELECT count(DISTINCT a.pid)::int FROM pg_stat_activity a
	  JOIN pg_locks l ON l.pid = a.pid AND l.granted AND l.mode = 'RowExclusiveLock'
	  JOIN pg_class c ON c.oid = l.relation AND c.relname = 'active_player_holds'
	  WHERE $1::int = ANY(pg_blocking_pids(a.pid))`, pid); n != 2 {
		t.Fatalf("round %d: %d of the two blocked fills have written a player hold, want 2", round, n)
	}
	if err := gate.Rollback(e.Ctx); err != nil {
		t.Fatal(err)
	}
	for range reqs {
		select {
		case <-done:
		case <-time.After(20 * time.Second):
			t.Fatalf("round %d: a fill never answered after the gate opened", round)
		}
	}
	return got
}
