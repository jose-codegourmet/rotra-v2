package session_test

import (
	"context"
	"errors"
	"maps"
	"testing"
	"time"

	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/session"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/config"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
)

// The counters are process-wide: each test compares what moved across its own calls (no t.Parallel).

// refreshDelta is how far each refresh outcome moved since before.
func refreshDelta(before telemetry.AuthSnapshot) map[string]int64 {
	after := telemetry.Auth().Snapshot()
	d := map[string]int64{}
	for k, v := range after.RefreshOutcomes {
		if n := v - before.RefreshOutcomes[k]; n != 0 {
			d[k] = n
		}
	}
	return d
}

func wantDelta(t *testing.T, before telemetry.AuthSnapshot, want map[string]int64) {
	t.Helper()
	if got := refreshDelta(before); !maps.Equal(got, want) {
		t.Fatalf("refresh outcomes moved %v, want %v", got, want)
	}
}

// traced is a context with a recording span, and what returns the events it got once ended.
func traced(t *testing.T) (context.Context, func() []string) {
	t.Helper()
	rec := tracetest.NewSpanRecorder()
	tp := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(rec))
	t.Cleanup(func() { _ = tp.Shutdown(context.Background()) })
	ctx, span := tp.Tracer("test").Start(context.Background(), "request")
	return ctx, func() []string {
		span.End()
		var out []string
		for _, s := range rec.Ended() {
			for _, ev := range s.Events() {
				v := ""
				for _, a := range ev.Attributes {
					if a.Key == "rotra.outcome" {
						v = a.Value.AsString()
					}
				}
				out = append(out, ev.Name+":"+v)
			}
		}
		return out
	}
}

func TestRefreshSignalRotated(t *testing.T) {
	e := newEnv(t)
	iss := e.issue(t, e.newClub(t, "sig-rot"))
	ctx, events := traced(t)
	before := telemetry.Auth().Snapshot()
	if r, err := e.svc.Refresh(ctx, iss.RefreshPass, nil); err != nil || !r.Rotated {
		t.Fatalf("%+v %v", r, err)
	}
	wantDelta(t, before, map[string]int64{telemetry.RefreshRotated: 1})
	if got := events(); len(got) != 0 {
		t.Fatalf("a rotated refresh adds no span event: %v", got)
	}
}

func TestRefreshSignalGrace(t *testing.T) {
	e := newEnv(t)
	iss := e.issue(t, e.newClub(t, "sig-grace"))
	if _, err := e.svc.Refresh(e.ctx, iss.RefreshPass, nil); err != nil {
		t.Fatal(err)
	}
	e.clk.Advance(29 * time.Second)
	ctx, events := traced(t)
	before := telemetry.Auth().Snapshot()
	if r, err := e.svc.Refresh(ctx, iss.RefreshPass, nil); err != nil || r.Rotated {
		t.Fatalf("%+v %v", r, err)
	}
	wantDelta(t, before, map[string]int64{telemetry.RefreshGrace: 1})
	if got := events(); len(got) != 1 || got[0] != telemetry.EventRefreshOutcome+":"+telemetry.RefreshGrace {
		t.Fatalf("events %v", got)
	}
}

func TestRefreshSignalReused(t *testing.T) {
	e := newEnv(t)
	iss := e.issue(t, e.newClub(t, "sig-reuse"))
	if _, err := e.svc.Refresh(e.ctx, iss.RefreshPass, nil); err != nil {
		t.Fatal(err)
	}
	e.clk.Advance(31 * time.Second)
	ctx, events := traced(t)
	before := telemetry.Auth().Snapshot()
	if _, err := e.svc.Refresh(ctx, iss.RefreshPass, nil); !errors.Is(err, session.ErrRefreshReused) {
		t.Fatalf("got %v", err)
	}
	wantDelta(t, before, map[string]int64{telemetry.RefreshReused: 1})
	if got := events(); len(got) != 1 || got[0] != telemetry.EventRefreshOutcome+":"+telemetry.RefreshReused {
		t.Fatalf("events %v", got)
	}
}

func TestRefreshSignalRefused(t *testing.T) {
	cases := map[string]func(e *env, t *testing.T, iss session.Issued, a acct){
		"revoked": func(e *env, t *testing.T, iss session.Issued, _ acct) {
			if err := e.svc.SignOut(e.ctx, iss.Session.ID, nil); err != nil {
				t.Fatal(err)
			}
		},
		"expired": func(e *env, _ *testing.T, _ session.Issued, _ acct) { e.clk.Advance(30*24*time.Hour + time.Second) },
		"account disabled": func(e *env, t *testing.T, _ session.Issued, a acct) {
			e.exec(t, `UPDATE club_accounts SET disabled_at = now() WHERE club_id = $1`, a.accountID)
		},
	}
	for name, kill := range cases {
		t.Run(name, func(t *testing.T) {
			e := newEnv(t)
			a := e.newClub(t, "sig-refused")
			iss := e.issue(t, a)
			kill(e, t, iss, a)
			ctx, events := traced(t)
			before := telemetry.Auth().Snapshot()
			if _, err := e.svc.Refresh(ctx, iss.RefreshPass, nil); !errors.Is(err, session.ErrRefreshRefused) {
				t.Fatalf("got %v", err)
			}
			wantDelta(t, before, map[string]int64{telemetry.RefreshRefused: 1})
			if got := events(); len(got) != 1 || got[0] != telemetry.EventRefreshOutcome+":"+telemetry.RefreshRefused {
				t.Fatalf("events %v", got)
			}
		})
	}
}

// No decision, no count: a pass that matches nothing, one older than the previous, and a rate-limited refresh.
func TestRefreshSignalNotCountedWithoutADecision(t *testing.T) {
	e := newEnv(t, func(c *config.AuthTuning) {
		c.Limits.RefreshSession = config.AuthLimit{Max: 2, Window: time.Minute}
	})
	iss := e.issue(t, e.newClub(t, "sig-none"))
	r1, err := e.svc.Refresh(e.ctx, iss.RefreshPass, nil)
	if err != nil {
		t.Fatal(err)
	}
	r2, err := e.svc.Refresh(e.ctx, r1.RefreshPass, nil)
	if err != nil {
		t.Fatal(err)
	}
	before := telemetry.Auth().Snapshot()
	for name, tok := range map[string]string{"unknown": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "malformed": "abc"} {
		if _, err := e.svc.Refresh(e.ctx, tok, nil); !errors.Is(err, session.ErrInvalidRefresh) {
			t.Fatalf("%s: %v", name, err)
		}
	}
	// The session's budget (2) is spent, so this is limited before any decision.
	if _, err := e.svc.Refresh(e.ctx, r2.RefreshPass, nil); !errors.Is(err, session.ErrRateLimited) {
		t.Fatalf("got %v", err)
	}
	e.clk.Advance(time.Minute)
	if _, err := e.svc.Refresh(e.ctx, iss.RefreshPass, nil); !errors.Is(err, session.ErrInvalidRefresh) {
		t.Fatalf("a pass older than the previous: %v", err)
	}
	wantDelta(t, before, map[string]int64{})
}
