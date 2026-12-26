import {
  AwardClub,
  type Awards,
  type ClubPlayer,
  type Four,
  firstDay,
  type Game,
} from '../../src/api/awards.ts'
import { unique } from '../../src/api/clubs.ts'
import { MINUTE } from '../../src/api/licenses.ts'
import { lookup, newEmail } from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'

/**
 * Session awards: who can be MVP, and who Most Improved and Off Day name.
 *
 * Sources, named at each expectation:
 * - [results] docs/business_logic/product/queue/modules/results/README.md, with its section
 * - D-2026-11-11-05 docs/mvp/decisions/2026-11-11.md: the Most Improved and Off Day formula is approved
 *   as is for v1; docs/business_logic/product/open-decisions.md (Awards) keeps five earlier club sessions
 *   within the window, and two counted games for MVP
 *
 * Not decided, so not checked: who is MVP, any MVP score, ties, the order of the Off Day list, and
 * whether Most Improved and Off Day need two counted games tonight (everyone here has at least two).
 *
 * One new club plays a calendar of sessions, made once by moving the clock forward. Players come in
 * fours who only meet each other, and each four has one "tonight" of its own, so no test's tonight is an
 * earlier session of another test's players:
 *
 *   day 0         one session for the four of REG-122: more than three months before their tonight
 *   day 25        one session for the four of REG-122b: less than three months before theirs
 *   day 88        one session at another club for the players of REG-123
 *   day 89        one session marked invalid for the four of REG-123b
 *   days 90-94    five sessions; the fours that must have only four of them miss day 90
 *   days 100-112  one tonight per test
 */
const DAYS = { old: 0, near: 25, otherClub: 88, invalid: 89, first: 90, tonight: 100 }

type Winners = [number, number]
/** Who won each match of a four's five earlier sessions, in order; every session has as many matches. */
type History = Winners[]
const times = (n: number, winners: Winners): History => Array.from({ length: n }, () => winners)
/** Players 1 and 2 lose every match and players 3 and 4 win every one: win rates 0, 0, 1 and 1. */
const LOPSIDED = times(5, [3, 4])
/** Wins of players 1 to 4 out of five: 3, 1, 2, 4. */
const OWN: History = [...times(3, [1, 4]), [3, 4], [2, 3]]
/** Wins of players 1 to 4 out of ten: 1, 9, 7, 3. */
const ON_THRESHOLD: History = [...times(6, [2, 3]), [1, 2], ...times(2, [2, 4]), [3, 4]]
/** Wins of players 1 to 4 out of twenty: 9, 11, 10, 10. */
const RISE: History = [
  ...times(3, [1, 2]),
  ...times(3, [1, 3]),
  ...times(3, [1, 4]),
  ...times(4, [2, 3]),
  ...times(4, [2, 4]),
  ...times(3, [3, 4]),
]
/** Wins of players 1 to 4 out of ten: 5, 5, 3, 7. */
const DROP: History = [
  ...times(3, [1, 4]),
  ...times(2, [2, 4]),
  ...times(2, [3, 4]),
  ...times(2, [1, 2]),
  [2, 3],
]
/** Wins of players 1 to 4 out of five: 2, 1, 5, 2. */
const BELOW_THRESHOLD: History = [
  [3, 1],
  [3, 1],
  [3, 2],
  [3, 4],
  [3, 4],
]

const at = (four: Four, n: number) => four[n - 1] as ClubPlayer
/** One match of a four, won by these two. */
function won(four: Four, [a, b]: [number, number]): Game {
  const [c, d] = [1, 2, 3, 4].filter((n) => n !== a && n !== b) as [number, number]
  return { winners: [at(four, a), at(four, b)], losers: [at(four, c), at(four, d)] }
}
/**
 * After LOPSIDED, tonight 1 wins both games (+1), 2 and 3 win one of two (+0.5 and −0.5) and 4 none
 * (−1). With enough history Most Improved is 1 and Off Day lists 3 and 4, with no ties.
 */
const turnaround = (four: Four) => [won(four, [1, 2]), won(four, [1, 3])]
/** Tonight's wins of players 1 to 4 out of five, after RISE or DROP: 3, 3, 2, 2. */
const fiveGames = (four: Four) => [
  won(four, [1, 2]),
  won(four, [1, 2]),
  won(four, [1, 3]),
  won(four, [2, 4]),
  won(four, [3, 4]),
]
/** Tonight's wins of players 1 to 4 out of four, after OWN: 3, 1, 2, 2. */
const ownGames = (four: Four) => [
  won(four, [1, 2]),
  won(four, [1, 4]),
  won(four, [1, 3]),
  won(four, [3, 4]),
]

