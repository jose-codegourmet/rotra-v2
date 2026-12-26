import { randomUUID } from 'node:crypto'
import { advanceClock, readClock, setClock } from '../clock.ts'
import { type FinalizationStatus, QueueMasterApi } from '../sim/api.ts'
import { finishSession } from '../sim/engine.ts'
import type { PlayingLevel } from '../sim/rules.ts'
import { type AppClient, anonymous } from './client.ts'
import { ownClub, unique } from './clubs.ts'
import type { CostInput } from './costs-stock.ts'
import { clubLink } from './registration.ts'
import {
  licensedClub,
  newEmail,
  registerPlayer,
  type SavedPlayer,
  savedPlayers,
  sendNew,
} from './saved-players.ts'
import { ensureVenue } from './schedule.ts'

/**
 * A club of the test's own, its people and its Queue Sessions, and every read of the public session
 * page, for REG-125 to REG-131.
 */

const MINUTE = 60_000
const LEVEL: PlayingLevel = 'intermediate_mid'
/** Each session is planned for 30 minutes; the next one of the club starts after it. */
const SESSION_MINUTES = 30
/** Longer than the 10 seconds Go shares one copy of the visitor's page (publicreads/snapshotcache.go). */
const PAST_SHARED_COPY = 11_000

export type ProfileVisibility = 'public' | 'private' | 'always_private'

/**
 * Someone the club saved, as the Queue Master reads them in Saved players. `token` is in every word of
 * their name and nickname and in nothing else, so one search finds any part of either.
 */
export type Person = {
  token: string
  fullName: string
  nickname: string | null
  /** The name as a visitor may see it: the first letter of each word plus `***`. */
  masked: string
  clubPlayerId: string
  playerId: string | null
  rtrId: string | null
  identity: SavedPlayer['identity']
}
export type RegisteredPerson = Person & { client: AppClient; playerId: string; rtrId: string }

/** "Jose Adrian" → "J*** A***" (players module, Public participant names). */
export const maskedName = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => `${word[0]}***`)
    .join(' ')

/** `words` with a token of their own on each: "Ana Reyes" → "Ana1a2b3c4d Reyes1a2b3c4d". */
const tokened = (words: string, token: string) =>
  words
    .split(' ')
    .map((word) => `${word}${token}`)
    .join(' ')

export type PublicPerson = { name: string }
/** GET /api/public-sessions/{slug}: the visitor's session page. */
export type VisitorPage = {
  status: string
  participantCount: number
  participants: PublicPerson[]
  waitlist: PublicPerson[]
  amountDuePerPlayer: number | null
  lastSyncedAt: number
}
export type SignedInPerson = {
  name: string
  masked: boolean
  nickname: string | null
  rtrId: string | null
  isViewer: boolean
}
export type Face = { name: string; masked: boolean; isViewer: boolean }
type Teams = { teamA: Face[]; teamB: Face[] }
/** GET …/access: the session page of a signed-in Player. */
export type Access = {
  inSession: boolean
  participants: SignedInPerson[]
  waitlist: SignedInPerson[]
  courtsNow: ({ status: string } & Teams)[]
  queue: ({ matchNo: number } & Teams)[]
}
type TeamUp = { partners: Face[]; opponents: Face[] }
/** GET …/my-night. */
export type MyNight = {
  status: string
  inQueue: ({ position: number } & TeamUp) | null
  onCourt: ({ started: boolean } & TeamUp) | null
}
/** GET …/match-request/options: only for a Player on the roster. */
export type RequestOptions = { players: { name: string; shortName: string }[] }
/** GET …/match-history: null until Session done. */
export type MatchHistory = { matches: Teams[] } | null

/** Every session page read of one signed-in Player. */
export type SignedInReads = {
  access: Access
  myNight: MyNight
  matchHistory: MatchHistory
  matchRequest: unknown
  options: RequestOptions | null
}

/** A match as the Queue Master reads it, with the Almost done time. */
export type QueueMasterMatch = {
  id: string
  matchNo: number
  state: string
  almostDoneAt: string | null
}

