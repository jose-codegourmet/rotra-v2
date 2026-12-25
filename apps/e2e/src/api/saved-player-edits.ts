import { randomUUID } from 'node:crypto'
import { readClock } from '../clock.ts'
import { TEST_PASSWORD } from '../seed/config.ts'
import type { QueueMasterApi } from '../sim/api.ts'
import type { PlayingLevel } from '../sim/rules.ts'
import type { ApiReply, AppClient } from './client.ts'
import { activateFreeLicense, addClub, unique } from './clubs.ts'
import { ADMIN_LINK, type NewPlayer, newPlayer, register, visitor } from './registration.ts'

/** What a Queue Master does to a player already in the club's saved players, for REG-73 to REG-78. */

const MINUTE = 60_000

/** One saved player as `GET /api/club/players` answers it: the whole record, so reads can be compared. */
export type SavedPlayer = {
  id: string
  playerId: string | null
  fullName: string
  nickname: string | null
  clubNickname: string | null
  identity: 'registered' | 'unclaimed' | 'guest'
  rtrId: string | null
  playingLevel: PlayingLevel | null
}

/** Edit details as `GET /api/club/players/{id}` answers it. A guest has no `profile`. */
export type Details = {
  clubPlayerId: string
  identity: 'unclaimed' | 'guest'
  fullName: string
  nickname: string | null
  level: PlayingLevel | null
  profile: { email: string } | null
}

/** What the Edit details form holds. It is saved whole: an empty nickname or level removes it. */
export type Edit = { fullName: string; nickname: string; level: PlayingLevel; email: string }

export type Slot = {
  id: string
  clubPlayerId: string
  nameSnapshot: string
  nicknameSnapshot: string | null
  clubNickname: string | null
}

export type RegisteredPlayer = {
  /** Signed in as the player, on the Player app. */
  client: AppClient
  playerId: string
  fullName: string
  nickname: string
}

/** For a failure message: what the call answered, with its request id. */
export const said = (reply: ApiReply) =>
  `${reply.status} ${JSON.stringify(reply.body)} [request ${reply.requestId}]`

export const freshEmail = () => `e2e-saved-${unique()}@rotra.test`
/** A name no other test or run uses. */
export const freshName = (label: string) => `Reg N ${label} ${unique()}`

/** A new Free club with a license, so that it can use Queue. */
export async function addOwnClub(admin: AppClient, label: string) {
  const id = unique()
  const club = await addClub(admin, label, {
    name: `Reg N ${label} ${id}`,
    username: `regn.${id}`,
  })
  await activateFreeLicense(admin, club.clubId)
  return club.values
}

// ---------- Saved players ----------

export const savedPlayers = async (queue: AppClient) =>
  (await queue.get<{ players: SavedPlayer[] }>('/api/club/players')).players

/** The one record with this id; throws when the list has none. */
export async function savedPlayer(queue: AppClient, id: string) {
  const found = (await savedPlayers(queue)).filter((p) => p.id === id)
  if (found.length !== 1 || !found[0])
    throw new Error(`[e2e] Saved players has ${found.length} records with the id ${id}`)
  return found[0]
}

const playerPath = (id: string, rest = '') => `/api/club/players/${id}${rest}`

export const sendDetailsRead = (queue: AppClient, id: string) =>
  queue.send<{ details: Details }>('GET', playerPath(id))
export const readDetails = async (queue: AppClient, id: string) =>
  (await queue.get<{ details: Details }>(playerPath(id))).details

/** Add player, New player: a guest, or with an email an unclaimed player. */
export async function addNewPlayer(
  queue: AppClient,
  values: { name: string; nickname?: string; email?: string; level?: PlayingLevel },
) {
  const saved = await queue.post<{ clubPlayerId: string }>('/api/club/players', {
    operationId: randomUUID(),
    ...values,
  })
  return saved.clubPlayerId
}

/** Add player, Player Information: saves a registered player. */
export async function saveRegistered(queue: AppClient, playerId: string) {
  const saved = await queue.post<{ clubPlayerId: string }>('/api/club/players', {
    operationId: randomUUID(),
    source: 'directory',
    playerId,
  })
  return saved.clubPlayerId
}

export const sendEdit = (queue: AppClient, id: string, edit: Edit) =>
  queue.send<{ samePerson: { clubPlayerId: string; name: string } | null }>(
    'PATCH',
    playerPath(id),
    {
      ...edit,
      phone: '',
      playingStyle: '',
      experienceYears: null,
      experienceMonths: null,
      socialLinks: { facebook: '', instagram: '', youtube: '', linkedin: '' },
    },
  )
