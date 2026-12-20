package telemetry

import (
	"context"
	"sync"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"
)

// QueueLockMetrics counts what the Queue lock scheme does when several clubs run Queue Sessions at once (D-2026-11-29-02,
// docs/database_design/product/transactions.md): a command that runs again because it needed player or hold locks it did not hold, a
// command that ran out of runs, an Auto Queue match left waiting because a player is On court or being placed at another club, and a
// request refused with playingElsewhere. Each one is also an event on the request's span when tracing is on.
//
// Like LiveMetrics it writes to the OpenTelemetry metric API (no meter provider is installed yet, so the instruments do nothing) and
// keeps an in-process Snapshot. Nothing recorded names a player, a club, a session, a shared entry or a lock key: only the kind of
// lock, the run number and counts.
type QueueLockMetrics struct {
	reruns    metric.Int64Counter
	exhausted metric.Int64Counter
	waiting   metric.Int64Counter
	refusals  metric.Int64Counter

	mu              sync.Mutex
	rerunsByLock    map[string]int64
	exhaustedByLock map[string]int64
	leftWaiting     int64
	oneSession      int64
}

// QueueLockSnapshot is the in-process view of QueueLockMetrics.
type QueueLockSnapshot struct {
	// Reruns counts extra runs of a command by the locks it needed: LockPlayer (join locks) or LockHold (hold locks).
	Reruns map[string]int64
	// RerunsExhausted counts commands that stopped at their last run with those locks still missing, by the same kinds.
	RerunsExhausted map[string]int64
	// AutoQueueLeftWaiting counts matches an Auto Queue fill left waiting because a player is On court or being placed at another club.
	AutoQueueLeftWaiting int64
	// OneSessionRefusals counts requests answered 409 with playingElsewhere.
	OneSessionRefusals int64
}

// The kinds of lock a command can run again for.
const (
	LockPlayer = "player"
	LockHold   = "hold"
)

// The span event names; the counters carry the same names.
const (
	EventCommandRerun         = "rotra.queue.command_rerun"
	EventCommandRerunsOut     = "rotra.queue.command_reruns_exhausted"
	EventAutoQueueLeftWaiting = "rotra.queue.auto_queue_left_waiting"
	EventOneSessionRefusal    = "rotra.queue.one_session_refusal"
)

// NewQueueLockMetrics builds the instruments on the global meter provider.
func NewQueueLockMetrics() (*QueueLockMetrics, error) {
	m := otel.Meter(ServiceName)
	q := &QueueLockMetrics{rerunsByLock: map[string]int64{}, exhaustedByLock: map[string]int64{}}
	var err error
	if q.reruns, err = m.Int64Counter(EventCommandRerun, metric.WithDescription("Extra runs of a Queue command that needed player or hold locks it did not hold")); err != nil {
		return nil, err
	}
	if q.exhausted, err = m.Int64Counter(EventCommandRerunsOut, metric.WithDescription("Queue commands that stopped at their last run with locks still missing")); err != nil {
		return nil, err
	}
	if q.waiting, err = m.Int64Counter(EventAutoQueueLeftWaiting, metric.WithDescription("Matches Auto Queue left waiting because a player is On court or being placed at another club")); err != nil {
		return nil, err
	}
	if q.refusals, err = m.Int64Counter(EventOneSessionRefusal, metric.WithDescription("Requests answered 409 with playingElsewhere")); err != nil {
		return nil, err
	}
	return q, nil
}

var (
	queueLocksOnce sync.Once
	queueLocks     *QueueLockMetrics
)

// QueueLocks is the process's QueueLockMetrics: the Queue writes and the shared error answer (writes.Write) count on the same one.
func QueueLocks() *QueueLockMetrics {
	queueLocksOnce.Do(func() {
		q, err := NewQueueLockMetrics()
		if err != nil {
			// The metric API answers no error for these instruments; keep the in-process counts even if it ever does.
			q = &QueueLockMetrics{rerunsByLock: map[string]int64{}, exhaustedByLock: map[string]int64{}}
		}
		queueLocks = q
	})
	return queueLocks
}

func add(ctx context.Context, c metric.Int64Counter, n int64, attrs ...attribute.KeyValue) {
	if c != nil {
		c.Add(ctx, n, metric.WithAttributes(attrs...))
	}
}

// CommandRerun counts one extra run of a command: lock is LockPlayer or LockHold, run the number of the run that starts now (2 or more).
func (q *QueueLockMetrics) CommandRerun(ctx context.Context, lock string, run int) {
	q.mu.Lock()
	q.rerunsByLock[lock]++
	q.mu.Unlock()
	add(ctx, q.reruns, 1, attribute.String("lock", lock))
	trace.SpanFromContext(ctx).AddEvent(EventCommandRerun, trace.WithAttributes(attribute.String("rotra.lock", lock), attribute.Int("rotra.run", run)))
}

// CommandRerunsExhausted counts a command that stopped at its last run (runs) with lock's locks still missing.
func (q *QueueLockMetrics) CommandRerunsExhausted(ctx context.Context, lock string, runs int) {
	q.mu.Lock()
	q.exhaustedByLock[lock]++
	q.mu.Unlock()
	add(ctx, q.exhausted, 1, attribute.String("lock", lock))
	trace.SpanFromContext(ctx).AddEvent(EventCommandRerunsOut, trace.WithAttributes(attribute.String("rotra.lock", lock), attribute.Int("rotra.runs", runs)))
}

// AutoQueueLeftWaiting counts n matches one committed command's Auto Queue fills left waiting (none when n is 0).
func (q *QueueLockMetrics) AutoQueueLeftWaiting(ctx context.Context, n int) {
	if n <= 0 {
		return
	}
	q.mu.Lock()
	q.leftWaiting += int64(n)
	q.mu.Unlock()
	add(ctx, q.waiting, int64(n))
	trace.SpanFromContext(ctx).AddEvent(EventAutoQueueLeftWaiting, trace.WithAttributes(attribute.Int("rotra.matches", n)))
}

// OneSessionRefusal counts a request answered 409 with playingElsewhere.
func (q *QueueLockMetrics) OneSessionRefusal(ctx context.Context) {
	q.mu.Lock()
	q.oneSession++
	q.mu.Unlock()
	add(ctx, q.refusals, 1)
	trace.SpanFromContext(ctx).AddEvent(EventOneSessionRefusal)
}

// Snapshot is what the metrics hold now (a copy).
func (q *QueueLockMetrics) Snapshot() QueueLockSnapshot {
	q.mu.Lock()
	defer q.mu.Unlock()
	s := QueueLockSnapshot{
		Reruns: make(map[string]int64, len(q.rerunsByLock)), RerunsExhausted: make(map[string]int64, len(q.exhaustedByLock)),
		AutoQueueLeftWaiting: q.leftWaiting, OneSessionRefusals: q.oneSession,
	}
	for k, v := range q.rerunsByLock {
		s.Reruns[k] = v
	}
	for k, v := range q.exhaustedByLock {
		s.RerunsExhausted[k] = v
	}
	return s
}
