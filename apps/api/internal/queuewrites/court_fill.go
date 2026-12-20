package queuewrites

import (
	"errors"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/auth/store"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/courtfill"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/model"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/signedin"
	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/writes"
)

// Auto Queue (packages/db/src/queue/match-control.ts: autoFillCourts, setCourtFillMode, fillOpenedCourts) and the two court-fill routes.
// fillCourts is the one fill every command that can trigger Auto Queue calls: the court-fill routes, Add match, Auto queue, Regenerate,
// Send back, Move, Team wins and Invalid, and the court commands (add a court, open early).

func (s *server) registerCourtFill(rt *signedin.Router) {
	const path = "/api/sessions/{sessionId}/court-fill"
	rt.Handle("PATCH "+path, store.AudienceClub, s.club(s.setCourtFillMode))
	rt.Handle("POST "+path, store.AudienceClub, s.club(s.fillOpenedCourts))
}

// fillOptions are the limits of one fill. Nil OnlyCourtIDs is every court; an empty, non-nil list is none.
type fillOptions struct {
	exceptMatchID  *string
	onlyCourtIDs   []string
	exceptCourtIDs []string
}

// fillCourts is autoFillCourts: when the locked session runs in Auto, each free open court (or only the named ones), in court order,
// gets the next eligible waiting match On court. It never starts a match; each placement is keyed on an operation derived from the
// trigger's, and the queue revision is bumped once when anything was placed. It answers the placed matches.
//
// D-2026-11-29-02: a match with a player (registered or unclaimed) held by another session's match is skipped and stays in the queue, so the command that
// triggered the fill is never refused for it. The pre-check sees the holds already committed; a hold another club is committing at the
// same instant is found only by the insert (insertPlayerHolds' playingElsewhere). So each placement runs under a savepoint: that refusal
// undoes the one placement, the match is left out, and the fill goes on from a fresh read of the session. Every other error refuses
// the command as before.
//
// The whole fill runs under a savepoint of its own too. A placement waits for a hold lock (a Player's or an unclaimed player's shared
// entry's, holdKeysOf) that sorts above every hold lock
// the command holds (lockHolds); one that sorts below a lock an earlier placement of this fill took, and that another transaction
// holds, may not be waited for (fillRelock). Then the fill undoes all its placements, which releases their hold locks, takes the hold
// locks of every player it needs (the one it met and those of the placements it would make now) in order, waiting, and places again
// from a fresh read. The locks it takes first only grow, so this ends. The other transaction either kept that Player (the pre-check or
// the insert finds the hold, and the match is skipped as above) or not (the match goes On court).
func (t *txn) fillCourts(sess sqlcgen.LockQueueSessionRow, operationID string, opts fillOptions) ([]signedin.Match, error) {
	if sess.State != sqlcgen.QueueSessionStateActive || sess.CourtFillMode != sqlcgen.CourtFillModeAuto {
		return []signedin.Match{}, nil
	}
	clock := t.s.at().UnixMilli()
	options := courtfill.FillOptions{ExceptMatchID: opts.exceptMatchID, OnlyCourtIDs: opts.onlyCourtIDs, ExceptCourtIDs: opts.exceptCourtIDs}
	base := t.holds.snapshot()
	defer func() { t.holds.fill, t.holds.floor = base.fill, base.floor }()
	if err := t.q.SavepointAutoFillAll(t.ctx); err != nil {
		return nil, err
	}
	mark := t.signals.mark()
	var first []string
	for {
		t.holds.fill, t.holds.floor = true, base.top
		placed, err := t.fillOnce(sess, operationID, clock, options)
		var relock *fillRelock
		if !errors.As(err, &relock) {
			if err != nil {
				return nil, err
			}
			return placed, t.q.ReleaseSavepointAutoFillAll(t.ctx)
		}
		if err := t.q.RollbackToSavepointAutoFillAll(t.ctx); err != nil {
			return nil, err
		}
		// The rollback released every hold lock the fill took, and undid what the fill noted.
		t.holds = base.snapshot()
		t.signals.restore(mark)
		state, err := t.matchContext()
		if err != nil {
			return nil, err
		}
		placements, err := t.autoFillPlacements(state, clock, options, map[string]bool{}, nil)
		if err != nil {
			return nil, err
		}
		keys, err := t.placementKeys(state, clock, placements)
		if err != nil {
			return nil, err
		}
		first = append(first, relock.key)
		first = append(first, keys...)
		// Only keys above every hold lock held now, so each one waits and none is busy.
		above := []string{}
		for _, key := range first {
			if key > base.top {
				above = append(above, key)
			}
		}
		if busy, err := t.lockHolds(above); err != nil || busy != "" {
			if err == nil {
				err = writes.Fail(httpapi.ErrConflict, nil)
			}
			return nil, err
		}
	}
}

