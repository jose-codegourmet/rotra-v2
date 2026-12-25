import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { request } from '@playwright/test'
import { CLUB, TEST_PASSWORD } from '../seed/config.ts'
import { appUrl } from '../stack.ts'
import { AppClient } from './client.ts'
import { asQueueMaster } from './sign-in.ts'

/** The two account requests a Player sends and Admin reviews: password reset and contact change. */

export type FreshPlayer = { playerId: string; email: string; password: string; fullName: string }

export type ResetRequest = {
  id: string
  email: string
  status: 'pending' | 'issued' | 'declined'
  playerId: string | null
  canIssue: boolean
}

export type OwnContactRequest = {
  id: string
  field: 'phone' | 'email'
  originalValue: string | null
  proposedValue: string
  status: string
}

export type AdminContactRequest = {
  requestId: string
  playerId: string
  field: 'phone' | 'email'
  fromValue: string
  toValue: string
  status: string
  player: { rtrId: string; email?: string }
}

export type Account = { playerId: string; phone: string; email: string; revision: string }

/** An address no other test, run or seeded account uses. */
export const freshEmail = (label: string) =>
  `e2e-requests-${label}-${randomUUID().slice(0, 8)}@rotra.test`

/** 0928: a prefix the seed (0917 000 00NN) never uses. */
const freshPhone = () => `0928${String(randomInt(10_000_000)).padStart(7, '0')}`

/**
 * A signed-out visitor on the Player app with a network address of their own. Go limits registrations,
 * claims, reset calls and sign-ins per address and hour; from the suite's one address, repeated runs
 * without a reseed (UI mode) would use up the budget the seed and REG-33 share.
 */
async function playerVisitor() {
  const address = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
  return new AppClient(
    'player',
    await request.newContext({
      baseURL: appUrl('player'),
      extraHTTPHeaders: { 'X-Forwarded-For': address },
    }),
  )
}

/** A signed-in Player with an address of their own. */
export async function signInPlayer(identifier: string, password: string) {
  const client = await playerVisitor()
  await client.post('/api/auth/sign-in', { identifier, password })
  return client
}

/**
 * A new password account from the Admin link (`POST /api/register`): it joins no club, so no seeded
 * club changes. Its email is not confirmed yet (identity README, Registration sources).
 */
export async function registerPlayer(label: string): Promise<FreshPlayer> {
  const email = freshEmail(label)
  const fullName = `Requests ${label}`
  const visitor = await playerVisitor()
  try {
    const result = await visitor.post<{ status: string; playerId?: string }>('/api/register', {
      attempt: randomBytes(32).toString('hex'),
      values: {
        fullName,
        nickname: '',
        playingStyle: '',
        experienceYears: '',
        experienceMonths: '',
        facebook: '',
        instagram: '',
        youtube: '',
        linkedin: '',
        email,
        phone: freshPhone(),
        password: TEST_PASSWORD,
        cityCode: CLUB.cityCode,
      },
    })
    if (result.status !== 'registered' || !result.playerId)
      throw new Error(`[e2e] Registering ${email} returned ${result.status}.`)
    return { playerId: result.playerId, email, password: TEST_PASSWORD, fullName }
  } finally {
    await visitor.dispose()
  }
}

/**
 * A new password account from a club's claim link, which confirms the email at once (D-2026-11-11-08),
 * so the account may ask for a contact change. The last extra club adds the guest, issues the link
 * and deletes its saved player again, so its Saved players end as they were.
 */
export async function claimPlayer(label: string): Promise<FreshPlayer> {
  const email = freshEmail(label)
  const fullName = `Requests ${label}`
  const qm = await asQueueMaster(2)
  const visitor = await playerVisitor()
  let clubPlayerId = ''
  try {
    const saved = await qm.post<{ clubPlayerId: string }>('/api/club/players', {
      operationId: randomUUID(),
      name: fullName,
      level: 'intermediate_mid',
    })
    clubPlayerId = saved.clubPlayerId
    const link = await qm.post<{ token: string }>(
      `/api/club/players/${clubPlayerId}/registration-link`,
    )
    const { playerId } = await visitor.post<{ playerId: string }>(`/api/claim/${link.token}`, {
      email,
      password: TEST_PASSWORD,
      phone: freshPhone(),
      fullName,
      nickname: '',
      playingStyle: '',
      socialLinks: {},
    })
    return { playerId, email, password: TEST_PASSWORD, fullName }
  } finally {
    if (clubPlayerId) await qm.delete(`/api/club/players/${clubPlayerId}`)
    await visitor.dispose()
    await qm.dispose()
  }
}

