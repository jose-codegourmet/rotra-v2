import { randomUUID } from 'node:crypto'
import { expect, request, test } from '@playwright/test'
import { advanceClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { PlayingLevel } from '../sim/rules.ts'
import { appUrl } from '../stack.ts'
import { AwardClub, type ClubPlayer, type Four, firstDay, type Game } from './awards.ts'
import { type ApiReply, AppClient, anonymous } from './client.ts'
import { ownClub, unique } from './clubs.ts'
import { DAY, MINUTE, said } from './licenses.ts'
import { clubLink } from './registration.ts'
import { registerPlayer, savedPlayers } from './saved-players.ts'
import type { SessionStanding } from './standings.ts'

/** Player-side writes on a session page, and what a club's publication puts on it, for REG-146 to REG-152. */

const LEVEL: PlayingLevel = 'intermediate_mid'

export async function slugOf(queue: AppClient, sessionId: string) {
  const { session } = await new QueueMasterApi(queue).readSession(sessionId)
  if (!session.publicSlug) throw new Error('[e2e] the session has no public slug')
  return session.publicSlug
}

/** Registers a Player through the club's invite link, which saves them to the club. */
export async function savedMember(queue: AppClient, label: string) {
  const { account } = await queue.get<{ account: { id: string } }>('/api/auth/session')
  const link = clubLink(account.id, (await ownClub(queue)).inviteCode)
  const fullName = `${label} ${unique()}`
  const { client, profile } = await registerPlayer({ fullName, nickname: '' }, link)
  const saved = (await savedPlayers(queue)).find((p) => p.playerId === profile.playerId)
  if (!saved) throw new Error(`[e2e] ${fullName} is not a saved player of the club`)
  return { client, clubPlayerId: saved.id, name: fullName, level: LEVEL }
}

// ---------- Player-side writes ----------

export type Refused = { error?: { code?: string; fields?: Record<string, string> } }
type Written = Refused & { rosterId?: string; noticeId?: string; matchRequestId?: string }

/** The signed-in Player's writes on one session page. */
export class PlayerWrites {
  private readonly client: AppClient
  private readonly slug: string
  private constructor(client: AppClient, slug: string) {
    this.client = client
    this.slug = slug
  }
  /** The Player's session with the paired Queue origin, as the Queue session page calls: Go refuses other origins. */
  static async as(player: AppClient, slug: string) {
    const context = await request.newContext({
      baseURL: appUrl('player'),
      storageState: await player.context.storageState(),
      extraHTTPHeaders: { Origin: appUrl('queue') },
    })
    return new PlayerWrites(new AppClient('player', context), slug)
  }
  private send(action: string, body: object = {}): Promise<ApiReply<Written>> {
    return this.client.send('POST', `/api/public-sessions/${this.slug}/${action}`, body)
  }
  /** I'm here. */
  checkIn() {
    return this.send('check-in')
  }
  /** I'm leaving. */
  leave() {
    return this.send('leave')
  }
  /** I can't make it. */
  dropOut() {
    return this.send('drop-out')
  }
  /** Request a match, 2 v 2 with Anyone. */
  requestMatch() {
    return this.send('match-request', {
      requestId: randomUUID(),
      format: 'doubles',
      partners: [null],
      opponents: [null, null],
    })
  }
  dispose() {
    return this.client.dispose()
  }
}

export type RosterRow = {
  id: string
  clubPlayerId: string
  present: boolean
  selfCheckedInAt: string | null
  leftAt: string | null
}
/** The club's whole roster and Requests reads of a session, as answered. */
export async function clubReads(queue: AppClient, sessionId: string) {
  return {
    roster: await queue.get<{ roster: RosterRow[] }>(`/api/sessions/${sessionId}/roster`),
    requests: await queue.get<{
      dropOuts: { id: string; pid: string }[]
      match: { id: string; requester: { rosterId: string } }[]
    }>(`/api/sessions/${sessionId}/requests`),
  }
}

export async function removeFromRoster(queue: AppClient, sessionId: string, rosterId: string) {
  await queue.delete(`/api/sessions/${sessionId}/roster/${rosterId}`)
}

// ---------- Publishing ----------

type PublicAward = { priorSessions?: number }
type PublicResults = {
  standings?: SessionStanding[]
  awards?: { mvp: object | null; mostImproved: PublicAward | null }
  offDay?: PublicAward[]
}
export type PublicPage = { status: string; results: PublicResults | null }
export type Selection = { slides?: string[]; includeOffDay?: boolean }
type ClubResults = {
  snapshot: {
    standings: SessionStanding[]
    awards: { mvp: object | null; mostImproved: PublicAward | null }
    offDay: PublicAward[]
  }
  publication: { state: string; publishedSlides: string[]; includeOffDay: boolean } | null
}
export type MatchHistory = { shared: boolean; total: number; matches: { id: string }[] }

export const clubResults = (queue: AppClient, sessionId: string) =>
  queue.get<ClubResults>(`/api/sessions/${sessionId}/results`)

/** Publish / Update publication; any answer comes back. */
export const sendPublication = (queue: AppClient, sessionId: string, selection: Selection) =>
  queue.send<Refused & { slides: string[]; includeOffDay: boolean }>(
    'POST',
    `/api/sessions/${sessionId}/results/publication`,
    { commandId: randomUUID(), ...selection },
  )

/** How many times this number stands anywhere in an answer, whatever the field is called. */
export function count(answer: unknown, value: number): number {
  if (answer === value) return 1
  if (typeof answer !== 'object' || answer === null) return 0
  return Object.values(answer).reduce((sum: number, part) => sum + count(part, value), 0)
}

/** What a standings row says apart from who it is about (names there are not decided: B-56). */
export const records = (rows: SessionStanding[] = []) =>
  rows.map(({ position, wins, losses, games }) => ({ position, wins, losses, games }))

/** A visitor's reads of a public session page. Go shares one copy of a page for about 10 seconds (D-2026-11-09-09). */
export class PageVisitor {
  private constructor(private readonly client: AppClient) {}
  static async open() {
    return new PageVisitor(await anonymous('player'))
  }
  read(slug: string) {
    return this.client.get<PublicPage>(`/api/public-sessions/${slug}`)
  }
  /** Read after the shared copy ran out, so an unchanged answer is not just the earlier copy. */
  async readFresh(slug: string) {
    await advanceClock(11_000)
    return this.read(slug)
  }
  /**
   * Publishes and reads the page as a phone would: the page before is read first, so a shared copy of it
   * exists, and the new selection must replace it by the time that copy runs out. An earlier copy
   * answered after the publish is noted on the test (`stale-page`), with how long it lasted.
   */
  async afterPublishing(queue: AppClient, sessionId: string, slug: string, selection: Selection) {
    await this.read(slug)
    const reply = await sendPublication(queue, sessionId, selection)
    if (reply.status !== 200) throw new Error(`[e2e] Publish: ${said(reply)}`)
    const shown = [...(selection.slides ?? []), ...(selection.includeOffDay ? ['offDay'] : [])]
    const publishedAt = Date.now()
    let reads = 0
    let page = null as PublicPage | null
    await expect
      .poll(
        async () => {
          reads += 1
          page = await this.read(slug)
          return Object.keys(page.results ?? {}).sort()
        },
        { message: `the page carries ${shown.join(', ')} and nothing else`, timeout: 15_000 },
      )
      .toEqual(shown.sort())
    if (reads > 1)
      test.info().annotations.push({
        type: 'stale-page',
        description: `${shown.join(', ')}: read ${reads}, ${Date.now() - publishedAt} ms after the publish`,
      })
    if (!page) throw new Error('[e2e] the page was not read')
    return page as PublicPage
  }
  dispose() {
    return this.client.dispose()
  }
}

/**
 * Numbers that stand nowhere else on the pages of `FinishedNight`: its roster has 8 players (so no
 * roster index, count or place reaches 9), and its times are far larger.
 */
export const NIGHT = {
  /** Earlier sessions behind Most Improved and each Off Day row; the awards' own number on the page. */
  priorSessions: 9,
  /** Wins of two players and losses of two others. */
  tenOf: 10,
  /** Counted games of those four. */
  games: 11,
}
/**
 * Counted games of four players in `earlierId`, who won or lost all of them: above every roster index,
 * count and place of that page too (16 players).
 */
export const EARLIER_GAMES = 17
/** Three hours between two planned starts of the club, each two hours long. */
const STEP = 1 / 8

/**
 * A finished session that nobody published yet, with standings, an MVP, a Most Improved and two Off Day
 * rows, and a signed-in Player who was in only two of its 13 matches.
 */
export type FinishedNight = {
  club: AwardClub
  sessionId: string
  slug: string
  /** An earlier finished session of the club, never published; `EARLIER_GAMES` is in its standings. */
  earlierId: string
  player: AppClient
  /** Match ids of the night: the Player's own, and everyone else's. */
  own: string[]
  others: string[]
  /** After everything the night did. */
  endedAt: number
}

export async function playNight(club: AwardClub, dayZero: number): Promise<FinishedNight> {
  const { client: player, ...viewer } = await savedMember(club.client, 'Viewer')
  try {
    const [a, b, c, d] = await club.saveFour('Regular', LEVEL)
    const [e, f, g] = await club.saveFour('Newcomer', LEVEL)
    // Twelve more Present keep the earlier sessions ranked (16 players, D-2026-12-14-02).
    const extras = [
      ...(await club.saveFour('Extra', LEVEL)),
      ...(await club.saveFour('Extra', LEVEL)),
      ...(await club.saveFour('Extra', LEVEL)),
    ]
    // Nine earlier sessions with one match of the four: a never wins, b once, c all but once, d always.
    // In the first, four of the others play too: 17-0 against 0-17.
    const [w, x, y, z] = extras as Four
    const extraGames: Game[] = Array.from({ length: EARLIER_GAMES }, () => ({
      winners: [w, x],
      losers: [y, z],
    }))
    const earlier: string[] = []
    for (let n = 0; n < NIGHT.priorSessions; n++) {
      const game: Game =
        n === 0 ? { winners: [b, d], losers: [a, c] } : { winners: [c, d], losers: [a, b] }
      const id = await club.play(
        n * STEP,
        [a, b, c, d, ...extras],
        n === 0 ? [game, ...extraGames] : [game],
      )
      if (!(await club.ranked(id))) throw new Error('[e2e] an earlier session is not ranked')
      earlier.push(id)
    }
    // Tonight the four turn it around, 10-1 against 1-10; the Player and three others play two matches.
    const regulars: Game[] = Array.from({ length: NIGHT.games }, (_, n) =>
      n === 0 ? { winners: [c, d], losers: [a, b] } : { winners: [a, b], losers: [c, d] },
    )
    const four: Four = [viewer as ClubPlayer, e, f, g]
    const newcomers: Game[] = [
      { winners: [four[0], e], losers: [f, g] },
      { winners: [four[0], f], losers: [e, g] },
    ]
    const day = NIGHT.priorSessions * STEP
    const sessionId = await club.play(day, [a, b, c, d, ...four], [...regulars, ...newcomers])
    const api = new QueueMasterApi(club.client)
    const { matches } = await api.readQueue(sessionId)
    const entry = (await api.readRoster(sessionId)).find(
      (r) => r.clubPlayerId === viewer.clubPlayerId,
    )
    if (!entry) throw new Error('[e2e] the Player is not on the roster')
    const isOwn = (m: (typeof matches)[number]) => [...m.teamA, ...m.teamB].includes(entry.id)
    return {
      club,
      sessionId,
      slug: await slugOf(club.client, sessionId),
      earlierId: earlier[0] as string,
      player,
      own: matches.filter(isOwn).map((m) => m.id),
      others: matches.filter((m) => !isOwn(m)).map((m) => m.id),
      endedAt: dayZero + day * DAY + 10 * MINUTE,
    }
  } catch (error) {
    await player.dispose()
    throw error
  }
}

export async function publishingClub(admin: AppClient) {
  const dayZero = firstDay()
  return { club: await AwardClub.add(admin, 'publishing', dayZero), dayZero }
}
