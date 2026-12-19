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
// D-2026-11-29-02: a match with a player held by another session's match is skipped and stays in the queue, so the command that
// triggered the fill is never refused for it. The pre-check sees the holds already committed; a hold another club is committing at the
// same instant is found only by the insert (insertPlayerHolds' playingElsewhere). So each placement runs under a savepoint: that refusal
// undoes the one placement, the match is left out, and the fill goes on from a fresh read of the session. Every other error refuses
// the command as before.
func (t *txn) fillCourts(sess sqlcgen.LockQueueSessionRow, operationID string, opts fillOptions) ([]signedin.Match, error) {
	placed := []signedin.Match{}
	if sess.State != sqlcgen.QueueSessionStateActive || sess.CourtFillMode != sqlcgen.CourtFillModeAuto {
		return placed, nil
	}
	state, err := t.matchContext()
	if err != nil {
		return nil, err
	}
	clock := t.s.at().UnixMilli()
	options := courtfill.FillOptions{ExceptMatchID: opts.exceptMatchID, OnlyCourtIDs: opts.onlyCourtIDs, ExceptCourtIDs: opts.exceptCourtIDs}
	skipped := map[string]bool{}
	placements, err := t.autoFillPlacements(state, clock, options, skipped)
	if err != nil || len(placements) == 0 {
		return placed, err
	}
	now := t.stamp()
	for len(placements) > 0 {
		lost := ""
		for _, p := range placements {
			ok, err := t.autoPlace(p, state.stored, operationID, now)
			if err != nil {
				return nil, err
			}
			if !ok {
				lost = p.MatchID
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
		if placements, err = t.autoFillPlacements(state, clock, options, skipped); err != nil {
			return nil, err
		}
	}
	if len(placed) == 0 {
		return placed, nil
	}
	if err := t.q.BumpQueueRevision(t.ctx, sqlcgen.BumpQueueRevisionParams{Now: t.stamp(), ID: sess.ID}); err != nil {
		return nil, err
	}
	return placed, nil
}

// autoFillPlacements is the shared rule's placements, without any waiting match that has a player held by another session's match
// (D-2026-11-29-02) or that a placement of this fill already lost to another club (skipped).
func (t *txn) autoFillPlacements(state matchState, clock int64, options courtfill.FillOptions, skipped map[string]bool) ([]courtfill.Placement, error) {
	ctx := state.rules(clock)
	placements := courtfill.AutoFillPlacements(ctx, options)
	if len(placements) == 0 {
		return nil, nil
	}
	players := make([]pgtype.UUID, len(state.stored))
	for i, e := range state.stored {
		players[i] = e.PlayerIDAtEntry
	}
	elsewhere, err := t.heldElsewhere(players)
	if err != nil {
		return nil, err
	}
	if len(elsewhere) == 0 && len(skipped) == 0 {
		return placements, nil
	}
	away := map[string]bool{}
	for _, e := range state.stored {
		if _, held := elsewhere[e.PlayerIDAtEntry]; e.PlayerIDAtEntry.Valid && held {
			away[e.ID.String()] = true
		}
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

// autoPlace puts one Auto Queue placement on court under a savepoint. It answers false, with the placement undone, when the match has
// a player another club put on court at the same instant (insertPlayerHolds' playingElsewhere); any other error is the command's.
func (t *txn) autoPlace(p courtfill.Placement, stored []sqlcgen.SessionPlayer, operationID string, now pgtype.Timestamptz) (bool, error) {
	matchID, err := parseRowID(p.MatchID)
	if err != nil {
		return false, err
	}
	courtID, err := parseRowID(p.CourtID)
	if err != nil {
		return false, err
	}
	op := derivedID(operationID, "auto-fill:"+p.MatchID)
	if err := t.q.SavepointAutoFill(t.ctx); err != nil {
		return false, err
	}
	err = t.putOnCourt(matchID, stored, []pgtype.UUID{courtID}, op.String(), now)
	if playingElsewhere(err) {
		if err := t.q.RollbackToSavepointAutoFill(t.ctx); err != nil {
			return false, err
		}
		return false, t.q.ReleaseSavepointAutoFill(t.ctx)
	}
	if err != nil {
		return false, err
	}
	return true, t.q.ReleaseSavepointAutoFill(t.ctx)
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
