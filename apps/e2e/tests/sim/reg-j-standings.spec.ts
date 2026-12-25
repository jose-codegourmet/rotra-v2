import { randomUUID } from 'node:crypto'
import { readAccounts } from '../../src/accounts.ts'
import { type AppClient, anonymous } from '../../src/api/client.ts'
import { asQueueMaster } from '../../src/api/sign-in.ts'
import {
  added,
  type Board,
  type Boards,
  inDocumentedOrder,
  type OwnStandings,
  PERIODS,
  readBoards,
  readOwnStandings,
  recordsByName,
  type SessionResults,
  startInsideOnePeriod,
  summary,
  type WinLoss,
} from '../../src/api/standings.ts'
import { readClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { Engine } from '../../src/sim/engine.ts'
import { PlayerPool } from '../../src/sim/requests.ts'
import type { SubstitutionCredit } from '../../src/sim/rules.ts'
import { config } from '../../src/sim/run.ts'

/**
 * Session standings, publishing, the club leaderboard and the ROTRA leaderboard, against a small Queue
 * Session of the first club whose match results are fixed below:
 * - REG-50 session standings;
 * - REG-51 an invalid match and mid-game substitutions on the leaderboards;
 * - REG-52 the club leaderboard, on Queue and on Player;
 * - REG-53 the ROTRA leaderboard, the player's own standing and the name search;
 * - REG-54 the other clubs' leaderboards;
 * - REG-55 the player's session share before and after publishing.
 *
 * The session is played once, before the first test (again if a failed test restarts the worker). Every
 * leaderboard check compares a read taken after Start session with one taken after Session done, so it
 * holds whatever earlier scenarios played. No rating, level or award value is checked (#247).
 *
 * Where the expected values come from:
 * - "Results module": docs/business_logic/product/queue/modules/results/README.md
 * - "Matches module": docs/business_logic/product/queue/modules/matches/README.md
 * - "Ranking module": docs/business_logic/product/player-information/modules/ranking/README.md
 */

/**
 * 16 players Present and 2 courts: the least a session needs at Session done to count toward the
 * leaderboards (D-2026-12-14-02). SHAPES.small has 12 players and finishes not ranked.
 */
const SHAPE = {
  name: 'Standings',
  players: 16,
  courts: 2,
  hours: 1,
  singles: false,
  doubles: true,
  playersPerCourt: 8,
}
const MINUTE = 60_000

/** r1 to r12 are the club's registered (seeded) players, g1 to g4 name-only guests. */
type Role = string
const REGISTERED: Role[] = 'r1 r2 r3 r4 r5 r6 r7 r8 r9 r10 r11 r12'.split(' ')
type Played = {
  teamA: [Role, Role]
  teamB: [Role, Role]
  /** The winning team; `invalid` marks the match invalid instead of Match done. */
  outcome: 'A' | 'B' | 'invalid'
  /** A substitution while Playing, and who gets this game. */
  sub?: { out: Role; in: Role; credit: SubstitutionCredit }
}

const MATCHES: Played[] = [
  { teamA: ['r1', 'r2'], teamB: ['r3', 'r4'], outcome: 'A' },
  { teamA: ['r1', 'r3'], teamB: ['r2', 'r5'], outcome: 'A' },
  { teamA: ['r1', 'r5'], teamB: ['r4', 'g1'], outcome: 'B' },
  { teamA: ['r6', 'r7'], teamB: ['r1', 'r2'], outcome: 'invalid' },
  {
    teamA: ['r8', 'r9'],
    teamB: ['r10', 'g2'],
    outcome: 'A',
    sub: { out: 'r8', in: 'r11', credit: 'none' },
  },
  {
    teamA: ['r11', 'r4'],
    teamB: ['r10', 'r3'],
    outcome: 'A',
    sub: { out: 'r11', in: 'r12', credit: 'incoming' },
  },
  {
    teamA: ['r8', 'g1'],
    teamB: ['r5', 'g2'],
    outcome: 'B',
    sub: { out: 'r8', in: 'r11', credit: 'outgoing' },
  },
]

/**
 * The session standings those matches give (Results module, Session standings; D-2026-11-18-05): most
 * wins, then fewest losses; the same wins and losses share a position; no gaps. Only players with a
 * counted game are listed, so r6 and r7 (only in the invalid match) and r11 (substituted, never given
 * the game) are left out. r12 and r8 are listed for the game the Queue Master gave them ("Credited
 * substitutes", November 6, 2026). Guests take part.
 */
const STANDINGS: Record<Role, WinLoss & { position: number }> = {
  r1: { position: 1, wins: 2, losses: 1 },
  r4: { position: 1, wins: 2, losses: 1 },
  r9: { position: 2, wins: 1, losses: 0 },
  r12: { position: 2, wins: 1, losses: 0 },
  r2: { position: 3, wins: 1, losses: 1 },
  g1: { position: 3, wins: 1, losses: 1 },
  g2: { position: 3, wins: 1, losses: 1 },
  r3: { position: 4, wins: 1, losses: 2 },
  r5: { position: 4, wins: 1, losses: 2 },
  r8: { position: 5, wins: 0, losses: 1 },
  r10: { position: 6, wins: 0, losses: 2 },
}

/**
 * What the session adds to each registered player's leaderboard wins and losses (Ranking module, Overall
 * leaderboard): full participation in valid standard matches only. Nothing for either side of a
 * substitution, credited or not, and nothing from the invalid match.
 */
const NOTHING: WinLoss = { wins: 0, losses: 0 }
const LEADERBOARD_DELTA: Record<Role, WinLoss> = {
  r1: { wins: 2, losses: 1 },
  r2: { wins: 1, losses: 1 },
  r3: { wins: 1, losses: 2 },
  r4: { wins: 2, losses: 1 },
  r5: { wins: 1, losses: 2 },
  r6: NOTHING,
  r7: NOTHING,
  r8: NOTHING,
  r9: { wins: 1, losses: 0 },
  r10: { wins: 0, losses: 2 },
  r11: NOTHING,
  r12: NOTHING,
}

type Snapshot = {
  /** The first club's leaderboard on Queue (the Queue Master) and on Player (a visitor). */
  clubOnQueue: Boards
  clubOnPlayer: Boards
  rotra: Boards
  otherClubs: { name: string; boards: Boards }[]
  /** Each registered player's own standing (GET /api/leaderboard/me). */
  own: Map<Role, OwnStandings>
}

let qm: AppClient | undefined
let visitor: AppClient | undefined
let engine: Engine | undefined
let pool: PlayerPool | undefined
let before: Snapshot
let after: Snapshot
/** Roster id and full name by role. */
const rosterIds = new Map<Role, string>()
const fullNames = new Map<Role, string>()

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`[e2e] no ${what}`)
  return value
}
const rosterId = (role: Role) => must(rosterIds.get(role), `roster entry for ${role}`)
const fullName = (role: Role) => must(fullNames.get(role), `name for ${role}`)
const playerOf = async (role: Role) => (await must(pool, 'player pool').for(rosterId(role))).client
const results = () =>
  must(qm, 'Queue Master').get<SessionResults>(
    `/api/sessions/${must(engine, 'session').sessionId}/results`,
  )

