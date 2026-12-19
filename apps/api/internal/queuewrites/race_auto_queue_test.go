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

// Auto Queue losing a race for a player to another club (D-2026-11-29-02). S3 (Smash, Auto) has three waiting singles matches; Ben is
// in match 2. Lapsed Club's S8 puts Ben on court in the same instant: its hold is written but not committed when Smash's command
// fills. The pre-check cannot see that hold; the insert waits for it and then finds Ben held. Auto Queue must skip match 2 as it does
// when the hold was committed first (match 2 stays waiting, match 3 takes the second court), and the triggering command still answers.
// Placing match 2 by hand is still refused by name.

const (
	aqS3            = "a3000000-0000-4000-8000-000000000003"
	aqS8            = "a3000000-0000-4000-8000-000000000008"
	aqLapsedSubject = "c7000000-0000-4000-8000-000000000002"
	aqBen           = "d4000000-0000-4000-8000-000000000002"
	aqMatch1        = "a4000000-0000-4000-8000-000000000001"
	aqMatch2        = "a4000000-0000-4000-8000-000000000002"
	aqMatch3        = "a4000000-0000-4000-8000-000000000003"
	aqLapsedMatch   = "a4000000-0000-4000-8000-000000000920"
	aqCourt3        = "a2c00000-0000-4000-8000-000000000003"
	aqCourt4        = "a2c00000-0000-4000-8000-000000000004"
	aqCourt8        = "a2c00000-0000-4000-8000-000000000008"
	aqRounds        = 25
)

// aqScenario is the court-fill golden scenario: everything but Lapsed Club's two player holds (base), and those holds.
func aqScenario(t *testing.T) (base, holds []string) {
	t.Helper()
	var doc struct {
		Scenarios map[string][]string `json:"scenarios"`
	}
	writetest.ReadJSON(t, "testdata", "requests.cases.json", &doc)
	all := doc.Scenarios["os_s3_waiting_matches_auto_ben_playing_at_lapsed"]
	if len(all) != 26 {
		t.Fatalf("scenario has %d statements, want 26", len(all))
	}
	for _, s := range all[24:] {
		if !strings.HasPrefix(s, "INSERT INTO active_player_holds") {
			t.Fatalf("the scenario's last statements are not the player holds: %.60s", s)
		}
	}
	return all[:24], all[24:]
}

func aqEnv(t *testing.T, stmts []string) (*writetest.Env, string) {
	t.Helper()
	e := writetest.NewEnv(t, clock, build)
	e.Clubs = true
	seed := writetest.ReadSeed(t, "testdata", "queue.seed.sql")
	e.Reseed(t, seed, stmts)
	return e, seed
}

func aqCourtFill(e *writetest.Env, t *testing.T, subject, session string, courts ...string) writetest.Request {
	t.Helper()
	raw, err := json.Marshal(map[string]any{"courtIds": courts})
	if err != nil {
		t.Fatal(err)
	}
	return writetest.Request{Method: "POST", Path: "/api/sessions/" + session + "/court-fill", App: "club", Bearer: e.ClubPass(t, subject), Body: string(raw)}
}

