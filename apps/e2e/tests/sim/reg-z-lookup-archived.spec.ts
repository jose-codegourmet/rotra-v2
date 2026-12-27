import type { ApiReply, AppClient } from '../../src/api/client.ts'
import { unique } from '../../src/api/clubs.ts'
import { answerOf, sendArchive } from '../../src/api/lookup-archived.ts'
import { sendLookup } from '../../src/api/player-privacy.ts'
import { licensedClub, newEmail, sendNew } from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Player lookup and an unclaimed person archived by Admin.
 *
 * Sources, named at each expectation:
 * - [product-terms] docs/product-terms.md, Player lookup
 * - D-2026-12-26-02 docs/mvp/decisions/2026-12-26.md: a person who is not found is answered as nobody
 *   (REG-155 has the same for Hide me from Player Information)
 */
const KEYS = ['email', 'rtrId'] as const

let clients: AppClient[] = []
const using = (client: AppClient) => {
  clients.push(client)
  return client
}

// An earlier spec may have left the clock ahead.
test.beforeAll(() => resetClock())
test.afterEach(async () => {
  for (const client of clients) await client.dispose()
  clients = []
})

const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`

test("REG-156 another club's Player lookup answers the exact email and exact RTR ID of an unclaimed person archived by Admin as if they belonged to nobody", async () => {
  const admin = using(await asAdmin())
  const saver = using((await licensedClub(admin, 'archived saver')).queue)
  const finder = using((await licensedClub(admin, 'archived finder')).queue)
  const name = `Unclaimed ${unique()}`
  const email = newEmail()
  const added = await sendNew(saver, { name, email })
  expect(added.status, shown(added)).toBe(201)

  // [product-terms] "a full RTR ID or email returns that one player": found while not archived.
  const byEmail = await sendLookup(finder, email)
  expect(byEmail.status, shown(byEmail)).toBe(200)
  expect(byEmail.body.players, shown(byEmail)).toHaveLength(1)
  const [person] = byEmail.body.players
  if (!person) throw new Error('[e2e] the unclaimed person is not found by email')
  expect(person).toMatchObject({ identity: 'unclaimed', fullName: name })
  const byRtrId = await sendLookup(finder, person.rtrId)
  expect(byRtrId.status, shown(byRtrId)).toBe(200)
  expect(byRtrId.body.players, shown(byRtrId)).toEqual([person])

  const who = { email, rtrId: person.rtrId }
  // No person can hold this RTR ID: there is no month or day 00, and numbers start at 1.
  const nobody = { email: `e2e-nobody-${unique()}@rotra.test`, rtrId: 'RTR-PH-CEB-000000-0000' }
  for (const rtrId of [who.rtrId, nobody.rtrId])
    expect(rtrId).toMatch(/^RTR-[A-Z]{2}-[A-Z]{3}-\d{6}-\d{4,}$/)
  const ask = async (queue: AppClient, typed: typeof who) => ({
    email: await sendLookup(queue, typed.email),
    rtrId: await sendLookup(queue, typed.rtrId),
  })
  const savedBefore = await ask(saver, who)
  for (const key of KEYS) {
    expect(savedBefore[key].status, `${key}: ${shown(savedBefore[key])}`).toBe(200)
    expect(savedBefore[key].body, key).toMatchObject({ savedName: name, players: [] })
  }

  const archive = await sendArchive(admin, person.id)
  expect(archive.status, shown(archive)).toBe(200)
  expect(archive.body.results, shown(archive)).toEqual([{ id: person.id, name, success: true }])

  // [product-terms] "an archived person … is never found". D-2026-12-26-02: any difference from nobody's
  // answer would tell the club that the person exists.
  const archived = await ask(finder, who)
  const nobodys = await ask(finder, nobody)
  const savedAfter = await ask(saver, who)
  await test.info().attach('lookup answers', {
    body: JSON.stringify({ archived, nobodys, savedBefore, savedAfter }, null, 2),
    contentType: 'application/json',
  })
  for (const key of KEYS) {
    expect(nobodys[key].status, `nobody's ${key}: ${shown(nobodys[key])}`).toBe(200)
    expect(nobodys[key].body, `nobody's ${key}`).toMatchObject({ savedName: null, players: [] })
    const where = `${key}: archived ${shown(archived[key])}, nobody ${shown(nobodys[key])}`
    expect.soft(answerOf(archived[key]), where).toEqual(answerOf(nobodys[key]))
    // The club that saved them still gets its own name for them.
    expect
      .soft(answerOf(savedAfter[key]), `${key}, the club that saved them`)
      .toEqual(answerOf(savedBefore[key]))
  }
})
