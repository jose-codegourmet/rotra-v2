package queuewrites_test

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"

	"go.opentelemetry.io/otel/attribute"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writetest"
)

// Query spans and the lock scheme's signals (telemetry.QueueLockMetrics). The counters are process-wide, so every test reads the change
// across its own request (a snapshot before and after); no test in this package runs in parallel.

// tracedEnv is aqEnv with the routes on a pool from db.Open that has tracing on (an in-memory exporter), behind the tracing middleware,
// as main wires them. The race helpers' outside transactions still use e.Pool.
func tracedEnv(t *testing.T, stmts []string) (*writetest.Env, string, *tracetest.InMemoryExporter) {
	t.Helper()
	e, seed := aqEnv(t, stmts)
	exp := tracetest.NewInMemoryExporter()
	tr, err := telemetry.New(e.Ctx, func(string) (string, bool) { return "", false }, telemetry.WithExporter(exp))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tr.Shutdown(context.Background()) })
	pool, err := db.Open(e.Ctx, e.Pool.Config().ConnString(), db.Options{MaxConns: 20, TracerProvider: tr.Provider()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	log := slog.New(slog.DiscardHandler)
	e.Handler = tr.Middleware(httpapi.NewHandler(httpapi.Deps{Logger: log, Pinger: pool, Readiness: httpapi.NewReadiness(), ProxySecret: writetest.ProxySecret},
		build(pool.Raw(), e.Service.Authenticator(), log, e.Clock.Now)))
	return e, seed, exp
}

// serverSpan is the one request span of spans.
func serverSpan(t *testing.T, spans tracetest.SpanStubs) tracetest.SpanStub {
	t.Helper()
	var out []tracetest.SpanStub
	for _, s := range spans {
		if s.SpanKind == trace.SpanKindServer {
			out = append(out, s)
		}
	}
	if len(out) != 1 {
		t.Fatalf("%d request spans, want 1", len(out))
	}
	return out[0]
}

// spanEvents are the span's events of that name.
func spanEvents(s tracetest.SpanStub, name string) []sdktrace.Event {
	var out []sdktrace.Event
	for _, ev := range s.Events {
		if ev.Name == name {
			out = append(out, ev)
		}
	}
	return out
}

func attrOf(attrs []attribute.KeyValue, key string) (attribute.Value, bool) {
	for _, kv := range attrs {
		if string(kv.Key) == key {
			return kv.Value, true
		}
	}
	return attribute.Value{}, false
}

var anyUUID = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)

// noIDsInSignals checks the signal events of the request span name no ID and no lock key.
func noIDsInSignals(t *testing.T, s tracetest.SpanStub) {
	t.Helper()
	for _, ev := range s.Events {
		if !strings.HasPrefix(ev.Name, "rotra.queue.") {
			continue
		}
		for _, kv := range ev.Attributes {
			if v := kv.Value.String(); anyUUID.MatchString(v) || strings.Contains(v, "-hold:") || strings.Contains(v, "-join:") {
				t.Errorf("event %s attribute %s = %q names an ID or a lock key", ev.Name, kv.Key, v)
			}
		}
	}
}

func lockSnapshot() telemetry.QueueLockSnapshot { return telemetry.QueueLocks().Snapshot() }

// delta is after minus before, for each signal.
type delta struct{ holdReruns, playerReruns, holdExhausted, playerExhausted, leftWaiting, refusals int64 }

func since(before telemetry.QueueLockSnapshot) delta {
	a := lockSnapshot()
	return delta{
		holdReruns: a.Reruns[telemetry.LockHold] - before.Reruns[telemetry.LockHold], playerReruns: a.Reruns[telemetry.LockPlayer] - before.Reruns[telemetry.LockPlayer],
		holdExhausted:   a.RerunsExhausted[telemetry.LockHold] - before.RerunsExhausted[telemetry.LockHold],
		playerExhausted: a.RerunsExhausted[telemetry.LockPlayer] - before.RerunsExhausted[telemetry.LockPlayer],
		leftWaiting:     a.AutoQueueLeftWaiting - before.AutoQueueLeftWaiting, refusals: a.OneSessionRefusals - before.OneSessionRefusals,
	}
}

