'use client'

import { rotraProfileUrl } from '@rotra/data/app-origins'
import { registeredCity } from '@rotra/data/club-player/fetchers'
import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { useClubPlayerYearStats } from '@rotra/data/club-player/useClubPlayerYearStats'
import { useCreatePlayerInvite } from '@rotra/data/club-player/useCreatePlayerInvite'
import { statsYear } from '@rotra/data/player/rules'
import { isStatsHidden, selfCheckInMark, visibleStats } from '@rotra/data/public-session/rules'
import {
  expectedGames,
  ordinaryOpenSlots,
  slotCapacity,
} from '@rotra/data/queue-session/queueSession.rules'
import { reservedSlotsOf } from '@rotra/data/queue-session/types'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { useSessionPayments } from '@rotra/data/session-payment/useSessionPayments'
import { useFillOpenSlots } from '@rotra/data/session-roster/useFillOpenSlots'
import { useGiveSlot } from '@rotra/data/session-roster/useGiveSlot'
import { useReleaseReservedSlots } from '@rotra/data/session-roster/useReleaseReservedSlots'
import { useRemoveFromWaitlist } from '@rotra/data/session-roster/useRemoveFromWaitlist'
import { useRemoveRosterPlayer } from '@rotra/data/session-roster/useRemoveRosterPlayer'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import { useSetAllPresence } from '@rotra/data/session-roster/useSetAllPresence'
import { useSetPresenceMany } from '@rotra/data/session-roster/useSetPresenceMany'
import { useSetRosterLevel } from '@rotra/data/session-roster/useSetRosterLevel'
import { useStepDownToWaitlist } from '@rotra/data/session-roster/useStepDownToWaitlist'
import { usePhotoViewer } from '@rotra/ui/hooks/use-photo-viewer'
import { PhotoViewer } from '@rotra/ui/photo-viewer'
import { PlayerProfileSheet } from '@rotra/ui/player-profile-sheet'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import {
  type RosterGroupBy,
  type RosterLevelTab,
  RosterPanel,
  type RosterPanelPlayer,
  type RosterView,
} from '@rotra/ui/roster-panel'
import { toast } from '@rotra/ui/toaster'
import { WaitlistPanel, type WaitlistPanelEntry } from '@rotra/ui/waitlist-panel'
import { useEffect, useRef, useState } from 'react'
import { AddPlayer } from '@/app/(operator)/_components/add-player/AddPlayer'
import { EditPlayer } from '@/app/(operator)/_components/edit-player/EditPlayer'
import { OverfillConfirm } from '@/app/(operator)/_components/overfill-confirm/OverfillConfirm'
import { usePlayerProfileActions } from '@/app/(operator)/_components/player-profile-actions/PlayerProfileActions'
import { QueryError } from '@/app/(operator)/_components/query-error/QueryError'
import { longDateLabel } from '@/lib/dates'

export type PreparationRosterProps = {
  sessionId: string
  /** Which preparation tab this instance fills */
  tab: 'roster' | 'waitlist'
}

const VIEWS_STORAGE_KEY = 'rotra-queue-roster-views'
const LEVEL_TABS: RosterLevelTab[] = ['all', 'advanced', 'intermediate', 'beginner', 'none']
const GROUP_BYS: RosterGroupBy[] = ['none', 'skill', 'avail', 'prior', 'profile', 'paid']
const VIEWS: RosterView[] = ['list', 'grid']

type RosterViews = { tab: RosterLevelTab; groupBy: RosterGroupBy; view: RosterView }
const DEFAULT_VIEWS: RosterViews = { tab: 'all', groupBy: 'none', view: 'list' }