// fillOnce is one run of fillCourts' placements, from a fresh read of the session.
func (t *txn) fillOnce(sess sqlcgen.LockQueueSessionRow, operationID string, clock int64, options courtfill.FillOptions) ([]signedin.Match, error) {
	placed := []signedin.Match{}
	state, err := t.matchContext()
	if err != nil {
		return nil, err
	}
	skipped := map[string]bool{}
	// The matches this run leaves waiting because of another club (telemetry only): kept only if the run is not undone (fillRelock).
	waiting := map[string]bool{}
	placements, err := t.autoFillPlacements(state, clock, options, skipped, waiting)
	if err != nil {
		return nil, err
	}
	if len(placements) == 0 {
		t.signals.addLeftWaiting(waiting)
		return placed, nil
	}
	now := t.stamp()
	for len(placements) > 0 {
		lost := ""
		for _, p := range placements {
			ok, lostElsewhere, err := t.autoPlace(p, state.stored, operationID, now)
			if err != nil {
				return nil, err
			}
			if !ok {
				lost = p.MatchID
				if lostElsewhere {
					waiting[lost] = true
				}
				break
			}
			matchID, err := parseRowID(p.MatchID)
			if err != nil {
				return nil, err
			}
			m, err := t.matchOf(matchID)
			if err != nil {
				return nil, err
			}
			placed = append(placed, m)
		}
		if lost == "" {
			break
		}
		// The race was lost: the match stays waiting, and the rest are chosen again from the session as it is now (the matches
		// placed so far, and the other club's hold, now committed and seen by the pre-check).
		skipped[lost] = true
		if state, err = t.matchContext(); err != nil {
			return nil, err
		}
		if placements, err = t.autoFillPlacements(state, clock, options, skipped, waiting); err != nil {
			return nil, err
		}
	}
	t.signals.addLeftWaiting(waiting)
	if len(placed) == 0 {
		return placed, nil
	}
	if err := t.q.BumpQueueRevision(t.ctx, sqlcgen.BumpQueueRevisionParams{Now: t.stamp(), ID: sess.ID}); err != nil {
		return nil, err
	}
	return placed, nil
}

// placementKeys are the hold locks (holdKeysOf) of the registered and unclaimed players of these placements' matches.
func (t *txn) placementKeys(state matchState, clock int64, placements []courtfill.Placement) ([]string, error) {
	ids := make([]pgtype.UUID, len(state.stored))
	byID := make(map[string]pgtype.UUID, len(state.stored))
	for i, e := range state.stored {
		ids[i] = e.ID
		byID[e.ID.String()] = e.ID
	}
	who, err := t.holdIdentitiesOf(ids)
	if err != nil {
		return nil, err
	}
	matches := map[string]model.Match{}
	for _, m := range state.rules(clock).Matches {
		matches[m.ID] = m
	}
	keys := []string{}
	for _, p := range placements {
		m := matches[p.MatchID]
		for _, id := range slices.Concat(m.TeamA, m.TeamB) {
			if entry, ok := byID[id]; ok {
				keys = append(keys, holdKeysOf(who[entry])...)
			}
		}
	}
	return keys, nil
}

