import type { AppClient } from '../../src/api/client.ts'
import {
  NIGHT,
  plusNight,
  ROLES,
  ROSTER,
  type ValidityClub,
  type ValiditySession,
  validityClub,
} from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Invalid sessions and not ranked sessions stay out of the leaderboards.
 *
 * Sources, named at each test:
 * - [results] docs/business_logic/product/queue/modules/results/README.md
 * - [sessions] docs/business_logic/product/queue/modules/sessions/README.md
 * - [ranking] docs/business_logic/product/player-information/modules/ranking/README.md
 * - D-… docs/mvp/decisions/
 *
 * Every test has a club and four registered players of its own and plays the same two matches (NIGHT
 * in src/api/session-validity.ts). REG-117 plays them in a ranked session and sees every win and loss
 * arrive through the same reads, so "nothing was added" elsewhere is not a read that never moves.
 * An invalid session keeps its players' holds, which is one more reason nobody is shared.
 */

let admin: AppClient | undefined
let club: ValidityClub | undefined

test.beforeEach(() => test.setTimeout(3 * 60_000))
test.beforeAll(async () => {
  // An earlier spec may have left the clock ahead.
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  try {
    await club?.close()
  } finally {
    club = undefined
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
})

async function newClub(label: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  club = await validityClub(admin, label)
  return club
}

/** Runs `night` and holds the leaderboards to the same periods before and after it. */
async function leaderboardsAround(of: ValidityClub, night: () => Promise<void>) {
  const before = await of.leaderboards()
  await night()
  const after = await of.leaderboards()
  expect(after.periodStarts, 'both reads are of the same periods').toEqual(before.periodStarts)
  return { before: before.records, after: after.records }
}

/** [results] Session standings: most wins, then fewest losses; shared positions, no gaps. */
const STANDINGS = {
  winner: { position: 1, ...NIGHT.winner, games: 2 },
  firstPartner: { position: 2, ...NIGHT.firstPartner, games: 2 },
  secondPartner: { position: 2, ...NIGHT.secondPartner, games: 2 },
  loser: { position: 3, ...NIGHT.loser, games: 2 },
}

/** Each player's history lists the session once, with both its games, their results and `counting`. */
async function expectInHistory(
  of: ValidityClub,
  session: ValiditySession,
  counting: 'counted' | 'not_ranked',
) {
  const matches = await session.completedMatches()
  expect(matches).toHaveLength(2)
  const histories = await of.histories()
  for (const role of ROLES) {
    const entries = histories[role].filter((s) => s.id === session.id)
    expect(entries, `${role}: the session is in the history once`).toHaveLength(1)
    const games = entries[0]?.games ?? []
    expect(games.map((g) => g.id).sort(), `${role}: games`).toEqual(matches)
    expect(
      games.map((g) => g.counting),
      `${role}: counting`,
    ).toEqual([counting, counting])
    expect(
      {
        wins: games.filter((g) => g.result === 'won').length,
        losses: games.filter((g) => g.result === 'lost').length,
      },
      `${role}: wins and losses`,
    ).toEqual(NIGHT[role])
  }
}

/** A finished ranked session, then a running one whose two matches both have a confirmed winner. */
async function rankedThenPlayed(of: ValidityClub) {
  const ranked = await of.prepare()
  await ranked.start()
  await ranked.playNight()
  expect(await ranked.done()).toEqual({ recordGames: true, rankedDowngraded: false })
  const second = await of.prepare()
  await second.start()
  return { ranked, second }
}

test('REG-111 a session marked invalid adds no wins or losses to the ROTRA or Club leaderboard', async () => {
  // [results] "An invalid session contributes no official player match history, games played, wins,
  // losses, or performance"; [ranking] Overall leaderboard: exclude "invalid matches or sessions".
  const own = await newClub('invalid boards')
  const { second } = await rankedThenPlayed(own)
  const { before, after } = await leaderboardsAround(own, async () => {
    await second.playNight()
    expect(await second.completedMatches(), 'counted matches before the mark').toHaveLength(2)
    expect((await second.markInvalid()).state).toBe('invalid')
  })
  expect(await second.state()).toBe('invalid')
  // The players do have a record from the earlier ranked session, and it stays exactly that.
  expect(before.rotra.winner.year).toEqual(NIGHT.winner)
  expect(after).toEqual(before)
})

test('REG-112 an invalid session is absent from game history and has no standings or awards', async () => {
  // [results] as REG-111, and it "has no leaderboard or result slides"; "no match history,
  // standings, or slides". The history is each player's own read.
  const own = await newClub('invalid history')
  const { ranked, second } = await rankedThenPlayed(own)
  await second.playNight()
  const matches = await second.completedMatches()
  expect(matches, 'counted matches before the mark').toHaveLength(2)
  await second.markInvalid()

  await expectInHistory(own, ranked, 'counted')
  const histories = await own.histories()
  for (const role of ROLES) {
    expect(
      histories[role].map((s) => s.id),
      `${role}: only the ranked session`,
    ).toEqual([ranked.id])
    const games = histories[role].flatMap((s) => s.games.map((g) => g.id))
    expect(games.filter((id) => matches.includes(id))).toEqual([])
  }
  // Go answers an invalid session's results with null: no snapshot to hold standings or awards.
  expect((await ranked.results())?.snapshot, 'the ranked session has results').toBeTruthy()
  expect(await second.results()).toBeNull()
})

test('REG-113 Record games off: standings as usual, and the games are in the players’ history', async () => {
  // D-2026-11-20-02, [sessions] Record games: "Match History, standings … player records and each
  // player's history in the Player app" work as in a recorded session.
  const own = await newClub('off results')
  const session = await own.prepare({ recordGames: false })
  await session.start()
  await session.playNight()
  // Off from the start, so Session done turns nothing off.
  expect(await session.done()).toEqual({ recordGames: false, rankedDowngraded: false })
  expect(await session.standings()).toEqual(STANDINGS)
  await expectInHistory(own, session, 'not_ranked')
})

test('REG-113b Record games off: its wins and losses are not on the ROTRA or Club leaderboard', async () => {
  // D-2026-11-20-02; [ranking] Overall leaderboard: exclude "games from a not-ranked session". 2
  // courts and 16 players Present, so only the switch keeps it off.
  const own = await newClub('off boards')
  const session = await own.prepare({ recordGames: false })
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    expect((await session.done()).recordGames).toBe(false)
  })
  expect(await session.liveCourts()).toBe(2)
  expect((await session.read()).presentCount).toBe(ROSTER)
  expect(after).toEqual(before)
})

