package queuewrites

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// J5, J6: the two re-run loops (rosterCommandAfter for join locks, lockedSessionAfter for hold locks), driven by probe commands that ask
// for locks a given number of runs, through the real loops and the real lockHolds. A real command reaches the last run only when other
// clubs keep changing who it must lock, which no test can pin.

// The IDs only key the locks the probes ask for; nothing records them.
const (
	sigPlayer = "d4000000-0000-4000-8000-000000000991"
	sigHolder = "d4000000-0000-4000-8000-000000000992"
)

// lockedBuffer is a log sink the probe server writes to while the test reads it.
type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) lines() []map[string]any {
	l.mu.Lock()
	defer l.mu.Unlock()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(l.b.String()), "\n") {
		var m map[string]any
		if json.Unmarshal([]byte(line), &m) == nil {
			out = append(out, m)
		}
	}
	return out
}

// signalProbe registers:
//   - POST /api/probe/{sessionId}/player-reruns?runs=N: a roster command that finds a player it did not lock (playerLockNeeded) on
//     each of its first N runs.
//   - POST /api/probe/{sessionId}/hold-reruns?runs=N: a session command whose fill asks for hold locks first (holdLocksNeeded) on each
//     of its first N runs; on the last run, which cannot ask, its fill tries sigHolder's hold lock.
func signalProbe(logs *lockedBuffer) writetest.Build {
	return func(pool *pgxpool.Pool, auth *session.Authenticator, _ *slog.Logger, now func() time.Time) func(*http.ServeMux) {
		s := &server{pool: pool, auth: auth, log: slog.New(slog.NewJSONHandler(logs, nil)), now: now}
		rt := signedin.NewRouter()
		runsOf := func(r *http.Request) int {
			n := 0
			for _, c := range r.URL.Query().Get("runs") {
				n = n*10 + int(c-'0')
			}
			return n
		}
		rt.Handle("POST /api/probe/{sessionId}/player-reruns", store.AudienceClub, s.club(func(r *http.Request, club pgtype.UUID) (writes.Result, error) {
			want, runs := runsOf(r), 0
			player, _ := writes.ParseUUID(sigPlayer)
			out, err := s.rosterCommandAfter(r.Context(), club, r.PathValue("sessionId"), nil, func(t *txn) (any, error) {
				if runs++; runs <= want {
					return nil, &playerLockNeeded{key: playerJoinKey(player)}
				}
				return map[string]any{"runs": runs}, nil
			})
			return writes.Result{Body: out}, err
		}))
		rt.Handle("POST /api/probe/{sessionId}/hold-reruns", store.AudienceClub, s.club(func(r *http.Request, club pgtype.UUID) (writes.Result, error) {
			want, runs := runsOf(r), 0
			holder, _ := writes.ParseUUID(sigHolder)
			out, err := s.inSession(r.Context(), club, r.PathValue("sessionId"), func(t *txn) (any, error) {
				if runs++; runs <= want && t.holds.rerun {
					return nil, &holdLocksNeeded{}
				}
				if t.holds.rerun {
					return map[string]any{"runs": runs}, nil
				}
				// The last run: a fill that holds a hold lock sorting above this one may only try it (lockHolds).
				t.holds.fill, t.holds.top, t.holds.floor = true, "~", "~"
				busy, err := t.lockHolds([]string{playerHoldKey(holder)})
				t.holds.fill = false
				return map[string]any{"runs": runs, "busy": busy != ""}, err
			})
			return writes.Result{Body: out}, err
		}))
		return rt.Mount
	}
}

func signalEnv(t *testing.T) (*writetest.Env, *lockedBuffer) {
	t.Helper()
	logs := &lockedBuffer{}
	e := writetest.NewEnv(t, time.Date(2026, 11, 19, 4, 0, 0, 0, time.UTC), signalProbe(logs))
	e.Clubs = true
	e.Reseed(t, writetest.ReadSeed(t, "testdata", "queue.seed.sql"), nil)
	return e, logs
}

// exhaustedLines are the error-level log lines of a command that ran out of runs.
func exhaustedLines(t *testing.T, logs *lockedBuffer) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, m := range logs.lines() {
		if m["msg"] == "queue command ran out of runs with locks still missing" {
			if m["level"] != "ERROR" {
				t.Errorf("logged at %v, want ERROR", m["level"])
			}
			raw, _ := json.Marshal(m)
			if s := string(raw); strings.Contains(s, sigPlayer) || strings.Contains(s, sigHolder) || strings.Contains(s, "-join:") || strings.Contains(s, "-hold:") {
				t.Errorf("the log line names a lock: %s", s)
			}
			out = append(out, m)
		}
	}
	return out
}

