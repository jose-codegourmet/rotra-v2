'use client'

import { expectedGames } from '@rotra/data/queue-session/queueSession.rules'
import type { QueueSession } from '@rotra/data/queue-session/types'
import {
  OTHER_SESSION_NOTE,
  type OtherSession,
  otherSessionWarning,
} from '@rotra/data/session-roster/oneSession.rules'
import { ConfirmSheet } from '@rotra/ui/confirm-sheet'
import { Notice } from '@rotra/ui/notice'

/** Who the Queue Master was about to add, confirm or give a slot when a warning came up. */
export type OverfillTarget = { name: string }

export type OverfillConfirmProps = {
  /** The add or Give slot anyway waiting on the answer; null keeps the sheet closed */
  target: OverfillTarget | null
  session: Pick<
    QueueSession,
    'scheduledStartAt' | 'scheduledEndAt' | 'allowSingles' | 'allowDoubles'
  > & { courts: unknown[] }
  rosterCount: number
  capacity: number
  /** The roster is at the slot budget: the count and expected games lines. False when only another warning applies */
  rosterFull?: boolean
  /** The player is already in another session at this time (D-2026-11-29-02) */
  otherSession?: OtherSession | null
  /** Why the level is outside the session's restriction, when that applies too (D-2026-11-19-12) */
  levelBlock?: string | null
  /** Cancel: back to the Add player sheet with the choice kept, or just closed for Give slot */
  onCancel: () => void
  /** Add player flows only: the player goes on the waitlist as before */
  onAddToWaitlist?: () => void
  onAddAnyway: () => void
}

/**
 * D-OVERFILL (#735): asked once when the roster is full and the Queue Master adds someone (Add
 * player, Add late player) or gives a slot anyway. “Add NAME anyway?”, the count, and how expected
 * games change for one more player (`expectedGames().low` now and after), then Cancel, Add to
 * waitlist (add flows only) and Add anyway. A player already in another session at this time asks the
 * same question, alone or with the full roster and the level restriction, so one Add anyway covers
 * every line shown (D-2026-11-29-02); the owner sends exactly the flags for those lines.
 */
export function OverfillConfirm({
  target,
  session,
  rosterCount,
  capacity,
  rosterFull = true,
  otherSession = null,
  levelBlock = null,
  onCancel,
  onAddToWaitlist,
  onAddAnyway,
}: OverfillConfirmProps) {
  const now = expectedGames(session, session.courts.length, rosterCount).low
  const after = expectedGames(session, session.courts.length, rosterCount + 1).low
  const name = target?.name ?? ''
  const other = otherSession ? otherSessionWarning(name, otherSession) : null
  const notices = (
    <>
      {rosterFull && other ? (
        <Notice tone="warn" title={other}>
          {OTHER_SESSION_NOTE}
        </Notice>
      ) : null}
      {levelBlock ? <Notice tone="warn">{levelBlock}</Notice> : null}
    </>
  )
  return (
    <ConfirmSheet
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
      title={`Add ${name} anyway?`}
      consequence={
        rosterFull || !other
          ? `The roster is full (${rosterCount}/${capacity}). Add ${name} anyway?`
          : other
      }
      note={
        !rosterFull && other
          ? OTHER_SESSION_NOTE
          : now > after
            ? `Expected games drop from ${now} to ${after}.`
            : `Expected games stay at ${now}.`
      }
      notice={notices}
      backLabel="Cancel"
      onBack={onCancel}
      extraAction={
        onAddToWaitlist ? { label: 'Add to waitlist', onClick: onAddToWaitlist } : undefined
      }
      confirmLabel="Add anyway"
      onConfirm={onAddAnyway}
    />
  )
}
