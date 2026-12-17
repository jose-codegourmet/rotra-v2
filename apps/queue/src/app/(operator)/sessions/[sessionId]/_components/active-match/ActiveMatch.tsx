'use client'

import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import {
  activeMatchFor,
  allPlayers,
  countedGames,
  courtNames,
  courtsNeeded,
  FORMAT_LABELS,
  freeCourts,
  queueMasterName,
  substitutionCandidates,
  waitMinutes,
} from '@rotra/data/match/match.rules'
import { isAlmostDone, matchCourtStatus } from '@rotra/data/match/plan-ahead-rules'
import type { Match } from '@rotra/data/match/types'
import { useCompleteMatch } from '@rotra/data/match/useCompleteMatch'
import { useInvalidateMatch } from '@rotra/data/match/useInvalidateMatch'
import { useMoveCourt } from '@rotra/data/match/useMoveCourt'
import { usePauseMatch } from '@rotra/data/match/usePauseMatch'
import { useReplacePlayer } from '@rotra/data/match/useReplacePlayer'
import { useSessionMatches } from '@rotra/data/match/useSessionMatches'
import { useSetAlmostDone } from '@rotra/data/match/useSetAlmostDone'
import { useSubstitutePlayer } from '@rotra/data/match/useSubstitutePlayer'
import { useSwapFromMatch } from '@rotra/data/match/useSwapFromMatch'
import { useSwapPlayers } from '@rotra/data/match/useSwapPlayers'
import { winChance } from '@rotra/data/match/win-chance'
import { MockError } from '@rotra/data/mock/errors'
import {
  type QueueSession,
  type SessionCourt,
  sessionScoring,
} from '@rotra/data/queue-session/types'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { playingElsewhereText } from '@rotra/data/session-roster/otherSessionCheck'
import type { SessionPlayer } from '@rotra/data/session-roster/types'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { SCORING } from '@rotra/schema/scoring'
import { ActiveMatchSheet } from '@rotra/ui/active-match-sheet'
import { ConfirmResultSheet } from '@rotra/ui/confirm-result-sheet'
import { MatchResultForm } from '@rotra/ui/forms/match-result-form'
import { matchResultInputOf } from '@rotra/ui/forms/match-result-form/default-values'
import type {
  MatchResultFormInput,
  MatchResultFormValues,
} from '@rotra/ui/forms/match-result-form/schema'
import { InvalidMatchSheet } from '@rotra/ui/invalid-match-sheet'
import { MoveMatchSheet } from '@rotra/ui/move-match-sheet'
import { PlayerActionSheet } from '@rotra/ui/player-action-sheet'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { ReplacePlayerSheet } from '@rotra/ui/replace-player-sheet'
import {
  type SubstitutionCredit,
  type SubstitutionPlayer,
  SubstitutionSheet,
} from '@rotra/ui/substitution-sheet'
import { pickerPlayer, type SwapPickerPlayer } from '@rotra/ui/swap-picker-sheet'
import type { TeamLineupPlayer } from '@rotra/ui/team-lineup'
import { toast } from '@rotra/ui/toaster'
import { useEffect, useRef, useState } from 'react'
import {
  NextMatch,
  type NextMatchRequest,
} from '@/app/(operator)/sessions/[sessionId]/_components/next-match/NextMatch'
import { PlayerProfile } from '@/app/(operator)/sessions/[sessionId]/_components/player-profile/PlayerProfile'
import { useWinChanceDialog } from '@/app/(operator)/sessions/[sessionId]/_components/win-chance/useWinChanceDialog'

export type ActiveMatchProps = {
  sessionId: string
  /** The console clock: "M min in" and the replacement tiles' rest minutes are measured against it */
  now: number
  /** The active match to open (Open match on an in-game court card); null keeps the sheet closed */
  matchId: string | null
  /**
   * Open straight on Move match (the court card's ⋯ menu "Move to a free court", or a two-court match
   * dropped on one court, which arrives preselected). Back closes everything instead of returning to
   * the active sheet.
   */
  moveFirst?: { courtId?: string } | null
  /** Open straight on the Match done result step (Match done on a Playing court card); Back returns to the match */
  resultFirst?: boolean
  onClose: () => void
}

