import type { PlayingLevel } from '@rotra/data/player/types'
import { Avatar } from '@rotra/ui/avatar'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { cn } from '@rotra/ui/cn'
import { Icon } from '@rotra/ui/icon'
import { IconButton } from '@rotra/ui/icon-button'
import { levelLabel } from '@rotra/ui/level-pill'
import { Notice } from '@rotra/ui/notice'
import { Skeleton } from '@rotra/ui/skeleton'

/** One person on the first-come waitlist, in the order they joined */
export type WaitlistPanelEntry = {
  /** The waitlist entry's id, passed back through the callbacks */
  id: string
  name: string
  photoUrl?: string
  level: PlayingLevel | null
  /** Formatted time they joined, e.g. "6:12 PM" */
  waitingSinceLabel: string
}

export type WaitlistPanelProps = {
  entries: WaitlistPanelEntry[]
  rosterCount: number
  courtCount: number
  playersPerCourt: number
  /**
   * Reserved slots (D-2026-12-03-01, #1216): the unassigned slots the Queue Master holds back. The
   * header counts them ("· 4 reserved · 0 open"), Fill N open slots counts ordinary open slots only,
   * and with no ordinary slot open the row button reads **Give a reserved slot** (primary) and calls
   * onGiveSlot(id, { useReservedSlot: true }) with no overfill question. Ignored while live.
   */
  reservedSlots?: number
  /** The waitlist is still loading: Skeleton rows in place of the list and the slots line */
  loading?: boolean
  live?: boolean
  isPending?: boolean
  serverError?: string
  onFillOpenSlots: () => void
  /** Give slot / Admit player / Give slot anyway, or Give a reserved slot (`useReservedSlot`) */
  onGiveSlot: (entryId: string, options?: { useReservedSlot: true }) => void
  onRemove: (entryId: string) => void
  onOpenProfile: (entryId: string) => void
  className?: string
}

/**
 * The first-come waitlist shared by preparation and the live Players view: slots used against the
 * budget, Fill N open slots, and one row per waiting player with Give slot and remove. While loading
 * it shows the heading and Skeleton rows.
 */
export function WaitlistPanel({
  entries,
  rosterCount,
  courtCount,
  playersPerCourt,
  reservedSlots = 0,
  loading = false,
  live = false,
  isPending = false,
  serverError,
  onFillOpenSlots,
  onGiveSlot,
  onRemove,
  onOpenProfile,
  className,
}: WaitlistPanelProps) {
  const capacity = courtCount * playersPerCourt
  // D-2026-12-03-01: reserved slots are never open to the waitlist; Give a reserved slot hands one out.
  const reserved = live ? 0 : Math.max(0, reservedSlots)
  const open = Math.max(0, capacity - rosterCount - reserved)
  const fill = Math.min(open, entries.length)
  const giveReserved = !live && open === 0 && reserved > 0
  if (loading)
    return (
      <Card asChild className={cn('flex flex-col gap-3', className)}>
        <section aria-busy aria-label="Loading the waitlist">
          <div>
            <h2 className="text-lg font-bold">Waitlist</h2>
            <Skeleton className="mt-1.5 w-64" />
          </div>
          <div className="flex flex-col divide-y divide-border">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 py-3">
                <Skeleton className="w-6" />
                <Skeleton className="size-10 rounded-full" />
                <span className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="w-36" />
                  <Skeleton className="h-3 w-48" />
                </span>
                <Skeleton className="h-9 w-20 rounded-md" />
              </div>
            ))}
          </div>
        </section>
      </Card>
    )
  return (
    <Card asChild className={cn('flex flex-col gap-3', className)}>
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">
              Waitlist{entries.length ? ` · ${entries.length}` : ''}
            </h2>
            <p className="text-[13px] text-fg2">
              Slots:{' '}
              <b className="text-fg">
                {rosterCount} of {capacity}
              </b>{' '}
              used ({courtCount} court{courtCount === 1 ? '' : 's'} × {playersPerCourt} players)
              {reserved ? ` · ${reserved} reserved` : ''}
              {open ? ` · ${open} open` : reserved ? ' · 0 open' : ' · full'}.{' '}
              {live
                ? 'Admit any chosen waitlisted player, including above the plan. Waitlisted players are not present until admitted.'
                : 'First come, first served.'}
            </p>
          </div>
          {fill ? (
            <Button size="sm" variant="primary" disabled={isPending} onClick={onFillOpenSlots}>
              Fill {fill} open slot{fill > 1 ? 's' : ''}
            </Button>
          ) : null}
        </div>
        {serverError ? <Notice tone="error">{serverError}</Notice> : null}
        {entries.length ? (
          <div className="flex flex-col divide-y divide-border">
            {entries.map((w, i) => (
              <div
                key={w.id}
                className="grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 py-3 sm:flex"
              >
                <span className="font-mono font-bold">#{i + 1}</span>
                <Avatar name={w.name} src={w.photoUrl} onClick={() => onOpenProfile(w.id)} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <b className="font-semibold [overflow-wrap:anywhere]">{w.name}</b>
                  <p className="text-[13px] text-fg2">
                    {levelLabel(w.level)} · waiting since {w.waitingSinceLabel}
                  </p>
                </div>
                <Button
                  size="xs"
                  className="col-start-3 row-start-2 justify-self-start"
                  disabled={isPending}
                  variant={live || open || giveReserved ? 'primary' : 'secondary'}
                  title={live || open || giveReserved ? undefined : 'Over your slot budget'}
                  onClick={() =>
                    giveReserved ? onGiveSlot(w.id, { useReservedSlot: true }) : onGiveSlot(w.id)
                  }
                >
                  {live
                    ? 'Admit player'
                    : open
                      ? 'Give slot'
                      : giveReserved
                        ? 'Give a reserved slot'
                        : 'Give slot anyway'}
                </Button>
                <IconButton
                  size="xs"
                  variant="ghost"
                  className="col-start-4 row-start-1"
                  disabled={isPending}
                  label={`Remove ${w.name} from the waitlist`}
                  onClick={() => onRemove(w.id)}
                >
                  <Icon name="x" />
                </IconButton>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-fg2">
            {live || open || giveReserved
              ? 'Nobody is waiting.'
              : 'Nobody is waiting. Players added from now on join the waitlist.'}
          </p>
        )}
      </section>
    </Card>
  )
}
