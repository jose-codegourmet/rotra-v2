import type { AppClient } from '../../src/api/client.ts'
import { lateNight } from '../../src/api/late-registered-privacy.ts'
import { save } from '../../src/api/player-privacy.ts'
import {
  addressOf,
  myNightLevels,
  optionLevels,
  requestLevels,
  sendMatchRequest,
} from '../../src/api/session-level-privacy.ts'
import { PageClub, setVisibility } from '../../src/api/session-page-privacy.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { MINUTE } from '../../src/ui/time.ts'

/**
 * An Always private player's level in the reads a Player on the roster has for themselves: My night, their
 * match request and whom they can pick for one. No other Player gets it there; Public and Private players
 * and unclaimed ones keep theirs. REG-171 to REG-175 have the rest of the session page.
 *
 * Each test first reads the same places while that player is Private, so the reads would find the level,
 * and then again after they choose Always private. People are told apart by the first letter of their name.
 * The viewer is never among the people these reads give, so nobody finds their own level here.
 */
let admin: AppClient | undefined
let club: PageClub | undefined
let lateClub: ValidityClub | undefined

test.beforeEach(() => test.setTimeout(3 * MINUTE))
test.beforeAll(async () => {
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  try {
    await club?.close()
    await lateClub?.close()
  } finally {
    club = undefined
    lateClub = undefined
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
})

/** The level PageClub gives everyone. */
const LEVEL = 'intermediate_mid'
const NONE = 'no level'

/** A started session: Ana is Public, Carlo Private, Elena Private at first and Gina unclaimed. */
async function night(label: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  const of = await PageClub.add(admin, label)
  club = of
  const ana = await of.registered('Ana Bautista', 'Annie', 'public')
  const carlo = await of.registered('Carlo Dizon', 'Caloy', 'private')
  const elena = await of.registered('Elena Flores', 'Ellie', 'private')
  const gina = await of.added('Gina Katigbak', { email: true })
  const page = await of.prepare({ roster: [ana, carlo, elena, gina] })
  const address = await addressOf(of.queue, page.id)
  await page.start()
  return { ana, carlo, elena, gina, page, address }
}

test('REG-176 My night gives no level for an Always private partner or opponent, in the Queue and on court; they get the levels of the others', async () => {
  const { ana, carlo, elena, gina, page, address } = await night('level my night')
  await page.addMatch([ana, elena, carlo, gina])

  /** The one match from each side, with Elena's level as given. */
  const anaSees = (E: string) => ({ partners: { E }, opponents: { C: LEVEL, G: LEVEL } })
  const carloSees = (E: string) => ({ partners: { G: LEVEL }, opponents: { A: LEVEL, E } })
  const elenaSees = { partners: { A: LEVEL }, opponents: { C: LEVEL, G: LEVEL } }
  const inQueue = <T>(match: T) => ({ inQueue: match, onCourt: null, matchRequest: null })
  const onCourt = <T>(match: T) => ({ inQueue: null, onCourt: match, matchRequest: null })

  expect(await myNightLevels(ana.client, address)).toEqual(inQueue(anaSees(LEVEL)))
  expect(await myNightLevels(carlo.client, address)).toEqual(inQueue(carloSees(LEVEL)))
  await setVisibility(elena.client, 'always_private')
  expect(await myNightLevels(ana.client, address)).toEqual(inQueue(anaSees(NONE)))
  expect(await myNightLevels(carlo.client, address)).toEqual(inQueue(carloSees(NONE)))
  expect(await myNightLevels(elena.client, address)).toEqual(inQueue(elenaSees))

  await setVisibility(elena.client, 'private')
  await page.playFirst()
  expect(await myNightLevels(ana.client, address)).toEqual(onCourt(anaSees(LEVEL)))
  expect(await myNightLevels(carlo.client, address)).toEqual(onCourt(carloSees(LEVEL)))
  await setVisibility(elena.client, 'always_private')
  expect(await myNightLevels(ana.client, address)).toEqual(onCourt(anaSees(NONE)))
  expect(await myNightLevels(carlo.client, address)).toEqual(onCourt(carloSees(NONE)))
  expect(await myNightLevels(elena.client, address)).toEqual(onCourt(elenaSees))
})

test('REG-177 a match request gives no level for an Always private player picked in it, by its own read and in My night', async () => {
  const { ana, carlo, elena, gina, page, address } = await night('level request')
  await sendMatchRequest(ana.client, address, page, { partner: elena, opponents: [carlo, null] })
  await sendMatchRequest(carlo.client, address, page, { partner: gina, opponents: [ana, elena] })
  await sendMatchRequest(elena.client, address, page, { partner: carlo, opponents: [ana, gina] })
  const both = async (client: AppClient) => ({
    read: await requestLevels(client, address),
    myNight: (await myNightLevels(client, address)).matchRequest,
  })
  const twice = <T>(request: T) => ({ read: request, myNight: request })
  const anaSees = (E: string) => twice({ partners: { E }, opponents: { C: LEVEL } })
  const carloSees = (E: string) => twice({ partners: { G: LEVEL }, opponents: { A: LEVEL, E } })

  expect(await both(ana.client)).toEqual(anaSees(LEVEL))
  expect(await both(carlo.client)).toEqual(carloSees(LEVEL))

  await setVisibility(elena.client, 'always_private')
  expect(await both(ana.client)).toEqual(anaSees(NONE))
  expect(await both(carlo.client)).toEqual(carloSees(NONE))
  expect(await both(elena.client)).toEqual(
    twice({ partners: { C: LEVEL }, opponents: { A: LEVEL, G: LEVEL } }),
  )
})

test('REG-178 Request a match offers an Always private player with no level; they are offered the others with theirs', async () => {
  const { ana, carlo, elena, address } = await night('level options')
  expect(await optionLevels(ana.client, address)).toEqual({ C: LEVEL, E: LEVEL, G: LEVEL })
  expect(await optionLevels(carlo.client, address)).toEqual({ A: LEVEL, E: LEVEL, G: LEVEL })

  await setVisibility(elena.client, 'always_private')
  expect(await optionLevels(ana.client, address)).toEqual({ C: LEVEL, E: NONE, G: LEVEL })
  expect(await optionLevels(carlo.client, address)).toEqual({ A: LEVEL, E: NONE, G: LEVEL })
  expect(await optionLevels(elena.client, address)).toEqual({ A: LEVEL, C: LEVEL, G: LEVEL })
})

test('REG-179 the options hide the level a club gave someone who only later registered as Always private', async () => {
  if (!admin) throw new Error('[e2e] no Admin session')
  // The session is finished by then, so there is no My night match or request left; its options still answer.
  const { other, sessionId, registerLate } = await lateNight(admin, 'when saved', (made) => {
    lateClub = made
  })
  if (!lateClub) throw new Error('[e2e] no club')
  const address = await addressOf(lateClub.queue, sessionId)
  // Wilma (W) registers late. Of her alone, so that the last reads are where her level has to be gone.
  const shown = { W: 'advanced_high' }
  expect(await optionLevels(other.client, address)).toMatchObject(shown)

  const { client } = await registerLate()
  // A new Player starts Private, which hides no level.
  expect(await optionLevels(other.client, address)).toMatchObject(shown)

  await save(client, 'profileVisibility', 'always_private')
  // Lando (L) was Always private all along; Felix (F) is Public and Sonia (S) Private.
  expect(await optionLevels(other.client, address)).toMatchObject({ W: NONE, L: NONE, F: LEVEL })
  expect(await optionLevels(client, address)).toMatchObject({ L: NONE, F: LEVEL, S: LEVEL })
})