async function assignRoles(live: Engine, players: PlayerPool) {
  const seeded = readAccounts().players
  const registered = [...(await players.registered())].sort((a, b) => a[1] - b[1])
  expect(registered, 'registered players on the roster').toHaveLength(REGISTERED.length)
  for (const [i, role] of REGISTERED.entries()) {
    const [id, n] = must(registered[i], `registered player ${i + 1}`)
    rosterIds.set(role, id)
    fullNames.set(role, must(seeded.find((p) => p.n === n)?.fullName, `seeded player ${n}`))
  }
  const taken = new Set(rosterIds.values())
  for (const [i, entry] of live.roster.filter((p) => !taken.has(p.id)).entries())
    rosterIds.set(`g${i + 1}`, entry.id)
}

async function takeSnapshot(): Promise<Snapshot> {
  const accounts = readAccounts()
  const [queue, player] = [must(qm, 'Queue Master'), must(visitor, 'visitor')]
  const own = new Map<Role, OwnStandings>()
  for (const role of REGISTERED) own.set(role, await readOwnStandings(await playerOf(role)))
  const otherClubs = []
  for (const club of accounts.extraClubs)
    otherClubs.push({ name: club.name, boards: await readBoards(player, club.clubId) })
  return {
    clubOnQueue: await readBoards(queue, accounts.club.clubId),
    clubOnPlayer: await readBoards(player, accounts.club.clubId),
    rotra: await readBoards(player),
    otherClubs,
    own,
  }
}

