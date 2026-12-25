import { randomInt, randomUUID } from 'node:crypto'
import { request } from '@playwright/test'
import { CLUB, TEST_PASSWORD } from '../seed/config.ts'
import { type AppName, appUrl } from '../stack.ts'
import { type ApiReply, AppClient, anonymous } from './client.ts'

/** Adding a club in Admin and managing its identity: the club's own calls and Admin's. */

/** The body of Admin › Add club; every field can be overridden. `sourceCommandId` is new on each call. */
export type NewClub = {
  sourceCommandId: string
  name: string
  cityCode: string
  foundingAddress: string
  username: string
  password: string
  price: { pricing: 'free' } | { pricing: 'paid'; monthly: number; yearly: number }
}

export type AdminClub = {
  id: string
  name: string
  username: string
  foundingAddress: string
  foundingLocationCodeId: string
  city: string
  cityCode: string
  licensePricing: 'paid' | 'free'
  licenseMonthly: { amountMinor: number } | null
  licenseYearly: { amountMinor: number } | null
  revision: string
  terms: unknown[]
  pendingNameRequest: { id: string; requestedName: string } | null
}

export type QueueClub = {
  name: string
  foundingAddress: string
  city: string
  cityCode: string
  description: string
  revision: string
  inviteCode: string
  pendingNameChange: { requestedName: string } | null
}

export type Refusal = { error: { code: string; fields?: Record<string, string> } }

export type AddedClub = { clubId: string; values: NewClub }

/** Eight characters no other test, run or seeded club uses (lower-case letters and numbers). */
export const unique = () => randomUUID().slice(0, 8)

/** A valid Free club (so no payment is recorded for it), its name, username and address new on each call. */
export function newClub(label: string, overrides: Partial<NewClub> = {}): NewClub {
  const id = unique()
  return {
    sourceCommandId: randomUUID(),
    name: `Reg K ${label} ${id}`,
    cityCode: CLUB.cityCode,
    foundingAddress: `${id} Founding Street`,
    username: `regk.${id}`,
    password: TEST_PASSWORD,
    price: { pricing: 'free' },
    ...overrides,
  }
}

/** Sends Add club once; any answer comes back. */
export const sendClub = (admin: AppClient, values: NewClub) =>
  admin.send<{ clubId: string; name: string } & Refusal>('POST', '/api/clubs', values)

export async function addClub(
  admin: AppClient,
  label: string,
  overrides: Partial<NewClub> = {},
): Promise<AddedClub> {
  const values = newClub(label, overrides)
  const { clubId } = await admin.post<{ clubId: string }>('/api/clubs', values)
  return { clubId, values }
}

/** Activates a Monthly license of a Free club; `extra` adds fields to the body. */
export const activateFreeLicense = (admin: AppClient, clubId: string, extra: object = {}) =>
  admin.post(`/api/clubs/${clubId}/licenses`, {
    ...extra,
    sourceCommandId: randomUUID(),
    plan: 'Monthly',
  })

export const adminClubs = async (admin: AppClient) =>
  (await admin.get<{ clubs: AdminClub[] }>('/api/clubs')).clubs

export const adminClub = async (admin: AppClient, clubId: string) =>
  (await admin.get<{ club: AdminClub }>(`/api/clubs/${clubId}`)).club

export const clubIdentities = (admin: AppClient) =>
  admin.get<{ names: string[]; usernames: string[] }>('/api/clubs/identity')

export const ownClub = async (queue: AppClient) =>
  (await queue.get<{ club: QueueClub }>('/api/club')).club

/** The club as the Player app's club page shows it. */
export const playerClubPage = async (player: AppClient, clubId: string) =>
  (await player.get<{ page: { club: { name: string; city: string } } }>(`/api/clubs/${clubId}`))
    .page.club

