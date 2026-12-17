'use client'

import type { WinChance } from '@rotra/data/match/win-chance'
import type { PlayingLevel } from '@rotra/data/player/types'
import { cn } from '@rotra/ui/cn'
import { MatchPlayerCard, type MatchPlayerCardTeam } from '@rotra/ui/match-player-card'
import { SwapSidesArea, type SwapSlot } from '@rotra/ui/swap-sides-area'
import { SwappablePlayer } from '@rotra/ui/swap-sides-area/swappable-player'
import { WinChanceChip } from '@rotra/ui/win-chance-chip'

/** One player on a lineup: the card's facts plus the short name the dialog copy uses. */
export type TeamLineupPlayer = {
  id: string
  name: string
  /** Nickname or first name, for "Mikee and Dexter switched sides" and the Why this lineup card */
  shortName: string
  /** The player's own nickname and the club nickname: either (null counts) shows the name stack on the card */
  nickname?: string | null
  clubNickname?: string | null
  level: PlayingLevel | null
  photoUrl?: string
  /** Counted games so far this session */
  games: number
}

export type MatchLineupTeam = MatchPlayerCardTeam

export type TeamLineupProps = {
  /** null is an empty spot (Suggested match after Clear): "+ Choose player", which calls onPickEmpty */
  teamA: (TeamLineupPlayer | null)[]
  teamB: (TeamLineupPlayer | null)[]
  /** The session's minimum games */
  minimumGames: number
  /** Opens the player's profile; with onOpenProfile it is the card's own tap instead (see below) */
  onSelectPlayer: (playerId: string, team: MatchLineupTeam) => void
  /**
   * Open match dialogs (Playing, Getting ready): each card splits into a picture button that opens
   * the profile (this callback) and a card button with a swap icon that fires onSelectPlayer
   * (Change NAME? or Replace player). Omit it and the whole card is one button.
   */
  onOpenProfile?: (playerId: string, team: MatchLineupTeam) => void
  /**
   * Swap mode: the cards sit in a SwapSidesArea, so a player can be dragged onto someone on the
   * other team or moved across with ← / →. Reports the two slots; the owner changes the lineup.
   */
  onSwap?: (from: SwapSlot, to: SwapSlot) => void
  /**
   * An empty spot was tapped (team and 0-based index): the owner opens the player picker for it.
   * With onSwap, a player can also be dropped onto an empty spot on the other team.
   */
  onPickEmpty?: (team: MatchLineupTeam, index: number) => void
  /** What tapping a player does, for the cards' accessible names; "View profile" by default */
  playerActionLabel?: string
  /** Win chance (D-2026-11-27-02): a chip at the right end of each team's label row; none when missing */
  winChance?: WinChance
  /** Makes the chips buttons that open WinChanceDialog */
  onOpenWinChance?: () => void
  className?: string
}