/** One match from Add to Main Queue to its result; Auto Queue puts it On court. */
async function play(live: Engine, match: Played) {
  const { api, sessionId } = live
  await live.refresh()
  const { autoPlaced } = await api.transferDrafts(sessionId, live.queue, [
    {
      format: 'doubles',
      teamA: match.teamA.map(rosterId),
      teamB: match.teamB.map(rosterId),
      mode: 'fewest',
    },
  ])
  expect(autoPlaced, 'Auto Queue puts the match On court').toHaveLength(1)
  const { id } = must(autoPlaced[0], 'match On court')
  const started = await api.sendStart(sessionId, id)
  expect(started.status, JSON.stringify(started.body)).toBe(200)
  if (match.sub)
    await api.substitute(
      sessionId,
      id,
      rosterId(match.sub.out),
      rosterId(match.sub.in),
      match.sub.credit,
    )
  if (match.outcome === 'invalid') await api.invalid(sessionId, id)
  else await api.result(sessionId, id, match.outcome)
}

test.beforeEach(() => test.setTimeout(5 * MINUTE))

test.beforeAll(async () => {
  test.setTimeout(10 * MINUTE)
  qm = await asQueueMaster()
  visitor = await anonymous('player')
  const api = new QueueMasterApi(qm)
  const startAt = startInsideOnePeriod(
    await api.busyWindows(),
    (await readClock('queue')).nowMs + 5 * MINUTE,
    SHAPE.hours * 60 * MINUTE + MINUTE,
  )
  engine = new Engine(
    config({ id: 'REG-50', scenario: 'standings and leaderboards', shape: SHAPE, startAt }),
    api,
  )
  pool = new PlayerPool(engine)
  await engine.setup()
  await assignRoles(engine, pool)

  before = await takeSnapshot()
  for (const match of MATCHES) await play(engine, match)
  await engine.finish()
  expect(engine.failures, 'Session done').toEqual([])
  // Without this the leaderboards would rightly not move at all (D-2026-12-14-02, D-2026-11-20-02).
  const { recordGames } = await qm.get<{ recordGames: boolean }>(
    `/api/sessions/${engine.sessionId}/finalization`,
  )
  expect(recordGames, 'the session finished ranked').toBe(true)
  // Results are not published yet: the leaderboards do not wait for it (Results module, Publishing).
  after = await takeSnapshot()
  for (const period of PERIODS)
    expect(after.rotra[period].periodStart, `${period}: both reads are of one period`).toBe(
      before.rotra[period].periodStart,
    )
})

test.afterAll(async () => {
  await pool?.dispose()
  await engine?.abandon()
  await visitor?.dispose()
  await qm?.dispose()
})

/** Holds a whole club list to: the tracked players moved by their delta, everyone else not at all. */
function expectClubRise(from: Board, to: Board, label: string) {
  // An absent player has no record only while the list is not cut at the top 50.
  expect(from.rows.length, `${label}: the list is not full`).toBeLessThan(50)
  expect(to.rows.length, `${label}: the list is not full`).toBeLessThan(50)
  const expected = recordsByName(from)
  for (const role of REGISTERED) {
    const delta = must(LEADERBOARD_DELTA[role], role)
    // "A player enters the period's standings with their first qualifying match, including a loss."
    if (delta.wins + delta.losses)
      expected.set(fullName(role), added(expected.get(fullName(role)) ?? NOTHING, delta))
  }
  const sorted = (records: Map<string, WinLoss>) =>
    Object.fromEntries([...records].sort(([a], [b]) => a.localeCompare(b)))
  expect(sorted(recordsByName(to)), `${label}: wins and losses`).toEqual(sorted(expected))
}

test('REG-50 session standings: counted games only, documented order, shared positions without gaps', async () => {
  const { snapshot } = await results()
  const rows = must(snapshot?.standings, 'saved standings')
  const roleOf = new Map([...rosterIds].map(([role, id]) => [id, role]))

  // Exactly the players with a counted game, each with their position, wins, losses and games.
  // Results module: Session standings, Credited substitutes. Matches module: Substitutions, Invalid match.
  expect(
    Object.fromEntries(
      rows.map(({ sessionPlayerId, position, wins, losses, games }) => [
        roleOf.get(sessionPlayerId) ?? sessionPlayerId,
        { position, wins, losses, games },
      ]),
    ),
  ).toEqual(
    Object.fromEntries(
      Object.entries(STANDINGS).map(([role, row]) => [
        role,
        { ...row, games: row.wins + row.losses },
      ]),
    ),
  )
  expect(rows, 'one row per player').toHaveLength(Object.keys(STANDINGS).length)

  // Listed in position order; the name only orders the players inside a shared position.
  const listed = rows.map(({ position, name }) => ({ position, name }))
  expect(listed).toEqual(
    [...listed].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'en')),
  )
})

