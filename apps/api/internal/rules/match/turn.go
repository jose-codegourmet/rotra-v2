package match

import (
	"slices"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/model"
)

// TurnPlayer is what restedForTurn reads of a roster row (TurnPlayer in matchMaking.rules.ts).
type TurnPlayer struct {
	ID               string           `json:"id"`
	Present          bool             `json:"present"`
	PresentChangedAt *int64           `json:"presentChangedAt"`
	GamesAdjustment  model.Opt[int64] `json:"gamesAdjustment,omitzero"`
	HandicapSpots    []string         `json:"handicapSpots,omitempty"`
}

// TurnSession is what restedForTurn reads of a Queue Session (TurnSession in matchMaking.rules.ts).
type TurnSession struct {
	SessionMode      string `json:"sessionMode"`
	MinimumGames     int64  `json:"minimumGames"`
	StartedAt        *int64 `json:"startedAt"`
	ScheduledStartAt int64  `json:"scheduledStartAt"`
	ScheduledEndAt   int64  `json:"scheduledEndAt"`
}

// TurnInput is the input of restedForTurn. Planned are the drafts this batch already made, in order.
type TurnInput struct {
	Player  TurnPlayer     `json:"player"`
	Matches []model.Match  `json:"matches"`
	Session TurnSession    `json:"session"`
	Planned []model.Lineup `json:"planned,omitempty"`
}

// RestAfter is restAfter: games in a row before Exhaustion, 2 (Hard mode 3), one fewer with a handicap tonight.
func RestAfter(s TurnSession, p TurnPlayer) int {
	n := 2
	if s.SessionMode == "hard" {
		n = 3
	}
	if len(p.HandicapSpots) > 0 {
		n--
	}
	return n
}

// SessionLengthMs is sessionLengthMs: the planned length; an end before the start wraps past midnight.
func SessionLengthMs(s TurnSession) int64 {
	end := s.ScheduledEndAt
	if end <= s.ScheduledStartAt {
		end += 86_400_000
	}
	return end - s.ScheduledStartAt
}

// PresentMsOf is presentMsOf: time Present so far, since the later of the session start (started, else planned) and the
// last presence change; 0 while not Present. The roster keeps no presence history, so a player who left and came back is
// measured from their return only (D-2026-12-03-01, limit).
func PresentMsOf(p TurnPlayer, s TurnSession, now int64) int64 {
	if !p.Present {
		return 0
	}
	from := s.ScheduledStartAt
	if s.StartedAt != nil {
		from = *s.StartedAt
	}
	var changed int64
	if p.PresentChangedAt != nil {
		changed = *p.PresentChangedAt
	}
	return max(0, now-max(from, changed))
}

// BelowFairShare is belowFairShare: games < minimum × time Present ÷ session length, not floored, compared in whole numbers.
func BelowFairShare(games, minimumGames, presentMs, sessionMs int64) bool {
	return sessionMs > 0 && games*sessionMs < minimumGames*presentMs
}

// InProgressCount is inProgressCount: On court or Playing matches with the player in them. They count toward games in a
// row, so the fair-share test counts them as games too (D-2026-12-03-01).
func InProgressCount(id string, matches []model.Match) int {
	n := 0
	for _, m := range matches {
		if (m.State == model.StateOnCourt || m.State == model.StateActive) && slices.Contains(m.AllPlayers(), id) {
			n++
		}
	}
	return n
}

// RestedForTurn is restedForTurn (D-2026-11-25-01 as changed by D-2026-12-03-01): rested unless exhausted (games in a row,
// substituted-in matches included with or without credit, at least RestAfter) and at or above fair share.
func RestedForTurn(in TurnInput, now int64) bool {
	p := in.Player
	streak := StreakOf(p.ID, in.Matches)
	games := GamesPlayed(model.Player{ID: p.ID, GamesAdjustment: p.GamesAdjustment}, in.Matches) + int64(InProgressCount(p.ID, in.Matches)) + int64(QueuedCount(p.ID, in.Matches))
	for _, d := range in.Planned {
		if slices.Contains(lineupPlayers(d), p.ID) {
			streak++
			games++
		} else {
			streak = 0
		}
	}
	if streak < RestAfter(in.Session, p) {
		return true
	}
	return BelowFairShare(games, in.Session.MinimumGames, PresentMsOf(p, in.Session, now), SessionLengthMs(in.Session))
}