// raced sends req while stmts are written in an outside transaction and not committed, waits until req is blocked by that transaction,
// commits it, and answers req's response.
func raced(t *testing.T, e *writetest.Env, stmts []string, req writetest.Request) *httptest.ResponseRecorder {
	t.Helper()
	tx, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(e.Ctx) }()
	for _, s := range stmts {
		if _, err := tx.Exec(e.Ctx, s); err != nil {
			t.Fatalf("%.60s: %v", s, err)
		}
	}
	var pid int
	if err := tx.QueryRow(e.Ctx, `SELECT pg_backend_pid()`).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() { done <- e.Do(req) }()
	waitFor(t, e, func() bool {
		select {
		case w := <-done:
			t.Fatalf("answered before the other club's hold committed: %d %s", w.Code, w.Body.String())
		default:
		}
		return count(t, e, `SELECT count(*)::int FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, pid) > 0
	})
	if err := tx.Commit(e.Ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case w := <-done:
		return w
	case <-time.After(10 * time.Second):
		t.Fatal("never answered after the other club's hold committed")
		return nil
	}
}

// placedIDs are the matches a command answers as placed by Auto Queue: court-fill's result.placed or a match command's autoPlaced.
func placedIDs(t *testing.T, w *httptest.ResponseRecorder) []string {
	t.Helper()
	var body struct {
		Result struct {
			Placed []struct {
				ID string `json:"id"`
			} `json:"placed"`
		} `json:"result"`
		AutoPlaced []struct {
			ID string `json:"id"`
		} `json:"autoPlaced"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("%d %s: %v", w.Code, w.Body.String(), err)
	}
	ids := []string{}
	for _, m := range body.Result.Placed {
		ids = append(ids, m.ID)
	}
	for _, m := range body.AutoPlaced {
		ids = append(ids, m.ID)
	}
	return ids
}

func aqQueueRevision(t *testing.T, e *writetest.Env) int {
	return count(t, e, `SELECT queue_revision::int FROM queue_sessions WHERE id = $1`, aqS3)
}

// aqWaiting is match 2 as the queue knows it: state, place, revision and placement.
func aqWaiting(t *testing.T, e *writetest.Env) string {
	t.Helper()
	var state string
	var position, revision *int
	var placed *time.Time
	if err := e.Pool.QueryRow(e.Ctx, `SELECT state::text, queue_position, revision::int, placed_at FROM matches WHERE id = $1`, aqMatch2).
		Scan(&state, &position, &revision, &placed); err != nil {
		t.Fatal(err)
	}
	return fmt.Sprintf("state=%s position=%v revision=%v placed=%v", state, deref(position), deref(revision), placed)
}

func deref(p *int) any {
	if p == nil {
		return nil
	}
	return *p
}

// aqSkipped checks match 2 was skipped and left nothing behind, Ben is held once (by S8), and matches 1 and 3 are on courts 1 and 2.
func aqSkipped(t *testing.T, e *writetest.Env, before string) {
	t.Helper()
	if got := aqWaiting(t, e); got != before {
		t.Errorf("match 2 is %s, want it as it was: %s", got, before)
	}
	for _, table := range []string{"active_court_holds", "match_court_usage", "active_player_holds"} {
		if n := count(t, e, `SELECT count(*)::int FROM `+table+` WHERE match_id = $1`, aqMatch2); n != 0 {
			t.Errorf("match 2 has %d rows in %s, want 0", n, table)
		}
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, aqBen); n != 1 {
		t.Errorf("Ben has %d holds, want 1", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1 AND session_id = $2`, aqBen, aqS8); n != 1 {
		t.Errorf("Ben's hold is not Lapsed Club's (S8 holds %d)", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_court_holds h JOIN matches m ON m.id = h.match_id
	  WHERE m.state = 'on_court' AND ((h.match_id = $1 AND h.court_id = $2) OR (h.match_id = $3 AND h.court_id = $4))`,
		aqMatch1, aqCourt3, aqMatch3, aqCourt4); n != 2 {
		t.Errorf("%d of matches 1 and 3 on their courts, want 2", n)
	}
}

// C1, C2, C4: a command that triggers Auto Queue while Lapsed Club's hold on Ben is in flight answers, skips match 2 and places match 3.
func TestAutoQueueSkipsAMatchWhosePlayerAnotherClubPlacesAtOnce(t *testing.T) {
	base, holds := aqScenario(t)
	for _, c := range []struct {
		name   string
		extra  []string
		req    func(e *writetest.Env) writetest.Request
		status int
		bumps  int // the fill's one bump, and the command's own when it has one
		check  func(t *testing.T, e *writetest.Env, w *httptest.ResponseRecorder)
	}{
		{
			name:   "court fill",
			req:    func(e *writetest.Env) writetest.Request { return aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4) },
			status: http.StatusOK,
			bumps:  1,
		},
		{
			name:  "turning Auto Queue on",
			extra: []string{`UPDATE queue_sessions SET court_fill_mode = 'manual' WHERE id = '` + aqS3 + `'`},
			req: func(e *writetest.Env) writetest.Request {
				return jsonRequest(e, t, "PATCH", "/api/sessions/"+aqS3+"/court-fill", map[string]any{"mode": "auto"})
			},
			status: http.StatusOK,
			bumps:  2,
			check: func(t *testing.T, e *writetest.Env, _ *httptest.ResponseRecorder) {
				if n := count(t, e, `SELECT count(*)::int FROM queue_sessions WHERE id = $1 AND court_fill_mode = 'auto'`, aqS3); n != 1 {
					t.Error("the session is not in Auto Queue")
				}
			},
		},
		{
			name: "add match",
			req: func(e *writetest.Env) writetest.Request {
				return jsonRequest(e, t, "POST", "/api/sessions/"+aqS3+"/matches", map[string]any{
					"operationId": "b4000000-0000-4000-8000-000000000501",
					"lineup":      map[string]any{"format": "singles", "teamA": []string{"a7000000-0000-4000-8000-000000000020"}, "teamB": []string{"a7000000-0000-4000-8000-000000000021"}},
				})
			},
			status: http.StatusCreated,
			bumps:  2,
			check: func(t *testing.T, e *writetest.Env, w *httptest.ResponseRecorder) {
				var body struct {
					Result struct {
						ID    string `json:"id"`
						State string `json:"state"`
					} `json:"result"`
				}
				if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if n := count(t, e, `SELECT count(*)::int FROM matches WHERE id = $1 AND session_id = $2 AND state = 'waiting'`, body.Result.ID, aqS3); n != 1 {
					t.Errorf("the added match %q is not waiting in S3: %s", body.Result.ID, w.Body.String())
				}
			},
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			e, _ := aqEnv(t, append(slices.Clone(base), c.extra...))
			before, revision := aqWaiting(t, e), aqQueueRevision(t, e)
			req := c.req(e)
			w := raced(t, e, holds, req)
			if w.Code != c.status {
				t.Fatalf("%d %s, want %d", w.Code, w.Body.String(), c.status)
			}
			if got := placedIDs(t, w); !slices.Equal(got, []string{aqMatch1, aqMatch3}) {
				t.Errorf("placed %v, want matches 1 and 3", got)
			}
			aqSkipped(t, e, before)
			if got := aqQueueRevision(t, e); got != revision+c.bumps {
				t.Errorf("queue revision %d, want %d", got, revision+c.bumps)
			}
			if c.check != nil {
				c.check(t, e, w)
			}
		})
	}
}

