package queuewrites

import (
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/levelrestriction"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// This file ports the placement half of packages/db/src/queue/session-roster.ts and session-store.ts: place, promoteWaiter and
// assessEntry, which every roster add and every confirmed join request go through.

func failLevel() error {
	return writes.Fail(httpapi.ErrInvalid, map[string]string{"level": "Choose a level for this club before confirming."})
}

// addPlacement is AddPlacement: Add anyway / Add to waitlist on a full roster (#735). Only `true` counts.
// allowOutsideLevels is Confirm again after the level restriction warning (D-2026-11-19-12): the Queue Master takes a player outside the
// session's restriction. useReservedSlot is Use a reserved slot (D-2026-12-03-01): the Queue Master assigns one of the session's reserved slots.
// allowOtherSession is Add anyway for a player who already has a place or a pending request in another session at this time
// (D-2026-11-29-02).
type addPlacement struct{ allowOverfill, toWaitlist, allowOutsideLevels, useReservedSlot, allowOtherSession bool }

// placed is what place answers: the roster entry, or the waitlist entry, the other being null.
type placed struct {
	RosterEntry *signedin.RosterEntry   `json:"rosterEntry"`
	Waitlist    *signedin.WaitlistEntry `json:"waitlist"`
}

// opUUID reads an operation id where the TypeScript hands it to Prisma as a uuid (a source operation id, a notification
// source): a malformed one is invalid here, a 500 there.
func opUUID(op string) (pgtype.UUID, error) { return parseOperationID(op) }

// rosterNamesFor is rosterNamesFor: the names a Queue Master read shows for a saved player (D-2026-11-18-03), or none.
func (t *txn) rosterNamesFor(clubPlayerID pgtype.UUID) (nickname, club *string, err error) {
	row, err := t.q.GetRosterNames(t.ctx, clubPlayerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	nickname, club = signedin.RosterNames(row.ClubNickname, row.PlayerNickname, row.ProfileState)
	return nickname, club, nil
}

// rosterEntryOf is rosterEntryDto(entry, rosterNamesFor(clubPlayer)).
func (t *txn) rosterEntryOf(entry sqlcgen.SessionPlayer, clubPlayerID pgtype.UUID) (*signedin.RosterEntry, error) {
	nick, club, err := t.rosterNamesFor(clubPlayerID)
	if err != nil {
		return nil, err
	}
	d := signedin.RosterEntryOf(entry, nick, club)
	return &d, nil
}

// waitlistPosition is the 1-based place of an entry in the waitlist order.
func (t *txn) waitlistPosition(entryID pgtype.UUID) (int, error) {
	rows, err := t.q.ListQueueWaitlist(t.ctx, t.sess.ID)
	if err != nil {
		return 0, err
	}
	return signedin.WaitlistPosition(rows, entryID), nil
}

// assessEntry appends an assessment for this exact roster entry and selects it, superseding the entry's previous
// selection. It is repeat-safe on the operation id and refused once the entry's level is locked.
func (t *txn) assessEntry(entry sqlcgen.SessionPlayer, skillLevelID int16, operationID string) (sqlcgen.ClubAssessment, error) {
	op, err := opUUID(operationID)
	if err != nil {
		return sqlcgen.ClubAssessment{}, err
	}
	existing, err := t.q.GetClubAssessmentByOperation(t.ctx, op)
	if err == nil {
		if existing.SessionPlayerID != entry.ID {
			return existing, writes.Fail(httpapi.ErrConflict, nil)
		}
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return existing, err
	}
	if entry.LevelLockedAt.Valid {
		return existing, writes.Fail(httpapi.ErrInvalid, map[string]string{"level": "Levels are locked after the session starts."})
	}
	assessment, err := t.q.InsertClubAssessment(t.ctx, sqlcgen.InsertClubAssessmentParams{
		ID: randomID(), ClubID: t.club, ClubPlayerID: entry.ClubPlayerID, SessionID: entry.SessionID, SessionPlayerID: entry.ID,
		PlayerIDAtAssessment: entry.PlayerIDAtEntry, SkillLevelID: skillLevelID, SupersedesID: entry.AssessmentID,
		SourceOperationID: op, Now: t.stamp(), AcceptedRevision: t.sess.Revision,
	})
	if err != nil {
		return assessment, err
	}
	return assessment, t.q.SelectSessionPlayerAssessment(t.ctx, sqlcgen.SelectSessionPlayerAssessmentParams{
		AssessmentID: assessment.ID, SkillLevelID: pgtype.Int2{Int16: skillLevelID, Valid: true}, Now: t.stamp(), ID: entry.ID,
	})
}

// waiter is the part of a waitlist row promoteWaiter reads.
type waiter struct {
	ID           pgtype.UUID
	ClubPlayerID pgtype.UUID
	SkillLevelID pgtype.Int2
}

// promoteWaiter gives a waitlisted player a slot: it deletes the waitlist row and reactivates that player's released roster
// entry (keeping its paid marks and assessments) or inserts a new one, then selects an assessment for the waitlist level. In
// an active session the entry is present and its level locks.
func (t *txn) promoteWaiter(w waiter, operationID string, overBudget bool) (sqlcgen.SessionPlayer, error) {
	if !w.SkillLevelID.Valid {
		return sqlcgen.SessionPlayer{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"level": "Choose a level before giving a slot."})
	}
	clubPlayer, err := t.q.GetQueueClubPlayerOfClub(t.ctx, sqlcgen.GetQueueClubPlayerOfClubParams{ClubID: t.club, ID: w.ClubPlayerID})
	if err != nil {
		return sqlcgen.SessionPlayer{}, err
	}
	if err := t.q.DeleteSessionWaitlistEntry(t.ctx, w.ID); err != nil {
		return sqlcgen.SessionPlayer{}, err
	}
	active := t.sess.State == sqlcgen.QueueSessionStateActive
	var over pgtype.Timestamptz
	if overBudget {
		over = t.stamp()
	}
	var entry sqlcgen.SessionPlayer
	released, err := t.q.GetSessionPlayerOfClubPlayer(t.ctx, sqlcgen.GetSessionPlayerOfClubPlayerParams{SessionID: t.sess.ID, ClubPlayerID: clubPlayer.ID})
	switch {
	case err == nil:
		entry, err = t.q.ReactivateSessionPlayer(t.ctx, sqlcgen.ReactivateSessionPlayerParams{Now: t.stamp(), Present: active, OverBudgetAt: over, ID: released.ID})
	case errors.Is(err, pgx.ErrNoRows):
		entry, err = t.q.InsertSessionPlayer(t.ctx, sqlcgen.InsertSessionPlayerParams{
			ID: derivedID(operationID, "entry"), ClubID: t.club, SessionID: t.sess.ID, ClubPlayerID: clubPlayer.ID,
			PlayerIDAtEntry: clubPlayer.PlayerID, NameSnapshot: clubPlayer.DisplayName, Present: active, Now: t.stamp(), OverBudgetAt: over,
		})
	}
	if err != nil {
		return entry, err
	}
	// Each admission records its level as new assessment evidence, keyed on the operation.
	assessment, err := t.assessEntry(entry, w.SkillLevelID.Int16, operationID)
	if err != nil {
		return entry, err
	}
	if err := t.notifySpotConfirmed(clubPlayer.PlayerID, assessment.ID); err != nil {
		return entry, err
	}
	if active {
		if err := t.q.LockSessionPlayerLevel(t.ctx, sqlcgen.LockSessionPlayerLevelParams{Now: t.stamp(), ID: entry.ID}); err != nil {
			return entry, err
		}
	}
	return t.q.GetSessionPlayer(t.ctx, entry.ID)
}

// place places a club player: a slot while one is open, otherwise the waitlist. toWaitlist (a Be waitlisted request, or Add to
// waitlist) always gives the waitlist place, even during play; allowOverfill (Add anyway) gives the slot beyond the budget.
// It refuses a player already live on the roster or waiting. Concurrent admissions are serialized by the session lock.
// A slot outside the session's level restriction (D-2026-11-19-12) is refused with the reason unless allowOutsideLevels; the waitlist is
// never checked. "Open" means an ordinary open slot (D-2026-12-03-01): slots − live roster − reserved slots; useReservedSlot takes a reserved
// slot instead (prepared only, one must be left), skipping the band check and never over budget.
//
// One session at a time (D-2026-11-29-02): a player held in another session at this time is refused with the warning unless
// allowOtherSession; heldBefore (a join request's time, epoch milliseconds) leaves out every hold that began later, because the earliest
// request holds the player. Both warnings that apply are sent together. Repeat-safe on the operation id: a retry answers the entry the
// first try made.
func (t *txn) place(clubPlayer sqlcgen.ClubPlayer, skillLevelID pgtype.Int2, operationID string, addedAt pgtype.Timestamptz, toWaitlist, allowOverfill, allowOutsideLevels, useReservedSlot, allowOtherSession bool, heldBefore *int64) (placed, error) {
	waitlistID := derivedID(operationID, "waitlist")
	op, err := opUUID(operationID)
	if err != nil {
		return placed{}, err
	}
	// A retry of the same operation returns what it already did.
	admitted, err := t.q.GetClubAssessmentByOperation(t.ctx, op)
	if err == nil {
		entry, err := t.q.GetSessionPlayer(t.ctx, admitted.SessionPlayerID)
		if err != nil {
			return placed{}, err
		}
		d, err := t.rosterEntryOf(entry, clubPlayer.ID)
		return placed{RosterEntry: d}, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return placed{}, err
	}
	waiting, err := t.q.GetSessionWaitlistEntryOfClubPlayer(t.ctx, sqlcgen.GetSessionWaitlistEntryOfClubPlayerParams{SessionID: t.sess.ID, ClubPlayerID: clubPlayer.ID})
	hasWaiting := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return placed{}, err
	}
	if hasWaiting && waiting.ID == waitlistID {
		pos, err := t.waitlistPosition(waiting.ID)
		d := signedin.WaitlistEntryOf(waiting, pos)
		return placed{Waitlist: &d}, err
	}
	live, err := t.q.GetSessionPlayerOfClubPlayer(t.ctx, sqlcgen.GetSessionPlayerOfClubPlayerParams{SessionID: t.sess.ID, ClubPlayerID: clubPlayer.ID})
	hasLive := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return placed{}, err
	}
	if hasWaiting || (hasLive && !live.ReleasedAt.Valid) {
		return placed{}, writes.Fail(httpapi.ErrConflict, map[string]string{"player": "This player is already on the roster or waitlist."})
	}
	reserved := !toWaitlist && useReservedSlot
	rosterCount, err := t.q.CountQueueLiveRoster(t.ctx, t.sess.ID)
	if err != nil {
		return placed{}, err
	}
	capacity, err := t.capacityOf()
	if err != nil {
		return placed{}, err
	}
	// Every ordinary slot taken: the reserved slots still held do not count as open.
	held, err := t.reservedSlotsHeld()
	if err != nil {
		return placed{}, err
	}
	ordinaryFull := int64(rosterCount)+held >= capacity
	waits := toWaitlist || (ordinaryFull && !allowOverfill && !reserved)
	other := ""
	if !allowOtherSession {
		// Only for a player whose join lock this transaction took first (player_locks.go): otherwise the command runs again with it.
		if err := t.requirePlayerLock(identityOfClubPlayer(clubPlayer)); err != nil {
			return placed{}, err
		}
		holds, err := t.playerHoldsIn(identityOfClubPlayer(clubPlayer), holdTargetOf(t.sess), t.s.at())
		if err != nil {
			return placed{}, err
		}
		other = otherSessionOf(earlierHolds(holds, heldBefore), t.sess.ClubID.String())
	}
	// A reserved slot ignores the bands (D-2026-12-03-01); the waitlist is never checked.
	levelReason, levelBlocked := "", false
	if !waits && !reserved && !allowOutsideLevels {
		if levelReason, levelBlocked, err = t.levelBlock(skillLevelID); err != nil {
			return placed{}, err
		}
	}
	// Refused: the transaction rolls back, so nothing of this add or confirm is kept.
	if other != "" || levelBlocked {
		fields := map[string]string{}
		if other != "" {
			fields["otherSession"] = otherSessionWarning(clubPlayer.DisplayName, other)
		}
		if levelBlocked {
			fields["levelRestriction"] = levelReason
		}
		return placed{}, writes.Fail(httpapi.ErrForbidden, fields)
	}
	row, err := t.q.InsertSessionWaitlistEntry(t.ctx, sqlcgen.InsertSessionWaitlistEntryParams{
		ID: waitlistID, ClubID: t.club, SessionID: t.sess.ID, ClubPlayerID: clubPlayer.ID, SkillLevelID: skillLevelID, AddedAt: addedAt, Now: t.stamp(),
	})
	if err != nil {
		return placed{}, err
	}
	if waits {
		pos, err := t.waitlistPosition(row.ID)
		if err != nil {
			return placed{}, err
		}
		if err := t.notifyWaitlistPlace(clubPlayer.PlayerID, row.ID, pos); err != nil {
			return placed{}, err
		}
		d := signedin.WaitlistEntryOf(row, pos)
		return placed{Waitlist: &d}, nil
	}
	// Refused when no reserved slot is left.
	if reserved {
		if err := t.takeReservedSlot(); err != nil {
			return placed{}, err
		}
	}
	// Over budget only when the roster itself is at the slot budget (Add anyway, #735).
	entry, err := t.promoteWaiter(waiter{ID: row.ID, ClubPlayerID: row.ClubPlayerID, SkillLevelID: row.SkillLevelID}, operationID, !reserved && int64(rosterCount) >= capacity)
	if err != nil {
		return placed{}, err
	}
	d, err := t.rosterEntryOf(entry, clubPlayer.ID)
	return placed{RosterEntry: d}, err
}

// levelBlock is levelRestrictionBlockIn: why a player of this level cannot take a slot in the session now (D-2026-11-19-12), counting the
// live roster by band. The caller holds the session lock. No restriction, or no level, never blocks.
func (t *txn) levelBlock(level pgtype.Int2) (string, bool, error) {
	restriction := levelrestriction.Of(t.sess.LevelRestriction, t.sess.BeginnerSlots, t.sess.IntermediateSlots, t.sess.AdvancedSlots)
	if !restriction.Restricted() || !level.Valid {
		return "", false, nil
	}
	rows, err := t.q.ListQueueLiveRoster(t.ctx, t.sess.ID)
	if err != nil {
		return "", false, err
	}
	roster := make([]*string, len(rows))
	for i, e := range rows {
		roster[i] = levelCode(e.SkillLevelID)
	}
	reason, blocked := levelrestriction.Block(restriction, levelCode(level), roster)
	return reason, blocked, nil
}

// levelCode is levelCodeFor: a stored skill level as its code, nil for none.
func levelCode(id pgtype.Int2) *string {
	if !id.Valid || id.Int16 < 0 || int(id.Int16) >= len(levels) {
		return nil
	}
	return &levels[id.Int16]
}