let club: AwardClub | undefined
let otherClub: AwardClub | undefined
type Fours = Record<
  | 'none'
  | 'beginner'
  | 'advanced'
  | 'five'
  | 'exact'
  | 'rise'
  | 'drop'
  | 'below'
  | 'own'
  | 'four'
  | 'ownFour'
  | 'old'
  | 'near'
  | 'elsewhere'
  | 'invalid',
  Four
>
let fours: Fours
/** Each home player's wins and games in the five sessions of days 90-94, from their saved standings. */
const earlier = new Map<string, { wins: number; games: number }>()
const earlierOf = (four: Four) =>
  four.map(({ clubPlayerId }) => {
    const { wins, games } = earlier.get(clubPlayerId) ?? { wins: 0, games: 0 }
    return `${wins}/${games}`
  })

function home() {
  if (!club) throw new Error('[e2e] the club was not set up')
  return club
}

/** Who the results name; labels are the players' names. */
const named = ({ mostImproved, offDay }: Awards) => ({
  mostImproved: mostImproved?.name ?? null,
  offDay: offDay.map((row) => row.name).sort(),
})
const NOBODY = { mostImproved: null, offDay: [] }

/** Tonight's games are in the results, so an empty award is not an empty session. */
function expectPlayed({ standings }: Awards, records: [ClubPlayer, number, number][]) {
  const of = new Map(standings.map((row) => [row.clubPlayerId, row]))
  for (const [player, wins, losses] of records)
    expect(of.get(player.clubPlayerId), `${player.name} tonight`).toMatchObject({ wins, losses })
}
const expectTurnaround = (awards: Awards, four: Four) =>
  expectPlayed(awards, [
    [four[0], 2, 0],
    [four[1], 1, 1],
    [four[2], 1, 1],
    [four[3], 0, 2],
  ])

const expectFiveGames = (awards: Awards, four: Four) =>
  expectPlayed(awards, [
    [four[0], 3, 2],
    [four[1], 3, 2],
    [four[2], 2, 3],
    [four[3], 2, 3],
  ])

/**
 * Plays a test's own tonight; `n` is its place in the calendar. It rises in file order: Go refuses a
 * sign-in from a later day, so the clock never goes back between two sessions.
 */
async function tonight(n: number, players: ClubPlayer[], games: Game[]) {
  return home().awards(await home().play(DAYS.tonight + n, players, games))
}

test.beforeEach(() => test.setTimeout(3 * MINUTE))

