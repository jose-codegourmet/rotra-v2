import { describe, expect, it } from 'vitest'
import {
  DISCOUNT_NO_FEE_ERROR,
  DISCOUNT_PERCENT_ERROR,
  discountFixedError,
  playerDiscountLabel,
  playerDiscountSchema,
} from './player-discount'

const fee = 50000
const errorOf = (input: unknown, feeMinor: number | null = fee) => {
  const result = playerDiscountSchema(feeMinor).safeParse(input)
  return result.success ? null : result.error.issues[0]?.message
}

describe('player discount validation (#1215)', () => {
  it('takes whole pesos up to the current fee', () => {
    expect(playerDiscountSchema(fee).parse({ type: 'fixed', value: 5000 })).toEqual({
      type: 'fixed',
      value: 5000,
    })
    expect(errorOf({ type: 'fixed', value: fee })).toBeNull()
    for (const value of [0, -100, 5050, 50100, 100.5])
      expect(errorOf({ type: 'fixed', value })).toBe(discountFixedError(fee))
  })
  it('takes a whole percentage from 1 to 100, and 0% removes the discount', () => {
    expect(errorOf({ type: 'percent', value: 1 })).toBeNull()
    expect(errorOf({ type: 'percent', value: 100 })).toBeNull()
    expect(playerDiscountSchema(fee).parse({ type: 'percent', value: 0 })).toBeNull()
    for (const value of [-1, 101, 12.5])
      expect(errorOf({ type: 'percent', value })).toBe(DISCOUNT_PERCENT_ERROR)
  })
  it('needs a type and a value', () => {
    expect(errorOf({ value: 5000 })).toBeTruthy()
    expect(errorOf({ type: 'fixed' })).toBeTruthy()
    expect(errorOf({ type: 'other', value: 5000 })).toBeTruthy()
    expect(errorOf(undefined)).toBeTruthy()
  })
  it('has nothing to discount without a fee, but can always be removed', () => {
    for (const none of [null, 0]) {
      expect(errorOf({ type: 'percent', value: 20 }, none)).toBe(DISCOUNT_NO_FEE_ERROR)
      expect(errorOf({ type: 'fixed', value: 5000 }, none)).toBe(DISCOUNT_NO_FEE_ERROR)
      expect(playerDiscountSchema(none).parse(null)).toBeNull()
    }
  })
  it('labels both types', () => {
    expect(playerDiscountLabel({ type: 'fixed', value: 5000 })).toBe('₱50 off')
    expect(playerDiscountLabel({ type: 'percent', value: 20 })).toBe('20% off')
  })
})
