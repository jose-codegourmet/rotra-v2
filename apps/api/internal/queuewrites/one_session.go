package queuewrites

import (
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jose-codegourmet/rotra-v2/apps/api/internal/db/sqlcgen"
)

// One session at a time (D-2026-11-29-02, #1222, #1223): a player is in one session at a time, across all clubs. This file ports
// packages/data/src/session-roster/oneSession.rules.ts (what holds a player, which planned times overlap, the texts) and
// playerHoldsIn of packages/db/src/queue/player-holds.ts. The rules have no shared rule cases, so their Go copy lives here, beside
// the code that needs it.
//
//   - A roster place, a waitlist place and a pending join request all hold the player. A no show or a released place doesn't.
//   - Only an unfinished session holds, and never past its planned end. Touching ends don't overlap.
//   - A guest has no identity across clubs, so a guest is never held.
//   - The earliest request holds: compare since (earlierHolds).

// holdingStates are the session states that hold their players: not completed, invalid or cancelled.
var holdingStates = []string{"prepared", "active", "finalizing"}

// kindOrder ranks the kinds of hold: the strongest place of a session is kept.
var kindOrder = map[string]int{"roster": 0, "waitlist": 1, "request": 2}

// playerHold is PlayerHold: one place or request of the player in another session that counts now. Times are epoch milliseconds.
// It names the other club and session: for the player's own answers only, never a Queue Master's.
type playerHold struct {
	kind             string
	since            int64
	sessionID        string
	sessionTitle     string
	scheduledStartAt int64
	scheduledEndAt   int64
	clubID           string
	clubName         string
}

// holdCandidate is PlayerHoldCandidate: a hold before the rule looks at it.
type holdCandidate struct {
	playerHold
	state string
}

// holdTarget is HoldTarget: the session being joined, its planned times and its id so it never counts against itself.
type holdTarget struct {
	exceptSessionID string
	startAt, endAt  int64
}

// holdTargetOf is holdTargetOf: the target of a session being joined.
func holdTargetOf(sess sqlcgen.LockQueueSessionRow) holdTarget {
	return holdTarget{exceptSessionID: sess.ID.String(), startAt: millis(sess.ScheduledStartAt), endAt: millis(sess.ScheduledEndAt)}
}

// millis is a stored instant as JavaScript's getTime(): whole milliseconds.
func millis(at pgtype.Timestamptz) int64 { return at.Time.Truncate(time.Millisecond).UnixMilli() }

// plannedTimesOverlap is plannedTimesOverlap: planned times intersect. Touching ends don't.
func plannedTimesOverlap(aStart, aEnd, bStart, bEnd int64) bool {
	return aStart < bEnd && bStart < aEnd
}

// playerHolds is playerHolds: the holds that overlap the target's planned times, earliest first, one per session (the strongest
// place, with the earliest time).
func playerHolds(candidates []holdCandidate, target holdTarget, now int64) []playerHold {
	bySession := map[string]playerHold{}
	var order []string
	for _, c := range candidates {
		hold := c.playerHold
		if hold.sessionID == target.exceptSessionID || !slices.Contains(holdingStates, c.state) {
			continue
		}
		if hold.scheduledEndAt <= now {
			continue
		}
		if !plannedTimesOverlap(hold.scheduledStartAt, hold.scheduledEndAt, target.startAt, target.endAt) {
			continue
		}
		known, ok := bySession[hold.sessionID]
		strongest := hold
		if ok && kindOrder[known.kind] <= kindOrder[hold.kind] {
			strongest = known
		}
		since := hold.since
		if ok {
			since = min(known.since, hold.since)
		} else {
			order = append(order, hold.sessionID)
		}
		strongest.since = since
		bySession[hold.sessionID] = strongest
	}
	holds := make([]playerHold, 0, len(order))
	for _, id := range order {
		holds = append(holds, bySession[id])
	}
	slices.SortStableFunc(holds, func(a, b playerHold) int {
		if a.since != b.since {
			if a.since < b.since {
				return -1
			}
			return 1
		}
		return strings.Compare(a.sessionID, b.sessionID)
	})
	return holds
}