/** Where the one sheet is: the active match, the two result steps, the two substitution steps, or the invalid dialog */
type Step =
  | { kind: 'active' }
  | { kind: 'result'; input: Partial<MatchResultFormInput> }
  | { kind: 'review'; values: MatchResultFormValues; operationId: string }
  | { kind: 'substitute'; outId: string | null; inId: string | null; creditTo: SubstitutionCredit }
  | {
      kind: 'confirm-sub'
      outId: string
      inId: string
      creditTo: SubstitutionCredit
      operationId: string
    }
  | { kind: 'invalid'; operationId: string }
  /** A player was tapped: "Change NAME?" (Substitute or Replace) */
  | { kind: 'player'; playerId: string }
  /** Replace during play: fixes a mistake; one operation per pair of players */
  | {
      kind: 'replace'
      outId: string | null
      inId: string | null
      /** The opponent picked under Swap from match; null for none */
      swapId: string | null
      operationId: string
    }
  /** Move to a free court: the match keeps playing, same start time; one operation per set of courts */
  | { kind: 'move'; courtIds: string[]; operationId: string }

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/** The commit could not be made durable on this device ("Changes could not be saved") or offline without a copy */
const isSaveFailure = (error: unknown) =>
  error instanceof MockError && (error.kind === 'retryable' || error.kind === 'offline')

/** The recheck at confirmation found a change (player gone, match already decided): refetch so the sheet shows it */
const isRecheckFailure = (error: unknown) => error instanceof MockError && error.kind === 'conflict'

/** One confirmation ID per review: a retry after a timeout replays the same operation, never a competing outcome */
const newOperationId = () => crypto.randomUUID()

/**
 * Q-ACTIVE-MATCH and its three paths, one sheet whose step lives here. Match done: MatchResultForm
 * (Q-MATCH-DONE) → ConfirmResultSheet (D-WINNER) → useCompleteMatch, then the sheet closes with
 * "Team A wins match N · Court X free". Mark invalid: InvalidMatchSheet (D-INVALID-MATCH) →
 * useInvalidateMatch, "Match N marked invalid · Court X free"; Keep playing returns to the active
 * sheet. Substitute player: SubstitutionSheet pick → Confirm substitution (D-SUBSTITUTE) →
 * useSubstitutePlayer, then back to the active sheet with "Nathan in for Raymark" and the substitution
 * line. Back returns to the previous step with what was entered; closing at any step before a
 * confirmation changes nothing and the court stays in use. A failed commit shows inside the sheet
 * and nothing is claimed as saved: a local save failure ("Changes could not be saved") is also an
 * error toast, the match stays active with its court(s) in use and the typed scores kept, and the
 * operation ID is fixed when the review step opens, so a retry replays the same confirmation.
 * "Something changed" refetches so the sheet shows what changed. Offline (with a downloaded copy)
 * each confirmation saves locally, the outcome is permanent at once and its toast ends in " · Saved
 * on this device, waiting to sync". Player cards open the profile with Back to match. After a
 * confirmed result the next-match picker (NextMatch, Q-NEXT-MATCH) opens for the first freed court.
 * Q25 (mock mode): Pause match (first in the footer, usePauseMatch, no confirmation) toasts and closes
 * the sheet, the match is Getting ready again; Move to a free court opens MoveMatchSheet (playing
 * variant, useMoveCourt; `moveFirst` opens it directly, preselected for a dropped court); dragging a
 * player onto someone in the other pair swaps partners (useSwapPlayers); Replace player's Swap players
 * row trades the player with an opponent (useSwapFromMatch). Each toast is the command's message.
 */
