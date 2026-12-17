import { describe, expect, it } from 'vitest'
import { readMockState } from '../mock/store'
import {
  earlierHolds,
  heldJoinFields,
  heldJoinMessage,
  otherSessionOf,
  otherSessionWarning,
  type PlayerHoldCandidate,
  playerHolds,
} from './oneSession.rules'
import { playerHoldsInStore } from './playerHolds'

const at = (hour: number) => Date.UTC(2026, 11, 15, hour)
const NOW = at(8)
/** Tonight's session, 18:00 to 21:00. */
const target = { exceptSessionId: 'tonight', startAt: at(18), endAt: at(21) }
const hold = (over: Partial<PlayerHoldCandidate> = {}): PlayerHoldCandidate => ({
  kind: 'roster',
  since: at(1),
  sessionId: 'other',
  sessionTitle: 'Other session',
  state: 'prepared',
  scheduledStartAt: at(19),
  scheduledEndAt: at(22),
  clubId: 'club-b',
  clubName: 'Club B',
  ...over,
})
const held = (over: Partial<PlayerHoldCandidate> = {}, now = NOW) =>
  playerHolds([hold(over)], target, now).length === 1

describe('one session at a time', () => {
  it('holds when the planned times intersect', () => {
    expect(held()).toBe(true)
    expect(held({ scheduledStartAt: at(17), scheduledEndAt: at(23) })).toBe(true)
    expect(held({ scheduledStartAt: at(19), scheduledEndAt: at(20) })).toBe(true)
  })
  it('lets touching ends through', () => {
    expect(held({ scheduledStartAt: at(15), scheduledEndAt: at(18) })).toBe(false)
    expect(held({ scheduledStartAt: at(21), scheduledEndAt: at(23) })).toBe(false)
  })
  it('counts every kind of hold, and only unfinished sessions', () => {
    for (const kind of ['roster', 'waitlist', 'request'] as const) expect(held({ kind })).toBe(true)
    for (const state of ['prepared', 'active', 'finalizing'] as const)
      expect(held({ state })).toBe(true)
    for (const state of ['completed', 'invalid', 'cancelled'] as const)
      expect(held({ state })).toBe(false)
  })
  it('lets go once the other session is past its planned end', () => {
    expect(held({ state: 'active' }, at(22) - 1)).toBe(true)
    expect(held({ state: 'active' }, at(22))).toBe(false)
  })
  it('never counts the session being joined', () => {
    expect(held({ sessionId: 'tonight' })).toBe(false)
  })
  it('keeps one hold per session, the strongest place with the earliest time, earliest first', () => {
    const holds = playerHolds(
      [
        hold({ sessionId: 'late', since: at(5) }),
        hold({ kind: 'request', since: at(2) }),
        hold({ kind: 'waitlist', since: at(3) }),
      ],
      target,
      NOW,
    )
    expect(holds.map((h) => [h.sessionId, h.kind, h.since])).toEqual([
      ['other', 'waitlist', at(2)],
      ['late', 'roster', at(5)],
    ])
  })
  it('lets the earliest request hold: only an earlier hold counts against it', () => {
    const holds = playerHolds([hold({ since: at(3) })], target, NOW)
    expect(earlierHolds(holds, at(4))).toHaveLength(1)
    expect(earlierHolds(holds, at(3))).toHaveLength(0)
    expect(earlierHolds(holds, at(2))).toHaveLength(0)
    expect(earlierHolds(holds, null)).toHaveLength(1)
  })
  it('words the player’s own refusal by the earliest hold, with the club’s name', () => {
    const message = (...candidates: PlayerHoldCandidate[]) => {
      const [first] = playerHolds(candidates, target, NOW)
      return first && heldJoinMessage(first)
    }
    const asked = hold({ kind: 'request', since: at(2) })
    const placed = hold({ sessionId: 'third', clubName: 'Club C', since: at(3) })
    expect(message(asked)).toBe(
      "You already asked to join Club B's session at this time. Cancel that request to join this one.",
    )
    expect(message(placed)).toBe(
      "You're already in Club C's session at this time. Leave that session to join this one.",
    )
    expect(message(hold({ kind: 'waitlist' }))).toBe(
      "You're on the waitlist for Club B's session at this time. Leave that waitlist to join this one.",
    )
    expect(message(placed, asked)).toBe(message(asked))
    expect(message(placed, { ...asked, since: at(4) })).toBe(message(placed))
  })
  it('sends the other session’s link only when it has a page', () => {
    const text = heldJoinMessage(hold())
    expect(heldJoinFields(hold(), 'club-b-night')).toEqual({
      heldJoin: text,
      heldJoinSlug: 'club-b-night',
    })
    expect(heldJoinFields(hold(), null)).toEqual({ heldJoin: text })
  })
  it('tells a Queue Master only whose session it is', () => {
    expect(otherSessionOf([], 'club-a')).toBeNull()
    expect(otherSessionOf([{ clubId: 'club-b' }], 'club-a')).toBe('other_club')
    expect(otherSessionOf([{ clubId: 'club-a' }], 'club-a')).toBe('own_club')
    expect(otherSessionOf([{ clubId: 'club-a' }, { clubId: 'club-b' }], 'club-a')).toBe(
      'other_club',
    )
    expect(otherSessionWarning('Nina Ocampo', 'other_club')).toBe(
      "Nina Ocampo is already in another club's session at this time.",
    )
    expect(otherSessionWarning('Nina Ocampo', 'own_club')).toBe(
      'Nina Ocampo is already in another of your sessions at this time.',
    )
  })
})

describe('the mock store’s holds', () => {
  const state = () => readMockState()
  const tonight = () => {
    const session = state().sessions.find((s) => s.id === 's-tonight')
    if (!session) throw new Error('Session fixture missing')
    return {
      exceptSessionId: session.id,
      startAt: session.scheduledStartAt,
      endAt: session.scheduledEndAt,
    }
  }
  it('finds an unclaimed player another club saved under the same RTR ID', () => {
    const target = tonight()
    const holds = playerHoldsInStore(state(), 'player-nina-ocampo', target, target.startAt)
    expect(holds).toHaveLength(1)
    expect(holds[0]?.kind).toBe('roster')
  })
  it('never holds a guest', () => {
    const target = tonight()
    expect(playerHoldsInStore(state(), null, target, target.startAt)).toEqual([])
  })
})
