/**
 * Payment status share (#1010, epic #1009; owner decisions 2026-11-22, #1015). Pure; integer
 * centavos. Builds the numbered Paid / Partial / Unpaid text a Queue Master (or the public session
 * page) copies or shares. Reuses `paymentStatus` for the amount due and status; adds only grouping,
 * numbering and wording. ROTRA moves no money: the text is information.
 *
 * - Only confirmed roster people are passed in (registered players and guests); waitlisted people
 *   never reach this rule.
 * - Collected is actual received cash only. A waived amount (`waivedMinor`, recorded by an approved
 *   slot transfer, #1013) lowers what is owed but is never collected or returned.
 * - A discounted player (#1215, D-2026-12-15-03) is listed under their status with no amounts, and
 *   their money is left out of the totals: the text goes to the group chat. Callers pass their row
 *   through `amountlessShareRow`; the public read does it on the server.
 */
import { formatPeso } from '@rotra/schema/money'
import { paymentStatus } from './sessionPayment.rules'

export type PaymentShareFilter = 'all' | 'paid' | 'partial' | 'unpaid'
export type PaymentShareGroup = Exclude<PaymentShareFilter, 'all'>

export type PaymentShareRow = {
  /** The name to print (the public page passes the masked one) */
  name: string
  /** Amount received in centavos; null or 0 means no payment */
  receivedMinor: number | null
  /** Amount waived in centavos (a waiver is not cash); omitted means none */
  waivedMinor?: number
  /** The slot came to this person by an approved slot transfer (#1013): Paid with no fee set */
  viaTransfer?: boolean
  /**
   * The status alone, with no amounts (`amountlessShareRow`): the line is only the name and the
   * person's money is in no total. Missing: the status comes from the amounts.
   */
  status?: PaymentShareGroup
}

export type PaymentShareEntry = {
  name: string
  group: PaymentShareGroup
  /** Cash received */
  receivedMinor: number
  /** Still owed after received cash and any waiver; null when no fee is set */
  balanceMinor: number | null
  /** Received above the amount due, to return outside ROTRA */
  overMinor: number
  waivedMinor: number
  /** Listed by name only: no amounts on the line or in the totals */
  amountless?: boolean
}

export type PaymentShareTotals = {
  count: number
  /** Σ received cash of the shown people; never includes waived amounts */
  collectedMinor: number
  /** Σ balances of the shown people; null when no fee is set */
  balanceMinor: number | null
}

export const PAYMENT_SHARE_LABELS: Record<PaymentShareGroup, string> = {
  paid: 'Paid',
  partial: 'Partial',
  unpaid: 'Unpaid',
}
const GROUPS: PaymentShareGroup[] = ['paid', 'partial', 'unpaid']

/**
 * One person's group, balance and cash, from the shared payment status (#479) with any waiver
 * (#1013): a waiver counts toward "paid in full", never as cash, and never as money to return.
 */
export function paymentShareEntry(
  row: PaymentShareRow,
  amountDue: number | null,
): PaymentShareEntry {
  if (row.status)
    return {
      name: row.name,
      group: row.status,
      receivedMinor: 0,
      balanceMinor: null,
      overMinor: 0,
      waivedMinor: 0,
      amountless: true,
    }
  const received = Math.max(row.receivedMinor ?? 0, 0)
  const waived = Math.max(row.waivedMinor ?? 0, 0)
  const base = { name: row.name, receivedMinor: received, waivedMinor: waived }
  if (amountDue === null) {
    // No fee set: any payment (or a slot taken over by transfer) counts as paid, no balance.
    const paid = received > 0 || !!row.viaTransfer
    return { ...base, group: paid ? 'paid' : 'unpaid', balanceMinor: null, overMinor: 0 }
  }
  const status = paymentStatus(
    received > 0 || waived > 0 ? { amountMinor: received, waivedMinor: waived } : null,
    amountDue,
  )
  if (status.kind === 'partial')
    return { ...base, group: 'partial', balanceMinor: status.left, overMinor: 0 }
  if (status.kind === 'unpaid')
    return { ...base, group: 'unpaid', balanceMinor: amountDue, overMinor: 0 }
  return {
    ...base,
    group: 'paid',
    balanceMinor: 0,
    overMinor: status.kind === 'reimburse' ? status.toReturn : 0,
  }
}

