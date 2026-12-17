import { courtWindowError } from '@rotra/schema/court-window'
import { levelRestrictionOf, levelSlotsError } from '@rotra/schema/level-restriction'
import { scoringOf } from '@rotra/schema/scoring'
import { DEMO_CLUB_ID } from '../fixtures/clubs'
import { checkMockSave, getMockDevState, requireOnline } from '../mock/bridge'
import { MockError } from '../mock/errors'
import { delay } from '../mock/latency'
import { required } from '../mock/required'
import { type MockState, mockStore, readMockState } from '../mock/store'
import { anySessionIn, queueMutation, sessionIn } from '../mock/transaction'
import { closeSessionRequests } from '../public-session/publicSession.rules'
import { realDownloadSession } from '../real/device'
import { isRealDataMode } from '../real/mode'
import { realCreateQueueSession } from '../real/queue'
import {
  realBackToPreparation,
  realCancelSession,
  realDeleteSession,
  realStartSession,
  realUpdateQueueSession,
} from '../real/session-live'
import { normalizeSessionCost } from '../session-cost/sessionCost.rules'
import { validateSessionCost } from '../session-cost/validation'
import { assignSessionHosts } from '../session-host/fetchers'
import { hostRegistrationText } from '../session-host/sessionHost.rules'
import type { SessionWaitlistEntry } from '../session-roster/sessionRoster.types'
import { closePendingSlotTransfers } from '../slot-transfer/closeSlotTransfers'
import { saveToastText } from '../sync/fetchers'
import {
  atWhenLabel,
  backToPreparationBlocker,
  backToPreparationToast,
  cancelBlocker,
  cancelReasonError,
  cancelReasonOf,
  clampReservedSlots,
  estimateMinimum,
  joinRequestsClosedNote,
  ordinaryOpenSlots,
  publicSlugFor,
  rebalanceSlots,
  reservedReleasedNote,
  sessionEndCourtConflict,
  sessionMinutes,
  sessionOccurrences,
  slotCapacity,
  startBlocker,
  startNeedsNewEnd,
} from './queueSession.rules'
import {
  prototypeDefaultRequestFormats,
  type QueueSession,
  type QueueSessionInput,
  reservedSlotsOf,
} from './queueSession.types'
/** Any club's session: the caller has checked it may change it. */
export function recomputeMinimum(state: MockState, id: string) {
  const s = anySessionIn(state, id)
  if (s.state !== 'prepared' || !s.minimumIsCalculated) return
  const courts = state.courts.filter((c) => c.sessionId === id && !c.removedAt).length
  s.minimumGames = estimateMinimum({
    courts,
    minutes: sessionMinutes(s.scheduledStartAt, s.scheduledEndAt),
    players:
      state.roster.filter((p) => p.sessionId === id).length ||
      s.expectedPlayers ||
      slotCapacity(courts, s.playersPerCourt),
    allowSingles: s.allowSingles,
    allowDoubles: s.allowDoubles,
  }).low
}
/** Any club's session: the caller has checked it may change it. */
export function promoteWaiter(state: MockState, entry: SessionWaitlistEntry, now = Date.now()) {
  const s = anySessionIn(state, entry.sessionId),
    p = state.clubPlayers.find((p) => p.id === entry.clubPlayerId)
  if (!p || !entry.level) throw new MockError('permission', 'Choose a level before giving a slot.')
  state.roster.push({
    id: crypto.randomUUID(),
    sessionId: s.id,
    clubPlayerId: p.id,
    nameSnapshot: p.fullName,
    nicknameSnapshot: p.nickname,
    level: entry.level,
    confirmedAt: now,
    present: s.state === 'active',
    presentChangedAt: s.state === 'active' ? now : null,
    levelLockedAt: s.state === 'active' ? now : null,
  })
  state.waitlist = state.waitlist.filter((w) => w.id !== entry.id)
}
/**
 * The front of the waitlist takes up to `open` slots (first come, first served, D-2026-11-23-06).
 * Entries without a level (a host with no saved level) are skipped, as the real service does.
 * Fill N open slots, Release reserved slots and Start all fill this way.
 */
