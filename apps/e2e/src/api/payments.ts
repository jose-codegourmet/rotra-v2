import { randomUUID } from 'node:crypto'
import { readClock, setClock } from '../clock.ts'
import { QueueMasterApi } from '../sim/api.ts'
import type { ApiReply, AppClient } from './client.ts'
import { unique } from './clubs.ts'
import { licensedClub } from './saved-players.ts'
import { ensureVenue } from './schedule.ts'

/**
 * A Queue Session's Payments checklist, for REG-87 to REG-95. Money in the API is whole centavos
 * (`amountMinor`); the documents speak in pesos.
 */

const MINUTE = 60_000

/** ₱ to centavos. */
export const pesos = (amount: number) => amount * 100

/** Two courts for two hours. */
export const COURTS = 2
export const HOURS = 2

/** The session form's cost estimate: fees in centavos, `null` when not set. */
export type CostEstimate = {
  courtFeePerCourtHour: number | null
  entranceFeePerHead: number | null
  paymentMode: 'break_even' | 'custom'
  customFeePerHead: number | null
  shuttles: { inventoryItemId: string; tubes: number }[]
}

export type PaymentRow = {
  sessionPlayerId: string
  clubPlayerId: string
  name: string
  free: boolean
  /** `amount` is null for a mark with no amount. */
  paid: { amount: { amountMinor: number; currency: string } | null; at: string } | null
}
/** `free` is left out while nobody plays free. There is no status per player: the counts carry it. */
export type PaymentTotals = {
  paid: number
  partial: number
  total: number
  collected: number
  stillDue: number | null
  toReimburse: number
  againstCosts: number | null
  cost: number | null
  free?: number
}
export type Payments = { players: PaymentRow[]; amountDue: number | null; totals: PaymentTotals }

export type SessionCost = {
  estimate: { players: number; payers: number; total: number; perHead: number } | null
}

/** Someone on the roster. */
export type Payer = { clubPlayerId: string; sessionPlayerId: string; name: string }

/** The session form without its courts and estimate; the schedule is ISO text. */
type SessionForm = { scheduledStartAt: string; scheduledEndAt: string } & Record<string, unknown>

const sessionPath = (sessionId: string, rest = '') => `/api/sessions/${sessionId}${rest}`

/** One prepared session of a club of the test's own, with guests on its roster. */
export class PaymentSession {
  readonly queue: AppClient
  readonly api: QueueMasterApi
  readonly sessionId: string
  readonly payers: Payer[]
  private readonly form: SessionForm

  constructor(
    queue: AppClient,
    sessionId: string,
    payers: Payer[],
    /** The session form as it was created. */
    form: SessionForm,
  ) {
    this.queue = queue
    this.api = new QueueMasterApi(queue)
    this.sessionId = sessionId
    this.payers = payers
    this.form = form
  }

  // ---------- Reads ----------

  /** The whole answer; `payments` is null for an invalid session. */
  async readPayments() {
    return (await this.queue.get<{ payments: Payments | null }>(this.path('/payments'))).payments
  }
  async payments(): Promise<Payments> {
    const payments = await this.readPayments()
    if (!payments) throw new Error('[e2e] the payments read answered no checklist')
    return payments
  }
  async cost() {
    return (await this.queue.get<{ cost: SessionCost }>(this.path('/cost'))).cost
  }
  async state(): Promise<string> {
    return (await this.api.readSession(this.sessionId)).session.state
  }

  // ---------- The four payment writes; any answer comes back ----------

  sendTicks(ticks: { player: Payer; paid: boolean }[]) {
    return this.send('/payments', {
      marks: ticks.map(({ player, paid }) => ({ clubPlayerId: player.clubPlayerId, paid })),
    })
  }
  sendAmount(player: Payer, amountMinor: number) {
    return this.send('/payments/amount', { clubPlayerId: player.clubPlayerId, amountMinor })
  }
  sendMarkAll() {
    return this.send('/payments/mark-all', {})
  }
  sendFree(player: Payer, free: boolean) {
    return this.send('/payments/free', { clubPlayerId: player.clubPlayerId, free })
  }

  // ---------- The same writes, which must be accepted ----------

