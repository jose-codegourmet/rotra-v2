import { randomUUID } from 'node:crypto'
import { readAccounts } from '../../src/accounts.ts'
import { asQueueMaster } from '../../src/api/sign-in.ts'
import { expect, test } from '../../src/fixtures.ts'
import { sql } from '../../src/postgres.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { eating, injured, invalidMatches, late, subbed } from '../../src/sim/disruptions.ts'
import { Engine, SimClock } from '../../src/sim/engine.ts'
import { config } from '../../src/sim/run.ts'
import { SHAPES, type SimPlugin } from '../../src/sim/scenario.ts'
import { simulateTogether } from '../../src/sim/together.ts'

/**
 * Several clubs' Queue Sessions live at once (src/sim/together.ts): three seeded clubs, one session
 * each, one shared clock. Each session passes its own minimum-games outcome, and the clubs stay
 * apart. The Small session is one hour shorter, so its Session done happens while the others play.
 */
test.beforeEach(() => test.setTimeout(45 * 60_000))

test('REG-36 three clubs live at once, no disruptions: each passes, the clubs stay apart', async () => {
  await simulateTogether([
    config({ id: 'REG-36a', scenario: 'three clubs, Standard', shape: SHAPES.standard }),
    config({ id: 'REG-36b', scenario: 'three clubs, Small', shape: SHAPES.small }),
    config({ id: 'REG-36c', scenario: 'three clubs, Not full', shape: SHAPES.notFull }),
  ])
})

// Each club gets its own plugins: they keep state for one session.
const disrupted = (window: [number, number]): SimPlugin[] => [
  late({ fraction: [0.1, 0.1], minutes: [1, 10] }),
  injured({ count: 1, window }),
  subbed({ count: 1, window }),
  eating({ durations: [10] }),
  invalidMatches({ count: 1, window }),
]

test('REG-37 three clubs live at once, each with disruptions (low end)', async () => {
  await simulateTogether([
    config({
      id: 'REG-37a',
      scenario: 'three clubs disrupted, Standard',
      shape: SHAPES.standard,
      plugins: disrupted([20, 150]),
    }),
    config({
      id: 'REG-37b',
      scenario: 'three clubs disrupted, Small',
      shape: SHAPES.small,
      // The full mix again (D-2026-12-03-02): the Small session's P12 finding (3 against 4, seed
      // 1972098231) came from the Exhaustion rule outranking fair share, and from a floor that
      // ignored minutes in matches that counted for nobody.
      plugins: disrupted([20, 90]),
    }),
    config({
      id: 'REG-37c',
      scenario: 'three clubs disrupted, Not full',
      shape: SHAPES.notFull,
      plugins: disrupted([20, 150]),
    }),
  ])
})

/**
 * One registered player in two clubs' live sessions at the same planned times: one session at a
 * time (D-2026-11-29-02), as the Go API builds it.
 * - Add player: the player's roster place in club 1 holds them, so club 2's add is refused with the
 *   warning (403, `otherSession`, the other club not named) and goes through with Add anyway
 *   (`allowOtherSession`). The other-session question answers `other_club` beforehand.
 * - The match step: while club 1 has them On court, club 2's Auto Queue skips their match (it stays
 *   in the queue) and placing it by hand is refused with "[Player] is playing at another club right
 *   now." (409, `playingElsewhere`). After club 1's Match done, club 2 places it.
 */
