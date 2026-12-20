package telemetry

import (
	"context"
	"sync"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
)

// AuthMetrics counts what claims and refreshes decide under concurrency: a claim run again from the link lookup after a conflict
// (POST /api/claim/{token}, the one rerun), a claim answered as a conflict after that rerun was used, and the outcome of each refresh
// decision (rotated, grace, reused, refused). Each one but a rotated refresh is also an event on the request's span when tracing is on.
//
// Like QueueLockMetrics it writes to the OpenTelemetry metric API and keeps an in-process Snapshot. Nothing recorded names a player, an
// account, a session, a link, a login key, an email, a phone, an IP or a constraint: only the cause (a fixed word or a Postgres
// SQLSTATE), the outcome and counts.
type AuthMetrics struct {
	reruns    metric.Int64Counter
	conflicts metric.Int64Counter
	refreshes metric.Int64Counter

	mu                sync.Mutex
	rerunsByCause     map[string]int64
	conflictsAnswered int64
	refreshByOutcome  map[string]int64
}

// AuthSnapshot is the in-process view of AuthMetrics.
type AuthSnapshot struct {
	// ClaimReruns counts claims run again after a conflict, by cause: ClaimCauseFieldTaken, ClaimCauseLoginKeyTaken or a SQLSTATE.
	ClaimReruns map[string]int64
	// ClaimConflictsAnswered counts claims answered as a conflict after their rerun was used.
	ClaimConflictsAnswered int64
	// RefreshOutcomes counts refresh decisions by outcome: RefreshRotated, RefreshGrace, RefreshReused or RefreshRefused.
	RefreshOutcomes map[string]int64
}

// The causes of a claim rerun that are not a database error. Any other cause is the Postgres SQLSTATE (23505, 40P01, 40001).
const (
	// ClaimCauseFieldTaken is a field conflict from the claim's checks: the email or phone is taken.
	ClaimCauseFieldTaken = "field_taken"
	// ClaimCauseLoginKeyTaken is the identity insert finding the login key taken, with no Postgres error to name.
	ClaimCauseLoginKeyTaken = "login_key_taken"
)

// The outcomes of a refresh decision.
const (
	RefreshRotated = "rotated"
	RefreshGrace   = "grace"
	RefreshReused  = "reused"
	RefreshRefused = "refused"
)

// The span event names; the counters carry the same names.
const (
	EventClaimRerun            = "rotra.auth.claim_rerun"
	EventClaimConflictAnswered = "rotra.auth.claim_conflict_answered"
	EventRefreshOutcome        = "rotra.auth.refresh_outcome"
)

// NewAuthMetrics builds the instruments on the global meter provider.
func NewAuthMetrics() (*AuthMetrics, error) {
	m := otel.Meter(ServiceName)
	a := newAuthMetrics()
	var err error
	if a.reruns, err = m.Int64Counter(EventClaimRerun, metric.WithDescription("Claims run again from the link lookup after a conflict")); err != nil {
		return nil, err
	}
	if a.conflicts, err = m.Int64Counter(EventClaimConflictAnswered, metric.WithDescription("Claims answered as a conflict after their rerun was used")); err != nil {
		return nil, err
	}
	if a.refreshes, err = m.Int64Counter(EventRefreshOutcome, metric.WithDescription("Refresh decisions by outcome")); err != nil {
		return nil, err
	}
	return a, nil
}

func newAuthMetrics() *AuthMetrics {
	return &AuthMetrics{rerunsByCause: map[string]int64{}, refreshByOutcome: map[string]int64{}}
}

var (
	authOnce sync.Once
	auth     *AuthMetrics
)

// Auth is the process's AuthMetrics: claims and refreshes count on the same one.
func Auth() *AuthMetrics {
	authOnce.Do(func() {
		a, err := NewAuthMetrics()
		if err != nil {
			// The metric API answers no error for these instruments; keep the in-process counts even if it ever does.
			a = newAuthMetrics()
		}
		auth = a
	})
	return auth
}

// ClaimRerun counts one claim run again after a conflict: cause is ClaimCauseFieldTaken, ClaimCauseLoginKeyTaken or a SQLSTATE.
func (a *AuthMetrics) ClaimRerun(ctx context.Context, cause string) {
	a.mu.Lock()
	a.rerunsByCause[cause]++
	a.mu.Unlock()
	add(ctx, a.reruns, 1, attribute.String("cause", cause))
	trace.SpanFromContext(ctx).AddEvent(EventClaimRerun, trace.WithAttributes(attribute.String("rotra.cause", cause)))
}

// ClaimConflictAnswered counts a claim answered as a conflict after its rerun was used.
func (a *AuthMetrics) ClaimConflictAnswered(ctx context.Context) {
	a.mu.Lock()
	a.conflictsAnswered++
	a.mu.Unlock()
	add(ctx, a.conflicts, 1)
	trace.SpanFromContext(ctx).AddEvent(EventClaimConflictAnswered)
}

// RefreshOutcome counts one refresh decision. A rotated refresh is the routine one: it is counted but adds no span event.
func (a *AuthMetrics) RefreshOutcome(ctx context.Context, outcome string) {
	a.mu.Lock()
	a.refreshByOutcome[outcome]++
	a.mu.Unlock()
	add(ctx, a.refreshes, 1, attribute.String("outcome", outcome))
	if outcome != RefreshRotated {
		trace.SpanFromContext(ctx).AddEvent(EventRefreshOutcome, trace.WithAttributes(attribute.String("rotra.outcome", outcome)))
	}
}

// Snapshot is what the metrics hold now (a copy).
func (a *AuthMetrics) Snapshot() AuthSnapshot {
	a.mu.Lock()
	defer a.mu.Unlock()
	s := AuthSnapshot{
		ClaimReruns: make(map[string]int64, len(a.rerunsByCause)), ClaimConflictsAnswered: a.conflictsAnswered,
		RefreshOutcomes: make(map[string]int64, len(a.refreshByOutcome)),
	}
	for k, v := range a.rerunsByCause {
		s.ClaimReruns[k] = v
	}
	for k, v := range a.refreshByOutcome {
		s.RefreshOutcomes[k] = v
	}
	return s
}
