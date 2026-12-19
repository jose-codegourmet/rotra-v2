package queuewrites

import (
	"context"
	"errors"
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
	for _, h := range held {
		have[h.SessionPlayerID] = true
		if !lineup[h.SessionPlayerID] {
			stale = append(stale, h.SessionPlayerID)
		}
	}
	if len(stale) > 0 {
		if err := t.q.DeleteActivePlayerHolds(t.ctx, sqlcgen.DeleteActivePlayerHoldsParams{MatchID: matchID, SessionPlayerIds: stale}); err != nil {
			return err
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
	return t.insertPlayerHolds(matchID, stored, missing, now)
}

// insertPlayerHolds is insertPlayerHolds: one hold per roster entry. A hold that already exists is left alone by the insert, so the
// transaction is still usable to say why: someone on court at another club is named (D-2026-11-29-02); anything else, such as a hold left
// in an earlier session of this club, stays the general conflict. Either way the command is refused and rolls back, except inside Auto
// Queue (fillCourts), which undoes only the placement that met playingElsewhere and leaves that match waiting.
func (t *txn) insertPlayerHolds(matchID pgtype.UUID, stored []sqlcgen.SessionPlayer, entryIDs []pgtype.UUID, now pgtype.Timestamptz) error {
	if len(entryIDs) == 0 {
		return nil
	}
	byID := map[pgtype.UUID]sqlcgen.SessionPlayer{}
	for _, e := range stored {
		byID[e.ID] = e
	}
	var count int64
	for _, id := range holdOrder(entryIDs, byID) {
		n, err := t.q.InsertActivePlayerHoldIfFree(t.ctx, sqlcgen.InsertActivePlayerHoldIfFreeParams{
			SessionPlayerID: id, ClubID: t.sess.ClubID, SessionID: t.sess.ID, MatchID: matchID, PlayerID: byID[id].PlayerIDAtEntry, Now: now,
		})
		if err != nil {
			return err
		}
		count += n
	}
	if count == int64(len(entryIDs)) {
		return nil
	}
	players := make([]pgtype.UUID, 0, len(entryIDs))
	for _, id := range entryIDs {
		players = append(players, byID[id].PlayerIDAtEntry)
	}
	elsewhere, err := t.heldElsewhere(players)
	if err != nil {
		return err
	}
	for _, id := range entryIDs {
		e, ok := byID[id]
		if !ok || !e.PlayerIDAtEntry.Valid || elsewhere[e.PlayerIDAtEntry] != otherClub {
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

// holdOrder is the order insertPlayerHolds writes the holds in: registered players in ascending order of their id's text, then
// everyone else (no account) as given. A hold another transaction has written and not committed makes the insert wait, so two clubs
// placing matches that share two players in opposite lineup orders would each hold one and wait on the other (a deadlock, which
// Postgres breaks by aborting one: a server error). In one order, the second waits holding neither, then finds the player held
// (playingElsewhere). This orders the holds of one placement; a command that places several matches (Auto Queue) writes each
// placement's holds in turn. The answer's names keep the lineup's order.
func holdOrder(entryIDs []pgtype.UUID, byID map[pgtype.UUID]sqlcgen.SessionPlayer) []pgtype.UUID {
	ordered := slices.Clone(entryIDs)
	slices.SortStableFunc(ordered, func(a, b pgtype.UUID) int {
		pa, pb := byID[a].PlayerIDAtEntry, byID[b].PlayerIDAtEntry
		switch {
		case pa.Valid && pb.Valid:
			return strings.Compare(pa.String(), pb.String())
		case pa.Valid:
			return -1
		case pb.Valid:
			return 1
		}
		return 0
	})
	return ordered
}

// heldElsewhere is heldElsewhere: which of these players a match of another session holds now, and whether that session is another
// club's (otherClub) or this club's (ownClub). A player with no account is never looked up.
func (t *txn) heldElsewhere(players []pgtype.UUID) (map[pgtype.UUID]string, error) {
	known := []pgtype.UUID{}
	for _, p := range players {
		if p.Valid {
			known = append(known, p)
		}
	}
	out := map[pgtype.UUID]string{}
	if len(known) == 0 {
		return out, nil
	}
	rows, err := t.q.ListPlayerHoldsElsewhere(t.ctx, sqlcgen.ListPlayerHoldsElsewhereParams{PlayerIds: known, SessionID: t.sess.ID})
	if err != nil {
		return nil, err
	}
	for _, h := range rows {
		if h.ClubID == t.sess.ClubID {
			out[h.PlayerID] = ownClub
		} else {
			out[h.PlayerID] = otherClub
		}
	}
	return out, nil
}
