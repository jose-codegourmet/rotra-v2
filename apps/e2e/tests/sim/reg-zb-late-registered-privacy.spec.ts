import type { AppClient } from '../../src/api/client.ts'
import {
  chancesIn,
  type EmailGiven,
  earlierText,
  faceOf,
  type LateNight,
  lateNight,
  listText,
  type Named,
  nameText,
  pageText,
  recordOf,
} from '../../src/api/late-registered-privacy.ts'
import {
  save,
  sendGamePage,
  sendGames,
  sendProfile,
  WINNER_LEVEL,
} from '../../src/api/player-privacy.ts'
import { visitor } from '../../src/api/registration.ts'
import { said, savedPlayer } from '../../src/api/saved-player-edits.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * D-2026-12-27-01: in a game with an Always private player, everyone else sees no Win chance
 * percentage, no Upset mark and no level row. Their name is masked, and their earlier games and record are
 * not shown. Here the player was a plain club record when the game was played, and only later registered
 * and chose Always private: their old games hide the same things as new ones.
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
/** `whose` is the Always private player the read is about: the control first, then the late one. */
type Read = (night: LateNight, viewer: AppClient, whose: Named) => Promise<Shown>
/** What the visitor and what the other Player gets. */
type Texts = readonly [visitor: string, player: string]
const both = (text: string): Texts => [text, text]

async function openPage({ matchId, matchIds }: LateNight, viewer: AppClient) {
  const reply = await sendGamePage(viewer, matchId)
  expect(reply.status, said(reply)).toBe(200)
  // Someone on the page always has the first match as an earlier game: the Public player.
  const earlier = [...reply.body.match.teamA, ...reply.body.match.teamB].flatMap(
    (face) => face.earlierGames,
  )
  expect(earlier.map((game) => game.id)).toContain(matchIds[0])
  return { reply, chances: chancesIn(reply.body) }
}
/** The list of games of a Public player who was in both games. */
async function openList({ listed, sessionId }: LateNight, viewer: AppClient) {
  const reply = await sendGames(viewer, listed.playerId)
  expect(reply.status, said(reply)).toBe(200)
  const games = reply.body.games.find((session) => session.id === sessionId)?.games ?? []
  return { reply, games, chances: chancesIn(reply.body) }
}

/** The Win chance and the late player's level row on the game's page. */
const gamePage: Read = async (night, viewer) => {
  const { reply, chances } = await openPage(night, viewer)
  return { text: pageText(reply, night.late), chances }
}
/** The Win chance in the list of games. */
const listOfGames: Read = async (night, viewer) => {
  const { games, chances } = await openList(night, viewer)
  return { text: listText(games, night.matchIds), chances }
}
const nameOnGamePage: Read = async (night, viewer, whose) => {
  const { reply, chances } = await openPage(night, viewer)
  return { text: nameText(reply, whose), chances }
}
const nameInListOfGames: Read = async (night, viewer, whose) => {
  const { reply, chances } = await openList(night, viewer)
  return { text: nameText(reply, whose), chances }
}
const earlierOnGamePage: Read = async (night, viewer, whose) => {
  const { reply, chances } = await openPage(night, viewer)
  return { text: earlierText(reply, whose), chances }
}

const LATER: EmailGiven = 'in Edit details, after the game'

const PAGE_SHOWN = '91/9%, Upset false, level row Advanced High'
const PAGE_HIDDEN = 'no percentage, no Upset, no level row'
const LIST_SHOWN = '91/9%, Upset false; 91/9%, Upset false'
const LIST_HIDDEN = 'no percentage, no Upset; no percentage, no Upset'
const FULL_NAME = 'the full name'
const MASKED_NAME = 'only the masked name'
const EARLIER_SHOWN = 'earlier games 1, record 1-0'
const EARLIER_HIDDEN = 'earlier games 0, no record'

