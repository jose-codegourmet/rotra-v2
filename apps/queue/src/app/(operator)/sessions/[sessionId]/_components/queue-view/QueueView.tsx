'use client'

import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { beforeStart, queueCardStatus } from '@rotra/data/match/before-start'
import {
  courtOpen,
  gamesPlayedFor,
  type MatchContext,
  queueMasterName,
  waitingMatches,
} from '@rotra/data/match/match.rules'
import { matchCategoryFor } from '@rotra/data/match/matchCategory.rules'
import { queueSearchHitCount } from '@rotra/data/match/queueSearch.rules'
import type { Match } from '@rotra/data/match/types'
import { useClearQueue } from '@rotra/data/match/useClearQueue'
import { useMoveMatch } from '@rotra/data/match/useMoveMatch'
import { useRemoveWaitingMatch } from '@rotra/data/match/useRemoveWaitingMatch'
import { useSessionMatches } from '@rotra/data/match/useSessionMatches'
import { useSwapPlayers } from '@rotra/data/match/useSwapPlayers'
import { winChance } from '@rotra/data/match/win-chance'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { ConfirmSheet } from '@rotra/ui/confirm-sheet'
import { EmptyState } from '@rotra/ui/empty-state'
import type { MatchCardPlayer } from '@rotra/ui/match-card'
import { Notice } from '@rotra/ui/notice'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { QueueGrid, type QueueGridMatch } from '@rotra/ui/queue-grid'
import { QueueSearchField } from '@rotra/ui/queue-search-field'
import { Skeleton } from '@rotra/ui/skeleton'
import type { SwapSlot } from '@rotra/ui/swap-sides-area'
import { toast } from '@rotra/ui/toaster'
import { useState } from 'react'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'
import { usePlayerGames } from '@/app/(operator)/sessions/[sessionId]/_components/player-games/PlayerGames'
import type { ConsoleViewProps } from '@/app/(operator)/sessions/[sessionId]/_components/session-console/SessionConsole'
import { useWinChanceDialog } from '@/app/(operator)/sessions/[sessionId]/_components/win-chance/useWinChanceDialog'

export type QueueViewProps = ConsoleViewProps & {
  /** Add match: opens the Add match sheet (Q-MANUAL, Queue › Match editing). Disabled until given. */
  onAddMatch?: () => void
  /** Edit on a card: opens the Edit lineup sheet for that waiting match (Q-MANUAL). Edit is hidden until given. */
  onEditMatch?: (matchId: string) => void
  /** Suggest: opens the Suggested match sheet (Q-SUGGEST). Disabled until given. */
  onSuggest?: () => void
  /** Generate Queue: opens the Generate Queue tab (Q-AUTO). */
  onOpenGenerate?: () => void
  /** Start on a card: opens the Start match sheet for that waiting match (Q-DISPATCH, Queue › Match control). Start is hidden until given. */
  onStartMatch?: (matchId: string) => void
}

const MODE_LABELS = { chill: 'Chill', fair: 'Fair', hard: 'Hard' } as const

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/**
 * Q-QUEUE, the console's Main Queue tab: "Main Queue" with Add match, Suggest, Generate Queue (opens
 * the Generate Queue tab) and Clear queue, the warn notice "N waiting matches need attention. Edit
 * the lineup to swap the player.", the "One waiting list for every court. MODE mode guides
 * suggestions…" line, and the QueueGrid of MatchCards (slide or grid, kept per device, with its view
 * switch) with status from matchStatus, the category label, the games badge on each face (opens
 * "NAME's games" through usePlayerGames) and the ready highlight.
 * Reorder (drag or arrow keys on ⠿) calls useMoveMatch; Remove × calls useRemoveWaitingMatch at
 * once with its toast (no dialog, per dialogs.md); switching sides on a card calls useSwapPlayers,
 * after which the card shows the lock; pictures open the profile.
 * In Preparation (#1218) the same view holds the prepared matches: the line under the header says they
 * wait for Start, a healthy card has no status and nothing can go on a court. The sheets behind Add match,
 * Edit and Suggest are Queue › Match editing and Queue generation: they
 * arrive through the optional callbacks.
 */