export function ActiveMatch({
  sessionId,
  now,
  matchId,
  moveFirst = null,
  resultFirst = false,
  onClose,
}: ActiveMatchProps) {
  /** The next-match picker after a confirmed result; it outlives the active match sheet */
  const [next, setNext] = useState<NextMatchRequest | null>(null)
  const picker = <NextMatch sessionId={sessionId} request={next} onClose={() => setNext(null)} />
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const matches = useSessionMatches(sessionId)
  const s = session.data
  const match = matchId ? matches.data?.find((m) => m.id === matchId) : undefined
  // The match ended elsewhere (confirmed on another device, or the session was refetched after a
  // decision): there is nothing to control, so the sheet closes, as the prototype's confirmResult does.
  const gone = Boolean(matchId && matches.data && (!match || match.state !== 'active'))
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  if (!match || match.state !== 'active' || !s || !roster.data || !matches.data) return picker
  const refresh = () => {
    void session.refetch()
    void roster.refetch()
    void matches.refetch()
  }
  return (
    <>
      {picker}
      <OpenActiveMatch
        key={match.id}
        sessionId={sessionId}
        now={now}
        session={s}
        roster={roster.data.roster}
        matches={matches.data}
        match={match}
        moveFirst={moveFirst}
        resultFirst={resultFirst}
        onClose={onClose}
        onRefresh={refresh}
        onCompleted={setNext}
      />
    </>
  )
}

type OpenActiveMatchProps = Omit<ActiveMatchProps, 'matchId' | 'moveFirst' | 'resultFirst'> & {
  moveFirst: { courtId?: string } | null
  resultFirst: boolean
  session: QueueSession & { courts: SessionCourt[] }
  roster: SessionPlayer[]
  matches: Match[]
  match: Match
  /** The recheck refused the commit: refetch so the sheet shows the current players and match */
  onRefresh: () => void
  /** The result was confirmed: open the next-match picker for this freed court */
  onCompleted: (next: NextMatchRequest) => void
}

