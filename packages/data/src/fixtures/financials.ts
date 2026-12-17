import type { PlayerDiscount } from '@rotra/schema/player-discount'
import type { SessionCostEstimate } from '../session-cost/sessionCost.types'
import type { PaymentStatus } from '../session-payment/sessionPayment.rules'
import type { SessionPlayer } from '../session-roster/sessionRoster.types'
import portraits from './playerPortraits.json'
import { clubPlayers } from './players'

const pictures: Record<string, string> = portraits

/** Thursday Open Play at Mactan Poona Zone (₱450 per court-hour, ₱50 entrance), in integer centavos. */
export const thursdayEstimate = {
  players: 18,
  court: 405000,
  shuttle: 392000,
  entrance: 90000,
  entranceFeePerHead: 5000,
  total: 887000,
  breakEven: 49300,
  perHead: 70000,
  isCustom: true,
  collect: 1260000,
  result: { kind: 'profit' as const, amount: 373000 },
}
export const financialEstimateVariants = {
  profit: thursdayEstimate,
  loss: {
    ...thursdayEstimate,
    perHead: 45000,
    collect: 810000,
    result: { kind: 'loss' as const, amount: 77000 },
  },
  breaksEven: {
    ...thursdayEstimate,
    shuttle: 0,
    total: 495000,
    breakEven: 27500,
    perHead: 27500,
    collect: 495000,
    isCustom: false,
    result: { kind: 'breaks_even' as const, amount: 0 },
  },
  roundingSurplus: {
    ...thursdayEstimate,
    players: 17,
    entrance: 85000,
    total: 882000,
    breakEven: 51900,
    perHead: 51900,
    collect: 882300,
    isCustom: false,
    result: { kind: 'breaks_even' as const, amount: 300 },
  },
  noCosts: {
    players: 18,
    court: 0,
    shuttle: 0,
    total: 0,
    breakEven: 0,
    perHead: 0,
    collect: 0,
    isCustom: false,
    result: { kind: 'no_costs' as const, amount: 0 },
  },
}
export const shuttlePlanItems = [
  { id: 'inv1', name: 'XP2', unit: 'tube', unitCostMinor: 98000, stock: 12 },
  { id: 'inv2', name: 'XP2 Used', unit: 'tube', unitCostMinor: 0, stock: 2 },
  { id: 'inv3', name: 'RSL Used', unit: 'tube', unitCostMinor: 0, stock: 1 },
]
export const longShuttlePlanItems = [
  { ...shuttlePlanItems[0]!, name: 'XP2 Tournament Feather Shuttlecocks, Tube of 12' },
]
export const financialShuttleLines = [
  { id: 'inv1', name: 'XP2', tubes: 4 },
  { id: 'inv2', name: 'XP2 Used', tubes: 2 },
]
export const sundayEstimate = {
  players: 16,
  court: 315000,
  shuttle: 392000,
  total: 707000,
  breakEven: 44200,
  perHead: 44200,
  collect: 707200,
  isCustom: false,
  result: { kind: 'breaks_even' as const, amount: 200 },
}

export const paymentPlayers = clubPlayers
  .slice(0, 18)
  .map((p, index) => ({
    clubPlayerId: p.id,
    name: p.fullName,
    picture: p.playerId ? pictures[p.playerId] : undefined,
    paid: index < 15 ? { amount: 70000, at: Date.UTC(2026, 9, 22, 11, 42) } : undefined,
    status: (index < 15 ? { kind: 'paid' } : { kind: 'unpaid' }) as PaymentStatus,
  }))
  .sort((a, b) => Number(!!a.paid) - Number(!!b.paid) || a.name.localeCompare(b.name))