// autoFillPlacements is the shared rule's placements, without any waiting match that has a player held by another session's match
// (D-2026-11-29-02), or held in this session under another of the club's records of them, or that a placement of this fill already lost
// to another club (skipped). When waiting is not nil it gets the matches the rule would have placed but that are left out for a player
// On court at another club (telemetry only; nothing else reads it).
func (t *txn) autoFillPlacements(state matchState, clock int64, options courtfill.FillOptions, skipped, waiting map[string]bool) ([]courtfill.Placement, error) {
	ctx := state.rules(clock)
	placements := courtfill.AutoFillPlacements(ctx, options)
	if len(placements) == 0 {
		return nil, nil
	}
	ids := make([]pgtype.UUID, len(state.stored))
	for i, e := range state.stored {
		ids[i] = e.ID
	}
	who, err := t.holdIdentitiesOf(ids)
	if err != nil {
		return nil, err
	}
	elsewhere, err := t.heldElsewhere(ids, who)
	if err != nil {
		return nil, err
	}
	inSession, err := t.heldInSession(ids, who)
	if err != nil {
		return nil, err
	}
	if len(elsewhere) == 0 && len(inSession) == 0 && len(skipped) == 0 {
		return placements, nil
	}
	away, otherClubs := map[string]bool{}, map[string]bool{}
	for id, where := range elsewhere {
		away[id.String()] = true
		if where == otherClub {
			otherClubs[id.String()] = true
		}
	}
	// The same person On court in this session under another roster entry of the club (heldInThisSession).
	for id := range inSession {
		away[id.String()] = true
	}
	if waiting != nil {
		noteLeftWaiting(ctx, options, skipped, away, otherClubs, waiting)
	}
	matches := []model.Match{}
	for _, m := range ctx.Matches {
		if m.State != "waiting" || !skipped[m.ID] && !slices.ContainsFunc(slices.Concat(m.TeamA, m.TeamB), func(id string) bool { return away[id] }) {
			matches = append(matches, m)
		}
	}
	ctx.Matches = matches
	return courtfill.AutoFillPlacements(ctx, options), nil
}

// noteLeftWaiting adds to waiting each match the rule would place on a free court if the left-out matches were not left out, and that is
// left out for a player On court at another club (otherClubs). It works on a copy of the rule's context, one pass at a time: each pass
// drops the placements that are left out, so a match that would have had a court only after one ahead of it was left out is found too.
// Telemetry only: what the fill places is decided by autoFillPlacements alone.
func noteLeftWaiting(ctx model.Context, options courtfill.FillOptions, skipped, away, otherClubs, waiting map[string]bool) {
	matches := slices.Clone(ctx.Matches)
	for {
		ctx.Matches = matches
		out := map[string]bool{}
		for _, p := range courtfill.AutoFillPlacements(ctx, options) {
			for _, m := range matches {
				if m.ID != p.MatchID {
					continue
				}
				players := slices.Concat(m.TeamA, m.TeamB)
				if slices.ContainsFunc(players, func(id string) bool { return otherClubs[id] }) {
					waiting[m.ID] = true
					out[m.ID] = true
				} else if skipped[m.ID] || slices.ContainsFunc(players, func(id string) bool { return away[id] }) {
					out[m.ID] = true
				}
			}
		}
		if len(out) == 0 {
			return
		}
		matches = slices.DeleteFunc(slices.Clone(matches), func(m model.Match) bool { return out[m.ID] })
	}
}

