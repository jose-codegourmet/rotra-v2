package telemetry

import (
	"context"
	"testing"

	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
)

func TestAuthMetricsCountAndMarkTheSpan(t *testing.T) {
	m, err := NewAuthMetrics()
	if err != nil {
		t.Fatal(err)
	}
	// Tracing off: the counts still move, and no span is touched.
	ctx := context.Background()
	m.ClaimRerun(ctx, ClaimCauseFieldTaken)
	m.ClaimRerun(ctx, "23505")
	m.ClaimRerun(ctx, "23505")
	m.ClaimConflictAnswered(ctx)
	for _, o := range []string{RefreshRotated, RefreshRotated, RefreshGrace, RefreshReused, RefreshRefused} {
		m.RefreshOutcome(ctx, o)
	}
	s := m.Snapshot()
	if s.ClaimReruns[ClaimCauseFieldTaken] != 1 || s.ClaimReruns["23505"] != 2 || s.ClaimReruns[ClaimCauseLoginKeyTaken] != 0 ||
		s.ClaimConflictsAnswered != 1 || s.RefreshOutcomes[RefreshRotated] != 2 || s.RefreshOutcomes[RefreshGrace] != 1 ||
		s.RefreshOutcomes[RefreshReused] != 1 || s.RefreshOutcomes[RefreshRefused] != 1 {
		t.Fatalf("%+v", s)
	}
	m.ClaimConflictAnswered(ctx)
	m.ClaimRerun(ctx, "40P01")
	if s.ClaimConflictsAnswered != 1 || s.ClaimReruns["40P01"] != 0 {
		t.Fatal("a snapshot changed after it was taken")
	}

	// Tracing on: each signal but a rotated refresh is an event on the span in the context.
	exp := tracetest.NewInMemoryExporter()
	tr, err := New(ctx, func(string) (string, bool) { return "", false }, WithExporter(exp))
	if err != nil {
		t.Fatal(err)
	}
	ctx, span := tr.provider.Tracer("test").Start(ctx, "request", trace.WithSpanKind(trace.SpanKindServer))
	m.ClaimRerun(ctx, ClaimCauseLoginKeyTaken)
	m.ClaimConflictAnswered(ctx)
	m.RefreshOutcome(ctx, RefreshRotated)
	m.RefreshOutcome(ctx, RefreshGrace)
	m.RefreshOutcome(ctx, RefreshReused)
	m.RefreshOutcome(ctx, RefreshRefused)
	span.End()
	spans := exp.GetSpans()
	_ = tr.Shutdown(context.Background())
	if len(spans) != 1 {
		t.Fatalf("%d spans", len(spans))
	}
	type ev struct{ name, key, value string }
	var got []ev
	for _, e := range spans[0].Events {
		g := ev{name: e.Name}
		for _, a := range e.Attributes {
			g.key, g.value = string(a.Key), a.Value.AsString()
		}
		got = append(got, g)
	}
	want := []ev{
		{EventClaimRerun, "rotra.cause", ClaimCauseLoginKeyTaken},
		{EventClaimConflictAnswered, "", ""},
		{EventRefreshOutcome, "rotra.outcome", RefreshGrace},
		{EventRefreshOutcome, "rotra.outcome", RefreshReused},
		{EventRefreshOutcome, "rotra.outcome", RefreshRefused},
	}
	if len(got) != len(want) {
		t.Fatalf("events %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("events %v, want %v", got, want)
		}
	}
	if s := m.Snapshot(); s.RefreshOutcomes[RefreshRotated] != 3 {
		t.Fatalf("a rotated refresh is still counted: %+v", s)
	}
}

func TestAuthIsOneInstance(t *testing.T) {
	if first, second := Auth(), Auth(); first == nil || first != second {
		t.Fatal("Auth must answer the one process-wide instance")
	}
}
