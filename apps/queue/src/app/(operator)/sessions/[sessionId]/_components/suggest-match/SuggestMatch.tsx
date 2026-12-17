'use client'

import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { beforeStart, plannedRoster } from '@rotra/data/match/before-start'
import {
  activeMatchFor,
  countedGames,
  courtNames,
  queueMasterName,
  waitMinutes,
} from '@rotra/data/match/match.rules'
import { generateMatches, pickerOrder } from '@rotra/data/match/queue.rules'
import type { Match, MatchFormat, MatchLineup } from '@rotra/data/match/types'
import { useAddSuggestedMatch } from '@rotra/data/match/useAddSuggestedMatch'
import { useSessionMatches } from '@rotra/data/match/useSessionMatches'
import { formRating, winChance } from '@rotra/data/match/win-chance'
import type { QueueSession, SessionCourt } from '@rotra/data/queue-session/types'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { levelLabel } from '@rotra/data/session-roster/sessionRoster.rules'
import type { SessionPlayer } from '@rotra/data/session-roster/types'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { type PlayerPickerCandidate, PlayerPickerSheet } from '@rotra/ui/player-picker-sheet'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { ReplacePlayerSheet } from '@rotra/ui/replace-player-sheet'
import { type SuggestedLineup, SuggestedMatchSheet } from '@rotra/ui/suggested-match-sheet'
import { pickerPlayer, type SwapPickerPlayer } from '@rotra/ui/swap-picker-sheet'
import type { SwapSlot } from '@rotra/ui/swap-sides-area'
import type { MatchLineupTeam, TeamLineupPlayer } from '@rotra/ui/team-lineup'
import { toast } from '@rotra/ui/toaster'
import { useRef, useState } from 'react'
import { PlayerProfile } from '@/app/(operator)/sessions/[sessionId]/_components/player-profile/PlayerProfile'
import { useWinChanceDialog } from '@/app/(operator)/sessions/[sessionId]/_components/win-chance/useWinChanceDialog'

export type SuggestMatchProps = {
  sessionId: string
  open: boolean
  /** The console clock, for the rest minutes in the Replace picker */
  now: number
  /** × / Escape / the scrim / ← Back: one level back (the free court sheet) or closed when first */
  onBack: () => void
  /** The suggestion was added: the shell closes the whole stack and shows the Queue tab */
  onAdded: () => void
}

/** The shown lineup by spot: null is an empty spot (after Clear); the format keeps the team sizes */
type Slots = { format: MatchFormat; teamA: (string | null)[]; teamB: (string | null)[] }

type Suggestion = { lineup: Slots | null; reason: string | undefined }

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/** The players of a lineup as a comparable key, ignoring order within teams */
const lineupKey = (m: Slots | null) =>
  m ? `${[...m.teamA].sort().join()}|${[...m.teamB].sort().join()}` : ''

const isFilled = (id: string | null): id is string => id !== null

/** The lineup as a MatchLineup once every spot is filled; null while any spot is empty */
const completeLineup = (m: Slots | null): MatchLineup | null => {
  if (!m) return null
  const teamA = m.teamA.filter(isFilled)
  const teamB = m.teamB.filter(isFilled)
  return teamA.length === m.teamA.length && teamB.length === m.teamB.length
    ? { format: m.format, teamA, teamB }
    : null
}

/**
 * One lineup from the reference heuristic, or why none is possible. Teams are split by the form
 * rating behind Win chance (D-2026-11-27-02).
 */
function suggest(session: QueueSession, roster: SessionPlayer[], matches: Match[]): Suggestion {
  const result = generateMatches(session, roster, matches, 1, Math.random, (p) =>
    formRating(p, roster, matches),
  )
  return result.error
    ? { lineup: null, reason: result.error }
    : { lineup: result.matches[0] ?? null, reason: undefined }
}

/**
 * Q-SUGGEST: SuggestedMatchSheet on one lineup from generateMatches(…, 1). Generate again draws a
 * new one (up to 8 draws until the four change; the faces deal back in) and clears the edited flag;
 * Clear empties every spot (the format stays) and an empty spot opens PlayerPickerSheet (lineup
 * variant) for that spot, the other lineup players taken; both mark it edited, and Add to queue,
 * the win chance chips and the Why this lineup card wait until every spot is filled. Switching two
 * players (drag or ← / →) changes only the shown lineup, toasts "Mikee and Dexter switched sides"
 * and marks it edited; a player dropped onto an empty spot moves there ("Mikee moved to Team B").
 * A player card opens "Replace a player in the suggested match" (ReplacePlayerSheet) on the shown
 * lineup only (empty spots left out): Replace toasts "NAME in for NAME", Swap from match toasts
 * "A and B swapped places", both mark it edited and nothing is written; its ×, Escape, the scrim
 * and Back return here. ← Back (and ×, Escape, the scrim) calls onBack: one
 * level back, or closed when this was the first dialog. Add to queue calls useAddSuggestedMatch
 * (protected when edited) and onAdded closes the whole stack. A player's picture opens the
 * profile with Back to suggestion. The sheet is generated afresh each time it opens.
 */