export function fillFromWaitlist(state: MockState, sessionId: string, open: number) {
  const waiting = state.waitlist
    .filter((w) => w.sessionId === sessionId && w.level)
    .sort((a, b) => a.addedAt - b.addedAt)
    .slice(0, Math.max(0, open))
  for (const w of waiting) promoteWaiter(state, w)
  return waiting.length
}
/**
 * `rosterCount` and `storedReservedSlots` are the edited session's (0 for a new one): the reserved
 * count is clamped to what the roster leaves free, and a missing `reservedSlots` keeps the stored one.
 */
function validate(
  state: MockState,
  input: QueueSessionInput,
  rosterCount = 0,
  storedReservedSlots = 0,
) {
  validateSessionCost(
    input.costEstimate,
    state.inventory.filter((i) => i.clubId === DEMO_CLUB_ID),
  )
  const venue = state.venues.find((v) => v.id === input.venueId && v.clubId === DEMO_CLUB_ID)
  if (
    !venue ||
    !input.title.trim() ||
    !input.courts.length ||
    input.courts.some((c) => !c.label.trim()) ||
    !Number.isFinite(input.scheduledStartAt) ||
    !Number.isFinite(input.scheduledEndAt)
  )
    throw new MockError('permission', 'Enter a title, venue, date, time and at least one court.')
  if (
    input.expectedPlayers !== null &&
    (!Number.isInteger(input.expectedPlayers) || input.expectedPlayers < 1)
  )
    throw new MockError('permission', 'Enter a whole number of players.')
  if (!Number.isInteger(input.minimumGames) || input.minimumGames < 0)
    throw new MockError('permission', 'Enter a whole number of games.')
  for (const court of input.courts) {
    const error = courtWindowError(
      court.startsAt ?? input.scheduledStartAt,
      court.openUntil ?? null,
      input.scheduledStartAt,
      input.scheduledEndAt,
    )
    if (error) throw new MockError('permission', error)
  }
  const budget =
    input.playersPerCourt ??
    state.clubs.find((c) => c.id === DEMO_CLUB_ID)?.defaultPlayersPerCourt ??
    8
  if (!Number.isInteger(budget) || budget < 2 || budget > 20)
    throw new MockError('permission', 'Players per court must be between 2 and 20.')
  // Reserved slots (D-2026-12-03-01): a whole number, 0 or more, at most what the confirmed roster
  // leaves free (clamped, like the stepper), so a saved value never overbooks.
  if (
    input.reservedSlots !== undefined &&
    (!Number.isInteger(input.reservedSlots) || input.reservedSlots < 0)
  )
    throw new MockError('permission', 'Use a whole number of reserved slots, 0 or more.')
  const reservedSlots = clampReservedSlots(
    slotCapacity(input.courts.length, budget),
    rosterCount,
    input.reservedSlots ?? storedReservedSlots,
  )
  // Restrictions (D-2026-11-19-12): slots per level add up to the session's slots, minus the
  // reserved slots (D-2026-12-03-01), before saving.
  if (input.levelRestriction) {
    const error = levelSlotsError(
      input.levelRestriction,
      input.courts.length,
      budget,
      reservedSlots,
    )
    if (error) throw new MockError('permission', error)
  }
  return { venue, budget, reservedSlots }
}
export function createQueueSession(input: QueueSessionInput) {
  if (isRealDataMode()) return realCreateQueueSession(input)
  return queueMutation({ area: 'Session', onlineOnly: true, clubAccess: true }, (state) => {
    const { venue, budget, reservedSlots } = validate(state, input),
      occurrences = sessionOccurrences(
        { ...input, id: undefined },
        state.sessions.filter((s) => s.clubId === DEMO_CLUB_ID),
      ),
      free = occurrences.filter((o) => !o.clash)
    if (!free.length)
      throw new MockError(
        'conflict',
        occurrences.length > 1
          ? 'Every date clashes with another session. Change the start date, time or venue.'
          : `${occurrences[0]?.clash?.text}. Pick another date or time.`,
      )
    const seriesId = occurrences.length > 1 ? crypto.randomUUID() : null,
      ids: string[] = []
    let hostText = ''
    for (const date of free) {
      const id = crypto.randomUUID()
      ids.push(id)
      const s: QueueSession = {
        id,
        clubId: DEMO_CLUB_ID,
        title: input.title.trim(),
        notes: input.notes,
        scheduledStartAt: date.start,
        scheduledEndAt: date.end,
        venueId: venue.id,
        venueName: venue.name,
        venueAddress: venue.address,
        state: 'prepared',
        invalidReason: null,
        sessionMode: input.sessionMode,
        allowSingles: input.allowSingles,
        allowDoubles: input.allowDoubles,
        minimumGames: input.minimumGames,
        minimumIsCalculated: input.minimumIsCalculated,
        playersPerCourt: budget,
        expectedPlayers: input.expectedPlayers,
        startedAt: null,
        finalizedAt: null,
        playerRecordsUpdatedAt: null,
        seriesId,
        publicSlug: publicSlugFor(id),
        acceptJoinRequests: true,
        alwaysRequireRequest: false,
        requestFormats: input.requestFormats ?? prototypeDefaultRequestFormats(input),
        recordGames: input.recordGames ?? true,
        scoring: scoringOf(input.scoring),
        // Every date of a series gets the same restriction; left out is All levels.
        levelRestriction: levelRestrictionOf(input.levelRestriction),
        // D-2026-12-03-01: every date of a series holds the same reserved slots.
        reservedSlots,
      }
      state.sessions.push(s)
      const cost = normalizeSessionCost(input.costEstimate)
      if (cost) state.costEstimates[id] = { ...cost, sessionId: id, currency: 'PHP' }
      state.courts.push(
        ...input.courts.map((c, i) => ({
          id: crypto.randomUUID(),
          sessionId: id,
          label: c.label.trim(),
          position: i + 1,
          startsAt: date.start + ((c.startsAt ?? input.scheduledStartAt) - input.scheduledStartAt),
          openUntil:
            c.openUntil == null ? null : date.start + (c.openUntil - input.scheduledStartAt),
          removedAt: null,
        })),
      )
      // Q-SETUP › Hosts (#1004): host rows and their roster places in the same write.
      const placed = input.hostClubPlayerIds?.length
        ? assignSessionHosts(state, id, input.hostClubPlayerIds)
        : null
      if (placed && !hostText) hostText = hostRegistrationText(placed)
      recomputeMinimum(state, id)
    }
    const created = ids.length,
      skipped = occurrences.length - created
    return {
      data: { firstSessionId: required(ids[0]), created, skipped },
      text: `${
        occurrences.length === 1
          ? 'Session created'
          : `${created} sessions created${skipped ? ` · ${skipped} clashing date${skipped === 1 ? '' : 's'} skipped` : ''}`
      }${hostText}`,
    }
  })
}
export function updateQueueSession({
  sessionId,
  values,
}: {
  sessionId: string
  values: QueueSessionInput
}) {
  if (isRealDataMode()) return realUpdateQueueSession({ sessionId, values })
  return queueMutation(
    { area: 'Session', onlineOnly: true, clubAccess: true, sessionId },
    (state) => {
      const s = sessionIn(state, sessionId)
      if (s.state !== 'prepared')
        throw new MockError('permission', 'Only prepared sessions can be edited.')
      const rosterNow = state.roster.filter((p) => p.sessionId === sessionId).length
      const { venue, budget, reservedSlots } = validate(
          state,
          values,
          rosterNow,
          reservedSlotsOf(s),
        ),
        date = required(
          sessionOccurrences(
            { ...values, id: sessionId, repeat: 'none' },
            state.sessions.filter((x) => x.clubId === s.clubId),
          )[0],
        )
      if (date.clash)
        throw new MockError('conflict', `${date.clash.text}. Pick another date or time.`)
      if (values.costEstimate !== undefined) {
        const cost = normalizeSessionCost(values.costEstimate)
        if (cost) state.costEstimates[sessionId] = { ...cost, sessionId, currency: 'PHP' }
        else delete state.costEstimates[sessionId]
      }
      Object.assign(s, {
        title: values.title.trim(),
        notes: values.notes,
        venueId: venue.id,
        venueName: venue.name,
        venueAddress: venue.address,
        scheduledStartAt: date.start,
        scheduledEndAt: date.end,
        sessionMode: values.sessionMode,
        allowSingles: values.allowSingles,
        allowDoubles: values.allowDoubles,
        minimumGames: values.minimumGames,
        minimumIsCalculated: values.minimumIsCalculated,
        expectedPlayers: values.expectedPlayers,
        playersPerCourt: budget,
        ...(values.requestFormats ? { requestFormats: values.requestFormats } : {}),
        // Record games changes only here, while prepared: a started session refuses every edit.
        ...(values.recordGames === undefined ? {} : { recordGames: values.recordGames }),
        // Scoring too (Q22): missing keeps the stored mode; an unknown value reads as 16/31.
        ...(values.scoring === undefined ? {} : { scoring: scoringOf(values.scoring) }),
        // Restrictions (D-2026-11-19-12): missing keeps the stored pick.
        ...(values.levelRestriction === undefined
          ? {}
          : { levelRestriction: levelRestrictionOf(values.levelRestriction) }),
      })
      state.courts = state.courts.filter((c) => c.sessionId !== sessionId)
      state.courts.push(
        ...values.courts.map((c, i) => ({
          id: crypto.randomUUID(),
          sessionId,
          label: c.label.trim(),
          // The form's list order is the court order.
          position: i + 1,
          startsAt: c.startsAt ?? date.start,
          openUntil: c.openUntil ?? null,
          removedAt: null,
        })),
      )
      // A waiter without a level (a host with no saved level) is skipped, as the real service does.
      // D-2026-12-03-01: the reserved count shrinks first when the budget does; the waitlist then
      // fills the ordinary open slots only.
      const b = rebalanceSlots(
        state.roster.filter((p) => p.sessionId === sessionId),
        state.waitlist.filter((w) => w.sessionId === sessionId && w.level),
        slotCapacity(values.courts.length, budget),
        reservedSlots,
      )
      s.reservedSlots = b.reservedSlots
      // Moved-out players join the back of the waitlist in slot order (D-2026-11-23-06).
      const movedAt = Date.now()
      state.roster = state.roster.filter((p) => !b.movedOut.some((m) => m.id === p.id))
      state.waitlist.push(
        ...b.movedOut.map((p, i) => ({
          id: crypto.randomUUID(),
          sessionId,
          clubPlayerId: p.clubPlayerId,
          level: p.level,
          addedAt: movedAt + i,
        })),
      )
      for (const w of b.movedIn) promoteWaiter(state, w)
      // Q-SETUP › Hosts (#1004): after the new budget, so new hosts take what is open now.
      const placed = values.hostClubPlayerIds
        ? assignSessionHosts(state, sessionId, values.hostClubPlayerIds)
        : null
      recomputeMinimum(state, sessionId)
      return {
        data: s,
        text: `Preparation saved${b.movedOut.length ? ` · ${b.movedOut.length} players moved to the waitlist` : b.movedIn.length ? ` · ${b.movedIn.length} players moved from the waitlist` : ''}${placed ? hostRegistrationText(placed) : ''}`,
      }
    },
  )
}
export async function downloadSession(sessionId: string) {
  if (isRealDataMode()) return realDownloadSession(sessionId)
  requireOnline()
  const s = mockStore.getSnapshot().sessions.find((s) => s.id === sessionId)
  if (!s || !['prepared', 'active'].includes(s.state))
    throw new MockError('permission', 'Session not available.')
  if (mockStore.getSnapshot().downloads[sessionId] === 'downloading')
    throw new MockError('conflict', 'This session is already downloading.')
  checkMockSave()
  const generation = mockStore.getGeneration()
  const previous = mockStore.getSnapshot().downloads[sessionId] ?? 'none'
  mockStore.update((s) => {
    s.downloads[sessionId] = 'downloading'
  })
  try {
    await delay(1500)
    if (generation !== mockStore.getGeneration())
      throw new MockError('conflict', 'Demo data was reset. Download again.')
    requireOnline()
    if (getMockDevState().downloadFails)
      throw new MockError(
        'retryable',
        previous === 'ready'
          ? 'Download failed. Your previous copy is kept.'
          : 'Download failed. Try again when connected.',
      )
    mockStore.update((s) => {
      s.downloads[sessionId] = 'ready'
      s.downloadInfo[sessionId] = { downloadedAt: Date.now() }
    })
    return { message: 'Ready on this device' }
  } catch (error) {
    if (generation === mockStore.getGeneration())
      mockStore.update((s) => {
        s.downloads[sessionId] = previous
        s.downloadInfo[sessionId] = {
          downloadedAt: s.downloadInfo[sessionId]?.downloadedAt ?? null,
          error: error instanceof Error ? error.message : 'Download failed.',
        }
      })
    throw error
  }
}
/**
 * Start session: prepared → active, levels lock. A late or other-day start (T3) needs `newEndAt`
 * (after now, at most 24 hours later); it becomes the end and courts that follow the session end
 * move with it. The actual start (`startedAt`) is fixed from here on. Every pending join request
 * closes (`closed`, not declined; D-2026-11-11-11) and the toast adds "· N join requests closed".
 */