test.beforeAll(async () => {
  test.setTimeout(10 * MINUTE)
  const dayZero = firstDay()
  const admin = await asAdmin()
  try {
    club = await AwardClub.add(admin, 'home', dayZero)
    otherClub = await AwardClub.add(admin, 'other', dayZero)
  } finally {
    await admin.dispose()
  }

  // The four of REG-123 are unclaimed players (with an email), so both clubs save the same people.
  const elsewhere: ClubPlayer[] = []
  const elsewhereThere: ClubPlayer[] = []
  const id = unique()
  for (const n of [1, 2, 3, 4]) {
    const email = newEmail()
    const player = await club.savePlayer(`Elsewhere ${n} ${id}`, 'intermediate_mid', email)
    const found = (await lookup(otherClub.client, email)).players
    expect(found, `Player lookup finds ${player.name}`).toHaveLength(1)
    const there = await otherClub.saveFound(player, found[0]?.id ?? '')
    const rtrId = await club.rtrIdOf(player)
    expect(rtrId, `${player.name} has an RTR ID`).toBeTruthy()
    expect(await otherClub.rtrIdOf(there), 'the same person at both clubs').toBe(rtrId)
    elsewhere.push(player)
    elsewhereThere.push(there)
  }
  fours = {
    none: await club.saveFour('None'),
    beginner: await club.saveFour('Beginner', 'beginner_low'),
    advanced: await club.saveFour('Advanced', 'advanced_high'),
    five: await club.saveFour('Five'),
    exact: await club.saveFour('Exact'),
    rise: await club.saveFour('Rise'),
    drop: await club.saveFour('Drop'),
    below: await club.saveFour('Below'),
    own: await club.saveFour('Own'),
    four: await club.saveFour('Four'),
    ownFour: await club.saveFour('OwnFour'),
    old: await club.saveFour('Old'),
    near: await club.saveFour('Near'),
    invalid: await club.saveFour('Invalid'),
    elsewhere: elsewhere as Four,
  }

  // The one session that sets REG-122, REG-122b, REG-123 and REG-123b apart: the same match each time.
  // Twelve more players Present, who play no match, keep a session ranked (at least 2 courts and 16 players,
  // D-2026-12-14-02), like the five below: being old or at another club is then the only difference.
  const lopsided = (four: Four) => [won(four, [3, 4])]
  const playRanked = async (at: AwardClub, day: number, players: ClubPlayer[], games: Game[]) => {
    const sessionId = await at.play(day, players, games)
    expect(await at.ranked(sessionId), `the session on day ${day} is ranked`).toBe(true)
    return sessionId
  }
  const twelve = async (at: AwardClub) => [
    ...(await at.saveFour('Extra')),
    ...(await at.saveFour('Extra')),
    ...(await at.saveFour('Extra')),
  ]
  const [extra, extraThere] = [await twelve(club), await twelve(otherClub)]
  await playRanked(club, DAYS.old, [...fours.old, ...extra], lopsided(fours.old))
  await playRanked(club, DAYS.near, [...fours.near, ...extra], lopsided(fours.near))
  await playRanked(
    otherClub,
    DAYS.otherClub,
    [...elsewhereThere, ...extraThere],
    lopsided(elsewhereThere as Four),
  )
  await club.playInvalid(DAYS.invalid, fours.invalid, lopsided(fours.invalid))

  const all: [Four, History][] = [
    [fours.five, LOPSIDED],
    [fours.exact, ON_THRESHOLD],
    [fours.rise, RISE],
    [fours.drop, DROP],
    [fours.below, BELOW_THRESHOLD],
    [fours.own, OWN],
  ]
  const missFirst: [Four, History][] = [
    fours.four,
    fours.ownFour,
    fours.old,
    fours.near,
    fours.elsewhere,
    fours.invalid,
  ].map((four) => [four, LOPSIDED])
  for (let session = 0; session < 5; session++) {
    const present = session === 0 ? all : [...all, ...missFirst]
    const sessionId = await playRanked(
      club,
      DAYS.first + session,
      present.flatMap(([four]) => four),
      present.flatMap(([four, history]) => {
        const matches = history.length / 5
        return history
          .slice(session * matches, (session + 1) * matches)
          .map((winners) => won(four, winners))
      }),
    )
    for (const { clubPlayerId, wins, games } of (await club.awards(sessionId)).standings) {
      const sum = earlier.get(clubPlayerId) ?? { wins: 0, games: 0 }
      earlier.set(clubPlayerId, { wins: sum.wins + wins, games: sum.games + games })
    }
  }
})

// The clock goes back here too, not only at the end: the hooks run after a timeout as well.
test.afterEach(async () => {
  try {
    await club?.closeOpen()
  } finally {
    await resetClock()
  }
})
test.afterAll(async () => {
  try {
    await club?.closeOpen()
    await otherClub?.closeOpen()
  } finally {
    await club?.dispose()
    await otherClub?.dispose()
    await resetClock()
  }
})

// [results, MVP] "A player needs at least two counted games to be considered. If no one qualifies, the
// slide says there were not enough counted games." [results, Session standings] "Invalid matches count
// for no one."
test('REG-119 no MVP when nobody has two counted games; an invalid match is not a second one', async () => {
  const four = fours.none
  const awards = await tonight(0, four, [
    won(four, [1, 2]),
    { ...won(four, [1, 2]), invalid: true },
  ])
  expectPlayed(awards, [
    [four[0], 1, 0],
    [four[1], 1, 0],
    [four[2], 0, 1],
    [four[3], 0, 1],
  ])
  expect(awards.mvp).toBeNull()
})

// [results, MVP] The same rule, when others do have two counted games.
test('REG-119b a player with one counted game is not MVP, even with the best result of the night', async () => {
  // Beginners beat two much stronger players: by the reference formula that one win is worth more than
  // anything else here, so only the two-game rule keeps `once` from being MVP.
  const [once, regular, onceToo] = fours.beginner
  const [strong, strongToo] = fours.advanced
  const awards = await tonight(
    1,
    [once, regular, onceToo, strong, strongToo],
    [
      { winners: [once, regular], losers: [strong, strongToo] },
      { winners: [strong, strongToo], losers: [regular, onceToo] },
    ],
  )
  expectPlayed(awards, [
    [once, 1, 0],
    [onceToo, 0, 1],
    [regular, 1, 1],
    [strong, 1, 1],
    [strongToo, 1, 1],
  ])
  // Which of the three it is, is not decided.
  expect([regular, strong, strongToo].map((p) => p.clubPlayerId)).toContain(
    awards.mvp?.clubPlayerId,
  )
})