/** A username of exactly `length` characters that no club has; too short for a unique suffix. */
export async function freeShortUsername(admin: AppClient, length: number) {
  const taken = new Set((await clubIdentities(admin)).usernames)
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'
  for (let attempt = 0; attempt < 1000; attempt++) {
    const username = Array.from({ length }, () => letters[randomInt(letters.length)]).join('')
    if (!taken.has(username)) return username
  }
  throw new Error(`[e2e] No free username of ${length} characters.`)
}

/**
 * A signed-out Queue visitor with a network address of their own (198.19.0.0/16, reserved for tests):
 * Go limits sign-ins per address, and repeated runs without a reseed share the suite's one address.
 */
async function queueVisitor() {
  return new AppClient(
    'queue',
    await request.newContext({
      baseURL: appUrl('queue'),
      extraHTTPHeaders: { 'X-Forwarded-For': `198.19.${randomInt(256)}.${randomInt(1, 255)}` },
    }),
  )
}

/** The club's login on Queue. */
export async function signInClub(club: Pick<NewClub, 'username' | 'password'>) {
  const client = await queueVisitor()
  await client.post('/api/auth/sign-in', { identifier: club.username, password: club.password })
  return client
}

/** The status of one Queue sign-in; the client is thrown away. */
export async function clubSignInStatus(username: string, password: string) {
  const client = await queueVisitor()
  try {
    return (await client.send('POST', '/api/auth/sign-in', { identifier: username, password }))
      .status
  } finally {
    await client.dispose()
  }
}

/** Q-CLUB › Request change, as a new command; any answer comes back. */
export const requestName = (queue: AppClient, name: string, extra: object = {}) =>
  queue.send<{ request: { id: string; state: string } } & Refusal>(
    'POST',
    '/api/club/name-change',
    { ...extra, commandId: randomUUID(), name },
  )

/** Admin's Approve name change; any answer comes back. */
export const approveName = (
  admin: AppClient,
  clubId: string,
  requestId: string,
  extra: object = {},
): Promise<ApiReply> =>
  admin.send('PATCH', `/api/clubs/${clubId}`, { ...extra, requestId, decision: 'approved' })

/** The club's name on every read that shows it: its own, Admin's, and two a Player app visitor sees. */
export async function namesShown(admin: AppClient, queue: AppClient, clubId: string) {
  const visitor = await anonymous('player')
  try {
    const own = await ownClub(queue)
    const session = await queue.get<{ account: { name: string } }>('/api/auth/session')
    const listed = (await adminClubs(admin)).filter((club) => club.id === clubId)
    const page = await playerClubPage(visitor, clubId)
    const invite = await visitor.get<{ clubName: string }>(
      `/api/register/${clubId}?k=${encodeURIComponent(own.inviteCode)}`,
    )
    return {
      queueClub: own.name,
      queueSession: session.account.name,
      adminList: listed.map((club) => club.name).join(', '),
      adminDetail: (await adminClub(admin, clubId)).name,
      playerClubPage: page.name,
      playerInvite: invite.clubName,
    }
  } finally {
    await visitor.dispose()
  }
}

/** What `namesShown` answers when every read shows `name`. */
export const everywhere = (name: string) => ({
  queueClub: name,
  queueSession: name,
  adminList: name,
  adminDetail: name,
  playerClubPage: name,
  playerInvite: name,
})

/**
 * The Admin app called with another app's session: once with all its cookies, once with its access
 * pass as the bearer token.
 */
export async function onAdminApp(client: AppClient) {
  const audience: Record<Exclude<AppName, 'admin'>, string> = { queue: 'club', player: 'player' }
  if (client.app === 'admin') throw new Error('[e2e] an Admin session is no intruder')
  const storageState = await client.context.storageState()
  const cookie = `rotra-${audience[client.app]}-access`
  const pass = storageState.cookies.find((entry) => entry.name === cookie)?.value
  if (!pass) throw new Error(`[e2e] the ${client.app} session has no ${cookie} cookie`)
  const baseURL = appUrl('admin')
  return {
    cookies: new AppClient('admin', await request.newContext({ baseURL, storageState })),
    pass: new AppClient(
      'admin',
      await request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${pass}` } }),
    ),
  }
}
