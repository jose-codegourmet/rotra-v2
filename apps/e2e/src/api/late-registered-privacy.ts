import { randomUUID } from 'node:crypto'
import { readClock } from '../clock.ts'
import type { ApiReply, AppClient } from './client.ts'
import { unique } from './clubs.ts'
import {
  type Face,
  facesOf,
  type GamePage,
  type GamePill,
  joinableClub,
  type Person,
  save,
  valuesIn,
  WINNER_LEVEL,
} from './player-privacy.ts'
import { ADMIN_LINK, newPlayer, register, visitor } from './registration.ts'
import { addNewPlayer, freshEmail, said, savedPlayer, sendEdit } from './saved-player-edits.ts'
import { ensureVenue } from './schedule.ts'
import { ValidityClub } from './session-validity.ts'
import { startInsideOnePeriod } from './standings.ts'

/**
 * A person a club saved without an account, who plays a finished game and only then registers and
 * chooses Always private, for REG-161 to REG-161h.
 */

/** How the club has the email the person later registers with. */
export type EmailGiven = 'when saved' | 'in Edit details, after the game'

/** What an answer may call a person: their full name, or the masked one. */
export type Named = { fullName: string; masked: string }

export type LateNight = {
  /** The person, by the club's record; in both games, on the winning team. */
  late: Named & { clubPlayerId: string }
  /** Registered and Always private before the games, and in both of them. */
  control: Person
  /** Registered and Public, and in both games: their list of games is read. */
  listed: Person
  /** Registered and signed in, and in both games. */
  other: Person
  sessionId: string
  /** The session's second game: its page also has the first one, as an earlier game. */
  matchId: string
  matchIds: string[]
  /** Gives the record its email if it has none yet, then registers the person with that email. */
  registerLate: () => Promise<{ client: AppClient; playerId: string }>
}

/** `opened` gets the club before the night starts, so a failure in it can still be closed. */
export async function lateNight(
  admin: AppClient,
  given: EmailGiven,
  opened: (club: ValidityClub) => void,
): Promise<LateNight> {
  const { clubId, queue, join } = await joinableClub(admin, 'late registered')
  const clients: AppClient[] = [queue]
  let club: ValidityClub
  const token = unique()
  const fullName = `Wilma${token} Ybanez${token}`
  const email = freshEmail()
  let control: Person
  let listed: Person
  let other: Person
  let clubPlayerId: string
  let lateClient: AppClient
  try {
    const joined = async (first: string, last: string) => {
      const made = await join(first, last)
      clients.push(made.client)
      return made
    }
    listed = await joined('Felix', 'Quizon')
    other = await joined('Sonia', 'Zamora')
    control = await joined('Lando', 'Verano')
    await save(listed.client, 'profileVisibility', 'public')
    await save(control.client, 'profileVisibility', 'always_private')
    clubPlayerId = await addNewPlayer(queue, {
      name: fullName,
      ...(given === 'when saved' ? { email } : {}),
    })
    // An unclaimed record's `playerId` is the id of the entry the clubs share, not of a player.
    const { identity } = await savedPlayer(queue, clubPlayerId)
    if (identity !== (given === 'when saved' ? 'unclaimed' : 'guest'))
      throw new Error(`[e2e] the new record is ${identity}`)
    lateClient = await visitor()
    clients.push(lateClient)
    const memberOf = async (who: Person) => {
      const id = await recordOf(queue, who.playerId)
      return {
        client: who.client,
        playerId: who.playerId,
        fullName: who.fullName,
        clubPlayerId: id,
      }
    }
    club = new ValidityClub(
      clubId,
      queue,
      {
        // The session needs only the club record; there is no player yet.
        winner: { client: lateClient, playerId: '', fullName, clubPlayerId },
        firstPartner: await memberOf(listed),
        secondPartner: await memberOf(other),
        loser: await memberOf(control),
      },
      await ensureVenue(queue, `Late Hall ${unique()}`),
      startInsideOnePeriod([], (await readClock('go')).nowMs + 5 * 60_000, 2 * 3_600_000),
    )
  } catch (error) {
    for (const client of clients) await client.dispose()
    throw error
  }
  opened(club)

  const session = await club.prepare()
  const entry = (await club.api.readRoster(session.id)).find((e) => e.clubPlayerId === clubPlayerId)
  if (!entry) throw new Error('[e2e] the person is not on the roster')
  // Nobody else in the games is Advanced, so that level is theirs wherever an answer has it.
  await queue.post(`/api/sessions/${session.id}/roster/${entry.id}/level`, {
    level: WINNER_LEVEL.code,
    operationId: randomUUID(),
  })
  await session.start()
  await session.playNight()
  await session.done()
  const { matches } = await club.api.readQueue(session.id)
  const matchIds = matches
    .filter((m) => m.state === 'completed')
    .sort((a, b) => a.matchNo - b.matchNo)
    .map((m) => m.id)
  const matchId = matchIds[1]
  if (!matchId || matchIds.length !== 2)
    throw new Error(`[e2e] ${matchIds.length} matches played, not 2`)

  return {
    late: { clubPlayerId, fullName, masked: 'W*** Y***' },
    control,
    listed,
    other,
    sessionId: session.id,
    matchId,
    matchIds,
    registerLate: async () => {
      if (given === 'in Edit details, after the game') {
        const reply = await sendEdit(queue, clubPlayerId, {
          fullName,
          nickname: '',
          level: WINNER_LEVEL.code,
          email,
        })
        if (reply.status !== 200) throw new Error(`[e2e] Edit details -> ${said(reply)}`)
      }
      // The Admin link names no club: only the email leads to the club's record.
      const typed = { ...newPlayer('Late'), fullName, email }
      const { playerId } = await register(lateClient, ADMIN_LINK, typed)
      return { client: lateClient, playerId }
    },
  }
}

