import { setClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { PlayingLevel } from '../sim/rules.ts'
import type { AppClient } from './client.ts'
import { type AddedClub, addClub, signInClub, unique } from './clubs.ts'
import { activate, DAY, MINUTE, said, sessionDone } from './licenses.ts'
import { savedPlayers, sendFound, sendNew } from './saved-players.ts'
import type { SessionResults, SessionStanding } from './standings.ts'

/**
 * A club of the test's own that plays whole Queue Sessions on chosen days with chosen winners, and the
 * read of a session's awards, for REG-119 to REG-124.
 */

const HOUR = 60 * MINUTE
const MANILA = 8 * HOUR
/** A club's sign-in lasts 30 days from its last use, so a longer jump of the clock needs a new one. */
const SIGN_IN_DAYS = 25
/** With 20 players each, room for every four at once; a ranked session needs at least two. */
const COURTS = 3
const PLAYERS_PER_COURT = 20

/** A saved player of one club. */
export type ClubPlayer = { clubPlayerId: string; name: string; level: PlayingLevel }
/** Four players who only play with and against each other. */
export type Four = [ClubPlayer, ClubPlayer, ClubPlayer, ClubPlayer]
type Pair = [ClubPlayer, ClubPlayer]
/** A doubles match. `invalid`: marked invalid instead of Match done. */
export type Game = { winners: Pair; losers: Pair; invalid?: boolean }

type AwardRow = { clubPlayerId: string; name: string; games: number }
export type ChangeRow = AwardRow & {
  priorSessions: number
  baselineWinRate: number
  winRate: number
  delta: number
}
/** The award part of the private result snapshot (GET /api/sessions/{sessionId}/results). */
export type Awards = {
  mvp: AwardRow | null
  mostImproved: ChangeRow | null
  offDay: ChangeRow[]
  standings: (SessionStanding & { clubPlayerId: string })[]
}
type AwardResults = SessionResults & {
  snapshot: {
    awards: Pick<Awards, 'mvp' | 'mostImproved'>
    offDay: Awards['offDay']
    standings: Awards['standings']
  } | null
}

/** 12:00 in Manila tomorrow on the real clock: day 0 of a club's calendar. */
export function firstDay() {
  const today = Math.floor((Date.now() + MANILA) / DAY) * DAY - MANILA
  return today + DAY + 12 * HOUR
}

export class AwardClub {
  private readonly club: AddedClub
  private readonly dayZero: number
  private queue: AppClient
  private lastDay = 0
  /** Sessions that are not finished yet, with their planned start. */
  private readonly open = new Map<string, number>()

  private constructor(club: AddedClub, queue: AppClient, dayZero: number) {
    this.club = club
    this.queue = queue
    this.dayZero = dayZero
  }

  /** A new club with a Yearly license: the days of one test file span more than a Monthly one. */
  static async add(admin: AppClient, label: string, dayZero: number) {
    const club = await addClub(admin, `awards ${label}`)
    await activate(admin, club.clubId, { plan: 'Yearly' })
    return new AwardClub(club, await signInClub(club.values), dayZero)
  }

  // ---------- Saved players ----------

  /** A new saved player: a guest, or with an email an unclaimed player other clubs can find. */
  async savePlayer(name: string, level: PlayingLevel, email?: string): Promise<ClubPlayer> {
    const reply = await sendNew(this.queue, { name, ...(email ? { email } : {}) })
    if (reply.status !== 201) throw new Error(`[e2e] save ${name}: ${said(reply)}`)
    return { clubPlayerId: reply.body.clubPlayerId, name, level }
  }
  /** Four guests of one level. */
  async saveFour(label: string, level: PlayingLevel = 'intermediate_mid'): Promise<Four> {
    const id = unique()
    const save = (n: number) => this.savePlayer(`${label} ${n} ${id}`, level)
    return [await save(1), await save(2), await save(3), await save(4)]
  }
  /** Saves another club's unclaimed player here too, found in Player lookup by email. */
  async saveFound(player: ClubPlayer, playerId: string): Promise<ClubPlayer> {
    const reply = await sendFound(this.queue, playerId, player.name)
    if (reply.status !== 201) throw new Error(`[e2e] save found player: ${said(reply)}`)
    return { ...player, clubPlayerId: reply.body.clubPlayerId }
  }
  async rtrIdOf(player: ClubPlayer) {
    const saved = await savedPlayers(this.queue)
    return saved.find((entry) => entry.id === player.clubPlayerId)?.rtrId ?? null
  }
  get client() {
    return this.queue
  }

  // ---------- Sessions ----------

  /** A whole session on that day, these players Present, up to Session done; answers its id. */
  async play(day: number, players: ClubPlayer[], games: Game[]) {
    const { api, sessionId } = await this.playGames(day, players, games)
    const status = await sessionDone(api, sessionId)
    if (status.state !== 'done')
      throw new Error(`[e2e] Session done on day ${day}: ${JSON.stringify(status)}`)
    this.open.delete(sessionId)
    return sessionId
  }

  /** The same session, but marked invalid after its games instead of finished. */
  async playInvalid(day: number, players: ClubPlayer[], games: Game[]) {
    const { sessionId } = await this.playGames(day, players, games)
    await this.markInvalid(sessionId)
    return sessionId
  }

  /** Whether the finished session kept Record games on, so it was ranked. */
  async ranked(sessionId: string) {
    const path = `/api/sessions/${sessionId}/finalization`
    return (await this.queue.get<{ recordGames: boolean }>(path)).recordGames
  }

  async awards(sessionId: string): Promise<Awards> {
    const { snapshot } = await this.queue.get<AwardResults>(`/api/sessions/${sessionId}/results`)
    if (!snapshot) throw new Error('[e2e] the finished session has no saved results')
    return { ...snapshot.awards, offDay: snapshot.offDay, standings: snapshot.standings }
  }

  private async signInAgain() {
    await this.queue.dispose()
    this.queue = await signInClub(this.club.values)
  }

  private async playGames(day: number, players: ClubPlayer[], games: Game[]) {
    const startAt = this.dayZero + day * DAY
    await setClock(startAt - 5 * MINUTE)
    if (day - this.lastDay >= SIGN_IN_DAYS) await this.signInAgain()
    this.lastDay = day
    const api = new QueueMasterApi(this.queue)
    const sessionId = await api.createSession({
      title: `Reg T day ${day}`,
      venueId: await api.addVenue('Reg T Hall'),
      startAt,
      endAt: startAt + 2 * HOUR,
      allowSingles: false,
      allowDoubles: true,
      minimumGames: 0,
      minimumIsCalculated: false,
      expectedPlayers: players.length,
      playersPerCourt: PLAYERS_PER_COURT,
      courts: Array.from({ length: COURTS }, (_, i) => ({ label: `Court ${i + 1}` })),
    })
    this.open.set(sessionId, startAt)
    const { results } = await api.rosterBatch(
      sessionId,
      players.map(({ clubPlayerId, level }) => ({ source: 'saved', clubPlayerId, level })),
    )
    if (results.some((r) => !r.rosterEntry)) throw new Error('[e2e] a player missed the roster')
    await api.setAllPresence(sessionId, true)
    // Go starts a session only on its planned club day (Manila) without a new end time.
    await setClock(startAt)
    await api.startSession(sessionId)
    await api.setCourtFillMode(sessionId, 'auto')
    const entries = new Map(
      (await api.readRoster(sessionId)).map((entry) => [entry.clubPlayerId, entry.id]),
    )
    const entryOf = ({ clubPlayerId, name }: ClubPlayer) => {
      const id = entries.get(clubPlayerId)
      if (!id) throw new Error(`[e2e] ${name} is not on the roster`)
      return id
    }
    for (const { winners, losers, invalid } of games) {
      const { autoPlaced } = await api.transferDrafts(sessionId, await api.readQueue(sessionId), [
        {
          format: 'doubles',
          teamA: winners.map(entryOf),
          teamB: losers.map(entryOf),
          mode: 'fewest',
        },
      ])
      const match = autoPlaced[0]
      if (!match) throw new Error('[e2e] the match was not put On court')
      const started = await api.sendStart(sessionId, match.id)
      if (started.status !== 200) throw new Error(`[e2e] Start match: ${said(started)}`)
      if (invalid) await api.invalid(sessionId, match.id)
      else await api.result(sessionId, match.id, 'A')
    }
    return { api, sessionId }
  }

  private async markInvalid(sessionId: string) {
    const reply = await this.queue.post<{ state: string }>(`/api/sessions/${sessionId}/invalid`, {
      reason: 'Records mixed up',
    })
    if (reply.state !== 'invalid') throw new Error(`[e2e] the session is ${reply.state}`)
    this.open.delete(sessionId)
  }

  // ---------- Afterwards ----------

  /** Ends what a failed test left open, so no session stays Active and no player stays held. */
  async closeOpen() {
    for (const [sessionId, startAt] of [...this.open]) {
      // Later than anything the session did, with a new sign-in: Go refuses a pass from a later time.
      await setClock(startAt + 10 * MINUTE)
      await this.signInAgain()
      const api = new QueueMasterApi(this.queue)
      const { session } = await api.readSession(sessionId)
      if (session.state === 'prepared')
        await this.queue.post(`/api/sessions/${sessionId}/cancel`, { reason: 'Test ended' })
      else if (session.state === 'active') {
        // Auto Queue would put a match sent back On court again.
        await api.setCourtFillMode(sessionId, 'manual')
        for (const match of (await api.readQueue(sessionId)).matches)
          if (match.state === 'active') await api.invalid(sessionId, match.id)
          else if (match.state === 'on_court') await api.sendBack(sessionId, match.id)
        await this.markInvalid(sessionId)
      }
      this.open.delete(sessionId)
    }
  }
  dispose() {
    return this.queue.dispose()
  }
}
