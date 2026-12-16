'use client'

import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { amountDueFor, statusForReceived } from '@rotra/data/session-payment/rules'
import { amountlessShareRow, type PaymentShareRow } from '@rotra/data/session-payment/share-rules'
import { useSessionPayments } from '@rotra/data/session-payment/useSessionPayments'
import { useSetPaymentAmount } from '@rotra/data/session-payment/useSetPaymentAmount'
import { useSetPaymentMarks } from '@rotra/data/session-payment/useSetPaymentMarks'
import { useSetPlayerDiscount } from '@rotra/data/session-payment/useSetPlayerDiscount'
import { useSetPlayerFree } from '@rotra/data/session-payment/useSetPlayerFree'
import type { PlayerDiscount } from '@rotra/schema/player-discount'
import { PaymentStatusShareDialog } from '@rotra/session-page/payment-status-share-dialog'
import { PaymentAmountForm } from '@rotra/ui/forms/payment-amount-form'
import { paymentAmountInputFrom } from '@rotra/ui/forms/payment-amount-form/default-values'
import type { PaymentAmountFormValues } from '@rotra/ui/forms/payment-amount-form/schema'
import { playerDiscountInputFrom } from '@rotra/ui/forms/player-discount-form/default-values'
import { type PaymentFilter, PaymentsChecklist } from '@rotra/ui/payments-checklist'
import { Sheet } from '@rotra/ui/sheet'
import { Skeleton } from '@rotra/ui/skeleton'
import { SlotTransferHistory } from '@rotra/ui/slot-transfer-history'
import { toast } from '@rotra/ui/toaster'
import { useRef, useState } from 'react'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'
import { shortDateLabel } from '@/lib/dates'
import { useClubPlayerPictures } from '@/lib/useClubPlayerPictures'
import { PlayerProfile } from '../player-profile/PlayerProfile'

