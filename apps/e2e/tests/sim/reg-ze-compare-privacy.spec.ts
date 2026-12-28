import type { AppClient } from '../../src/api/client.ts'
import {
  pictureOf,
  readCompare,
  sendCompare,
  shownInCompare,
  shownOnPage,
} from '../../src/api/compare-privacy.ts'
import { type LateNight, lateNight } from '../../src/api/late-registered-privacy.ts'
import { save, WINNER_LEVEL } from '../../src/api/player-privacy.ts'
import { visitor } from '../../src/api/registration.ts'
import { said } from '../../src/api/saved-player-edits.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Compare shows two players the games they share, and other people were on court in them. An Always
 * private player there shows a masked name and no level, as on the game's page (D-2026-12-15-01).
 *
 * The same four people are in both games: the two who compare, one who was registered and Always
 * private before the games, and one who registers only after them.
 */
let admin: AppClient | undefined
let club: ValidityClub | undefined
let guest: AppClient | undefined

test.beforeEach(() => test.setTimeout(3 * 60_000))
test.beforeAll(async () => {
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  try {
    await club?.close()
  } finally {
    await guest?.dispose()
    club = undefined
    guest = undefined
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
})

async function night() {
  if (!admin) throw new Error('[e2e] no Admin session')
  return lateNight(admin, 'when saved', (opened) => {
    club = opened
  })
}

/** Each of the two compared players, comparing with the other one. */
const bothWays = ({ listed, other }: LateNight) =>
  [
    ['the first player', listed, other],
    ['the second player', other, listed],
  ] as const

/** The masked name and nothing of the level, with the player's own ID and picture. */
const hidden = (masked: string, playerId: string, pictureUrl: string | null) => ({
  name: masked,
  pictureName: masked,
  level: null,
  playerId,
  pictureUrl,
})

test("REG-170 two players compare: an Always private player in their games shows a masked name and no level, as on the game's page, and the counts stay the same", async () => {
  const played = await night()
  const { control, matchIds } = played
  for (const [who, viewer, other] of bothWays(played)) {
    const { totals, games } = await readCompare(viewer.client, other.playerId, matchIds)
    expect(totals.counts.all, who).toBe(2)
    const picture = await pictureOf(viewer.client, control.playerId)
    const seen = shownInCompare(games, control)
    const face = hidden(control.masked, control.playerId, picture)
    expect(seen, who).toEqual([face, face])
    for (const [i, { id }] of games.entries())
      expect(seen[i], who).toMatchObject(await shownOnPage(viewer.client, id, control))

    // The same games with the player Public: the read finds the name and level it hid.
    await save(control.client, 'profileVisibility', 'public')
    const open = await readCompare(viewer.client, other.playerId, matchIds)
    for (const { name, pictureName, level } of shownInCompare(open.games, control)) {
      expect([name, pictureName], who).toEqual([control.nickname, control.fullName])
      expect(level, who).not.toBeNull()
    }
    expect(open.totals, who).toEqual(totals)
    await save(control.client, 'profileVisibility', 'always_private')
  }
})

test('REG-170b two players compare: a player who registered after their games and chose Always private shows a masked name and no level, and the counts stay the same', async () => {
  const played = await night()
  const { late, matchIds, registerLate } = played
  const before = []
  for (const [who, viewer, other] of bothWays(played)) {
    const { totals, games } = await readCompare(viewer.client, other.playerId, matchIds)
    before.push(totals)
    for (const face of shownInCompare(games, late))
      expect(face, `not registered yet, ${who}`).toMatchObject({
        name: late.fullName,
        playerId: null,
        level: null,
      })
  }

  const { client, playerId } = await registerLate()
  for (const [who, viewer, other] of bothWays(played)) {
    const { games } = await readCompare(viewer.client, other.playerId, matchIds)
    for (const face of shownInCompare(games, late))
      expect(face, `registered, ${who}`).toMatchObject({
        name: late.fullName,
        playerId,
        level: WINNER_LEVEL.code,
      })
  }

  await save(client, 'profileVisibility', 'always_private')
  for (const [i, [who, viewer, other]] of bothWays(played).entries()) {
    const { totals, games } = await readCompare(viewer.client, other.playerId, matchIds)
    const picture = await pictureOf(viewer.client, playerId)
    const face = hidden(late.masked, playerId, picture)
    expect(shownInCompare(games, late), who).toEqual([face, face])
    expect(totals, who).toEqual(before[i])
  }
})

test('REG-170c an Always private player compares and sees their own name and level; others cannot compare with them, and a visitor cannot compare at all', async () => {
  const played = await night()
  const { control, listed, other, matchIds } = played
  const { games } = await readCompare(control.client, listed.playerId, matchIds)
  for (const face of shownInCompare(games, control)) {
    expect(face).toMatchObject({
      name: control.nickname,
      pictureName: control.fullName,
      playerId: control.playerId,
    })
    expect(face.level).not.toBeNull()
  }

  for (const { client } of [listed, other]) {
    const refused = await sendCompare(client, control.playerId)
    expect(refused.status, said(refused)).toBe(403)
  }
  guest = await visitor()
  for (const { playerId } of [listed, control]) {
    const refused = await sendCompare(guest, playerId)
    expect(refused.status, said(refused)).toBe(401)
  }
})
