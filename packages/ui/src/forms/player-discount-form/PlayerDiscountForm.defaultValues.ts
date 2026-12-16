import type { PlayerDiscount } from '@rotra/schema/player-discount'
import type { PlayerDiscountFormInput } from './PlayerDiscountForm.schema'

export const playerDiscountDefaultValues: PlayerDiscountFormInput = { type: 'none', value: '' }

/** The saved discount as the fields show it: whole pesos or the percentage. */
export function playerDiscountInputFrom(
  discount: PlayerDiscount | null | undefined,
): PlayerDiscountFormInput {
  if (!discount) return playerDiscountDefaultValues
  return {
    type: discount.type,
    value: String(discount.type === 'fixed' ? discount.value / 100 : discount.value),
  }
}