test('REG-51 an invalid match and both players of a mid-game substitution add nothing to the leaderboards', async () => {
  // Ranking module, Overall leaderboard: "Exclude … either side of a mid-game substitution for the
  // affected slot, and invalid matches". What counts: excluded "even when the Queue Master gave one of
  // them the game for the session" (r12 coming in, r8 going off), unlike the session standings.
  const roles = { r6: 'invalid', r7: 'invalid', r8: 'out', r11: 'in and out', r12: 'in' }
  for (const [role, why] of Object.entries(roles)) {
    const [was, is] = [must(before.own.get(role), role), must(after.own.get(role), role)]
    for (const period of PERIODS) {
      const label = `${role} (${why}), ${period}`
      expect({ wins: is[period].wins, losses: is[period].losses }, `ROTRA, ${label}`).toEqual({
        wins: was[period].wins,
        losses: was[period].losses,
      })
      expect(
        recordsByName(after.clubOnQueue[period]).get(fullName(role)),
        `club, ${label}`,
      ).toEqual(recordsByName(before.clubOnQueue[period]).get(fullName(role)))
    }
  }
})

test("REG-52 club leaderboard on Queue and Player: rises by exactly the session's wins and losses", async () => {
  // Ranking module, Club leaderboard: the ROTRA leaderboard's periods, counting and shared places,
  // over the club's own sessions.
  for (const period of PERIODS)
    for (const [app, from, to] of [
      ['Queue', before.clubOnQueue[period], after.clubOnQueue[period]],
      ['Player', before.clubOnPlayer[period], after.clubOnPlayer[period]],
    ] as const) {
      expectClubRise(from, to, `${app}, ${period}`)
      expect(summary(to), `${app}, ${period}: order and places`).toEqual(
        summary(inDocumentedOrder(to)),
      )
    }
})

test("REG-53 ROTRA leaderboard: rises by exactly the session's, own standing, search finds a Private player", async () => {
  for (const period of PERIODS) {
    const [from, to] = [before.rotra[period], after.rotra[period]]
    const listed = new Map(to.rows.map((row) => [row.fullName, row]))
    // Ranking module, Overall leaderboard: what counts, and sharing or not sharing results changes
    // nothing ("counts even without … published standings").
    for (const role of REGISTERED) {
      const own = must(after.own.get(role), role)[period]
      expect({ wins: own.wins, losses: own.losses }, `${role}, ${period}: own standing`).toEqual(
        added(must(before.own.get(role), role)[period], must(LEADERBOARD_DELTA[role], role)),
      )
      // A player on the list shows there with the same place, wins and losses.
      const row = listed.get(fullName(role))
      // A list cut at the top 50 may leave them out; a shorter one lists everyone with a match.
      if (to.rows.length < 50)
        expect(!!row, `${role}, ${period}: listed`).toBe(own.wins + own.losses > 0)
      if (row)
        expect(
          { position: row.position, wins: row.wins, losses: row.losses },
          `${role}, ${period}: the list agrees with the own standing`,
        ).toEqual({ position: own.position, wins: own.wins, losses: own.losses })
    }
    // Nobody else's wins or losses changed, and nobody else came or went. Both reads' names are walked;
    // a player may be in only one of them when the list without them is cut at the top 50.
    const tracked = new Set(REGISTERED.map(fullName))
    const [was, is] = [recordsByName(from), recordsByName(to)]
    for (const name of new Set([...was.keys(), ...is.keys()])) {
      if (tracked.has(name)) continue
      if (!was.has(name) && from.rows.length >= 50) continue
      if (!is.has(name) && to.rows.length >= 50) continue
      expect(is.get(name), `${name}, ${period}: not in the session`).toEqual(was.get(name))
    }
    // Most wins, then higher win rate; shared places without gaps.
    expect(summary(to), `${period}: order and places`).toEqual(summary(inDocumentedOrder(to)))
  }

  // Full names and pictures (D-2026-11-25-04): the name search finds every listed player, whatever
  // their visibility. r1's own visibility is read, not set (Private is the default).
  const { profile } = await (await playerOf('r1')).get<{ profile: { profileVisibility: string } }>(
    '/api/me/profile',
  )
  expect(profile.profileVisibility, 'r1 is a Private player').toBe('private')
  const row = after.rotra.year.rows.find((entry) => entry.fullName === fullName('r1'))
  expect(row, 'r1 is on the Top annual list').toBeDefined()
  const { hits } = await must(visitor, 'visitor').get<{ hits: Board['rows'] }>(
    `/api/leaderboard/search?period=year&q=${encodeURIComponent(fullName('r1'))}`,
  )
  expect(
    hits.map(({ position, wins, losses, ...hit }) => [hit.fullName, position, wins, losses]),
  ).toEqual([[fullName('r1'), row?.position, row?.wins, row?.losses]])
})

