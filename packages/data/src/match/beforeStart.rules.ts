import type { QueueSession } from '../queue-session/queueSession.types'
import type { SessionPlayer } from '../session-roster/sessionRoster.types'
import { allPlayers, completeLineup, type MatchContext, matchStatus } from './match.rules'
import type { MatchLineup, MatchStatus } from './match.types'

/**
 * Prepared matches (#1218, D-2026-12-15-04): while a session is in Preparation the Queue Master
 * lines up waiting matches in its Main Queue. They are ordinary `waiting` matches, so Start session
 * keeps them as they are. Before Start nobody needs to be present: these helpers say who counts.
 * From Start on every helper hands back the live rule unchanged.
 */

type SessionState = Pick<QueueSession, 'state'>

/** The session is still in Preparation. */
export const beforeStart = (session: SessionState) => session.state === 'prepared'

/** Commands that change the Main Queue's waiting matches run in Preparation and during the session. */
export const queueOpen = (session: { state: string }) =>
  session.state === 'prepared' || session.state === 'active'

/**
 * The roster as the Queue Master's own picks see it. Before Start every confirmed player can be
 * picked, marked present or not; from Start on, only the real presence counts.
 */
export const plannedRoster = <P extends SessionPlayer>(session: SessionState, roster: P[]): P[] =>
  beforeStart(session) ? roster.map((p) => (p.present ? p : { ...p, present: true })) : roster

/**
 * The roster as the generators see it. Before Start every confirmed player with a level counts,
 * marked present or not, and a player without a level is left out.
 */
export const generatorRoster = <P extends SessionPlayer>(
  session: SessionState,
  roster: P[],
): P[] => (beforeStart(session) ? roster.map((p) => ({ ...p, present: p.level != null })) : roster)

/** A batch before Start with nobody left to draw from. */
export const NOT_ENOUGH_FREE_PLAYERS = 'Not enough free players.'

/**
 * A waiting match's status on its card. Before Start no court or presence counts yet, so a healthy
 * prepared match has no status (an empty reason, never ready); a match with an incomplete lineup or
 * with someone who left the confirmed roster needs attention. From Start on it is `matchStatus`.
 */
export function queueCardStatus(
  match: MatchLineup,
  session: SessionState,
  ctx: MatchContext,
): MatchStatus {
  if (!beforeStart(session)) return matchStatus(match, ctx)
  const planned = { ...ctx, roster: plannedRoster(session, ctx.roster) }
  const left = allPlayers(match).some((id) => !ctx.roster.some((p) => p.id === id))
  if (!completeLineup(match) || left) return matchStatus(match, planned)
  return { kind: 'blocked', reason: '' }
}
