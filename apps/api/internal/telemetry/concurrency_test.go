package telemetry

import (
	"context"
	"testing"

	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
)

func TestQueueLockMetricsCountAndMarkTheSpan(t *testing.T) {
	m, err := NewQueueLockMetrics()
	if err != nil {
		t.Fatal(err)
	}
	// Tracing off: the counts still move, and no span is touched.
	ctx := context.Background()
	m.CommandRerun(ctx, LockHold, 2)
	m.CommandRerun(ctx, LockPlayer, 2)
	m.CommandRerun(ctx, LockPlayer, 3)
	m.CommandRerunsExhausted(ctx, LockPlayer, 5)
	m.AutoQueueLeftWaiting(ctx, 2)
	m.AutoQueueLeftWaiting(ctx, 0)
	m.OneSessionRefusal(ctx)
	s := m.Snapshot()
	if s.Reruns[LockHold] != 1 || s.Reruns[LockPlayer] != 2 || s.RerunsExhausted[LockPlayer] != 1 || s.RerunsExhausted[LockHold] != 0 ||
		s.AutoQueueLeftWaiting != 2 || s.OneSessionRefusals != 1 {
		t.Fatalf("%+v", s)
	}
	m.OneSessionRefusal(ctx)
	if s.OneSessionRefusals != 1 {
		t.Fatal("a snapshot changed after it was taken")
	}

	// Tracing on: each signal is an event on the span in the context.
	exp := tracetest.NewInMemoryExporter()
	tr, err := New(ctx, func(string) (string, bool) { return "", false }, WithExporter(exp))
	if err != nil {
		t.Fatal(err)
	}
	ctx, span := tr.provider.Tracer("test").Start(ctx, "request", trace.WithSpanKind(trace.SpanKindServer))
	m.CommandRerun(ctx, LockHold, 2)
	m.CommandRerunsExhausted(ctx, LockHold, 5)
	m.AutoQueueLeftWaiting(ctx, 1)
	m.AutoQueueLeftWaiting(ctx, 0)
	m.OneSessionRefusal(ctx)
	span.End()
	spans := exp.GetSpans()
	_ = tr.Shutdown(context.Background())
	if len(spans) != 1 {
		t.Fatalf("%d spans", len(spans))
	}
	var names []string
	for _, ev := range spans[0].Events {
		names = append(names, ev.Name)
	}
	want := []string{EventCommandRerun, EventCommandRerunsOut, EventAutoQueueLeftWaiting, EventOneSessionRefusal}
	if len(names) != len(want) {
		t.Fatalf("events %v, want %v", names, want)
	}
	for i := range want {
		if names[i] != want[i] {
			t.Fatalf("events %v, want %v", names, want)
		}
	}
}

func TestQueueLocksIsOneInstance(t *testing.T) {
	if first, second := QueueLocks(), QueueLocks(); first == nil || first != second {
		t.Fatal("QueueLocks must answer the one process-wide instance")
	}
}