export const allPaymentPlayers = paymentPlayers.map((p) => ({
  ...p,
  paid: p.paid ?? { amount: 70000, at: Date.UTC(2026, 9, 22, 11, 42) },
  status: { kind: 'paid' } as PaymentStatus,
}))
export const unpaidPaymentPlayers = paymentPlayers.map((p) => ({
  ...p,
  paid: undefined,
  status: { kind: 'unpaid' } as PaymentStatus,
}))
/** #1215: nobody has paid; the first has ₱50 off the ₱700 and the second 20% off. */
export const discountedPaymentPlayers = unpaidPaymentPlayers.map((p, index) =>
  index === 0
    ? { ...p, discount: { type: 'fixed', value: 5000 } satisfies PlayerDiscount, amountDue: 65000 }
    : index === 1
      ? {
          ...p,
          discount: { type: 'percent', value: 20 } satisfies PlayerDiscount,
          amountDue: 56000,
        }
      : p,
)
/** #479: one partial (₱500 of ₱700) and one overpayment (₱800 of ₱700) among the paid. */
export const mixedPaymentPlayers = paymentPlayers.map((p, index) =>
  index === 3
    ? {
        ...p,
        paid: { amount: 50000, at: Date.UTC(2026, 9, 22, 11, 50) },
        status: { kind: 'partial', left: 20000 } as PaymentStatus,
      }
    : index === 4
      ? {
          ...p,
          paid: { amount: 80000, at: Date.UTC(2026, 9, 22, 11, 51) },
          status: { kind: 'reimburse', toReturn: 10000 } as PaymentStatus,
        }
      : p,
)
export const paymentTotalsFixture = {
  paid: 15,
  partial: 0,
  total: 18,
  collected: 1050000,
  stillDue: 210000,
  toReimburse: 0,
  againstCosts: 163000,
  cost: 887000,
}
export const mixedPaymentTotalsFixture = {
  ...paymentTotalsFixture,
  paid: 14,
  partial: 1,
  collected: 1040000,
  stillDue: 230000,
  toReimburse: 10000,
  againstCosts: 153000,
}

export function createFinancialFixtures(roster: SessionPlayer[], now = Date.now()) {
  const base = {
    courtFeePerCourtHour: 35000,
    entranceFeePerHead: null,
    paymentMode: 'custom' as const,
    customFeePerHead: 70000,
    shuttles: [
      { inventoryItemId: 'inv1', tubes: 4 },
      { inventoryItemId: 'inv2', tubes: 2 },
    ],
    currency: 'PHP' as const,
  }
  const costEstimates: Record<string, SessionCostEstimate> = {
    's-tonight': {
      ...base,
      sessionId: 's-tonight',
      customFeePerHead: 90000,
      courtFeePerCourtHour: 45000,
      entranceFeePerHead: 5000,
      shuttles: [
        { inventoryItemId: 'inv1', tubes: 2 },
        { inventoryItemId: 'inv2', tubes: 2 },
        { inventoryItemId: 'inv3', tubes: 0 },
      ],
    },
    h1: { ...base, sessionId: 'h1', courtFeePerCourtHour: 45000, entranceFeePerHead: 5000 },
    h2: {
      ...base,
      sessionId: 'h2',
      paymentMode: 'break_even',
      customFeePerHead: null,
      shuttles: [
        { inventoryItemId: 'inv1', tubes: 3 },
        { inventoryItemId: 'inv2', tubes: 2 },
      ],
    },
  }
  const paymentMarks = roster
    .filter((p) => p.sessionId === 'h1')
    .slice(0, -3)
    .map((p) => ({
      sessionId: 'h1',
      sessionPlayerId: p.id,
      amountMinor: 70000,
      markedAt: now - 3 * 86400000,
      currency: 'PHP' as const,
    }))
  return { costEstimates, paymentMarks }
}

/**
 * #1013: a slot that changed hands twice (Mara paid ₱500 of ₱700 and gave it to Jun, who gave it to
 * the holder): ₱500 carried, ₱200 waived on the first approval. Paid in Full, owes ₱0.
 */
export const transferredSlotPayment = {
  waivedMinor: 20000,
  steps: [
    {
      transferId: 'fixture-transfer-1',
      fromName: 'Mara Dizon',
      toName: 'Jun Alcantara',
      paidByGiverMinor: 50000,
      slotPaidMinor: 50000,
      waivedMinor: 20000,
      amountDueMinor: 70000,
      approvedAt: Date.UTC(2026, 9, 21, 10, 5),
      viaLink: false,
    },
    {
      transferId: 'fixture-transfer-2',
      fromName: 'Jun Alcantara',
      toName: paymentPlayers[0]?.name ?? 'Ana Cruz',
      paidByGiverMinor: 0,
      slotPaidMinor: 50000,
      waivedMinor: 0,
      amountDueMinor: 70000,
      approvedAt: Date.UTC(2026, 9, 22, 9, 30),
      viaLink: true,
    },
  ],
}
export const transferredPaymentPlayer = {
  ...(paymentPlayers[0] as (typeof paymentPlayers)[number]),
  paid: { amount: 50000, at: Date.UTC(2026, 9, 22, 9, 30) },
  status: { kind: 'paid' } as PaymentStatus,
  transfer: transferredSlotPayment,
}