export function startSession(input: string | { sessionId: string; newEndAt?: number | null }) {
  const { sessionId, newEndAt = null } = typeof input === 'string' ? { sessionId: input } : input
  if (isRealDataMode()) return realStartSession({ sessionId, newEndAt })
  return queueMutation({ area: 'Session' }, (state) => {
    const s = sessionIn(state, sessionId)
    if (s.state !== 'prepared')
      throw new MockError('permission', 'Only a prepared session can start.')
    const now = Date.now()
    const roster = state.roster.filter((p) => p.sessionId === sessionId),
      late = startNeedsNewEnd(s.scheduledStartAt, s.scheduledEndAt, now),
      reason = startBlocker(s, {
        sessions: state.sessions,
        roster,
        ...getMockDevState(),
        downloaded: state.downloads[sessionId] === 'ready',
        now,
        newEndAt,
      })
    if (reason) throw new MockError('permission', reason)
    // The minimum freezes from the planned window, before a late start moves the end.
    recomputeMinimum(state, sessionId)
    // Back to preparation puts the planned window back (owner, November 25, 2026).
    s.plannedBeforeStart = { startAt: s.scheduledStartAt, endAt: s.scheduledEndAt }
    const courts = state.courts.filter((c) => c.sessionId === sessionId)
    for (const court of courts) {
      if (court.startsAt === undefined || court.startsAt === s.scheduledStartAt)
        court.startsAt = now
    }
    if (late && newEndAt != null) {
      const conflict = sessionEndCourtConflict(courts, newEndAt, now, now)
      if (conflict) throw new MockError('permission', conflict)
      s.scheduledEndAt = newEndAt
      // Started on an earlier day than planned (owner, November 25, 2026): the start moves to now.
      if (s.scheduledStartAt > now) s.scheduledStartAt = now
    }
    s.state = 'active'
    s.startedAt = now
    for (const p of roster) {
      p.levelLockedAt = now
      if (p.present) p.presentChangedAt = now
    }
    let closed = 0
    for (const r of state.joinRequests)
      if (r.sessionId === sessionId && r.status === 'pending') {
        r.status = 'closed'
        r.decidedAt = now
        closed++
      }
    // #1011: pending slot transfers expire at Start; the slot stays with the sender.
    closePendingSlotTransfers(state, sessionId, 'expired', now)
    // D-2026-12-03-01: every unassigned reserved slot is released at Start; the front of the
    // waitlist takes the freed slots (waiters without a level are skipped).
    const released = reservedSlotsOf(s)
    let filled = 0
    if (released) {
      s.reservedSlots = 0
      filled = fillFromWaitlist(
        state,
        sessionId,
        ordinaryOpenSlots(
          slotCapacity(courts.filter((c) => !c.removedAt).length, s.playersPerCourt),
          state.roster.filter((p) => p.sessionId === sessionId).length,
          0,
        ),
      )
    }
    return {
      data: s,
      text: `Session started${late ? ` · ends ${atWhenLabel(s.scheduledEndAt, now)}` : ''}${joinRequestsClosedNote(closed)}${reservedReleasedNote(released, filled)}`,
    }
  })
}
/**
 * Back to preparation (owner, November 25, 2026): undoes Start while no game has started. Waiting
 * and On court matches are removed, open match requests close, the start time clears, the planned
 * window goes back to what it was at Start, courts that followed the start follow it again, early
 * opens clear and every level unlocks. Join requests closed at Start stay closed.
 */
