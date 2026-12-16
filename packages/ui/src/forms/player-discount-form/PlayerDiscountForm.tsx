'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { formatPeso } from '@rotra/schema/money'
import { DISCOUNT_NO_FEE_ERROR, type PlayerDiscount } from '@rotra/schema/player-discount'
import { Button } from '@rotra/ui/button'
import { SegmentedControl } from '@rotra/ui/segmented-control'
import { TextInput } from '@rotra/ui/text-input'
import { useId, useMemo } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { playerDiscountDefaultValues } from './PlayerDiscountForm.defaultValues'
import {
  type PlayerDiscountFormInput,
  type PlayerDiscountFormValues,
  playerDiscountFormSchema,
} from './PlayerDiscountForm.schema'

export type PlayerDiscountFormProps = {
  /** The session fee per player in centavos; null (or 0) leaves nothing to discount */
  feeMinor: number | null
  /** playerDiscountInputFrom(discount): the saved discount, else None */
  defaultValues?: PlayerDiscountFormInput
  /** Plays free is on: the discount is kept and has no effect */
  playsFree?: boolean
  /**
   * The amount to pay with a discount, from the container (amountDueFor in
   * @rotra/data/session-payment/rules); the form never does payment math itself.
   */
  amountDueWith: (discount: PlayerDiscount) => number
  /** Receives the discount; null removes it (None saves at once) */
  onSubmit: (discount: PlayerDiscountFormValues) => void
  isPending?: boolean
}

/**
 * Q-PAYMENTS · the **Discount** row of the "Payment from <name>" sheet (#1215, D-2026-12-15-03):
 * None / Amount / Percent, one number and the live "₱500 − ₱50 = ₱450 to pay" line. It is its own
 * form, saved apart from the amount received, so giving a discount never records cash.
 */
export function PlayerDiscountForm({
  feeMinor,
  defaultValues = playerDiscountDefaultValues,
  playsFree = false,
  amountDueWith,
  onSubmit,
  isPending = false,
}: PlayerDiscountFormProps) {
  const errorId = useId()
  const schema = useMemo(() => playerDiscountFormSchema(feeMinor), [feeMinor])
  const form = useForm<PlayerDiscountFormInput, unknown, PlayerDiscountFormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  })
  const type = useWatch({ control: form.control, name: 'type' })
  const value = useWatch({ control: form.control, name: 'value' })
  const hasSaved = defaultValues.type !== 'none'
  const noFee = !feeMinor
  const parsed = schema.safeParse({ type, value })
  const preview = parsed.success ? parsed.data : null
  const error = value.trim() && !parsed.success ? parsed.error.issues[0]?.message : undefined

  const pick = (next: string) => {
    form.reset({ type: next as PlayerDiscountFormInput['type'], value: '' })
    // None has nothing to fill in, so it removes a saved discount right away.
    if (next === 'none' && hasSaved) onSubmit(null)
  }

  return (
    <form
      noValidate
      aria-label="Discount"
      className="flex flex-col gap-3 rounded-md border border-border p-3"
      onSubmit={form.handleSubmit((discount) => {
        if (!isPending) onSubmit(discount)
      })}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <b className="text-sm">Discount</b>
        <span className="text-xs text-fg2">
          For this session only. Nobody else sees it, and the other players’ fees stay the same.
          {playsFree ? ' Plays free is on, so it has no effect now.' : ''}
        </span>
      </div>
      <SegmentedControl
        aria-label="Discount"
        className="[&>button]:min-h-11"
        value={type}
        onChange={pick}
        disabled={isPending || (noFee && !hasSaved)}
        options={[
          { value: 'none', label: 'None' },
          { value: 'fixed', label: 'Amount', disabled: noFee },
          { value: 'percent', label: 'Percent', disabled: noFee },
        ]}
      />
      {noFee ? (
        <span className="text-xs text-fg2">{DISCOUNT_NO_FEE_ERROR}</span>
      ) : type !== 'none' ? (
        <>
          <div className="flex max-w-60 items-center gap-2">
            {type === 'fixed' ? <span aria-hidden>₱</span> : null}
            <Controller
              control={form.control}
              name="value"
              render={({ field }) => (
                <TextInput
                  {...field}
                  inputMode="numeric"
                  placeholder="0"
                  aria-label={type === 'fixed' ? 'Discount in pesos' : 'Discount in percent'}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  invalid={!!error}
                  disabled={isPending}
                />
              )}
            />
            {type === 'percent' ? <span aria-hidden>%</span> : null}
          </div>
          {error ? (
            <p id={errorId} role="alert" className="m-0 text-[13px] font-semibold text-error">
              {error}
            </p>
          ) : preview ? (
            <p className="m-0 text-sm text-fg2 tabular-nums">
              {`${formatPeso(feeMinor)} − ${preview.type === 'percent' ? `${preview.value}%` : formatPeso(preview.value)} = `}
              <b className="text-fg">{`${formatPeso(amountDueWith(preview))} to pay`}</b>
            </p>
          ) : null}
          <div>
            <Button type="submit" disabled={isPending || !value.trim() || !parsed.success}>
              Apply discount
            </Button>
          </div>
        </>
      ) : null}
    </form>
  )
}