test("REG-38 one player in two clubs' live sessions: Add anyway, then one court at a time", async () => {
  const shared = readAccounts().players[0]
  if (!shared) throw new Error('[e2e] No seeded player 1.')
  const clients = [await asQueueMaster(0), await asQueueMaster(1)] as const
  const [first, second] = clients.map((client) => new QueueMasterApi(client)) as [
    QueueMasterApi,
    QueueMasterApi,
  ]
  // Saved players > Add player > Player Information: club 2 saves club 1's registered player.
  if (!(await second.clubPlayers()).some((p) => p.playerId === shared.playerId))
    await clients[1].post('/api/club/players', {
      playerId: shared.playerId,
      source: 'directory',
      operationId: randomUUID(),
    })
  const savedInTwo = (await second.clubPlayers()).find((p) => p.playerId === shared.playerId)
  if (!savedInTwo) throw new Error('[e2e] Club 2 did not save the shared player.')

  const clock = new SimClock()
  const engine = (id: string, api: QueueMasterApi, startAt?: number, leaveOut?: string[]) =>
    new Engine(
      config({ id, scenario: 'one player, two clubs', shape: SHAPES.small, startAt, leaveOut }),
      api,
      clock,
    )
  const one = engine('REG-38a', first)
  let two: Engine | undefined
  /** The shared player's roster entry in this club's session. */
  const sharedEntry = async (e: Engine) => {
    const club = (await e.api.clubPlayers()).find((p) => p.playerId === shared.playerId)
    const entry = e.roster.find((p) => p.clubPlayerId === club?.id)
    if (!entry) throw new Error(`[e2e] ${e.cfg.id}: the shared player is not on the roster.`)
    return entry
  }
  /** A doubles match of the shared player with the next three players. */
  const draftWithShared = async (e: Engine) => {
    const entry = await sharedEntry(e)
    const [a, b, c] = e.roster.filter((p) => p.id !== entry.id).map((p) => p.id) as [
      string,
      string,
      string,
    ]
    return [{ format: 'doubles' as const, teamA: [entry.id, a], teamB: [b, c], mode: 'fewest' }]
  }
  const holds = () =>
    sql(`SELECT count(*) FROM active_player_holds WHERE player_id = :'player'::uuid`, 'app', {
      player: shared.playerId,
    })

  try {
    // Club 1's roster takes the player. Club 2's session, at the same planned times, is prepared
    // without them.
    await one.prepare()
    two = engine('REG-38b', second, one.startAt, [shared.playerId])
    await two.prepare()
    const sessionTwo = `/api/sessions/${two.sessionId}`

    // Add player asks first: the player is in another club's session at this time.
    expect(
      await clients[1].post(`${sessionTwo}/roster/other-session`, { clubPlayerId: savedInTwo.id }),
    ).toEqual({ otherSession: 'other_club' })
    // The add is refused with the warning; nothing is added.
    const add = (allowOtherSession?: boolean) =>
      clients[1].send('POST', `${sessionTwo}/roster`, {
        source: 'saved',
        clubPlayerId: savedInTwo.id,
        level: 'intermediate_mid',
        allowOverfill: true,
        allowOtherSession,
        operationId: randomUUID(),
      })
    const warned = await add()
    expect(warned.status, 'Add player without Add anyway').toBe(403)
    expect((warned.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
      otherSession: `${shared.fullName} is already in another club's session at this time.`,
    })
    expect(await second.readRoster(two.sessionId)).toHaveLength(SHAPES.small.players)
    // Add anyway: the player is on both rosters.
    const added = await add(true)
    expect(added.status, 'Add anyway').toBe(201)
    await two.refresh()
    expect(two.roster).toHaveLength(SHAPES.small.players + 1)
    await second.setPresence(two.sessionId, [
      { rosterId: (await sharedEntry(two)).id, present: true },
    ])

    await one.start()
    await two.start()

    // Club 1 adds a match with the player; Auto Queue puts it On court, which holds the player.
    await one.refresh()
    const placed = await first.transferDrafts(one.sessionId, one.queue, await draftWithShared(one))
    expect(placed.autoPlaced, 'club 1 puts the match On court').toHaveLength(1)
    expect(holds()).toBe('1')

    // Club 2 adds the same: the match joins the queue, and Auto Queue skips it.
    await two.refresh()
    const queued = await second.transferDrafts(two.sessionId, two.queue, await draftWithShared(two))
    expect(queued.added, 'club 2 queues the match').toHaveLength(1)
    expect(queued.autoPlaced, 'club 2 does not put it On court').toHaveLength(0)
    expect(holds()).toBe('1')
    const waiting = queued.added[0]
    if (!waiting) throw new Error('[e2e] No match queued in club 2.')
    const court = two.session.courts[0]
    if (!court) throw new Error('[e2e] Club 2 has no court.')

    // Placing it by hand is refused, naming the player; club 1 keeps them.
    const entryTwo = await sharedEntry(two)
    const name =
      entryTwo.clubNickname || entryTwo.nicknameSnapshot || entryTwo.nameSnapshot.split(' ')[0]
    const place = () =>
      clients[1].send('POST', `${sessionTwo}/matches/${waiting.id}/place`, {
        operationId: randomUUID(),
        courtIds: [court.id],
      })
    const refused = await place()
    expect(refused.status, 'club 2 is refused at the match step').toBe(409)
    expect((refused.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
      playingElsewhere: `${name} is playing at another club right now.`,
    })
    await two.refresh()
    expect(two.queue.matches.map((m) => m.state)).toEqual(['waiting'])
    expect(holds()).toBe('1')
    await one.refresh()
    expect(one.queue.matches.map((m) => m.state)).toEqual(['on_court'])

    // Club 1: Start match, then Match done. The player is free again.
    const match = placed.autoPlaced[0]
    if (!match) throw new Error('[e2e] No match On court in club 1.')
    expect((await first.sendStart(one.sessionId, match.id)).status).toBe(200)
    await first.result(one.sessionId, match.id, 'A')
    expect(holds()).toBe('0')

    // Club 2 can now put the player On court.
    expect((await place()).status, 'club 2 places the match').toBe(200)
    await two.refresh()
    expect(two.queue.matches.map((m) => m.state)).toEqual(['on_court'])
    expect(holds()).toBe('1')
  } finally {
    await one.abandon()
    await two?.abandon()
    for (const client of clients) await client.dispose()
  }
})