/**
 * A row that says only Paid, Partial or Unpaid (#1215): the status against the person's **own**
 * amount due (`amountDueFor`), with every amount, the waiver and the transfer flag taken out. Nothing
 * on the row can be worked back to a discount.
 */
export function amountlessShareRow(row: PaymentShareRow, ownAmountDue: number | null) {
  return {
    name: row.name,
    receivedMinor: null,
    status: paymentShareEntry(row, ownAmountDue).group,
  } satisfies PaymentShareRow
}

/** The people in each group, in the order given (callers pass them sorted by name). */
export function groupPaymentShare(rows: PaymentShareRow[], amountDue: number | null) {
  const groups: Record<PaymentShareGroup, PaymentShareEntry[]> = {
    paid: [],
    partial: [],
    unpaid: [],
  }
  for (const row of rows) {
    const entry = paymentShareEntry(row, amountDue)
    groups[entry.group].push(entry)
  }
  return groups
}

export function paymentShareTotals(
  entries: PaymentShareEntry[],
  amountDue: number | null,
): PaymentShareTotals {
  return {
    count: entries.length,
    collectedMinor: entries.reduce((sum, e) => sum + e.receivedMinor, 0),
    balanceMinor:
      amountDue === null ? null : entries.reduce((sum, e) => sum + (e.balanceMinor ?? 0), 0),
  }
}

function lineOf(index: number, entry: PaymentShareEntry, group: PaymentShareGroup) {
  if (entry.amountless) return `${index + 1}. ${entry.name}`
  const parts = [`${index + 1}. ${entry.name}`]
  if (group === 'unpaid') {
    if (entry.balanceMinor !== null) parts.push(`balance ${formatPeso(entry.balanceMinor)}`)
  } else {
    parts.push(`paid ${formatPeso(entry.receivedMinor)}`)
    if (entry.balanceMinor !== null) parts.push(`balance ${formatPeso(entry.balanceMinor)}`)
    if (entry.overMinor) parts.push(`${formatPeso(entry.overMinor)} to return`)
  }
  if (entry.waivedMinor) parts.push(`${formatPeso(entry.waivedMinor)} waived`)
  return parts.join(' · ')
}

export type PaymentShareInput = {
  /** “Thursday Open Play · Thu, Nov 20” */
  heading: string
  amountDue: number | null
  rows: PaymentShareRow[]
  filter: PaymentShareFilter
}

/**
 * The share text and its parts. Each shown status has a header with its count, then a numbered
 * list (an empty status reads "None"). The last line totals the shown people: collected cash and
 * the balance still owed, without the people listed by name only.
 */
export function buildPaymentShare({ heading, amountDue, rows, filter }: PaymentShareInput) {
  const groups = groupPaymentShare(rows, amountDue)
  const shown = filter === 'all' ? GROUPS : [filter]
  const entries = shown.flatMap((group) => groups[group])
  const totals = paymentShareTotals(entries, amountDue)
  const lines = [`Payment status · ${heading}`]
  lines.push(
    amountDue === null ? 'No fee set for this session.' : `${formatPeso(amountDue)} per player`,
  )
  for (const group of shown) {
    lines.push('', `${PAYMENT_SHARE_LABELS[group].toUpperCase()} (${groups[group].length})`)
    if (!groups[group].length) lines.push('None')
    else lines.push(...groups[group].map((entry, i) => lineOf(i, entry, group)))
  }
  lines.push(
    '',
    totals.balanceMinor === null
      ? `Collected: ${formatPeso(totals.collectedMinor)}`
      : `Collected: ${formatPeso(totals.collectedMinor)} · Balance: ${formatPeso(totals.balanceMinor)}`,
  )
  return {
    text: lines.join('\n'),
    groups,
    totals,
    counts: {
      all: rows.length,
      paid: groups.paid.length,
      partial: groups.partial.length,
      unpaid: groups.unpaid.length,
    } satisfies Record<PaymentShareFilter, number>,
  }
}