export function QueueView({
  sessionId,
  now,
  onOpenProfile,
  onAddMatch,
  onEditMatch,
  onSuggest,
  onStartMatch,
  onOpenGenerate,
}: QueueViewProps) {
  const [search, setSearch] = useState('')
  const [clearOpen, setClearOpen] = useState(false)
  const [clearError, setClearError] = useState<string | undefined>()
  const clubPlayers = useClubPlayers()
  const clearQueue = useClearQueue()
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const matches = useSessionMatches(sessionId)
  const moveMatch = useMoveMatch()
  const removeWaitingMatch = useRemoveWaitingMatch()
  const swapPlayers = useSwapPlayers()
  const playerGames = usePlayerGames()
  const winChanceDialog = useWinChanceDialog(roster.data?.roster, matches.data)

  const options = {
    onSuccess: (result: { message: string }) => toast(result.message),
    onError: (error: unknown) => toast.error(errorMessage(error)),
  }

  if (session.isError || roster.isError || matches.isError)
    return (
      <QueryError
        query={session.isError ? session : roster.isError ? roster : matches}
        title={
          session.isError
            ? "Couldn't load this session."
            : roster.isError
              ? "Couldn't load the roster."
              : "Couldn't load the matches."
        }
      />
    )

  const s = session.data
  if (!s || !roster.data || !matches.data)
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="w-80 max-w-full" />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-2.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56 rounded-lg" />
          ))}
        </div>
      </div>
    )

  const ctx: MatchContext = {
    roster: roster.data.roster,
    matches: matches.data,
    courts: s.courts,
    now,
  }
  const waiting = waitingMatches(ctx.matches)
  const preparing = beforeStart(s)
  // Start anyway in the Start match sheet can open one of these courts early.
  const canOpenCourt = s.state === 'active' && s.courts.some((c) => !courtOpen(c, now))
  const attention = waiting.filter(
    (m) => queueCardStatus(m, s, ctx).kind === 'needs-attention',
  ).length

  const byId = (id: string) => ctx.roster.find((p) => p.id === id)
  const player = (id: string): MatchCardPlayer => {
    const p = byId(id)
    const clubPlayer = p && clubPlayers.data?.players.find((item) => item.id === p.clubPlayerId)
    return {
      id,
      photoUrl: clubPlayer
        ? profilePictureSrc(
            clubPlayer.picture,
            clubPlayer.playerId ?? clubPlayer.id,
            clubPlayer.pictureName ?? clubPlayer.fullName,
          )
        : undefined,
      name: p?.nameSnapshot ?? 'Player',
      shortName: p ? queueMasterName(p) : 'Player',
      nickname: p?.nicknameSnapshot ?? null,
      clubNickname: p?.clubNickname ?? null,
      level: p?.level ?? null,
      games: gamesPlayedFor(id, ctx),
    }
  }
  const openProfile = (rosterId: string) => {
    const clubPlayerId = byId(rosterId)?.clubPlayerId
    if (clubPlayerId) onOpenProfile(clubPlayerId)
  }

  const onMove = (matchId: string, toIndex: number) => {
    if (moveMatch.isPending) return
    moveMatch.mutate({ sessionId, matchId, toIndex }, options)
  }
  const onRemove = (m: Match) => {
    if (removeWaitingMatch.isPending) return
    removeWaitingMatch.mutate({ sessionId, matchId: m.id }, options)
  }
  const onSwapSides = (matchId: string, from: SwapSlot, to: SwapSlot) => {
    const m = waiting.find((x) => x.id === matchId)
    if (!m || from.team === to.team || swapPlayers.isPending) return
    const a = (from.team === 'A' ? m.teamA : m.teamB)[from.index]
    const b = (to.team === 'A' ? m.teamA : m.teamB)[to.index]
    if (!a || !b) return
    swapPlayers.mutate({ sessionId, matchId, a, b }, options)
  }

  const cards: QueueGridMatch[] = waiting.map((m) => ({
    id: m.id,
    matchNo: m.matchNo,
    format: m.format,
    categoryPrefix: matchCategoryFor(m, ctx.roster),
    origin: m.origin,
    manualProtected: m.manualProtected,
    status: queueCardStatus(m, s, ctx),
    teamA: m.teamA.map(player),
    teamB: m.teamB.map(player),
    winChance: winChance(m, ctx.roster, ctx.matches),
    onOpenWinChance: () => winChanceDialog.open((all) => all.find((x) => x.id === m.id)),
    onSelectPlayer: openProfile,
    onOpenGames: playerGames.open,
    onStart: onStartMatch && !preparing ? () => onStartMatch(m.id) : undefined,
    canOpenCourt,
    onEdit: onEditMatch ? () => onEditMatch(m.id) : undefined,
    onRemove: () => onRemove(m),
  }))

  return (
    <section aria-label="Main Queue" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Main Queue</h2>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Button size="sm" disabled={!onAddMatch} onClick={onAddMatch} className="sm:w-auto">
            Add match
          </Button>
          <Button size="sm" disabled={!onSuggest} onClick={onSuggest} className="sm:w-auto">
            Suggest
          </Button>
          <Button
            size="sm"
            disabled={!onOpenGenerate}
            onClick={onOpenGenerate}
            className="sm:w-auto"
          >
            Generate Queue
          </Button>
          <Button
            size="sm"
            variant="danger-solid"
            disabled={waiting.length === 0}
            onClick={() => {
              setClearError(undefined)
              setClearOpen(true)
            }}
          >
            Clear queue
          </Button>
        </div>
      </div>
      {attention ? (
        <Notice tone="warn">
          {attention} waiting {attention > 1 ? 'matches need' : 'match needs'} attention. Edit the
          lineup to swap the player.
        </Notice>
      ) : null}
      <p className="text-[13px] text-fg2">
        {preparing
          ? 'These matches wait in the Main Queue when you start the session.'
          : `One waiting list for every court. ${MODE_LABELS[s.sessionMode]} mode guides suggestions; you can override any of it.`}
      </p>
      <QueueSearchField
        value={search}
        onChange={setSearch}
        matchCount={queueSearchHitCount(waiting, ctx.roster, search)}
      />
      {waiting.length ? (
        <QueueGrid
          matches={cards}
          searchText={search}
          beforeStart={preparing}
          onMove={onMove}
          onSwapSides={onSwapSides}
        />
      ) : (
        <Card padding="none">
          <EmptyState>
            No waiting matches. Use Generate matches to create a few, or add one yourself.
          </EmptyState>
        </Card>
      )}
      <ConfirmSheet
        open={clearOpen}
        onOpenChange={(open) => {
          setClearOpen(open)
          if (!open) setClearError(undefined)
        }}
        title="Clear the queue?"
        consequence={`${waiting.length} waiting match${waiting.length === 1 ? '' : 'es'} will be removed from the Main Queue.`}
        note={`${preparing ? '' : 'Matches already on a court and finished matches are not affected. '}You can add or generate matches again afterwards.`}
        backLabel="Keep queue"
        confirmLabel="Clear queue"
        destructive
        solidDanger
        isPending={clearQueue.isPending}
        error={clearError}
        onConfirm={() =>
          clearQueue.mutate(sessionId, {
            onSuccess: (result) => {
              setClearOpen(false)
              setClearError(undefined)
              toast(result.message)
            },
            onError: (error) => setClearError(errorMessage(error)),
          })
        }
      />
      {winChanceDialog.dialog}
    </section>
  )
}