test('REG-114 Record games changes while Prepared and is fixed once the session is Active', async () => {
  // [sessions] Record games (D-2026-11-18-06): "It can change while the session is Prepared and is
  // fixed once the session starts"; on by default.
  const own = await newClub('switch')
  const session = await own.prepare()
  expect(await session.recordGames()).toBe(true)
  for (const next of [false, true]) {
    expect((await session.sendRecordGames(next)).status, `Prepared: ${next}`).toBe(200)
    expect(await session.recordGames()).toBe(next)
  }
  await session.start()
  const refused = await session.sendRecordGames(false)
  expect(refused.status).toBe(422)
  expect(Object.keys(refused.body.error?.fields ?? {}), 'refused for its state').toEqual(['state'])
  expect(await session.recordGames(), 'still on').toBe(true)
  await session.done()
})

test('REG-114b Record games off cannot be turned on once the session is Active', async () => {
  // [sessions] Record games (D-2026-11-18-06): "fixed once the session starts", so not to on either.
  const own = await newClub('switch off')
  const session = await own.prepare({ recordGames: false })
  await session.start()
  const refused = await session.sendRecordGames(true)
  expect(refused.status).toBe(422)
  expect(Object.keys(refused.body.error?.fields ?? {}), 'refused for its state').toEqual(['state'])
  expect(await session.recordGames(), 'still off').toBe(false)
  await session.done()
})

test('REG-115 2 courts but 15 players present at Session done: finishes not ranked, wins stay off', async () => {
  // D-2026-12-14-02, [sessions] Ranked minimum: 16 or more players present, checked only at Session done.
  // 16 are on the roster; the one who left played no match, so 15 count (REG-118 is the other case).
  const own = await newClub('15 present')
  const session = await own.prepare()
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    await session.guestLeaves()
    expect(await session.liveCourts()).toBe(2)
    expect((await session.read()).presentCount).toBe(ROSTER - 1)
    expect(await session.recordGames(), 'on until Session done').toBe(true)
    expect(await session.done()).toEqual({ recordGames: false, rankedDowngraded: true })
  })
  expect(await session.recordGames()).toBe(false)
  expect(after).toEqual(before)
  // "games and results recorded as usual" (D-2026-12-14-02).
  expect(await session.standings()).toEqual(STANDINGS)
  await expectInHistory(own, session, 'not_ranked')
})

test('REG-116 16 players present on 1 court at Session done: finishes not ranked', async () => {
  // D-2026-12-14-02: at least 2 courts, checked at Session done. A 1 court session cannot be saved with
  // Record games on (REG-116b), so the second court is removed during play.
  const own = await newClub('1 court left')
  const session = await own.prepare()
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    await session.removeCourt()
    expect(await session.liveCourts()).toBe(1)
    expect((await session.read()).presentCount).toBe(ROSTER)
    expect(await session.recordGames(), 'on until Session done').toBe(true)
    expect(await session.done()).toEqual({ recordGames: false, rankedDowngraded: true })
  })
  expect(await session.recordGames()).toBe(false)
  expect(after).toEqual(before)
})

test('REG-116b a session with 1 court is saved with Record games off and finishes not ranked', async () => {
  // D-2026-12-14-02, Session form: "With fewer than 2 courts … saving stores Record games off".
  const own = await newClub('1 court')
  const session = await own.prepare({ courts: 1, recordGames: true })
  expect(await session.recordGames()).toBe(false)
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    expect((await session.read()).presentCount).toBe(ROSTER)
    expect((await session.done()).recordGames).toBe(false)
  })
  expect(after).toEqual(before)
})

test('REG-117 2 courts and 16 players present: stays ranked and its wins and losses count', async () => {
  // D-2026-12-14-02: exactly the minimum; [ranking] Overall leaderboard and Club leaderboard.
  const own = await newClub('ranked')
  const session = await own.prepare()
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    expect(await session.liveCourts()).toBe(2)
    expect((await session.read()).presentCount).toBe(ROSTER)
    expect(await session.done()).toEqual({ recordGames: true, rankedDowngraded: false })
  })
  expect(await session.recordGames()).toBe(true)
  expect(after).toEqual(plusNight(before))
  await expectInHistory(own, session, 'counted')
})

test('REG-118 a player who played and then left still counts toward the 16', async () => {
  // D-2026-12-14-02: a roster entry counts if it "played in any match of this session (a player who
  // played and then left still counts)". Only who left differs from REG-115.
  const own = await newClub('played and left')
  const session = await own.prepare()
  await session.start()
  const { before, after } = await leaderboardsAround(own, async () => {
    await session.playNight()
    await session.playerLeaves('loser')
    expect((await session.read()).presentCount).toBe(ROSTER - 1)
    expect(await session.done()).toEqual({ recordGames: true, rankedDowngraded: false })
  })
  expect(after).toEqual(plusNight(before))
})
