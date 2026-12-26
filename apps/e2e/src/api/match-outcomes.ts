import { randomUUID } from 'node:crypto'
import { readClock, setClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { AppClient } from './client.ts'
import { unique } from './clubs.ts'
import { firstFreeStart } from './schedule.ts'
import type { SessionResults } from './standings.ts'

/**
 * Running Queue Sessions with one court and four guests, whose matches get an outcome, for REG-105 to
 * REG-110.
 */

const MINUTE = 60_000
const LENGTH = 60 * MINUTE
/** Above what any test plays, so the Session done review lists every player with their counted games. */
const MINIMUM_GAMES = 5

export type Team = 'A' | 'B'
/** What Match done sends; `winner` is null when nobody was picked. */
export type Result = { winner: Team | null; scoreA?: number; scoreB?: number }
/** A refusal's body (apps/api/internal/http/errors.go). */
export type Refusal = { error: { code: string; message: string; fields?: Record<string, string> } }

/** Session done's answer when it is accepted; `accepted` is false until the finalization is committed. */
type Finalization = { status: { accepted: boolean; state: string } }

/** One running session. Every write that can be refused answers whatever the server said. */
export class OutcomeSession {
  readonly api: QueueMasterApi
  readonly sessionId: string
  /** The four guests' roster ids: the first two play as Team A, the others as Team B. */
  readonly teamA: string[]
  readonly teamB: string[]
  private readonly queue: AppClient

  constructor(queue: AppClient, sessionId: string, roster: string[]) {
    this.queue = queue
    this.api = new QueueMasterApi(queue)
    this.sessionId = sessionId
    this.teamA = roster.slice(0, 2)
    this.teamB = roster.slice(2)
  }

  /** One doubles match of the four, put On court by Auto Queue and started: it is Playing. */
  async startMatch() {
    const { autoPlaced } = await this.api.transferDrafts(
      this.sessionId,
      await this.api.readQueue(this.sessionId),
      [{ format: 'doubles', teamA: this.teamA, teamB: this.teamB, mode: 'fewest' }],
    )
    const [match] = autoPlaced
    if (!match) throw new Error('[e2e] Auto Queue put no match On court')
    const started = await this.api.sendStart(this.sessionId, match.id)
    if (started.status !== 200)
      throw new Error(`[e2e] Start match -> ${started.status} ${JSON.stringify(started.body)}`)
    return match.id
  }

  // ---------- Outcomes; each send is a new operation, never a retry of an earlier one ----------

  sendResult(matchId: string, { winner, scoreA, scoreB }: Result) {
    return this.queue.send<Refusal>('POST', this.path(`/matches/${matchId}/result`), {
      operationId: randomUUID(),
      winningTeam: winner,
      teamAScore: scoreA ?? null,
      teamBScore: scoreB ?? null,
    })
  }
  sendMarkInvalid(matchId: string) {
    return this.queue.send<Refusal>('POST', this.path(`/matches/${matchId}/invalid`), {
      operationId: randomUUID(),
    })
  }
  sendSessionDone() {
    return this.queue.send<Finalization & Refusal>('POST', this.path('/finalization'), {
      commandId: randomUUID(),
    })
  }

  // ---------- Reads ----------

  /** The match as stored: its state and its one decision (null while Playing). */
  async match(matchId: string) {
    const { matches } = await this.api.readQueue(this.sessionId)
    const match = matches.find((m) => m.id === matchId)
    if (!match) throw new Error(`[e2e] match ${matchId} is not in the session`)
    return { state: match.state, endedAt: match.endedAt, decision: match.decision }
  }
  async state(): Promise<string> {
    return (await this.api.readSession(this.sessionId)).session.state
  }
  review() {
    return this.api.doneReview(this.sessionId)
  }
  /** Counted games by roster id, from the Session done review. */
  async games() {
    const { belowMinimum } = await this.review()
    return Object.fromEntries(belowMinimum.map((p) => [p.sessionPlayerId, p.games]))
  }
  /** The finalization read: 404 while there is none. */
  sendFinalizationRead() {
    return this.queue.send('GET', this.path('/finalization'))
  }
  results() {
    return this.queue.get<SessionResults>(this.path('/results'))
  }

  /**
   * Ends a session a test left running, whatever it was doing: nobody stays on a court, and the club
   * has no Active session. It is marked invalid, because a refused outcome can block Session done.
   */
  async end() {
    if ((await this.state()) !== 'active') return
    const { matches } = await this.api.readQueue(this.sessionId)
    for (const { id, state } of matches) {
      if (state === 'active') await this.api.invalid(this.sessionId, id)
      if (state === 'on_court') await this.api.sendBack(this.sessionId, id)
    }
    await this.queue.post(this.path('/invalid'), { reason: 'Left running by a test' })
  }

  private path(rest: string) {
    return `/api/sessions/${this.sessionId}${rest}`
  }
}

/**
 * A new running session of this club in Auto Queue, with four new guests present. The server clock
 * moves to the planned start before Start session, which refuses another club day; the spec puts it back.
 */
export async function startOutcomeSession(queue: AppClient, venueId: string, title: string) {
  const api = new QueueMasterApi(queue)
  const { nowMs } = await readClock('go')
  const startAt = firstFreeStart(await api.busyWindows(), nowMs + 5 * MINUTE, LENGTH)
  const sessionId = await api.createSession({
    title,
    venueId,
    startAt,
    endAt: startAt + LENGTH,
    allowSingles: false,
    allowDoubles: true,
    minimumGames: MINIMUM_GAMES,
    minimumIsCalculated: false,
    expectedPlayers: 4,
    playersPerCourt: 4,
    courts: [{ label: 'Court 1' }],
  })
  try {
    const id = unique()
    const { results } = await api.rosterBatch(
      sessionId,
      [1, 2, 3, 4].map((n) => ({
        source: 'new' as const,
        name: `Outcome ${id} ${n}`,
        level: 'intermediate_mid' as const,
      })),
    )
    const roster = results.flatMap(({ rosterEntry }) => (rosterEntry ? [rosterEntry.id] : []))
    if (roster.length !== 4) throw new Error('[e2e] the four guests are not all on the roster')
    // Everyone at once is a preparation action; after the start it is player by player.
    await api.setAllPresence(sessionId, true)
    await setClock(startAt)
    await api.startSession(sessionId)
    const session = new OutcomeSession(queue, sessionId, roster)
    try {
      await api.setCourtFillMode(sessionId, 'auto')
      return session
    } catch (error) {
      await session.end()
      throw error
    }
  } catch (error) {
    // Only a session that never started can be cancelled; end() has dealt with a running one.
    await queue.send('POST', `/api/sessions/${sessionId}/cancel`, { reason: 'Setup failed' })
    throw error
  }
}
