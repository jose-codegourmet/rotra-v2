package queuewrites_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// An Auto Queue fill meets a Player's hold lock that another transaction holds and then lets go without keeping the Player (its
// command is refused, undone at a savepoint, or only released the Player's hold). The fill must wait for it and place the match, as it
// did before hold locks: the Player is free. Scenario: afScenario (race_auto_queue_fill_deadlock_test.go). Ann's key sorts below Ben's.

const afB3 = "a4000000-0000-4000-8000-000000000943"

// blHoldLock takes player's hold lock in an outside transaction, as another command writing that Player's hold would, and answers the
// transaction and its backend.
func blHoldLock(t *testing.T, e *writetest.Env, player string) (pgx.Tx, int) {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(e.Ctx) })
	if _, err := tx.Exec(e.Ctx, `SELECT pg_advisory_xact_lock(hashtextextended('player-hold:' || $1, 0))`, player); err != nil {
		t.Fatal(err)
	}
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	return tx, pid
}

func blSend(e *writetest.Env, req writetest.Request) <-chan *httptest.ResponseRecorder {
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(req) }()
	return done
}

// blBlocked waits until a backend waits on an advisory lock that pid holds, or the request has answered (it did not wait). It answers
// the backend's pid, or the early answer.
func blBlocked(t *testing.T, e *writetest.Env, pid int, done <-chan *httptest.ResponseRecorder) (int, *httptest.ResponseRecorder) {
	t.Helper()
	var early *httptest.ResponseRecorder
	waiter := 0
	waitFor(t, e, func() bool {
		select {
		case early = <-done:
			return true
		default:
		}
		_ = e.Pool.QueryRow(e.Ctx, `SELECT COALESCE(max(pid), 0) FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))
		  AND wait_event_type = 'Lock' AND wait_event = 'advisory'`, pid).Scan(&waiter)
		return waiter != 0
	})
	return waiter, early
}

// blAnswer is the request's answer: the early one, or the one after the lock was let go.
func blAnswer(t *testing.T, early *httptest.ResponseRecorder, done <-chan *httptest.ResponseRecorder) *httptest.ResponseRecorder {
	t.Helper()
	if early != nil {
		return early
	}
	select {
	case w := <-done:
		return w
	case <-time.After(20 * time.Second):
		t.Fatal("never answered after the hold lock was let go")
		return nil
	}
}

