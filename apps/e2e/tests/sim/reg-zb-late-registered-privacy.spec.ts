import type { AppClient } from '../../src/api/client.ts'
import {
  chancesIn,
  type EmailGiven,
  type LateNight,
  lateNight,
  listText,
  pageText,
  recordOf,
} from '../../src/api/late-registered-privacy.ts'
import { save, sendGamePage, sendGames, sendProfile } from '../../src/api/player-privacy.ts'
import { visitor } from '../../src/api/registration.ts'
import { said, savedPlayer } from '../../src/api/saved-player-edits.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'

/**
 * D-2026-12-27-01: in a game with an Always private player, everyone else sees no Win chance
 * percentage, no Upset mark and no level row. Here the player was a plain club record when the game was
 * played, and only later registered and chose Always private.
 *
 * Each test reads the same games three times, as a visitor and as another Player:
 * 1. with a player in them who was registered and Always private before the games: hidden (the control);
 * 2. with that player Public and the person not registered yet: shown, so the reads would find it;
 * 3. with the person registered, the club's record theirs, and Always private.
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

type Shown = { text: string; chances: string[] }
type Seen = Shown & { name: string }
type Read = (night: LateNight, viewer: AppClient) => Promise<Shown>

/** The game's page. */
const gamePage: Read = async ({ matchId, matchIds, late }, viewer) => {
  const reply = await sendGamePage(viewer, matchId)
  expect(reply.status, said(reply)).toBe(200)
  const earlier = [...reply.body.match.teamA, ...reply.body.match.teamB].flatMap(
    (face) => face.earlierGames,
  )
  expect(earlier.map((game) => game.id)).toContain(matchIds[0])
  return { text: pageText(reply, late), chances: chancesIn(reply.body) }
}
/** The list of games of a Public player who was in both games. */
const listOfGames: Read = async ({ listed, sessionId, matchIds }, viewer) => {
  const reply = await sendGames(viewer, listed.playerId)
  expect(reply.status, said(reply)).toBe(200)
  const games = reply.body.games.find((session) => session.id === sessionId)?.games ?? []
  return { text: listText(games, matchIds), chances: chancesIn(reply.body) }
}

const LATER: EmailGiven = 'in Edit details, after the game'

const PAGE_SHOWN = '91/9%, Upset false, level row Advanced High'
const PAGE_HIDDEN = 'no percentage, no Upset, no level row'
const LIST_SHOWN = '91/9%, Upset false; 91/9%, Upset false'
const LIST_HIDDEN = 'no percentage, no Upset; no percentage, no Upset'

/** Plays the games and makes the three reads; the last one comes back, by viewer. */
async function readAfterRegistering(given: EmailGiven, read: Read, shown: string, hidden: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  const night = await lateNight(admin, given, (opened) => {
    club = opened
  })
  const { late, control, other, registerLate } = night
  guest = await visitor()
  const viewers = [
    [guest, 'a visitor'],
    [other.client, 'another Player'],
  ] as const

  for (const [viewer, name] of viewers)
    expect(await read(night, viewer), `the control, ${name}`).toEqual({ text: hidden, chances: [] })

  await save(control.client, 'profileVisibility', 'public')
  for (const [viewer, name] of viewers)
    expect((await read(night, viewer)).text, `not registered yet, ${name}`).toBe(shown)

  const { client, playerId } = await registerLate()
  if (!club) throw new Error('[e2e] no club')
  // The record that played is now theirs, and the only one of them the club has.
  expect(await recordOf(club.queue, playerId)).toBe(late.clubPlayerId)
  expect((await savedPlayer(club.queue, late.clubPlayerId)).identity).toBe('registered')
  await save(client, 'profileVisibility', 'always_private')
  const seen: Seen[] = []
  for (const [viewer, name] of viewers) {
    const profile = await sendProfile(viewer, playerId)
    expect(profile.body.profile, `profile, ${name}`).toMatchObject({ fullName: late.masked })
    seen.push({ name, ...(await read(night, viewer)) })
  }
  return seen
}

const BUG =
  'a game keeps the player its roster entry was made with, so someone who registered after it still counts as a guest there'

/** Hidden from each viewer; the known bug is that both still see all of what `shown` says. */
async function expectHidden(id: string, seen: Seen[], shown: RegExp, hidden: string) {
  await knownDefect({ id, bug: BUG, match: shown }, async () => {
    if (seen.some(({ text }) => text !== hidden))
      throw new Error(seen.map(({ name, text }) => `${name} sees ${text}`).join(' | '))
  })
  for (const { name, chances } of seen) expect(chances, name).toEqual([])
}
const PAGE_LEAK =
  /^a visitor sees 91\/9%, Upset false, level row Advanced High \| another Player sees 91\/9%, Upset false, level row Advanced High$/
const LIST_LEAK =
  /^a visitor sees 91\/9%, Upset false; 91\/9%, Upset false \| another Player sees 91\/9%, Upset false; 91\/9%, Upset false$/

test("REG-161 a player saved with an email who registered after a game and chose Always private: the game's page hides its Win chance and their level row from others [known bug: both show]", async () => {
  const seen = await readAfterRegistering('when saved', gamePage, PAGE_SHOWN, PAGE_HIDDEN)
  await expectHidden('REG-161', seen, PAGE_LEAK, PAGE_HIDDEN)
})

test("REG-161b a player saved with an email who registered after a game and chose Always private: another player's list of games hides its Win chance from others [known bug: it shows]", async () => {
  const seen = await readAfterRegistering('when saved', listOfGames, LIST_SHOWN, LIST_HIDDEN)
  await expectHidden('REG-161b', seen, LIST_LEAK, LIST_HIDDEN)
})

test("REG-161c a player saved by name, given an email after a game, who then registered and chose Always private: the game's page hides its Win chance and their level row from others [known bug: both show]", async () => {
  const seen = await readAfterRegistering(LATER, gamePage, PAGE_SHOWN, PAGE_HIDDEN)
  await expectHidden('REG-161c', seen, PAGE_LEAK, PAGE_HIDDEN)
})

test("REG-161d a player saved by name, given an email after a game, who then registered and chose Always private: another player's list of games hides its Win chance from others [known bug: it shows]", async () => {
  const seen = await readAfterRegistering(LATER, listOfGames, LIST_SHOWN, LIST_HIDDEN)
  await expectHidden('REG-161d', seen, LIST_LEAK, LIST_HIDDEN)
})