type SessionPlan = {
  roster: Person[]
  /** Added with Add to waitlist. */
  waitlist?: Person[]
  costEstimate?: CostInput
}

export class PageClub {
  readonly queue: AppClient
  readonly api: QueueMasterApi
  private readonly invite: string
  private readonly venueId: string
  private nextStart: number
  private readonly clients: AppClient[] = []
  private readonly pages: SessionPage[] = []

  private constructor(queue: AppClient, invite: string, venueId: string, firstStart: number) {
    this.queue = queue
    this.api = new QueueMasterApi(queue)
    this.invite = invite
    this.venueId = venueId
    this.nextStart = firstStart
  }

  static async add(admin: AppClient, label: string) {
    const { clubId, queue } = await licensedClub(admin, `page ${label}`)
    try {
      const invite = clubLink(clubId, (await ownClub(queue)).inviteCode)
      const venueId = await ensureVenue(queue, 'Session Page Hall')
      const { nowMs } = await readClock('go')
      return new PageClub(queue, invite, venueId, Math.ceil(nowMs / MINUTE) * MINUTE + 5 * MINUTE)
    } catch (error) {
      await queue.dispose()
      throw error
    }
  }

  // ---------- People ----------

  private async saved(token: string, is: (player: SavedPlayer) => boolean): Promise<Person> {
    const player = (await savedPlayers(this.queue)).find(is)
    if (!player) throw new Error('[e2e] the person is not in Saved players')
    const { id, fullName, nickname, playerId, rtrId, identity } = player
    const masked = maskedName(fullName)
    return { token, fullName, nickname, masked, clubPlayerId: id, playerId, rtrId, identity }
  }

  /** A Player who registered through the club's invite link; new Players have a Private profile. */
  async registered(
    words: string,
    nickname: string,
    visibility: ProfileVisibility = 'private',
  ): Promise<RegisteredPerson> {
    const token = unique()
    const { client, profile } = await registerPlayer(
      { fullName: tokened(words, token), nickname: tokened(nickname, token) },
      this.invite,
    )
    this.clients.push(client)
    const { playerId, rtrId } = profile
    await setVisibility(client, visibility)
    const person = await this.saved(token, (player) => player.playerId === playerId)
    return { ...person, client, playerId, rtrId }
  }

  /** Someone only the club saved: unclaimed with an email, a guest without. */
  async added(words: string, { nickname = '', email = false } = {}): Promise<Person> {
    const token = unique()
    const reply = await sendNew(this.queue, {
      name: tokened(words, token),
      ...(nickname ? { nickname: tokened(nickname, token) } : {}),
      ...(email ? { email: newEmail() } : {}),
    })
    if (reply.status !== 201)
      throw new Error(`[e2e] Add player -> ${reply.status} ${JSON.stringify(reply.body)}`)
    return this.saved(token, (player) => player.id === reply.body.clubPlayerId)
  }

  /** A signed-in Player with no saved record in this club, so no slot in any of its sessions. */
  async outsider() {
    const { client } = await registerPlayer({ fullName: `Outsider ${unique()}`, nickname: '' })
    this.clients.push(client)
    return client
  }

  // ---------- Sessions ----------

  /** A Prepared session of one court with these people on the roster and the waitlist. */
  async prepare({ roster, waitlist = [], costEstimate }: SessionPlan) {
    const startAt = this.nextStart
    this.nextStart += (SESSION_MINUTES + 5) * MINUTE
    const { firstSessionId } = await this.queue.post<{ firstSessionId: string }>('/api/sessions', {
      commandId: randomUUID(),
      input: {
        title: 'Session page night',
        notes: '',
        venueId: this.venueId,
        scheduledStartAt: new Date(startAt).toISOString(),
        scheduledEndAt: new Date(startAt + SESSION_MINUTES * MINUTE).toISOString(),
        sessionMode: 'fair',
        allowSingles: false,
        allowDoubles: true,
        minimumGames: 0,
        minimumIsCalculated: false,
        expectedPlayers: 16,
        playersPerCourt: 16,
        courts: [{ label: 'Court 1', startsAt: null, openUntil: null }],
        costEstimate: costEstimate ?? null,
      },
    })
    const { publicSlug } = (await this.api.readSession(firstSessionId)).session
    if (!publicSlug) throw new Error('[e2e] the session has no public slug')
    const page = new SessionPage(this, firstSessionId, publicSlug, startAt)
    this.pages.push(page)
    await page.addPeople(roster, waitlist)
    return page
  }

