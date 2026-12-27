import { randomUUID } from 'node:crypto'
import { notificationsOf, sendNewAs } from '../../src/api/added-you-notice.ts'
import type { AppClient } from '../../src/api/client.ts'
import { ownClub } from '../../src/api/clubs.ts'
import { person, save } from '../../src/api/player-privacy.ts'
import { licensedClub, lookup, savedPlayers } from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * The "added you" notice for a registered player whose email a club types in Add player › New player.
 * It is the notice a Player lookup add sends. The player and the club are the test's own.
 */
let admin: AppClient | undefined
let clients: AppClient[] = []

test.beforeEach(() => test.setTimeout(3 * 60_000))
test.beforeAll(async () => {
  // An earlier spec may have left the clock ahead.
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  for (const client of clients) await client.dispose()
  clients = []
})
test.afterAll(async () => {
  await admin?.dispose()
})

test('REG-160 a player with Hide me on is told once when a club adds a New player with their email', async () => {
  if (!admin) throw new Error('[e2e] no Admin session')
  const who = await person('Teodora', 'Umali')
  clients.push(who.client)
  const { clubId, queue } = await licensedClub(admin, 'added you')
  clients.push(queue)
  const { name: clubName } = await ownClub(queue)
  const title = `${clubName} added you`
  const notices = async () => (await notificationsOf(who.client)).filter((n) => n.title === title)

  // Hide me on: the Queue Master's Player lookup finds nobody by the email.
  await save(who.client, 'hiddenFromDirectory', true)
  expect(await lookup(queue, who.email)).toMatchObject({ savedName: null, players: [] })
  expect(await notices(), 'before').toEqual([])

  // The second time is a retry: the same operation again.
  const operationId = randomUUID()
  const clubPlayerIds: string[] = []
  for (const when of ['added', 'sent again']) {
    const reply = await sendNewAs(queue, operationId, { name: 'Dora', email: who.email })
    expect(
      reply.status,
      `${when}: ${JSON.stringify(reply.body)} [request ${reply.requestId}]`,
    ).toBe(201)
    clubPlayerIds.push(reply.body.clubPlayerId)
    const told = await notices()
    expect(told, when).toHaveLength(1)
    expect(told[0], when).toMatchObject({
      kind: 'club',
      title,
      body: "You're in the club's saved players. You can leave from the club page.",
      target: `/clubs/${clubId}`,
      readAt: null,
    })
  }

  // One saved player, linked to their account.
  const saved = await savedPlayers(queue)
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({ playerId: who.playerId, identity: 'registered' })
  expect(clubPlayerIds).toEqual([saved[0]?.id, saved[0]?.id])
})