export function backToPreparation(sessionId: string) {
  if (isRealDataMode()) return realBackToPreparation(sessionId)
  return queueMutation({ area: 'Session', onlineOnly: true }, (state) => {
    const s = sessionIn(state, sessionId)
    if (s.state !== 'active')
      throw new MockError('permission', 'Only a live session can go back to preparation.')
    const matches = state.matches.filter((m) => m.sessionId === sessionId)
    const reason = backToPreparationBlocker(matches, true)
    if (reason) throw new MockError('conflict', reason)
    const now = Date.now()
    const startedAt = s.startedAt
    state.matches = state.matches.filter((m) => m.sessionId !== sessionId)
    for (const m of state.matchRequests)
      if (m.sessionId === sessionId && m.status === 'open') {
        m.status = 'closed'
        m.decidedAt = now
      }
    for (const d of state.dropOutNotices)
      if (d.sessionId === sessionId && d.status === 'open') {
        d.status = 'closed'
        d.closedAt = now
      }
    if (s.plannedBeforeStart) {
      s.scheduledStartAt = s.plannedBeforeStart.startAt
      s.scheduledEndAt = s.plannedBeforeStart.endAt
    }
    s.plannedBeforeStart = null
    s.state = 'prepared'
    s.startedAt = null
    for (const court of state.courts)
      if (court.sessionId === sessionId) {
        // Start set the courts that followed the session start to the start time.
        if (startedAt != null && court.startsAt === startedAt) court.startsAt = undefined
        court.openedEarlyAt = null
      }
    for (const p of state.roster) if (p.sessionId === sessionId) p.levelLockedAt = null
    recomputeMinimum(state, sessionId)
    return { data: s, text: backToPreparationToast(matches.length) }
  })
}
/** Deletes a prepared session that nobody holds a slot in; confirmed players block it. */
export function deleteSession(sessionId: string) {
  if (isRealDataMode()) return realDeleteSession(sessionId)
  return queueMutation({ area: 'Session', onlineOnly: true, clubAccess: true }, (state) => {
    const s = sessionIn(state, sessionId)
    if (s.state !== 'prepared')
      throw new MockError('permission', 'Only a session that has not started can be deleted.')
    const confirmed = state.roster.filter((p) => p.sessionId === sessionId).length
    if (confirmed)
      throw new MockError(
        'conflict',
        `${confirmed} ${confirmed === 1 ? 'player is' : 'players are'} confirmed. Remove them from the roster first.`,
      )
    const other = (row: { sessionId: string }) => row.sessionId !== sessionId
    state.sessions = state.sessions.filter((x) => x.id !== sessionId)
    state.courts = state.courts.filter(other)
    state.waitlist = state.waitlist.filter(other)
    state.joinRequests = state.joinRequests.filter(other)
    state.paymentMarks = state.paymentMarks.filter(other)
    state.sessionHosts = (state.sessionHosts ?? []).filter(other)
    // Prepared matches (#1218) and their drafts go with the session.
    state.matches = state.matches.filter(other)
    delete state.matchSequences[sessionId]
    delete state.autoQueueDrafts[sessionId]
    delete state.costEstimates[sessionId]
    delete state.downloads[sessionId]
    delete state.downloadInfo[sessionId]
    return { data: { id: sessionId }, text: `Session deleted · ${s.title}` }
  })
}
/**
 * D-CANCEL-SESSION: calls off a prepared session. Final; needs internet (never saved offline or
 * replayed by sync). Pending join requests close in the same write; roster, waitlist and payment
 * marks stay, read-only. A retry on a session already cancelled returns it unchanged.
 */