// blCheckPlaced checks that w is 200 placing want, that they are On court with all their holds, and that Ann and Ben are each held
// at most once.
func blCheckPlaced(t *testing.T, e *writetest.Env, w *httptest.ResponseRecorder, want ...string) {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("answered %d %s, want 200", w.Code, w.Body.String())
	}
	if got := placedIDs(t, w); !slices.Equal(got, want) {
		t.Fatalf("placed %v, want %v (body %s)", got, want, w.Body.String())
	}
	for _, id := range want {
		if s := pdState(t, e, id); s != "on_court" {
			t.Fatalf("match %s is %s, want on_court", id, s)
		}
		holds := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE match_id = $1`, id)
		open := count(t, e, `SELECT count(*)::int FROM match_participations WHERE match_id = $1 AND left_at IS NULL`, id)
		if holds != open {
			t.Fatalf("match %s holds %d of its %d players", id, holds, open)
		}
	}
	if _, ann, ben := pdHolds(t, e, afA1); ann > 1 || ben > 1 {
		t.Fatalf("Ann held %d times, Ben %d, want at most 1 each", ann, ben)
	}
}

// (a) The fill's first placement needs Ann while another transaction holds her hold lock and then lets go: Smash's fill places A1
// (Ann) and A2 (Ben), as it does alone.
func TestAutoQueueFillWaitsForABusyHoldLockOnItsFirstPlacement(t *testing.T) {
	stmts := afScenario(t)
	e, seed := aqEnv(t, stmts)
	for i := range 5 {
		e.Reseed(t, seed, stmts)
		holder, pid := blHoldLock(t, e, osAnn)
		done := blSend(e, afSmashFill(e, t))
		_, early := blBlocked(t, e, pid, done)
		if err := holder.Rollback(e.Ctx); err != nil {
			t.Fatal(err)
		}
		t.Run(fmt.Sprint("round ", i), func(t *testing.T) { blCheckPlaced(t, e, blAnswer(t, early, done), afA1, afA2) })
	}
}

// (b) The fill has placed B1 (Ben), whose hold lock sorts above Ann's, and its next placement B2 needs Ann while another transaction
// holds her hold lock and then lets go: Lapsed Club's fill places B1 and B2.
func TestAutoQueueFillWaitsForABusyHoldLockBelowOneItHolds(t *testing.T) {
	stmts := afScenario(t)
	e, seed := aqEnv(t, stmts)
	for i := range 5 {
		e.Reseed(t, seed, stmts)
		holder, pid := blHoldLock(t, e, osAnn)
		done := blSend(e, afLapsedFill(e, t))
		_, early := blBlocked(t, e, pid, done)
		if err := holder.Rollback(e.Ctx); err != nil {
			t.Fatal(err)
		}
		t.Run(fmt.Sprint("round ", i), func(t *testing.T) { blCheckPlaced(t, e, blAnswer(t, early, done), afB1, afB2) })
	}
}

// (c) The command released a hold first, then its fill needs a lower one: Lapsed Club sends B1 (Ben) back to the queue, which takes
// Ben's hold lock to delete his hold, and the fill that follows wants B2 (Ann) while another transaction holds Ann's hold lock and then
// lets go. The fill places B2.
func TestSendBackFillWaitsForABusyHoldLockBelowTheReleasedOne(t *testing.T) {
	stmts := afScenario(t)
	e, seed := aqEnv(t, stmts)
	for i := range 5 {
		e.Reseed(t, seed, stmts)
		if w := e.Do(aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8)); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{afB1}) {
			t.Fatalf("Lapsed Club's fill of court 1: %d %s", w.Code, w.Body.String())
		}
		holder, pid := blHoldLock(t, e, osAnn)
		done := blSend(e, writetest.Request{
			Method: "POST", Path: "/api/sessions/" + aqS8 + "/matches/" + afB1 + "/send-back", App: "club",
			Bearer: e.ClubPass(t, aqLapsedSubject), Body: fmt.Sprintf(`{"operationId": "b9100000-0000-4000-8000-%012d"}`, i),
		})
		_, early := blBlocked(t, e, pid, done)
		if err := holder.Rollback(e.Ctx); err != nil {
			t.Fatal(err)
		}
		t.Run(fmt.Sprint("round ", i), func(t *testing.T) {
			blCheckPlaced(t, e, blAnswer(t, early, done), afB2)
			if s := pdState(t, e, afB1); s != "waiting" {
				t.Fatalf("B1 is %s, want waiting", s)
			}
			if n, _, ben := pdHolds(t, e, afB1); n != 0 || ben != 0 {
				t.Fatalf("B1 holds %d players and Ben is held %d times, want 0", n, ben)
			}
		})
	}
}

// (d) The realistic case: Lapsed Club places B3 (Ann vs Ben) by hand while Ben is being put on court in B1 (an outside transaction
// holds his hold lock and writes his hold). Lapsed's placement holds Ann's hold lock and waits for Ben's. Smash's fill of one court
// then wants A1 (Ann). The outside transaction commits: Lapsed's placement is refused (Ben is held) and rolls back, so Ann is free,
// and Smash's fill places A1.
func TestAutoQueueFillPlacesAPlayerWhoseRefusedPlacementHeldTheLock(t *testing.T) {
	stmts := append(afScenario(t),
		`UPDATE queue_sessions SET court_fill_mode = 'manual' WHERE id = '`+aqS8+`'`,
		`INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, created_at, updated_at, revision) VALUES
		 ('`+afB3+`', '`+pdLapsedClb+`', '`+aqS8+`', 3, 'waiting', 'singles', 3, 'manual', false, 'a4100000-0000-4000-8000-000000000943', TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00', 1)`,
		`INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES
		 ('a4200000-0000-4000-8000-000000000943', '`+pdLapsedClb+`', '`+aqS8+`', '`+afB3+`', '`+pdAnnLapsed+`', 'A', 1, 'a4300000-0000-4000-8000-000000000943', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00'),
		 ('a4200000-0000-4000-8000-000000001943', '`+pdLapsedClb+`', '`+aqS8+`', '`+afB3+`', '`+afBenLapsed+`', 'B', 1, 'a4300000-0000-4000-8000-000000000943', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00')`,
	)
	e, seed := aqEnv(t, stmts)
	for i := range 5 {
		e.Reseed(t, seed, stmts)
		// Ben goes on court in B1, in a transaction that has not committed yet (it touches no row Smash's fill reads or writes).
		elsewhere, pid := blHoldLock(t, e, osBen)
		if _, err := elsewhere.Exec(e.Ctx, `UPDATE matches SET state = 'on_court', placed_at = TIMESTAMPTZ '2026-11-19 03:30:00+00' WHERE id = $1`, afB1); err != nil {
			t.Fatal(err)
		}
		if _, err := elsewhere.Exec(e.Ctx, `INSERT INTO active_player_holds (session_player_id, club_id, session_id, match_id, player_id, held_at)
		  VALUES ($1, $2, $3, $4, $5, TIMESTAMPTZ '2026-11-19 03:30:00+00')`, afBenLapsed, pdLapsedClb, aqS8, afB1, osBen); err != nil {
			t.Fatal(err)
		}
		byHand := blSend(e, pdPlace(e, t, aqLapsedSubject, aqS8, afB3, aqCourt8, 100+i))
		lapsed, early := blBlocked(t, e, pid, byHand)
		if early != nil {
			t.Fatalf("round %d: Lapsed Club's placement answered before Ben's hold committed: %d %s", i, early.Code, early.Body.String())
		}
		fill := blSend(e, aqCourtFill(e, t, smash, aqS3, aqCourt3))
		_, earlyFill := blBlocked(t, e, lapsed, fill)
		if err := elsewhere.Commit(e.Ctx); err != nil {
			t.Fatal(err)
		}
		t.Run(fmt.Sprint("round ", i), func(t *testing.T) {
			if w := blAnswer(t, nil, byHand); w.Code != http.StatusConflict {
				t.Fatalf("Lapsed Club's placement answered %d %s, want 409", w.Code, w.Body.String())
			}
			if s := pdState(t, e, afB3); s != "waiting" {
				t.Fatalf("B3 is %s, want waiting", s)
			}
			blCheckPlaced(t, e, blAnswer(t, earlyFill, fill), afA1)
			if _, ann, _ := pdHolds(t, e, afA1); ann != 1 {
				t.Fatalf("Ann held %d times, want 1 (A1)", ann)
			}
		})
	}
}
