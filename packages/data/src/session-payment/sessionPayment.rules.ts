/**
 * Q-MONEY payment status and totals (owner decision, November 7, 2026, #479). Pure; integer
 * centavos. A payment mark stores the amount **received** (`amountMinor`); status always compares it
 * with the **current** amount due, so changing the session's pricing never rewrites what was
 * received. Reimburse only tracks an obligation: ROTRA moves no money.
 */

import type { PlayerDiscount } from '@rotra/schema/player-discount'

export type PaymentStatus =
  | { kind: 'unpaid' }
  | { kind: 'paid' }
  | { kind: 'partial'; left: number }
  | { kind: 'reimburse'; toReturn: number }

/**
 * Free players (D-2026-11-27-01): a slot paid through a slot transfer (#1013) or refunded (#1014)
 * keeps its payment history, so it can't be set free.
 */
export const FREE_PAYMENT_LOCKED_ERROR =
  'This slot was paid on a transfer, so it can’t be set free.'

/** #1215: the same guard as Plays free; the slot's discount is part of that history. */
export const DISCOUNT_PAYMENT_LOCKED_ERROR =
  'This slot was paid on a transfer, so its discount can’t be changed.'

/**
 * One player's amount due (D-2026-12-15-03, #1215): the session fee per player less their discount.
 * **Every reader of one entry's amount due goes through here**; the session fee itself
 * (`amountDuePerHead`), the break-even share and the head count never change for a discount.
 * - fixed: the fee minus the discount, never below 0 (also when the fee drops under it later);
 * - percent: fee × (100 − p) / 100, rounded **up** to a whole peso, never above the fee.
 * Integer centavos only: `feeMinor * (100 - p)` is in ten-thousandths of a peso, so the remainder
 * alone decides the rounding. No fee set (null) stays null.
 */
export function amountDueFor(feeMinor: number, discount: PlayerDiscount | null | undefined): number
export function amountDueFor(
  feeMinor: number | null,
  discount: PlayerDiscount | null | undefined,
): number | null
export function amountDueFor(feeMinor: number | null, discount: PlayerDiscount | null | undefined) {
  if (feeMinor === null || !discount) return feeMinor
  if (discount.type === 'fixed') return Math.max(feeMinor - discount.value, 0)
  const scaled = feeMinor * (100 - discount.value)
  const rest = scaled % 10_000
  const pesos = (scaled - rest) / 10_000 + (rest > 0 ? 1 : 0)
  return Math.min(pesos * 100, feeMinor)
}

/** What the club absorbs for one player: the fee minus their amount due. */
export const discountOff = (feeMinor: number, discount: PlayerDiscount | null | undefined) =>
  feeMinor - amountDueFor(feeMinor, discount)

/**
 * The amount a mark counts as received. A legacy mark with no amount (null) meant "paid in full",
 * so it counts as the current amount due (0 with no fee set). No mark: nothing received.
 */
export function receivedAmount(
  mark: { amountMinor: number | null } | null | undefined,
  amountDue: number | null,
): number {
  if (!mark) return 0
  return mark.amountMinor ?? amountDue ?? 0
}

/**
 * No mark → Unpaid. No fee set → any mark is Paid. Otherwise cash received plus any waived amount
 * (slot transfers, #1013) vs current due: equal → Paid, nothing at all → Unpaid, below → Partial
 * (₱X left), above → Reimburse (₱X to return) for the **cash** above the amount due only. A waiver
 * is never cash: a slot covered past the amount due by a waiver is simply Paid.
 */
export function paymentStatus(
  mark: { amountMinor: number | null; waivedMinor?: number } | null | undefined,
  amountDue: number | null,
): PaymentStatus {
  if (!mark) return { kind: 'unpaid' }
  if (amountDue === null) return { kind: 'paid' }
  const received = receivedAmount(mark, amountDue)
  const covered = received + Math.max(mark.waivedMinor ?? 0, 0)
  if (covered === amountDue) return { kind: 'paid' }
  if (covered <= 0) return { kind: 'unpaid' }
  if (covered < amountDue) return { kind: 'partial', left: amountDue - covered }
  const toReturn = received - amountDue
  return toReturn > 0 ? { kind: 'reimburse', toReturn } : { kind: 'paid' }
}

/**
 * The status an amount typed in the payment editor would save: 0 removes the mark, so it previews
 * as Unpaid even with no fee set.
 */
export function statusForReceived(received: number, amountDue: number | null): PaymentStatus {
  return paymentStatus(received > 0 ? { amountMinor: received } : null, amountDue)
}

