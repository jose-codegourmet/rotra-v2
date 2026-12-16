import { getConnectivity } from '../connectivity/connectivity'
import { activeMatches } from '../match/match.rules'
import { checkMockSave, getMockDevState } from '../mock/bridge'
import { MockError } from '../mock/errors'
import { delay } from '../mock/latency'
import { type MockState, mockStore, readMockState } from '../mock/store'
import { queueMutation, sessionIn } from '../mock/transaction'
import { ensureOutboxLoaded, pendingFor } from '../outbox/state'
import { closeSessionRequests } from '../public-session/publicSession.rules'
import { RealRequestError } from '../real/client'
import { realFinalizeSession } from '../real/finalization'
import { realInvalidateSession } from '../real/match'
import { isRealDataMode } from '../real/mode'
import { freezeSessionHosts } from '../session-host/sessionHost.history'
import { createResultSnapshot } from '../session-result/sessionResult.rules'
import { recordChange } from '../sync/fetchers'
import { integrityIn } from '../sync/integrity'
import type { SaveOutcome } from '../sync/sync.types'
import { notRankedAtFinishNote, presentPlayerCount, rankedAtFinish } from './queueSession.rules'
import {
  FINALIZATION_STAGES,
  type FinalizationStage,
  type QueueSession,
  recordsGames,
  type SessionDoneBlocker,
  type SessionFinalization,
} from './queueSession.types'

/** Session done refusals carry which gate failed so the sheet can show the matching notice. */
export class SessionDoneError extends MockError {
  constructor(
    readonly blocker: SessionDoneBlocker,
    message: string,
  ) {
    super(blocker === 'offline' ? 'offline' : 'conflict', message)
  }
}
/** Mirrors `sessionIn` for the whole-session gates; a prepared session has nothing to finish. */
function sessionDoneBlocker(state: MockState, sessionId: string): SessionDoneError | null {
  const matches = activeMatches(state.matches.filter((m) => m.sessionId === sessionId))
  if (getConnectivity() === 'offline')
    return new SessionDoneError('offline', 'Connect to finish and sync this session.')
  if (getMockDevState().authorizationExpired && !getMockDevState().activeFinishAllowed)
    return new SessionDoneError(
      'authorization',
      'Access must be restored before this session can finish and sync. Your local records are kept.',
    )
  if (integrityIn(state, sessionId).state !== 'complete')
    return new SessionDoneError(
      'incomplete_records',
      'Original session records are incomplete. Review recovery before Session done.',
    )
  if (state.sync.pendingCount > 0)
    return new SessionDoneError(
      'pending_changes',
      `${state.sync.pendingCount} change${state.sync.pendingCount === 1 ? ' is' : 's are'} still syncing.`,
    )
  if (matches.length)
    return new SessionDoneError(
      'games_in_play',
      `${matches.length} game${matches.length === 1 ? ' is' : 's are'} still in play. Finish or invalidate them first.`,
    )
  return null
}
/** The server's barrier codes (409 fields) as the sheet's blockers, in the order the sheet checks. */
const SERVER_BLOCKERS: [code: string, blocker: SessionDoneBlocker, message: string][] = [
  [
    'unsealed_streams',
    'incomplete_records',
    'Original session records are incomplete. Review recovery before Session done.',
  ],
  [
    'open_conflicts',
    'incomplete_records',
    'Original session records are incomplete. Review recovery before Session done.',
  ],
  ['pending_operations', 'pending_changes', 'Some changes are still syncing.'],
  [
    'active_matches',
    'games_in_play',
    'Some games are still in play. Finish or invalidate them first.',
  ],
]
function sessionDoneRefusal(error: unknown) {
  if (!(error instanceof RealRequestError) || error.status !== 409 || !error.fieldErrors)
    return error
  const codes = Object.keys(error.fieldErrors)
  for (const [code, blocker, message] of SERVER_BLOCKERS)
    if (codes.includes(code)) return new SessionDoneError(blocker, message)
  if (codes.includes('no_ranking_policy'))
    return new MockError(
      'conflict',
      'Session done is unavailable: no ranking settings are in effect.',
    )
  return error
}
export type FinalizeSessionInput = {
  sessionId: string
  commandId: string
  /**
   * Only read while the Foundation dev toggle "next save fails" is on: the stage that consumes it.
   * `checking` / `finishing` fail before commit (session stays active); `player_records` / `slides`
   * fail after commit (state `committed`, `failedStage` set). Defaults to `checking`.
   */
  failAtStage?: FinalizationStage
}
const STAGE_DELAY = 650
function setFinalization(sessionId: string, patch: Partial<SessionFinalization>) {
  mockStore.update((draft) => {
    const current = draft.finalizations[sessionId]
    if (current) draft.finalizations[sessionId] = { ...current, ...patch }
  })
}
/**
 * Session done: active → finalizing → completed through four staged steps; one finalization per
 * command. A session with Record games off runs the same four steps; only the toast says "not ranked".
 * A Record games session short of 2 courts or 16 counted players finishes Not ranked
 * (D-2026-12-14-02, `rankedAtFinish`).
 */