// The control: with Lapsed Club's hold committed first, the same court fill gives the same answer.
func TestAutoQueueSkipsAMatchWhosePlayerIsOnCourtElsewhere(t *testing.T) {
	base, holds := aqScenario(t)
	e, _ := aqEnv(t, append(slices.Clone(base), holds...))
	before, revision := aqWaiting(t, e), aqQueueRevision(t, e)
	w := e.Do(aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4))
	if w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if got := placedIDs(t, w); !slices.Equal(got, []string{aqMatch1, aqMatch3}) {
		t.Errorf("placed %v, want matches 1 and 3", got)
	}
	aqSkipped(t, e, before)
	if got := aqQueueRevision(t, e); got != revision+1 {
		t.Errorf("queue revision %d, want %d", got, revision+1)
	}
}

// C3, C4: Put on court by hand of match 2 while Lapsed Club's hold on Ben is in flight is still refused by name, and leaves nothing.
func TestPlaceByHandIsRefusedWhenAnotherClubPlacesThePlayerAtOnce(t *testing.T) {
	base, holds := aqScenario(t)
	e, _ := aqEnv(t, base)
	before, revision := aqWaiting(t, e), aqQueueRevision(t, e)
	req := jsonRequest(e, t, "POST", "/api/sessions/"+aqS3+"/matches/"+aqMatch2+"/place", map[string]any{
		"operationId": "b9000000-0000-4000-8000-000000000990", "courtIds": []string{aqCourt3}})
	w := raced(t, e, holds, req)
	if w.Code != http.StatusConflict {
		t.Fatalf("%d %s, want 409", w.Code, w.Body.String())
	}
	if _, ok := errorFields(t, w)["playingElsewhere"]; !ok {
		t.Fatalf("the refusal has no playingElsewhere: %s", w.Body.String())
	}
	if got := aqWaiting(t, e); got != before {
		t.Errorf("match 2 is %s, want it as it was: %s", got, before)
	}
	for _, table := range []string{"active_court_holds", "match_court_usage", "active_player_holds"} {
		if n := count(t, e, `SELECT count(*)::int FROM `+table+` WHERE session_id = $1`, aqS3); n != 0 {
			t.Errorf("S3 has %d rows in %s, want 0", n, table)
		}
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1 AND session_id = $2`, aqBen, aqS8); n != 1 {
		t.Errorf("Ben's one hold is not Lapsed Club's (S8 holds %d)", n)
	}
	if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, aqBen); n != 1 {
		t.Errorf("Ben has %d holds, want 1", n)
	}
	if got := aqQueueRevision(t, e); got != revision {
		t.Errorf("queue revision %d, want %d", got, revision)
	}
}

// C7: two clubs' Auto Queue fills contend for Ben, the one player they share, released together: neither is refused or fails, and Ben
// is held once. S8 (Lapsed Club) runs in Auto with Ben's match waiting and its court free.
func TestRaceTwoClubsAutoQueueTheSamePlayer(t *testing.T) {
	base, _ := aqScenario(t)
	stmts := []string{}
	for _, s := range base {
		if !strings.Contains(s, "'"+aqLapsedMatch+"'") {
			stmts = append(stmts, s)
		}
	}
	if len(stmts) != len(base)-5 {
		t.Fatalf("dropped %d of Lapsed Club's match rows, want 5 (match, 2 participations, court usage, court hold)", len(base)-len(stmts))
	}
	stmts = append(stmts,
		`INSERT INTO matches (id, club_id, session_id, match_no, state, format, queue_position, origin, manual_protected, source_operation_id, created_at, updated_at, revision) VALUES
		 ('`+aqLapsedMatch+`', 'c9000000-0000-4000-8000-000000000002', '`+aqS8+`', 1, 'waiting', 'singles', 1, 'manual', false, 'a4100000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00', 1)`,
		`INSERT INTO match_participations (id, club_id, session_id, match_id, session_player_id, team, segment_no, joined_operation_id, joined_at, started_with_match, finished_with_match, created_at, updated_at) VALUES
		 ('a4200000-0000-4000-8000-000000000920', 'c9000000-0000-4000-8000-000000000002', '`+aqS8+`', '`+aqLapsedMatch+`', 'a7000000-0000-4000-8000-000000000920', 'A', 1, 'a4300000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00'),
		 ('a4200000-0000-4000-8000-000000000921', 'c9000000-0000-4000-8000-000000000002', '`+aqS8+`', '`+aqLapsedMatch+`', 'a7000000-0000-4000-8000-000000000921', 'B', 1, 'a4300000-0000-4000-8000-000000000920', TIMESTAMPTZ '2026-11-19 03:30:00+00', false, false, TIMESTAMPTZ '2026-11-19 03:30:00+00', TIMESTAMPTZ '2026-11-19 03:30:00+00')`,
		`UPDATE queue_sessions SET court_fill_mode = 'auto' WHERE id = '`+aqS8+`'`,
	)
	e, seed := aqEnv(t, stmts)
	smashFill := func() writetest.Request { return aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4) }
	lapsedFill := func() writetest.Request { return aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8) }

	// Controls: alone, each club's fill places Ben's match, so the two really contend for him.
	if w := e.Do(lapsedFill()); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqLapsedMatch}) {
		t.Fatalf("Lapsed Club's fill alone: %d %s", w.Code, w.Body.String())
	}
	e.Reseed(t, seed, stmts)
	if w := e.Do(smashFill()); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqMatch1, aqMatch2}) {
		t.Fatalf("Smash's fill alone: %d %s", w.Code, w.Body.String())
	}

	wins := map[string]int{}
	for i := range aqRounds {
		e.Reseed(t, seed, stmts)
		got := e.DoAll([]writetest.Request{smashFill(), lapsedFill()})
		noServerError(t, i, got)
		if got[0].Code != http.StatusOK || got[1].Code != http.StatusOK {
			t.Fatalf("round %d: Smash %d %s | Lapsed %d %s", i, got[0].Code, got[0].Body.String(), got[1].Code, got[1].Body.String())
		}
		if n := count(t, e, `SELECT count(*)::int FROM active_player_holds WHERE player_id = $1`, aqBen); n != 1 {
			t.Fatalf("round %d: Ben has %d holds, want 1", i, n)
		}
		smashPlaced, lapsedPlaced := placedIDs(t, got[0]), placedIDs(t, got[1])
		switch {
		case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch2}) && len(lapsedPlaced) == 0:
			wins["smash"]++
		case slices.Equal(smashPlaced, []string{aqMatch1, aqMatch3}) && slices.Equal(lapsedPlaced, []string{aqLapsedMatch}):
			wins["lapsed"]++
		default:
			t.Fatalf("round %d: Smash placed %v, Lapsed placed %v", i, smashPlaced, lapsedPlaced)
		}
		if n := count(t, e, `SELECT count(*)::int FROM matches WHERE id IN ($1, $2) AND state = 'waiting' AND placed_at IS NULL`, aqMatch2, aqLapsedMatch); n != 1 {
			t.Fatalf("round %d: %d of Ben's two matches waiting, want 1", i, n)
		}
	}
	t.Logf("Ben went on court at: %v", wins)
}
