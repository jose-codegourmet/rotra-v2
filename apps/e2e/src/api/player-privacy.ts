import { randomUUID } from 'node:crypto'
import { readClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { ApiReply, AppClient } from './client.ts'
import { ownClub, unique } from './clubs.ts'
import { clubLink } from './registration.ts'
import type { Lookup } from './saved-players.ts'
import { licensedClub, registerPlayer } from './saved-players.ts'
import { ensureVenue } from './schedule.ts'
import { ROLES, type Role, ValidityClub } from './session-validity.ts'
import { startInsideOnePeriod } from './standings.ts'

/**
 * The three privacy settings of a registered player (profile visibility, phone privacy, Hide me from
 * Player Information) and the reads they change, for REG-136 to REG-145, REG-153 and REG-157.
 */

export type Visibility = 'public' | 'private' | 'always_private'
export type Privacy = {
  profileVisibility: Visibility
  phoneHidden: boolean
  hiddenFromDirectory: boolean
}
type Account = Privacy & { phone: string; revision: string }

export type Person = {
  client: AppClient
  playerId: string
  rtrId: string
  email: string
  fullName: string
  nickname: string
  /** The name as "first letter of each word followed by `***`" (identity module). */
  masked: string
  /** What tells who they are: each word of the name and the nickname, and the token all three carry. */
  names: string[]
}

/**
 * Registers a player as `first last`, each word and the nickname ending in a token of their own, so a
 * part of the name is found in an answer too. `path` is the Admin link unless given.
 */
export async function person(first: string, last: string, path?: string): Promise<Person> {
  const token = unique()
  const words = [`${first}${token}`, `${last}${token}`]
  const names = { fullName: words.join(' '), nickname: `Palayaw${token}` }
  const { client, typed, profile } = await registerPlayer(names, path)
  return {
    client,
    playerId: profile.playerId,
    rtrId: profile.rtrId,
    email: typed.email,
    ...names,
    masked: words.map((word) => `${word[0]}***`).join(' '),
    names: [...words, names.nickname, token],
  }
}

// ---------- The settings ----------

const readAccount = async (player: AppClient) =>
  (await player.get<{ account: Account }>('/api/me/account')).account

const privacyOf = ({ profileVisibility, phoneHidden, hiddenFromDirectory }: Account): Privacy => ({
  profileVisibility,
  phoneHidden,
  hiddenFromDirectory,
})

/** The three settings as the player's own account read has them. */
export const readPrivacy = async (player: AppClient) => privacyOf(await readAccount(player))

/** The player's own phone, as stored (+63…). */
export const ownPhone = async (player: AppClient) => (await readAccount(player)).phone

const ROUTES: Record<keyof Privacy, string> = {
  profileVisibility: '/api/me/profile-visibility',
  phoneHidden: '/api/me/phone-privacy',
  hiddenFromDirectory: '/api/me/directory-visibility',
}

/** Saves one setting on Privacy and contact, and throws unless the saved account has it. */
export async function save<K extends keyof Privacy>(player: AppClient, key: K, value: Privacy[K]) {
  const { revision } = await readAccount(player)
  const { account } = await player.post<{ account: Account }>(ROUTES[key], {
    [key]: value,
    expectedRevision: revision,
  })
  if (account[key] !== value)
    throw new Error(`[e2e] ${key} is ${account[key]} after saving ${value}`)
}

// ---------- The reads ----------

type Chance = { a: number; b: number; favored: string | null; strong: boolean }

export type Profile = {
  fullName: string
  nickname: string | null
  profileVisibility: Visibility
}
/** A game's Win chance pill; both are null for a viewer who may not see them (D-2026-12-26-01). */
export type GamePill = { winChance?: Chance | null; upset?: boolean | null }
export type Games = { id: string; games: ({ id: string } & GamePill)[] }[]

/** Any answer comes back from these. */
export const sendProfile = (viewer: AppClient, playerId: string) =>
  viewer.send<{ profile: Profile }>('GET', `/api/players/${playerId}`)
export const sendRank = (viewer: AppClient, playerId: string) =>
  viewer.send<{ rank: { fullName: string } }>('GET', `/api/players/${playerId}/rank`)
export const sendGames = (viewer: AppClient, playerId: string) =>
  viewer.send<{ games: Games }>('GET', `/api/players/${playerId}/games`)
export const sendRtrId = (viewer: AppClient, rtrId: string) =>
  viewer.send<{ playerId: string }>('GET', `/api/rtr-ids/${rtrId}`)
/** A club's Player lookup; `lookup` (saved-players.ts) gives the body only. */
export const sendLookup = (queue: AppClient, typed: string) =>
  queue.send<Lookup>('GET', `/api/players?q=${encodeURIComponent(typed)}`)

export type ClubMember = {
  playerId: string | null
  name: string
  nickname: string | null
  level: string | null
  masked: boolean
}
/** The club page: its `members` are the Members card and the full members list (one read). */
export const sendClubPage = (viewer: AppClient, clubId: string) =>
  viewer.send<{ page: { members: ClubMember[] } }>('GET', `/api/clubs/${clubId}`)

export type Face = {
  playerId: string | null
  /** Only ever sent as false: the face opens nothing. */
  opensProfile?: boolean
  name: string
  skillGroup: string | null
  earlierGames: ({ id: string } & GamePill)[]
}
type WinChanceTeam = {
  players?: { id: string; rows?: { key: string; value: number }[] | null; rating?: number | null }[]
  average?: number | null
}
/**
 * The Win chance dialog's breakdown: `players` are in the order of the team's faces. `chance` is the
 * overall percentage. All but `lasting` (the finished mark) and the face ids is null or left out for a
 * viewer who may not see it (D-2026-12-26-01; owner, December 27, 2026).
 */
export type WinChance = {
  chance: Chance | null
  upset: boolean | null
  lasting: boolean
  teamA?: WinChanceTeam | null
  teamB?: WinChanceTeam | null
}
export type GamePage = { match: { teamA: Face[]; teamB: Face[]; winChance?: WinChance } }
export const sendGamePage = (viewer: AppClient, matchId: string) =>
  viewer.send<GamePage>('GET', `/api/matches/${matchId}`)
export const facesOf = ({ body }: ApiReply<GamePage>) => [...body.match.teamA, ...body.match.teamB]

// ---------- Clubs ----------

const NAMES: Record<Role, [string, string]> = {
  winner: ['Wilma', 'Ybanez'],
  firstPartner: ['Felix', 'Quizon'],
  secondPartner: ['Sonia', 'Zamora'],
  loser: ['Lando', 'Verano'],
}

/** A new licensed club; `join` registers a player through its invite link, which saves them to it. */
export async function joinableClub(admin: AppClient, label: string) {
  const { clubId, queue } = await licensedClub(admin, `privacy ${label}`)
  const link = clubLink(clubId, (await ownClub(queue)).inviteCode)
  return { clubId, queue, join: (first: string, last: string) => person(first, last, link) }
}

/**
 * The level of the `winner` at the club and in the session: nobody else there is Advanced, so the level
 * is theirs wherever an answer has it. `value` is its place in the nine levels, as Win chance counts it.
 */
export const WINNER_LEVEL = { code: 'advanced_high', group: 'advanced', value: 8 } as const

export type PrivacyNight = {
  club: ValidityClub
  people: Record<Role, Person>
  sessionId: string
  /** The session's two matches in the order played; all four people are in both. */
  matchIds: [string, string]
}

/**
 * A club whose four registered players played a ranked session to Session done (session-validity.ts), with the
 * clock left on that night: leaderboards count no game that is later than now. `opened` gets the club
 * before the night starts, so a failure in it can still be closed.
 */
export async function privacyNight(
  admin: AppClient,
  label: string,
  opened: (club: ValidityClub) => void,
): Promise<PrivacyNight> {
  const { clubId, queue, join } = await joinableClub(admin, label)
  const joined: Person[] = []
  let club: ValidityClub
  try {
    for (const role of ROLES) joined.push(await join(...NAMES[role]))
    const saved = await new QueueMasterApi(queue).clubPlayers()
    const members = Object.fromEntries(
      ROLES.map((role, i) => {
        const { client, playerId, fullName } = joined[i] as Person
        const clubPlayerId = saved.find((p) => p.playerId === playerId)?.id
        if (!clubPlayerId) throw new Error(`[e2e] ${role} is not a saved player of the club`)
        return [role, { client, playerId, fullName, clubPlayerId }]
      }),
    ) as ValidityClub['members']
    const venueId = await ensureVenue(queue, `Privacy Hall ${unique()}`)
    const { nowMs } = await readClock('go')
    const start = startInsideOnePeriod([], nowMs + 5 * 60_000, 2 * 3_600_000)
    club = new ValidityClub(clubId, queue, members, venueId, start)
  } catch (error) {
    for (const { client } of joined) await client.dispose()
    await queue.dispose()
    throw error
  }
  opened(club)
  const session = await club.prepare()
  const { clubPlayerId } = club.members.winner
  const entry = (await club.api.readRoster(session.id)).find((e) => e.clubPlayerId === clubPlayerId)
  if (!entry) throw new Error('[e2e] the winner is not on the roster')
  await queue.post(`/api/sessions/${session.id}/roster/${entry.id}/level`, {
    level: WINNER_LEVEL.code,
    operationId: randomUUID(),
  })
  await session.start()
  await session.playNight()
  const { recordGames } = await session.done()
  if (!recordGames) throw new Error('[e2e] the session is not ranked after Session done')
  const { matches } = await club.api.readQueue(session.id)
  const played = matches
    .filter((m) => m.state === 'completed')
    .sort((a, b) => a.matchNo - b.matchNo)
  const [first, second] = played
  if (!first || !second || played.length !== 2)
    throw new Error(`[e2e] ${played.length} matches played, not 2`)
  return {
    club,
    people: Object.fromEntries(ROLES.map((role, i) => [role, joined[i]])) as Record<Role, Person>,
    sessionId: session.id,
    matchIds: [first.id, second.id],
  }
}

/** Every value in an answer with its path, such as `teamA.players.0.rating`. */
export function valuesIn(answer: unknown, path: string[] = []): { path: string; value: unknown }[] {
  if (answer === null || typeof answer !== 'object')
    return [{ path: path.join('.'), value: answer }]
  return Object.entries(answer).flatMap(([key, value]) => valuesIn(value, [...path, key]))
}

/** A prepared session with one free court and nobody on the roster yet. */
export async function preparedSession(queue: AppClient) {
  const api = new QueueMasterApi(queue)
  const { nowMs } = await readClock('go')
  const startAt = Math.ceil(nowMs / 60_000) * 60_000 + 3_600_000
  const sessionId = await api.createSession({
    title: `Privacy ${unique()}`,
    venueId: await api.addVenue(`Privacy Hall ${unique()}`),
    startAt,
    endAt: startAt + 3_600_000,
    allowSingles: false,
    allowDoubles: true,
    minimumGames: 0,
    minimumIsCalculated: false,
    expectedPlayers: 8,
    playersPerCourt: 8,
    courts: [{ label: 'Court 1' }],
  })
  const slug = (await api.readSession(sessionId)).session.publicSlug
  return { sessionId, slug }
}

/** Saved players › a saved player onto the roster; any answer comes back. */
export const sendSavedToRoster = (queue: AppClient, sessionId: string, clubPlayerId: string) =>
  queue.send<{ results: { rosterEntry: { id: string } | null }[] }>(
    'POST',
    `/api/sessions/${sessionId}/roster/batch`,
    {
      operations: [
        {
          op: 'add',
          operationId: randomUUID(),
          source: 'saved',
          clubPlayerId,
          level: 'intermediate_mid',
        },
      ],
    },
  )