export async function finalizeSession(
  input: FinalizeSessionInput,
): Promise<SaveOutcome & { data: SessionFinalization }> {
  const { sessionId, commandId } = input
  if (!commandId.trim()) throw new MockError('permission', 'A confirmation ID is required.')
  // Real mode: the server checks the proposed #246 barriers and commits once; the same request
  // runs the projection and slide jobs (interim in-request worker, #243). The dev stage toggle is
  // mock-only.
  if (isRealDataMode()) {
    // The device's own gates first (#722): online, and nothing of this session waiting in the
    // outbox. The server then checks its barriers (completeness proven, no active match, policy).
    if (getConnectivity() === 'offline')
      throw new SessionDoneError('offline', 'Connect to finish and sync this session.')
    await ensureOutboxLoaded()
    const waiting = pendingFor(sessionId).length
    if (waiting > 0)
      throw new SessionDoneError(
        'pending_changes',
        `${waiting} change${waiting === 1 ? ' is' : 's are'} still syncing.`,
      )
    return realFinalizeSession({ sessionId, commandId }).catch((error: unknown) => {
      throw sessionDoneRefusal(error)
    })
  }
  await delay()
  const snapshot = readMockState(),
    session = sessionIn(snapshot, sessionId),
    existing = snapshot.finalizations[sessionId]
  // Idempotency: a replay never starts a second finalization, whatever state the first is in.
  if (existing && existing.commandId === commandId) {
    if (existing.state === 'running' || existing.state === 'done')
      return { savedOffline: false, message: doneToast(session), data: { ...existing } }
    if (existing.state === 'committed')
      return run(session, commandId, existing.failedStage ?? 'slides', input)
  } else if (existing && existing.state !== 'failed') {
    throw new MockError('conflict', 'This session is already being finished on another device.')
  }
  if (session.state !== 'active')
    throw new MockError('permission', 'Only a running session can be finished.')
  const blocked = sessionDoneBlocker(snapshot, sessionId)
  if (blocked) throw blocked
  return run(session, commandId, 'checking', input)
}
/**
 * Session done deducts each shuttle plan line's tubes from its inventory item (D-2026-11-26-01).
 * Stock stops at zero; removed items and sessions without an estimate are skipped. Runs once, in
 * the step that completes the session.
 */
function deductPlannedShuttles(draft: MockState, sessionId: string) {
  for (const line of draft.costEstimates[sessionId]?.shuttles ?? []) {
    const item = draft.inventory.find((i) => i.id === line.inventoryItemId && !i.removedAt)
    if (item) item.stock = Math.max(0, item.stock - line.tubes)
  }
}
/**
 * D-2026-12-14-02: whether Finish turns Record games off. The session stays ranked only with 2+ live
 * courts and 16+ roster entries that are present now or took part in a started match (a substitute
 * who went off counts too).
 */
function rankedDowngradeAtFinish(draft: MockState, sessionId: string) {
  if (!recordsGames(sessionIn(draft, sessionId))) return false
  const played = new Set<string>()
  for (const m of draft.matches)
    if (m.sessionId === sessionId && m.startedAt != null)
      for (const id of [...m.teamA, ...m.teamB, ...m.substitutions.map((x) => x.outId)])
        played.add(id)
  return !rankedAtFinish({
    courts: draft.courts.filter((c) => c.sessionId === sessionId && !c.removedAt).length,
    players: presentPlayerCount(
      draft.roster.filter((p) => p.sessionId === sessionId),
      played,
    ),
  })
}
type FinishedSession = Pick<QueueSession, 'id' | 'title' | 'recordGames'>
const doneNote = (session: Pick<QueueSession, 'recordGames'>, downgraded = false) =>
  recordsGames(session)
    ? 'player records updated'
    : `player records updated, not ranked${notRankedAtFinishNote(downgraded)}`
const doneToast = (session: Pick<QueueSession, 'recordGames'>, downgraded = false) =>
  `Session finished · ${doneNote(session, downgraded)}`
const doneLogText = (session: FinishedSession, downgraded = false) =>
  `${session.title} finished · ${doneNote(session, downgraded)}`
