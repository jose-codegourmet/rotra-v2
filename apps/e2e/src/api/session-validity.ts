import { randomUUID } from 'node:crypto'
import { readClock, setClock } from '../clock.ts'
import { type FinalizationStatus, QueueMasterApi } from '../sim/api.ts'
import { finishSession } from '../sim/engine.ts'
import type { AppClient } from './client.ts'
import { ownClub, unique } from './clubs.ts'
import { clubLink } from './registration.ts'
import { licensedClub, registerPlayer } from './saved-players.ts'
import { ensureVenue } from './schedule.ts'
import {
  type OwnStanding,
  PERIODS,
  type Period,
  readBoards,
  readOwnStandings,
  type SessionStanding,
  startInsideOnePeriod,
  type WinLoss,
} from './standings.ts'

/**
 * A club of the test's own with four registered players, and its Queue Sessions of 16 people that
 * finish ranked, finish not ranked or are marked invalid, for REG-111 to REG-118. Only registered
 * players can be on a leaderboard, so those four play every match and twelve guests fill the roster.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Between two sessions of one club: each is planned for an hour, so they never clash. */
const SESSION_GAP = 65 * MINUTE

/** The fewest players a ranked session needs at Session done (D-2026-12-14-02). */
export const ROSTER = 16
const LEVEL = 'intermediate_mid' as const

/** The four registered players of a club, by what the two matches below give them. */
export const ROLES = ['winner', 'firstPartner', 'secondPartner', 'loser'] as const
export type Role = (typeof ROLES)[number]
type PerRole<T> = Record<Role, T>

/** Both matches of a session, every one won by team A. */
const MATCHES: { teamA: [Role, Role]; teamB: [Role, Role] }[] = [
  { teamA: ['winner', 'firstPartner'], teamB: ['secondPartner', 'loser'] },
  { teamA: ['winner', 'secondPartner'], teamB: ['firstPartner', 'loser'] },
]
/** Each player's wins and losses from those two matches. */
export const NIGHT: PerRole<WinLoss> = {
  winner: { wins: 2, losses: 0 },
  firstPartner: { wins: 1, losses: 1 },
  secondPartner: { wins: 1, losses: 1 },
  loser: { wins: 0, losses: 2 },
}

type Member = { client: AppClient; playerId: string; clubPlayerId: string; fullName: string }

/** A session of a player's game history (GET /api/players/{playerId}/games). */
export type HistorySession = {
  id: string
  ranked: boolean
  games: { id: string; counting: string; result: 'won' | 'lost' }[]
}

/** The results read: null for an invalid session (there is no body to hold standings or awards). */
export type ResultsRead = {
  snapshot: { standings: SessionStanding[]; awards: unknown } | null
} | null

/** What Session done answers, once its jobs have run. */
export type Finished = {
  recordGames: boolean
  /** Session done itself turned Record games off (D-2026-12-14-02). */
  rankedDowngraded: boolean
}

/** One player's wins and losses in each period; null when the club list does not name them. */
export type Records = {
  rotra: PerRole<Record<Period, WinLoss>>
  club: PerRole<Record<Period, WinLoss | null>>
}
type Leaderboards = { records: Records; periodStarts: Record<Period, string> }

const perRole = async <T>(read: (role: Role) => Promise<T>) =>
  Object.fromEntries(
    await Promise.all(ROLES.map(async (role) => [role, await read(role)])),
  ) as PerRole<T>
const perPeriod = <T>(value: (period: Period) => T) =>
  Object.fromEntries(PERIODS.map((period) => [period, value(period)])) as Record<Period, T>
const winLoss = ({ wins, losses }: WinLoss | OwnStanding): WinLoss => ({ wins, losses })