  /** Ends whatever the test left open, checks that it ended, then signs everyone's client off. */
  async close() {
    try {
      for (const { id } of this.pages) {
        const state = async () => (await this.api.readSession(id)).session.state
        const before = await state()
        if (before === 'prepared')
          await this.queue.post(`/api/sessions/${id}/cancel`, { reason: 'Test ended' })
        if (before === 'active') await finishSession(this.api, id)
        const after = await state()
        if (after !== 'cancelled' && after !== 'completed')
          throw new Error(`[e2e] session ${id} was left ${after}`)
      }
    } finally {
      for (const client of [...this.clients, this.queue]) await client.dispose()
    }
  }
}

/** Profile visibility on the Player's own privacy page. */
export async function setVisibility(client: AppClient, profileVisibility: ProfileVisibility) {
  type Account = { account: { profileVisibility: ProfileVisibility; revision: string } }
  const { account } = await client.get<Account>('/api/me/account')
  const saved = await client.post<Account>('/api/me/profile-visibility', {
    profileVisibility,
    expectedRevision: account.revision,
  })
  if (saved.account.profileVisibility !== profileVisibility)
    throw new Error(`[e2e] profile visibility is ${saved.account.profileVisibility}`)
}

export class SessionPage {
  readonly id: string
  private readonly slug: string
  private readonly club: PageClub
  private readonly startAt: number

  constructor(club: PageClub, id: string, slug: string, startAt: number) {
    this.club = club
    this.id = id
    this.slug = slug
    this.startAt = startAt
  }
  private command(rest: string) {
    return `/api/sessions/${this.id}${rest}`
  }
  private public(rest = '') {
    return `/api/public-sessions/${this.slug}${rest}`
  }

  async addPeople(roster: Person[], waitlist: Person[]) {
    const add = (person: Person, toWaitlist: boolean) => ({
      op: 'add',
      operationId: randomUUID(),
      source: 'saved',
      clubPlayerId: person.clubPlayerId,
      level: LEVEL,
      toWaitlist,
    })
    const { results } = await this.club.queue.post<{
      results: { rosterEntry: object | null; waitlist: object | null }[]
    }>(this.command('/roster/batch'), {
      operations: [
        ...roster.map((person) => add(person, false)),
        ...waitlist.map((person) => add(person, true)),
      ],
    })
    const slots = results.filter((r) => r.rosterEntry).length
    const waiting = results.filter((r) => r.waitlist).length
    if (slots !== roster.length || waiting !== waitlist.length)
      throw new Error(`[e2e] ${slots} on the roster and ${waiting} on the waitlist`)
  }

  // ---------- The Queue Master ----------

