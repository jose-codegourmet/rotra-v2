package queuewrites

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/liveupdates"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/sessionsetup"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/telemetry"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// txn is what a command runs on: the transaction's queries, the club and the session as it was when it was locked. The
// session is not refreshed by the command's own writes (the TypeScript passes the same object around too); the lock
// guarantees nobody else changed it.
type txn struct {
	ctx  context.Context
	q    *sqlcgen.Queries
	s    *server
	club pgtype.UUID
	sess sqlcgen.LockQueueSessionRow
	// lockedPlayers are the join locks this transaction took before the session row, as their keys (player_locks.go: a Player's or an
	// unclaimed player's shared entry's), and the entries it created. The one-session check runs only for one of them.
	lockedPlayers []string
	// holds is the hold locks this transaction holds, a Player's or an unclaimed player's shared entry's (lockHolds, match_store.go).
	holds holdLocks
	// signals is what this run of a command noted for telemetry (signals.go); nil on a transaction no command loop made.
	signals *runSignals
}

// stamp is `new Date()` for a row, at the moment of the call.
func (t *txn) stamp() pgtype.Timestamptz { return t.s.stamp() }

// parseSessionID reads the session ID of the path. The TypeScript sends it to a raw query that casts it to a uuid, so a
// malformed one crashes there (a 500). Go answers not found: no session can have that ID (a logged deviation).
func parseSessionID(text string) (pgtype.UUID, error) {
	id, ok := writes.ParseUUID(text)
	if !ok {
		return pgtype.UUID{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	return id, nil
}

// parseOperationID reads an operation id as Postgres reads a uuid. A malformed or missing one is not found, as it is in the
// TypeScript, where the id reaches Postgres (22P02) and isMalformedId answers 404 (main #1108; owner answer, 2026-11-27).
func parseOperationID(text string) (pgtype.UUID, error) { return parseRowID(text) }

// parseRowID reads the ID of a row in a body (a roster entry, a request, a saved player). A malformed one is not found:
// the TypeScript crashes on it (a 500), and no row can have that ID.
func parseRowID(text string) (pgtype.UUID, error) {
	id, ok := writes.ParseUUID(text)
	if !ok {
		return pgtype.UUID{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	return id, nil
}

// inSession runs change in one transaction on the club's session: lockSession (the row, FOR UPDATE; another club's and an
// unknown ID are not found), then requireSessionAccess. A database error comes back as it is: a command that maps them (as
// rosterCommand does) calls mapDatabaseError itself.
func (s *server) inSession(ctx context.Context, club pgtype.UUID, sessionID string, change func(t *txn) (any, error)) (any, error) {
	return s.lockedSession(ctx, club, sessionID, true, change)
}

// lockedSession is inSession with the access check optional: create, edit, start and delete check the club's entitlement before the
// transaction and never read requireSessionAccess's live-session exception, so they lock without it.
func (s *server) lockedSession(ctx context.Context, club pgtype.UUID, sessionID string, access bool, change func(t *txn) (any, error)) (any, error) {
	return s.lockedSessionAfter(ctx, club, sessionID, access, nil, change)
}

// lockedSessionAfter is lockedSession with a first step: before, when not nil, runs in the transaction before the session row is locked
// (a lock that must come first in the lock order, such as the Player's join lock). It answers the players whose join lock it took.
//
// A command whose Auto Queue fill needs a hold lock below one the command already took (holdLocksNeeded, match_store.go) rolls
// back and runs again, with those hold locks taken right after the session row, before anything else; nothing of the rolled-back run
// is kept. The last run (maxPlayerLockRounds) cannot ask again.
func (s *server) lockedSessionAfter(ctx context.Context, club pgtype.UUID, sessionID string, access bool, before func(ctx context.Context, q *sqlcgen.Queries) ([]string, error), change func(t *txn) (any, error)) (any, error) {
	id, err := parseSessionID(sessionID)
	if err != nil {
		return nil, err
	}
	var holds []string
	for round := 1; ; round++ {
		out, sig, err := s.lockedSessionOnce(ctx, club, id, access, before, holds, round < maxPlayerLockRounds, change)
		var need *holdLocksNeeded
		if round < maxPlayerLockRounds && errors.As(err, &need) {
			holds = append(holds, need.keys...)
			s.noteRerun(ctx, telemetry.LockHold, round+1)
			continue
		}
		if sig.holdsMissing {
			s.noteRerunsExhausted(ctx, telemetry.LockHold)
		}
		return out, err
	}
}

// lockedSessionOnce is one run of lockedSessionAfter: holds are the hold locks (their keys) taken right after the session row, and
// rerun is whether the command may ask for more (holdLocksNeeded). It also answers what the run noted for telemetry; the matches its
// Auto Queue fills left waiting are counted here, once the run has committed.
func (s *server) lockedSessionOnce(ctx context.Context, club, id pgtype.UUID, access bool, before func(ctx context.Context, q *sqlcgen.Queries) ([]string, error), holds []string, rerun bool, change func(t *txn) (any, error)) (any, *runSignals, error) {
	var out any
	sig := &runSignals{lastRun: !rerun}
	err := writes.InTx(ctx, s.pool, func(ctx context.Context, q *sqlcgen.Queries) error {
		var locked []string
		if before != nil {
			var err error
			if locked, err = before(ctx, q); err != nil {
				return err
			}
		}
		sess, err := q.LockQueueSession(ctx, sqlcgen.LockQueueSessionParams{ClubID: club, ID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return writes.Fail(httpapi.ErrNotFound, nil)
		}
		if err != nil {
			return err
		}
		t := &txn{ctx: ctx, q: q, s: s, club: club, sess: sess, lockedPlayers: locked, signals: sig}
		// Holding no hold lock yet, it waits for each of these in order (lockHolds).
		if busy, err := t.lockHolds(holds); err != nil || busy != "" {
			if err == nil {
				err = writes.Fail(httpapi.ErrConflict, nil)
			}
			return err
		}
		t.holds.rerun = rerun
		if access {
			if err := t.requireSessionAccess(); err != nil {
				return err
			}
		}
		out, err = change(t)
		if err == nil {
			// Whatever the command did, the session changed: its screens re-read (B-26). The lock above is held to the commit.
			liveupdates.Note(ctx, club, id)
		}
		return err
	})
	if err == nil {
		telemetry.QueueLocks().AutoQueueLeftWaiting(ctx, len(sig.leftWaiting))
	}
	return out, sig, err
}

// rosterCommand is rosterCommand: change runs on a locked, prepared or active session. Every roster change closes the match
// requests that name someone no longer present, bumps the session revision and recomputes a calculated minimum.
func (s *server) rosterCommand(ctx context.Context, club pgtype.UUID, sessionID string, change func(t *txn) (any, error)) (any, error) {
	return s.rosterCommandAfter(ctx, club, sessionID, nil, change)
}

// rosterCommandAfter is rosterCommand that first locks the players the command may place (player_locks.go), before the
// session row: an add or a confirm, so it and another club's add or the Player's own join can't both pass the one-session check.
// When the command finds, under the session lock, a player whose lock it did not take (their record changed after the first read),
// it rolls back and runs again with that player locked too (playerLockNeeded); nothing of a rolled-back run is kept.
func (s *server) rosterCommandAfter(ctx context.Context, club pgtype.UUID, sessionID string, players playerLocks, change func(t *txn) (any, error)) (any, error) {
	var extra []string
	for round := 1; ; round++ {
		out, err := s.rosterCommandOnce(ctx, club, sessionID, players.lockFirst(extra), change)
		var need *playerLockNeeded
		if round < maxPlayerLockRounds && errors.As(err, &need) {
			extra = append(extra, need.key)
			s.noteRerun(ctx, telemetry.LockPlayer, round+1)
			continue
		}
		if errors.As(err, &need) {
			s.noteRerunsExhausted(ctx, telemetry.LockPlayer)
		}
		return out, err
	}
}

// rosterCommandOnce is one run of rosterCommandAfter.
func (s *server) rosterCommandOnce(ctx context.Context, club pgtype.UUID, sessionID string, before func(ctx context.Context, q *sqlcgen.Queries) ([]string, error), change func(t *txn) (any, error)) (any, error) {
	out, err := s.lockedSessionAfter(ctx, club, sessionID, true, before, func(t *txn) (any, error) {
		if err := requireState(t.sess, "This session is closed.", sqlcgen.QueueSessionStatePrepared, sqlcgen.QueueSessionStateActive); err != nil {
			return nil, err
		}
		res, err := change(t)
		if err != nil {
			return nil, err
		}
		if err := t.finishRosterChange(); err != nil {
			return nil, err
		}
		return res, nil
	})
	// Only rosterCommand maps database errors in the TypeScript (its try/catch wraps the lock, the check and the change); another
	// command decides for itself.
	if err != nil {
		return nil, mapDatabaseError(err)
	}
	return out, nil
}

// finishRosterChange is the tail of rosterCommand: closeStaleMatchRequests, touchSession, recomputeMinimum.
func (t *txn) finishRosterChange() error {
	if _, err := t.q.CloseStaleQueueMatchRequests(t.ctx, sqlcgen.CloseStaleQueueMatchRequestsParams{Now: t.stamp(), SessionID: t.sess.ID}); err != nil {
		return err
	}
	touched, err := t.touch()
	if err != nil {
		return err
	}
	_, err = t.recomputeMinimum(touched)
	return err
}

// reload is the session as it is stored now, with the columns the lock reads.
func (t *txn) reload(id pgtype.UUID) (sqlcgen.LockQueueSessionRow, error) {
	row, err := t.q.GetQueueSession(t.ctx, id)
	return sqlcgen.LockQueueSessionRow(row), err
}

// touch is touchSession: it bumps the revision of the locked session and answers it as stored now.
func (t *txn) touch() (sqlcgen.LockQueueSessionRow, error) {
	if err := t.q.TouchQueueSession(t.ctx, sqlcgen.TouchQueueSessionParams{Now: t.stamp(), ID: t.sess.ID}); err != nil {
		return sqlcgen.LockQueueSessionRow{}, err
	}
	return t.reload(t.sess.ID)
}

// requireSessionAccess is requireSessionAccess: an active session may keep running after the licence expires, but only under
// the term that authorized its start; every other session needs a current entitlement.
func (t *txn) requireSessionAccess() error {
	if t.sess.State == sqlcgen.QueueSessionStateActive && t.sess.StartLicenseTermID.Valid {
		return nil
	}
	return requireClubEntitlement(t.ctx, t.q, t.club, t.s.at())
}

// requireClubEntitlement is requireClubEntitlement: the club's entitlement row must record an access end after now. No row,
// no end and an end at or before now are all entitlement_required. JavaScript compares whole milliseconds.
func requireClubEntitlement(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, now time.Time) error {
	_, err := entitlementTerm(ctx, q, club, now)
	return err
}

// entitlementTerm is requireClubEntitlement keeping what it returns: the term the entitlement is effective under.
func entitlementTerm(ctx context.Context, q *sqlcgen.Queries, club pgtype.UUID, now time.Time) (pgtype.UUID, error) {
	e, err := q.GetClubEntitlement(ctx, club)
	if errors.Is(err, pgx.ErrNoRows) {
		return pgtype.UUID{}, writes.Fail(httpapi.ErrEntitlementRequired, nil)
	}
	if err != nil {
		return pgtype.UUID{}, err
	}
	if !e.EffectiveAccessEndsAt.Valid || !e.EffectiveAccessEndsAt.Time.Truncate(time.Millisecond).After(now.Truncate(time.Millisecond)) {
		return pgtype.UUID{}, writes.Fail(httpapi.ErrEntitlementRequired, nil)
	}
	return e.EffectiveTermID, nil
}

// requireState is requireState: the session must be in one of the states, or `invalid` with the field state.
func requireState(sess sqlcgen.LockQueueSessionRow, message string, states ...sqlcgen.QueueSessionState) error {
	for _, st := range states {
		if sess.State == st {
			return nil
		}
	}
	return writes.Fail(httpapi.ErrInvalid, map[string]string{"state": message})
}

// requireRevision is requireRevision: the expected base revision of a command must match the stored one. The expected text
// is read the way BigInt reads it; a revision that is no number is invalid, a different one is a conflict.
func requireRevision(stored int64, expected string) error {
	return writes.RequireRevision(stored, expected)
}

// mapDatabaseError is mapDatabaseError: constraint failures become service errors, the database being the backstop for
// races. A unique violation is a conflict (P2002), a foreign key or restrict violation is invalid (P2003), and a row an update or a
// findUniqueOrThrow needed is not found (P2025). Anything else is unexpected, an exclusion violation too: Prisma reports it with no code
// of its own, so the TypeScript answers 500 where its mapDatabaseError looks for 23P01 (pinned by the start and court cases).
func mapDatabaseError(err error) error {
	var se *writes.Error
	if errors.As(err, &se) {
		return err
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return writes.Fail(httpapi.ErrConflict, nil)
		case "23503", "23001":
			// A restrict violation (the level lock refusing a release) reaches the TypeScript as Prisma's P2003 too.
			return writes.Fail(httpapi.ErrInvalid, nil)
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return writes.Fail(httpapi.ErrNotFound, nil)
	}
	return err
}

// recomputeMinimum is recomputeMinimum: while prepared with a calculated minimum, it is recomputed from the courts, the
// length, the players and the formats. sess is the session after touchSession; it comes back as stored now.
func (t *txn) recomputeMinimum(sess sqlcgen.LockQueueSessionRow) (sqlcgen.LockQueueSessionRow, error) {
	if sess.State != sqlcgen.QueueSessionStatePrepared || !sess.MinimumIsCalculated {
		return sess, nil
	}
	courts, err := t.q.CountQueueLiveCourts(t.ctx, sess.ID)
	if err != nil {
		return sess, err
	}
	count, err := t.q.CountQueueLiveRoster(t.ctx, sess.ID)
	if err != nil {
		return sess, err
	}
	// players: the roster count, else the expected players, else the slot capacity (JavaScript || skips 0 and null).
	players := int64(count)
	if players == 0 && sess.ExpectedPlayers.Valid {
		players = int64(sess.ExpectedPlayers.Int32)
	}
	if players == 0 {
		players = t.slotCapacity(int64(courts), sess.PlayersPerCourt)
	}
	low := sessionsetup.EstimateMinimum(sessionsetup.MinimumInput{
		Courts:  int64(courts),
		Minutes: sessionsetup.Minutes(sess.ScheduledStartAt.Time.UnixMilli(), sess.ScheduledEndAt.Time.UnixMilli()),
		Players: players, AllowSingles: sess.AllowSingles, AllowDoubles: sess.AllowDoubles,
	}).Low
	if int32(low) == sess.MinimumGames {
		return sess, nil
	}
	if err := t.q.SetQueueSessionMinimum(t.ctx, sqlcgen.SetQueueSessionMinimumParams{MinimumGames: int32(low), Now: t.stamp(), ID: sess.ID}); err != nil {
		return sess, err
	}
	return t.reload(sess.ID)
}

// slotCapacity is slotCapacity of the shared roster rules (version 1 until a session stamps its rules version).
func (t *txn) slotCapacity(courts int64, playersPerCourt int16) int64 {
	rs, err := rules.For(1)
	if err != nil {
		return courts * int64(playersPerCourt) // version 1 always exists
	}
	return rs.SlotCapacity(courts, int64(playersPerCourt))
}

// capacityOf is capacityOf: the live courts times the players per court.
func (t *txn) capacityOf() (int64, error) {
	courts, err := t.q.CountQueueLiveCourts(t.ctx, t.sess.ID)
	if err != nil {
		return 0, err
	}
	return t.slotCapacity(int64(courts), t.sess.PlayersPerCourt), nil
}

// reservedSlotsHeld is reservedSlotsHeld (D-2026-12-03-01): the reserved slots still unassigned, read from the row as it is now. Inside a
// command the locked session goes stale after a decrement, so its field is never trusted.
func (t *txn) reservedSlotsHeld() (int64, error) {
	n, err := t.q.GetQueueSessionReservedSlots(t.ctx, t.sess.ID)
	return max(0, int64(n)), err
}

// ordinaryOpenOf is ordinaryOpenOf (D-2026-12-03-01): slots − live roster − unassigned reserved slots, never below 0 (the shared rule
// ordinaryOpenSlots). Every "while a slot is open" rule reads this.
func (t *txn) ordinaryOpenOf() (int64, error) {
	capacity, err := t.capacityOf()
	if err != nil {
		return 0, err
	}
	roster, err := t.q.CountQueueLiveRoster(t.ctx, t.sess.ID)
	if err != nil {
		return 0, err
	}
	reserved, err := t.reservedSlotsHeld()
	if err != nil {
		return 0, err
	}
	return t.ordinaryOpenSlots(capacity, int64(roster), reserved), nil
}

// ordinaryOpenSlots is ordinaryOpenSlots of the shared roster rules (version 1 until a session stamps its rules version).
func (t *txn) ordinaryOpenSlots(capacity, rosterCount, reserved int64) int64 {
	rs, err := rules.For(1)
	if err != nil {
		return max(0, capacity-rosterCount-reserved) // version 1 always exists
	}
	return rs.OrdinaryOpenSlots(capacity, rosterCount, reserved)
}

// fillFromWaitlist is fillFromWaitlist: up to open slots fill from the front of the waitlist (first come, first served), skipping entries
// without a level. Each promotion's operation id derives from operationID and the entry, so a retried command repeats nothing. Fill open
// slots, a bigger budget on Edit preparation, Release reserved slots and Start all promote this way. It answers how many moved.
func (t *txn) fillFromWaitlist(open int64, operationID string) (int, error) {
	moved := 0
	if open <= 0 {
		return moved, nil
	}
	rows, err := t.q.ListQueueWaitlist(t.ctx, t.sess.ID)
	if err != nil {
		return moved, err
	}
	for _, w := range signedin.OrderedWaitlist(rows) {
		if int64(moved) >= open {
			break
		}
		if !w.SkillLevelID.Valid {
			continue
		}
		op := derivedID(operationID, w.ID.String()).String()
		if _, err := t.promoteWaiter(waiter{ID: w.ID, ClubPlayerID: w.ClubPlayerID, SkillLevelID: w.SkillLevelID}, op, false); err != nil {
			return moved, err
		}
		moved++
	}
	return moved, nil
}

// takeReservedSlot is takeReservedSlot (D-2026-12-03-01): refused unless the session is prepared and a reserved slot is still unassigned; the
// count drops by one. The caller holds the session lock.
func (t *txn) takeReservedSlot() error {
	if t.sess.State != sqlcgen.QueueSessionStatePrepared {
		return writes.Fail(httpapi.ErrConflict, map[string]string{"reservedSlots": "Only a prepared session has reserved slots."})
	}
	held, err := t.reservedSlotsHeld()
	if err != nil {
		return err
	}
	if held < 1 {
		return writes.Fail(httpapi.ErrConflict, map[string]string{"reservedSlots": "No reserved slots are left."})
	}
	return t.q.TakeQueueSessionReservedSlot(t.ctx, sqlcgen.TakeQueueSessionReservedSlotParams{Now: t.stamp(), ID: t.sess.ID})
}