func counts(before telemetry.QueueLockSnapshot, lock string) (reruns, exhausted int64) {
	a := telemetry.QueueLocks().Snapshot()
	return a.Reruns[lock] - before.Reruns[lock], a.RerunsExhausted[lock] - before.RerunsExhausted[lock]
}

func TestPlayerLockRerunAndExhaustedSignals(t *testing.T) {
	e, logs := signalEnv(t)
	path := "/api/probe/" + s1 + "/player-reruns?runs="
	// Completes on its first run: nothing.
	before := telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"0", `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockPlayer); r != 0 || x != 0 {
		t.Fatalf("first run: %d reruns, %d exhausted, want 0 and 0", r, x)
	}
	// Needs one more run, then completes: one rerun, not exhausted.
	before = telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"1", `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockPlayer); r != 1 || x != 0 {
		t.Fatalf("second run succeeds: %d reruns, %d exhausted, want 1 and 0", r, x)
	}
	if n := len(exhaustedLines(t, logs)); n != 0 {
		t.Fatalf("%d exhausted log lines, want 0", n)
	}
	// Needs a lock on every run: the last run's refusal is a server error, as before; four reruns and one exhausted, logged once.
	before = telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"9", `{}`); w.Code != 500 {
		t.Fatalf("%d %s, want 500", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockPlayer); r != maxPlayerLockRounds-1 || x != 1 {
		t.Fatalf("every run: %d reruns, %d exhausted, want %d and 1", r, x, maxPlayerLockRounds-1)
	}
	if got := exhaustedLines(t, logs); len(got) != 1 || got[0]["lock"] != telemetry.LockPlayer {
		t.Fatalf("exhausted log lines %v, want one for the player lock", got)
	}
}

func TestHoldLockRerunAndExhaustedSignals(t *testing.T) {
	e, logs := signalEnv(t)
	path := "/api/probe/" + s1 + "/hold-reruns?runs="
	// Needs one more run, then completes: one rerun, not exhausted.
	before := telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"1", `{}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockHold); r != 1 || x != 0 {
		t.Fatalf("second run succeeds: %d reruns, %d exhausted, want 1 and 0", r, x)
	}
	// Reaches the last run and takes the lock it tries there: four reruns, nothing missing.
	before = telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"9", `{}`); w.Code != 200 || strings.Contains(w.Body.String(), `"busy":true`) {
		t.Fatalf("%d %s, want 200 with the lock taken", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockHold); r != maxPlayerLockRounds-1 || x != 0 {
		t.Fatalf("last run takes its lock: %d reruns, %d exhausted, want %d and 0", r, x, maxPlayerLockRounds-1)
	}
	if n := len(exhaustedLines(t, logs)); n != 0 {
		t.Fatalf("%d exhausted log lines, want 0", n)
	}
	// Reaches the last run while another transaction holds that lock: the fill would leave its match waiting. Exhausted once, logged.
	holder, err := e.Pool.Begin(e.Ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(e.Ctx) }()
	if _, err := holder.Exec(e.Ctx, `SELECT pg_advisory_xact_lock(hashtextextended('player-hold:' || $1, 0))`, sigHolder); err != nil {
		t.Fatal(err)
	}
	before = telemetry.QueueLocks().Snapshot()
	if w := post(e, t, smashSubject, path+"9", `{}`); w.Code != 200 || !strings.Contains(w.Body.String(), `"busy":true`) {
		t.Fatalf("%d %s, want 200 with the lock busy", w.Code, w.Body)
	}
	if r, x := counts(before, telemetry.LockHold); r != maxPlayerLockRounds-1 || x != 1 {
		t.Fatalf("last run misses its lock: %d reruns, %d exhausted, want %d and 1", r, x, maxPlayerLockRounds-1)
	}
	if got := exhaustedLines(t, logs); len(got) != 1 || got[0]["lock"] != telemetry.LockHold {
		t.Fatalf("exhausted log lines %v, want one for the hold lock", got)
	}
}