/** The club's one record of this player; throws when it has none, or two. */
export async function recordOf(queue: AppClient, playerId: string) {
  const { players } = await queue.get<{ players: { id: string; playerId: string | null }[] }>(
    '/api/club/players',
  )
  const own = players.filter((p) => p.playerId === playerId)
  if (own.length !== 1 || !own[0])
    throw new Error(`[e2e] the club has ${own.length} records of the player ${playerId}`)
  return own[0].id
}

/**
 * Every Win chance value an answer gives, whatever the game and field: each percentage, Upset, row,
 * rating and average that is not null. The finished mark and the places of the faces tell nothing.
 */
export const chancesIn = (answer: unknown) =>
  valuesIn(answer)
    .filter(
      ({ path, value }) =>
        value !== null &&
        /(^|\.)(winChance|upset)(\.|$)/.test(path) &&
        !/\.winChance\.(lasting|team[AB]\.players\.\d\.id)$/.test(path),
    )
    .map(({ path, value }) => `${path}=${value}`)

const pillText = ({ winChance, upset }: GamePill) => {
  const percentages = winChance ? [winChance.a, winChance.b].sort((a, b) => b - a) : null
  return `${percentages ? `${percentages.join('/')}%` : 'no percentage'}, ${upset == null ? 'no Upset' : `Upset ${upset}`}`
}

const isNamed =
  ({ fullName, masked }: Named) =>
  ({ name }: { name: string }) =>
    name === fullName || name === masked

/** The one face a person has on a game's page. */
export function faceOf(reply: ApiReply<GamePage>, person: Named) {
  const [face, ...more] = facesOf(reply).filter(isNamed(person))
  if (!face || more.length)
    throw new Error(`[e2e] the person is not on the page once: ${said(reply)}`)
  return face as Face & { beforeGame: { wins: number; losses: number } | null }
}

/** Whether an answer has a person's full name anywhere, or only the masked one. */
export function nameText(reply: ApiReply<unknown>, { fullName, masked }: Named) {
  const names = valuesIn(reply.body).map(({ value }) => value)
  if (names.some((value) => typeof value === 'string' && value.includes(fullName)))
    return 'the full name'
  if (!names.includes(masked))
    throw new Error(`[e2e] the person is not in the answer: ${said(reply)}`)
  return 'only the masked name'
}

/** What a game's page shows of a person's earlier games that session, and their record in them. */
export function earlierText(reply: ApiReply<GamePage>, person: Named) {
  const { earlierGames, beforeGame } = faceOf(reply, person)
  return `earlier games ${earlierGames.length}, ${beforeGame ? `record ${beforeGame.wins}-${beforeGame.losses}` : 'no record'}`
}

/** What a game's page shows of its Win chance and of one person's level row, in words without ids. */
export function pageText(reply: ApiReply<GamePage>, person: Named) {
  const { teamA, teamB, winChance } = reply.body.match
  if (!winChance) throw new Error(`[e2e] the page has no Win chance: ${said(reply)}`)
  faceOf(reply, person)
  const isPerson = isNamed(person)
  // The breakdown's players are in the order of the team's faces.
  const [team, at] = teamA.some(isPerson)
    ? [winChance.teamA, teamA.findIndex(isPerson)]
    : [winChance.teamB, teamB.findIndex(isPerson)]
  const row = team?.players?.[at]?.rows?.find(({ key }) => key === 'level')
  const { detail } = (row ?? {}) as { detail?: string }
  return `${pillText({ winChance: winChance.chance, upset: winChance.upset })}, ${row ? `level row ${detail}` : 'no level row'}`
}

/** What a list of games shows for each of these games, in the order they were played. */
export const listText = (games: ({ id: string } & GamePill)[], matchIds: string[]) =>
  matchIds
    .map((id) => {
      const game = games.find((g) => g.id === id)
      if (!game) throw new Error(`[e2e] the list does not have the game ${id}`)
      return pillText(game)
    })
    .join('; ')
