'use client'

import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { beforeStart, plannedRoster } from '@rotra/data/match/before-start'
import {
  activeMatchFor,
  countedGames,
  courtNames,
  waitMinutes,
} from '@rotra/data/match/match.rules'
import { pickerOrder } from '@rotra/data/match/queue.rules'
import type { MatchLineup as Lineup, Match } from '@rotra/data/match/types'
import { useAddMatch } from '@rotra/data/match/useAddMatch'
import { useSessionMatches } from '@rotra/data/match/useSessionMatches'
import { useUpdateMatchLineup } from '@rotra/data/match/useUpdateMatchLineup'
import { winChance } from '@rotra/data/match/win-chance'
import { MockError } from '@rotra/data/mock/errors'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { MatchLineupForm } from '@rotra/ui/forms/match-lineup-form'
import type { MatchLineupFormValues } from '@rotra/ui/forms/match-lineup-form/schema'
import type { PlayerPickerCandidate } from '@rotra/ui/player-picker-sheet'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { toast } from '@rotra/ui/toaster'
import { useRef, useState } from 'react'
import { useWinChanceDialog } from '@/app/(operator)/sessions/[sessionId]/_components/win-chance/useWinChanceDialog'

/** What opened the sheet: Add match (optionally pre-filled by Edit then add) or Edit on a waiting match */
export type MatchLineupRequest =
  | { mode: 'add'; lineup?: Lineup }
  | { mode: 'edit'; matchId: string }

export type MatchLineupProps = {
  sessionId: string
  /** The console clock: rest minutes in the picker are measured against it */
  now: number
  /** The open request; null keeps the sheet closed */
  request: MatchLineupRequest | null
  onClose: () => void
  /** The add or save succeeded: the shell switches the console to the Queue tab */
  onSaved: () => void
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/** A save that could not be made durable on this device ("Changes could not be saved") or offline */
const isSaveFailure = (error: unknown) =>
  error instanceof MockError && (error.kind === 'retryable' || error.kind === 'offline')

/**
 * Q-MANUAL and Q-PICK-PLAYER: MatchLineupForm (with its slot picker) on useAddMatch for Add match
 * ("Match added to the queue") and useUpdateMatchLineup for Edit lineup ("Lineup saved · protected
 * from regeneration"). The picker candidates come from the roster in pickerOrder (off-court first,
 * present first, fewest games, longest rest) with games, court and rest minutes from the match
 * rules; the enabled formats follow the session, so Singles never appears while it is off. Edit then
 * add from a suggestion arrives as an add request with the lineup pre-filled, and saving it makes
 * the match manual and protected. A save failure is an error toast with the sheet kept as it was;
 * any other refusal shows inside the sheet.
 */
export function MatchLineup({ sessionId, now, request, onClose, onSaved }: MatchLineupProps) {
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const matches = useSessionMatches(sessionId)
  const clubPlayers = useClubPlayers()
  const addMatch = useAddMatch()
  const updateLineup = useUpdateMatchLineup()
  const winChanceDialog = useWinChanceDialog(roster.data?.roster, matches.data)
  const [serverError, setServerError] = useState<string | undefined>()
  // One save per attempt: a second tap can land before isPending reaches this render.
  const saving = useRef(false)

  const s = session.data
  if (!request || !s || !roster.data || !matches.data) return null

  const all = matches.data
  const editing =
    request.mode === 'edit'
      ? all.find((m) => m.id === request.matchId && m.state === 'waiting')
      : undefined
  // The match being edited is no longer waiting (started or removed elsewhere): nothing to edit.
  if (request.mode === 'edit' && !editing) return null

  const lineup: Lineup | undefined = editing
    ? { format: editing.format, teamA: editing.teamA, teamB: editing.teamB }
    : request.mode === 'add'
      ? request.lineup
      : undefined

  // The lineup as filled now (the form passes only complete lineups). The win chance math ignores
  // the format; the edited match's state is passed so its own signals are read the same way.
  const lineupOf = (l: {
    teamA: string[]
    teamB: string[]
  }): Lineup & { state?: Match['state'] } => ({
    format: lineup?.format ?? 'doubles',
    teamA: l.teamA,
    teamB: l.teamB,
    state: editing?.state,
  })

  // The club player's profile picture, the same source the console cards use
  const photoOf = (clubPlayerId: string) => {
    const clubPlayer = clubPlayers.data?.players.find((item) => item.id === clubPlayerId)
    return clubPlayer
      ? profilePictureSrc(
          clubPlayer.picture,
          clubPlayer.playerId ?? clubPlayer.id,
          clubPlayer.pictureName ?? clubPlayer.fullName,
        )
      : undefined
  }

  const players: PlayerPickerCandidate[] = pickerOrder(
    // Before Start every confirmed player can be picked, present or not (#1218).
    plannedRoster(s, roster.data.roster),
    all,
    s.startedAt,
    now,
  ).map((p) => {
    const active = activeMatchFor(p.id, all)
    return {
      id: p.id,
      name: p.nameSnapshot,
      photoUrl: photoOf(p.clubPlayerId),
      // The name stack (D-2026-11-26-09): club nickname, the account nickname, then the full name.
      nickname: p.nicknameSnapshot ?? null,
      clubNickname: p.clubNickname ?? null,
      level: p.level,
      games: countedGames(p.id, all),
      present: p.present,
      playingOn: active ? courtNames(active, s.courts) : null,
      gettingReady: active?.state === 'on_court',
      restMinutes: waitMinutes(p, all, s.startedAt, now),
    }
  })

  const close = () => {
    setServerError(undefined)
    onClose()
  }

  const onSubmit = (values: MatchLineupFormValues) => {
    if (saving.current || addMatch.isPending || updateLineup.isPending) return
    saving.current = true
    setServerError(undefined)
    const handlers = {
      onSuccess: (result: { message: string }) => {
        toast(result.message)
        close()
        onSaved()
      },
      onError: (error: unknown) => {
        if (isSaveFailure(error)) toast.error(errorMessage(error))
        else setServerError(errorMessage(error))
      },
      onSettled: () => {
        saving.current = false
      },
    }
    if (editing) updateLineup.mutate({ sessionId, matchId: editing.id, lineup: values }, handlers)
    else addMatch.mutate({ sessionId, ...values }, handlers)
  }

  return (
    // Remounted per request so the format and slots start from that request, never a previous one
    <>
      <MatchLineupForm
        key={editing ? `edit:${editing.id}` : 'add'}
        open
        onOpenChange={(open) => {
          if (!open) close()
        }}
        mode={editing ? 'edit' : 'add'}
        enabledFormats={{ singles: s.allowSingles, doubles: s.allowDoubles }}
        players={players}
        minimumGames={s.minimumGames}
        lineup={lineup}
        onSubmit={onSubmit}
        isPending={addMatch.isPending || updateLineup.isPending}
        serverError={serverError}
        beforeStart={beforeStart(s)}
        onCancel={close}
        winChanceOf={(l) => winChance(lineupOf(l), roster.data.roster, all)}
        onOpenWinChance={(l) => winChanceDialog.open(lineupOf(l))}
      />
      {winChanceDialog.dialog}
    </>
  )
}
