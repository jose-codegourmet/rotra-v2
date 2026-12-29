import type { Page } from '@playwright/test'
import type { AppClient } from '../../src/api/client.ts'
import { type LateNight, lateNight } from '../../src/api/late-registered-privacy.ts'
import { save } from '../../src/api/player-privacy.ts'
import {
  accessLevels,
  addressOf,
  historyLevels,
  type Levels,
  makeHost,
  type PageAddress,
  visitorLevels,
} from '../../src/api/session-level-privacy.ts'
import { PageClub, type SessionPage, setVisibility } from '../../src/api/session-page-privacy.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { appUrl } from '../../src/stack.ts'
import { rolePage } from '../../src/ui/sign-in.ts'
import { advance, MINUTE } from '../../src/ui/time.ts'

/**
 * An Always private player's level on the public session page: nobody but the player gets it, not even
 * beside their masked name. Their card there says "their name, level and games stay between them and the
 * Queue Master". Public and Private players keep theirs.
 *
 * Each test first reads the same places while that player is not Always private, so the reads would find
 * the level, and then again after they choose it. People are told apart by the first letter of their name.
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
const TILE = 'intermediate: Intermediate Mid'
const FACE = 'intermediate_mid'
const NONE = 'no level'

/**
 * Ana is Public and Carlo Private; Elena, Private at first, plays and hosts; Hugo, Private at first, waits.
 * Gina is unclaimed.
 */
async function night(label: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  const of = await PageClub.add(admin, label)
  club = of
  const ana = await of.registered('Ana Bautista', 'Annie', 'public')
  const carlo = await of.registered('Carlo Dizon', 'Caloy', 'private')
  const elena = await of.registered('Elena Flores', 'Ellie', 'private')
  const hugo = await of.registered('Hugo Ibarra', 'Hugs', 'private')
  const gina = await of.added('Gina Katigbak', { email: true })
  const page = await of.prepare({ roster: [ana, carlo, elena, gina], waitlist: [hugo] })
  const address = await addressOf(of.queue, page.id)
  return { of, ana, carlo, elena, hugo, gina, page, address }
}
type Night = Awaited<ReturnType<typeof night>>
const hide = async ({ elena, hugo }: Night) => {
  for (const { client } of [elena, hugo]) await setVisibility(client, 'always_private')
}
const match = ({ page, ana, elena, carlo, gina }: Night) => page.addMatch([ana, elena, carlo, gina])

const PLAYERS: Levels = { A: TILE, C: TILE, E: TILE, G: TILE }
const FACES: Levels = { A: FACE, C: FACE, E: FACE, G: FACE }

test('REG-171 a visitor gets no level for an Always private player in Players, Waitlist and Hosts, and Skill mix counts them as No level', async () => {
  const tonight = await night('level visitor')
  const { of, page, address, ana, elena } = tonight
  await makeHost(of.queue, page, ana)
  await makeHost(of.queue, page, elena)

  expect(await visitorLevels(address)).toEqual({
    players: PLAYERS,
    waitlist: { H: TILE },
    hosts: { A: TILE, E: TILE },
    skillMix: { beginner: 0, intermediate: 4, advanced: 0, unrated: 0 },
  })

  await hide(tonight)
  expect(await visitorLevels(address)).toEqual({
    players: { ...PLAYERS, E: NONE },
    waitlist: { H: NONE },
    hosts: { A: TILE, E: NONE },
    // Beside three shown levels, a fourth Intermediate would be hers.
    skillMix: { beginner: 0, intermediate: 3, advanced: 0, unrated: 1 },
  })
})

test('REG-172 another signed-in Player gets no level for them in Players, Waitlist, Hosts, Queue and Courts now; they get their own', async () => {
  const tonight = await night('level signed in')
  const { of, page, address, ana, carlo, elena, hugo } = tonight
  const outsider = await of.outsider()
  await makeHost(of.queue, page, elena)
  await page.start()
  await match(tonight)

  const everyLevel = {
    players: PLAYERS,
    waitlist: { H: TILE },
    hosts: { E: TILE },
    courts: [] as Levels[],
    queue: [FACES],
  }
  expect(await accessLevels(ana.client, address)).toEqual(everyLevel)

  await hide(tonight)
  const toOthers = {
    players: { ...PLAYERS, E: NONE },
    waitlist: { H: NONE },
    hosts: { E: NONE },
    courts: [] as Levels[],
    queue: [{ ...FACES, E: NONE }],
  }
  for (const viewer of [ana.client, carlo.client, outsider])
    expect(await accessLevels(viewer, address)).toEqual(toOthers)
  // Each of the two sees their own level and not the other's.
  expect(await accessLevels(elena.client, address)).toEqual({
    ...everyLevel,
    waitlist: { H: NONE },
  })
  expect(await accessLevels(hugo.client, address)).toEqual({ ...toOthers, waitlist: { H: TILE } })

  await page.playFirst()
  for (const viewer of [ana.client, outsider])
    expect(await accessLevels(viewer, address)).toEqual({
      ...toOthers,
      courts: [{ ...FACES, E: NONE }],
      queue: [],
    })
  expect(await accessLevels(elena.client, address)).toMatchObject({ courts: [FACES], queue: [] })
})