  /** The roster as the Queue Master reads it. */
  roster() {
    return this.club.api.readRoster(this.id)
  }
  private async rosterId({ clubPlayerId }: Person) {
    const entry = (await this.roster()).find((e) => e.clubPlayerId === clubPlayerId)
    if (!entry) throw new Error('[e2e] the person is not on the roster')
    return entry.id
  }
  async matches() {
    return (await this.club.queue.get<{ matches: QueueMasterMatch[] }>(this.command('/matches')))
      .matches
  }
  /** Add match: one doubles match at the end of the Main Queue. */
  async addMatch([a, b, c, d]: [Person, Person, Person, Person]) {
    const [a1, a2, b1, b2] = await Promise.all([a, b, c, d].map((person) => this.rosterId(person)))
    const { result } = await this.club.queue.post<{ result: QueueMasterMatch }>(
      this.command('/matches'),
      {
        operationId: randomUUID(),
        source: 'manual',
        lineup: { format: 'doubles', teamA: [a1, a2], teamB: [b1, b2] },
      },
    )
    return result
  }
  /** Handicap · tonight: the whole set of marked spots; answers what the Queue Master's roster shows. */
  async setHandicap(person: Person, spots: string[]) {
    const rosterId = await this.rosterId(person)
    await this.club.queue.patch(this.command('/roster/handicap'), {
      operationId: randomUUID(),
      rosterId,
      spots,
    })
    const { roster } = await this.club.queue.get<{
      roster: { id: string; handicapSpots: string[] }[]
    }>(this.command('/roster'))
    return roster.find((entry) => entry.id === rosterId)?.handicapSpots
  }
  /** Everyone Present, the clock to the planned start (Go refuses Start on another day), Start session. */
  async start() {
    await setClock(Math.max(this.startAt, (await readClock('go')).nowMs))
    await this.club.api.startSession(this.id)
    const roster = await this.roster()
    await this.club.api.setPresence(
      this.id,
      roster.map(({ id }) => ({ rosterId: id, present: true })),
    )
  }
  /** Puts the first match of the Main Queue On court (Auto Queue) and starts it. */
  async playFirst() {
    const { api } = this.club
    const [match] = await api.setCourtFillMode(this.id, 'auto')
    if (!match) throw new Error('[e2e] Auto Queue put no match On court')
    await api.setCourtFillMode(this.id, 'manual')
    const reply = await api.sendStart(this.id, match.id)
    if (reply.status !== 200)
      throw new Error(`[e2e] Start match -> ${reply.status} ${JSON.stringify(reply.body)}`)
    return match.id
  }
  /** The Almost done switch on; answers the match as the Queue Master reads it. */
  async almostDone(matchId: string) {
    await this.club.queue.post(this.command(`/matches/${matchId}/almost-done`), {
      operationId: randomUUID(),
      on: true,
    })
    return (await this.matches()).find((match) => match.id === matchId)
  }
  matchDone(matchId: string) {
    return this.club.api.result(this.id, matchId, 'A')
  }
  async sessionDone() {
    const { api } = this.club
    let status: FinalizationStatus = await api.finalize(this.id)
    for (let i = 0; i < 40 && status.state !== 'done' && status.state !== 'failed'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      status = await api.finalizationStatus(this.id)
    }
    if (status.state !== 'done')
      throw new Error(`[e2e] Session done ended ${status.state} at ${status.stage}`)
  }

  // ---------- The session page ----------

  /**
   * The page as a visitor with no cookies gets it on the Queue app, built after everything written so
   * far: Go shares one copy for about 10 seconds, so the clock first moves past that.
   */
  async visitorPage() {
    await advanceClock(PAST_SHARED_COPY)
    return this.sharedPage()
  }
  /** The visitor's page as it is served right now, which may be a shared copy. */
  async sharedPage() {
    const visitor = await anonymous('queue')
    try {
      return await visitor.get<VisitorPage>(this.public())
    } finally {
      await visitor.dispose()
    }
  }
  /** The visitor's route, called with a Player's sign-in. */
  pageAs(player: AppClient) {
    return player.get<VisitorPage>(this.public())
  }
  access(player: AppClient) {
    return player.get<Access>(this.public('/access'))
  }
  /** Every session page read of this Player; Go refuses the options to a Player with no slot. */
  async signedIn(player: AppClient): Promise<SignedInReads> {
    const access = await this.access(player)
    const { myNight, ...rest } = {
      myNight: await player.get<MyNight>(this.public('/my-night')),
      matchHistory: await player.get<MatchHistory>(this.public('/match-history')),
      matchRequest: await player.get(this.public('/match-request')),
    }
    const options =
      myNight.status === 'confirmed'
        ? await player.get<RequestOptions>(this.public('/match-request/options'))
        : null
    return { access, myNight, ...rest, options }
  }
}

/** The same answers without what the passing of time alone changes: the last sync and minutes waited. */
export function withoutTimes<T>(answer: T): T {
  return JSON.parse(
    JSON.stringify(answer, (key, value) =>
      key === 'lastSyncedAt' || key === 'restMinutes' ? undefined : value,
    ),
  )
}