function Team({
  team,
  players,
  minimumGames,
  onSelectPlayer,
  onOpenProfile,
  onPickEmpty,
  swappable,
  actionLabel,
  winChance,
  onOpenWinChance,
  teamNames,
}: {
  team: MatchLineupTeam
  players: (TeamLineupPlayer | null)[]
  minimumGames: number
  onSelectPlayer: TeamLineupProps['onSelectPlayer']
  onOpenProfile?: TeamLineupProps['onOpenProfile']
  onPickEmpty?: TeamLineupProps['onPickEmpty']
  swappable: boolean
  actionLabel?: string
  winChance?: WinChance
  onOpenWinChance?: () => void
  teamNames?: { a: string; b: string }
}) {
  const label = `Team ${team}`
  return (
    <fieldset aria-label={label} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-[0.04em] text-fg2 uppercase">{label}</span>
        {winChance ? (
          <WinChanceChip
            chance={winChance}
            team={team}
            teamNames={teamNames}
            onOpen={onOpenWinChance}
          />
        ) : null}
      </span>
      {players.map((p, index) => {
        if (!p) {
          // The lineup editor's empty slot (MatchLineupForm): dashed, "+ Choose player".
          const key = `empty-${team}-${index}`
          const empty = (
            <button
              key={key}
              type="button"
              aria-label={`Choose Team ${team} player ${index + 1}`}
              onClick={() => onPickEmpty?.(team, index)}
              className={cn(
                'flex min-h-14 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2.5 rounded-md border border-dashed border-border-strong bg-bg px-2.5 py-2 text-fg2 font-semibold',
                'hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                'touch:min-h-[60px]',
              )}
            >
              + Choose player
            </button>
          )
          return swappable ? (
            <SwappablePlayer key={key} team={team} index={index} empty className="items-center">
              {empty}
            </SwappablePlayer>
          ) : (
            <div key={key} className="flex min-w-0">
              {empty}
            </div>
          )
        }
        const card = (
          <MatchPlayerCard
            key={p.id}
            id={p.id}
            name={p.name}
            nickname={p.nickname}
            clubNickname={p.clubNickname}
            level={p.level}
            photoUrl={p.photoUrl}
            games={p.games}
            minimumGames={minimumGames}
            team={team}
            onClick={() => onSelectPlayer(p.id, team)}
            variant={onOpenProfile ? 'swappable' : 'default'}
            onOpenProfile={onOpenProfile ? () => onOpenProfile(p.id, team) : undefined}
            swappable={swappable}
            actionLabel={actionLabel}
          />
        )
        return swappable ? (
          <SwappablePlayer key={p.id} team={team} index={index}>
            {card}
          </SwappablePlayer>
        ) : (
          <div key={p.id} className="flex min-w-0">
            {card}
          </div>
        )
      })}
    </fieldset>
  )
}

/**
 * The prototype's .qteams with faceTeam(): Team A, VS, Team B, each team a labelled group of
 * MatchPlayerCards. Reused by Suggested match, Start match, Active match and Invalid match. With
 * onSwap the cards are SwappablePlayers inside a SwapSidesArea: drag onto the other team, or ← / →.
 * A null player is an empty spot ("+ Choose player", onPickEmpty); with onPickEmpty and onSwap a
 * player can also be dropped onto an empty spot on the other team.
 */
export function TeamLineup({
  teamA,
  teamB,
  minimumGames,
  onSelectPlayer,
  onOpenProfile,
  onSwap,
  onPickEmpty,
  playerActionLabel,
  winChance,
  onOpenWinChance,
  className,
}: TeamLineupProps) {
  const names = (players: (TeamLineupPlayer | null)[]) =>
    players.flatMap((p) => (p ? [p.shortName] : [])).join(' and ')
  const teamNames = { a: names(teamA), b: names(teamB) }
  const swappable = !!onSwap
  const grid = (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5',
        className,
      )}
    >
      <Team
        team="A"
        players={teamA}
        minimumGames={minimumGames}
        onSelectPlayer={onSelectPlayer}
        onOpenProfile={onOpenProfile}
        onPickEmpty={onPickEmpty}
        swappable={swappable}
        actionLabel={playerActionLabel}
        winChance={winChance}
        onOpenWinChance={onOpenWinChance}
        teamNames={teamNames}
      />
      <span
        data-lineup-vs
        className="text-center text-[11px] font-extrabold tracking-[1px] text-fg3"
      >
        VS
      </span>
      <Team
        team="B"
        players={teamB}
        minimumGames={minimumGames}
        onSelectPlayer={onSelectPlayer}
        onOpenProfile={onOpenProfile}
        onPickEmpty={onPickEmpty}
        swappable={swappable}
        actionLabel={playerActionLabel}
        winChance={winChance}
        onOpenWinChance={onOpenWinChance}
        teamNames={teamNames}
      />
    </div>
  )
  return onSwap ? (
    <SwapSidesArea onSwap={onSwap} allowEmptyTargets={!!onPickEmpty}>
      {grid}
    </SwapSidesArea>
  ) : (
    grid
  )
}
