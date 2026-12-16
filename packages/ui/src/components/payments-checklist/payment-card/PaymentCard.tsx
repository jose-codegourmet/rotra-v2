'use client'

import type { PaymentStatus } from '@rotra/data/session-payment/rules'
import type { SlotPaymentTransfer } from '@rotra/data/slot-transfer/slotTransfer.types'
import { formatPeso } from '@rotra/schema/money'
import { type PlayerDiscount, playerDiscountLabel } from '@rotra/schema/player-discount'
import { Avatar } from '@rotra/ui/avatar'
import { Chip } from '@rotra/ui/chip'
import { cn } from '@rotra/ui/cn'
import {
  PaymentStatusChip,
  paymentStatusLabel,
} from '@rotra/ui/payments-checklist/payment-status-chip'
import { Switch } from '@rotra/ui/switch'

export type PaymentPlayer = {
  clubPlayerId: string
  name: string
  picture?: string | null
  /** The recorded payment: cash received (centavos, own plus any carried by a transfer) and when */
  paid?: { amount: number; at: number }
  /** Amount received (and any waiver) against today's amount due (#479, #1013) */
  status: PaymentStatus
  /**
   * The slot came by approved slot transfer (#1013): Paid in Full through its history, so the
   * switch is locked and the card body opens the Slot history instead of the amount editor.
   */
  transfer?: SlotPaymentTransfer
  /**
   * Plays free (D-2026-11-27-01): owes nothing and is not counted in the break-even share. The card
   * is dashed with a Free chip and no paid switch; the body still opens the amount editor.
   */
  free?: boolean
  /** The Queue Master's discount (#1215): a neutral "₱50 off" / "20% off" chip. Queue Master only. */
  discount?: PlayerDiscount | null
  /** This player's own amount due with the discount; the session's when missing */
  amountDue?: number | null
}
export type PaymentCardProps = {
  player: PaymentPlayer
  /** The session fee per player; struck through beside a discounted player's own amount due */
  amountDue: number | null
  onTogglePaid: () => void
  onSelectPlayer: () => void
  /** Opens "Payment from <name>" to record the amount received (#479) */
  onEditAmount: () => void
  /** Opens the Slot history of a slot that came by transfer (#1013) */
  onOpenHistory?: () => void
  disabled?: boolean
}

const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString('en-PH', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Manila',
  })

/**
 * One roster player on the Payments list. The picture opens the profile and the switch is the quick
 * paid toggle; the card body below them is a separate button that opens the amount editor, so a
 * switch tap never opens it. A slot that came by transfer (#1013) is locked: the switch is
 * disabled and the body opens the Slot history (who paid, what was waived) instead.
 */
export function PaymentCard({
  player,
  amountDue,
  onTogglePaid,
  onSelectPlayer,
  onEditAmount,
  onOpenHistory,
  disabled,
}: PaymentCardProps) {
  const free = !!player.free
  const covered = !free && (player.status.kind === 'paid' || player.status.kind === 'reimburse')
  const transfer = player.transfer
  // Free wins over a discount, which is kept but has no effect (#1215).
  const discount = free ? null : player.discount
  const due = discount && player.amountDue !== undefined ? player.amountDue : amountDue
  const discountName = discount ? `, ${playerDiscountLabel(discount)}` : ''
  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-surface p-3 shadow-card',
        covered && 'border-accent bg-accent-subtle',
        !free && player.status.kind === 'partial' && 'border-warn',
        free && 'border-dashed bg-transparent shadow-none',
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <Avatar
          size={44}
          name={player.name}
          src={player.picture ?? undefined}
          onClick={onSelectPlayer}
          className={covered ? 'ring-2 ring-accent' : free ? 'opacity-75' : undefined}
        />
        {free ? null : (
          <Switch
            aria-label={
              transfer ? `${player.name} paid through a slot transfer` : `${player.name} paid`
            }
            checked={!!player.paid}
            tone={player.status.kind === 'partial' ? 'warn' : 'accent'}
            onChange={onTogglePaid}
            disabled={disabled || !!transfer}
          />
        )}
      </div>
      <button
        type="button"
        aria-label={
          transfer
            ? `Slot history for ${player.name}: ${paymentStatusLabel(player.status)}${discountName}`
            : `Payment from ${player.name}: ${free ? 'Free' : paymentStatusLabel(player.status)}${discountName}`
        }
        aria-haspopup={transfer ? 'dialog' : undefined}
        disabled={disabled}
        onClick={transfer ? onOpenHistory : onEditAmount}
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-1 rounded-sm border-0 bg-transparent p-0 text-left text-fg disabled:cursor-not-allowed"
      >
        <b className={cn('break-words text-sm', free && 'opacity-75')}>{player.name}</b>
        {free ? (
          <Chip tone="solid">Free</Chip>
        ) : discount ? (
          <span className="flex flex-wrap gap-1">
            <PaymentStatusChip status={player.status} />
            <Chip>{playerDiscountLabel(discount)}</Chip>
          </span>
        ) : (
          <PaymentStatusChip status={player.status} />
        )}
        {free ? (
          <span className="text-xs text-fg2">Not counted in the split</span>
        ) : transfer ? (
          <>
            <span className={cn('text-xs text-fg2', covered && 'font-semibold text-accent')}>
              {`${formatPeso(player.paid?.amount ?? 0)} received · via transfer`}
            </span>
            {transfer.waivedMinor ? (
              <span className="text-xs text-fg2">{`${formatPeso(transfer.waivedMinor)} waived`}</span>
            ) : null}
          </>
        ) : player.paid ? (
          <span className={cn('text-xs text-fg2', covered && 'font-semibold text-accent')}>
            {`${formatPeso(player.paid.amount)} received · ${timeOf(player.paid.at)}`}
          </span>
        ) : amountDue !== null && due !== null ? (
          <span className="text-xs text-fg2">
            {discount ? (
              <>
                <s>{formatPeso(amountDue)}</s>{' '}
              </>
            ) : null}
            {`${formatPeso(due)} due`}
          </span>
        ) : null}
      </button>
    </article>
  )
}