/** Level tab, Group by and List | Grid are remembered on this device; storage may be unavailable. */
function readViews(): RosterViews {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEWS_STORAGE_KEY) ?? 'null')
    return {
      tab: LEVEL_TABS.includes(saved?.tab) ? saved.tab : DEFAULT_VIEWS.tab,
      groupBy: GROUP_BYS.includes(saved?.groupBy) ? saved.groupBy : DEFAULT_VIEWS.groupBy,
      view: VIEWS.includes(saved?.view) ? saved.view : DEFAULT_VIEWS.view,
    }
  } catch {
    return DEFAULT_VIEWS
  }
}

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/**
 * Q-ROSTER in preparation: the Roster and levels tab (RosterPanel) or the Waitlist tab
 * (WaitlistPanel) on useSessionRoster and the roster mutations. Level changes save immediately;
 * removing is immediate with its toast and no dialog. Pictures open PlayerProfileSheet; Add player
 * opens the shared AddPlayer container. While the session or roster loads the panels show Skeleton
 * rows; every mutation toasts its result (offline adds say "Saved on this device, waiting to sync")
 * or its error, and a refused change leaves the roster as it was. Move to waitlist (#735) is on
 * every row and card; the pencil (before Start) opens EditPlayer in the preparing mode (Club
 * nickname and Handicap); the summary carries expected games; Give slot anyway on a full roster asks
 * OverfillConfirm first.
 */