/** `records` with every player's night added in every period, on both leaderboards. */
export function plusNight(records: Records): Records {
  const add = (role: Role, before: WinLoss | null): WinLoss => ({
    wins: (before?.wins ?? 0) + NIGHT[role].wins,
    losses: (before?.losses ?? 0) + NIGHT[role].losses,
  })
  const board = (from: PerRole<Record<Period, WinLoss | null>>) =>
    Object.fromEntries(
      ROLES.map((role) => [role, perPeriod((period) => add(role, from[role][period]))]),
    ) as PerRole<Record<Period, WinLoss>>
  return { rotra: board(records.rotra), club: board(records.club) }
}

export class ValidityClub {
  readonly clubId: string
  readonly queue: AppClient
  readonly api: QueueMasterApi
  readonly members: PerRole<Member>
  private readonly venueId: string
  /** The planned start of the club's next session. */
  private nextStart: number
  private readonly sessions: ValiditySession[] = []

  constructor(
    clubId: string,
    queue: AppClient,
    members: PerRole<Member>,
    venueId: string,
    firstStart: number,
  ) {
    this.clubId = clubId
    this.queue = queue
    this.api = new QueueMasterApi(queue)
    this.members = members
    this.venueId = venueId
    this.nextStart = firstStart
  }

  /**
   * A prepared session of an hour with the four players and twelve guests, all Present. `recordGames`
   * is the switch the session form sends; `courts` below 2 makes Go save it off.
   */
  async prepare({ courts = 2, recordGames = true } = {}) {
    const startAt = this.nextStart
    this.nextStart += SESSION_GAP
    const form = {
      title: `Reg S ${unique()}`,
      notes: '',
      venueId: this.venueId,
      scheduledStartAt: new Date(startAt).toISOString(),
      scheduledEndAt: new Date(startAt + HOUR).toISOString(),
      sessionMode: 'fair',
      allowSingles: false,
      allowDoubles: true,
      minimumGames: 0,
      minimumIsCalculated: false,
      expectedPlayers: ROSTER,
      playersPerCourt: ROSTER / courts,
      costEstimate: null,
    }
    const { firstSessionId } = await this.queue.post<{ firstSessionId: string }>('/api/sessions', {
      commandId: randomUUID(),
      input: {
        ...form,
        recordGames,
        courts: Array.from({ length: courts }, (_, i) => ({
          label: `Court ${i + 1}`,
          startsAt: null,
          openUntil: null,
        })),
      },
    })
    const session = new ValiditySession(this, firstSessionId, startAt, form)
    this.sessions.push(session)
    await session.fillRoster()
    return session
  }

  /**
   * The four players' wins and losses on the ROTRA leaderboard (their own standing, which does not
   * depend on the top 50) and on the club leaderboard, in every period.
   */
  async leaderboards(): Promise<Leaderboards> {
    const own = await perRole((role) => readOwnStandings(this.members[role].client))
    // The club is the test's own, so its list holds these four at most and is never cut.
    const boards = await readBoards(this.queue, this.clubId)
    const listed = (role: Role, period: Period) => {
      const row = boards[period].rows.find((r) => r.fullName === this.members[role].fullName)
      return row ? winLoss(row) : null
    }
    return {
      records: {
        rotra: await perRole(async (role) => perPeriod((period) => winLoss(own[role][period]))),
        club: await perRole(async (role) => perPeriod((period) => listed(role, period))),
      },
      periodStarts: perPeriod((period) => boards[period].periodStart),
    }
  }

  /** Each player's own game history, read by that player (new players are Private to others). */
  histories(): Promise<PerRole<HistorySession[]>> {
    return perRole(async (role) => {
      const { client, playerId } = this.members[role]
      return (await client.get<{ games: HistorySession[] }>(`/api/players/${playerId}/games`)).games
    })
  }

  /** Ends whatever a failed test left open, then signs everyone's client off. */
  async close() {
    try {
      for (const session of this.sessions) {
        const state = await session.state()
        if (state === 'active') await finishSession(this.api, session.id)
        if (state === 'prepared')
          await this.queue.post(`/api/sessions/${session.id}/cancel`, { reason: 'E2E' })
      }
    } finally {
      for (const role of ROLES) await this.members[role].client.dispose()
      await this.queue.dispose()
    }
  }
}

