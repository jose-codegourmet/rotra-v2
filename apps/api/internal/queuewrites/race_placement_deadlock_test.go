package queuewrites_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Two clubs put on court, at the same instant, matches that share two registered players, Ann and Ben, named in opposite orders
// (D-2026-11-29-02). Smash's S3 match 2 is Ann (team A) vs Ben (team B); Lapsed Club's S8 match is Ben (team A) vs Ann (team B).
// Each placement inserts one player hold per player, and a hold another transaction has written but not committed makes the insert
// wait. Inserted in each match's own order, Smash would hold Ann and wait on Ben while Lapsed holds Ben and waits on Ann: a deadlock,
// which Postgres breaks by aborting one of them (40P01, a server error). Inserted in one order for everyone, the second one waits and
// then finds the player held: 409 playingElsewhere by hand, a skipped match under Auto Queue.

const (
	pdAnnS3     = "a7000000-0000-4000-8000-000000000022"
	pdBenS3     = "a7000000-0000-4000-8000-000000000023"
	pdAnnLapsed = "a7000000-0000-4000-8000-000000000922"
	pdAnnSaved  = "c6000000-0000-4000-8000-000000000921"
	pdLapsedClb = "c9000000-0000-4000-8000-000000000002"
	pdSmashClub = "c9000000-0000-4000-8000-000000000001"
	pdRounds    = 25
)

// pdScenario is the court-fill scenario with Lapsed Club's match waiting (not on court) and holding both Ben and Ann, and Ann known by
// her account in S3. auto puts both sessions in Auto Queue; otherwise both are in Manual Queue.
func pdScenario(t *testing.T, auto bool) []string {
	t.Helper()
	base, _ := aqScenario(t)
	stmts := []string{}
	for _, s := range base {
		if !strings.Contains(s, "'"+aqLapsedMatch+"'") {
			stmts = append(stmts, s)
		}
	}
	if len(stmts) != len(base)-5 {
		t.Fatalf("dropped %d of Lapsed Club's match rows, want 5", len(base)-len(stmts))
	}
	mode := "manual"
	if auto {
		mode = "auto"
	}
	stmts = append(stmts,
		`UPDATE session_players SET player_id_at_entry = '`+osAnn+`' WHERE id = '`+pdAnnS3+`'`,
		`INSERT INTO club_players (id, club_id, player_id, display_name, shared_entry_id, added_at, revision, created_at, updated_at) VALUES
		 ('`+pdAnnSaved+`', '`+pdLapsedClb+`', '`+osAnn+`', 'Ann Reyes', NULL, TIMESTAMPTZ '2026-11-01 00:00:00+00', 1, TIMESTAMPTZ '2026-11-01 00:00:00+00', TIMESTAMPTZ '2026-11-01 00:00:00+00')`,
		`INSERT INTO session_players (id, club_id, session_id, club_player_id, player_id_at_entry, name_snapshot, present, present_changed_at, skill_level_id, confirmed_at, joined_at, created_at, updated_at, revision) VALUES
		 ('`+pdAnnLapsed+`', '`+pdLapsedClb+`', '`+aqS8+`', '`+pdAnnSaved+`', '`+osAnn+`', 'Ann Reyes', true, TIMESTAMPTZ '2026-11-19 01:00:00+00', 3, TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', TIMESTAMPTZ '2026-11-19 01:00:00+00', 1)`,
		`INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, created_at, updated_at, revision) VALUES
		 ('`+aqLapsedMatch+`', '`+pdLapsedClb+`', '`+aqS8+`', 1, 'waiting', 'singles', 1, 'manual', false, 'a4100000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00', 1)`,
		// Ben's participation sorts first (same time, lower id): Lapsed's lineup order is Ben, Ann; Smash's is Ann, Ben.
		`INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES
		 ('a4200000-0000-4000-8000-000000000920', '`+pdLapsedClb+`', '`+aqS8+`', '`+aqLapsedMatch+`', 'a7000000-0000-4000-8000-000000000920', 'A', 1, 'a4300000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00'),
		 ('a4200000-0000-4000-8000-000000000921', '`+pdLapsedClb+`', '`+aqS8+`', '`+aqLapsedMatch+`', '`+pdAnnLapsed+`', 'B', 1, 'a4300000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00')`,
		`UPDATE queue_sessions SET court_fill_mode = '`+mode+`' WHERE id IN ('`+aqS3+`', '`+aqS8+`')`,
	)
	return stmts
}

// pdPlace is Put on court by hand of match on court, by the club of subject.
func pdPlace(e *writetest.Env, t *testing.T, subject, session, match, court string, op int) writetest.Request {
	t.Helper()
	raw, err := json.Marshal(map[string]any{"operationId": fmt.Sprintf("b9000000-0000-4000-8000-%012d", op), "courtIds": []string{court}})
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/matches/" + match + "/place", App: "club", Bearer: e.ClubPass(t, subject), Body: string(raw)}
}