export type PaymentsPanelProps = { sessionId: string; asSheet?: boolean; className?: string }
export function PaymentsPanel({ sessionId, asSheet, className }: PaymentsPanelProps) {
  const payments = useSessionPayments(sessionId)
  const { pictureOf } = useClubPlayerPictures()
  const marks = useSetPaymentMarks(sessionId, {
    onSuccess: (outcome) => toast(outcome.message),
    onError: (error) => toast.error(error.message),
  })
  const amount = useSetPaymentAmount()
  const freeing = useSetPlayerFree()
  const discounting = useSetPlayerDiscount()
  const session = useQueueSession(sessionId)
  const [sharing, setSharing] = useState(false)
  const [filter, setFilter] = useState<PaymentFilter>('all')
  const [profile, setProfile] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  // #1013: the Slot history of a card whose slot came by transfer (read-only)
  const [history, setHistory] = useState<string | null>(null)
  // A second tap can land before isPending re-renders; this keeps it to one request.
  const sending = useRef(false)
  if (payments.isError) return <QueryError query={payments} title="Couldn't load payments." />
  if (payments.isPending) return <Skeleton className="h-60 rounded-lg" />
  if (!payments.data) return null
  const { amountDue } = payments.data
  const editingPlayer = payments.data.players.find((p) => p.clubPlayerId === editing)
  const historyPlayer = payments.data.players.find((p) => p.clubPlayerId === history && p.transfer)

  const closeEditor = () => {
    if (amount.isPending || freeing.isPending || discounting.isPending) return
    setEditing(null)
    amount.reset()
  }
  /**
   * #479: pending switch changes save first (their own toast or error), so the typed amount is the
   * newer intent. A failed amount save keeps the sheet open with the typed amount.
   */
  const saveAmount = async ({ amount: amountMinor }: PaymentAmountFormValues) => {
    if (!editingPlayer || amount.isPending || sending.current) return
    sending.current = true
    try {
      await marks.flush()
    } catch {
      sending.current = false
      return
    }
    amount.mutate(
      { sessionId, clubPlayerId: editingPlayer.clubPlayerId, amountMinor },
      {
        onSettled: () => {
          sending.current = false
        },
        onSuccess: (outcome) => {
          setEditing(null)
          amount.reset()
          toast(outcome.message)
        },
      },
    )
  }

  /**
   * D-2026-11-27-01: Plays free on the open sheet. Pending switch changes save first; turning it on
   * clears the amount received, so the form starts again from the saved state.
   */
  const setFree = async (next: boolean) => {
    if (!editingPlayer || freeing.isPending || sending.current) return
    sending.current = true
    try {
      await marks.flush()
    } catch {
      sending.current = false
      return
    }
    freeing.mutate(
      { sessionId, clubPlayerId: editingPlayer.clubPlayerId, free: next },
      {
        onSettled: () => {
          sending.current = false
        },
        onSuccess: (outcome) => toast(outcome.message),
        onError: (error) => toast.error(error.message),
      },
    )
  }

  /**
   * #1215: the Discount row on the open sheet. It saves apart from the amount received and never
   * changes it; the form starts again from the saved state.
   */
  const setDiscount = async (discount: PlayerDiscount | null) => {
    if (!editingPlayer || discounting.isPending || sending.current) return
    sending.current = true
    try {
      await marks.flush()
    } catch {
      sending.current = false
      return
    }
    discounting.mutate(
      { sessionId, clubPlayerId: editingPlayer.clubPlayerId, discount },
      {
        onSettled: () => {
          sending.current = false
        },
        onSuccess: (outcome) => toast(outcome.message),
        onError: (error) => toast.error(error.message),
      },
    )
  }
  // What the edited player owes today: the fee less their discount (#1215).
  const editingDue = editingPlayer ? editingPlayer.amountDue : null

  return (
    <>
      <PaymentsChecklist
        {...payments.data}
        // The saved player's own picture (or character) when the read carries none (real mode).
        players={payments.data.players.map((p) => ({
          ...p,
          picture: p.picture ?? pictureOf(p.clubPlayerId) ?? null,
        }))}
        className={className}
        saveError={marks.error?.message}
        filter={filter}
        onFilterChange={setFilter}
        onTogglePaid={(clubPlayerId) => {
          const player = payments.data?.players.find((p) => p.clubPlayerId === clubPlayerId)
          if (player) marks.set(clubPlayerId, !player.paid)
        }}
        onMarkAllPaid={marks.markAll}
        onShareStatus={() => setSharing(true)}
        onSelectPlayer={setProfile}
        onEditAmount={(clubPlayerId) => {
          amount.reset()
          setEditing(clubPlayerId)
        }}
        onOpenSlotHistory={setHistory}
        asSheet={asSheet}
      />
      <PaymentStatusShareDialog
        open={sharing}
        onOpenChange={setSharing}
        heading={
          session.data
            ? `${session.data.title} · ${shortDateLabel(session.data.scheduledStartAt)}`
            : 'Session'
        }
        amountDue={amountDue}
        // D-2026-11-27-01: free players owe nothing, so the share leaves them out.
        rows={payments.data.players
          .filter((p) => !p.free)
          .map((p) => {
            const row: PaymentShareRow = {
              name: p.name,
              receivedMinor: p.paid?.amount ?? null,
              // #1013: a transferred slot's waivers lower its balance; they are never collected.
              waivedMinor: p.transfer?.waivedMinor ?? 0,
              viaTransfer: !!p.transfer,
            }
            // #1215: the text goes to the group chat, so a discounted player shows no amounts.
            return p.discount ? amountlessShareRow(row, p.amountDue) : row
          })}
      />
      <Sheet
        open={!!historyPlayer}
        onOpenChange={(next) => {
          if (!next) setHistory(null)
        }}
        title={historyPlayer ? `Slot history · ${historyPlayer.name}` : 'Slot history'}
      >
        {historyPlayer?.transfer ? (
          <SlotTransferHistory
            holderName={historyPlayer.name}
            transfer={historyPlayer.transfer}
            cashMinor={historyPlayer.paid?.amount ?? 0}
            status={historyPlayer.status}
          />
        ) : null}
      </Sheet>
      <Sheet
        open={!!editingPlayer}
        onOpenChange={(next) => {
          if (!next) closeEditor()
        }}
        title={editingPlayer ? `Payment from ${editingPlayer.name}` : 'Payment'}
        hideClose={amount.isPending}
        dismissible={!amount.isPending}
      >
        {editingPlayer ? (
          <PaymentAmountForm
            // Plays free and the discount change the saved amounts, so the form remounts from them.
            key={`${editingPlayer.clubPlayerId}-${editingPlayer.free ? 'free' : 'pays'}-${editingPlayer.discount?.type ?? 'none'}-${editingPlayer.discount?.value ?? 0}`}
            amountDue={editingDue}
            defaultValues={paymentAmountInputFrom(
              editingPlayer.paid?.amount,
              editingPlayer.free ? 0 : editingDue,
            )}
            previewStatus={(received) => statusForReceived(received, editingDue)}
            onSubmit={saveAmount}
            onCancel={closeEditor}
            isPending={amount.isPending || freeing.isPending || discounting.isPending}
            serverError={amount.error?.message}
            free={
              editingPlayer.transfer
                ? undefined
                : {
                    checked: !!editingPlayer.free,
                    hasCash: !!editingPlayer.paid,
                    name: editingPlayer.name,
                    onChange: setFree,
                  }
            }
            discount={
              editingPlayer.transfer
                ? undefined
                : {
                    feeMinor: amountDue,
                    defaultValues: playerDiscountInputFrom(editingPlayer.discount),
                    amountDueWith: (discount) => amountDueFor(amountDue ?? 0, discount),
                    onSubmit: setDiscount,
                  }
            }
          />
        ) : null}
      </Sheet>
      <PlayerProfile
        clubPlayerId={profile}
        onClose={() => setProfile(null)}
        backLabel={asSheet ? 'payments' : undefined}
        onBack={() => setProfile(null)}
      />
    </>
  )
}