async function run(
  started: FinishedSession,
  commandId: string,
  from: FinalizationStage,
  input: FinalizeSessionInput,
): Promise<SaveOutcome & { data: SessionFinalization }> {
  let session = started,
    downgraded = false
  const sessionId = session.id,
    generation = mockStore.getGeneration(),
    failAt = input.failAtStage ?? 'checking',
    stages = FINALIZATION_STAGES.slice(FINALIZATION_STAGES.indexOf(from))
  mockStore.update((draft) => {
    const s = sessionIn(draft, sessionId)
    if (s.state === 'active') s.state = 'finalizing'
    draft.finalizations[sessionId] = { sessionId, commandId, state: 'running', stage: from }
  })
  let outcome: SaveOutcome = { savedOffline: false, message: doneToast(session) }
  for (const stage of stages) {
    setFinalization(sessionId, { stage, state: 'running' })
    await delay(STAGE_DELAY)
    if (generation !== mockStore.getGeneration())
      throw new MockError('conflict', 'Demo data was reset. Review the session again.')
    try {
      // Before commit the integrity gates are rechecked; the dev toggle is consumed at its chosen stage.
      if (stage === 'checking' || stage === 'finishing') {
        const blocked = sessionDoneBlocker(readMockState(), sessionId)
        if (blocked) throw blocked
      }
      if (stage === failAt) checkMockSave()
    } catch (error) {
      const committed = stage === 'player_records' || stage === 'slides'
      mockStore.update((draft) => {
        const s = sessionIn(draft, sessionId),
          f = draft.finalizations[sessionId]
        if (!committed && s.state === 'finalizing') s.state = 'active'
        if (f) {
          f.state = committed ? 'committed' : 'failed'
          f.failedStage = stage
        }
      })
      throw error
    }
    if (stage === 'finishing')
      mockStore.update((draft) => {
        const s = sessionIn(draft, sessionId),
          now = Date.now()
        s.state = 'completed'
        s.finalizedAt = now
        // D-2026-12-14-02: short of 2 courts or 16 counted players, Record games turns off here,
        // before the player records are updated, so the session finishes Not ranked.
        downgraded = rankedDowngradeAtFinish(draft, sessionId)
        if (downgraded) s.recordGames = false
        // Handicap · tonight is session only (D-2026-11-25-03): Session done clears it.
        for (const p of draft.roster) if (p.sessionId === sessionId) p.handicapSpots = []
        // #1008: the hosts current at the end are this session's hosts from now on.
        freezeSessionHosts(draft, sessionId, now)
        // D-2026-11-26-01: the planned tubes come off stock, never below zero.
        deductPlannedShuttles(draft, sessionId)
        // Finishing closes pending join requests, drop-out notices and match requests (kept, hidden).
        closeSessionRequests(draft, sessionId, now)
        const f = draft.finalizations[sessionId]
        if (f) f.state = 'committed'
      })
    if (stage === 'finishing' && downgraded) session = { ...session, recordGames: false }
    if (stage === 'player_records')
      mockStore.update((draft) => {
        sessionIn(draft, sessionId).playerRecordsUpdatedAt = Date.now()
      })
    // Preparing result slides: the private snapshot (standings + prototype reference awards) is generated here.
    if (stage === 'slides')
      mockStore.update((draft) => {
        draft.resultSnapshots[sessionId] = createResultSnapshot({
          sessionId,
          roster: draft.roster,
          matches: draft.matches,
          history: draft.awardHistory,
          players: draft.clubPlayers,
          generatedAt: Date.now(),
        })
      })
  }
  mockStore.update((draft) => {
    draft.finalizations[sessionId] = { sessionId, commandId, state: 'done', stage: 'slides' }
    outcome = recordChange(draft, { text: doneLogText(session, downgraded), area: 'Session done' })
  })
  const data = readMockState().finalizations[sessionId]
  if (!data) throw new Error('Finalization produced no record.')
  return { ...outcome, message: doneToast(session, downgraded), data }
}
/**
 * Marks the session invalid: no official result, no result facts, no slides.
 * Open item "Releasing the active-session slot after invalidation" (docs/screens/product/open-decisions.md):
 * only the state changes here; the one-active-session check already counts only active sessions.
 */
export function invalidateSession(input: { sessionId: string; reason: string }) {
  if (isRealDataMode()) return realInvalidateSession(input)
  return queueMutation({ area: 'Session done', sessionId: input.sessionId }, (state) => {
    const s = sessionIn(state, input.sessionId)
    if (s.state !== 'active')
      throw new MockError('permission', 'Only a running session can be marked invalid.')
    if (state.finalizations[input.sessionId]?.state === 'running')
      throw new MockError('conflict', 'This session is being finished. Wait for it to end.')
    if (!input.reason.trim())
      throw new MockError('permission', 'Give the reason this session is invalid.')
    s.state = 'invalid'
    s.invalidReason = input.reason.trim()
    s.finalizedAt = null
    s.playerRecordsUpdatedAt = null
    // #1008: an invalid session keeps the hosts it ended with, like a finished one.
    freezeSessionHosts(state, input.sessionId)
    state.resultSnapshots = Object.fromEntries(
      Object.entries(state.resultSnapshots).filter(([id]) => id !== input.sessionId),
    )
    state.finalizations = Object.fromEntries(
      Object.entries(state.finalizations).filter(([id]) => id !== input.sessionId),
    )
    return { data: s, text: `${s.title} marked invalid · no official result` }
  })
}