// pdHolds is how many player holds a match has, and how many of Ann's and Ben's holds there are in all.
func pdHolds(t *testing.T, e *writetest.Env, match string) (ofMatch, ann, ben int) {
	return count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1`, match),
		count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, osAnn),
		count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, osBen)
}

func pdState(t *testing.T, e *writetest.Env, match string) string {
	t.Helper()
	var state string
	if err := e.Pool.QueryRow(e.Ctx, `SELECT state::text FROM matches WHERE id = $1`, match).Scan(&state); err != nil {
		t.Fatal(err)
	}
	return state
}

// pdCheck checks that won is On court holding both shared players, lost is still waiting in the queue holding nobody, and Ann and Ben
// are held once each.
func pdCheck(t *testing.T, e *writetest.Env, round int, won, lost string) {
	t.Helper()
	if s := pdState(t, e, won); s != "on_court" {
		t.Fatalf("round %d: the winning match %s is %s, want on_court", round, won, s)
	}
	if s := pdState(t, e, lost); s != "waiting" {
		t.Fatalf("round %d: the losing match %s is %s, want waiting", round, lost, s)
	}
	if n := count(t, e, `SELECT count(*)::int FROM matches WHERE id = $1 AND queue_position IS NOT NULL AND placed_at IS NULL`, lost); n != 1 {
		t.Fatalf("round %d: the losing match %s is not in the queue", round, lost)
	}
	if n, _, _ := pdHolds(t, e, lost); n != 0 {
		t.Fatalf("round %d: the losing match %s holds %d players, want 0", round, lost, n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1 AND player_id IN ($2, $3)`, won, osAnn, osBen); n != 2 {
		t.Fatalf("round %d: the winning match %s holds %d of Ann and Ben, want 2", round, won, n)
	}
	if _, ann, ben := pdHolds(t, e, won); ann != 1 || ben != 1 {
		t.Fatalf("round %d: Ann held %d times, Ben %d, want 1 each", round, ann, ben)
	}
}

// E1, E2: both clubs' commands at the same instant, for many rounds. By hand: one 200 and one 409 playingElsewhere. Under Auto Queue
// (each club's court fill): both 200, the shared match On court at one club and still in the queue at the other.
func TestRaceTwoClubsPlaceMatchesSharingTwoPlayers(t *testing.T) {
	t.Run("by hand", func(t *testing.T) {
		stmts := pdScenario(t, false)
		e, seed := aqEnv(t, stmts)
		wins := map[string]int{}
		for i := range pdRounds {
			e.Reseed(t, seed, stmts)
			got := e.DoAll([]writetest.Request{
				pdPlace(e, t, smash, aqS3, aqMatch2, aqCourt3, 2*i),
				pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 2*i+1),
			})
			noServerError(t, i, got)
			var refused *httptest.ResponseRecorder
			switch {
			case got[0].Code == http.StatusOK && got[1].Code == http.StatusConflict:
				refused = got[1]
				wins["smash"]++
				pdCheck(t, e, i, aqMatch2, aqLapsedMatch)
			case got[0].Code == http.StatusConflict && got[1].Code == http.StatusOK:
				refused = got[0]
				wins["lapsed"]++
				pdCheck(t, e, i, aqLapsedMatch, aqMatch2)
			default:
				t.Fatalf("round %d: Smash %d %s | Lapsed %d %s, want one 200 and one 409", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
			}
			if _, ok := errorFields(t, refused)["playingElsewhere"]; !ok {
				t.Fatalf("round %d: the refusal has no playingElsewhere: %s", i, refused.Body.String())
			}
		}
		t.Logf("%d rounds: %v", pdRounds, wins)
	})
	t.Run("auto queue", func(t *testing.T) {
		stmts := pdScenario(t, true)
		e, seed := aqEnv(t, stmts)
		wins := map[string]int{}
		for i := range pdRounds {
			e.Reseed(t, seed, stmts)
			got := e.DoAll([]writetest.Request{
				aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4),
				aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8),
			})
			noServerError(t, i, got)
			if got[0].Code != http.StatusOK || got[1].Code != http.StatusOK {
				t.Fatalf("round %d: Smash %d %s | Lapsed %d %s, want both 200", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
			}
			smashPlaced, lapsedPlaced := placedIDs(t, got[0]), placedIDs(t, got[1])
			switch {
			case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch2}) && len(lapsedPlaced) == 0:
				wins["smash"]++
				pdCheck(t, e, i, aqMatch2, aqLapsedMatch)
			case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch3}) && slices.Equal(lapsedPlaced, []string{aqLapsedMatch}):
				wins["lapsed"]++
				pdCheck(t, e, i, aqLapsedMatch, aqMatch2)
			default:
				t.Fatalf("round %d: Smash placed %v, Lapsed placed %v", i, smashPlaced, lapsedPlaced)
			}
		}
		t.Logf("%d rounds: %v", pdRounds, wins)
	})
}

