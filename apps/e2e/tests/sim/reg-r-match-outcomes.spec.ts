import type { ApiReply, AppClient } from '../../src/api/client.ts'
import {
  type OutcomeSession,
  type Refusal,
  type Result,
  startOutcomeSession,
} from '../../src/api/match-outcomes.ts'
import { licensedClub } from '../../src/api/saved-players.ts'
import { ensureVenue } from '../../src/api/schedule.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * A match's outcome, Done or Invalid, is permanent, and a Playing match blocks Session done.
 *
 * Sources, named with their line at each test:
 * - [matches] docs/business_logic/product/queue/modules/matches/README.md
 * - [sessions] docs/business_logic/product/queue/modules/sessions/README.md
 * - [dialogs] docs/screens/product/dialogs.md
 * - [terms] docs/product-terms.md
 *
 * A refused outcome is kept as a sync conflict, and an open one blocks Session done, so the tests that
 * send one to a running session read the counted games from the Session done review and leave the
 * session to be marked invalid. The file has one club of its own, and every session has new guests.
 */

let queue: AppClient
let venueId: string
let session: OutcomeSession | undefined

test.beforeAll(async () => {
  const admin = await asAdmin()
  try {
    queue = (await licensedClub(admin, 'match outcomes')).queue
  } finally {
    await admin.dispose()
  }
  venueId = await ensureVenue(queue, 'Outcomes Hall')
})
test.afterEach(async () => {
  const last = session
  session = undefined
  await last?.end()
})
test.afterAll(async () => {
  await queue?.dispose()
  // startOutcomeSession() moves the server clock ahead.
  await resetClock()
})

async function newSession(id: string) {
  session = await startOutcomeSession(queue, venueId, `${id} outcomes`)
  return session
}

