import { randomBytes, randomUUID } from 'node:crypto'
import { readClock } from '../clock.ts'
import { CLUB, TEST_PASSWORD } from '../seed/config.ts'
import type { FinalizationStatus, QueueMasterApi } from '../sim/api.ts'
import type { ApiReply, AppClient } from './client.ts'
import { signIn } from './sign-in.ts'

/**
 * A club of the test's own and its license, through Admin (POST /api/clubs, the price and the license
 * routes) and the club's Queue app, for REG-61 to REG-66. Amounts are centavos on the wire.
 */

export const MINUTE = 60_000
export const DAY = 24 * 60 * MINUTE

type Money = { amountMinor: number; currency: string }

/** A recorded license payment and the term it covers. `endsAt` is the instant access ends. */
export type Term = {
  id: string
  clubId: string
  plan: 'monthly' | 'yearly'
  startsAt: string
  endsAt: string
  pricingAtActivation: 'paid' | 'free'
  paidOn: string | null
  amount: Money
  paymentReference: string
  notes: string
}

/** The price and terms part of the Admin club read. */
export type AdminClub = {
  id: string
  name: string
  licensePricing: 'paid' | 'free'
  licenseMonthly: Money | null
  licenseYearly: Money | null
  revision: string
  terms: Term[]
}

export type Price = { pricing: 'free' } | { pricing: 'paid'; monthly: number; yearly: number }
export type OwnClub = { clubId: string; name: string; username: string }

type Refusal = { error?: { code?: string; fields?: Record<string, string> } }
export const errorOf = (reply: ApiReply) => (reply.body as Refusal | null)?.error
/** For a failure message: what the call answered. */
export const said = (reply: ApiReply) => `${reply.status} ${JSON.stringify(reply.body)}`

/** Admin adds a club; it has no license yet. Its name and username are new on every run. */
export async function addClub(admin: AppClient, price: Price): Promise<OwnClub> {
  const suffix = randomBytes(5).toString('hex')
  const username = `e2e.license.${suffix}`
  const club = await admin.post<{ clubId: string; name: string }>('/api/clubs', {
    sourceCommandId: randomUUID(),
    name: `E2E License Club ${suffix}`,
    cityCode: CLUB.cityCode,
    foundingAddress: CLUB.foundingAddress,
    username,
    password: TEST_PASSWORD,
    price,
  })
  return { clubId: club.clubId, name: club.name, username }
}

export const signInClub = (club: OwnClub) => signIn('queue', club.username, TEST_PASSWORD)

export const readClub = async (admin: AppClient, clubId: string) =>
  (await admin.get<{ club: AdminClub }>(`/api/clubs/${clubId}`)).club

/** The license payments the club sees (Club settings, License and payments). */
export const readPayments = async (queue: AppClient) =>
  (await queue.get<{ license: { payments: Term[] } }>('/api/license')).license.payments

/** Change price on the club's License tab, against the club as it reads now. */
export async function sendPrice(admin: AppClient, clubId: string, price: Price) {
  const { revision } = await readClub(admin, clubId)
  return admin.send<{ club: AdminClub }>('PATCH', `/api/clubs/${clubId}/price`, {
    sourceCommandId: randomUUID(),
    expectedRevision: revision,
    price,
  })
}

export type Payment = {
  plan: 'Monthly' | 'Yearly'
  /** Left out for a Free club, whose sheet has no amount and no date paid. */
  amountMinor?: number
  paidOn?: string
  reference?: string
  sourceCommandId?: string
}

/** Activate license / Renew license. */
export async function activate(admin: AppClient, clubId: string, payment: Payment) {
  const { term } = await admin.post<{ term: Term }>(`/api/clubs/${clubId}/licenses`, {
    sourceCommandId: randomUUID(),
    ...payment,
  })
  return term
}

// ---------- Days ----------

/** Times and days are the club's: Asia/Manila for v1 (experience contract, Club time zone). */
export const manilaDay = (ms: number) => new Date(ms + 8 * 60 * MINUTE).toISOString().slice(0, 10)
/** Whole calendar days from `a` to `b` (YYYY-MM-DD). */
export const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY
/** Today on the servers' virtual clock. */
export const today = async () => manilaDay((await readClock('go')).nowMs)

// ---------- A minimal Queue Session ----------

/** A prepared doubles session on one court with four name-only guests, everyone Present. */
export async function prepareSession(
  api: QueueMasterApi,
  title: string,
  startAt: number,
  endAt: number,
) {
  const sessionId = await api.createSession({
    title,
    venueId: await api.addVenue('E2E License Hall'),
    startAt,
    endAt,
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
    [1, 2, 3, 4].map((n) => ({
      source: 'new' as const,
      name: `${title} Guest ${n}`,
      level: 'intermediate_mid' as const,
    })),
  )
  if (results.some((r) => !r.rosterEntry)) throw new Error('[e2e] a guest missed the roster')
  await api.setAllPresence(sessionId, true)
  return sessionId
}

/** Puts the four players' match on the court and starts it; answers the match's id. */
export async function startOneMatch(api: QueueMasterApi, sessionId: string) {
  await api.setCourtFillMode(sessionId, 'auto')
  const [a, b, c, d] = (await api.readRoster(sessionId)).map((p) => p.id) as [
    string,
    string,
    string,
    string,
  ]
  const { autoPlaced } = await api.transferDrafts(sessionId, await api.readQueue(sessionId), [
    { format: 'doubles', teamA: [a, b], teamB: [c, d], mode: 'fewest' },
  ])
  const match = autoPlaced[0]
  if (!match) throw new Error('[e2e] the match was not put On court')
  const started = await api.sendStart(sessionId, match.id)
  if (started.status !== 200) throw new Error(`[e2e] Start match: ${said(started)}`)
  return match.id
}

/** Session done, followed until its last stage. */
export async function sessionDone(
  api: QueueMasterApi,
  sessionId: string,
): Promise<FinalizationStatus> {
  let status = await api.finalize(sessionId)
  for (let i = 0; i < 40 && status.state !== 'done' && status.state !== 'failed'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    status = await api.finalizationStatus(sessionId)
  }
  return status
}
