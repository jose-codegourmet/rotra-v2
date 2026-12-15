'use client'

import { Button } from '@rotra/ui/button'
import { Icon } from '@rotra/ui/icon'
import { useState } from 'react'
import { AutoQueue } from '@/app/(operator)/sessions/[sessionId]/_components/auto-queue/AutoQueue'
import {
  MatchLineup,
  type MatchLineupRequest,
} from '@/app/(operator)/sessions/[sessionId]/_components/match-lineup/MatchLineup'
import { PlayerGamesProvider } from '@/app/(operator)/sessions/[sessionId]/_components/player-games/PlayerGames'
import { PlayerProfile } from '@/app/(operator)/sessions/[sessionId]/_components/player-profile/PlayerProfile'
import { QueueView } from '@/app/(operator)/sessions/[sessionId]/_components/queue-view/QueueView'
import { SuggestMatch } from '@/app/(operator)/sessions/[sessionId]/_components/suggest-match/SuggestMatch'
import { useNow } from '@/lib/useNow'

type QueueSheet = MatchLineupRequest | { mode: 'suggest' }

/**
 * Q-PREPARE › Main Queue (#1218, D-2026-12-15-04): the Queue Master lines up matches before Start.
 * The live console's own QueueView, MatchLineup, SuggestMatch and AutoQueue, which read the
 * session's state themselves: no courts, no Put on court and no presence checks yet. Generate Queue
 * opens in the same tab with a way back, and adding its drafts returns to the queue. Start session
 * keeps these matches as they are.
 */
export function PreparationQueue({ sessionId }: { sessionId: string }) {
  const now = useNow()
  const [generating, setGenerating] = useState(false)
  const [sheet, setSheet] = useState<QueueSheet | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const closeSheet = () => setSheet(null)

  return (
    <PlayerGamesProvider sessionId={sessionId}>
      {generating ? (
        <div className="flex flex-col gap-4">
          <div>
            <Button size="sm" variant="ghost" onClick={() => setGenerating(false)}>
              <Icon name="back" />
              Main Queue
            </Button>
          </div>
          <AutoQueue
            sessionId={sessionId}
            now={now}
            onAddedToMainQueue={() => setGenerating(false)}
          />
        </div>
      ) : (
        <QueueView
          sessionId={sessionId}
          now={now}
          onOpenProfile={setProfileId}
          onOpenQueue={() => setGenerating(false)}
          onAddMatch={() => setSheet({ mode: 'add' })}
          onEditMatch={(matchId) => setSheet({ mode: 'edit', matchId })}
          onSuggest={() => setSheet({ mode: 'suggest' })}
          onOpenGenerate={() => setGenerating(true)}
        />
      )}
      <MatchLineup
        sessionId={sessionId}
        now={now}
        request={sheet && sheet.mode !== 'suggest' ? sheet : null}
        onClose={closeSheet}
        onSaved={closeSheet}
      />
      <SuggestMatch
        sessionId={sessionId}
        open={sheet?.mode === 'suggest'}
        now={now}
        onBack={closeSheet}
        onAdded={closeSheet}
      />
      <PlayerProfile clubPlayerId={profileId} onClose={() => setProfileId(null)} />
    </PlayerGamesProvider>
  )
}