// autoPlace puts one Auto Queue placement on court under a savepoint. It answers false, with the placement undone, when the match has
// a player another club put on court at the same instant (insertPlayerHolds' playingElsewhere), or one this session already holds under
// another roster entry (heldInThisSession); any other error is the command's,
// including fillRelock (fillCourts starts the fill again) and holdLocksNeeded (the command runs again). It waits for a hold lock only
// as lockHolds allows. elsewhere says whether an undone placement met playingElsewhere (telemetry only).
func (t *txn) autoPlace(p courtfill.Placement, stored []sqlcgen.SessionPlayer, operationID string, now pgtype.Timestamptz) (placed, elsewhere bool, err error) {
	matchID, err := parseRowID(p.MatchID)
	if err != nil {
		return false, false, err
	}
	courtID, err := parseRowID(p.CourtID)
	if err != nil {
		return false, false, err
	}
	op := derivedID(operationID, "auto-fill:"+p.MatchID)
	if err := t.q.SavepointAutoFill(t.ctx); err != nil {
		return false, false, err
	}
	before := t.holds.snapshot()
	err = t.putOnCourt(matchID, stored, []pgtype.UUID{courtID}, op.String(), now)
	var inSession *heldInThisSession
	if elsewhere = playingElsewhere(err); elsewhere || errors.As(err, &inSession) {
		if err := t.q.RollbackToSavepointAutoFill(t.ctx); err != nil {
			return false, false, err
		}
		// The rollback released the hold locks this placement took.
		t.holds = before
		return false, elsewhere, t.q.ReleaseSavepointAutoFill(t.ctx)
	}
	if err != nil {
		return false, false, err
	}
	return true, false, t.q.ReleaseSavepointAutoFill(t.ctx)
}

// playingElsewhere is whether err is insertPlayerHolds' refusal of a player on court at another club, and only that one.
func playingElsewhere(err error) bool {
	var fail *writes.Error
	if !errors.As(err, &fail) || fail.Code != httpapi.ErrConflict {
		return false
	}
	_, ok := fail.Fields["playingElsewhere"]
	return ok
}

// courtFillAnswer is what the two court-fill routes answer inside the match command's result.
type courtFillAnswer struct {
	Mode   string           `json:"mode"`
	Placed []signedin.Match `json:"placed"`
}

// setCourtFillMode is PATCH court-fill: Manual Queue | Auto Queue, any time while the session runs. Turning Auto on fills every free
// open court now, in the same transaction. Setting the mode it already has changes nothing.
func (s *server) setCourtFillMode(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	mode := body.Text("mode")
	if mode != "manual" && mode != "auto" {
		return writes.Result{}, writes.Fail(httpapi.ErrInvalid, map[string]string{"mode": "Choose Manual Queue or Auto Queue."})
	}
	done, err := s.matchCommand(&txnRequest{ctx: r.Context(), club: club, sessionID: r.PathValue("sessionId")}, func(t *txn) (any, error) {
		if string(t.sess.CourtFillMode) == mode {
			return courtFillAnswer{Mode: mode, Placed: []signedin.Match{}}, nil
		}
		if err := t.q.SetCourtFillMode(t.ctx, sqlcgen.SetCourtFillModeParams{CourtFillMode: sqlcgen.CourtFillMode(mode), Now: t.stamp(), ID: t.sess.ID}); err != nil {
			return nil, err
		}
		updated, err := t.reload(t.sess.ID)
		if err != nil {
			return nil, err
		}
		placed, err := t.fillCourts(updated, uuid.NewString(), fillOptions{})
		return courtFillAnswer{Mode: mode, Placed: placed}, err
	})
	return writes.Result{Body: done}, err
}

// fillOpenedCourts is POST court-fill: Auto Queue for courts that reached their planned opening time. Only the named courts, only in
// Auto Queue; ids that are not text are dropped, and a body with no list names no court. The queue revision moves only when a match
// was placed (once, in fillCourts): the console sends this on every load, and a fill that places nothing must not make another
// device's pending command out of date.
func (s *server) fillOpenedCourts(r *http.Request, club pgtype.UUID) (writes.Result, error) {
	body, err := writes.ReadBody(r)
	if err != nil {
		return writes.Result{}, err
	}
	ids := []string{}
	if list, ok := body["courtIds"].([]any); ok {
		for _, v := range list {
			if id, ok := v.(string); ok {
				ids = append(ids, id)
			}
		}
	}
	done, err := s.matchCommandSelfBumping(&txnRequest{ctx: r.Context(), club: club, sessionID: r.PathValue("sessionId")}, func(t *txn) (any, error) {
		placed, err := t.fillCourts(t.sess, uuid.NewString(), fillOptions{onlyCourtIDs: ids})
		return courtFillAnswer{Mode: string(t.sess.CourtFillMode), Placed: placed}, err
	})
	return writes.Result{Body: done}, err
}
