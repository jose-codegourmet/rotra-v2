'use client'

import type { MatchFormat } from '@rotra/data/match/types'
import type { WinChance } from '@rotra/data/match/win-chance'
import type { SessionMode } from '@rotra/data/queue-session/types'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { Chip } from '@rotra/ui/chip'
import { Icon } from '@rotra/ui/icon'
import { Notice } from '@rotra/ui/notice'
import { Sheet } from '@rotra/ui/sheet'
import type { SwapSlot } from '@rotra/ui/swap-sides-area'
import { type MatchLineupTeam, TeamLineup, type TeamLineupPlayer } from '@rotra/ui/team-lineup'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

/**
 * The one lineup the sheet shows, with each player's games so the reason can be explained. A null
 * is an empty spot (after Clear); the format keeps the team sizes.
 */
export type SuggestedLineup = {
  format: MatchFormat
  teamA: (TeamLineupPlayer | null)[]
  teamB: (TeamLineupPlayer | null)[]
}

export type SuggestedMatchSheetProps = {
  open: boolean
  /**
   * Win chance (D-2026-11-27-02): a chip beside each team's label; none when missing or any spot is
   * empty
   */
  winChance?: WinChance
  /** Makes the chips buttons that open WinChanceDialog */
  onOpenWinChance?: () => void
  onOpenChange: (open: boolean) => void
  /** null when no lineup is possible; `reason` then explains why, with only Close */
  lineup: SuggestedLineup | null
  /** Why no lineup could be built (both formats off, too few present) */
  reason?: string
  sessionMode: SessionMode
  /** The session's minimum games */
  minimumGames: number
  /** Opens the player's profile from their picture; its footer is Back to suggestion */
  onSelectPlayer: (playerId: string, team: MatchLineupTeam) => void
  /**
   * Switch the players at the two slots (drag or ← / →); only the shown lineup changes. `to` can be
   * an empty spot on the other team: the player moves there and their old spot empties.
   */
  onSwap: (from: SwapSlot, to: SwapSlot) => void
  /**
   * Generate again: the owner draws a different fair lineup (every spot filled); the sheet deals it
   * in
   */
  onGenerateAgain: () => void
  /**
   * Clear: the owner empties every spot and keeps the format; disabled when every spot is already
   * empty
   */
  onClear: () => void
  /** An empty spot was tapped: the owner opens the player picker for that team and spot */
  onPickEmpty: (team: MatchLineupTeam, index: number) => void
  /** A player card was tapped: opens Replace a player in the suggested match with them chosen */
  onReplace: (playerId: string, team: MatchLineupTeam) => void
  /** ← Back: returns to the dialog this one was opened from */
  onBack: () => void
  /**
   * Changes whenever Generate again draws a new lineup (a counter or id). The faces and VS deal back
   * in with a short staggered flip each time it changes after the first render; reduced motion
   * shows the new lineup without moving.
   */
  dealKey?: number | string
  /**
   * Adds it as Suggested, unprotected unless players were switched; disabled while any spot is
   * empty
   */
  onAdd: () => void
  /** The add is running: Add to queue cannot fire twice */
  isPending?: boolean
}

const FORMAT_LABEL: Record<MatchFormat, string> = {
  singles: 'Singles',
  doubles: 'Doubles',
  fun_1v2: '1v2 fun',
  fun_3v3: '3v3 fun',
  fun_4v4: '4v4 fun',
  fun_5v5: '5v5 fun',
}

const MODE_LABEL: Record<SessionMode, string> = { chill: 'Chill', fair: 'Fair', hard: 'Hard' }