// J1, J2: with tracing on, every statement of a Queue write (Smash's court fill: locks, reads, hold inserts, the queue revision bump)
// is a span in the request's trace, under the request span, and no span carries a parameter value. The fill leaves match 2 waiting
// (Ben is On court at Lapsed Club), which is an event on the request span.
func TestQueueWriteStatementsAreSpansUnderTheRequestSpan(t *testing.T) {
	base, holds := aqScenario(t)
	e, _, exp := tracedEnv(t, append(slices.Clone(base), holds...))
	req := aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
	exp.Reset()
	if w := e.Do(req); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqMatch1, aqMatch3}) {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	spans := exp.GetSpans()
	root := serverSpan(t, spans)
	parent := map[trace.SpanID]trace.SpanID{}
	for _, s := range spans {
		parent[s.SpanContext.SpanID()] = s.Parent.SpanID()
	}
	underRoot := func(id trace.SpanID) bool {
		for range len(spans) {
			if id = parent[id]; id == root.SpanContext.SpanID() {
				return true
			}
		}
		return false
	}
	statements, writes := 0, 0
	for _, s := range spans {
		if s.SpanKind == trace.SpanKindServer {
			continue
		}
		if v, ok := attrOf(s.Attributes, "db.system.name"); !ok || v.AsString() != "postgresql" {
			continue
		}
		if s.SpanContext.TraceID() != root.SpanContext.TraceID() || !underRoot(s.SpanContext.SpanID()) {
			t.Errorf("database span %q is not under the request span", s.Name)
		}
		if text, ok := attrOf(s.Attributes, "db.query.text"); ok {
			statements++
			if q := strings.ToUpper(text.AsString()); strings.Contains(q, "INSERT INTO ACTIVE_PLAYER_HOLDS") {
				writes++
			}
		}
		for _, kv := range s.Attributes {
			if strings.Contains(string(kv.Key), "parameters") {
				t.Errorf("span %q records parameters: %s", s.Name, kv.Key)
			}
			// Every statement of the fill takes the session, club, match or player IDs as parameters: none may show.
			if v := kv.Value.String(); anyUUID.MatchString(v) {
				t.Errorf("span %q attribute %s carries an ID: %.120s", s.Name, kv.Key, v)
			}
		}
		if anyUUID.MatchString(s.Status.Description) {
			t.Errorf("span %q status carries an ID: %s", s.Name, s.Status.Description)
		}
	}
	if statements < 5 || writes == 0 {
		t.Fatalf("%d statement spans, %d of them hold inserts; want the fill's statements under the request span", statements, writes)
	}
	if got := spanEvents(root, telemetry.EventAutoQueueLeftWaiting); len(got) != 1 {
		t.Fatalf("%d left-waiting events on the request span, want 1", len(got))
	} else if v, _ := attrOf(got[0].Attributes, "rotra.matches"); v.AsInt64() != 1 {
		t.Errorf("left-waiting event counts %d matches, want 1", v.AsInt64())
	}
	noIDsInSignals(t, root)
}

