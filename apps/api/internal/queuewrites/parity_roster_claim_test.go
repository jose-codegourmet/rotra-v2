package queuewrites_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// B2-4 (activateClubMembership in packages/db/src/player/my-clubs.ts): the claim of a transfer link makes the claimant a member with
// createMany … skipDuplicates, so a Join club that inserted the same (club, player) row in the meantime leaves the claim standing.
//
// The race is made deterministic: a transaction inserts Hugh's membership of Smash and holds it uncommitted. The claim's existence check
// does not see the uncommitted row, so its insert waits on that transaction's unique key; once the claim is seen blocked by it
// (pg_blocking_pids), the transaction commits and the claim's insert meets the duplicate.

const prHughPlayer = "d4000000-0000-4000-8000-000000000007"

func TestParityRosterClaimSurvivesAConcurrentJoin(t *testing.T) {
	e := writetest.NewEnv(t, clock, build)
	e.Players = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), scenario(t, "slottransfer.cases.json", "p6_hugh_link"))
	join, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = join.Rollback(e.Ctx) }()
	if _, err := join.Exec(e.Ctx, `INSERT INTO club_players (id, club_id, player_id, display_name, nickname, added_at, created_at, updated_at)
	 VALUES ('c6000000-0000-4000-8000-000000008401', $1, $2, 'Hugh Reyes', 'Hu', now(), now(), now())`, pdSmashClub, prHughPlayer); err != nil {
		t.Fatal(err)
	}
	var pid int
	if err := join.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	req := writetest.Request{Method: "POST", Path: "/api/public-sessions/noon-break/slot-transfer/link/claim", App: "player", Bearer: e.PlayerPass(t, hughSubject),
		Headers: map[string]string{"Origin": "http://localhost:9000", "Content-Type": "application/json"}, Body: `{"token":"` + linkToken + `"}`}
	go func() { done <- e.Do(req) }()
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("the claim answered before the join committed: %d %s", w.Code, w.Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
	})
	if err := join.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-done:
		if w.Code != http.StatusOK {
			t.Fatalf("the claim: %d %s, want 200", w.Code, w.Body.String())
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the claim never answered")
	}
	if n := count(t, e, `SELECT count(*)::int FROM session_slot_transfers WHERE session_id = $1 AND recipient_player_id = $2 AND status = 'pending'`, noonSession, prHughPlayer); n != 1 {
		t.Errorf("%d transfers claimed by Hugh, want 1", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM club_players WHERE club_id = $1 AND player_id = $2`, pdSmashClub, prHughPlayer); n != 1 {
		t.Errorf("%d memberships of Hugh, want 1", n)
	}
}