/** "Mikee", "Mikee and Dexter", "Mikee, Dexter and Gab" */
function listNames(names: string[]) {
  return names.length < 3
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** The prototype's shuf-in: each face flips in from above, one after another; VS spins in. */
function dealIn(root: HTMLElement) {
  const cards = root.querySelectorAll<HTMLElement>('[data-player-id]')
  cards.forEach((card, i) => {
    card.animate(
      [
        { opacity: 0, transform: 'translateY(-14px) rotateY(80deg) scale(.85)' },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: 420,
        delay: 40 + i * 60,
        easing: 'cubic-bezier(.2,.9,.3,1.25)',
        fill: 'backwards',
      },
    )
  })
  root.querySelector<HTMLElement>('[data-lineup-vs]')?.animate(
    [
      { opacity: 0, transform: 'rotate(-180deg) scale(.4)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 500, easing: 'ease-out', fill: 'backwards' },
  )
}

/**
 * Q-SUGGEST: one suggested lineup with the format and mode chips, Generate again and Clear, Team A
 * VS Team B (tap a player to replace them; switch sides by dragging or with the arrow keys; tap an
 * empty spot to choose a player), and the Why this lineup card. Footer: ← Back and Add to queue.
 * While any spot is empty there are no win chance chips and no Why this lineup card, and Add to
 * queue is disabled. No win probabilities or fatigue scores. When nothing can be suggested, the
 * reason is shown with Close.
 */
export function SuggestedMatchSheet({
  open,
  winChance,
  onOpenWinChance,
  onOpenChange,
  lineup,
  reason,
  sessionMode,
  minimumGames,
  onSelectPlayer,
  onSwap,
  onGenerateAgain,
  onClear,
  onPickEmpty,
  onReplace,
  onBack,
  dealKey,
  onAdd,
  isPending = false,
}: SuggestedMatchSheetProps) {
  const mode = MODE_LABEL[sessionMode]
  const reduced = !!useReducedMotion()
  const dealRef = useRef<HTMLDivElement>(null)
  const lastDeal = useRef(dealKey)
  useEffect(() => {
    if (lastDeal.current === dealKey) return
    lastDeal.current = dealKey
    if (!reduced && dealRef.current && typeof dealRef.current.animate === 'function')
      dealIn(dealRef.current)
  }, [dealKey, reduced])
  if (!lineup) {
    return (
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Suggested match"
        footer={<Button onClick={() => onOpenChange(false)}>Close</Button>}
      >
        <Notice tone="warn">{reason ?? 'No valid match right now.'}</Notice>
      </Sheet>
    )
  }
  const slots = [...lineup.teamA, ...lineup.teamB]
  const filled = slots.filter((p): p is TeamLineupPlayer => p !== null)
  const complete = filled.length === slots.length
  const below = filled.filter((p) => p.games < minimumGames)
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!isPending) onOpenChange(next)
      }}
      title="Suggested match"
      dismissible={!isPending}
      footer={
        <>
          <Button disabled={isPending} onClick={onBack}>
            <Icon name="back" />
            Back
          </Button>
          <Button variant="primary" loading={isPending} disabled={!complete} onClick={onAdd}>
            Add to queue
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone="solid">{FORMAT_LABEL[lineup.format]}</Chip>
          <Chip>{mode} mode</Chip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={isPending} onClick={onGenerateAgain}>
            <Icon name="swap" />
            Generate again
          </Button>
          <Button size="sm" disabled={isPending || filled.length === 0} onClick={onClear}>
            <Icon name="x" />
            Clear
          </Button>
        </div>
      </div>
      <div ref={dealRef}>
        <TeamLineup
          winChance={complete ? winChance : undefined}
          onOpenWinChance={complete ? onOpenWinChance : undefined}
          teamA={lineup.teamA}
          teamB={lineup.teamB}
          minimumGames={minimumGames}
          onSelectPlayer={onReplace}
          onOpenProfile={onSelectPlayer}
          playerActionLabel="Replace"
          onSwap={onSwap}
          onPickEmpty={onPickEmpty}
        />
      </div>
      <p className="m-0 text-[13px] text-fg2">
        {complete
          ? 'Tap a player to replace them. Drag a player onto someone on the other team to switch sides.'
          : 'Tap an empty spot to choose a player.'}
      </p>
      {complete ? (
        <Card className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-[0.5px] text-fg2 uppercase">
            Why this lineup
          </span>
          <p className="m-0 text-[13px]">
            {below.length
              ? `${listNames(below.map((p) => p.shortName))} ${below.length > 1 ? 'are' : 'is'} below the minimum (${below
                  .map((p) => `${p.shortName} ${p.games}/${minimumGames}`)
                  .join(', ')}).`
              : 'Everyone here has met the minimum; they have the fewest games among present players.'}
          </p>
          <p className="m-0 text-[13px] text-fg2">
            Teams are split by win chance to suit {mode} mode.
          </p>
        </Card>
      ) : null}
    </Sheet>
  )
}