export class ValiditySession {
  readonly id: string
  private readonly club: ValidityClub
  private readonly startAt: number
  private readonly form: object
  /** Roster ids: the four players by role, and the guests. */
  private players = {} as PerRole<string>
  private guests: string[] = []

  constructor(club: ValidityClub, id: string, startAt: number, form: object) {
    this.club = club
    this.id = id
    this.startAt = startAt
    this.form = form
  }
  private path(rest = '') {
    return `/api/sessions/${this.id}${rest}`
  }

  async fillRoster() {
    const { api, members } = this.club
    await api.rosterBatch(this.id, [
      ...ROLES.map((role) => ({
        source: 'saved' as const,
        clubPlayerId: members[role].clubPlayerId,
        level: LEVEL,
      })),
      ...Array.from({ length: ROSTER - ROLES.length }, (_, i) => ({
        source: 'new' as const,
        name: `Guest ${this.id.slice(-8)} ${i + 1}`,
        level: LEVEL,
      })),
    ])
    const roster = await api.readRoster(this.id)
    if (roster.length !== ROSTER)
      throw new Error(`[e2e] ${roster.length} on the roster, not ${ROSTER}`)
    this.players = await perRole(async (role) => {
      const entry = roster.find((e) => e.clubPlayerId === members[role].clubPlayerId)
      if (!entry) throw new Error(`[e2e] ${role} is not on the roster`)
      return entry.id
    })
    const registered = new Set(Object.values(this.players))
    this.guests = roster.filter((e) => !registered.has(e.id)).map((e) => e.id)
    await api.setAllPresence(this.id, true)
  }

  // ---------- Reads ----------

  read() {
    return this.club.api.readSession(this.id)
  }
  async state(): Promise<string> {
    return (await this.read()).session.state
  }
  async recordGames(): Promise<boolean | undefined> {
    return (await this.read()).session.recordGames
  }
  results() {
    return this.club.queue.get<ResultsRead>(this.path('/results'))
  }
  /** Position, wins, losses and games by player, from the saved standings; null without any. */
  async standings() {
    const rows = (await this.results())?.snapshot?.standings
    if (!rows) return null
    const roleOf = new Map(ROLES.map((role) => [this.players[role], role as string]))
    return Object.fromEntries(
      rows.map(({ sessionPlayerId, position, wins, losses, games }) => [
        roleOf.get(sessionPlayerId) ?? sessionPlayerId,
        { position, wins, losses, games },
      ]),
    )
  }
  /** The ids of the matches with a confirmed winner. */
  async completedMatches() {
    const { matches } = await this.club.api.readQueue(this.id)
    return matches
      .filter((m) => m.state === 'completed')
      .map((m) => m.id)
      .sort()
  }

  // ---------- Preparation ----------

  /** Edit preparation with only the Record games switch changed; any answer comes back. */
  async sendRecordGames(recordGames: boolean) {
    const { session, courts } = await this.read()
    return this.club.queue.send<{
      error?: { code: string; fields?: Record<string, string> }
    }>('PATCH', this.path(), {
      commandId: randomUUID(),
      expectedRevision: session.revision,
      input: {
        ...this.form,
        recordGames,
        courts: courts.map(({ id, label }) => ({ id, label, startsAt: null, openUntil: null })),
      },
    })
  }

  // ---------- The night ----------

  /** The clock to the planned start (Go refuses Start on another club day), then Start session. */
  async start() {
    await setClock(Math.max(this.startAt, (await readClock('go')).nowMs))
    await this.club.api.startSession(this.id)
    await this.club.api.setCourtFillMode(this.id, 'auto')
  }

