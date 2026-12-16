import { describe, expect, it } from 'vitest'
import type { InventoryItem } from '../inventory/inventory.types'
import {
  amountDuePerHead,
  defaultShuttlePlan,
  estimateSessionCost,
  normalizeSessionCost,
} from './sessionCost.rules'
import type { SessionCostInput } from './sessionCost.types'

const input: SessionCostInput = {
  courtFeePerCourtHour: 35000,
  entranceFeePerHead: 6000,
  paymentMode: 'custom',
  customFeePerHead: 90000,
  shuttles: [
    { inventoryItemId: 'inv1', tubes: 4 },
    { inventoryItemId: 'inv2', tubes: 2 },
  ],
}
/** The prototype's shuttle prices, so these checks match its worked examples. */
const item = (
  id: string,
  category: InventoryItem['category'],
  stock: number,
  unitCostMinor: number,
): InventoryItem => ({
  id,
  clubId: 'club',
  name: id,
  category,
  unit: 'tube',
  stock,
  unitCostMinor,
  currency: 'PHP',
})
const inventoryItems = [
  item('inv1', 'shuttlecocks', 12, 145000),
  item('inv2', 'shuttlecocks', 6, 115000),
  item('inv3', 'shuttlecocks', 2, 125000),
  item('inv4', 'equipment', 24, 8000),
]
const context = { courts: 3, durationMinutes: 180, players: 14, inventory: inventoryItems }
const empty: SessionCostInput = {
  courtFeePerCourtHour: null,
  entranceFeePerHead: null,
  shuttles: [],
  paymentMode: 'break_even',
  customFeePerHead: null,
}

