package queuewrites

import (
	"context"
	"log/slog"
	"maps"

	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
)

// What the lock scheme tells telemetry (telemetry.QueueLockMetrics, docs/observability.md). Only counts, the kind of lock and the run
// number are recorded: never a lock key (it holds a Player's or a shared entry's ID), an entity ID or a name. Nothing here changes what
// a command does or answers.

// runSignals is what one run of a command (lockedSessionOnce) noted.
type runSignals struct {
	// lastRun is whether this is the command's last run (maxPlayerLockRounds): it cannot ask for more hold locks.
	lastRun bool
	// holdsMissing is set when, on the last run, an Auto Queue fill met a hold lock it could not take and could not ask for, so it
	// left the match waiting instead (lockHolds).
	holdsMissing bool
	// leftWaiting are the matches (by ID, never recorded) this run's fills left waiting because a player is On court or being placed
	// at another club. Counted once the run commits.
	leftWaiting map[string]bool
}

// missedHoldLock notes a hold lock the last run could not take (lockHolds, in a fill, with no rerun left).
func (r *runSignals) missedHoldLock() {
	if r != nil && r.lastRun {
		r.holdsMissing = true
	}
}

// fillMark is what fillCourts restores when it undoes a whole fill (fillRelock): what the fill noted is dropped with it.
type fillMark struct {
	holdsMissing bool
	leftWaiting  map[string]bool
}

func (r *runSignals) mark() fillMark {
	if r == nil {
		return fillMark{}
	}
	return fillMark{holdsMissing: r.holdsMissing, leftWaiting: maps.Clone(r.leftWaiting)}
}

func (r *runSignals) restore(m fillMark) {
	if r != nil {
		r.holdsMissing, r.leftWaiting = m.holdsMissing, m.leftWaiting
	}
}

// addLeftWaiting adds the matches one run of a fill (fillOnce) left waiting.
func (r *runSignals) addLeftWaiting(matchIDs map[string]bool) {
	if r == nil || len(matchIDs) == 0 {
		return
	}
	if r.leftWaiting == nil {
		r.leftWaiting = map[string]bool{}
	}
	for id := range matchIDs {
		r.leftWaiting[id] = true
	}
}

// noteRerun counts one extra run of a command that needed lock's locks: run is the number of the run that starts now.
func (s *server) noteRerun(ctx context.Context, lock string, run int) {
	telemetry.QueueLocks().CommandRerun(ctx, lock, run)
}

// noteRerunsExhausted counts a command that stopped at its last run with lock's locks still missing, and logs it at error level.
func (s *server) noteRerunsExhausted(ctx context.Context, lock string) {
	telemetry.QueueLocks().CommandRerunsExhausted(ctx, lock, maxPlayerLockRounds)
	s.log.LogAttrs(ctx, slog.LevelError, "queue command ran out of runs with locks still missing",
		slog.String("request_id", httpapi.RequestIDFrom(ctx)), slog.String("lock", lock), slog.Int("runs", maxPlayerLockRounds))
}