/** The open sheet: mounted per match, so its step and choices start fresh for each Open match */
function OpenActiveMatch({
  now,
  session,
  roster,
  matches,
  match,
  moveFirst,
  resultFirst,
  onClose,
  onRefresh,
  onCompleted,
}: OpenActiveMatchProps) {
  const completeMatch = useCompleteMatch()
  const invalidateMatch = useInvalidateMatch()
  const substitutePlayer = useSubstitutePlayer()
  const replacePlayer = useReplacePlayer()
  const pauseMatch = usePauseMatch()
  const moveCourt = useMoveCourt()
  const swapPlayers = useSwapPlayers()
  const swapFromMatch = useSwapFromMatch()
  const setAlmostDone = useSetAlmostDone()
  const winChanceDialog = useWinChanceDialog(roster, matches)
  const [message, setMessage] = useState<string | undefined>()
  const [step, setStep] = useState<Step>(
    moveFirst
      ? {
          kind: 'move',
          courtIds: moveFirst.courtId ? [moveFirst.courtId] : [],
          operationId: newOperationId(),
        }
      : resultFirst
        ? { kind: 'result', input: {} }
        : { kind: 'active' },
  )
  // One Pause match operation per opening: a retry after a save failure replays it.
  const pauseOperationId = useRef(newOperationId())
  const [error, setError] = useState<string | undefined>()
  const [profileId, setProfileId] = useState<string | null>(null)
  // One commit per attempt: a second tap can land before isPending reaches this render.
  const committing = useRef(false)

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
  const substitutionPlayer = (p: SessionPlayer): SubstitutionPlayer => ({
    id: p.id,
    name: queueMasterName(p),
    fullName: p.nameSnapshot,
    nickname: p.nicknameSnapshot ?? null,
    clubNickname: p.clubNickname ?? null,
    photoUrl: photoOf(p),
    level: p.level,
    games: countedGames(p.id, matches),
    restMinutes: waitMinutes(p, matches, session.startedAt, now),
  })
  const teamA = match.teamA.map(player)
  const teamB = match.teamB.map(player)
  /** The session's scoring mode (Q22): what Match done asks for; missing reads as 16/31 */
  const scoring = sessionScoring(session)
  const courtLabel = courtNames(match, session.courts)
  const courtLabels = match.courtIds.map(
    (id) => session.courts.find((c) => c.id === id)?.label ?? 'Court',
  )
  const names = (ids: string[]) => ids.map((id) => player(id).shortName)
  const nameOf = (id: string) => {
    const p = byId(id)
    return p ? queueMasterName(p) : 'Player'
  }
  const substitutions = match.substitutions.map((sub) => ({
    outName: nameOf(sub.outId),
    inName: nameOf(sub.inId),
    creditTo: !sub.creditTo || sub.creditTo === 'none' ? ('nobody' as const) : sub.creditTo,
  }))

  const go = (next: Step) => {
    setError(undefined)
    setMessage(undefined)
    setStep(next)
  }
  const close = () => {
    setError(undefined)
    setProfileId(null)
    onClose()
  }
  /** Closing at any step before a confirmation changes nothing; blocked while a commit runs */
  const onOpenChange = (open: boolean) => {
    if (!open && !committing.current) close()
  }
  const openProfile = (rosterId: string) => {
    const clubPlayerId = byId(rosterId)?.clubPlayerId
    if (clubPlayerId) setProfileId(clubPlayerId)
  }

  const pending =
    completeMatch.isPending ||
    invalidateMatch.isPending ||
    substitutePlayer.isPending ||
    replacePlayer.isPending ||
    pauseMatch.isPending ||
    moveCourt.isPending ||
    swapFromMatch.isPending ||
    swapPlayers.isPending
  const begin = () => {
    if (committing.current || pending) return false
    committing.current = true
    setError(undefined)
    return true
  }
  /**
   * Nothing was written: the step, its operationId and what was entered stay for the retry. A save
   * failure is also an error toast ("Changes could not be saved"); a recheck refusal refetches.
   */
  const onFailure = (err: unknown) => {
    setError(errorMessage(err))
    if (isSaveFailure(err)) toast.error(errorMessage(err))
    if (isRecheckFailure(err)) onRefresh()
  }
  const onSettled = () => {
    committing.current = false
  }

  const onConfirmResult = () => {
    if (step.kind !== 'review' || !begin()) return
    const { values, operationId } = step
    // The picker opens for the first court this match used; Auto Queue leaves that one free.
    const freedCourtId = match.courtIds[0]
    completeMatch.mutate(
      {
        matchId: match.id,
        winningTeam: values.winningTeam,
        teamAScore: values.teamAScore,
        teamBScore: values.teamBScore,
        games: values.games,
        operationId,
        holdCourtId: freedCourtId,
      },
      {
        onSuccess: (result) => {
          toast(result.message)
          if (freedCourtId) onCompleted({ courtId: freedCourtId, matchNo: match.matchNo })
          close()
        },
        onError: onFailure,
        onSettled,
      },
    )
  }

  const onConfirmInvalid = () => {
    if (step.kind !== 'invalid' || !begin()) return
    invalidateMatch.mutate(
      { matchId: match.id, operationId: step.operationId },
      {
        onSuccess: (result) => {
          toast(result.message)
          close()
        },
        onError: onFailure,
        onSettled,
      },
    )
  }

  const onConfirmSubstitution = () => {
    if (step.kind !== 'confirm-sub' || !begin()) return
    const { outId, inId, creditTo, operationId } = step
    substitutePlayer.mutate(
      {
        matchId: match.id,
        outId,
        inId,
        creditTo: creditTo === 'nobody' ? 'none' : creditTo,
        operationId,
      },
      {
        onSuccess: (result) => {
          toast(result.message)
          go({ kind: 'active' })
        },
        onError: onFailure,
        onSettled,
      },
    )
  }

  /** Replace during play: the owner rechecks; the replacement is recorded as having played the whole game */
  const onConfirmReplace = () => {
    if (step.kind !== 'replace' || !step.outId || !step.inId || !begin()) return
    replacePlayer.mutate(
      { matchId: match.id, outId: step.outId, inId: step.inId, operationId: step.operationId },
      {
        onSuccess: (result) => {
          toast(result.message)
          go({ kind: 'active' })
        },
        onError: (err) => {
          if (isRecheckFailure(err)) {
            setMessage(playingElsewhereText(err) ?? 'Something changed. Review the match again.')
            onRefresh()
          } else onFailure(err)
        },
        onSettled,
      },
    )
  }

  /** Pause match: back to Getting ready at once, no confirmation; the owner's toast names the court */
  const onPause = () => {
    if (!begin()) return
    pauseMatch.mutate(
      { matchId: match.id, operationId: pauseOperationId.current },
      {
        onSuccess: (result) => {
          toast(result.message)
          close()
        },
        onError: (err) => {
          toast.error(errorMessage(err))
          if (isRecheckFailure(err)) onRefresh()
        },
        onSettled,
      },
    )
  }

  /** The Almost done switch: one tap, the command's toast; a match that left Playing meanwhile is refused */
  const onAlmostDoneChange = (on: boolean) => {
    if (setAlmostDone.isPending) return
    setAlmostDone.mutate(
      { matchId: match.id, on, operationId: newOperationId() },
      {
        onSuccess: (result) => toast(result.message),
        onError: (err) => {
          toast.error(errorMessage(err))
          if (isRecheckFailure(err)) onRefresh()
        },
      },
    )
  }

  const freeNow = freeCourts(session.courts, matches, now)
  const needed = courtsNeeded(match) === 2 ? 2 : 1
  /** Back from Move match: a menu- or drop-opened one closes everything, the button-opened one returns */
  const backFromMove = () => {
    if (committing.current) return
    if (moveFirst) close()
    else go({ kind: 'active' })
  }
  /** Move match: the match keeps playing on the new court(s); the owner rechecks they are still free */
  const onConfirmMove = () => {
    if (step.kind !== 'move' || step.courtIds.length !== needed || !begin()) return
    moveCourt.mutate(
      { matchId: match.id, courtIds: step.courtIds, operationId: step.operationId },
      {
        onSuccess: (result) => {
          toast(result.message)
          if (moveFirst) close()
          else go({ kind: 'active' })
        },
        onError: (err) => {
          if (isRecheckFailure(err)) {
            setMessage('Something changed. Review the match again.')
            onRefresh()
          } else onFailure(err)
        },
        onSettled,
      },
    )
  }

  /** Dragging a player onto someone in the other pair swaps partners; not a substitution */
  const onSwapPartners = (aId: string, bId: string) => {
    if (!begin()) return
    swapPlayers.mutate(
      { sessionId: match.sessionId, matchId: match.id, a: aId, b: bId },
      {
        onSuccess: (result) => toast(result.message),
        onError: (err) => {
          toast.error(errorMessage(err))
          if (isRecheckFailure(err)) onRefresh()
        },
        onSettled,
      },
    )
  }

  /** Swap players (Replace sheet): the player coming out trades places with an opponent */
  const onSwapFromMatch = (outId: string, opponentId: string) => {
    if (step.kind !== 'replace' || !begin()) return
    swapFromMatch.mutate(
      { matchId: match.id, outId, inId: opponentId, operationId: step.operationId },
      {
        onSuccess: (result) => {
          toast(result.message)
          go({ kind: 'active' })
        },
        onError: (err) => {
          if (isRecheckFailure(err)) {
            setMessage('Something changed. Review the match again.')
            onRefresh()
          } else onFailure(err)
        },
        onSettled,
      },
    )
  }

  /** Where everyone else is, for the picker's All players: away, on court, playing or free */
  const pickerOthers = (free: SessionPlayer[]): SwapPickerPlayer[] =>
    roster
      .filter(
        (p) =>
          p.sessionId === match.sessionId &&
          !allPlayers(match).includes(p.id) &&
          !free.some((f) => f.id === p.id),
      )
      .map((p) => {
        const busy = activeMatchFor(p.id, matches)
        return pickerPlayer(
          { ...substitutionPlayer(p), shortName: queueMasterName(p), photoUrl: photoOf(p) },
          busy ? (busy.state === 'on_court' ? 'on-court' : 'playing') : 'away',
        )
      })
  const pickerInMatch = (): (SubstitutionPlayer & { team: 'A' | 'B'; shortName: string })[] =>
    [
      ...match.teamA.map((id) => ({ id, team: 'A' as const })),
      ...match.teamB.map((id) => ({ id, team: 'B' as const })),
    ].map(({ id, team }) => {
      const p = byId(id)
      return p
        ? { ...substitutionPlayer(p), shortName: queueMasterName(p), photoUrl: photoOf(p), team }
        : {
            id,
            name: 'Player',
            shortName: 'Player',
            level: null,
            games: countedGames(id, matches),
            team,
          }
    })
  const pickerCandidates = (free: SessionPlayer[]) =>
    free.map((p) => ({
      ...substitutionPlayer(p),
      shortName: queueMasterName(p),
      photoUrl: photoOf(p),
    }))

  /** Review result passed validation: the confirm step, with what was entered kept for Back to result */
  const onReviewResult = (values: MatchResultFormValues) =>
    go({ kind: 'review', values, operationId: newOperationId() })
  const resultInputOf = (values: MatchResultFormValues): Partial<MatchResultFormInput> =>
    matchResultInputOf(values, scoring)

  const profile = (
    // Back to match closes the profile; the sheet underneath is unchanged
    <PlayerProfile
      clubPlayerId={profileId}
      onClose={() => setProfileId(null)}
      backLabel="match"
      onBack={() => setProfileId(null)}
    />
  )

  if (step.kind === 'result')
    return (
      <>
        <MatchResultForm
          open
          onOpenChange={onOpenChange}
          matchNo={match.matchNo}
          scoring={scoring}
          teamANames={names(match.teamA)}
          teamBNames={names(match.teamB)}
          onSubmit={onReviewResult}
          onBack={() => go({ kind: 'active' })}
          defaultValues={step.input}
        />
        {profile}
      </>
    )

  if (step.kind === 'review')
    return (
      <>
        <ConfirmResultSheet
          open
          onOpenChange={onOpenChange}
          winningTeam={step.values.winningTeam}
          teamANames={names(match.teamA)}
          teamBNames={names(match.teamB)}
          teamAScore={step.values.teamAScore}
          teamBScore={step.values.teamBScore}
          games={step.values.games}
          courtLabels={courtLabels}
          onConfirm={onConfirmResult}
          onBack={() => go({ kind: 'result', input: resultInputOf(step.values) })}
          isPending={completeMatch.isPending}
          error={error}
        />
        {profile}
      </>
    )

  if (step.kind === 'substitute' || step.kind === 'confirm-sub') {
    const free = substitutionCandidates(match, roster, matches)
    const inMatch = pickerInMatch()
    const candidates = pickerCandidates(free)
    const picked =
      step.kind === 'substitute'
        ? step
        : { outId: step.outId, inId: step.inId, creditTo: step.creditTo }
    return (
      <>
        <SubstitutionSheet
          open
          onOpenChange={onOpenChange}
          matchNo={match.matchNo}
          inMatch={inMatch}
          candidates={candidates}
          others={pickerOthers(free)}
          minimumGames={session.minimumGames}
          step={step.kind === 'confirm-sub' ? 'confirm' : 'pick'}
          outId={picked.outId}
          inId={picked.inId}
          creditTo={picked.creditTo}
          onPickCredit={(creditTo) =>
            go({ kind: 'substitute', outId: picked.outId, inId: picked.inId, creditTo })
          }
          onPickOut={(outId) =>
            go({ kind: 'substitute', outId, inId: picked.inId, creditTo: picked.creditTo })
          }
          onPickIn={(inId) =>
            go({ kind: 'substitute', outId: picked.outId, inId, creditTo: picked.creditTo })
          }
          onReview={() => {
            if (picked.outId && picked.inId)
              go({
                kind: 'confirm-sub',
                outId: picked.outId,
                inId: picked.inId,
                creditTo: picked.creditTo,
                operationId: newOperationId(),
              })
          }}
          onBack={() => go({ kind: 'active' })}
          onBackToPick={() => {
            if (!committing.current)
              go({
                kind: 'substitute',
                outId: picked.outId,
                inId: picked.inId,
                creditTo: picked.creditTo,
              })
          }}
          onConfirm={onConfirmSubstitution}
          isPending={substitutePlayer.isPending}
          error={error}
        />
        {profile}
      </>
    )
  }

  if (step.kind === 'player') {
    const tapped = byId(step.playerId)
    const team = match.teamA.includes(step.playerId) ? ('A' as const) : ('B' as const)
    return (
      <>
        <PlayerActionSheet
          open
          onOpenChange={onOpenChange}
          name={tapped ? queueMasterName(tapped) : 'Player'}
          photoUrl={photoOf(tapped)}
          team={team}
          matchNo={match.matchNo}
          onSubstitute={() =>
            go({ kind: 'substitute', outId: step.playerId, inId: null, creditTo: 'nobody' })
          }
          onReplace={() =>
            go({
              kind: 'replace',
              outId: step.playerId,
              inId: null,
              swapId: null,
              operationId: newOperationId(),
            })
          }
          onViewProfile={() => openProfile(step.playerId)}
          onBack={() => go({ kind: 'active' })}
        />
        {profile}
      </>
    )
  }

  if (step.kind === 'replace') {
    const free = substitutionCandidates(match, roster, matches)
    // A different pair of players is a different replacement: it gets its own operation.
    const pick = (outId: string | null, inId: string | null, swapId: string | null) =>
      go({
        kind: 'replace',
        outId,
        inId,
        swapId,
        operationId:
          outId === step.outId && inId === step.inId && swapId === step.swapId
            ? step.operationId
            : newOperationId(),
      })
    return (
      <>
        <ReplacePlayerSheet
          open
          playing
          matchNo={match.matchNo}
          inMatch={pickerInMatch()}
          candidates={pickerCandidates(free)}
          others={pickerOthers(free)}
          minimumGames={session.minimumGames}
          outId={step.outId}
          inId={step.inId}
          onPickOut={(outId) => pick(outId, step.inId, null)}
          onPickIn={(inId) => pick(step.outId, inId, null)}
          onPickSwap={(opponentId) => pick(step.outId, null, opponentId)}
          swapId={step.swapId}
          onSwapFromMatch={onSwapFromMatch}
          onBack={() => {
            if (!committing.current) go({ kind: 'active' })
          }}
          onConfirm={onConfirmReplace}
          isPending={replacePlayer.isPending || swapFromMatch.isPending}
          message={message}
          error={error}
        />
        {profile}
      </>
    )
  }

  if (step.kind === 'move') {
    const moveStep = step
    return (
      <>
        <MoveMatchSheet
          open
          onOpenChange={(open) => {
            if (!open) backFromMove()
          }}
          matchNo={match.matchNo}
          currentLabel={courtLabel}
          courts={freeNow.map((c) => ({ id: c.id, label: c.label }))}
          required={needed}
          variant="playing"
          value={moveStep.courtIds}
          onChange={(courtIds) =>
            go({
              kind: 'move',
              courtIds,
              operationId:
                [...courtIds].sort().join(',') === [...moveStep.courtIds].sort().join(',')
                  ? moveStep.operationId
                  : newOperationId(),
            })
          }
          onBack={backFromMove}
          onConfirm={onConfirmMove}
          isPending={moveCourt.isPending}
          message={message}
          error={error}
        />
        {profile}
      </>
    )
  }

  if (step.kind === 'invalid')
    return (
      <>
        <InvalidMatchSheet
          open
          onOpenChange={onOpenChange}
          matchNo={match.matchNo}
          courtLabels={courtLabels}
          teamA={teamA}
          teamB={teamB}
          minimumGames={session.minimumGames}
          onSelectPlayer={openProfile}
          onConfirm={onConfirmInvalid}
          onKeepPlaying={() => {
            if (!committing.current) go({ kind: 'active' })
          }}
          isPending={invalidateMatch.isPending}
          error={error}
        />
        {profile}
      </>
    )

  return (
    <>
      <ActiveMatchSheet
        open
        onOpenChange={onOpenChange}
        matchNo={match.matchNo}
        courtLabel={courtLabel}
        format={match.format}
        formatLabel={FORMAT_LABELS[match.format]}
        status={matchCourtStatus(match, scoring, now)}
        almostDone={isAlmostDone(match)}
        onAlmostDoneChange={onAlmostDoneChange}
        scoringLabel={SCORING[scoring].label}
        startedAt={match.startedAt ?? now}
        now={now}
        teamA={teamA}
        teamB={teamB}
        minimumGames={session.minimumGames}
        winChance={winChance(match, roster, matches)}
        onOpenWinChance={() => winChanceDialog.open((all) => all.find((x) => x.id === match.id))}
        substitutions={substitutions}
        onSelectPlayer={(playerId) => go({ kind: 'player', playerId })}
        onOpenProfile={openProfile}
        onSwapPartners={onSwapPartners}
        freeCourtCount={freeNow.length}
        onMoveToFree={() => go({ kind: 'move', courtIds: [], operationId: newOperationId() })}
        onPause={onPause}
        pausePending={pauseMatch.isPending}
        onMarkInvalid={() => go({ kind: 'invalid', operationId: newOperationId() })}
        onMatchDone={() => go({ kind: 'result', input: {} })}
      />
      {profile}
      {winChanceDialog.dialog}
    </>
  )
}