// J7: a match Auto Queue leaves waiting because its player is On court at another club (the pre-check) or is being put on court there
// at the same instant (the placement's savepoint) is counted once; a fill that places every match counts none, and so does a fill that
// undoes itself to take a busy hold lock first and then places the match (fillRelock).
func TestAutoQueueLeftWaitingSignal(t *testing.T) {
	base, holds := aqScenario(t)
	t.Run("on court at another club", func(t *testing.T) {
		e, _ := aqEnv(t, append(slices.Clone(base), holds...))
		req := aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
		before := lockSnapshot()
		if w := e.Do(req); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqMatch1, aqMatch3}) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		if d := since(before); d.leftWaiting != 1 || d.refusals != 0 {
			t.Fatalf("%+v, want one match left waiting and no refusal", d)
		}
	})
	t.Run("being placed at another club", func(t *testing.T) {
		e, _ := aqEnv(t, base)
		req := aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
		before := lockSnapshot()
		if w := raced(t, e, holds, req); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqMatch1, aqMatch3}) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		if d := since(before); d.leftWaiting != 1 || d.refusals != 0 {
			t.Fatalf("%+v, want one match left waiting and no refusal (the savepoint caught it)", d)
		}
	})
	t.Run("two matches queued for one court", func(t *testing.T) {
		// Lapsed Club puts Ben (B1) and Ann (B2) On court; Smash's fill of one court would place A1 (Ann), and A2 (Ben) once A1 is
		// left out: both are left waiting, so two.
		stmts := afScenario(t)
		e, _ := aqEnv(t, stmts)
		if w := e.Do(afLapsedFill(e, t)); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{afB1, afB2}) {
			t.Fatalf("Lapsed Club's fill: %d %s", w.Code, w.Body.String())
		}
		req := aqCourtFill(e, t, smash, aqS3, aqCourt3)
		before := lockSnapshot()
		if w := e.Do(req); w.Code != http.StatusOK || len(placedIDs(t, w)) != 0 {
			t.Fatalf("%d %s, want 200 placing nothing", w.Code, w.Body.String())
		}
		if d := since(before); d != (delta{leftWaiting: 2}) {
			t.Fatalf("%+v, want two matches left waiting", d)
		}
	})
	t.Run("every match placed", func(t *testing.T) {
		e, _ := aqEnv(t, base)
		req := aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
		before := lockSnapshot()
		if w := e.Do(req); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{aqMatch1, aqMatch2}) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
		if d := since(before); d != (delta{}) {
			t.Fatalf("%+v, want nothing", d)
		}
	})
	t.Run("relock then placed", func(t *testing.T) {
		stmts := afScenario(t)
		e, _ := aqEnv(t, stmts)
		req := afLapsedFill(e, t)
		before := lockSnapshot()
		holder, pid := blHoldLock(t, e, osAnn)
		done := blSend(e, req)
		_, early := blBlocked(t, e, pid, done)
		if err := holder.Rollback(e.Ctx); err != nil {
			t.Fatal(err)
		}
		blCheckPlaced(t, e, blAnswer(t, early, done), afB1, afB2)
		if d := since(before); d != (delta{}) {
			t.Fatalf("%+v, want nothing (the fill relocked and placed both)", d)
		}
	})
}

// J8: Put on court by hand of a match whose player is On court at another club answers 409 playingElsewhere, counted once when the
// answer is written, and is an event on the request span; the same player met by an Auto Queue fill (refused at its savepoint, the
// command answers 200) is not a refusal.
func TestOneSessionRefusalSignal(t *testing.T) {
	base, holds := aqScenario(t)
	e, seed, exp := tracedEnv(t, append(slices.Clone(base), holds...))
	stmts := append(slices.Clone(base), holds...)
	for i := range 2 {
		e.Reseed(t, seed, stmts)
		req := jsonRequest(e, t, "POST", "/api/sessions/"+aqS3+"/matches/"+aqMatch2+"/place", map[string]any{
			"operationId": fmt.Sprintf("b9000000-0000-4000-8000-%012d", 980+i), "courtIds": []string{aqCourt3}})
		before := lockSnapshot()
		exp.Reset()
		w := e.Do(req)
		if w.Code != http.StatusConflict {
			t.Fatalf("%d %s, want 409", w.Code, w.Body.String())
		}
		if _, ok := errorFields(t, w)["playingElsewhere"]; !ok {
			t.Fatalf("no playingElsewhere: %s", w.Body.String())
		}
		if d := since(before); d != (delta{refusals: 1}) {
			t.Fatalf("round %d: %+v, want one refusal", i, d)
		}
		root := serverSpan(t, exp.GetSpans())
		if n := len(spanEvents(root, telemetry.EventOneSessionRefusal)); n != 1 {
			t.Fatalf("%d refusal events on the request span, want 1", n)
		}
		noIDsInSignals(t, root)
	}
	e.Reseed(t, seed, stmts)
	req := aqCourtFill(e, t, smash, aqS3, aqCourt3, aqCourt4)
	before := lockSnapshot()
	exp.Reset()
	if w := e.Do(req); w.Code != http.StatusOK {
		t.Fatalf("the fill: %d %s", w.Code, w.Body.String())
	}
	if d := since(before); d.refusals != 0 {
		t.Fatalf("%+v, want no refusal for the fill", d)
	}
	if n := len(spanEvents(serverSpan(t, exp.GetSpans()), telemetry.EventOneSessionRefusal)); n != 0 {
		t.Fatalf("%d refusal events on the fill's span, want 0", n)
	}
}

