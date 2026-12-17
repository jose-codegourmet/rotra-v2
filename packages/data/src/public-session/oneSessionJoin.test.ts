import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JOSE_PLAYER_ID } from '../fixtures/players'
import { getSessionRequests } from '../match-request/fetchers'
import { setMockLatencyEnabled } from '../mock/latency'
import { mockStore } from '../mock/store'
import { startSession } from '../queue-session/mutations'
import { getSessionCostEstimate } from '../session-cost/fetchers'
import { getSessionPayments } from '../session-payment/fetchers'
import { applyRosterBatch } from '../session-roster/applyRosterBatch'
import {
  addSavedPlayerToSession,
  declineJoinRequest,
  fillOpenSlots,
  removeRosterPlayer,
  stepDownToWaitlist,
  submitJoinRequest,
} from '../session-roster/mutations'
import { heldJoinOf } from '../session-roster/otherSessionCheck'
import { confirmRequest } from '../session-roster/requestDecisions'
import {
  getMyJoinRequest,
  getMyNight,
  getPublicPaymentStatus,
  getPublicSession,
  getSignedInSession,
  sendJoinRequest,
} from './fetchers'
import {
  cancelMyJoinRequest,
  getSessionInviteCode,
  joinAsPlayer,
  moveMeToWaitlist,
  sendDropOutNotice,
} from './playerMutations'

/**
 * D-2026-11-29-02 (#1223) over the other clubs' demo sessions (fixtures/otherClubSession): Jose
 * asked to join Talamban's session, which overlaps IT Park's; Jasper is waitlisted for the demo
 * club's session in five days, which overlaps another of IT Park's.
 */
const ASKED = 'talambanopen'
const OVERLAPPING = 'itparksocial'
const OVERLAPS_VISITORS = 'itparkdoubles'
const JASPER_ID = 'a22725ed-0ae7-5f29-9ca8-edf1c775b833'
const jose = { playerId: JOSE_PLAYER_ID }

let restoreLatency: () => void
beforeEach(() => {
  restoreLatency = setMockLatencyEnabled(false)
  mockStore.reset()
})
afterEach(() => restoreLatency())

const refusal = (slug: string, playerId: string) =>
  joinAsPlayer(slug, { playerId }).then(() => null, heldJoinOf)
const sessionId = (slug: string) =>
  mockStore.getSnapshot().sessions.find((s) => s.publicSlug === slug)?.id