export async function cancelSession(input: { sessionId: string; reason?: string | null }) {
  if (isRealDataMode()) return realCancelSession(input)
  const reasonError = cancelReasonError(input.reason)
  if (reasonError) throw new MockError('permission', reasonError, { reason: reasonError })
  const saved = mockStore.getSnapshot().sessions.find((s) => s.id === input.sessionId)
  if (saved?.state === 'cancelled') {
    await delay()
    requireOnline()
    const data = sessionIn(readMockState(), input.sessionId)
    return {
      savedOffline: false,
      message: saveToastText(`${data.title} cancelled`, { savedOffline: false }),
      data,
    }
  }
  return queueMutation({ area: 'Session', onlineOnly: true, clubAccess: true }, (state) => {
    const s = sessionIn(state, input.sessionId)
    // A session started (or cancelled) since the sheet opened is a conflict; nothing changes.
    if (s.state !== 'prepared')
      throw new MockError('conflict', cancelBlocker(s) ?? 'This session is already cancelled.')
    const now = Date.now()
    s.state = 'cancelled'
    s.cancelledAt = now
    s.cancelReason = cancelReasonOf(input.reason)
    // Pending join requests, drop-out notices and match requests close (kept, hidden).
    closeSessionRequests(state, s.id, now)
    // Prepared matches never start, so they leave the queue with the session (#1218).
    state.matches = state.matches.filter((m) => m.sessionId !== s.id || m.state !== 'waiting')
    return { data: structuredClone(s), text: `${s.title} cancelled` }
  })
}