export const sendRename = (
  queue: AppClient,
  id: string,
  name: { fullName: string; nickname: string },
) => queue.send('PATCH', playerPath(id, '/name'), name)
export const sendClubNickname = (queue: AppClient, id: string, clubNickname: string) =>
  queue.send('POST', playerPath(id, '/club-nickname'), { clubNickname })
export const move = (queue: AppClient, id: string, intoClubPlayerId: string, email: string) =>
  queue.post(playerPath(id, '/move'), { intoClubPlayerId, email })
export const sendDelete = (queue: AppClient, id: string) => queue.send('DELETE', playerPath(id))
export const sendRegistrationLink = (queue: AppClient, id: string) =>
  queue.send<{ token: string }>('POST', playerPath(id, '/registration-link'))

export const trustedHostIds = async (queue: AppClient) =>
  (
    await queue.get<{ trustedHosts: { clubPlayerId: string }[] }>('/api/club/trusted-hosts')
  ).trustedHosts.map((host) => host.clubPlayerId)
export const addTrustedHost = (queue: AppClient, clubPlayerId: string) =>
  queue.post('/api/club/trusted-hosts', { clubPlayerId })

// ---------- The player's side ----------

/** A new account from the Admin link, which joins no club, with a nickname of its own. */
export async function registerPlayer(client: AppClient, label: string): Promise<RegisteredPlayer> {
  const person = newPlayer(label)
  const { playerId } = await register(client, ADMIN_LINK, person)
  const nickname = `Own ${unique()}`
  const { account } = await client.get<{ account: { revision: string } }>('/api/me/account')
  await client.patch('/api/me/profile', {
    expectedRevision: account.revision,
    fullName: person.fullName,
    nickname,
    playingStyle: '',
    experienceYears: null,
    experienceMonths: null,
    socialLinks: { facebook: '', instagram: '', youtube: '', linkedin: '' },
  })
  return { client, playerId, fullName: person.fullName, nickname }
}

/** The player's ROTRA profile, read signed in as them (a new account's profile is Private). */
export const readProfile = async (player: Pick<RegisteredPlayer, 'client' | 'playerId'>) =>
  (
    await player.client.get<{
      profile: { playerId: string; fullName: string; nickname: string | null }
    }>(`/api/players/${player.playerId}`)
  ).profile

/** A registration link opened by a signed-out visitor. */
export async function openLink(token: string) {
  const client = await visitor()
  try {
    return await client.send<{ link: { status: string } }>('GET', `/api/claim/${token}`)
  } finally {
    await client.dispose()
  }
}
/** Registers through a registration link. */
export async function sendClaim(token: string, person: NewPlayer) {
  const client = await visitor()
  try {
    return await client.send<{ playerId: string }>('POST', `/api/claim/${token}`, {
      email: person.email,
      password: TEST_PASSWORD,
      phone: person.phone,
      fullName: person.fullName,
      nickname: '',
      playingStyle: '',
      socialLinks: {},
    })
  } finally {
    await client.dispose()
  }
}

// ---------- A prepared session ----------

/** A prepared Queue Session, not started, with these saved players on its roster. */
export async function prepareWith(api: QueueMasterApi, title: string, clubPlayerIds: string[]) {
  const startAt = Math.ceil((await readClock('go')).nowMs / MINUTE) * MINUTE + 60 * MINUTE
  const sessionId = await api.createSession({
    title,
    venueId: await api.addVenue('E2E Saved Players Hall'),
    startAt,
    endAt: startAt + 60 * MINUTE,
    allowSingles: false,
    allowDoubles: true,
    minimumGames: 0,
    minimumIsCalculated: false,
    expectedPlayers: 4,
    playersPerCourt: 4,
    courts: [{ label: 'Court 1' }],
  })
  const { results } = await api.rosterBatch(
    sessionId,
    clubPlayerIds.map((clubPlayerId) => ({
      source: 'saved' as const,
      clubPlayerId,
      level: 'intermediate_mid' as const,
    })),
  )
  if (results.length !== clubPlayerIds.length || results.some((r) => !r.rosterEntry))
    throw new Error('[e2e] a saved player missed the roster')
  return sessionId
}

/** The Queue Master's roster read, with the names each slot shows. */
export const readSlots = async (queue: AppClient, sessionId: string) =>
  (await queue.get<{ roster: Slot[] }>(`/api/sessions/${sessionId}/roster`)).roster