// [results, Most Improved and Off Day] "Require five previous completed sessions at the same club"; "A
// lack of qualifying history may leave these sections empty." REG-121 is the same night with five.
test('REG-120 four earlier sessions are not enough: Most Improved and Off Day are empty', async () => {
  const awards = await tonight(2, fours.four, turnaround(fours.four))
  expectTurnaround(awards, fours.four)
  expect(named(awards)).toEqual(NOBODY)
})

// [results, Reference award formula; D-2026-11-11-05] "Most Improved is the largest rise of at least
// +0.15. Off Day lists everyone with a drop of 0.30 or more."
test('REG-121 with five earlier sessions the largest rise is Most Improved and Off Day lists every big drop', async () => {
  const [first, , third, fourth] = fours.five
  const awards = await tonight(3, fours.five, turnaround(fours.five))
  expectTurnaround(awards, fours.five)
  // Rises: +1 and +0.5. Drops: 0.5 and 1.
  expect(named(awards)).toEqual({
    mostImproved: first.name,
    offDay: [third.name, fourth.name].sort(),
  })
})

// [results, Reference award formula; D-2026-11-11-05] The same sentence: "at least +0.15" and "0.30 or
// more" include the threshold itself.
test('REG-121b a rise of exactly 0.15 is Most Improved and a drop of exactly 0.30 is an Off Day', async () => {
  const four = fours.exact
  expect(earlierOf(four)).toEqual(['1/10', '9/10', '7/10', '3/10'])
  const awards = await tonight(4, four, [
    won(four, [1, 2]),
    won(four, [2, 3]),
    won(four, [2, 3]),
    won(four, [2, 3]),
  ])
  // 1/10 to 1/4 (+0.15); 9/10 to 4/4 (+0.10); 7/10 to 3/4 (+0.05); 3/10 to 0/4 (−0.30).
  expect(named(awards)).toEqual({ mostImproved: four[0].name, offDay: [four[3].name] })
  // These fractions come out exactly on the thresholds in floating point too, so a comparison that
  // leaves the threshold itself out would name nobody.
  expect(awards.mostImproved?.delta).toBe(0.15)
  expect(awards.offDay[0]?.delta).toBe(-0.3)
})

// [results, Reference award formula; D-2026-11-11-05] The same sentence: smaller changes name no one.
test('REG-121c a rise under 0.15 and a drop under 0.30 name no one', async () => {
  const four = fours.below
  const awards = await tonight(5, four, [
    won(four, [3, 1]),
    won(four, [3, 4]),
    won(four, [3, 2]),
    won(four, [1, 4]),
  ])
  // 2/5 to 2/4 (+0.10); 1/5 to 1/4 (+0.05); 5/5 to 3/4 (−0.25); 2/5 to 2/4 (+0.10).
  expectPlayed(awards, [
    [four[0], 2, 2],
    [four[1], 1, 3],
    [four[2], 3, 1],
    [four[3], 2, 2],
  ])
  expect(named(awards)).toEqual(NOBODY)
})

// [results, Reference award formula; D-2026-11-11-05] The same sentence. 3/5 − 9/20 is 0.15, but
// 0.14999999999999997 in floating point.
test('REG-121d a rise of exactly 0.15 from 9 of 20 to 3 of 5 is Most Improved [known bug: nobody is]', async () => {
  const four = fours.rise
  expect(earlierOf(four)).toEqual(['9/20', '11/20', '10/20', '10/20'])
  const awards = await tonight(6, four, fiveGames(four))
  expectFiveGames(awards, four)
  await knownDefect(
    {
      id: 'REG-121d',
      bug: 'a rise of exactly 0.15 that floating point puts just under it is not Most Improved',
      match: /^nobody is named after a rise from 9\/20 to 3\/5$/,
    },
    async () => {
      const got = named(awards)
      if (!got.mostImproved && !got.offDay.length)
        throw new Error('nobody is named after a rise from 9/20 to 3/5')
      // The others: 11/20 to 3/5 (+0.05); 10/20 to 2/5 (−0.10), twice.
      expect(got).toEqual({ mostImproved: four[0].name, offDay: [] })
    },
  )
})

