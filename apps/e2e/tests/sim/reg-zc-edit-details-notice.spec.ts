import { notificationsOf } from '../../src/api/added-you-notice.ts'
import type { AppClient } from '../../src/api/client.ts'
import { ownClub } from '../../src/api/clubs.ts'
import { addNameOnly, sendEmail } from '../../src/api/edit-details-notice.ts'
import { person, save } from '../../src/api/player-privacy.ts'
import { said } from '../../src/api/saved-player-edits.ts'
import { licensedClub, newEmail, savedPlayers } from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * The "added you" notice for a registered player whose email a club adds in Edit details of a saved
 * player who had a name only. The players and the club are the test's own.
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

test('REG-162 a player is told once when a club adds their email in Edit details, with Hide me on or off', async () => {
  if (!admin) throw new Error('[e2e] no Admin session')
  const { clubId, queue } = await licensedClub(admin, 'edit details')
  clients.push(queue)
  const title = `${(await ownClub(queue)).name} added you`

  for (const hidden of [true, false]) {
    const when = `Hide me ${hidden ? 'on' : 'off'}`
    const who = await person('Rosalinda', 'Umali')
    clients.push(who.client)
    await save(who.client, 'hiddenFromDirectory', hidden)
    const notices = async () => (await notificationsOf(who.client)).filter((n) => n.title === title)

    // A guest's record, saved once more without an email: nobody is told.
    const name = `Rosa ${hidden ? 'One' : 'Two'}`
    const id = await addNameOnly(queue, name)
    const plain = await sendEmail(queue, id, name, '')
    expect(plain.status, `${when}, no email: ${said(plain)}`).toBe(200)
    expect(await notices(), `${when}, before`).toEqual([])

    const linked = await sendEmail(queue, id, name, who.email)
    expect(linked.status, `${when}, the email added: ${said(linked)}`).toBe(200)
    expect(linked.body.samePerson, when).toBeNull()
    const told = await notices()
    expect(told, when).toHaveLength(1)
    expect(told[0], when).toMatchObject({
      kind: 'club',
      title,
      body: "You're in the club's saved players. You can leave from the club page.",
      target: `/clubs/${clubId}`,
      readAt: null,
    })
    expect(
      (await savedPlayers(queue)).filter((p) => p.playerId === who.playerId),
      `${when}, saved players`,
    ).toMatchObject([{ id, identity: 'registered' }])

    // The details are the player's own now: saving again is refused, and tells them nothing more.
    const again = await sendEmail(queue, id, name, who.email)
    expect(again.status, `${when}, saved again: ${said(again)}`).toBe(403)
    expect(await notices(), `${when}, saved again`).toEqual(told)
  }

  // An email nobody on ROTRA has: the record is unclaimed, and nobody is linked.
  const id = await addNameOnly(queue, 'Rosa Three')
  const unclaimed = await sendEmail(queue, id, 'Rosa Three', newEmail())
  expect(unclaimed.status, said(unclaimed)).toBe(200)
  const record = (await savedPlayers(queue)).find((p) => p.id === id)
  expect(record).toMatchObject({ identity: 'unclaimed' })
})