// E1, E2 made certain: the deadlock's two halves pinned in place, every round. An outside transaction does what Smash's placement of
// match 2 does (match 2 On court, Ann's hold, then Ben's: Ann sorts first) and stops after Ann's hold. Lapsed Club's real command is
// sent and waits on it; then the outside transaction writes Ben's hold and commits. Taken in one order, Lapsed's command holds neither
// player while it waits, so Ben's hold goes in at once and Lapsed's command then finds Ann held. Taken in its lineup's order (Ben,
// then Ann), Lapsed's command holds Ben and waits on Ann while the outside transaction waits on Ben: a deadlock.
func TestPlacementInOppositeOrderWaitsAndNeverDeadlocks(t *testing.T) {
	for _, c := range []struct {
		name  string
		auto  bool
		req   func(e *writetest.Env, i int) writetest.Request
		check func(t *testing.T, i int, w *httptest.ResponseRecorder)
	}{
		{
			name: "by hand",
			req: func(e *writetest.Env, i int) writetest.Request {
				return pdPlace(e, t, aqLapsedSubject, aqS8, aqLapsedMatch, aqCourt8, 500+i)
			},
			check: func(t *testing.T, i int, w *httptest.ResponseRecorder) {
				if w.Code != http.StatusConflict {
					t.Fatalf("round %d: Lapsed's place %d %s, want 409", i, w.Code, w.Body.String())
				}
				if _, ok := errorFields(t, w)["playingElsewhere"]; !ok {
					t.Fatalf("round %d: the refusal has no playingElsewhere: %s", i, w.Body.String())
				}
			},
		},
		{
			name: "auto queue",
			auto: true,
			req: func(e *writetest.Env, _ int) writetest.Request {
				return aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8)
			},
			check: func(t *testing.T, i int, w *httptest.ResponseRecorder) {
				if w.Code != http.StatusOK {
					t.Fatalf("round %d: Lapsed's court fill %d %s, want 200", i, w.Code, w.Body.String())
				}
				if got := placedIDs(t, w); len(got) != 0 {
					t.Fatalf("round %d: Lapsed placed %v, want none", i, got)
				}
			},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			stmts := pdScenario(t, c.auto)
			e, seed := aqEnv(t, stmts)
			for i := range pdRounds {
				e.Reseed(t, seed, stmts)
				w := pdPinned(t, e, i, c.req(e, i))
				c.check(t, i, w)
				pdCheck(t, e, i, aqMatch2, aqLapsedMatch)
			}
		})
	}
}

// pdPinned runs one pinned round (see TestPlacementInOppositeOrderWaitsAndNeverDeadlocks) and answers the real command's response.
func pdPinned(t *testing.T, e *writetest.Env, round int, req writetest.Request) *httptest.ResponseRecorder {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	hold := func(entry, player string) string {
		return `INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, held_at) VALUES
		 ('` + entry + `', '` + pdSmashClub + `', '` + aqS3 + `', '` + aqMatch2 + `', '` + player + `', TIMESTAMPTZ '2026-11-19 04:00:00+00')`
	}
	for _, s := range []string{
		`UPDATE matches SET state = 'on_court', placed_at = TIMESTAMPTZ '2026-11-19 04:00:00+00', queue_position = NULL, revision = revision + 1 WHERE id = '` + aqMatch2 + `'`,
		hold(pdAnnS3, osAnn),
	} {
		if _, err := tx.Exec(e.Ctx, s); err != nil {
			t.Fatalf("round %d: %.60s: %v", round, s, err)
		}
	}
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(req) }()
	// The command waits on Ann's uncommitted hold.
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("round %d: answered before Smash's hold on Ann committed: %d %s", round, w.Code, w.Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
	})
	// Ben's hold must go in without waiting on the command; a deadlock aborts one of the two.
	if _, err := tx.Exec(e.Ctx, hold(pdBenS3, osBen)); err != nil {
		w := <-done
		t.Fatalf("round %d: Smash's hold on Ben: %v (Lapsed answered %d %s)", round, err, w.Code, w.Body.String())
	}
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatalf("round %d: commit: %v", round, err)
	}
	select {
	case w := <-done:
		return w
	case <-time.After(10 * time.Second):
		t.Fatalf("round %d: never answered after Smash's holds committed", round)
		return nil
	}
}
