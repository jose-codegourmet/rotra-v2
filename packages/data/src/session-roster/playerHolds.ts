import { getConnectivity } from '../connectivity/connectivity'
import { MockError } from '../mock/errors'
import type { MockState } from '../mock/store'
import { sessionIn } from '../mock/transaction'
import type { QueueSession } from '../queue-session/queueSession.types'
import {
  earlierHolds,
  type HoldTarget,
  otherSessionOf,
  otherSessionWarning,
  type PlayerHoldCandidate,
  playerHolds,
} from './oneSession.rules'

/**
 * The mock twin of `playerHoldsIn` (`@rotra/db`): a player's holds in other unfinished sessions
 * whose planned times overlap the target's, across all clubs, earliest first (D-2026-11-29-02).
 * `playerId` is the registered player's id, or the shared entry's for an unclaimed player; null (a
 * guest) holds nothing. For the player's own screens: a Queue Master gets `otherSessionOf` only.
 */
export function playerHoldsInStore(
  s: MockState,
  playerId: string | null | undefined,
  target: HoldTarget,
  now = Date.now(),
) {
  if (!playerId) return []
  const records = new Set(s.clubPlayers.filter((p) => p.playerId === playerId).map((p) => p.id))
  const candidates: PlayerHoldCandidate[] = []
  const add = (kind: PlayerHoldCandidate['kind'], sessionId: string, since: number) => {
    const session = s.sessions.find((x) => x.id === sessionId)
    if (!session) return
    candidates.push({
      kind,
      since,
      sessionId,
      sessionTitle: session.title,
      state: session.state,
      scheduledStartAt: session.scheduledStartAt,
      scheduledEndAt: session.scheduledEndAt,
      clubId: session.clubId,
      clubName: s.clubs.find((c) => c.id === session.clubId)?.name ?? '',
    })
  }
  // A confirmed request keeps its own time through the admission.
  const askedAt = (sessionId: string, clubPlayerId: string, addedAt: number) =>
    Math.min(
      addedAt,
      ...s.joinRequests
        .filter(
          (r) =>
            r.status === 'confirmed' &&
            r.sessionId === sessionId &&
            r.clubPlayerId === clubPlayerId,
        )
        .map((r) => r.requestedAt),
    )
  for (const r of s.roster)
    if (records.has(r.clubPlayerId))
      add('roster', r.sessionId, askedAt(r.sessionId, r.clubPlayerId, r.confirmedAt))
  for (const w of s.waitlist)
    if (records.has(w.clubPlayerId))
      add('waitlist', w.sessionId, askedAt(w.sessionId, w.clubPlayerId, w.addedAt))
  for (const r of s.joinRequests)
    if (r.status === 'pending' && r.playerId === playerId)
      add('request', r.sessionId, r.requestedAt)
  return playerHolds(candidates, target, now)
}

/** The target of a session being joined. */
export const holdTargetOf = (
  session: Pick<QueueSession, 'id' | 'scheduledStartAt' | 'scheduledEndAt'>,
): HoldTarget => ({
  exceptSessionId: session.id,
  startAt: session.scheduledStartAt,
  endAt: session.scheduledEndAt,
})

/** What the Queue Master's add or confirm in this session should warn about, or null. */
export function otherSessionInStore(
  s: MockState,
  sessionId: string,
  playerId: string | null | undefined,
  before?: number,
) {
  const session = sessionIn(s, sessionId)
  const holds = playerHoldsInStore(s, playerId, holdTargetOf(session))
  return otherSessionOf(earlierHolds(holds, before), session.clubId)
}

/**
 * The Queue Master's add or confirm of a player held in another session at this time: refused with
 * the warning unless they pressed Add anyway (`allowOtherSession`). `before` is a join request's
 * time: only a hold that began earlier counts. Offline nothing is checked, because the device can't
 * know: the add is saved, as a real replay accepts it.
 */
export function requireNoOtherSession(
  s: MockState,
  sessionId: string,
  player: { playerId: string | null; fullName: string },
  { allowOtherSession, before }: { allowOtherSession?: boolean; before?: number },
) {
  if (allowOtherSession || getConnectivity() === 'offline') return
  const other = otherSessionInStore(s, sessionId, player.playerId, before)
  if (!other) return
  const text = otherSessionWarning(player.fullName, other)
  throw new MockError('permission', text, { otherSession: text })
}