const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`
function expectAccepted(what: string, reply: ApiReply) {
  expect(reply.status, `${what}: ${shown(reply)}`).toBe(200)
}
function expectRefused(
  what: string,
  reply: ApiReply<Refusal>,
  status: number,
  code: string,
  field: string,
) {
  expect(reply.status, `${what} is refused: ${shown(reply)}`).toBe(status)
  expect(reply.body.error.code, what).toBe(code)
  expect(Object.keys(reply.body.error.fields ?? {}), `${what}: ${shown(reply)}`).toEqual([field])
}

/** The stored decision of a Done match; scores that were not sent are stored as no score. */
const done = ({ winner, scoreA, scoreB }: Result) => ({
  state: 'completed',
  decision: {
    kind: 'completed',
    winningTeam: winner,
    teamAScore: scoreA ?? null,
    teamBScore: scoreB ?? null,
  },
})
const INVALID = {
  state: 'invalid',
  decision: { kind: 'invalid', winningTeam: null, teamAScore: null, teamBScore: null },
}
/** The same number of counted games for each of the four players. */
const gamesEach = ({ teamA, teamB }: OutcomeSession, games: number) =>
  Object.fromEntries([...teamA, ...teamB].map((id) => [id, games]))

/** The saved standings as wins, losses and games by roster id. */
async function standings(live: OutcomeSession) {
  const { snapshot } = await live.results()
  expect(snapshot, 'Session done saved the standings').not.toBeNull()
  return Object.fromEntries(
    (snapshot?.standings ?? []).map((s) => [
      s.sessionPlayerId,
      { wins: s.wins, losses: s.losses, games: s.games },
    ]),
  )
}
/** One counted game won by Team A. */
const teamAWonOnce = ({ teamA, teamB }: OutcomeSession) =>
  Object.fromEntries([
    ...teamA.map((id) => [id, { wins: 1, losses: 0, games: 1 }]),
    ...teamB.map((id) => [id, { wins: 0, losses: 1, games: 1 }]),
  ])

async function finishSession(live: OutcomeSession) {
  const reply = await live.sendSessionDone()
  expectAccepted('Session done', reply)
  expect(reply.body.status.accepted, 'the finalization is committed').toBe(true)
  expect(await live.state(), 'session state').toBe('completed')
}

// [matches:31] "Done / Invalid | Permanent outcome"; [matches:113] "the winner and any submitted scores
// … are permanent. Neither the operator nor Admin can edit them."
test('REG-105 a different result for a Done match is refused, and the winner and scores stay', async () => {
  const live = await newSession('REG-105')
  const matchId = await live.startMatch()
  const first: Result = { winner: 'A', scoreA: 31, scoreB: 24 }
  expectAccepted('Match done', await live.sendResult(matchId, first))
  const stored = await live.match(matchId)
  expect(stored).toMatchObject(done(first))

  // Each is a valid result by itself (REG-108 has the like accepted), so only the stored one refuses it.
  const others: [string, Result][] = [
    ['the other winner', { winner: 'B' }],
    ['the other winner with scores', { winner: 'B', scoreA: 24, scoreB: 31 }],
    ['the same winner with another score', { winner: 'A', scoreA: 31, scoreB: 20 }],
  ]
  for (const [what, other] of others) {
    expectRefused(what, await live.sendResult(matchId, other), 409, 'conflict', 'match')
    expect(await live.match(matchId), `the stored record after ${what}`).toEqual(stored)
  }
  expect(await live.games(), 'counted games').toEqual(gamesEach(live, 1))
})

// [dialogs:79] "After durable success there is no Undo, Change score, Add score later, or Admin
// correction."
test('REG-105b scores cannot be added later to a match that was Done with the winner only', async () => {
  const live = await newSession('REG-105b')
  const matchId = await live.startMatch()
  expectAccepted('Match done', await live.sendResult(matchId, { winner: 'A' }))
  const stored = await live.match(matchId)
  expect(stored).toMatchObject(done({ winner: 'A' }))

  const reply = await live.sendResult(matchId, { winner: 'A', scoreA: 31, scoreB: 24 })
  expectRefused('a score added later', reply, 409, 'conflict', 'match')
  expect(await live.match(matchId), 'the stored record').toEqual(stored)
})

// [matches:113] as REG-105. What the server answers to the identical result is not decided, so only the
// stored record is checked.
test('REG-105c the identical result sent again leaves the stored record of a Done match unchanged', async () => {
  const live = await newSession('REG-105c')
  const matchId = await live.startMatch()
  const result: Result = { winner: 'B', scoreA: 18, scoreB: 31 }
  expectAccepted('Match done', await live.sendResult(matchId, result))
  const stored = await live.match(matchId)
  expect(stored).toMatchObject(done(result))

  await live.sendResult(matchId, result)
  expect(await live.match(matchId), 'the stored record').toEqual(stored)
  expect(await live.games(), 'the game counts once').toEqual(gamesEach(live, 1))
})

// [matches:31] "Done / Invalid | Permanent outcome"; [terms:213] Match done: "Confirmed winner
// (+ optional score). Permanent".
test('REG-106 Mark invalid on a Done match is refused, and the match stays Done with its result', async () => {
  const live = await newSession('REG-106')
  const matchId = await live.startMatch()
  const result: Result = { winner: 'B', scoreA: 24, scoreB: 31 }
  expectAccepted('Match done', await live.sendResult(matchId, result))
  const stored = await live.match(matchId)
  expect(stored).toMatchObject(done(result))

  expectRefused('Mark invalid', await live.sendMarkInvalid(matchId), 409, 'conflict', 'match')
  expect(await live.match(matchId), 'the stored record').toEqual(stored)
  expect(await live.games(), 'the game still counts').toEqual(gamesEach(live, 1))
})

// [matches:151] "mark it invalid …. That decision is also permanent." [matches:153] "An invalid match
// frees court(s), records no game played, no win, no loss".
test('REG-107 a result for an Invalid match is refused, and the match stays Invalid with no game, winner or score', async () => {
  const live = await newSession('REG-107')
  const matchId = await live.startMatch()
  expectAccepted('Mark invalid', await live.sendMarkInvalid(matchId))
  const stored = await live.match(matchId)
  expect(stored).toMatchObject(INVALID)
  expect(await live.games(), 'counted games').toEqual(gamesEach(live, 0))

  for (const result of [{ winner: 'A' }, { winner: 'B', scoreA: 24, scoreB: 31 }] as Result[]) {
    const what = `a win for Team ${result.winner}`
    expectRefused(what, await live.sendResult(matchId, result), 409, 'conflict', 'match')
    expect(await live.match(matchId), `the stored record after ${what}`).toEqual(stored)
    expect(await live.games(), `counted games after ${what}`).toEqual(gamesEach(live, 0))
  }
})

// [matches:31,113,151,153] as REG-105 to REG-107. Here the standings saved at Session done show the wins
// and losses themselves.
test('REG-107b after Session done a Done and an Invalid match still refuse another outcome, and the standings stay', async () => {
  const live = await newSession('REG-107b')
  const doneId = await live.startMatch()
  expectAccepted('Match done', await live.sendResult(doneId, { winner: 'A' }))
  const invalidId = await live.startMatch()
  expectAccepted('Mark invalid', await live.sendMarkInvalid(invalidId))
  await finishSession(live)

  const stored = { done: await live.match(doneId), invalid: await live.match(invalidId) }
  expect(stored).toMatchObject({ done: done({ winner: 'A' }), invalid: INVALID })
  // Only the Done match counts, for the same four players.
  expect(await standings(live)).toEqual(teamAWonOnce(live))

  const attempts: [string, () => Promise<ApiReply<Refusal>>][] = [
    ['another winner for the Done match', () => live.sendResult(doneId, { winner: 'B' })],
    ['Mark invalid on the Done match', () => live.sendMarkInvalid(doneId)],
    ['a winner for the Invalid match', () => live.sendResult(invalidId, { winner: 'B' })],
  ]
  for (const [what, send] of attempts) {
    expectRefused(what, await send(), 422, 'invalid', 'state')
    expect(
      { done: await live.match(doneId), invalid: await live.match(invalidId) },
      `the stored records after ${what}`,
    ).toEqual(stored)
    expect(await standings(live), `standings after ${what}`).toEqual(teamAWonOnce(live))
  }
})

// [matches:79] "Scores are optional supporting data, never a condition for ordinary game completion. A
// winner must be declared."
test('REG-108 Match done needs a winner: without one it is refused, with or without scores', async () => {
  const live = await newSession('REG-108')
  const matchId = await live.startMatch()
  const playing = await live.match(matchId)
  expect(playing).toEqual({ state: 'active', endedAt: null, decision: null })

  for (const result of [{ winner: null }, { winner: null, scoreA: 31, scoreB: 24 }] as Result[]) {
    const what = result.scoreA === undefined ? 'no winner and no score' : 'scores and no winner'
    expectRefused(what, await live.sendResult(matchId, result), 422, 'invalid', 'result')
    expect(await live.match(matchId), `the match is still Playing after ${what}`).toEqual(playing)
  }

  // The refusals decided nothing: the winner alone is then accepted, with no score stored.
  expectAccepted('Match done, winner only', await live.sendResult(matchId, { winner: 'B' }))
  expect(await live.match(matchId)).toMatchObject(done({ winner: 'B' }))
})

// [matches:79] as REG-108; [matches:97,99] the winning score is 31, or 2 ahead after 30–30 (a real session
// reads as 16/31, [matches:85]).
test('REG-108b Match done with a winner and scores is accepted, and the scores read back', async () => {
  const live = await newSession('REG-108b')
  for (const result of [
    { winner: 'A', scoreA: 31, scoreB: 24 },
    { winner: 'B', scoreA: 31, scoreB: 33 },
  ] as Result[]) {
    const matchId = await live.startMatch()
    expectAccepted('Match done with scores', await live.sendResult(matchId, result))
    expect(await live.match(matchId)).toMatchObject(done(result))
  }
})

/** Session done is refused for the one Playing match, and it finalized nothing. */
async function expectBlockedByPlaying(live: OutcomeSession, matchId: string) {
  const playing = await live.match(matchId)
  expect(playing).toEqual({ state: 'active', endedAt: null, decision: null })
  const review = await live.review()
  expect(review.activeMatches, 'matches Playing in the review').toBe(1)
  expect(review.blocking, 'what blocks Session done').toEqual(['active_matches'])

  expectRefused('Session done', await live.sendSessionDone(), 409, 'conflict', 'active_matches')
  expect(await live.state(), 'session state').toBe('active')
  expect(await live.match(matchId), 'the match is still Playing').toEqual(playing)
  expect((await live.sendFinalizationRead()).status, 'there is no finalization').toBe(404)
  expect((await live.results()).snapshot, 'no standings were saved').toBeNull()
}

// [sessions:235] "Any Playing match blocks it: the operator must finish or invalidate it first."
test('REG-109 Session done is refused while a match is Playing, and succeeds after its Match done', async () => {
  const live = await newSession('REG-109')
  const matchId = await live.startMatch()
  await expectBlockedByPlaying(live, matchId)

  expectAccepted('Match done', await live.sendResult(matchId, { winner: 'A' }))
  await finishSession(live)
  expect(await live.match(matchId)).toMatchObject(done({ winner: 'A' }))
  expect(await standings(live)).toEqual(teamAWonOnce(live))
})

// [sessions:235] as REG-109; [matches:153] an invalid match records no game, no win and no loss.
test('REG-110 Session done is refused while a match is Playing, and succeeds after Mark invalid, with no game for anyone', async () => {
  const live = await newSession('REG-110')
  const matchId = await live.startMatch()
  await expectBlockedByPlaying(live, matchId)

  expectAccepted('Mark invalid', await live.sendMarkInvalid(matchId))
  await finishSession(live)
  expect(await live.match(matchId)).toMatchObject(INVALID)
  expect(await standings(live), 'nobody has a counted game').toEqual({})
})
