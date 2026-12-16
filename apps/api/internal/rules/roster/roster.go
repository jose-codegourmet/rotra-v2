// Package roster holds the shared (bucket 1) roster rules: who is in an unfinished match, and how many
// slots a session has and has left. Pure functions: no database, HTTP, clock or randomness.
package roster

import (
	"slices"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/rules/model"
)

// InUnfinishedMatch: Move to waitlist is refused while the player is in any waiting, On court or
// Playing match. A removed waiting draft no longer counts.
func InUnfinishedMatch(rosterID string, matches []model.Match) bool {
	for _, m := range matches {
		unfinished := m.State == model.StateWaiting || m.State == model.StateOnCourt || m.State == model.StateActive
		if unfinished && (slices.Contains(m.TeamA, rosterID) || slices.Contains(m.TeamB, rosterID)) {
			return true
		}
	}
	return false
}

// SlotCapacity is the slots a session offers: courts times players per court.
func SlotCapacity(courts, playersPerCourt int64) int64 { return courts * playersPerCourt }

// OpenSlots is the slots still free; never negative.
func OpenSlots(capacity, rosterCount int64) int64 { return max(0, capacity-rosterCount) }

// OrdinaryOpenSlots (D-2026-12-03-01, #1216) is the slots a join request, a member join, Fill open slots, a host or a
// transfer may take: capacity − roster − the unassigned reserved slots, never below 0. Reserved slots are the Queue
// Master's alone (Use a reserved slot, Give a reserved slot).
func OrdinaryOpenSlots(capacity, rosterCount, reservedSlots int64) int64 {
	return max(0, capacity-rosterCount-reservedSlots)
}

// RankedMinPlayers and RankedMinCourts are what a ranked session needs at Finish (D-2026-12-14-02).
const (
	RankedMinPlayers = 16
	RankedMinCourts  = 2
)

// RankedAtFinish (D-2026-12-14-02): a Record games session stays ranked only with at least 2 courts (live, not
// removed) and at least 16 counted players when it finishes. Otherwise Session done turns Record games off before the
// player records are written, so it finishes Not ranked.
func RankedAtFinish(courts, players int64) bool {
	return courts >= RankedMinCourts && players >= RankedMinPlayers
}
