import { describe, expect, it } from 'vitest'
import { amountlessShareRow, buildPaymentShare, paymentShareEntry } from './paymentShare.rules'

const rows = [
  { name: 'Maya Cruz', receivedMinor: 70000 },
  { name: 'Ben Lim', receivedMinor: 50000 },
  { name: 'Carl Tan', receivedMinor: null },
  { name: 'Dina Ong', receivedMinor: 80000 },
]

describe('payment status share (#1010)', () => {
  it('groups by the session-payment status and numbers each list', () => {
    const { text, counts } = buildPaymentShare({
      heading: 'Thursday Open Play',
      amountDue: 70000,
      rows,
      filter: 'all',
    })
    expect(counts).toEqual({ all: 4, paid: 2, partial: 1, unpaid: 1 })
    expect(text).toBe(
      [
        'Payment status · Thursday Open Play',
        '₱700 per player',
        '',
        'PAID (2)',
        '1. Maya Cruz · paid ₱700 · balance ₱0',
        '2. Dina Ong · paid ₱800 · balance ₱0 · ₱100 to return',
        '',
        'PARTIAL (1)',
        '1. Ben Lim · paid ₱500 · balance ₱200',
        '',
        'UNPAID (1)',
        '1. Carl Tan · balance ₱700',
        '',
        'Collected: ₱2,000 · Balance: ₱900',
      ].join('\n'),
    )
  })
  it('a filter shows one status with totals for those people only', () => {
    const { text, totals } = buildPaymentShare({
      heading: 'Night',
      amountDue: 70000,
      rows,
      filter: 'partial',
    })
    expect(text).toContain('PARTIAL (1)')
    expect(text).not.toContain('PAID')
    expect(text).not.toContain('UNPAID')
    expect(totals).toEqual({ count: 1, collectedMinor: 50000, balanceMinor: 20000 })
  })
  it('an empty status reads None', () => {
    const { text } = buildPaymentShare({
      heading: 'Night',
      amountDue: 70000,
      rows: [{ name: 'Maya Cruz', receivedMinor: 70000 }],
      filter: 'unpaid',
    })
    expect(text).toContain('UNPAID (0)\nNone')
    expect(text).toContain('Collected: ₱0 · Balance: ₱0')
  })
  it('never counts a waived amount as collected cash', () => {
    const waived = paymentShareEntry(
      { name: 'Recipient', receivedMinor: 0, waivedMinor: 70000 },
      70000,
    )
    expect(waived).toMatchObject({ group: 'paid', receivedMinor: 0, balanceMinor: 0 })
    const part = paymentShareEntry(
      { name: 'Transferred', receivedMinor: 50000, waivedMinor: 20000 },
      70000,
    )
    expect(part).toMatchObject({ group: 'paid', receivedMinor: 50000, balanceMinor: 0 })
    const { text, totals } = buildPaymentShare({
      heading: 'Night',
      amountDue: 70000,
      rows: [
        { name: 'Transferred', receivedMinor: 50000, waivedMinor: 20000 },
        { name: 'Recipient', receivedMinor: 0, waivedMinor: 70000 },
      ],
      filter: 'all',
    })
    expect(totals.collectedMinor).toBe(50000)
    expect(text).toContain('1. Transferred · paid ₱500 · balance ₱0 · ₱200 waived')
    expect(text).toContain('Collected: ₱500 · Balance: ₱0')
  })
  it('a partial waiver lowers the balance but keeps the person Partial', () => {
    expect(
      paymentShareEntry({ name: 'A', receivedMinor: 20000, waivedMinor: 20000 }, 70000),
    ).toMatchObject({ group: 'partial', balanceMinor: 30000 })
  })
  it('with no fee set any payment is paid and no balance is shown', () => {
    const { text } = buildPaymentShare({
      heading: 'Night',
      amountDue: null,
      rows: [
        { name: 'A', receivedMinor: 30000 },
        { name: 'B', receivedMinor: null },
      ],
      filter: 'all',
    })
    expect(text).toContain('No fee set for this session.')
    expect(text).toContain('1. A · paid ₱300')
    expect(text).toContain('1. B')
    expect(text).toContain('Collected: ₱300')
    expect(text).not.toContain('Balance')
  })
  it('a waiver is never money to return, and a transferred slot is Paid with no fee set (#1013)', () => {
    // The fee dropped to ₱600 after an approval waived ₱200 of ₱700: Paid, nothing to return.
    expect(
      paymentShareEntry({ name: 'A', receivedMinor: 50000, waivedMinor: 20000 }, 60000),
    ).toMatchObject({ group: 'paid', balanceMinor: 0, overMinor: 0 })
    expect(
      paymentShareEntry({ name: 'A', receivedMinor: 50000, waivedMinor: 20000 }, 40000),
    ).toMatchObject({ group: 'paid', overMinor: 10000 })
    expect(
      paymentShareEntry({ name: 'B', receivedMinor: 0, viaTransfer: true }, null),
    ).toMatchObject({ group: 'paid', balanceMinor: null })
  })
})

describe('discounted players in the share (#1215, D-2026-12-15-03)', () => {
  // ₱50 off ₱700: ₱650 is paid in full, ₱300 is partial.
  const own = 65000
  const row = (name: string, receivedMinor: number | null) =>
    amountlessShareRow({ name, receivedMinor, waivedMinor: 0, viaTransfer: false }, own)
  it('keeps only the name and the status on the row', () => {
    expect(row('Ana Cruz', 65000)).toEqual({
      name: 'Ana Cruz',
      receivedMinor: null,
      status: 'paid',
    })
    expect(row('Ana Cruz', 30000).status).toBe('partial')
    expect(row('Ana Cruz', null).status).toBe('unpaid')
    // A transferred slot's waiver still decides the status, and is not on the row.
    expect(
      amountlessShareRow(
        { name: 'Ana Cruz', receivedMinor: 50000, waivedMinor: 15000, viaTransfer: true },
        own,
      ),
    ).toEqual({ name: 'Ana Cruz', receivedMinor: null, status: 'paid' })
  })
  it('lists them with no amounts and leaves their money out of the totals', () => {
    const { text, counts, totals } = buildPaymentShare({
      heading: 'Thursday Open Play',
      amountDue: 70000,
      rows: [rows[0]!, row('Ana Cruz', 65000), row('Eli Go', 30000), rows[2]!, row('Fay Uy', null)],
      filter: 'all',
    })
    expect(counts).toEqual({ all: 5, paid: 2, partial: 1, unpaid: 2 })
    expect(totals).toEqual({ count: 5, collectedMinor: 70000, balanceMinor: 70000 })
    expect(text).toContain('2. Ana Cruz\n')
    expect(text).toContain('PARTIAL (1)\n1. Eli Go\n')
    expect(text).toContain('2. Fay Uy\n')
    expect(text).toContain('Collected: ₱700 · Balance: ₱700')
    for (const hidden of ['₱650', '₱300', '₱350', '₱50 ', 'off', 'discount'])
      expect(text).not.toContain(hidden)
  })
})
