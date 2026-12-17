'use client'

import { rotraProfileUrl } from '@rotra/data/app-origins'
import { registeredCity } from '@rotra/data/club-player/fetchers'
import type { SavedPlayerStats } from '@rotra/data/club-player/types'
import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { useClubPlayerYearStats } from '@rotra/data/club-player/useClubPlayerYearStats'
import { useSavedPlayerStats } from '@rotra/data/club-player/useSavedPlayerStats'
import { useSessionMatches } from '@rotra/data/match/useSessionMatches'
import { statsYear } from '@rotra/data/player/rules'
import { isStatsHidden, visibleStats } from '@rotra/data/public-session/rules'
import { useNowCard } from '@rotra/data/queue-session/useNowCard'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { AlphabetIndex } from '@rotra/ui/alphabet-index'
import { Breadcrumb } from '@rotra/ui/breadcrumb'
import { Button } from '@rotra/ui/button'
import { EmptyState } from '@rotra/ui/empty-state'
import { usePhotoViewer } from '@rotra/ui/hooks/use-photo-viewer'
import { LetterGroup, letterHeadingId } from '@rotra/ui/letter-group'
import { PageHeader } from '@rotra/ui/page-header'
import { PhotoViewer } from '@rotra/ui/photo-viewer'
import { PlayerProfileSheet } from '@rotra/ui/player-profile-sheet'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { SavedPlayerCard } from '@rotra/ui/saved-player-card'
import { SavedPlayerStatsCarousel } from '@rotra/ui/saved-player-stats-carousel'
import {
  DEFAULT_SAVED_PLAYERS_FILTERS,
  SavedPlayersFilterBar,
  type SavedPlayersFilters,
} from '@rotra/ui/saved-players-filter-bar'
import { Skeleton } from '@rotra/ui/skeleton'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { usePlayerProfileActions } from '@/app/(operator)/_components/player-profile-actions/PlayerProfileActions'
import { longDateLabel, shortDateLabel } from '@/lib/dates'
import { AddPlayer } from '../../../_components/add-player/AddPlayer'
import { QueryError } from '../../../_components/query-error/QueryError'

type LiveState = { kind: 'playing' | 'waiting'; text: string }
type LiveStates = Record<string, LiveState>

const FILTER_KEYS = ['band', 'city', 'added', 'status', 'live'] as const

function readFilters(params: URLSearchParams): SavedPlayersFilters {
  const read = <K extends keyof SavedPlayersFilters>(key: K) =>
    (params.get(key) ?? DEFAULT_SAVED_PLAYERS_FILTERS[key]) as SavedPlayersFilters[K]
  return {
    search: params.get('q') ?? '',
    band: read('band'),
    city: read('city'),
    added: read('added'),
    status: read('status'),
    live: read('live'),
  }
}

