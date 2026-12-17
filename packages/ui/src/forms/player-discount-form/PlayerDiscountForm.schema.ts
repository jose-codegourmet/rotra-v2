import { PLAYER_DISCOUNT_TYPES, playerDiscountSchema } from '@rotra/schema/player-discount'
import { z } from 'zod'

/** Digits only; a comma may group the thousands. Anything else fails the shared whole-number rule. */
const wholeNumber = (text: string) => {
  const digits = text.trim().replace(/,/g, '')
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN
}

/**
 * #1215 · one player's discount: the pick and the typed text → a `PlayerDiscount` (fixed in
 * centavos) or null (None, or 0%). The rules are the shared `playerDiscountSchema` against the
 * session's current fee.
 */
export const playerDiscountFormSchema = (feeMinor: number | null) =>
  z
    .object({ type: z.enum(['none', ...PLAYER_DISCOUNT_TYPES]), value: z.string() })
    .transform(({ type, value }, ctx) => {
      if (type === 'none') return null
      const typed = wholeNumber(value)
      const parsed = playerDiscountSchema(feeMinor).safeParse({
        type,
        // -1 stands for text that is not a whole number, so the message is the rule's own.
        value: Number.isNaN(typed) ? -1 : type === 'fixed' ? typed * 100 : typed,
      })
      if (parsed.success) return parsed.data
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: parsed.error.issues[0]?.message ?? 'Enter the discount.',
      })
      return z.NEVER
    })

type Schema = ReturnType<typeof playerDiscountFormSchema>
/** What the fields hold while typing. */
export type PlayerDiscountFormInput = z.input<Schema>
/** What onSubmit receives: the discount, or null to remove it. */
export type PlayerDiscountFormValues = z.output<Schema>