describe('the player’s own join while another session holds them', () => {
  it('declines a join that overlaps a pending request, and saves nothing', async () => {
    const before = mockStore.getSnapshot()
    expect(await refusal(OVERLAPPING, JOSE_PLAYER_ID)).toEqual({
      text: "You already asked to join Talamban Racket Club's session at this time. Cancel that request to join this one.",
      slug: ASKED,
    })
    expect(mockStore.getSnapshot()).toBe(before)
  })

  it('opens the other clubs’ session pages, where the decline shows', async () => {
    for (const slug of [ASKED, OVERLAPPING, OVERLAPS_VISITORS, 'itpark']) {
      expect((await getPublicSession(slug)).slug).toBe(slug)
      expect((await getSignedInSession(slug, JOSE_PLAYER_ID)).slug).toBe(slug)
      await getMyNight(slug, JOSE_PLAYER_ID)
    }
  })

  it('declines Be waitlisted the same way', async () => {
    const before = mockStore.getSnapshot()
    await expect(joinAsPlayer(OVERLAPPING, { ...jose, placement: 'waitlist' })).rejects.toThrow(
      'You already asked to join',
    )
    expect(mockStore.getSnapshot()).toBe(before)
  })

  it('declines for a roster place and for a waitlist place', async () => {
    expect((await refusal(OVERLAPS_VISITORS, JOSE_PLAYER_ID))?.text).toBe(
      "You're already in Lahug Smash Club's session at this time. Leave that session to join this one.",
    )
    expect((await refusal(OVERLAPS_VISITORS, JASPER_ID))?.text).toBe(
      "You're on the waitlist for Lahug Smash Club's session at this time. Leave that waitlist to join this one.",
    )
  })

  it('lets the player join once the first request is cancelled', async () => {
    await cancelMyJoinRequest(ASKED, jose)
    // Jose is saved in IT Park with a level, so he joins right away.
    expect((await joinAsPlayer(OVERLAPPING, jose)).message).toBe("You're in")
    expect((await refusal(ASKED, JOSE_PLAYER_ID))?.text).toContain(
      "You're already in IT Park Badminton Club's session",
    )
  })

  it('keeps the answers about the same session', async () => {
    await expect(joinAsPlayer(ASKED, jose)).rejects.toThrow('Your request is already sent.')
    await cancelMyJoinRequest(ASKED, jose)
    await joinAsPlayer(OVERLAPPING, jose)
    await expect(joinAsPlayer(OVERLAPPING, jose)).rejects.toThrow("You're already in this session.")
  })

  it('never blocks Join from waitlist', async () => {
    mockStore.update((draft) => {
      const visitors = draft.sessions.find((s) => s.id === 's-next-reserved')
      const other = sessionId(OVERLAPS_VISITORS)
      const request = draft.joinRequests.find((r) => r.id === 'jr-jose-talamban')
      if (!visitors || !other || !request) throw new Error('Session fixture missing')
      visitors.reservedSlots = 0
      draft.joinRequests.push({
        ...request,
        id: 'jr-jasper-it-park',
        sessionId: other,
        playerId: JASPER_ID,
      })
    })
    const slug = mockStore.getSnapshot().sessions.find((s) => s.id === 's-next-reserved')
    const done = await joinAsPlayer(slug?.publicSlug ?? '', {
      playerId: JASPER_ID,
      placement: 'from_waitlist',
    })
    expect(done.message).toBe('Slot requested')
  })

  it('lets touching ends through', async () => {
    mockStore.update((draft) => {
      const asked = draft.sessions.find((s) => s.publicSlug === ASKED)
      const next = draft.sessions.find((s) => s.publicSlug === OVERLAPPING)
      if (!asked || !next) throw new Error('Session fixture missing')
      asked.scheduledEndAt = next.scheduledStartAt
    })
    expect((await joinAsPlayer(OVERLAPPING, jose)).message).toBe("You're in")
  })

  it('never checks a guest', async () => {
    const guest = { name: 'Jose', statedBand: 'intermediate' as const, placement: 'slot' as const }
    await sendJoinRequest(ASKED, guest)
    await sendJoinRequest(OVERLAPPING, guest)
    const pending = mockStore
      .getSnapshot()
      .joinRequests.filter((r) => r.sessionId === sessionId(OVERLAPPING))
    expect(pending).toHaveLength(1)
  })
})

