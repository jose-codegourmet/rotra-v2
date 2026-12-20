package db

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
)

const unreachable = "postgres://u:p@127.0.0.1:1/x?sslmode=disable"

// J3: with tracing off (no OTLP endpoint) the pool has no tracer, so no statement makes a span.
func TestPoolHasNoTracerWithTracingOff(t *testing.T) {
	tr, err := telemetry.New(context.Background(), func(string) (string, bool) { return "", false })
	if err != nil {
		t.Fatal(err)
	}
	if tr.Enabled() || tr.Provider() != nil {
		t.Fatal("tracing must be off without an endpoint, with no provider")
	}
	p, err := Open(context.Background(), unreachable, Options{TracerProvider: tr.Provider()})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if tracer := p.Raw().Config().ConnConfig.Tracer; tracer != nil {
		t.Fatalf("the pool has a tracer (%T) with tracing off", tracer)
	}
}

// With tracing on the pool's connections carry the query tracer.
func TestPoolTracesWithTracingOn(t *testing.T) {
	exp := tracetest.NewInMemoryExporter()
	tr, err := telemetry.New(context.Background(), func(string) (string, bool) { return "", false }, telemetry.WithExporter(exp))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tr.Shutdown(context.Background()) }()
	p, err := Open(context.Background(), unreachable, Options{TracerProvider: tr.Provider()})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if _, ok := p.Raw().Config().ConnConfig.Tracer.(queryTracer); !ok {
		t.Fatalf("the pool's tracer is %T, want the query tracer", p.Raw().Config().ConnConfig.Tracer)
	}
}

// J2: a Postgres error reaches a span as its SQLSTATE only; its message, which can quote a parameter value, does not.
func TestSpanErrorWithholdsMessages(t *testing.T) {
	secret := "a7000000-0000-4000-8000-000000000020"
	pg := &pgconn.PgError{Severity: "ERROR", Code: "22P02", Message: `invalid input syntax for type uuid: "` + secret + `"`, Detail: secret}
	got := spanError(pg)
	var out *pgconn.PgError
	if !errors.As(got, &out) || out.Code != "22P02" || strings.Contains(got.Error(), secret) || strings.Contains(out.Detail, secret) {
		t.Fatalf("got %v", got)
	}
	if other := spanError(errors.New("failed to encode args[0]: " + secret)); strings.Contains(other.Error(), secret) {
		t.Fatalf("got %v", other)
	}
	if spanError(nil) != nil || !errors.Is(spanError(pgx.ErrNoRows), pgx.ErrNoRows) || !errors.Is(spanError(context.Canceled), context.Canceled) {
		t.Fatal("nil, no rows and a cancelled context must pass through")
	}
}