  /** Plays both matches to a confirmed winner; NIGHT is what they give. */
  async playNight() {
    const { api } = this.club
    for (const { teamA, teamB } of MATCHES) {
      const { autoPlaced } = await api.transferDrafts(this.id, await api.readQueue(this.id), [
        {
          format: 'doubles',
          teamA: teamA.map((role) => this.players[role]),
          teamB: teamB.map((role) => this.players[role]),
          mode: 'fewest',
        },
      ])
      const match = autoPlaced[0]
      if (!match) throw new Error('[e2e] Auto Queue put no match On court')
      const started = await api.sendStart(this.id, match.id)
      if (started.status !== 200)
        throw new Error(`[e2e] Start match -> ${started.status} ${JSON.stringify(started.body)}`)
      await api.result(this.id, match.id, 'A')
    }
  }

  /** Switches Present off for a guest, who played no match. */
  guestLeaves() {
    return this.leaves(this.guests[0])
  }
  /** Switches Present off for one of the four. */
  playerLeaves(role: Role) {
    return this.leaves(this.players[role])
  }
  private leaves(rosterId: string | undefined) {
    if (!rosterId) throw new Error('[e2e] nobody to leave')
    return this.club.api.setPresence(this.id, [{ rosterId, present: false }])
  }

  /** Removes the last court; it must be free. */
  async removeCourt() {
    const court = (await this.read()).courts.filter((c) => !c.removedAt).at(-1)
    if (!court) throw new Error('[e2e] no court to remove')
    const reply = await this.club.api.sendRemoveCourt(this.id, court.id)
    if (reply.status !== 200)
      throw new Error(`[e2e] Remove court -> ${reply.status} ${JSON.stringify(reply.body)}`)
  }
  async liveCourts() {
    return (await this.read()).courts.filter((c) => !c.removedAt).length
  }

  /** Session done, waiting until the results and the player records are written. */
  async done(): Promise<Finished> {
    const { queue, api } = this.club
    type Status = FinalizationStatus & { recordGames: boolean }
    const reply = await queue.post<{ status: Status; rankedDowngraded: boolean }>(
      this.path('/finalization'),
      { commandId: randomUUID() },
    )
    let status: FinalizationStatus = reply.status
    for (let i = 0; i < 40 && status.state !== 'done' && status.state !== 'failed'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      status = await api.finalizationStatus(this.id)
    }
    if (status.state !== 'done')
      throw new Error(`[e2e] Session done ended ${status.state} at ${status.stage}`)
    return { recordGames: reply.status.recordGames, rankedDowngraded: reply.rankedDowngraded }
  }

  markInvalid() {
    return this.club.queue.post<{ state: string }>(this.path('/invalid'), {
      reason: 'Records mixed up',
    })
  }
}

/**
 * A new licensed club with its four players, registered through the club's invite link (which saves
 * them to the club). There is room for two sessions inside one week, month, quarter and year, so
 * reads before and after them are of the same leaderboard periods. The caller closes it.
 */
export async function validityClub(admin: AppClient, label: string) {
  const { clubId, queue } = await licensedClub(admin, `validity ${label}`)
  const clients: AppClient[] = [queue]
  try {
    const link = clubLink(clubId, (await ownClub(queue)).inviteCode)
    const joined = await perRole(async (role) => {
      const fullName = `Validity ${role} ${unique()}`
      const player = await registerPlayer({ fullName, nickname: '' }, link)
      clients.push(player.client)
      return { client: player.client, playerId: player.profile.playerId, fullName }
    })
    const saved = await new QueueMasterApi(queue).clubPlayers()
    const members = await perRole(async (role) => {
      const record = saved.find((p) => p.playerId === joined[role].playerId)
      if (!record) throw new Error(`[e2e] ${role} is not a saved player of the club`)
      return { ...joined[role], clubPlayerId: record.id }
    })
    const venueId = await ensureVenue(queue, `Validity Hall ${unique()}`)
    const { nowMs } = await readClock('go')
    const firstStart = startInsideOnePeriod([], nowMs + 5 * MINUTE, 2 * SESSION_GAP)
    return new ValidityClub(clubId, queue, members, venueId, firstStart)
  } catch (error) {
    for (const client of clients) await client.dispose()
    throw error
  }
}