// J5: Send back releases Ben's hold, then its fill needs Ann's hold lock, which sorts below Ben's and is busy: the command runs once more
// with both taken first (holdLocksNeeded). That is one rerun, an event on the request span, and not an exhausted one. A fill whose first
// placement waits for the same busy lock completes on its first run and counts nothing.
func TestCommandRerunSignal(t *testing.T) {
	stmts := afScenario(t)
	e, seed, exp := tracedEnv(t, stmts)
	for i := range 3 {
		e.Reseed(t, seed, stmts)
		if w := e.Do(aqCourtFill(e, t, aqLapsedSubject, aqS8, aqCourt8)); w.Code != http.StatusOK || !slices.Equal(placedIDs(t, w), []string{afB1}) {
			t.Fatalf("Lapsed Club's fill of court 1: %d %s", w.Code, w.Body.String())
		}
		req := writetest.Request{
			Method: "POST", Path: "/api/sessions/" + aqS8 + "/matches/" + afB1 + "/send-back", App: "club",
			Bearer: e.ClubPass(t, aqLapsedSubject), Body: fmt.Sprintf(`{"operationId": "b9200000-0000-4000-8000-%012d"}`, i),
		}
		before := lockSnapshot()
		exp.Reset()
		holder, pid := blHoldLock(t, e, osAnn)
		done := blSend(e, req)
		_, early := blBlocked(t, e, pid, done)
		if err := holder.Rollback(e.Ctx); err != nil {
			t.Fatal(err)
		}
		blCheckPlaced(t, e, blAnswer(t, early, done), afB2)
		if d := since(before); d != (delta{holdReruns: 1}) {
			t.Fatalf("round %d: %+v, want one hold-lock rerun", i, d)
		}
		root := serverSpan(t, exp.GetSpans())
		got := spanEvents(root, telemetry.EventCommandRerun)
		if len(got) != 1 {
			t.Fatalf("%d rerun events on the request span, want 1", len(got))
		}
		if v, _ := attrOf(got[0].Attributes, "rotra.lock"); v.AsString() != telemetry.LockHold {
			t.Errorf("rerun lock %q, want hold", v.AsString())
		}
		if v, _ := attrOf(got[0].Attributes, "rotra.run"); v.AsInt64() != 2 {
			t.Errorf("rerun run %d, want 2", v.AsInt64())
		}
		noIDsInSignals(t, root)
	}
	// The neighbour: the busy lock is met on the fill's first placement, which may wait for it.
	e.Reseed(t, seed, stmts)
	req := afSmashFill(e, t)
	before := lockSnapshot()
	holder, pid := blHoldLock(t, e, osAnn)
	done := blSend(e, req)
	_, early := blBlocked(t, e, pid, done)
	if err := holder.Rollback(e.Ctx); err != nil {
		t.Fatal(err)
	}
	blCheckPlaced(t, e, blAnswer(t, early, done), afA1, afA2)
	if d := since(before); d != (delta{}) {
		t.Fatalf("%+v, want nothing for a command that completes on its first run", d)
	}
}
