import { describe, expect, it } from 'vitest'
import {
  amountDueFor,
  discountOff,
  paymentStatus,
  paymentTotals,
  receivedAmount,
  rosterPaymentTotals,
} from './sessionPayment.rules'

describe('payment status (#479)', () => {
  const due = 70000
  it('compares the amount received with the current amount due', () => {
    expect(paymentStatus(undefined, due)).toEqual({ kind: 'unpaid' })
    expect(paymentStatus({ amountMinor: 0 }, due)).toEqual({ kind: 'unpaid' })
    expect(paymentStatus({ amountMinor: 70000 }, due)).toEqual({ kind: 'paid' })
    expect(paymentStatus({ amountMinor: 50000 }, due)).toEqual({ kind: 'partial', left: 20000 })
    expect(paymentStatus({ amountMinor: 80000 }, due)).toEqual({
      kind: 'reimburse',
      toReturn: 10000,
    })
  })
  it('re-derives after a price change without touching the amount received', () => {
    const mark = { amountMinor: 59700 }
    expect(paymentStatus(mark, 55000)).toEqual({ kind: 'reimburse', toReturn: 4700 })
    expect(paymentStatus(mark, 65000)).toEqual({ kind: 'partial', left: 5300 })
    expect(mark.amountMinor).toBe(59700)
  })
  it('counts a legacy mark with no amount as paid at the current due', () => {
    expect(receivedAmount({ amountMinor: null }, due)).toBe(70000)
    expect(paymentStatus({ amountMinor: null }, due)).toEqual({ kind: 'paid' })
  })
  it('treats any mark as paid when no fee is set', () => {
    expect(paymentStatus({ amountMinor: 30000 }, null)).toEqual({ kind: 'paid' })
    expect(paymentStatus(undefined, null)).toEqual({ kind: 'unpaid' })
  })
})
describe('payment totals', () => {
  it('uses the received amounts while calculating remaining dues at the current fee', () => {
    expect(
      paymentTotals({
        marks: [{ amountMinor: 70000 }, { amountMinor: 65000 }],
        total: 3,
        amountDue: 70000,
        cost: 200000,
      }),
    ).toEqual({
      paid: 1,
      partial: 1,
      total: 3,
      collected: 135000,
      waived: 0,
      refunded: 0,
      stillDue: 75000,
      toReimburse: 0,
      againstCosts: -65000,
      cost: 200000,
    })
  })
  it('counts overpayments as paid and totals what to reimburse', () => {
    expect(
      paymentTotals({
        marks: [{ amountMinor: 80000 }, { amountMinor: null }],
        total: 2,
        amountDue: 70000,
        cost: null,
      }),
    ).toMatchObject({ paid: 2, partial: 0, collected: 150000, stillDue: 0, toReimburse: 10000 })
  })
  it('keeps no-fee and no-estimate totals unknown', () => {
    expect(paymentTotals({ marks: [], total: 3, amountDue: null, cost: null })).toEqual({
      paid: 0,
      partial: 0,
      total: 3,
      collected: 0,
      waived: 0,
      refunded: 0,
      stillDue: null,
      toReimburse: 0,
      againstCosts: null,
      cost: null,
    })
  })
  it('handles all paid and a collection surplus', () => {
    expect(
      paymentTotals({ marks: [{ amountMinor: 70000 }], total: 1, amountDue: 70000, cost: 65000 }),
    ).toMatchObject({ stillDue: 0, againstCosts: 5000 })
  })
})
describe('waived amounts from slot transfers (#1013)', () => {
  const due = 70000
  it('a waiver makes the slot Paid but is never cash', () => {
    expect(paymentStatus({ amountMinor: 50000, waivedMinor: 20000 }, due)).toEqual({ kind: 'paid' })
    expect(paymentStatus({ amountMinor: 0, waivedMinor: 70000 }, due)).toEqual({ kind: 'paid' })
    expect(paymentStatus({ amountMinor: 20000, waivedMinor: 20000 }, due)).toEqual({
      kind: 'partial',
      left: 30000,
    })
  })
  it('only cash above the amount due is to return; a waiver past it is just Paid', () => {
    // The fee dropped after the approval waived ₱200 of ₱700.
    expect(paymentStatus({ amountMinor: 50000, waivedMinor: 20000 }, 60000)).toEqual({
      kind: 'paid',
    })
    expect(paymentStatus({ amountMinor: 50000, waivedMinor: 20000 }, 40000)).toEqual({
      kind: 'reimburse',
      toReturn: 10000,
    })
  })
  it('totals count cash as collected and waivers separately', () => {
    expect(
      paymentTotals({
        marks: [
          { amountMinor: 50000, waivedMinor: 20000 },
          { amountMinor: 0, waivedMinor: 70000 },
          { amountMinor: 70000 },
        ],
        total: 4,
        amountDue: due,
        cost: 200000,
      }),
    ).toEqual({
      paid: 3,
      partial: 0,
      total: 4,
      collected: 120000,
      waived: 90000,
      refunded: 0,
      stillDue: 70000,
      toReimburse: 0,
      againstCosts: -80000,
      cost: 200000,
    })
  })
})