test('REG-173 Match history gives no level for them to a Player they played with; they get their own', async () => {
  const tonight = await night('level history')
  const { page, address, ana, elena } = tonight
  await page.start()
  await match(tonight)
  await page.matchDone(await page.playFirst())
  await page.sessionDone()

  expect(await historyLevels(ana.client, address)).toEqual([FACES])

  await hide(tonight)
  expect(await historyLevels(ana.client, address)).toEqual([{ ...FACES, E: NONE }])
  expect(await historyLevels(elena.client, address)).toEqual([FACES])
  // The finished session's page, for a visitor and for the Player.
  expect((await visitorLevels(address)).players).toEqual({ ...PLAYERS, E: NONE })
  expect((await accessLevels(ana.client, address)).players).toEqual({ ...PLAYERS, E: NONE })
})

/** What the three reads give for Wilma (W), who registers late, and for Lando (L), hidden all along. */
async function finishedNight({ other }: LateNight, address: PageAddress) {
  const visitor = await visitorLevels(address)
  const access = await accessLevels(other.client, address)
  const history = await historyLevels(other.client, address)
  return {
    visitor: { W: visitor.players.W, L: visitor.players.L },
    unrated: visitor.skillMix.unrated,
    access: { W: access.players.W, L: access.players.L },
    history: history.map(({ W, L }) => ({ W, L })),
  }
}

test('REG-174 the level a club gave someone who only later registered as Always private is hidden the same way', async () => {
  if (!admin) throw new Error('[e2e] no Admin session')
  const tonight = await lateNight(admin, 'when saved', (made) => {
    lateClub = made
  })
  if (!lateClub) throw new Error('[e2e] no club')
  const address = await addressOf(lateClub.queue, tonight.sessionId)
  const ADVANCED = 'advanced: Advanced High'
  // Of Wilma alone, so that the last reads are where her level has to be gone.
  const shown = {
    visitor: { W: ADVANCED },
    access: { W: ADVANCED },
    history: Array(2).fill({ W: 'advanced_high' }),
  }
  expect(await finishedNight(tonight, address)).toMatchObject(shown)

  const { client } = await tonight.registerLate()
  // A new Player starts Private, which hides no level.
  expect(await finishedNight(tonight, address)).toMatchObject(shown)

  await save(client, 'profileVisibility', 'always_private')
  expect(await finishedNight(tonight, address)).toEqual({
    visitor: { W: NONE, L: NONE },
    unrated: 2,
    access: { W: NONE, L: NONE },
    history: Array(2).fill({ W: NONE, L: NONE }),
  })
  expect((await accessLevels(client, address)).players).toMatchObject({ W: ADVANCED, L: NONE })
  expect(await historyLevels(client, address)).toMatchObject(
    Array(2).fill({ W: 'advanced_high', L: NONE }),
  )
})

/** The page as a browser shows it: the visitor's, then a signed-in Player's. */
test('REG-175 the session page still draws an Always private player, with no level on their tile, face or card', async ({
  browser,
}) => {
  const tonight = await night('level browser')
  const { page, address, ana, elena, hugo } = tonight
  await hide(tonight)
  const screen = await rolePage(browser)
  const failures: string[] = []
  screen.on('pageerror', (error) => failures.push(error.message))
  const open = async (tab: 'participants' | 'details') => {
    await advance(MINUTE, [screen])
    await screen.goto(`${appUrl('player')}/s/${address.slug}?tab=${tab}`)
  }
  try {
    await open('participants')
    await expectTiles(screen, tonight)

    await open('details')
    const mix = screen.getByRole('group', { name: 'Skill mix' })
    await expect(mix.getByLabel('1 with no level')).toBeVisible()
    await expect(mix.getByLabel('Intermediate: 3 players')).toBeVisible()

    // Signed in as Ana: the browser takes over her session.
    const { cookies } = await ana.client.context.storageState()
    await screen.context().addCookies(cookies)
    await startWithMatch(page, tonight)
    await open('participants')
    await expect(screen.getByRole('button', { name: `${ana.fullName} (you)` })).toBeVisible()
    await expectTiles(screen, tonight)
    for (const { masked } of [elena, hugo])
      await expect(screen.getByRole('button', { name: `${masked} · view profile` })).toBeVisible()
    await screen.getByRole('button', { name: `${elena.masked} · view profile` }).click()
    const card = screen.getByRole('dialog', { name: elena.masked })
    await expect(card).toContainText('Private profile')
    await expect(card).not.toContainText('Intermediate')

    await open('details')
    const courts = screen.getByRole('region', { name: 'Courts now' })
    const anaFace = ana.fullName.split(' ')[0]
    await expect(courts.getByTitle(`${anaFace} · Intermediate Mid`, { exact: true })).toBeVisible()
    await expect(courts.getByTitle('E*** · No level yet', { exact: true })).toBeVisible()
    expect(failures).toEqual([])
  } finally {
    await screen.context().close()
  }
})

async function startWithMatch(page: SessionPage, tonight: Night) {
  await page.start()
  await match(tonight)
  await page.playFirst()
}

/** Everyone is on Players or the Waitlist; only Elena and Hugo have no level in their tile's title. */
async function expectTiles(screen: Page, { elena, hugo, ana, carlo }: Night) {
  const leveled = screen.locator('[title="Intermediate Mid"]')
  // Ana, Carlo and Gina: so the search finds a tile with a level.
  await expect(leveled).toHaveCount(3)
  for (const { masked } of [elena, hugo]) {
    // Not the whole text: a Waitlist tile says the place before the name.
    await expect(screen.getByText(masked)).toBeVisible()
    await expect(leveled.filter({ hasText: masked })).toHaveCount(0)
  }
  for (const { masked, fullName } of [ana, carlo])
    await expect(
      leveled.filter({ hasText: masked }).or(leveled.filter({ hasText: fullName })),
    ).toHaveCount(1)
}