export function PreparationRoster({ sessionId, tab }: PreparationRosterProps) {
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const clubPlayers = useClubPlayers()
  // A guest's invite link is their own: registering through it claims that record
  // (D-2026-11-18-07). One link per guest while this screen stays open, since making a new link
  // cancels the earlier one.
  const invite = useCreatePlayerInvite()
  const inviteLinks = useRef(new Map<string, Promise<string>>())
  const inviteLinkFor = (clubPlayerId: string) => () => {
    const known = inviteLinks.current.get(clubPlayerId)
    if (known) return known
    const link = invite.mutateAsync(clubPlayerId).then((result) => result.url)
    inviteLinks.current.set(clubPlayerId, link)
    link.catch(() => inviteLinks.current.delete(clubPlayerId))
    return link
  }
  const setLevel = useSetRosterLevel()
  const setPresence = useSetPresenceMany(sessionId, {
    onSuccess: (result) => toast(result.message),
    onError: (error) => toast.error(errorMessage(error)),
  })
  const setAllPresence = useSetAllPresence()
  const remove = useRemoveRosterPlayer()
  const removing = useRef(new Set<string>())
  const giveSlot = useGiveSlot()
  const fillOpenSlots = useFillOpenSlots()
  const releaseReserved = useReleaseReservedSlots()
  const removeFromWaitlist = useRemoveFromWaitlist()
  const stepDown = useStepDownToWaitlist()
  const steppingDown = useRef(new Set<string>())
  /** Give slot anyway on a full roster waits for D-OVERFILL (#735) */
  const [overfillWaiter, setOverfillWaiter] = useState<string | null>(null)
  const payments = useSessionPayments(sessionId)
  const [views, setViews] = useState<RosterViews>(DEFAULT_VIEWS)
  useEffect(() => setViews(readViews()), [])
  const updateViews = (patch: Partial<RosterViews>) => {
    const next = { ...views, ...patch }
    setViews(next)
    try {
      localStorage.setItem(VIEWS_STORAGE_KEY, JSON.stringify(next))
    } catch {}
  }
  const [addOpen, setAddOpen] = useState(false)
  const [profileId, setProfileId] = useState<string | null>(null)
  /** Edit player before Start (mockup change 2026-11-27): the roster id whose sheet is open */
  const [editFor, setEditFor] = useState<string | null>(null)

  const options = {
    onSuccess: (result: { message: string }) => toast(result.message),
    onError: (error: unknown) => toast.error(errorMessage(error)),
  }

  const s = session.data
  const byClubPlayer = (id: string) => clubPlayers.data?.players.find((p) => p.id === id)
  const rosterList = roster.data?.roster ?? []
  const waitlist = roster.data?.waitlist ?? []
  const capacity = s ? slotCapacity(s.courts.length, s.playersPerCourt) : 0
  // D-2026-12-03-01: reserved slots are counted apart; a prepared session may release them.
  const reservedSlots = s?.state === 'prepared' ? reservedSlotsOf(s) : 0
  const ordinaryOpen = ordinaryOpenSlots(capacity, rosterList.length, reservedSlots)

  const paidByClubPlayer = new Map(
    (payments.data?.players ?? []).map((p) => [p.clubPlayerId, p.paid != null] as const),
  )
  const players: RosterPanelPlayer[] = rosterList.map((r) => {
    const p = byClubPlayer(r.clubPlayerId)
    // The Queue Master's last action wins; hide the mark while a presence change is still saving.
    const mark = setPresence.pending.has(r.id) ? null : selfCheckInMark(r)
    return {
      id: r.id,
      name: r.nameSnapshot,
      nickname: r.nicknameSnapshot,
      clubNickname: p?.identity === 'registered' ? r.clubNickname : undefined,
      photoUrl: p
        ? profilePictureSrc(p.picture, p.playerId ?? p.id, p.pictureName ?? p.fullName)
        : undefined,
      identity: p?.identity ?? 'guest',
      suggestion: p?.suggestion ?? null,
      level: r.level,
      present: r.present,
      presencePending: setPresence.pending.has(r.id),
      paid: paidByClubPlayer.get(r.clubPlayerId),
      returning: r.hasPlayedAtClubBefore,
      selfCheckedInAt: mark?.kind === 'checked-in' ? mark.at : null,
      leftAt: mark?.kind === 'left' ? mark.at : null,
    }
  })
  const entries: WaitlistPanelEntry[] = waitlist.map((w) => {
    const p = byClubPlayer(w.clubPlayerId)
    return {
      id: w.id,
      name: p?.fullName ?? '…',
      photoUrl: p
        ? profilePictureSrc(p.picture, p.playerId ?? p.id, p.pictureName ?? p.fullName)
        : undefined,
      level: w.level,
      waitingSinceLabel: time(w.addedAt),
    }
  })
  const overfillEntry = entries.find((w) => w.id === overfillWaiter)
  const giveSlotTo = (waitlistId: string, useReservedSlot = false) =>
    giveSlot.mutate(
      { sessionId, waitlistId, ...(useReservedSlot ? { useReservedSlot } : {}) },
      options,
    )
  const photo = usePhotoViewer()
  const profile = profileId ? byClubPlayer(profileId) : undefined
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
  // D-PARTICIPANT-PROFILE: on this roster, the badge reads the session level and Tonight shows
  // Free or Away (no matches before the start).
  const profileEntry = profile ? rosterList.find((r) => r.clubPlayerId === profile.id) : undefined
  const editEntry = s?.state === 'prepared' ? rosterList.find((r) => r.id === editFor) : undefined
  const editClubPlayer = editEntry ? byClubPlayer(editEntry.clubPlayerId) : undefined
  const openProfileFromRoster = (rosterId: string) => {
    const r = rosterList.find((r) => r.id === rosterId)
    if (r) setProfileId(r.clubPlayerId)
  }
  const openProfileFromWaitlist = (waitlistId: string) => {
    const w = waitlist.find((w) => w.id === waitlistId)
    if (w) setProfileId(w.clubPlayerId)
  }

  if (session.isError || roster.isError)
    return (
      <QueryError
        query={session.isError ? session : roster}
        title={session.isError ? "Couldn't load this session." : "Couldn't load the roster."}
      />
    )
  const loading = !s || !roster.data

  return (
    <>
      {tab === 'roster' ? (
        <RosterPanel
          loading={loading}
          players={players}
          capacity={capacity}
          waitlistCount={waitlist.length}
          reservedSlots={reservedSlots}
          waitlistFillable={waitlist.filter((w) => w.level).length}
          releasePending={releaseReserved.isPending}
          onReleaseReserved={(count) =>
            releaseReserved.mutate({ sessionId, count, operationId: crypto.randomUUID() }, options)
          }
          levelTab={views.tab}
          onLevelTabChange={(tab) => updateViews({ tab })}
          groupBy={views.groupBy}
          onGroupByChange={(groupBy) => updateViews({ groupBy })}
          view={views.view}
          onViewChange={(view) => updateViews({ view })}
          levelsLocked={s ? s.state !== 'prepared' : false}
          readOnly={s?.state === 'active'}
          showPresence={s ? s.state !== 'prepared' : false}
          onMarkAllPresent={() => setAllPresence.mutate({ sessionId, present: true }, options)}
          onMarkAllAbsent={() => setAllPresence.mutate({ sessionId, present: false }, options)}
          onAddPlayer={() => {
            void setPresence.flush().then(() => setAddOpen(true))
          }}
          onOpenProfile={openProfileFromRoster}
          onLevelChange={(rosterId, level) =>
            setLevel.mutate({ sessionId, rosterId, level }, options)
          }
          onPresentChange={setPresence.set}
          expectedGames={s ? expectedGames(s, s.courts.length, rosterList.length) : undefined}
          onStepDown={(rosterId) => {
            if (steppingDown.current.has(rosterId)) return
            steppingDown.current.add(rosterId)
            stepDown.mutate(
              { sessionId, rosterId, operationId: crypto.randomUUID() },
              { ...options, onSettled: () => steppingDown.current.delete(rosterId) },
            )
          }}
          onEdit={s?.state === 'prepared' ? setEditFor : undefined}
          onRemove={(rosterId) => {
            if (removing.current.has(rosterId)) return
            removing.current.add(rosterId)
            remove.mutate(
              { sessionId, rosterId },
              { ...options, onSettled: () => removing.current.delete(rosterId) },
            )
          }}
        />
      ) : (
        <WaitlistPanel
          loading={loading}
          isPending={giveSlot.isPending || fillOpenSlots.isPending || removeFromWaitlist.isPending}
          serverError={
            giveSlot.error || fillOpenSlots.error || removeFromWaitlist.error
              ? errorMessage(giveSlot.error ?? fillOpenSlots.error ?? removeFromWaitlist.error)
              : undefined
          }
          entries={entries}
          rosterCount={rosterList.length}
          courtCount={s?.courts.length ?? 0}
          playersPerCourt={s?.playersPerCourt ?? 0}
          reservedSlots={reservedSlots}
          onFillOpenSlots={() => fillOpenSlots.mutate(sessionId, options)}
          onGiveSlot={(waitlistId, choice) => {
            // Give a reserved slot (D-2026-12-03-01): no overfill question, the slot is held.
            if (choice?.useReservedSlot) giveSlotTo(waitlistId, true)
            else if (ordinaryOpen === 0 && rosterList.length >= capacity)
              setOverfillWaiter(waitlistId)
            else giveSlotTo(waitlistId)
          }}
          onRemove={(waitlistId) => removeFromWaitlist.mutate({ sessionId, waitlistId }, options)}
          onOpenProfile={openProfileFromWaitlist}
        />
      )}
      {s ? (
        <OverfillConfirm
          target={overfillEntry ? { name: overfillEntry.name } : null}
          session={s}
          rosterCount={rosterList.length}
          capacity={capacity}
          onCancel={() => setOverfillWaiter(null)}
          onAddAnyway={() => {
            setOverfillWaiter(null)
            if (overfillEntry) giveSlotTo(overfillEntry.id)
          }}
        />
      ) : null}
      <AddPlayer sessionId={sessionId} open={addOpen} onOpenChange={setAddOpen} />
      {editEntry ? (
        <EditPlayer
          sessionId={sessionId}
          mode="preparing"
          entry={editEntry}
          clubPlayer={editClubPlayer}
          photoUrl={
            editClubPlayer
              ? profilePictureSrc(
                  editClubPlayer.picture,
                  editClubPlayer.playerId ?? editClubPlayer.id,
                  editClubPlayer.pictureName ?? editClubPlayer.fullName,
                )
              : undefined
          }
          onClose={() => setEditFor(null)}
        />
      ) : null}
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
          tonightLevel={profileEntry?.level}
          tonight={null}
          registeredCity={registeredCity(profile.rtrId)}
          rtrId={profile.rtrId}
          profileHref={profile.rtrId ? rotraProfileUrl(profile.rtrId) : null}
          year={statsYear(Date.now())}
          stats={visibleStats(profileStats.data)}
          showStats={!isStatsHidden(profileStats.data)}
          statsLoading={profileStats.isPending}
          addedLabel={longDateLabel(profile.addedAt)}
          sessionsHere={profile.sessionsHere}
          phoneHidden={profile.phoneHidden}
          phoneOnFile={profile.hasPhone}
          emailOnFile={profile.emailOnFile}
          detailsRequired={profile.detailsRequired}
          getInviteLink={profile.identity === 'guest' ? inviteLinkFor(profile.id) : undefined}
          {...actions.profileProps(profile)}
        />
      ) : null}
      {actions.sheets}
      {photo.viewerProps ? <PhotoViewer {...photo.viewerProps} /> : null}
    </>
  )
}
