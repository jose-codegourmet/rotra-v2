import { randomBytes, randomUUID } from 'node:crypto'
import { request } from '@playwright/test'
import { CLUB } from '../seed/config.ts'
import { appUrl } from '../stack.ts'
import { ApiError, AppClient } from './client.ts'
import { activateFreeLicense, addClub, signInClub, unique } from './clubs.ts'
import { ADMIN_LINK, type NewPlayer, newPlayer, type Registered, visitor } from './registration.ts'

/** A club's saved players on Queue (add, list, detail) and Player lookup, for REG-67 to REG-72. */

export type SavedPlayer = {
  id: string
  clubId: string
  playerId: string | null
  fullName: string
  nickname: string | null
  clubNickname: string | null
  identity: 'guest' | 'unclaimed' | 'registered'
  rtrId: string | null
  playingLevel: string | null
  emailOnFile: boolean
  hasPhone: boolean
}

/** Edit details: `profile` is null for a guest. */
export type SavedPlayerDetails = {
  clubPlayerId: string
  identity: 'guest' | 'unclaimed'
  fullName: string
  nickname: string | null
  phoneOnFile: boolean
  level: string | null
  profile: { email: string } | null
}

/** One person in Player lookup's results. `suggestion` is a level. */
export type LookupResult = {
  id: string
  fullName: string
  nickname: string | null
  rtrId: string
  identity: 'unclaimed' | 'registered'
  picture: string | null
  suggestion: string | null
}

/** `savedName` is set instead of a player when the club already saved the person. */
export type Lookup = { savedName: string | null; players: LookupResult[] }

export type NewPersonInput = {
  name: string
  nickname?: string
  email?: string
  phone?: string
  level?: string
}
type Added = { clubPlayerId: string; name: string }

/** Saved players › Add player › New player; any answer comes back. */
export const sendNew = <T = Added>(queue: AppClient, person: NewPersonInput) =>
  queue.send<T>('POST', '/api/club/players', { operationId: randomUUID(), ...person })

/** Add player › Player Information: `playerId` is a lookup result's id; any answer comes back. */
export const sendFound = <T = Added>(
  queue: AppClient,
  playerId: string,
  /** The club's own name, for an unclaimed player. */
  name?: string,
) =>
  queue.send<T>('POST', '/api/club/players', {
    operationId: randomUUID(),
    source: 'directory',
    playerId,
    name,
  })

export const savedPlayers = async (queue: AppClient) =>
  (await queue.get<{ players: SavedPlayer[] }>('/api/club/players')).players

export const detailPath = (clubPlayerId: string) => `/api/club/players/${clubPlayerId}`

export const savedDetails = async (queue: AppClient, clubPlayerId: string) =>
  (await queue.get<{ details: SavedPlayerDetails }>(detailPath(clubPlayerId))).details

export const lookup = (queue: AppClient, typed: string) =>
  queue.get<Lookup>(`/api/players?q=${encodeURIComponent(typed)}`)

/** A club of the test's own with a running license, and its Queue Master's session. */
export async function licensedClub(admin: AppClient, label: string) {
  const { clubId, values } = await addClub(admin, label)
  await activateFreeLicense(admin, clubId)
  return { clubId, queue: await signInClub(values) }
}

export type OwnProfile = {
  playerId: string
  rtrId: string
  fullName: string
  nickname: string | null
}

/**
 * Registers a new Player with a nickname through `path` (the Admin link, or a club invite link) and
 * reads their own profile. `register` in registration.ts always leaves the nickname empty.
 */
export async function registerPlayer(
  names: { fullName: string; nickname: string },
  path = ADMIN_LINK,
): Promise<{ client: AppClient; typed: NewPlayer; profile: OwnProfile }> {
  const typed = { ...newPlayer('Saved'), fullName: names.fullName }
  const client = await visitor()
  try {
    const reply = await client.send<Registered>('POST', path, {
      attempt: randomBytes(32).toString('hex'),
      values: {
        ...typed,
        nickname: names.nickname,
        playingStyle: '',
        experienceYears: '',
        experienceMonths: '',
        facebook: '',
        instagram: '',
        youtube: '',
        linkedin: '',
        ...(path === ADMIN_LINK ? { cityCode: CLUB.cityCode } : {}),
      },
    })
    if (reply.status !== 200 || reply.body.status !== 'registered')
      throw new ApiError(
        'POST',
        path.split('?')[0] ?? path,
        reply.status,
        reply.body,
        reply.requestId,
      )
    const { profile } = await client.get<{ profile: OwnProfile }>('/api/me/profile')
    return { client, typed, profile }
  } catch (error) {
    await client.dispose()
    throw error
  }
}

export const newEmail = () => `e2e-saved-${unique()}@rotra.test`

/** The Queue app called with a Player's session: with all its cookies, and with its access pass as the bearer token. */
export async function onQueueApp(player: AppClient) {
  const storageState = await player.context.storageState()
  const pass = storageState.cookies.find((cookie) => cookie.name === 'rotra-player-access')?.value
  if (!pass) throw new Error('[e2e] the Player session has no rotra-player-access cookie')
  const baseURL = appUrl('queue')
  return {
    cookies: new AppClient('queue', await request.newContext({ baseURL, storageState })),
    pass: new AppClient(
      'queue',
      await request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${pass}` } }),
    ),
  }
}