/** The other clubs' sessions work for the player's side in full, and stay out of reach of Queue. */
describe('another club’s session', () => {
  const syncOf = () => {
    const { log, pendingCount } = mockStore.getSnapshot().sync
    return { entries: log.length, pendingCount }
  }

  it('takes a guest’s request without touching the demo club’s sync log', async () => {
    const before = syncOf()
    const guest = { name: 'Guest One', statedBand: 'beginner' as const, placement: 'slot' as const }
    expect((await sendJoinRequest(OVERLAPPING, guest)).message).toBe('Request sent')
    expect((await getMyJoinRequest(OVERLAPPING))?.status).toBe('pending')
    await expect(sendJoinRequest(OVERLAPPING, { ...guest, name: ' ' })).rejects.toThrow(
      'Enter your name.',
    )
    expect(syncOf()).toEqual(before)
  })

  it('still logs a guest’s request to the demo club’s own session', async () => {
    const before = syncOf()
    const own = mockStore.getSnapshot().sessions.find((s) => s.id === 's-tonight')?.publicSlug ?? ''
    await sendJoinRequest(own, { name: 'Guest One', statedBand: 'beginner', placement: 'waitlist' })
    expect(syncOf().entries).toBe(before.entries + 1)
  })

  it('carries Jose from joining to the waitlist, with My night and payments', async () => {
    const before = syncOf()
    await cancelMyJoinRequest(ASKED, jose)
    await joinAsPlayer(OVERLAPPING, jose)
    expect((await getMyNight(OVERLAPPING, JOSE_PLAYER_ID)).stage).toBe('before-start')
    expect((await getPublicPaymentStatus(OVERLAPPING))?.rows).toHaveLength(1)
    expect((await getSessionInviteCode(OVERLAPPING, jose)).code).toHaveLength(8)
    await sendDropOutNotice(OVERLAPPING, jose)
    await moveMeToWaitlist(OVERLAPPING, jose)
    expect((await getMyNight(OVERLAPPING, JOSE_PLAYER_ID)).stage).toBe('waitlisted')
    expect((await joinAsPlayer(OVERLAPPING, { ...jose, placement: 'from_waitlist' })).message).toBe(
      'Slot requested',
    )
    expect(syncOf()).toEqual(before)
  })

  it('lets Jasper ask to be waitlisted and cancel', async () => {
    const jasper = { playerId: JASPER_ID }
    await joinAsPlayer(OVERLAPPING, { ...jasper, placement: 'waitlist' })
    expect((await getMyNight(OVERLAPPING, JASPER_ID)).joinRequest?.placement).toBe('waitlist')
    expect((await cancelMyJoinRequest(OVERLAPPING, jasper)).message).toBe('Request cancelled')
    expect((await getSignedInSession(OVERLAPPING, JASPER_ID)).slug).toBe(OVERLAPPING)
  })

  it('refuses every Queue command and read on it, and saves nothing', async () => {
    await joinAsPlayer('itparksocial', { playerId: JASPER_ID, placement: 'waitlist' })
    const before = mockStore.getSnapshot()
    const id = sessionId('itpark') ?? ''
    const social = sessionId(OVERLAPPING) ?? ''
    const rosterId = before.roster.find((r) => r.sessionId === id)?.id ?? ''
    const requestId = before.joinRequests.find((r) => r.sessionId === social)?.id ?? ''
    const clubPlayerId = before.clubPlayers.find((p) => p.playerId === JASPER_ID)?.id ?? ''
    const level = 'intermediate_low' as const
    const own = 's-tonight'
    const refused: (() => Promise<unknown>)[] = [
      () => getSessionCostEstimate(id),
      () => getSessionPayments(id),
      () => getSessionRequests(id),
      () => submitJoinRequest({ sessionId: id, name: 'Guest', statedBand: 'beginner' }),
      () => addSavedPlayerToSession({ sessionId: id, clubPlayerId, level, toWaitlist: true }),
      () => stepDownToWaitlist({ sessionId: id, rosterId }),
      () => removeRosterPlayer({ sessionId: id, rosterId }),
      () => fillOpenSlots(id),
      async () => confirmRequest({ requestId, level }),
      async () => declineJoinRequest(requestId),
      () => startSession(id),
      // A burst on the club's own session that names another club's request.
      () =>
        applyRosterBatch({
          sessionId: own,
          operations: [{ op: 'declineRequest', operationId: 'op-1', requestId }],
        }),
      () =>
        applyRosterBatch({
          sessionId: own,
          operations: [{ op: 'acceptRequest', operationId: 'op-2', requestId, level }],
        }),
    ]
    for (const command of refused) await expect(command()).rejects.toThrow('Session not available.')
    expect(mockStore.getSnapshot()).toBe(before)
  })

  it('refuses a burst that confirms another club’s waitlisted guest', async () => {
    await sendJoinRequest(OVERLAPPING, {
      name: 'Guest Two',
      statedBand: 'beginner',
      placement: 'waitlist',
    })
    const before = mockStore.getSnapshot()
    const requestId = before.joinRequests.find((r) => r.name === 'Guest Two')?.id ?? ''
    await expect(
      applyRosterBatch({
        sessionId: 's-tonight',
        operations: [
          { op: 'acceptRequest', operationId: 'op-3', requestId, level: 'beginner_low' },
        ],
      }),
    ).rejects.toThrow('Session not available.')
    expect(mockStore.getSnapshot()).toBe(before)
  })
})