  tick(...players: Payer[]) {
    return accepted(this.sendTicks(players.map((player) => ({ player, paid: true }))))
  }
  untick(...players: Payer[]) {
    return accepted(this.sendTicks(players.map((player) => ({ player, paid: false }))))
  }
  receive(player: Payer, amountMinor: number) {
    return accepted(this.sendAmount(player, amountMinor))
  }
  markAllPaid() {
    return accepted(this.sendMarkAll())
  }
  setFree(player: Payer, free: boolean) {
    return accepted(this.sendFree(player, free))
  }

  // ---------- The session ----------

  /** Edit preparation with another cost estimate; everything else, the courts included, stays. */
  async changeEstimate(costEstimate: CostEstimate) {
    const { session, courts } = await this.api.readSession(this.sessionId)
    await this.queue.patch(this.path(), {
      commandId: randomUUID(),
      expectedRevision: session.revision,
      input: {
        ...this.form,
        courts: courts.map(({ id, label }) => ({ id, label, startsAt: null, openUntil: null })),
        costEstimate,
      },
    })
  }
  /**
   * Start session at its planned start: the server clock moves there first, because starting on another
   * club day (Manila) than the planned one needs a new end time. The spec puts the clock back.
   */
  async start() {
    await setClock(Date.parse(this.form.scheduledStartAt))
    return this.api.startSession(this.sessionId)
  }
  /** Session done on a running session with no match. */
  done() {
    return this.api.finalize(this.sessionId)
  }
  cancel() {
    return this.queue.post(this.path('/cancel'), { reason: 'Rain' })
  }
  markInvalid() {
    return this.queue.post(this.path('/invalid'), { reason: 'Records mixed up' })
  }

  private path(rest = '') {
    return sessionPath(this.sessionId, rest)
  }
  private send(path: string, body: object) {
    return this.queue.send('POST', this.path(path), { operationId: randomUUID(), ...body })
  }
}

async function accepted(sent: Promise<ApiReply>) {
  const reply = await sent
  if (reply.status !== 200)
    throw new Error(
      `[e2e] payment write -> ${reply.status} ${JSON.stringify(reply.body)} [request ${reply.requestId}]`,
    )
}

/**
 * A new licensed club with one prepared session: 2 courts for 2 hours, `players` guests on the roster
 * and this cost estimate (null for "No fee set"). The caller disposes `queue`.
 */
export async function newPaymentSession(
  admin: AppClient,
  label: string,
  players: number,
  costEstimate: CostEstimate | null,
) {
  const { queue } = await licensedClub(admin, `payments ${label}`)
  try {
    const venueId = await ensureVenue(queue, `Payments Hall ${unique()}`)
    // The server clock, which other specs move ahead.
    const { nowMs } = await readClock('queue')
    const startAt = Math.ceil(nowMs / MINUTE) * MINUTE + 5 * MINUTE
    const form = {
      title: `Reg P ${label}`,
      notes: '',
      venueId,
      scheduledStartAt: new Date(startAt).toISOString(),
      scheduledEndAt: new Date(startAt + HOURS * 60 * MINUTE).toISOString(),
      sessionMode: 'fair',
      allowSingles: false,
      allowDoubles: true,
      minimumGames: 0,
      minimumIsCalculated: false,
      expectedPlayers: players,
      playersPerCourt: 8,
    }
    const { firstSessionId } = await queue.post<{ firstSessionId: string }>('/api/sessions', {
      commandId: randomUUID(),
      input: {
        ...form,
        courts: Array.from({ length: COURTS }, (_, i) => ({
          label: `Court ${i + 1}`,
          startsAt: null,
          openUntil: null,
        })),
        costEstimate,
      },
    })
    const id = unique()
    const names = Array.from({ length: players }, (_, i) => `Payer ${id} ${i + 1}`)
    await new QueueMasterApi(queue).rosterBatch(
      firstSessionId,
      names.map((name) => ({ source: 'new', name, level: 'intermediate_mid' })),
    )
    const { roster } = await queue.get<{
      roster: { id: string; clubPlayerId: string; nameSnapshot: string }[]
    }>(sessionPath(firstSessionId, '/roster'))
    const payers = names.map((name) => {
      const entry = roster.find((e) => e.nameSnapshot === name)
      if (!entry) throw new Error(`[e2e] ${name} is not on the roster`)
      return { clubPlayerId: entry.clubPlayerId, sessionPlayerId: entry.id, name }
    })
    return new PaymentSession(queue, firstSessionId, payers, form)
  } catch (error) {
    await queue.dispose()
    throw error
  }
}