// [results, Reference award formula; D-2026-11-11-05] The same sentence. 2/5 − 7/10 is −0.30, but
// −0.29999999999999993 in floating point.
test('REG-121e a drop of exactly 0.30 from 7 of 10 to 2 of 5 is an Off Day [known bug: it is not listed]', async () => {
  const four = fours.drop
  expect(earlierOf(four)).toEqual(['5/10', '5/10', '3/10', '7/10'])
  const awards = await tonight(7, four, fiveGames(four))
  expectFiveGames(awards, four)
  await knownDefect(
    {
      id: 'REG-121e',
      bug: 'a drop of exactly 0.30 that floating point puts just under it is not on Off Day',
      match: /^nobody is named after a drop from 7\/10 to 2\/5$/,
    },
    async () => {
      const got = named(awards)
      if (!got.mostImproved && !got.offDay.length)
        throw new Error('nobody is named after a drop from 7/10 to 2/5')
      // The others: 5/10 to 3/5 (+0.10), twice; 3/10 to 2/5 (+0.10).
      expect(got).toEqual({ mostImproved: null, offDay: [four[3].name] })
    },
  )
})

// [results, Most Improved and Off Day] "five previous completed sessions at the same club within the
// preceding three months".
test('REG-122 an earlier session more than three months old does not count toward the five [known bug: it counts]', async () => {
  const [first, , third, fourth] = fours.old
  const awards = await tonight(8, fours.old, turnaround(fours.old))
  expectTurnaround(awards, fours.old)
  const text = ({ mostImproved, offDay }: ReturnType<typeof named>) =>
    `Most Improved: ${mostImproved ?? 'nobody'}; Off Day: ${offDay.join(', ') || 'nobody'}`
  const counted = text({ mostImproved: first.name, offDay: [third.name, fourth.name].sort() })
  await knownDefect(
    {
      id: 'REG-122',
      bug: 'the award baseline reads every earlier session, not only those of the preceding three months',
      // Only the awards that five earlier sessions give are the known bug.
      match: new RegExp(`^${counted}, with a session over three months old counted$`),
    },
    async () => {
      const got = text(named(awards))
      if (got === counted) throw new Error(`${got}, with a session over three months old counted`)
      expect(named(awards)).toEqual(NOBODY)
    },
  )
})

// [results, Most Improved and Off Day] "within the preceding three months": the other side of REG-122.
test('REG-122b an earlier session less than three months old counts toward the five', async () => {
  const [first, , third, fourth] = fours.near
  // The oldest of the five is 84 days before this tonight.
  const awards = await tonight(9, fours.near, turnaround(fours.near))
  expect(named(awards)).toEqual({
    mostImproved: first.name,
    offDay: [third.name, fourth.name].sort(),
  })
})

// [results, Most Improved and Off Day] "at the same club"; "Compare tonight with that club-specific
// history".
test('REG-123 an earlier session at another club does not count toward the five', async () => {
  const awards = await tonight(10, fours.elsewhere, turnaround(fours.elsewhere))
  expectTurnaround(awards, fours.elsewhere)
  expect(named(awards)).toEqual(NOBODY)
})

// [results, Finalization versus publishing] "An invalid session contributes no official player match
// history, games played, wins, losses, or performance"; the five are "completed sessions".
test('REG-123b an earlier session marked invalid does not count toward the five', async () => {
  const awards = await tonight(11, fours.invalid, turnaround(fours.invalid))
  expectTurnaround(awards, fours.invalid)
  expect(named(awards)).toEqual(NOBODY)
})

// [results, Most Improved and Off Day] "exclude the current session from the baseline".
test("REG-124 tonight's session is neither one of the five nor part of the win rate it is compared with", async () => {
  const { own, ownFour } = fours
  const awards = await tonight(12, [...own, ...ownFour], [...ownGames(own), ...turnaround(ownFour)])
  expectTurnaround(awards, ownFour)
  // `ownFour` has four earlier sessions: were tonight the fifth, its first player's rise would be the
  // largest and two of its players would be on Off Day. In `own`, tonight's games in the baseline would
  // shrink 3/5 to 3/4 into 6/9 to 3/4 (+0.08), and 4/5 to 2/4 into 6/9 to 2/4 (−0.17): nobody named.
  expect(named(awards)).toEqual({ mostImproved: own[0].name, offDay: [own[3].name] })
  expect(awards.mostImproved).toMatchObject({ priorSessions: 5, baselineWinRate: 3 / 5 })
  expect(awards.offDay[0]).toMatchObject({ priorSessions: 5, baselineWinRate: 4 / 5 })
})