describe('session cost estimates in centavos', () => {
  it('matches tonight: courts + shuttles + entrance, custom fee and profit', () => {
    expect(estimateSessionCost(input, context)).toEqual({
      players: 14,
      payers: 14,
      court: 315000,
      shuttle: 810000,
      entrance: 84000,
      entranceFeePerHead: 6000,
      total: 1209000,
      breakEven: 86400,
      perHead: 90000,
      isCustom: true,
      collect: 1260000,
      result: { kind: 'profit', amount: 51000 },
    })
  })
  it('leaves free players out of the break-even head count, keeping every cost (D-2026-11-27-01)', () => {
    // 14 players, 2 free: ₱12,090 total (entrance still for 14) over 12 payers → ₱1,008 each.
    expect(
      estimateSessionCost({ ...input, paymentMode: 'break_even' }, { ...context, freePlayers: 2 }),
    ).toMatchObject({
      players: 14,
      payers: 12,
      entrance: 84000,
      total: 1209000,
      breakEven: 100800,
      perHead: 100800,
      collect: 1209600,
    })
    // A custom amount is unchanged; only the payers pay it. Everyone free still leaves one payer.
    expect(estimateSessionCost(input, { ...context, freePlayers: 2 })).toMatchObject({
      perHead: 90000,
      collect: 1080000,
      result: { kind: 'loss', amount: 129000 },
    })
    expect(estimateSessionCost(input, { ...context, freePlayers: 99 }).payers).toBe(1)
  })
  it('takes discounts off what you would collect, never off the fee or the head count (#1215)', () => {
    const discounts = [
      { type: 'fixed' as const, value: 5000 },
      { type: 'percent' as const, value: 20 },
    ]
    // ₱900 custom for 14: ₱12,600 less ₱50 and ₱180.
    expect(estimateSessionCost(input, { ...context, discounts })).toMatchObject({
      players: 14,
      payers: 14,
      perHead: 90000,
      breakEven: 86400,
      total: 1209000,
      collect: 1237000,
      result: { kind: 'profit', amount: 28000 },
    })
    // The share stays ₱864, so the club is short by what it absorbs (₱50 + ₱172) less ₱6 rounding.
    expect(
      estimateSessionCost({ ...input, paymentMode: 'break_even' }, { ...context, discounts }),
    ).toMatchObject({
      breakEven: 86400,
      perHead: 86400,
      collect: 1187400,
      result: { kind: 'loss', amount: 21600 },
    })
  })
  it('matches Thursday Open Play with the custom 700 fee', () => {
    expect(
      estimateSessionCost({ ...input, customFeePerHead: 70000 }, { ...context, players: 18 }),
    ).toMatchObject({
      total: 1233000,
      perHead: 70000,
      collect: 1260000,
      result: { kind: 'profit', amount: 27000 },
    })
  })
  it('rounds break-even UP to a whole peso, displaying the surplus', () => {
    expect(estimateSessionCost({ ...input, paymentMode: 'break_even' }, context)).toMatchObject({
      breakEven: 86400,
      perHead: 86400,
      collect: 1209600,
      result: { kind: 'breaks_even', amount: 600 },
    })
  })
  it('shows a custom loss, exact break-even, and zero custom payment', () => {
    expect(estimateSessionCost({ ...input, customFeePerHead: 80000 }, context).result).toEqual({
      kind: 'loss',
      amount: 89000,
    })
    expect(
      estimateSessionCost({ ...input, customFeePerHead: 68500 }, { ...context, players: 18 })
        .result,
    ).toEqual({ kind: 'breaks_even', amount: 0 })
    expect(estimateSessionCost({ ...input, customFeePerHead: 0 }, context).result).toEqual({
      kind: 'loss',
      amount: 1209000,
    })
  })
  it('uses at least one player and handles no costs', () => {
    expect(estimateSessionCost(empty, { ...context, players: 0 })).toMatchObject({
      players: 1,
      total: 0,
      perHead: 0,
      result: { kind: 'no_costs', amount: 0 },
    })
    expect(amountDuePerHead(null)).toBeNull()
    expect(amountDuePerHead(estimateSessionCost(empty, context))).toBe(0)
  })
  it('uses current prices and allows more tubes than stock', () => {
    const estimate = estimateSessionCost(
      { ...empty, shuttles: [{ inventoryItemId: 'inv3', tubes: 10 }] },
      context,
    )
    expect(estimate.shuttle).toBe(1250000)
    expect(
      estimateSessionCost(input, {
        ...context,
        inventory: inventoryItems.map((i) =>
          i.id === 'inv1' ? { ...i, unitCostMinor: 150000 } : i,
        ),
      }).total,
    ).toBe(1229000)
    expect(inventoryItems[2]?.stock).toBe(2)
  })
  it('rounds fractional court costs to the nearest centavo, including half-centavos', () => {
    expect(
      estimateSessionCost(
        { ...empty, courtFeePerCourtHour: 100 },
        { ...context, courts: 1, durationMinutes: 1 },
      ).court,
    ).toBe(2)
    expect(
      estimateSessionCost(
        { ...empty, courtFeePerCourtHour: 101 },
        { ...context, courts: 1, durationMinutes: 30 },
      ).court,
    ).toBe(51)
  })
  it('suggests the first shuttlecock item, rounded and at least one tube', () => {
    expect(defaultShuttlePlan(context)).toEqual([{ inventoryItemId: 'inv1', tubes: 6 }])
    expect(defaultShuttlePlan({ ...context, courts: 1, durationMinutes: 30 })).toEqual([
      { inventoryItemId: 'inv1', tubes: 1 },
    ])
    expect(
      defaultShuttlePlan({
        ...context,
        inventory: inventoryItems.filter((i) => i.category !== 'shuttlecocks'),
      }),
    ).toEqual([])
  })
  it('drops empty and zero-tube lines and saves no estimate for untouched optional fields', () => {
    expect(normalizeSessionCost(empty)).toBeNull()
    const saved = normalizeSessionCost({
      ...input,
      notes: 'Private setup notes',
    } as SessionCostInput)
    expect(saved).not.toHaveProperty('notes')
    expect(
      normalizeSessionCost({
        ...empty,
        shuttles: [
          { inventoryItemId: '', tubes: 2 },
          { inventoryItemId: 'inv1', tubes: 0 },
        ],
      }),
    ).toBeNull()
    expect(normalizeSessionCost({ ...empty, courtFeePerCourtHour: 0 })?.courtFeePerCourtHour).toBe(
      0,
    )
    expect(
      normalizeSessionCost({ ...input, paymentMode: 'break_even' })?.customFeePerHead,
    ).toBeNull()
  })
})
