import { randomUUID } from 'node:crypto'
import { readClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { AppClient } from './client.ts'
import { licensedClub } from './saved-players.ts'

/**
 * A Queue Session with a fee and a roster of guests, in a club of its own, and the Queue Master's money
 * calls on it: discounts, payments and manual full refunds, for REG-96 to REG-104. Every amount on the
 * wire is in centavos; a percentage discount's `value` is the percentage.
 */

const MINUTE = 60_000
/** The planned length of every session here, in hours: the court cost is worked out from it. */
export const HOURS = 2

export type Discount = { type: 'fixed' | 'percent'; value: number }
type Money = { amountMinor: number; currency: string }

export type PaymentPlayer = {
  sessionPlayerId: string
  clubPlayerId: string
  name: string
  free: boolean
  discount: Discount | null
  /** Net of a refund. */
  paid: { amount: Money | null; at: string } | null
  refund: { amount: Money; at: string } | null
}
/** The read has no amount due or status per player: only the session's `amountDue` and these totals. */
export type Payments = {
  players: PaymentPlayer[]
  amountDue: number | null
  totals: {
    paid: number
    partial: number
    total: number
    collected: number
    refunded: number
    stillDue: number | null
    toReimburse: number
    againstCosts: number | null
    cost: number | null
    free?: number
  }
}
export type CostEstimate = {
  players: number
  payers: number
  total: number
  breakEven: number
  perHead: number
  /** You'd collect. */
  collect: number
  result: { kind: 'profit' | 'loss' | 'breaks_even' | 'no_costs'; amount: number }
}

/** `fee` is the custom amount per player; left out, players pay the break-even share. */
export type Pricing = { courtFee: number; fee?: number }
const costEstimate = (pricing: Pricing | null) =>
  pricing && {
    courtFeePerCourtHour: pricing.courtFee,
    entranceFeePerHead: null,
    paymentMode: pricing.fee === undefined ? 'break_even' : 'custom',
    customFeePerHead: pricing.fee ?? null,
    shuttles: [],
  }

export type Person = { name: string; clubPlayerId: string; sessionPlayerId: string }

/** A prepared session with `players` guests on one court, four slots; `pricing` null is no fee set. */
export async function moneySession(
  admin: AppClient,
  label: string,
  pricing: Pricing | null,
  players = 4,
) {
  const { queue } = await licensedClub(admin, label)
  const api = new QueueMasterApi(queue)
  const startAt = (await readClock('go')).nowMs + 10 * MINUTE
  const form = {
    title: `Money ${label}`,
    notes: '',
    venueId: await api.addVenue('E2E Money Hall'),
    scheduledStartAt: new Date(startAt).toISOString(),
    scheduledEndAt: new Date(startAt + HOURS * 60 * MINUTE).toISOString(),
    sessionMode: 'fair',
    allowSingles: false,
    allowDoubles: true,
    minimumGames: 0,
    minimumIsCalculated: false,
    expectedPlayers: 4,
    playersPerCourt: 4,
  }
  const court = { label: 'Court 1', startsAt: null, openUntil: null }
  const { firstSessionId } = await queue.post<{ firstSessionId: string }>('/api/sessions', {
    commandId: randomUUID(),
    input: { ...form, courts: [court], costEstimate: costEstimate(pricing) },
  })
  const names = Array.from({ length: players }, (_, i) => `${label} Guest ${i + 1}`)
  await api.rosterBatch(
    firstSessionId,
    names.map((name) => ({ source: 'new' as const, name, level: 'intermediate_mid' as const })),
  )
  const session = new MoneySession(queue, api, firstSessionId, startAt, form)
  const read = await session.payments()
  session.people = names.map((name) => {
    const player = read.players.find((p) => p.name === name)
    if (!player) throw new Error(`[e2e] ${name} is not on the roster`)
    return { name, clubPlayerId: player.clubPlayerId, sessionPlayerId: player.sessionPlayerId }
  })
  return session
}

export class MoneySession {
  people: Person[] = []
  readonly queue: AppClient
  readonly api: QueueMasterApi
  readonly id: string
  readonly startAt: number
  private readonly form: object
  constructor(queue: AppClient, api: QueueMasterApi, id: string, startAt: number, form: object) {
    this.queue = queue
    this.api = api
    this.id = id
    this.startAt = startAt
    this.form = form
  }
  private path(rest: string) {
    return `/api/sessions/${this.id}${rest}`
  }

  /** The Payments read as it comes: null for an invalid session, which shows no checklist. */
  async anyPayments() {
    return (await this.queue.get<{ payments: Payments | null }>(this.path('/payments'))).payments
  }
  async payments() {
    const read = await this.anyPayments()
    if (!read) throw new Error('[e2e] the session has no Payments read')
    return read
  }
  async cost() {
    const { cost } = await this.queue.get<{ cost: { estimate: CostEstimate | null } }>(
      this.path('/cost'),
    )
    if (!cost.estimate) throw new Error('[e2e] the session has no cost estimate')
    return cost.estimate
  }

  /** Edit preparation with other pricing, everything else (its one court too) as it was. */
  async reprice(pricing: Pricing) {
    const { session, courts } = await this.api.readSession(this.id)
    await this.queue.patch(this.path(''), {
      commandId: randomUUID(),
      expectedRevision: session.revision,
      input: {
        ...this.form,
        courts: courts.map(({ id, label }) => ({ id, label, startsAt: null, openUntil: null })),
        costEstimate: costEstimate(pricing),
      },
    })
  }

  /** Payment from NAME › Discount; null removes it. Any answer comes back. */
  sendDiscount(person: Person, discount: Discount | null) {
    return this.queue.send('POST', this.path('/payments/discount'), {
      operationId: randomUUID(),
      clubPlayerId: person.clubPlayerId,
      discount,
    })
  }
  /** Record refund: `amountMinor` is the amount the Queue Master was shown. Any answer comes back. */
  sendRefund(person: Person, amountMinor: number) {
    return this.queue.send('POST', this.path('/payments/refunds'), {
      sessionPlayerId: person.sessionPlayerId,
      expectedAmountMinor: amountMinor,
    })
  }
  /** The paid switch. */
  tick(person: Person) {
    return this.queue.post(this.path('/payments'), {
      operationId: randomUUID(),
      marks: [{ clubPlayerId: person.clubPlayerId, paid: true }],
    })
  }
  markAllPaid() {
    return this.queue.post(this.path('/payments/mark-all'), { operationId: randomUUID() })
  }
  /** Amount received. */
  receive(person: Person, amountMinor: number) {
    return this.queue.post(this.path('/payments/amount'), {
      operationId: randomUUID(),
      clubPlayerId: person.clubPlayerId,
      amountMinor,
    })
  }
  /** The Plays free switch. */
  playsFree(person: Person, free: boolean) {
    return this.queue.post(this.path('/payments/free'), {
      operationId: randomUUID(),
      clubPlayerId: person.clubPlayerId,
      free,
    })
  }

  cancel() {
    return this.queue.post(this.path('/cancel'), { reason: 'E2E' })
  }
  markInvalid() {
    return this.queue.post(this.path('/invalid'), { reason: 'E2E' })
  }
}