function writeFilters(filters: SavedPlayersFilters): string {
  const params = new URLSearchParams()
  if (filters.search) params.set('q', filters.search)
  for (const key of FILTER_KEYS) {
    if (filters[key] !== DEFAULT_SAVED_PLAYERS_FILTERS[key]) params.set(key, filters[key])
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

type StatKey = keyof SavedPlayerStats

/** What each statistics card applies: exactly one filter, over cleared filters and search. */
const CARD_FILTERS: Record<StatKey, Partial<SavedPlayersFilters>> = {
  totalPlayers: {},
  totalRegistered: { status: 'registered' },
  totalBeginners: { band: 'beginner' },
  totalIntermediates: { band: 'intermediate' },
  totalAdvanced: { band: 'advanced' },
  newPlayersThisWeek: { added: 'week' },
}

/** The selected card, derived from the filters: the one whose mapping is exactly what is set. */
function activeCard(filters: SavedPlayersFilters): StatKey | null {
  const keys = Object.keys(CARD_FILTERS) as StatKey[]
  return (
    keys.find((key) => {
      const mapping = CARD_FILTERS[key]
      return (
        filters.search === '' &&
        FILTER_KEYS.every((f) => filters[f] === (mapping[f] ?? DEFAULT_SAVED_PLAYERS_FILTERS[f]))
      )
    }) ?? null
  )
}

/** The card and dialog read "Added by the club" for null. */
const joinedViaProp = (via: 'club' | 'session' | 'added' | undefined) =>
  via === 'club' || via === 'session' ? via : null

/** Where each saved player is in the live session, from its roster, matches and courts. */
function LiveStates({
  sessionId,
  children,
}: {
  sessionId: string
  children: (states: LiveStates) => React.ReactNode
}) {
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const matches = useSessionMatches(sessionId)
  const states: LiveStates = {}
  const courtLabel = (id: string) => session.data?.courts.find((c) => c.id === id)?.label ?? ''
  for (const entry of roster.data?.roster ?? []) {
    const match = matches.data?.find(
      (m) => m.state === 'active' && [...m.teamA, ...m.teamB].includes(entry.id),
    )
    if (match) {
      states[entry.clubPlayerId] = {
        kind: 'playing',
        text: `Playing · ${match.courtIds.map(courtLabel).filter(Boolean).join(' + ')}`,
      }
    } else if (entry.present) {
      states[entry.clubPlayerId] = { kind: 'waiting', text: 'At the session' }
    }
  }
  return children(states)
}

/** Q-SAVED-PLAYERS: search and filters in the URL, A–Z groups with an index rail, profile and invite dialogs. */
export function SavedPlayers() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const filters = readFilters(params)
  const nowCard = useNowCard()
  const live = nowCard.data?.live ?? null

  const stats = useSavedPlayerStats()
  const all = useClubPlayers()
  const list = useClubPlayers({
    search: filters.search || undefined,
    band: filters.band,
    city: filters.city,
    added: filters.added,
    account: filters.status,
    rightNow: filters.live,
  })

  const [profileId, setProfileId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const setFilters = (next: SavedPlayersFilters) =>
    router.replace(`${pathname}${writeFilters(next)}`, { scroll: false })
  const activeFilters = FILTER_KEYS.filter(
    (key) => filters[key] !== DEFAULT_SAVED_PLAYERS_FILTERS[key],
  ).length

  const selectCard = (key: StatKey) =>
    setFilters(
      activeCard(filters) === key && key !== 'totalPlayers'
        ? DEFAULT_SAVED_PLAYERS_FILTERS
        : { ...DEFAULT_SAVED_PLAYERS_FILTERS, ...CARD_FILTERS[key] },
    )

  const players = list.data?.players ?? []
  const groups = list.data?.groups ?? {}
  const letters = Object.keys(groups).sort(
    (a, b) => Number(a === '#') - Number(b === '#') || a.localeCompare(b),
  )
  const cities = [
    ...new Set((all.data?.players ?? []).map((p) => registeredCity(p.rtrId)).filter(Boolean)),
  ].sort() as string[]
  const byId = (id: string | null) =>
    players.find((p) => p.id === id) ?? all.data?.players.find((p) => p.id === id)
  const photo = usePhotoViewer()
  const profile = byId(profileId)
  const profileStats = useClubPlayerYearStats(profileId)
  const actions = usePlayerProfileActions(profile, {
    hideProfile: () => setProfileId(null),
    showProfile: setProfileId,
    closeProfile: () => setProfileId(null),
  })
  const profilePhotoUrl = profile
    ? profilePictureSrc(
        profile.picture,
        profile.playerId ?? profile.id,
        profile.pictureName ?? profile.fullName,
      )
    : undefined

  const jump = (letter: string) => {
    const heading = document.getElementById(letterHeadingId(letter))
    if (!heading) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heading.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    heading.focus({ preventScroll: true })
  }

  const render = (liveStates: LiveStates) => (
    <main className="flex flex-col gap-5 px-page pt-5 pb-[120px]">
      <Breadcrumb label="Home" href="/" linkAs={Link} />
      <PageHeader
        title="Saved players"
        description={
          all.data ? `${all.data.players.length} players this club has played with` : undefined
        }
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add player
          </Button>
        }
      />
      {stats.isError ? (
        <QueryError query={stats} title="Couldn't load saved player statistics." />
      ) : (
        <SavedPlayerStatsCarousel
          stats={stats.data}
          activeKey={activeCard(filters)}
          onSelectCard={selectCard}
        />
      )}
      <SavedPlayersFilterBar
        value={filters}
        onChange={setFilters}
        cities={cities}
        shownCount={players.length}
        totalCount={all.data?.players.length ?? 0}
        liveSessionTitle={live?.title ?? null}
      />
      {list.isError ? (
        <QueryError query={list} title="Couldn't load saved players." />
      ) : list.isPending ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,140px),1fr))] gap-3">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-56 rounded-[14px]" />
          ))}
        </div>
      ) : players.length === 0 ? (
        <EmptyState
          title="No saved players match these filters."
          action={
            activeFilters || filters.search ? (
              <Button size="xs" onClick={() => setFilters(DEFAULT_SAVED_PLAYERS_FILTERS)}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="flex min-w-0 flex-col gap-5">
            {letters.map((letter) => (
              <LetterGroup key={letter} letter={letter} count={groups[letter]?.length ?? 0}>
                {(groups[letter] ?? []).map((p) => (
                  <SavedPlayerCard
                    key={p.id}
                    name={p.fullName}
                    photoUrl={profilePictureSrc(
                      p.picture,
                      p.playerId ?? p.id,
                      p.pictureName ?? p.fullName,
                    )}
                    nickname={p.nickname}
                    clubNickname={p.clubNickname}
                    identity={p.identity}
                    detailsRequired={p.detailsRequired}
                    level={p.suggestion}
                    live={liveStates[p.id]}
                    registeredCity={
                      registeredCity(p.rtrId) ??
                      (p.identity === 'pending' ? 'Lookup after sync' : null)
                    }
                    sessionsHere={p.sessionsHere}
                    addedLabel={shortDateLabel(p.addedAt)}
                    joinedVia={joinedViaProp(p.joinedVia)}
                    onOpenProfile={() => setProfileId(p.id)}
                    onInvite={
                      p.identity === 'guest' || p.identity === 'unclaimed'
                        ? () => actions.openInvite(p.id)
                        : undefined
                    }
                  />
                ))}
              </LetterGroup>
            ))}
          </div>
          <AlphabetIndex available={letters} onJump={jump} />
        </div>
      )}
      {profile ? (
        <PlayerProfileSheet
          open={profileId !== null}
          onOpenChange={(open) => {
            if (!open) setProfileId(null)
          }}
          name={profile.fullName}
          photoUrl={profilePhotoUrl}
          onPhotoClick={
            profilePhotoUrl
              ? () => photo.show({ src: profilePhotoUrl, name: profile.fullName })
              : undefined
          }
          bannerKey={profile.bannerKey}
          bannerImageUrl={profile.bannerImageUrl}
          identity={profile.identity}
          nickname={profile.nickname}
          clubNickname={profile.identity === 'registered' ? profile.clubNickname : undefined}
          level={profile.suggestion}
          registeredCity={registeredCity(profile.rtrId)}
          rtrId={profile.rtrId}
          profileHref={profile.rtrId ? rotraProfileUrl(profile.rtrId) : null}
          year={statsYear(Date.now())}
          stats={visibleStats(profileStats.data)}
          showStats={!isStatsHidden(profileStats.data)}
          statsLoading={profileStats.isPending}
          addedLabel={longDateLabel(profile.addedAt)}
          joinedVia={joinedViaProp(profile.joinedVia)}
          sessionsHere={profile.sessionsHere}
          phoneHidden={profile.phoneHidden}
          phoneOnFile={profile.hasPhone}
          emailOnFile={profile.emailOnFile}
          detailsRequired={profile.detailsRequired}
          {...actions.profileProps(profile)}
        />
      ) : null}
      {photo.viewerProps ? <PhotoViewer {...photo.viewerProps} /> : null}
      {actions.sheets}
      <AddPlayer open={adding} onOpenChange={setAdding} />
    </main>
  )

  return live ? <LiveStates sessionId={live.id}>{render}</LiveStates> : render({})
}
