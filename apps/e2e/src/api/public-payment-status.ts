import { randomUUID } from 'node:crypto'
import { QueueMasterApi } from '../sim/api.ts'
import type { AppClient } from './client.ts'
import { type CostInput, createSession, type SessionPlan } from './costs-stock.ts'
import { MoneySession, type Person } from './discounts-refunds.ts'

/**
 * The visitor-safe payment status read of a Queue Session's public page, for REG-132 to REG-135, and a
 * prepared session whose players have names of the test's choosing. Every amount is in centavos.
 */

/** A discounted player's row has a status and no amounts; the other fields are the player's slot money. */
export type PaymentStatusRow = {
  name: string
  receivedMinor: number | null
  status?: string
}
/** `amountDue` is the session fee: the read has no amount due on a row. */
export type PaymentStatus = { amountDue: number | null; rows: PaymentStatusRow[] }

/** The read as this client gets it, whatever the answer. */
export const sendPaymentStatus = (client: AppClient, slug: string) =>
  client.send<{ paymentStatus: PaymentStatus | null }>(
    'GET',
    `/api/public-sessions/${encodeURIComponent(slug)}/payment-status`,
  )

export type SharedSession = {
  money: MoneySession
  slug: string
  venueId: string
  /** What the session was created with, for `editSession`. */
  plan: SessionPlan
}

/** A prepared session of two hours with an empty roster; one court has 4 slots. */
export async function sharedSession(
  queue: AppClient,
  title: string,
  courts: number,
  costEstimate: CostInput,
): Promise<SharedSession> {
  const plan = { title, courts, minutes: 120, expectedPlayers: 4, costEstimate }
  const { sessionId, startAt, venueId } = await createSession(queue, plan)
  const api = new QueueMasterApi(queue)
  const { session } = await api.readSession(sessionId)
  return {
    money: new MoneySession(queue, api, sessionId, startAt, {}),
    slug: session.publicSlug,
    venueId,
    plan,
  }
}

/** Puts one player on the roster: a guest by name, or a saved player by id. */
export async function addPlayer(
  money: MoneySession,
  player: { name: string } | { clubPlayerId: string },
): Promise<Person> {
  const level = 'intermediate_mid' as const
  const { results } = await money.api.rosterBatch(money.id, [
    'name' in player
      ? { source: 'new', name: player.name, level }
      : { source: 'saved', clubPlayerId: player.clubPlayerId, level },
  ])
  const id = results[0]?.rosterEntry?.id
  const row = (await money.payments()).players.find((p) => p.sessionPlayerId === id)
  if (!row) throw new Error(`[e2e] not on the roster: ${JSON.stringify(player)}`)
  return { name: row.name, clubPlayerId: row.clubPlayerId, sessionPlayerId: row.sessionPlayerId }
}

/** Add to waitlist, for a new guest. */
export const addToWaitlist = (money: MoneySession, name: string) =>
  money.queue.post(`/api/sessions/${money.id}/roster/batch`, {
    operations: [
      {
        op: 'add',
        operationId: randomUUID(),
        source: 'new',
        name,
        level: 'intermediate_mid',
        toWaitlist: true,
      },
    ],
  })

/** The Queue Master's roster read: who has a slot, and who waits. */
export const readRoster = (money: MoneySession) =>
  money.queue.get<{
    roster: { id: string; nameSnapshot: string; confirmedAt: string }[]
    waitlist: { id: string; clubPlayerId: string; addedAt: string }[]
  }>(`/api/sessions/${money.id}/roster`)