/** Paid and Reimburse players are fully covered. */
export function isFullyPaid(status: PaymentStatus) {
  return status.kind === 'paid' || status.kind === 'reimburse'
}

/**
 * Payments checklist totals over one roster: `marks` holds one entry per marked roster player and
 * `total` the roster size (unmarked players received nothing). A slot transfer (#1013) passes the
 * holder's cash (own + carried) as `amountMinor` and the slot's waivers as `waivedMinor`.
 * - paid = Paid + Reimburse; partial = Partial
 * - collected = Σ received cash the club keeps; **never** a waived amount. A manual refund (#1014,
 *   D-2026-11-22-06) is already out of `amountMinor` (net kept = received − refunded)
 * - refunded = Σ refunded (`refundedMinor`, a record of cash handed back outside ROTRA)
 * - waived = Σ waived (a record, not cash)
 * - still due = Σ max(due − received − waived, 0) over the roster (null with no fee set)
 * - to reimburse = Σ max(received − due, 0) (0 with no fee set)
 * - against costs = collected (net kept) − total cost (null without an estimate)
 * - free (D-2026-11-27-01): free players the caller left out of `marks` and `total`; a count only
 * - discounts (#1215): a mark with its own `amountDue` (amountDueFor) is compared with that, and
 *   `unmarkedOff` is Σ the discounts of the players with no mark, off still due. Callers with a
 *   roster use `rosterPaymentTotals`, which fills both in.
 */
export function paymentTotals({
  marks,
  total,
  amountDue,
  cost,
  free = 0,
  unmarkedOff = 0,
}: {
  marks: {
    amountMinor: number | null
    waivedMinor?: number
    refundedMinor?: number
    /** This player's own amount due; the session's when missing */
    amountDue?: number | null
  }[]
  total: number
  amountDue: number | null
  cost: number | null
  free?: number
  unmarkedOff?: number
}) {
  let paid = 0,
    partial = 0,
    collected = 0,
    owed = 0,
    waived = 0,
    refunded = 0,
    toReimburse = 0
  for (const mark of marks) {
    const due = mark.amountDue === undefined ? amountDue : mark.amountDue
    const status = paymentStatus(mark, due)
    const received = receivedAmount(mark, due)
    const markWaived = Math.max(mark.waivedMinor ?? 0, 0)
    collected += received
    waived += markWaived
    refunded += Math.max(mark.refundedMinor ?? 0, 0)
    if (isFullyPaid(status)) paid++
    if (status.kind === 'partial') partial++
    if (due !== null) {
      owed += Math.max(due - received - markWaived, 0)
      toReimburse += Math.max(received - due, 0)
    }
  }
  return {
    paid,
    partial,
    total,
    collected,
    waived,
    refunded,
    stillDue: amountDue === null ? null : (total - marks.length) * amountDue - unmarkedOff + owed,
    toReimburse,
    againstCosts: cost === null ? null : collected - cost,
    cost,
    // Only while someone is free, so totals with no free players keep their old shape.
    ...(free ? { free } : {}),
  } as {
    paid: number
    partial: number
    total: number
    collected: number
    waived: number
    refunded: number
    stillDue: number | null
    toReimburse: number
    againstCosts: number | null
    cost: number | null
    free?: number
  }
}
export type PaymentTotals = ReturnType<typeof paymentTotals>

/**
 * `paymentTotals` from the roster itself, so the mock store, the server, the offline copy and the
 * switches on screen count free players (D-2026-11-27-01) and discounts (#1215) the same way. `free`
 * counts only while nothing is recorded, and Free wins over a discount.
 */
export function rosterPaymentTotals({
  entries,
  amountDue,
  cost,
}: {
  entries: {
    mark: { amountMinor: number | null; waivedMinor?: number; refundedMinor?: number } | null
    free?: boolean
    discount?: PlayerDiscount | null
  }[]
  /** The session fee per player */
  amountDue: number | null
  cost: number | null
}): PaymentTotals {
  const free = entries.filter((e) => e.free && !e.mark).length
  const unmarked = entries.filter((e) => !e.free && !e.mark)
  return paymentTotals({
    marks: entries.flatMap((e) =>
      e.mark ? [{ ...e.mark, amountDue: amountDueFor(amountDue, e.discount) }] : [],
    ),
    total: entries.length - free,
    amountDue,
    cost,
    free,
    unmarkedOff:
      amountDue === null
        ? 0
        : unmarked.reduce((sum, e) => sum + discountOff(amountDue, e.discount), 0),
  })
}