test("REG-54 the other clubs' leaderboards do not change", async () => {
  // Ranking module, Club leaderboard: "only standard-match wins and losses in that club's own sessions".
  expect(after.otherClubs.length, 'other seeded clubs').toBeGreaterThan(0)
  for (const [i, club] of after.otherClubs.entries())
    for (const period of PERIODS)
      expect(summary(club.boards[period]), `${club.name}, ${period}`).toEqual(
        summary(must(before.otherClubs[i], club.name).boards[period]),
      )
})

test("REG-55 a player's session share: no position before the club publishes, their position and W–L after", async () => {
  const { sessionId } = must(engine, 'session')
  type Share = { published: boolean; position: number | null; games: Record<string, unknown> }
  type History = {
    games: { id: string; games: { id: string; counting: string; result: 'won' | 'lost' }[] }[]
  }
  const share = async (role: Role) =>
    (await playerOf(role)).get<Share>(`/api/me/sessions/${sessionId}/share`)
  /** W–L of the player's full games in this session, from the read the share card takes it from. */
  const winLoss = async (role: Role) => {
    const id = readAccounts().players.find((p) => p.fullName === fullName(role))?.playerId
    const { games } = await (await playerOf(role)).get<History>(`/api/players/${id}/games`)
    const own = must(
      games.find((s) => s.id === sessionId),
      `history of ${role}`,
    ).games.filter((g) => g.counting !== 'partial')
    const wins = own.filter((g) => g.result === 'won').length
    return { ids: own.map((g) => g.id).sort(), record: { wins, losses: own.length - wins } }
  }
  // r1 shares position 1 and was in the invalid match too; r10 is last with no win.
  const roles = ['r1', 'r10'] as const

  // Before: Share result waits for the club (Ranking module, What a player may share, "Published
  // only"). The player's own games may be shared earlier (D-2026-11-13-06), so `games` is not held to
  // be empty here.
  expect((await results()).publication, 'results start private').toBeNull()
  for (const role of roles) {
    const { published, position } = await share(role)
    expect({ published, position }, `${role} before publishing`).toEqual({
      published: false,
      position: null,
    })
  }

  // Publish Standings only (Results module, Publishing: at least one selection, Off Day off).
  const published = await must(qm, 'Queue Master').post<{
    slides: string[]
    includeOffDay: boolean
  }>(`/api/sessions/${sessionId}/results/publication`, {
    commandId: randomUUID(),
    slides: ['standings'],
    includeOffDay: false,
  })
  expect({ slides: published.slides, includeOffDay: published.includeOffDay }).toEqual({
    slides: ['standings'],
    includeOffDay: false,
  })
  expect((await results()).publication).toMatchObject({
    state: 'published',
    publishedSlides: ['standings'],
    includeOffDay: false,
  })

  // After: "their result in a session (position in the published Standings, games, W–L)" (Ranking
  // module, What a player may share). The share read carries the position; W–L is in the history.
  for (const role of roles) {
    const { position, wins, losses } = must(STANDINGS[role], role)
    const after = await share(role)
    expect({ published: after.published, position: after.position }, role).toEqual({
      published: true,
      position,
    })
    const { ids, record } = await winLoss(role)
    expect(record, `${role} W–L`).toEqual({ wins, losses })
    // The share names the people of exactly those games ("their games in a session", same section).
    // The invalid match is not one: "Invalid matches count for no one" (Results module, Standings).
    expect(Object.keys(after.games).sort(), `${role} games`).toEqual(ids)
  }
})