describe('amount due with a discount (#1215, D-2026-12-15-03)', () => {
  const percent = (value: number) => ({ type: 'percent' as const, value })
  const fixed = (value: number) => ({ type: 'fixed' as const, value })
  it('is the session fee without a discount, and stays unset with no fee', () => {
    expect(amountDueFor(50000, null)).toBe(50000)
    expect(amountDueFor(50000, undefined)).toBe(50000)
    expect(amountDueFor(null, fixed(5000))).toBeNull()
    expect(amountDueFor(0, percent(20))).toBe(0)
  })
  it('takes whole pesos off and never goes below 0, also when the fee falls later', () => {
    expect(amountDueFor(50000, fixed(5000))).toBe(45000)
    expect(amountDueFor(50000, fixed(50000))).toBe(0)
    expect(amountDueFor(3000, fixed(5000))).toBe(0)
  })
  it('rounds a percentage up to a whole peso, with no extra peso on an exact result', () => {
    expect(amountDueFor(33300, percent(15))).toBe(28400)
    expect(amountDueFor(50000, percent(20))).toBe(40000)
    expect(amountDueFor(10000, percent(1))).toBe(9900)
    expect(amountDueFor(33300, percent(0))).toBe(33300)
    expect(amountDueFor(33300, percent(100))).toBe(0)
    expect(amountDueFor(100, percent(99))).toBe(100)
  })
  it('matches the rounding rule for every whole fee and percentage, never above the fee', () => {
    for (let fee = 0; fee <= 1200; fee += 7)
      for (let p = 0; p <= 100; p++) {
        // Independent integer ceiling in pesos.
        const pesos = Number((BigInt(fee) * BigInt(100 - p) + 99n) / 100n)
        expect(amountDueFor(fee * 100, percent(p))).toBe(pesos * 100)
      }
    // A fee with centavos is never rounded above itself.
    expect(amountDueFor(33350, percent(0))).toBe(33350)
  })
  it('says what the club absorbs', () => {
    expect(discountOff(33300, percent(15))).toBe(4900)
    expect(discountOff(3000, fixed(5000))).toBe(3000)
    expect(discountOff(50000, null)).toBe(0)
  })
  it('derives the status again and leaves the amount received alone', () => {
    const mark = { amountMinor: 50000 }
    expect(paymentStatus(mark, amountDueFor(50000, fixed(5000)))).toEqual({
      kind: 'reimburse',
      toReturn: 5000,
    })
    expect(mark.amountMinor).toBe(50000)
  })
  it('counts each player at their own amount due in the totals', () => {
    const totals = rosterPaymentTotals({
      amountDue: 50000,
      cost: 200000,
      entries: [
        { mark: { amountMinor: 50000 } },
        { mark: { amountMinor: 45000 }, discount: fixed(5000) },
        { mark: { amountMinor: 50000 }, discount: percent(20) },
        { mark: { amountMinor: 10000 }, discount: percent(20) },
        { mark: null, discount: fixed(5000) },
        { mark: null },
      ],
    })
    expect(totals).toMatchObject({
      paid: 3,
      partial: 1,
      total: 6,
      collected: 155000,
      // ₱300 left on the partial, ₱450 and ₱500 not paid
      stillDue: 30000 + 45000 + 50000,
      toReimburse: 10000,
      againstCosts: -45000,
    })
  })
  it('lets Free win: a free player owes nothing and a kept discount has no effect', () => {
    const totals = rosterPaymentTotals({
      amountDue: 50000,
      cost: null,
      entries: [{ mark: null, free: true, discount: fixed(5000) }, { mark: null }],
    })
    expect(totals).toMatchObject({ total: 1, free: 1, stillDue: 50000 })
  })
  it('keeps still due unset with no fee', () => {
    const totals = rosterPaymentTotals({
      amountDue: null,
      cost: null,
      entries: [{ mark: null, discount: fixed(5000) }],
    })
    expect(totals.stillDue).toBeNull()
  })
})