export function SuggestMatch({ sessionId, open, now, onBack, onAdded }: SuggestMatchProps) {
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const matches = useSessionMatches(sessionId)
  const s = session.data
  if (!open || !s || !roster.data || !matches.data) return null
  return (
    <OpenSuggestMatch
      sessionId={sessionId}
      session={s}
      courts={s.courts}
      roster={roster.data.roster}
      matches={matches.data}
      now={now}
      onBack={onBack}
      onAdded={onAdded}
    />
  )
}

type OpenSuggestMatchProps = Omit<SuggestMatchProps, 'open'> & {
  session: QueueSession
  /** The session's courts, for "Playing · Court N" in the empty spot's picker */
  courts: SessionCourt[]
  roster: SessionPlayer[]
  matches: Match[]
}

/** The open sheet: mounted while open, so its first suggestion is drawn in the state initializer */
function OpenSuggestMatch({
  sessionId,
  session,
  courts,
  roster: confirmed,
  matches,
  now,
  onBack,
  onAdded,
}: OpenSuggestMatchProps) {
  // Before Start every confirmed player can be picked, present or not (#1218).
  const preparing = beforeStart(session)
  const roster = plannedRoster(session, confirmed)
  const addSuggested = useAddSuggestedMatch()
  const winChanceDialog = useWinChanceDialog(roster, matches)
  const [suggestion, setSuggestion] = useState<Suggestion>(() => suggest(session, roster, matches))
  /** Edited: switched sides, replaced, cleared or chose a player, so Add to queue adds it protected */
  const [switched, setSwitched] = useState(false)
  /** The open Replace a player picker: who is coming out, the replacement or the opponent swapped with */
  const [replace, setReplace] = useState<{
    out: string
    in: string | null
    swap: string | null
  } | null>(null)
  /** The empty spot whose player picker is open */
  const [picking, setPicking] = useState<{ team: MatchLineupTeam; index: number } | null>(null)
  /** Counts the Generate again draws: the sheet deals the faces in again when it changes */
  const [dealKey, setDealKey] = useState(0)
  const [profileId, setProfileId] = useState<string | null>(null)
  // One add per attempt: a second tap can land before isPending reaches this render.
  const adding = useRef(false)

  const byId = (id: string) => roster.find((p) => p.id === id)
  const clubPlayers = useClubPlayers()
  /** The face is the saved player's own picture (or character), like the Queue tab */
  const photoOf = (p: SessionPlayer | undefined) => {
    const clubPlayer = p && clubPlayers.data?.players.find((item) => item.id === p.clubPlayerId)
    return clubPlayer
      ? profilePictureSrc(
          clubPlayer.picture,
          clubPlayer.playerId ?? clubPlayer.id,
          clubPlayer.pictureName ?? clubPlayer.fullName,
        )
      : undefined
  }
  const player = (id: string): TeamLineupPlayer => {
    const p = byId(id)
    return {
      id,
      name: p?.nameSnapshot ?? 'Player',
      shortName: p ? queueMasterName(p) : 'Player',
      nickname: p?.nicknameSnapshot ?? null,
      clubNickname: p?.clubNickname ?? null,
      level: p?.level ?? null,
      games: countedGames(id, matches),
      photoUrl: photoOf(p),
    }
  }
  const lineup = suggestion.lineup
  /** The lineup for win chance and Add to queue: only once every spot is filled */
  const complete = completeLineup(lineup)
  const spot = (id: string | null) => (id ? player(id) : null)
  const shown: SuggestedLineup | null = lineup
    ? { format: lineup.format, teamA: lineup.teamA.map(spot), teamB: lineup.teamB.map(spot) }
    : null

  const onGenerateAgain = () => {
    // Up to 8 draws until the four change, as the prototype's reshuffleSuggest does.
    const before = lineupKey(suggestion.lineup)
    let next = suggest(session, roster, matches)
    for (let i = 1; i < 8 && next.lineup && lineupKey(next.lineup) === before; i++)
      next = suggest(session, roster, matches)
    setSuggestion(next)
    setSwitched(false)
    setDealKey((key) => key + 1)
  }

  // Switching sides changes only the shown lineup; the match is protected only once added. A player
  // dropped onto an empty spot on the other team moves there and their old spot empties (the
  // prototype's swapSides: "Mikee moved to Team B").
  const onSwap = (from: SwapSlot, to: SwapSlot) => {
    if (!lineup || from.team === to.team) return
    const teamA = [...lineup.teamA]
    const teamB = [...lineup.teamB]
    const team = (t: MatchLineupTeam) => (t === 'A' ? teamA : teamB)
    const a = team(from.team)[from.index] ?? null
    const b = team(to.team)[to.index] ?? null
    if (!a) return
    team(from.team)[from.index] = b
    team(to.team)[to.index] = a
    setSuggestion({ lineup: { format: lineup.format, teamA, teamB }, reason: undefined })
    setSwitched(true)
    toast(
      b
        ? `${player(a).shortName} and ${player(b).shortName} switched sides`
        : `${player(a).shortName} moved to Team ${to.team}`,
    )
  }

  // Clear keeps the format (and so the team sizes) and empties every spot.
  const onClear = () => {
    if (!lineup) return
    setSuggestion({
      lineup: {
        format: lineup.format,
        teamA: lineup.teamA.map(() => null),
        teamB: lineup.teamB.map(() => null),
      },
      reason: undefined,
    })
    setSwitched(true)
  }

  // A player chosen for an empty spot: the lineup is hand-filled, so it counts as edited.
  const onChoose = (id: string) => {
    if (!lineup || !picking) return
    const teamA = [...lineup.teamA]
    const teamB = [...lineup.teamB]
    if (picking.team === 'A') teamA[picking.index] = id
    else teamB[picking.index] = id
    setSuggestion({ lineup: { format: lineup.format, teamA, teamB }, reason: undefined })
    setSwitched(true)
    setPicking(null)
  }

  const onAdd = () => {
    if (!complete || adding.current || addSuggested.isPending) return
    adding.current = true
    addSuggested.mutate(
      { sessionId, lineup: complete, switched },
      {
        onSuccess: (result) => {
          toast(result.message)
          onAdded()
        },
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => {
          adding.current = false
        },
      },
    )
  }

  const fullName = (id: string) => byId(id)?.nameSnapshot ?? 'Player'
  const replaceTile = (id: string) => {
    const p = byId(id)
    return {
      id,
      name: fullName(id),
      level: p?.level ?? null,
      games: countedGames(id, matches),
      restMinutes: p && !preparing ? waitMinutes(p, matches, session.startedAt, now) : 0,
      statusText: preparing ? (p?.level ? levelLabel(p.level) : 'No level') : undefined,
      shortName: p ? queueMasterName(p) : 'Player',
      nickname: p?.nicknameSnapshot ?? null,
      clubNickname: p?.clubNickname ?? null,
      photoUrl: photoOf(p),
    }
  }
  const inLineup = lineup ? [...lineup.teamA, ...lineup.teamB].filter(isFilled) : []
  const freeToReplace = roster.filter(
    (p) =>
      p.sessionId === session.id &&
      p.present &&
      !inLineup.includes(p.id) &&
      !activeMatchFor(p.id, matches),
  )
  /** Everyone else on tonight's roster for All players: away, on court or playing */
  const replaceOthers = (): SwapPickerPlayer[] =>
    roster
      .filter(
        (p) =>
          p.sessionId === session.id &&
          !inLineup.includes(p.id) &&
          !freeToReplace.some((f) => f.id === p.id),
      )
      .map((p) => {
        const busy = activeMatchFor(p.id, matches)
        return pickerPlayer(
          replaceTile(p.id),
          busy ? (busy.state === 'on_court' ? 'on-court' : 'playing') : 'away',
        )
      })
  // The suggested lineup is edited in place: nothing is written until Add to queue.
  const changeLineup = (swap: (ids: (string | null)[]) => (string | null)[], message: string) => {
    if (!lineup) return
    setSuggestion({
      lineup: { format: lineup.format, teamA: swap(lineup.teamA), teamB: swap(lineup.teamB) },
      reason: undefined,
    })
    setSwitched(true)
    setReplace(null)
    toast(message)
  }
  const onConfirmReplace = () => {
    if (!replace?.in) return
    const { out, in: inn } = replace
    changeLineup(
      (ids) => ids.map((id) => (id === out ? inn : id)),
      `${fullName(inn)} in for ${fullName(out)}`,
    )
  }
  const onSwapFromMatch = (out: string, opponent: string) =>
    changeLineup(
      (ids) => ids.map((id) => (id === out ? opponent : id === opponent ? out : id)),
      `${player(out).shortName} and ${player(opponent).shortName} swapped places`,
    )

  // The empty spot's picker: the roster in picker order, as the lineup editor (MatchLineup) builds it.
  const pickerPlayers = (): PlayerPickerCandidate[] =>
    pickerOrder(
      roster.filter((p) => p.sessionId === session.id),
      matches,
      session.startedAt,
      now,
    ).map((p) => {
      const active = activeMatchFor(p.id, matches)
      return {
        id: p.id,
        name: p.nameSnapshot,
        photoUrl: photoOf(p),
        nickname: p.nicknameSnapshot ?? null,
        clubNickname: p.clubNickname ?? null,
        level: p.level,
        games: countedGames(p.id, matches),
        present: p.present,
        playingOn: active ? courtNames(active, courts) : null,
        gettingReady: active?.state === 'on_court',
        restMinutes: waitMinutes(p, matches, session.startedAt, now),
      }
    })

  const openProfile = (rosterId: string) => {
    const clubPlayerId = byId(rosterId)?.clubPlayerId
    if (clubPlayerId) setProfileId(clubPlayerId)
  }

  return (
    <>
      <SuggestedMatchSheet
        open
        onOpenChange={(next) => {
          if (!next) onBack()
        }}
        lineup={shown}
        winChance={complete ? winChance(complete, roster, matches) : undefined}
        onOpenWinChance={complete ? () => winChanceDialog.open(complete) : undefined}
        reason={suggestion.reason}
        sessionMode={session.sessionMode}
        minimumGames={session.minimumGames}
        onSelectPlayer={openProfile}
        onSwap={onSwap}
        onGenerateAgain={onGenerateAgain}
        onClear={onClear}
        onPickEmpty={(team, index) => setPicking({ team, index })}
        onReplace={(playerId) => setReplace({ out: playerId, in: null, swap: null })}
        onBack={onBack}
        dealKey={dealKey}
        onAdd={onAdd}
        isPending={addSuggested.isPending}
      />
      {lineup && replace ? (
        <ReplacePlayerSheet
          open
          title="Replace a player in the suggested match"
          backLabel="Back to the suggested match"
          note="This only changes the suggested lineup. Nothing is recorded until you add it to the queue."
          inMatch={[
            ...lineup.teamA.filter(isFilled).map((id) => ({
              ...replaceTile(id),
              team: 'A' as const,
              present: byId(id)?.present ?? false,
            })),
            ...lineup.teamB.filter(isFilled).map((id) => ({
              ...replaceTile(id),
              team: 'B' as const,
              present: byId(id)?.present ?? false,
            })),
          ]}
          candidates={freeToReplace.map((p) => replaceTile(p.id))}
          others={replaceOthers()}
          minimumGames={session.minimumGames}
          outId={replace.out}
          inId={replace.in}
          onPickOut={(id) => setReplace({ out: id, in: null, swap: null })}
          onPickIn={(id) => setReplace({ ...replace, in: id, swap: null })}
          onPickSwap={(opponentId) => setReplace({ ...replace, in: null, swap: opponentId })}
          swapId={replace.swap}
          onSwapFromMatch={onSwapFromMatch}
          onBack={() => setReplace(null)}
          onConfirm={onConfirmReplace}
        />
      ) : null}
      {lineup && picking ? (
        <PlayerPickerSheet
          open
          onOpenChange={(next) => {
            if (!next) setPicking(null)
          }}
          team={picking.team}
          slotIndex={picking.index}
          players={pickerPlayers()}
          minimumGames={session.minimumGames}
          currentId={null}
          takenIds={inLineup}
          beforeStart={preparing}
          onChoose={onChoose}
          onBack={() => setPicking(null)}
        />
      ) : null}
      {/* Back to suggestion closes the profile; focus returns to the card that opened it */}
      <PlayerProfile
        clubPlayerId={profileId}
        onClose={() => setProfileId(null)}
        backLabel="suggestion"
        onBack={() => setProfileId(null)}
      />
      {winChanceDialog.dialog}
    </>
  )
}