/** The status of one sign-in attempt on the Player app; the client is thrown away. */
export async function signInStatus(identifier: string, password: string) {
  const visitor = await playerVisitor()
  try {
    return (await visitor.send('POST', '/api/auth/sign-in', { identifier, password })).status
  } finally {
    await visitor.dispose()
  }
}

/** The account as its own Player reads it, on a new sign-in. */
export async function readAccount(identifier: string, password: string) {
  const client = await signInPlayer(identifier, password)
  try {
    return (await client.get<{ account: Account }>('/api/me/account')).account
  } finally {
    await client.dispose()
  }
}

/** Forgot password: P-FORGOT's Request password reset, as a signed-out visitor. */
export async function requestPasswordReset(email: string) {
  const visitor = await playerVisitor()
  try {
    return await visitor.send('POST', '/api/auth/password-reset', { email })
  } finally {
    await visitor.dispose()
  }
}

/** P-RESET's Save password with an Admin-issued link's token, as a signed-out visitor. */
export async function usePasswordLink(token: string, password: string) {
  const visitor = await playerVisitor()
  try {
    return await visitor.send<{
      saved?: boolean
      error?: { code: string; fields?: Record<string, string> }
    }>('POST', '/api/auth/reset-password', { token, password })
  } finally {
    await visitor.dispose()
  }
}

/** The Admin list's rows (first page, newest first) for one submitted address. */
export async function resetRequestsOf(admin: AppClient, email: string) {
  const { rows } = await admin.get<{ rows: ResetRequest[] }>('/api/password-reset-requests')
  return rows.filter((row) => row.email === email)
}

export async function contactRequestsOf(admin: AppClient, playerId: string) {
  const { requests } = await admin.get<{ requests: AdminContactRequest[] }>(
    '/api/contact-change-requests',
  )
  return requests.filter((entry) => entry.playerId === playerId)
}

/** P-CONTACT-REQUEST's Send for review, for a new email. */
export const sendEmailChange = (player: AppClient, value: string) =>
  player.send<{ request: OwnContactRequest }>('POST', '/api/account/contact-change', {
    commandId: randomUUID(),
    field: 'email',
    value,
  })

export const ownContactRequest = async (player: AppClient) =>
  (await player.get<{ request: OwnContactRequest | null }>('/api/account/contact-change')).request

/** The Admin app called with a Player's pass as the bearer token instead of an Admin's. */
export async function adminAppWithPlayerPass(player: AppClient) {
  const { cookies } = await player.context.storageState()
  const pass = cookies.find((cookie) => cookie.name === 'rotra-player-access')?.value
  if (!pass) throw new Error('[e2e] the signed-in Player has no access pass cookie')
  return new AppClient(
    'admin',
    await request.newContext({
      baseURL: appUrl('admin'),
      extraHTTPHeaders: { Authorization: `Bearer ${pass}` },
    }),
  )
}

/** The Admin app called with every cookie of a Player's session. */
export async function adminAppWithPlayerCookies(player: AppClient) {
  return new AppClient(
    'admin',
    await request.newContext({
      baseURL: appUrl('admin'),
      storageState: await player.context.storageState(),
    }),
  )
}

/** Declines whatever these tests left pending, so no later test meets it. */
export async function declinePending(admin: AppClient, emails: string[], playerIds: string[]) {
  for (const email of emails)
    for (const row of await resetRequestsOf(admin, email))
      if (row.status === 'pending')
        await admin.post(`/api/password-reset-requests/${row.id}`, { action: 'decline' })
  for (const playerId of playerIds)
    for (const entry of await contactRequestsOf(admin, playerId))
      if (entry.status === 'pending')
        await admin.post(`/api/contact-change-requests/${entry.requestId}/decline`)
}
