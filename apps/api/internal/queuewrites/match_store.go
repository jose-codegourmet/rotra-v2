package queuewrites

import (
	"context"
	"errors"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/match"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/model"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// This file is the match store the request and match commands share (packages/db/src/queue/{match-store,match-queue,match-control}.ts):
// matchCommand, the match context, appendMatch, and the way a match is put On court. Add to queue and Auto Queue use it now; the
// match control commands build on the same pieces.

// strictUUID is the TypeScript's UUID test of the request and notice routes: hyphenated, either case. Postgres reads more forms,
// but those routes answer not found for anything else.
var strictUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// rowIDStrict reads a path or body id the way those routes do: not hyphenated like a UUID is not found.
func rowIDStrict(text string) (pgtype.UUID, error) {
	if !strictUUID.MatchString(text) {
		return pgtype.UUID{}, writes.Fail(httpapi.ErrNotFound, nil)
	}
	return parseRowID(text)
}

// txnRequest is what a command on one session is run for: the club and the session of the path. states are the session states
// a match command runs in (`states` of matchCommand); none means active only.
type txnRequest struct {
	ctx       context.Context
	club      pgtype.UUID
	sessionID string
	states    []sqlcgen.QueueSessionState
}

// queueOpenRequestOf is QUEUE_OPEN (#1218, D-2026-12-15-04): the commands that only change waiting matches also run in
// Preparation, where the Queue Master lines up matches that Start session keeps. Regenerate and match control stay live only.
func queueOpenRequestOf(r *http.Request, club pgtype.UUID) *txnRequest {
	req := matchRequestOf(r, club)
	req.states = []sqlcgen.QueueSessionState{sqlcgen.QueueSessionStatePrepared, sqlcgen.QueueSessionStateActive}
	return req
}

// commandDone is what a match command answers: the result and the queue revision it bumped.
type commandDone struct {
	Result        any    `json:"result"`
	QueueRevision string `json:"queueRevision"`
}

// matchCommand is matchCommand: change runs on the locked session, active unless r.states says otherwise (the states and the
// message of requireState), and every change bumps the queue revision. A command that needs an expected revision checks it in change.
func (s *server) matchCommand(r *txnRequest, change func(t *txn) (any, error)) (commandDone, error) {
	return s.runMatchCommand(r, true, change)
}

// matchCommandSelfBumping is matchCommand for a command whose change bumps the queue revision itself only when it changed something
// (POST court-fill: fillCourts bumps once when it placed a match). It adds no bump of its own, so a fill that places nothing leaves
// the revision as it was and never makes another device's pending command out of date. It still answers the current revision.
func (s *server) matchCommandSelfBumping(r *txnRequest, change func(t *txn) (any, error)) (commandDone, error) {
	return s.runMatchCommand(r, false, change)
}

func (s *server) runMatchCommand(r *txnRequest, bump bool, change func(t *txn) (any, error)) (commandDone, error) {
	states := r.states
	if len(states) == 0 {
		states = []sqlcgen.QueueSessionState{sqlcgen.QueueSessionStateActive}
	}
	out, err := s.inSession(r.ctx, r.club, r.sessionID, func(t *txn) (any, error) {
		if err := requireState(t.sess, "Start the session first.", states...); err != nil {
			return nil, err
		}
		res, err := change(t)
		if err != nil {
			return nil, err
		}
		if bump {
			if err := t.q.BumpQueueRevision(t.ctx, sqlcgen.BumpQueueRevisionParams{Now: t.stamp(), ID: t.sess.ID}); err != nil {
				return nil, err
			}
		}
		bumped, err := t.reload(t.sess.ID)
		if err != nil {
			return nil, err
		}
		return commandDone{Result: res, QueueRevision: httpapi.ToDecimalString(bumped.QueueRevision)}, nil
	})
	if err != nil {
		return commandDone{}, mapDatabaseError(err)
	}
	return out.(commandDone), nil
}

// matchState is matchContext: the session's roster, matches and courts in the shapes the shared rules read, with the stored roster.
type matchState struct {
	signedin.MatchContext
	stored []sqlcgen.SessionPlayer
}

// matchContext reads the roster, matches and courts of the locked session.
func (t *txn) matchContext() (matchState, error) {
	mc, err := signedin.MatchContextOf(t.ctx, t.q, t.sess.ID)
	if err != nil {
		return matchState{}, err
	}
	stored, err := t.q.ListQueueLiveRoster(t.ctx, t.sess.ID)
	if err != nil {
		return matchState{}, err
	}
	return matchState{MatchContext: mc, stored: stored}, nil
}

// rules is the context the shared rules read, at the clock of the command.
func (m matchState) rules(now int64) model.Context {
	return model.Context{Roster: m.Roster, Matches: m.Matches, Courts: m.Courts, Now: now}
}

// view is the match as the rules read it (ctx.matches.find): false when the id is not one of the session's live matches.
func (m matchState) view(id pgtype.UUID) (model.Match, bool) {
	for _, x := range m.Matches {
		if x.ID == id.String() {
			return x, true
		}
	}
	return model.Match{}, false
}

// rosterIDs is the set of the live roster's entry ids.
func (m matchState) rosterIDs() map[string]bool {
	ids := make(map[string]bool, len(m.Roster))
	for _, p := range m.Roster {
		ids[p.ID] = true
	}
	return ids
}

// matchOf is matchDto of a match of the session as stored now.
func (t *txn) matchOf(id pgtype.UUID) (signedin.Match, error) {
	m, found, err := signedin.MatchOf(t.ctx, t.q, t.sess.ID, id)
	if err != nil {
		return signedin.Match{}, err
	}
	if !found {
		return signedin.Match{}, pgx.ErrNoRows
	}
	return m, nil
}

// lineupInput is how appendMatch is told what to write.
type lineupInput struct {
	operationID     string
	origin          sqlcgen.MatchOrigin
	manualProtected bool
	// generationID groups the matches one generation or rebuild command made; empty is none.
	generationID string
	// position is the queue position to take; nil is the next one after every waiting match.
	position *int64
}

// appendMatch is appendMatch: one waiting match with the next immutable match number at the end of the queue. Repeat-safe on the
// operation: a retry returns the stored match and never renumbers or duplicates it.
func (t *txn) appendMatch(rosterIDs map[string]bool, lineup model.Lineup, in lineupInput) (pgtype.UUID, error) {
	op, err := opUUID(in.operationID)
	if err != nil {
		return pgtype.UUID{}, err
	}
	existing, err := t.q.GetMatchBySourceOperation(t.ctx, op)
	if err == nil {
		if existing.SessionID != t.sess.ID {
			return pgtype.UUID{}, writes.Fail(httpapi.ErrConflict, nil)
		}
		return existing.ID, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return pgtype.UUID{}, err
	}
	if err := t.validateLineup(rosterIDs, lineup, in.origin == sqlcgen.MatchOriginManual); err != nil {
		return pgtype.UUID{}, err
	}
	no, err := t.q.NextQueueMatchNo(t.ctx, t.sess.ID)
	if err != nil {
		return pgtype.UUID{}, err
	}
	position := in.position
	if position == nil {
		next, err := t.q.NextQueuePosition(t.ctx, t.sess.ID)
		if err != nil {
			return pgtype.UUID{}, err
		}
		position = &next
	}
	var generation pgtype.UUID
	if in.generationID != "" {
		if generation, err = opUUID(in.generationID); err != nil {
			return pgtype.UUID{}, err
		}
	}
	id := derivedID(in.operationID, "match")
	now := t.stamp()
	if err := t.q.InsertQueueMatch(t.ctx, sqlcgen.InsertQueueMatchParams{
		ID: id, ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchNo: no, Format: sqlcgen.MatchFormat(lineup.Format),
		QueuePosition: pgtype.Int8{Int64: *position, Valid: true}, Origin: in.origin, ManualProtected: in.manualProtected,
		GenerationID: generation, SourceOperationID: op, Now: now,
	}); err != nil {
		return pgtype.UUID{}, err
	}
	return id, t.writeLineup(id, lineup, in.operationID, op, now)
}

// writeLineup is writeLineup: one open segment for each player of the lineup, each keyed on the operation.
func (t *txn) writeLineup(matchID pgtype.UUID, lineup model.Lineup, operationID string, op pgtype.UUID, now pgtype.Timestamptz) error {
	for _, side := range []struct {
		team sqlcgen.TeamSide
		ids  []string
	}{{sqlcgen.TeamSideA, lineup.TeamA}, {sqlcgen.TeamSideB, lineup.TeamB}} {
		for _, playerID := range side.ids {
			player, err := parseRowID(playerID)
			if err != nil {
				return err
			}
			if err := t.q.InsertMatchParticipation(t.ctx, sqlcgen.InsertMatchParticipationParams{
				ID: derivedID(operationID, matchID.String()+":"+playerID), ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchID: matchID,
				SessionPlayerID: player, Team: side.team, JoinedOperationID: op, Now: now,
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

// validateLineup is validateLineup: every slot filled by a different live roster entry; formats switched off are refused.
func (t *txn) validateLineup(rosterIDs map[string]bool, lineup model.Lineup, manual bool) error {
	players := slices.Concat(lineup.TeamA, lineup.TeamB)
	if !match.CompleteLineup(lineup) || slices.ContainsFunc(players, func(id string) bool { return !rosterIDs[id] }) {
		return writes.Fail(httpapi.ErrInvalid, map[string]string{"lineup": "Fill every slot with a different roster player."})
	}
	if lineup.Format == "singles" && !t.sess.AllowSingles {
		return writes.Fail(httpapi.ErrInvalid, map[string]string{"format": "singles is off for this session"})
	}
	if lineup.Format == "doubles" && !t.sess.AllowDoubles {
		return writes.Fail(httpapi.ErrInvalid, map[string]string{"format": "doubles is off for this session"})
	}
	if !manual && strings.HasPrefix(string(lineup.Format), "fun_") {
		return writes.Fail(httpapi.ErrInvalid, map[string]string{"format": "Add a fun game manually instead."})
	}
	return nil
}

// putOnCourt is putOnCourt: a waiting match goes On court with placed_at and out of the queue, then every court and player hold
// (the hold trigger needs the state first). One way to place a match for Put on court, Swap with the queue and Auto Queue.
func (t *txn) putOnCourt(matchID pgtype.UUID, stored []sqlcgen.SessionPlayer, courtIDs []pgtype.UUID, operationID string, now pgtype.Timestamptz) error {
	if err := t.q.PlaceQueueMatchOnCourt(t.ctx, sqlcgen.PlaceQueueMatchOnCourtParams{Now: now, ID: matchID}); err != nil {
		return err
	}
	if err := t.acquireCourts(matchID, courtIDs, operationID, now); err != nil {
		return err
	}
	return t.holdPlayers(matchID, stored, now)
}

// acquireCourts is acquireCourts: one court hold per court and the court usage, keyed on the operation. Usage is unique per match and
// court and never deleted, so a match coming back to a court it used before takes its released row up again.
func (t *txn) acquireCourts(matchID pgtype.UUID, courtIDs []pgtype.UUID, operationID string, now pgtype.Timestamptz) error {
	op, err := opUUID(operationID)
	if err != nil {
		return err
	}
	for _, court := range courtIDs {
		if err := t.q.InsertActiveCourtHold(t.ctx, sqlcgen.InsertActiveCourtHoldParams{CourtID: court, ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchID: matchID, Now: now}); err != nil {
			return err
		}
		used, err := t.q.GetMatchCourtUsageOfCourt(t.ctx, sqlcgen.GetMatchCourtUsageOfCourtParams{MatchID: matchID, CourtID: court})
		if err == nil {
			err = t.q.TakeUpMatchCourtUsage(t.ctx, sqlcgen.TakeUpMatchCourtUsageParams{Now: now, AcquireOperationID: op, ID: used.ID})
		} else if errors.Is(err, pgx.ErrNoRows) {
			err = t.q.InsertMatchCourtUsage(t.ctx, sqlcgen.InsertMatchCourtUsageParams{
				ID: derivedID(operationID, "court:"+court.String()), ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchID: matchID, CourtID: court, Now: now, AcquireOperationID: op,
			})
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// holdPlayers is holdPlayers: the player holds match the current lineup, a hold for every open segment and none for anyone who left it.
// The hold locks of the holds it removes (their stored keys) and of those it writes are taken together, before either (lockHolds).
func (t *txn) holdPlayers(matchID pgtype.UUID, stored []sqlcgen.SessionPlayer, now pgtype.Timestamptz) error {
	parts, err := t.q.ListQueueMatchParticipations(t.ctx, matchID)
	if err != nil {
		return err
	}
	lineup := map[pgtype.UUID]bool{}
	for _, p := range parts {
		if !p.LeftAt.Valid {
			lineup[p.SessionPlayerID] = true
		}
	}
	held, err := t.q.ListActivePlayerHolds(t.ctx, matchID)
	if err != nil {
		return err
	}
	have := map[pgtype.UUID]bool{}
	var stale []pgtype.UUID
	var keys []string
	for _, h := range held {
		have[h.SessionPlayerID] = true
		if !lineup[h.SessionPlayerID] {
			stale = append(stale, h.SessionPlayerID)
			keys = append(keys, heldKeysOf(h)...)
		}
	}
	// The TypeScript walks a Set in insertion order, which is the order of the participations.
	var missing []pgtype.UUID
	for _, p := range parts {
		id := p.SessionPlayerID
		if p.LeftAt.Valid || have[id] {
			continue
		}
		have[id] = true
		missing = append(missing, id)
	}
	who, err := t.holdIdentitiesOf(missing)
	if err != nil {
		return err
	}
	for _, id := range missing {
		keys = append(keys, holdKeysOf(who[id])...)
	}
	byID := entriesByID(stored)
	if busy, err := t.lockHolds(keys); err != nil || busy != "" {
		if err == nil {
			err = t.holdBusy(busy, missing, who, byID)
		}
		return err
	}
	if len(stale) > 0 {
		if err := t.q.DeleteActivePlayerHolds(t.ctx, sqlcgen.DeleteActivePlayerHoldsParams{MatchID: matchID, SessionPlayerIds: stale}); err != nil {
			return err
		}
	}
	return t.insertHolds(matchID, byID, missing, who, now)
}

// insertPlayerHolds is insertPlayerHolds: one hold per roster entry, with who the entry is across clubs (holdIdentitiesOf).
func (t *txn) insertPlayerHolds(matchID pgtype.UUID, stored []sqlcgen.SessionPlayer, entryIDs []pgtype.UUID, now pgtype.Timestamptz) error {
	if len(entryIDs) == 0 {
		return nil
	}
	who, err := t.holdIdentitiesOf(entryIDs)
	if err != nil {
		return err
	}
	return t.insertHolds(matchID, entriesByID(stored), entryIDs, who, now)
}

// insertHolds writes the holds of insertPlayerHolds. Each hold keeps who the entry is (holdIdentitiesOf): its account (player_id, the one
// at entry, else the one its club record is linked to now) and its shared entry (shared_entry_id), both unique across all holds, so a
// registered or an unclaimed player is held once. A hold that already exists is left alone by the insert, so the transaction is still
// usable to say why: someone on court at another club is named (D-2026-11-29-02); anything else, such as a hold left in an earlier session of this club, stays the general conflict. It takes the hold locks of those people first
// (lockHolds); outside Auto Queue, a person whose lock another club holds right now and that it may not wait for is playingElsewhere too.
// Either way the command is refused and rolls back, except inside Auto Queue (fillCourts), which undoes only the placement that met
// playingElsewhere and leaves that match waiting.
func (t *txn) insertHolds(matchID pgtype.UUID, byID map[pgtype.UUID]sqlcgen.SessionPlayer, entryIDs []pgtype.UUID, who map[pgtype.UUID]holdIdentity, now pgtype.Timestamptz) error {
	if len(entryIDs) == 0 {
		return nil
	}
	order := holdOrder(entryIDs, who)
	keys := []string{}
	for _, id := range order {
		keys = append(keys, holdKeysOf(who[id])...)
	}
	if busy, err := t.lockHolds(keys); err != nil || busy != "" {
		if err == nil {
			err = t.holdBusy(busy, entryIDs, who, byID)
		}
		return err
	}
	var count int64
	for _, id := range order {
		n, err := t.q.InsertActivePlayerHoldIfFree(t.ctx, sqlcgen.InsertActivePlayerHoldIfFreeParams{
			SessionPlayerID: id, ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchID: matchID,
			PlayerID: who[id].playerID, SharedEntryID: who[id].sharedEntryID, Now: now,
		})
		if err != nil {
			return err
		}
		count += n
	}
	if count == int64(len(entryIDs)) {
		return nil
	}
	elsewhere, err := t.heldElsewhere(entryIDs, who)
	if err != nil {
		return err
	}
	for _, id := range entryIDs {
		e, ok := byID[id]
		if !ok || elsewhere[id] != otherClub {
			continue
		}
		name, err := t.shortName(e)
		if err != nil {
			return err
		}
		return writes.Fail(httpapi.ErrConflict, map[string]string{"playingElsewhere": playingElsewhereError(name)})
	}
	inSession, err := t.heldInSession(entryIDs, who)
	if err != nil {
		return err
	}
	if len(inSession) > 0 {
		return &heldInThisSession{fail: writes.Fail(httpapi.ErrConflict, nil)}
	}
	return writes.Fail(httpapi.ErrConflict, nil)
}

// heldInThisSession is insertHolds' refusal of a person this session already holds under another of its roster entries (the club's
// two records of one person, holdIdentitiesOf). It answers as the general conflict; inside Auto Queue the fill skips the match instead
// (autoPlace), as for a person on court at another club.
type heldInThisSession struct{ fail *writes.Error }

func (e *heldInThisSession) Error() string { return e.fail.Error() }

func (e *heldInThisSession) Unwrap() error { return e.fail }

// heldInSession is which of these roster entries this session holds under another of its entries: the same account or the same
// shared entry (who) on a hold of a different entry. Keyed by entry id.
func (t *txn) heldInSession(entryIDs []pgtype.UUID, who map[pgtype.UUID]holdIdentity) (map[pgtype.UUID]bool, error) {
	players, entries := []pgtype.UUID{}, []pgtype.UUID{}
	for _, id := range entryIDs {
		w := who[id]
		if w.playerID.Valid {
			players = append(players, w.playerID)
		}
		if w.sharedEntryID.Valid {
			entries = append(entries, w.sharedEntryID)
		}
	}
	out := map[pgtype.UUID]bool{}
	if len(players) == 0 && len(entries) == 0 {
		return out, nil
	}
	rows, err := t.q.ListPersonHoldsInSession(t.ctx, sqlcgen.ListPersonHoldsInSessionParams{SessionID: t.sess.ID, PlayerIds: players, SharedEntryIds: entries})
	if err != nil {
		return nil, err
	}
	for _, id := range entryIDs {
		w := who[id]
		for _, h := range rows {
			if h.SessionPlayerID != id && (w.playerID.Valid && h.PlayerID == w.playerID || w.sharedEntryID.Valid && h.SharedEntryID == w.sharedEntryID) {
				out[id] = true
			}
		}
	}
	return out, nil
}

// holdOrder is the order insertHolds writes the holds in: by the first of each entry's hold lock keys (holdKeysOf), ascending, so
// registered players in ascending order of their id's text, then unclaimed players in ascending order of their shared entry's, then
// everyone else (a guest, no key) as given: the order of their hold locks too (lockHolds), which are all taken before the first insert.
// The answer's names keep the lineup's order.
func holdOrder(entryIDs []pgtype.UUID, who map[pgtype.UUID]holdIdentity) []pgtype.UUID {
	first := func(id pgtype.UUID) string {
		if keys := holdKeysOf(who[id]); len(keys) > 0 {
			return keys[0]
		}
		return ""
	}
	ordered := slices.Clone(entryIDs)
	slices.SortStableFunc(ordered, func(a, b pgtype.UUID) int {
		ka, kb := first(a), first(b)
		switch {
		case ka != "" && kb != "":
			return strings.Compare(ka, kb)
		case ka != "":
			return -1
		case kb != "":
			return 1
		}
		return 0
	})
	return ordered
}

// One writer of a person's match hold at a time (D-2026-11-29-02). A hold insert waits on any uncommitted insert or delete of a hold with
// the same Player or the same shared entry, and Auto Queue places several matches in one transaction, so two clubs' fills sharing two
// players in crossed order would each hold one and wait on the other: a deadlock. So every insert and delete of a hold first takes the
// hold lock of each key the hold has (holdKeysOf, a key space of its own): the Player's (LockPlayerHold, "player-hold:<id>") and the
// unclaimed player's shared entry's (LockSharedEntryHold, "shared-entry-hold:<id>"), held to the commit. A registered player who claimed
// a shared entry has both, so they meet the entry's key that their holds from before the claim have. A transaction holding a hold's keys
// is the only one with an uncommitted change to a hold that can conflict with it, so an insert never waits on another Go transaction's
// hold. (The TypeScript writers in packages/db do not take these locks.)
//
// The order rule: every hold lock, of both kinds, sorts in one order by its key's text. A transaction waits for a hold lock only when its
// key sorts above every hold lock it already holds; otherwise it tries it without waiting (TryLockPlayerHold, TryLockSharedEntryHold).
// So no two transactions can wait on each other for hold locks. A lock that is busy and may not be waited for is answered like this:
//   - Outside Auto Queue: another club is placing or releasing that person right now. A placement answers playingElsewhere, a delete
//     (which in practice takes its locks first) a general conflict. Swap with the queue takes both matches' locks in one call.
//   - In Auto Queue (fillCourts) when the lock sorts above every hold lock the command held before the fill: fillRelock. The fill
//     undoes all its placements, which releases the hold locks they took, takes that lock and the others it needs first (waiting, in
//     order), and places again. In this case the fill skips the match only when its player is really on court elsewhere.
//   - In Auto Queue when the lock sorts at or below a hold lock the command took before the fill (Send back, Team wins or Invalid
//     release the finished match's holds first): holdLocksNeeded. The whole command runs again with those locks taken right after
//     the session row (lockedSessionAfter). On its last run (maxPlayerLockRounds) the match is skipped as playingElsewhere instead.

// holdLocks are the hold locks a transaction holds (their keys) and the highest key, and what a busy lock answers in a fill.
type holdLocks struct {
	held map[string]bool
	top  string
	// fill is set while Auto Queue fills courts; floor is top as the fill began.
	fill  bool
	floor string
	// rerun is whether the command can run again with more hold locks taken first (holdLocksNeeded).
	rerun bool
}

// snapshot is a copy to restore after a rollback to a savepoint, which also releases the locks taken since.
func (h holdLocks) snapshot() holdLocks {
	h.held = maps.Clone(h.held)
	return h
}

// keys are the keys of the hold locks held.
func (h holdLocks) keys() []string {
	return slices.Collect(maps.Keys(h.held))
}

// fillRelock is the internal refusal of an Auto Queue fill that needs this hold lock while another transaction holds it, and may not
// wait for it (it holds a higher hold lock of its own). fillCourts starts the fill again with the lock taken first.
type fillRelock struct{ key string }

func (e *fillRelock) Error() string {
	return "queuewrites: the fill needs the hold lock " + e.key
}

// holdLocksNeeded is the internal refusal of a command whose fill needs a hold lock that sorts below one the command took before the
// fill. lockedSessionAfter runs the command again with all of these taken right after the session row. Never an answer by itself.
type holdLocksNeeded struct{ keys []string }

func (e *holdLocksNeeded) Error() string {
	return "queuewrites: the command needs hold locks taken first"
}

// lockHoldKey takes the hold lock of one key, waiting; tryLockHoldKey tries it without waiting.
func (t *txn) lockHoldKey(key string) error {
	if id, ok := strings.CutPrefix(key, sharedEntryHoldPrefix); ok {
		return t.q.LockSharedEntryHold(t.ctx, id)
	}
	return t.q.LockPlayerHold(t.ctx, strings.TrimPrefix(key, playerHoldPrefix))
}

func (t *txn) tryLockHoldKey(key string) (bool, error) {
	if id, ok := strings.CutPrefix(key, sharedEntryHoldPrefix); ok {
		return t.q.TryLockSharedEntryHold(t.ctx, id)
	}
	return t.q.TryLockPlayerHold(t.ctx, strings.TrimPrefix(key, playerHoldPrefix))
}

// lockHolds takes these hold locks (holdKeysOf; a guest has none) in ascending order of their keys, each once. It answers the first
// key whose lock another transaction holds, if any (empty is none); the locks taken before it are kept. In a fill it answers fillRelock
// or holdLocksNeeded instead, as above.
func (t *txn) lockHolds(keys []string) (string, error) {
	want := map[string]bool{}
	for _, key := range keys {
		if key != "" && !t.holds.held[key] {
			want[key] = true
		}
	}
	for _, key := range slices.Sorted(maps.Keys(want)) {
		got := true
		var err error
		if key > t.holds.top {
			err = t.lockHoldKey(key)
		} else {
			got, err = t.tryLockHoldKey(key)
		}
		if err != nil {
			return "", err
		}
		if !got {
			switch {
			case t.holds.fill && key > t.holds.floor:
				return "", &fillRelock{key: key}
			case t.holds.fill && t.holds.rerun:
				return "", &holdLocksNeeded{keys: append(t.holds.keys(), key)}
			case t.holds.fill:
				// The last run: the match is left waiting instead (telemetry only).
				t.signals.missedHoldLock()
			}
			return key, nil
		}
		if t.holds.held == nil {
			t.holds.held = map[string]bool{}
		}
		t.holds.held[key] = true
		t.holds.top = max(t.holds.top, key)
	}
	return "", nil
}

// matchHoldKeys are the hold locks of every stored hold of these matches (heldKeysOf).
func (t *txn) matchHoldKeys(matchIDs ...pgtype.UUID) ([]string, error) {
	var keys []string
	for _, id := range matchIDs {
		held, err := t.q.ListActivePlayerHolds(t.ctx, id)
		if err != nil {
			return nil, err
		}
		for _, h := range held {
			keys = append(keys, heldKeysOf(h)...)
		}
	}
	return keys, nil
}

// lockMatchHolds takes the hold locks of every hold of these matches, before they are deleted.
func (t *txn) lockMatchHolds(matchIDs ...pgtype.UUID) error {
	keys, err := t.matchHoldKeys(matchIDs...)
	if err != nil {
		return err
	}
	busy, err := t.lockHolds(keys)
	if err == nil && busy != "" {
		err = writes.Fail(httpapi.ErrConflict, nil)
	}
	return err
}

// holdBusy is the refusal when lockHolds found busy's lock taken: playingElsewhere for one of the entries being placed whose hold has
// that key, else the general conflict.
func (t *txn) holdBusy(busy string, placing []pgtype.UUID, who map[pgtype.UUID]holdIdentity, byID map[pgtype.UUID]sqlcgen.SessionPlayer) error {
	for _, id := range placing {
		e, ok := byID[id]
		if !ok || !slices.Contains(holdKeysOf(who[id]), busy) {
			continue
		}
		name, err := t.shortName(e)
		if err != nil {
			return err
		}
		return writes.Fail(httpapi.ErrConflict, map[string]string{"playingElsewhere": playingElsewhereError(name)})
	}
	return writes.Fail(httpapi.ErrConflict, nil)
}

// entriesByID is the roster by entry id.
func entriesByID(stored []sqlcgen.SessionPlayer) map[pgtype.UUID]sqlcgen.SessionPlayer {
	byID := make(map[pgtype.UUID]sqlcgen.SessionPlayer, len(stored))
	for _, e := range stored {
		byID[e.ID] = e
	}
	return byID
}

// heldElsewhere is heldElsewhere: which of these roster entries a match of another session holds now, by the entry's account or by its
// shared entry (who), and whether that session is another club's (otherClub) or this club's (ownClub); another club's wins. An entry
// with neither (a guest, a club-only record) is never looked up. Keyed by entry id.
func (t *txn) heldElsewhere(entryIDs []pgtype.UUID, who map[pgtype.UUID]holdIdentity) (map[pgtype.UUID]string, error) {
	players, entries := []pgtype.UUID{}, []pgtype.UUID{}
	for _, id := range entryIDs {
		w := who[id]
		if w.playerID.Valid {
			players = append(players, w.playerID)
		}
		if w.sharedEntryID.Valid {
			entries = append(entries, w.sharedEntryID)
		}
	}
	out := map[pgtype.UUID]string{}
	if len(players) == 0 && len(entries) == 0 {
		return out, nil
	}
	rows, err := t.q.ListPlayerHoldsElsewhere(t.ctx, sqlcgen.ListPlayerHoldsElsewhereParams{PlayerIds: players, SharedEntryIds: entries, SessionID: t.sess.ID})
	if err != nil {
		return nil, err
	}
	byPlayer, byEntry := map[pgtype.UUID]string{}, map[pgtype.UUID]string{}
	for _, h := range rows {
		where := ownClub
		if h.ClubID != t.sess.ClubID {
			where = otherClub
		}
		if h.PlayerID.Valid {
			byPlayer[h.PlayerID] = strongerHold(byPlayer[h.PlayerID], where)
		}
		if h.SharedEntryID.Valid {
			byEntry[h.SharedEntryID] = strongerHold(byEntry[h.SharedEntryID], where)
		}
	}
	for _, id := range entryIDs {
		w, where := who[id], ""
		if w.playerID.Valid {
			where = strongerHold(where, byPlayer[w.playerID])
		}
		if w.sharedEntryID.Valid {
			where = strongerHold(where, byEntry[w.sharedEntryID])
		}
		if where != "" {
			out[id] = where
		}
	}
	return out, nil
}

// strongerHold is the hold that says more: another club's, then this club's, then none.
func strongerHold(a, b string) string {
	if a == otherClub || b == otherClub {
		return otherClub
	}
	if a == ownClub || b == ownClub {
		return ownClub
	}
	return ""
}
