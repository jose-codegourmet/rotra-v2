import { z } from 'zod'
import { formatPeso } from './money'

/**
 * One player's discount for one session (D-2026-12-15-03, #1215). Queue Master only: the type, the
 * value and the original fee never leave the Queue Master's screens.
 * `fixed`: `value` is integer centavos, always whole pesos. `percent`: `value` is 1 to 100.
 */
export const PLAYER_DISCOUNT_TYPES = ['fixed', 'percent'] as const
export type PlayerDiscountType = (typeof PLAYER_DISCOUNT_TYPES)[number]
export type PlayerDiscount = { type: PlayerDiscountType; value: number }

export const DISCOUNT_TYPE_ERROR = 'Choose Amount or Percent.'
export const DISCOUNT_PERCENT_ERROR = 'Enter a whole number from 1 to 100.'
export const DISCOUNT_NO_FEE_ERROR = 'No fee for this session, so there is nothing to discount.'
export const discountFixedError = (feeMinor: number) =>
  `Enter whole pesos, more than 0 and up to ${formatPeso(feeMinor)}.`

/**
 * The one validation for a discount, used by the form, the mock store and the server, against the
 * session's current fee per player (centavos; null with no fee set). `null` removes the discount,
 * and 0% is the same as removing it. With no fee there is nothing to discount, so only removing is
 * allowed.
 */
export function playerDiscountSchema(feeMinor: number | null) {
  return z
    .object({
      type: z.enum(PLAYER_DISCOUNT_TYPES, { error: DISCOUNT_TYPE_ERROR }),
      value: z.number({ error: 'Enter the discount.' }),
    })
    .nullable()
    .transform((discount, ctx): PlayerDiscount | null => {
      if (!discount) return null
      const { type, value } = discount
      const refuse = (message: string) => {
        ctx.addIssue({ code: 'custom', message, path: ['value'] })
        return z.NEVER
      }
      if (type === 'percent') {
        if (!Number.isInteger(value) || value < 0 || value > 100)
          return refuse(DISCOUNT_PERCENT_ERROR)
        if (value === 0) return null
      }
      if (!feeMinor) return refuse(DISCOUNT_NO_FEE_ERROR)
      if (
        type === 'fixed' &&
        (!Number.isSafeInteger(value) || value <= 0 || value % 100 !== 0 || value > feeMinor)
      )
        return refuse(discountFixedError(feeMinor))
      return { type, value }
    })
}

/** “₱50 off” or “20% off”. Queue Master screens only. */
export const playerDiscountLabel = (discount: PlayerDiscount) =>
  discount.type === 'percent' ? `${discount.value}% off` : `${formatPeso(discount.value)} off`
