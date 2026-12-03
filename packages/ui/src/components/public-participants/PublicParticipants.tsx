import type { PublicSessionParticipant } from '@rotra/data/public-session/types'
import { Button } from '@rotra/ui/button'
import { cn } from '@rotra/ui/cn'
import { Icon } from '@rotra/ui/icon'
import { PublicHosts } from '@rotra/ui/public-hosts'
import { PublicParticipantTile, PublicPlaceholderTile } from '@rotra/ui/public-participant-tile'
import type { SkillDistributionCounts } from '@rotra/ui/skill-distribution-bar'

export type PublicParticipant = Omit<PublicSessionParticipant, 'skillGroup' | 'levelLabel'> & {
  id: string
  /** Optional during migration of the public page/preview to the new public read. */
  skillGroup?: PublicSessionParticipant['skillGroup']
  levelLabel?: string | null
  /** @deprecated Public tiles no longer show a profile label. */
  hasProfile?: boolean
  /** Registered players only, shown under the name when the viewer is signed in (masked false). */
  nickname?: string | null
  /** True for guests, unclaimed profiles and every visitor view; no nickname, no link. Defaults true. */
  masked?: boolean
  /** The signed-in viewer's own tile: You pill and accent ring. */
  isViewer?: boolean
  /**
   * Player app `/player/find/<RTR>` URL, set only for registered players seen by a signed-in viewer:
   * the profile card's Open ROTRA profile. Tiles no longer link (#731).
   */
  href?: string | null
}

export type PublicWaitlistEntry = PublicParticipant

export type PublicParticipantsProps = {
  /**
   * The session's Hosts (#1006), shown in a compact section above Players and Waitlisted. A host who
   * plays is also in `participants`; hosts never change `participantCount` or `openSlots`. Missing or
   * empty hides the section.
   */
  hosts?: PublicParticipant[]
  /** Public-safe masked names and levels, in roster order. */
  participants: PublicParticipant[]
  /** In admission order; never capped. */
  waitlist?: PublicWaitlistEntry[]
  /** Unfilled ordinary slots from the public read, shown as Open placeholders until finished. */
  openSlots?: number
  /**
   * Reserved slots (D-2026-12-03-01, #1216): one Reserved tile (lock glyph) per slot the Queue Master
   * holds back, after the Open tiles and under the same visitor cap; none once finished.
   */
  reservedSlots?: number
  /** Finished sessions show no placeholders or Request to join button. */
  finished?: boolean
  /** Any signed-in viewer: lifts the three-row cap and the 12-tile cap. Visitors stay capped. */
  uncapped?: boolean
  /** @deprecated Use uncapped. Treated the same. */
  fullRoster?: boolean
  participantCount?: number
  acceptJoinRequests?: boolean
  /** Opens the Request to join sheet; a request never grants a slot or reveals more players. */
  onRequestToJoin?: () => void
  /**
   * Signed-in viewers (#731): every tile whose entry says which card it opens (`profile`) becomes a
   * button calling this, and the hint “Tap a player to see their profile and stats.” shows above
   * the grid. Visitors pass nothing and keep plain tiles.
   */
  onOpenParticipant?: (participant: PublicParticipant) => void
  /** Sending needs internet; disable the join prompt while offline. */
  disabled?: boolean
  /** @deprecated Skill mix now belongs to the Want to play? card. Ignored here. */
  skillMix?: SkillDistributionCounts
  className?: string
}

const gridClass = 'm-0 grid list-none grid-cols-3 gap-x-[18px] gap-y-7 p-0 min-[641px]:grid-cols-4'

