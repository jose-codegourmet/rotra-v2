// Package db is the Postgres connection pool (pgx) and the sqlc-generated queries.
package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/otel/metric/noop"
	"go.opentelemetry.io/otel/trace"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
)

// DefaultMaxConns is the pool size when Options.MaxConns is not set.
const DefaultMaxConns = 10

// Options tunes the pool. Zero values mean defaults.
type Options struct {
	MaxConns int32
	// IdleInTxTimeout ends a transaction left idle that long (idle_in_transaction_session_timeout, set on every connection
	// the pool makes). A write left open holds back every live update (B-48), so the API's connections end it. Zero sets none.
	IdleInTxTimeout time.Duration
	// TracerProvider, when not nil, makes every statement the pool runs a span under the caller's span (the request's): the
	// statement's SQL text, never its parameter values, and no Postgres error message (it can echo a value). Nil (tracing off)
	// installs no tracer at all.
	TracerProvider trace.TracerProvider
}

// Pool wraps the pgx pool. It satisfies httpapi.Pinger.
type Pool struct{ pool *pgxpool.Pool }

// Open builds the pool. It does not connect: the process starts with the database down and /readyz
// reports it, so Railway keeps the old copy until the new one is ready.
func Open(ctx context.Context, databaseURL string, o Options) (*Pool, error) {
	u, err := url.Parse(databaseURL)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" {
		return nil, fmt.Errorf("DATABASE_URL must be a postgres:// URL with a host")
	}
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parsing DATABASE_URL: %w", err)
	}
	cfg.MaxConns = DefaultMaxConns
	if o.MaxConns > 0 {
		cfg.MaxConns = o.MaxConns
	}
	cfg.HealthCheckPeriod = time.Minute
	if o.IdleInTxTimeout > 0 {
		// A SET after connecting works behind PgBouncer too, where a startup parameter would be refused. The role setting
		// (ALTER ROLE ... SET) is the belt to these braces.
		ms := strconv.FormatInt(o.IdleInTxTimeout.Milliseconds(), 10)
		cfg.AfterConnect = func(ctx context.Context, c *pgx.Conn) error {
			_, err := c.Exec(ctx, "SET idle_in_transaction_session_timeout = "+ms)
			return err
		}
	}
	if o.TracerProvider != nil {
		cfg.ConnConfig.Tracer = queryTracer{otelpgx.NewTracer(
			otelpgx.WithTracerProvider(o.TracerProvider),
			// Metric export is not set up (docs/observability.md): the tracer's own query metrics go nowhere.
			otelpgx.WithMeterProvider(noop.NewMeterProvider()),
			// Parameter values stay out of spans: otelpgx records them only with WithIncludeQueryParameters, never passed here.
		)}
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("creating pool: %w", err)
	}
	return &Pool{pool: pool}, nil
}

// Ping runs a real round trip on a pooled connection.
func (p *Pool) Ping(ctx context.Context) error { return p.pool.Ping(ctx) }

// Close waits for borrowed connections to come back, then closes the pool.
func (p *Pool) Close() { p.pool.Close() }

// Queries returns the generated query set bound to the pool.
func (p *Pool) Queries() *sqlcgen.Queries { return sqlcgen.New(p.pool) }

// Raw exposes the pgx pool for code that needs more than the generated queries (housekeeping).
func (p *Pool) Raw() *pgxpool.Pool { return p.pool }

// queryTracer is otelpgx's tracer with every error it records replaced by one that carries no text from Postgres or pgx: a message
// such as "invalid input syntax for type uuid" quotes the value it refused. The SQLSTATE and the error status stay.
type queryTracer struct{ *otelpgx.Tracer }

func (t queryTracer) TraceQueryEnd(ctx context.Context, c *pgx.Conn, d pgx.TraceQueryEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceQueryEnd(ctx, c, d)
}

func (t queryTracer) TraceBatchQuery(ctx context.Context, c *pgx.Conn, d pgx.TraceBatchQueryData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceBatchQuery(ctx, c, d)
}

func (t queryTracer) TraceBatchEnd(ctx context.Context, c *pgx.Conn, d pgx.TraceBatchEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceBatchEnd(ctx, c, d)
}

func (t queryTracer) TraceCopyFromEnd(ctx context.Context, c *pgx.Conn, d pgx.TraceCopyFromEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceCopyFromEnd(ctx, c, d)
}

func (t queryTracer) TracePrepareEnd(ctx context.Context, c *pgx.Conn, d pgx.TracePrepareEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TracePrepareEnd(ctx, c, d)
}

func (t queryTracer) TraceConnectEnd(ctx context.Context, d pgx.TraceConnectEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceConnectEnd(ctx, d)
}

func (t queryTracer) TraceAcquireEnd(ctx context.Context, p *pgxpool.Pool, d pgxpool.TraceAcquireEndData) {
	d.Err = spanError(d.Err)
	t.Tracer.TraceAcquireEnd(ctx, p, d)
}

// spanError is what a span records of err: no rows as it is (otelpgx records nothing for it), a Postgres error as its SQLSTATE only,
// a cancelled or timed-out context as that, and anything else as its type.
func spanError(err error) error {
	var pg *pgconn.PgError
	switch {
	case err == nil, errors.Is(err, sql.ErrNoRows):
		return err
	case errors.As(err, &pg):
		return &pgconn.PgError{Severity: pg.Severity, SeverityUnlocalized: pg.SeverityUnlocalized, Code: pg.Code, Message: "message withheld"}
	case errors.Is(err, context.Canceled):
		return context.Canceled
	case errors.Is(err, context.DeadlineExceeded):
		return context.DeadlineExceeded
	}
	return fmt.Errorf("%T", err)
}