// earlierHolds is earlierHolds: the holds that began before since, the only ones that hold back an earlier-asked request. A nil
// since keeps them all.
func earlierHolds(holds []playerHold, since *int64) []playerHold {
	if since == nil {
		return holds
	}
	out := []playerHold{}
	for _, h := range holds {
		if h.since < *since {
			out = append(out, h)
		}
	}
	return out
}

// Other session, as a Queue Master may know it (OtherSession): only whether the hold is at another club or in another of their own
// sessions. Never the club, the session or the kind of hold. Empty is none.
const (
	otherClub = "other_club"
	ownClub   = "own_club"
)

// otherSessionOf is otherSessionOf.
func otherSessionOf(holds []playerHold, clubID string) string {
	if len(holds) == 0 {
		return ""
	}
	for _, h := range holds {
		if h.clubID != clubID {
			return otherClub
		}
	}
	return ownClub
}

// otherSessionWarning is otherSessionWarning: the add's refusal, with Add anyway.
func otherSessionWarning(name, other string) string {
	if other == otherClub {
		return name + " is already in another club's session at this time."
	}
	return name + " is already in another of your sessions at this time."
}

// heldJoinMessage is heldJoinMessage: the Player's own join, declined because another session holds them at this time (#1223).
// Their own data, so the club is named.
func heldJoinMessage(h playerHold) string {
	switch h.kind {
	case "request":
		return "You already asked to join " + h.clubName + "'s session at this time. Cancel that request to join this one."
	case "roster":
		return "You're already in " + h.clubName + "'s session at this time. Leave that session to join this one."
	}
	return "You're on the waitlist for " + h.clubName + "'s session at this time. Leave that waitlist to join this one."
}

// heldJoinFields is heldJoinFields: the decline's error fields, the text and the holding session's public slug for Open that
// session (left out when it has no page).
func heldJoinFields(h playerHold, slug string) map[string]string {
	fields := map[string]string{"heldJoin": heldJoinMessage(h)}
	if slug != "" {
		fields["heldJoinSlug"] = slug
	}
	return fields
}

// playingElsewhereError is playingElsewhereError: the match step, the player is on court at another club.
func playingElsewhereError(name string) string {
	return name + " is playing at another club right now."
}

// holdIdentity is HoldIdentity: who the player is across clubs, their ROTRA account or the shared entry of an unclaimed player. A
// guest has neither and is never held.
type holdIdentity struct{ playerID, sharedEntryID pgtype.UUID }

// identityOfClubPlayer is a ClubPlayer row as a HoldIdentity.
func identityOfClubPlayer(cp sqlcgen.ClubPlayer) holdIdentity {
	return holdIdentity{playerID: cp.PlayerID, sharedEntryID: cp.SharedEntryID}
}

// playerHoldsIn is playerHoldsIn: the player's holds in other unfinished sessions whose planned times overlap the target's, across
// all clubs, earliest first. since is when the player first asked or was added; a confirmed request keeps its own time.
func (t *txn) playerHoldsIn(who holdIdentity, target holdTarget, now time.Time) ([]playerHold, error) {
	if !who.playerID.Valid && !who.sharedEntryID.Valid {
		return []playerHold{}, nil
	}
	rows, err := t.q.ListPlayerHoldCandidates(t.ctx, sqlcgen.ListPlayerHoldCandidatesParams{
		PlayerID: who.playerID, SharedEntryID: who.sharedEntryID,
		StartAt: pgtype.Timestamptz{Time: time.UnixMilli(target.startAt), Valid: true},
		EndAt:   pgtype.Timestamptz{Time: time.UnixMilli(target.endAt), Valid: true},
		Now:     pgtype.Timestamptz{Time: now.Truncate(time.Millisecond), Valid: true},
	})
	if err != nil {
		return nil, err
	}
	candidates := make([]holdCandidate, len(rows))
	for i, r := range rows {
		candidates[i] = holdCandidate{state: r.State, playerHold: playerHold{
			kind: r.Kind, since: millis(r.Since), sessionID: r.SessionID, sessionTitle: r.SessionTitle,
			scheduledStartAt: millis(r.ScheduledStartAt), scheduledEndAt: millis(r.ScheduledEndAt), clubID: r.ClubID, clubName: r.ClubName,
		}}
	}
	return playerHolds(candidates, target, now.Truncate(time.Millisecond).UnixMilli()), nil
}
