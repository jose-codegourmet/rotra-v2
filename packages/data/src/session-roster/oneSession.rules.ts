import { plannedTimesOverlap } from '../queue-session/queueSession.rules'
import type { QueueSession } from '../queue-session/queueSession.types'

/**
 * A player is in one session at a time, across all clubs (D-2026-11-29-02): the one place that says
 * what holds a player and which planned times overlap. Mock mode reads the store and real mode one
 * query (`playerHoldsIn` in `@rotra/db`); both pass what they found through here.
 *
 * - A roster place, a waitlist place and a pending join request all hold the player. A no show or a
 *   released place doesn't: the callers leave those out.
 * - Only an unfinished session holds, and never past its planned end. Touching ends don't overlap.
 * - A guest has no identity across clubs, so a guest is never held.
 * - The earliest request holds: compare `since` (`earlierHolds`).
 */

/** Session states that hold their players: not completed, invalid or cancelled. */
const HOLDING_STATES: readonly QueueSession['state'][] = ['prepared', 'active', 'finalizing']

export type PlayerHoldKind = 'roster' | 'waitlist' | 'request'

/** One place or request of the player in a session, before the rule looks at it. */
export type PlayerHoldCandidate = {
  kind: PlayerHoldKind
  /** When the hold began: the request's time, or when they were added */
  since: number
  sessionId: string
  sessionTitle: string
  state: QueueSession['state']
  scheduledStartAt: number
  scheduledEndAt: number
  clubId: string
  clubName: string
}

/** A hold that counts now. For the player's own screens: never send one to a Queue Master. */
export type PlayerHold = Omit<PlayerHoldCandidate, 'state'>

/** The session being joined: its planned times, and its id so it never counts against itself. */
export type HoldTarget = { exceptSessionId?: string | null; startAt: number; endAt: number }

const KIND_ORDER: Record<PlayerHoldKind, number> = { roster: 0, waitlist: 1, request: 2 }

/**
 * The player's holds that overlap the target's planned times, earliest first, one per session (the
 * strongest place, with the earliest time).
 */
export function playerHolds(
  candidates: PlayerHoldCandidate[],
  target: HoldTarget,
  now: number,
): PlayerHold[] {
  const bySession = new Map<string, PlayerHold>()
  for (const { state, ...hold } of candidates) {
    if (hold.sessionId === target.exceptSessionId || !HOLDING_STATES.includes(state)) continue
    if (hold.scheduledEndAt <= now) continue
    if (
      !plannedTimesOverlap(
        { start: hold.scheduledStartAt, end: hold.scheduledEndAt },
        { start: target.startAt, end: target.endAt },
      )
    )
      continue
    const known = bySession.get(hold.sessionId)
    const strongest = known && KIND_ORDER[known.kind] <= KIND_ORDER[hold.kind] ? known : hold
    bySession.set(hold.sessionId, {
      ...strongest,
      since: Math.min(known?.since ?? hold.since, hold.since),
    })
  }
  return [...bySession.values()].sort(
    (a, b) => a.since - b.since || a.sessionId.localeCompare(b.sessionId),
  )
}

/** The holds that began before `since`: the only ones that hold back an earlier-asked request. */
export function earlierHolds(holds: PlayerHold[], since: number | null | undefined) {
  return since == null ? holds : holds.filter((hold) => hold.since < since)
}

/**
 * What a Queue Master may know about a hold: only whether it is at another club or in another of
 * their own sessions. Never the club, the session or the kind of hold.
 */
export type OtherSession = 'other_club' | 'own_club'

export function otherSessionOf(
  holds: Pick<PlayerHold, 'clubId'>[],
  clubId: string,
): OtherSession | null {
  if (!holds.length) return null
  return holds.some((hold) => hold.clubId !== clubId) ? 'other_club' : 'own_club'
}

export const OTHER_SESSION_NOTE =
  'You can still add them. They can play at only one club at a time.'

export function otherSessionWarning(name: string, other: OtherSession) {
  return other === 'other_club'
    ? `${name} is already in another club's session at this time.`
    : `${name} is already in another of your sessions at this time.`
}

/**
 * The player's own join, declined because another session holds them at this time (#1223). Their own
 * data, so the club is named. With several holds pass the earliest: `playerHolds` sorts them.
 */
export function heldJoinMessage({ kind, clubName }: Pick<PlayerHold, 'kind' | 'clubName'>) {
  switch (kind) {
    case 'request':
      return `You already asked to join ${clubName}'s session at this time. Cancel that request to join this one.`
    case 'roster':
      return `You're already in ${clubName}'s session at this time. Leave that session to join this one.`
    case 'waitlist':
      return `You're on the waitlist for ${clubName}'s session at this time. Leave that waitlist to join this one.`
  }
}

/**
 * The decline's error fields, the same from the server and the mock: the text to show as it is, and
 * the holding session's public slug for **Open that session** (left out when it has no page).
 */
export const heldJoinFields = (
  hold: Pick<PlayerHold, 'kind' | 'clubName'>,
  slug: string | null | undefined,
): Record<string, string> => ({
  heldJoin: heldJoinMessage(hold),
  ...(slug ? { heldJoinSlug: slug } : {}),
})

/** The match step: the player is on court at another club, so this match can't go on court. */
export const playingElsewhereError = (name: string) =>
  `${name} is playing at another club right now.`
