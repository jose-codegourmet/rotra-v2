import { randomUUID } from 'node:crypto'
import { readClock, setClock } from '../clock.ts'
import type { FinalizationStatus, QueueMasterApi } from '../sim/api.ts'
import type { ApiReply, AppClient } from './client.ts'
import { ensureVenue } from './schedule.ts'

/**
 * The session cost estimate and the club inventory on Queue, for REG-79 to REG-86. Every amount on the
 * wire is centavos; the documents speak in pesos.
 */

export const MINUTE = 60_000
/** Pesos as the centavos the API speaks. */
export const pesos = (amount: number) => amount * 100

// ---------- Inventory ----------

export type InventoryItem = {
  id: string
  name: string
  category: string
  unit: string
  stock: number
  unitCostMinor: number
  removedAt: string | null
  revision: string
}

/** Inventory › Add item: a tube of shuttlecocks. */
export async function addShuttles(
  queue: AppClient,
  item: { name: string; stock: number; unitCostMinor: number },
) {
  const reply = await queue.post<{ item: InventoryItem }>('/api/inventory', {
    id: randomUUID(),
    category: 'shuttlecocks',
    unit: 'tube',
    ...item,
  })
  return reply.item
}

/** Inventory › Edit item: a new cost per unit. Without `expectedRevision` Go answers 200 and changes nothing. */
export const changeUnitCost = (queue: AppClient, item: InventoryItem, unitCostMinor: number) =>
  queue.post<{ item: InventoryItem }>('/api/inventory', {
    id: item.id,
    name: item.name,
    category: item.category,
    unit: item.unit,
    stock: item.stock,
    unitCostMinor,
    expectedRevision: item.revision,
  })

/** The items on the inventory screen; a removed item is not among them. */
export const inventory = async (queue: AppClient) =>
  (await queue.get<{ items: InventoryItem[] }>('/api/inventory')).items

export async function itemOf(queue: AppClient, itemId: string) {
  const item = (await inventory(queue)).find((i) => i.id === itemId)
  if (!item) throw new Error(`[e2e] item ${itemId} is not in the inventory`)
  return item
}
export const stockOf = async (queue: AppClient, itemId: string) =>
  (await itemOf(queue, itemId)).stock

/** − or + on an item; any answer comes back. */
export const stepStock = (queue: AppClient, itemId: string, delta: 1 | -1) =>
  queue.send<{ item: InventoryItem }>('POST', `/api/inventory/${itemId}/stock`, { delta })

/** Removes the item. Sent again, it answers the removed item as it is stored now. */
export const removeItem = async (queue: AppClient, itemId: string) =>
  (await queue.delete<{ item: InventoryItem }>(`/api/inventory/${itemId}`)).item

// ---------- Session cost estimate ----------

export type CostInput = {
  courtFeePerCourtHour: number | null
  entranceFeePerHead: number | null
  paymentMode: 'break_even' | 'custom'
  customFeePerHead: number | null
  shuttles: { inventoryItemId: string; tubes: number }[]
}

/** An estimate with nothing entered but `fields`, at break-even. */
export const estimate = (fields: Partial<CostInput>): CostInput => ({
  courtFeePerCourtHour: null,
  entranceFeePerHead: null,
  paymentMode: 'break_even',
  customFeePerHead: null,
  shuttles: [],
  ...fields,
})

export type SessionCost = {
  input: CostInput | null
  estimate: {
    players: number
    court: number
    shuttle: number
    entrance: number
    total: number
    breakEven: number
    perHead: number
    collect: number
    result: { kind: 'profit' | 'loss' | 'breaks_even' | 'no_costs'; amount: number }
  } | null
}

export const readCost = async (queue: AppClient, sessionId: string) =>
  (await queue.get<{ cost: SessionCost }>(`/api/sessions/${sessionId}/cost`)).cost

/** The derived estimate of a session that has one. */
export async function readEstimate(queue: AppClient, sessionId: string) {
  const cost = await readCost(queue, sessionId)
  if (!cost.estimate) throw new Error(`[e2e] session ${sessionId} has no saved estimate`)
  return cost.estimate
}

// ---------- Sessions ----------

export type SessionPlan = {
  title: string
  courts: number
  minutes: number
  /** The planned number of players, used while nobody is on the roster. */
  expectedPlayers: number
  costEstimate: CostInput | null
}
export type PlannedSession = { sessionId: string; startAt: number; venueId: string }

/** The session form's body, as QueueMasterApi.createSession sends it, with the estimate. */
const formOf = (plan: SessionPlan, { startAt, venueId }: Omit<PlannedSession, 'sessionId'>) => ({
  title: plan.title,
  notes: '',
  venueId,
  scheduledStartAt: new Date(startAt).toISOString(),
  scheduledEndAt: new Date(startAt + plan.minutes * MINUTE).toISOString(),
  sessionMode: 'fair',
  allowSingles: false,
  allowDoubles: true,
  minimumGames: 0,
  minimumIsCalculated: false,
  expectedPlayers: plan.expectedPlayers,
  playersPerCourt: 4,
  courts: Array.from({ length: plan.courts }, (_, i) => ({
    label: `Court ${i + 1}`,
    startsAt: null,
    openUntil: null,
  })),
  costEstimate: plan.costEstimate,
})

/** Creates a prepared session that starts in ten minutes. */
export async function createSession(queue: AppClient, plan: SessionPlan): Promise<PlannedSession> {
  const venueId = await ensureVenue(queue, 'E2E Costs Hall')
  const startAt = (await readClock('go')).nowMs + 10 * MINUTE
  const { firstSessionId } = await queue.post<{ firstSessionId: string }>('/api/sessions', {
    commandId: randomUUID(),
    input: formOf(plan, { startAt, venueId }),
  })
  return { sessionId: firstSessionId, startAt, venueId }
}

/** Edit preparation: saves the whole form again, the estimate with it. */
export async function editSession(api: QueueMasterApi, planned: PlannedSession, plan: SessionPlan) {
  const { session } = await api.readSession(planned.sessionId)
  await api.client.patch(`/api/sessions/${planned.sessionId}`, {
    commandId: randomUUID(),
    expectedRevision: session.revision,
    input: formOf(plan, planned),
  })
}

/** Puts `count` name-only guests on the roster. */
export async function addGuests(api: QueueMasterApi, sessionId: string, count: number) {
  const { results } = await api.rosterBatch(
    sessionId,
    Array.from({ length: count }, (_, i) => ({
      source: 'new' as const,
      name: `Costs Guest ${i + 1}`,
      level: 'intermediate_mid' as const,
    })),
  )
  if (results.filter((r) => r.rosterEntry).length !== count)
    throw new Error('[e2e] a guest missed the roster')
}

/** Four guests, everyone Present, and Start session at its planned start (moves the server clocks there). */
export async function startWithFour(api: QueueMasterApi, { sessionId, startAt }: PlannedSession) {
  await addGuests(api, sessionId, 4)
  await api.setAllPresence(sessionId, true)
  await setClock(startAt)
  await api.startSession(sessionId)
}

/** Session done once, as command `commandId`; any answer comes back. */
export const sendSessionDone = (
  queue: AppClient,
  sessionId: string,
  commandId: string,
): Promise<ApiReply<{ status: FinalizationStatus }>> =>
  queue.send('POST', `/api/sessions/${sessionId}/finalization`, { commandId })

/** Mark session invalid. */
export const markSessionInvalid = (queue: AppClient, sessionId: string, reason: string) =>
  queue.post<{ state: string }>(`/api/sessions/${sessionId}/invalid`, { reason })
