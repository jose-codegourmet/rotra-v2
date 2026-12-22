package publicreads_test

import (
	"context"
	"testing"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/publicreads"
)

// Record games off (D-2026-11-20-02) makes a session "Not ranked"; its published results show as usual. The
// TypeScript (packages/db/src/queue/public-session.ts) reads the published results for any completed session.
func TestPublishedResultsShowWhenRecordGamesIsOff(t *testing.T) {
	pool := openSeededWith(t, "publicsession.seed.sql")
	mutate(t, pool.Raw(), `UPDATE queue_sessions SET record_games = false WHERE public_slug = 'done-published'`)
	h := server(publicreads.Deps{Pool: pool.Raw(), Limiter: httpapi.NewRateLimiter(1_000_000, nil)})
	body := page(t, h, "done-published", "198.51.100.1")
	if body["recordGames"] != false {
		t.Fatalf("recordGames = %v, want false", body["recordGames"])
	}
	r, _ := body["results"].(map[string]any)
	if r == nil || r["standings"] == nil {
		t.Fatalf("results = %v, want the published standings", body["results"])
	}
}

// A face with no RTR-ID profile shows the picture its club set for it (D-2026-11-09-12): courtPlayer in
// packages/db/src/player/projections.ts reads entry.clubPlayer.avatarRef ?? null.
func TestAGuestFaceOnAGameRowShowsTheClubSetPicture(t *testing.T) {
	pool := playerPagesPool(t)
	const pic = "https://example.test/gail-club.png"
	mutate(t, pool.Raw(), `UPDATE club_players SET avatar_ref = '`+pic+`' WHERE id = 'e2000000-0000-4000-8000-000000000006'`)
	h := server(publicreads.Deps{Pool: pool.Raw(), Limiter: httpapi.NewRateLimiter(1_000_000, nil), ApprovedAlgorithms: []string{"rank-test-v1"}})
	rec := get(h, "/api/players/"+aliceID+"/games", "198.51.100.1")
	if rec.Code != 200 {
		t.Fatalf("games = %d: %s", rec.Code, rec.Body.String())
	}
	body := decode(t, rec.Body.Bytes()).(map[string]any)
	seen := 0
	for _, s := range body["games"].([]any) {
		for _, g := range s.(map[string]any)["games"].([]any) {
			game := g.(map[string]any)
			for _, side := range []string{"partnerPlayers", "opponentPlayers"} {
				for _, f := range game[side].([]any) {
					face := f.(map[string]any)
					if face["name"] != "Gail Guest" {
						continue
					}
					seen++
					if face["picture"] != pic || face["playerId"] != nil {
						t.Errorf("Gail Guest face = %v, want picture %s and no player ID", face, pic)
					}
				}
			}
		}
	}
	if seen == 0 {
		t.Fatal("no Gail Guest face on Alice's game rows")
	}
}

// olderCount counts rankedFacts (projections.ts): counted facts of ranked sessions only. A session run with Record
// games off (D-2026-11-20-02) is left out of the count.
func TestRankOlderCountLeavesOutNotRankedSessions(t *testing.T) {
	pool := playerPagesPool(t)
	h := server(publicreads.Deps{Pool: pool.Raw(), Limiter: httpapi.NewRateLimiter(1_000_000, nil), ApprovedAlgorithms: []string{"rank-test-v1"}})
	rank := func() map[string]any {
		t.Helper()
		rec := get(h, "/api/players/"+aliceID+"/rank", "198.51.100.1")
		if rec.Code != 200 {
			t.Fatalf("rank = %d: %s", rec.Code, rec.Body.String())
		}
		return decode(t, rec.Body.Bytes()).(map[string]any)["rank"].(map[string]any)
	}
	before := rank()
	if before["recentCount"] != float64(5) || before["olderCount"] != float64(3) {
		t.Fatalf("baseline rank %v, want recentCount 5 and olderCount 3", before)
	}
	// Alice's counted facts are 8 in all; turn Record games off on the session holding the most of them.
	var session string
	var k int
	if err := pool.Raw().QueryRow(context.Background(), `SELECT session_id::text, count(*)::int FROM player_match_facts
		WHERE player_id_at_finalization = $1 AND full_participation AND standard_match
		GROUP BY session_id ORDER BY count(*) DESC, session_id LIMIT 1`, aliceID).Scan(&session, &k); err != nil {
		t.Fatal(err)
	}
	mutate(t, pool.Raw(), `UPDATE queue_sessions SET record_games = false WHERE id = '`+session+`'`)
	want := max(0, 8-k-5)
	if got := rank()["olderCount"]; got != float64(want) {
		t.Fatalf("olderCount = %v after %s (%d counted facts) went not ranked, want %d", got, session, k, want)
	}
	// Every session not ranked: nothing counts, and the older count never goes below zero.
	mutate(t, pool.Raw(), `UPDATE queue_sessions SET record_games = false`)
	if got := rank()["olderCount"]; got != float64(0) {
		t.Fatalf("olderCount = %v with no ranked session, want 0", got)
	}
}

// playerPagesPool is the player pages fixture after the capture's reset statements (the base scenario).
func playerPagesPool(t *testing.T) *db.Pool {
	t.Helper()
	var cases playerCasesFile
	readTestdata(t, "playerpages.cases.json", &cases)
	pool := openSeededWith(t, "playerpages.seed.sql")
	for _, stmt := range cases.Reset {
		if _, err := pool.Raw().Exec(context.Background(), stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	return pool
}
