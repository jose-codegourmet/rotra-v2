import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { request } from '@playwright/test'
import { CLUB, TEST_PASSWORD } from '../seed/config.ts'
import { appUrl } from '../stack.ts'
import { ApiError, AppClient } from './client.ts'

/** What a person types in the registration form; unique per call, so reruns on one database are safe. */
export type NewPlayer = { fullName: string; email: string; phone: string; password: string }

export type Registered = {
  status: 'registered'
  playerId: string
  rtrId: string
  clubName: string | null
  session: PlayerSession
}
export type PlayerSession = { account: { id: string; name: string; audience: string } }
export type Refusal = {
  error: { code: string; message: string; fields?: Record<string, string> }
}

/** 0918 numbers: the seed and REG-33 use 0917. */
export function newPlayer(label: string): NewPlayer {
  const id = randomUUID().slice(0, 8)
  return {
    fullName: `Reg ${label} ${id}`,
    email: `e2e-registration-${id}@rotra.test`,
    phone: `0918${String(randomInt(10_000_000)).padStart(7, '0')}`,
    password: TEST_PASSWORD,
  }
}

/** The stored form of a typed 09… mobile number. */
export const e164 = (phone: string) => `+63${phone.slice(1)}`

/**
 * A signed-out visitor of the Player app on their own network. Registrations are limited per network
 * for each hour (D-2026-11-09-06, Spam; 30 in Go) and the seed alone makes 20 from this machine, so
 * each visitor names its own address (198.18.0.0/15, reserved for tests) and leaves that budget alone.
 */
export async function visitor() {
  return new AppClient(
    'player',
    await request.newContext({
      baseURL: appUrl('player'),
      extraHTTPHeaders: {
        'X-Forwarded-For': `198.18.${randomInt(256)}.${randomInt(1, 255)}`,
      },
    }),
  )
}

/** The Admin link's route (no club, a city for the RTR ID). */
export const ADMIN_LINK = '/api/register'
/** A club invite link's route; `code` null leaves `?k=` out. */
export const clubLink = (clubId: string, code: string | null) =>
  `/api/register/${clubId}${code === null ? '' : `?k=${encodeURIComponent(code)}`}`

/** Sends the registration form once, as a new attempt; any answer comes back. */
export function sendRegistration<T = Registered | Refusal>(
  client: AppClient,
  path: string,
  player: NewPlayer,
) {
  return client.send<T>('POST', path, {
    attempt: randomBytes(32).toString('hex'),
    values: {
      fullName: player.fullName,
      nickname: '',
      playingStyle: '',
      experienceYears: '',
      experienceMonths: '',
      facebook: '',
      instagram: '',
      youtube: '',
      linkedin: '',
      email: player.email,
      phone: player.phone,
      password: player.password,
      ...(path === ADMIN_LINK ? { cityCode: CLUB.cityCode } : {}),
    },
  })
}

/** Registers and expects an account; anything else (a refusal, `account-match`, 429) throws with its body. */
export async function register(client: AppClient, path: string, player: NewPlayer) {
  const reply = await sendRegistration<Registered>(client, path, player)
  if (reply.status !== 200 || reply.body.status !== 'registered')
    throw new ApiError(
      'POST',
      path.split('?')[0] ?? path,
      reply.status,
      reply.body,
      reply.requestId,
    )
  return reply.body
}

/** POST /api/auth/sign-in; any answer comes back. */
export const sendSignIn = <T = PlayerSession | Refusal>(
  client: AppClient,
  identifier: string,
  password: string,
) => client.send<T>('POST', '/api/auth/sign-in', { identifier, password })