/** Public participants: tiles, up to three rows for visitors (uncapped when signed in), then the waitlist. */
export function PublicParticipants({
  hosts = [],
  participants,
  waitlist = [],
  openSlots = 0,
  reservedSlots = 0,
  finished = false,
  uncapped,
  fullRoster = false,
  participantCount = participants.length,
  acceptJoinRequests = true,
  onRequestToJoin,
  onOpenParticipant,
  disabled = false,
  className,
}: PublicParticipantsProps) {
  const openerFor = (p: PublicParticipant) =>
    onOpenParticipant && p.profile ? () => onOpenParticipant(p) : undefined
  const showHint = !!onOpenParticipant && participants.some((p) => p.profile)
  const isUncapped = uncapped ?? fullRoster
  // Never mount roster entries past the wider cap. CSS removes entries 10–12 on phones from
  // both layout and the accessibility tree, with no viewport hook or hydration shift.
  const visibleParticipants = isUncapped ? participants : participants.slice(0, 12)
  // Open tiles first, then Reserved tiles (D-2026-12-03-01); visitors see at most 12 tiles in all.
  const room = isUncapped ? Number.POSITIVE_INFINITY : Math.max(0, 12 - visibleParticipants.length)
  const openCount = finished ? 0 : Math.min(Math.max(0, Math.trunc(openSlots)), room)
  const reservedCount = finished
    ? 0
    : Math.min(Math.max(0, Math.trunc(reservedSlots)), room - openCount)
  const placeholderCount = openCount + reservedCount
  const showJoinPrompt = !isUncapped && participantCount > 9

  return (
    <section aria-label="Participants" className={cn('flex min-w-0 flex-col gap-3', className)}>
      <PublicHosts hosts={hosts} onOpenHost={onOpenParticipant} />
      {showHint ? (
        <p className="m-0 text-[13px] text-fg2">Tap a player to see their profile and stats.</p>
      ) : null}
      {participants.length || placeholderCount ? (
        <div className="relative">
          <ul className={cn(gridClass, !isUncapped && 'max-[640px]:[&>li:nth-child(n+10)]:hidden')}>
            {visibleParticipants.map((p) => (
              <li key={p.id} className="min-w-0">
                <PublicParticipantTile
                  name={p.name}
                  nickname={p.nickname}
                  pictureUrl={p.pictureUrl}
                  skillGroup={p.skillGroup}
                  levelLabel={p.levelLabel}
                  masked={p.masked ?? true}
                  isViewer={p.isViewer}
                  onOpen={openerFor(p)}
                />
              </li>
            ))}
            {Array.from({ length: openCount }, (_, i) => (
              <li key={`open-${i}`} aria-hidden="true" className="min-w-0">
                <PublicPlaceholderTile kind="open" />
              </li>
            ))}
            {Array.from({ length: reservedCount }, (_, i) => (
              <li key={`reserved-${i}`} aria-hidden="true" className="min-w-0">
                <PublicPlaceholderTile kind="reserved" />
              </li>
            ))}
          </ul>
          {showJoinPrompt ? (
            <div
              className={cn(
                'absolute inset-x-0 bottom-0 flex h-[170px] flex-col items-center justify-end gap-2 bg-[linear-gradient(to_bottom,transparent,var(--bg)_70%)] pb-1.5 text-fg',
                participantCount <= 12 && 'min-[641px]:hidden',
              )}
            >
              <span className="text-[13px] text-fg2">{participantCount} players are in</span>
              {!finished && acceptJoinRequests ? (
                <span className="text-center text-xs text-fg2">
                  Full roster is for confirmed participants.
                </span>
              ) : null}
              {!finished && acceptJoinRequests ? (
                <Button
                  variant="primary"
                  onClick={onRequestToJoin}
                  disabled={disabled || !onRequestToJoin}
                  className="min-h-12 max-w-full rounded-full px-[22px] text-[15px] font-extrabold shadow-[0_6px_20px_color-mix(in_srgb,var(--accent)_35%,transparent)] touch:px-[22px] touch:text-[15px]"
                >
                  <Icon name="lock" size={16} className="shrink-0" />
                  Join to see the full roster
                </Button>
              ) : (
                <span className="text-center font-bold">
                  Full roster is for confirmed participants.
                </span>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-surface px-3 py-6 text-center text-sm text-fg2 shadow-card">
          Players have not been added yet.
        </div>
      )}
      {waitlist.length ? (
        <>
          <h3>Waitlist · {waitlist.length}</h3>
          <ol className={gridClass}>
            {waitlist.map((w, i) => (
              <li key={w.id} className="min-w-0">
                <PublicParticipantTile
                  name={w.name}
                  nickname={w.nickname}
                  pictureUrl={w.pictureUrl}
                  skillGroup={w.skillGroup}
                  levelLabel={w.levelLabel}
                  masked={w.masked ?? true}
                  isViewer={w.isViewer}
                  onOpen={openerFor(w)}
                  waitlistPosition={i + 1}
                />
              </li>
            ))}
          </ol>
          <p className="m-0 text-[13px] text-fg2">
            Waitlisted players get a slot if one opens, in this order. Ask the Queue Master.
          </p>
        </>
      ) : null}
    </section>
  )
}
