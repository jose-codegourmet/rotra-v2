package publicreads

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
	httpapi "github.com/jose-codegourmet/rotra-v2/apps/api/internal/http"
)

// rankDTO is PlayerRank on the wire: the stored projection exactly as written. Nothing is calculated, and
// position is always null (ordering belongs to the leaderboard read).
type rankDTO struct {
	PlayerID      string         `json:"playerId"`
	FullName      string         `json:"fullName"`
	Nickname      *string        `json:"nickname"`
	LevelIndex    *int16         `json:"levelIndex"`
	State         string         `json:"state"`
	UpdatePending *pendingUpdate `json:"updatePending"`
	Position      *int           `json:"position"`
	RecentCount   int32          `json:"recentCount"`
	OlderCount    int64          `json:"olderCount"`
}

type pendingUpdate struct {
	SessionTitle string `json:"sessionTitle"`
	ClubName     string `json:"clubName"`
	FinishedAt   string `json:"finishedAt"`
}

// rank answers GET /api/players/{playerId}/rank: { rank }, null when the id names no player with an RTR ID.
// Only a row written by an approved algorithm is read (the gate of #247, B-54); without one, or for a player still
// masked for this viewer (./masking.go), it is "no rank yet": provisional, no level, no counts, and the masked name
// only for a masked player. A profile with no stored rank row is "no rank yet" too, not "not found". The rank carries the
// player's name, so a viewer who may not open the profile is refused first (requireProfileAccess, D-2026-12-15-01):
// 403 for an always-private player and any caller but the player, a visitor included; 401 for a visitor and a private
// or unclaimed player (owner, December 21, 2026, amending B-63 for this read).
func (p *players) rank(w http.ResponseWriter, r *http.Request) {
	id, ok := uuidParam(r)
	if !ok {
		httpapi.WriteJSON(w, http.StatusOK, rankBody{}, httpapi.Private)
		return
	}
	v := viewerOf(r)
	var body rankBody
	err := readTx(r.Context(), p.pool, func(q *sqlcgen.Queries) (err error) {
		if err := requireProfileAccess(r.Context(), q, id, v); err != nil {
			return err
		}
		body.Rank, err = readRank(r.Context(), q, id, v, p.approved)
		return err
	})
	if p.refused(w, err) {
		return
	}
	if err != nil {
		p.fail(w, r, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, body, httpapi.Private)
}

// requireProfileAccess is requireProfileAccess in packages/db/src/player/profile.ts: the profile's audience check in
// its refuse mode, for any players row (with or without an RTR ID). The player themself passes, and so does an
// unclaimed player saved by exactly one club. An always-private player is refused (errProfileForbidden, 403) for every
// other caller, a visitor included. A visitor is refused (errProfileSignIn, 401) for an unclaimed player or a private
// one. An id with no players row passes: the read answers for it.
func requireProfileAccess(ctx context.Context, q *sqlcgen.Queries, id pgtype.UUID, v viewerRef) error {
	if v.ok && v.id == id {
		return nil
	}
	row, err := q.GetProfileAccess(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("reading profile access: %w", err)
	}
	unclaimed := row.ProfileState == sqlcgen.PlayerProfileStateUnclaimed
	if unclaimed && row.SaverCount == 1 {
		return nil
	}
	if row.ProfileVisibility == sqlcgen.ProfileVisibilityAlwaysPrivate {
		return errProfileForbidden
	}
	if !v.ok && (unclaimed || row.ProfileVisibility == sqlcgen.ProfileVisibilityPrivate) {
		return errProfileSignIn
	}
	return nil
}

// readRank is readPlayerRank: nil when no player with an RTR ID has this id.
func readRank(ctx context.Context, q *sqlcgen.Queries, id pgtype.UUID, v viewerRef, approved []string) (*rankDTO, error) {
	row, err := q.GetPlayerRank(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil // no player, or no RTR ID
	}
	if err != nil {
		return nil, fmt.Errorf("reading rank: %w", err)
	}
	masked := isMasked(row.ProfileVisibility, v, id)
	dto := &rankDTO{PlayerID: id.String(), FullName: row.FullName, Nickname: textPtr(row.Nickname), State: "provisional"}
	if masked {
		dto.FullName, dto.Nickname = maskPublicName(row.FullName), nil
	}
	if !row.HasRank || masked || !slices.Contains(approved, row.AlgorithmVersion) {
		return dto, nil
	}
	dto.State = string(row.State.RankState)
	if row.DisplayOrder.Valid {
		dto.LevelIndex = &row.DisplayOrder.Int16
	}
	dto.RecentCount = row.RecentStandardMatchCount.Int32
	// rankedFacts: counted facts of ranked sessions only (Record games off is not ranked, D-2026-11-20-02).
	counted, err := q.CountPlayerRankedFacts(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("counting facts: %w", err)
	}
	dto.OlderCount = max(0, counted-int64(dto.RecentCount))
	dto.UpdatePending, err = pendingRankUpdate(ctx, q, id)
	return dto, err
}

type rankBody struct {
	Rank *rankDTO `json:"rank"`
}

// pendingRankUpdate names the latest session of the player whose rank job has not finished. A job with no
// session behind it (ageing, attribution, assessment) is not reported.
func pendingRankUpdate(ctx context.Context, q *sqlcgen.Queries, id pgtype.UUID) (*pendingUpdate, error) {
	s, err := q.GetPendingRankSession(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading pending rank update: %w", err)
	}
	finished := ""
	if s.FinalizedAt.Valid {
		finished = httpapi.ToIso(s.FinalizedAt.Time)
	}
	return &pendingUpdate{SessionTitle: s.Title, ClubName: s.ClubName, FinishedAt: finished}, nil
}