/** Plays the games, makes the three reads and checks each one for both viewers. */
async function hiddenAfterRegistering(given: EmailGiven, read: Read, shown: Texts, hidden: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  const night = await lateNight(admin, given, (opened) => {
    club = opened
  })
  const { late, control, other, registerLate } = night
  guest = await visitor()
  const viewers = [guest, other.client] as const
  const readBoth = async (whose: Named) => {
    const [visitorSaw, playerSaw] = [
      await read(night, viewers[0], whose),
      await read(night, viewers[1], whose),
    ]
    return {
      texts: [visitorSaw.text, playerSaw.text],
      chances: [...visitorSaw.chances, ...playerSaw.chances],
    }
  }
  const nothing = { texts: both(hidden), chances: [] }

  expect(await readBoth(control), 'the control, to a visitor and another Player').toEqual(nothing)

  await save(control.client, 'profileVisibility', 'public')
  expect(
    (await readBoth(late)).texts,
    'not registered yet, to a visitor and another Player',
  ).toEqual(shown)

  const { client, playerId } = await registerLate()
  if (!club) throw new Error('[e2e] no club')
  // The record that played is now theirs, and the only one of them the club has.
  expect(await recordOf(club.queue, playerId)).toBe(late.clubPlayerId)
  expect((await savedPlayer(club.queue, late.clubPlayerId)).identity).toBe('registered')
  await save(client, 'profileVisibility', 'always_private')
  for (const viewer of viewers) {
    const profile = await sendProfile(viewer, playerId)
    expect(profile.body.profile).toMatchObject({ fullName: late.masked })
  }
  expect(await readBoth(late), 'registered, to a visitor and another Player').toEqual(nothing)
  return { night, client, playerId }
}

test("REG-161 a player saved with an email who registered after a game and chose Always private: the game's page hides its Win chance and their level row from others", async () => {
  await hiddenAfterRegistering('when saved', gamePage, both(PAGE_SHOWN), PAGE_HIDDEN)
})

test("REG-161b a player saved with an email who registered after a game and chose Always private: another player's list of games hides its Win chance from others", async () => {
  await hiddenAfterRegistering('when saved', listOfGames, both(LIST_SHOWN), LIST_HIDDEN)
})

test("REG-161c a player saved by name, given an email after a game, who then registered and chose Always private: the game's page hides its Win chance and their level row from others", async () => {
  await hiddenAfterRegistering(LATER, gamePage, both(PAGE_SHOWN), PAGE_HIDDEN)
})

test("REG-161d a player saved by name, given an email after a game, who then registered and chose Always private: another player's list of games hides its Win chance from others", async () => {
  await hiddenAfterRegistering(LATER, listOfGames, both(LIST_SHOWN), LIST_HIDDEN)
})

// A visitor sees a masked name for someone with no account too, so only the other Player's answer changes.
test("REG-161e a player saved with an email who registered after a game and chose Always private: the game's page hides their full name from another signed-in player", async () => {
  const shown = [MASKED_NAME, FULL_NAME] as const
  await hiddenAfterRegistering('when saved', nameOnGamePage, shown, MASKED_NAME)
})

test("REG-161f a player saved with an email who registered after a game and chose Always private: another player's list of games hides their full name from others", async () => {
  await hiddenAfterRegistering('when saved', nameInListOfGames, both(FULL_NAME), MASKED_NAME)
})

test("REG-161g a player saved with an email who registered after a game and chose Always private: the game's page hides their earlier games and win-loss record from others", async () => {
  await hiddenAfterRegistering('when saved', earlierOnGamePage, both(EARLIER_SHOWN), EARLIER_HIDDEN)
})

test('REG-161h a player saved with an email who registered after a game and chose Always private: they still see all of it themselves', async () => {
  const { night, client, playerId } = await hiddenAfterRegistering(
    'when saved',
    gamePage,
    both(PAGE_SHOWN),
    PAGE_HIDDEN,
  )
  const { reply } = await openPage(night, client)
  expect(faceOf(reply, night.late)).toMatchObject({
    playerId,
    name: night.late.fullName,
    skillGroup: WINNER_LEVEL.group,
  })
  expect(pageText(reply, night.late)).toBe(PAGE_SHOWN)
  expect(earlierText(reply, night.late)).toBe(EARLIER_SHOWN)
  const list = await openList(night, client)
  expect(listText(list.games, night.matchIds)).toBe(LIST_SHOWN)
  expect(nameText(list.reply, night.late)).toBe(FULL_NAME)
})
