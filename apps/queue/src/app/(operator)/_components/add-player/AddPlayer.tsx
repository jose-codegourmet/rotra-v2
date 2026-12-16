'use client'

import { useAddDirectoryPlayerToClub } from '@rotra/data/club-player/useAddDirectoryPlayerToClub'
import { useAddNewSavedPlayer } from '@rotra/data/club-player/useAddNewSavedPlayer'
import { useClubPlayers } from '@rotra/data/club-player/useClubPlayers'
import { useSetClubPlayerPicture } from '@rotra/data/club-player/useSetClubPlayerPicture'
import { useConnectivity } from '@rotra/data/connectivity/useConnectivity'
import { MockError } from '@rotra/data/mock/errors'
import type { PlayingLevel } from '@rotra/data/player/types'
import { ordinaryOpenSlots, slotCapacity } from '@rotra/data/queue-session/queueSession.rules'
import { reservedSlotsOf, sessionLevelRestriction } from '@rotra/data/queue-session/types'
import { useQueueSession } from '@rotra/data/queue-session/useQueueSession'
import { flushSessionRoster } from '@rotra/data/session-roster/flushSessionRoster'
import { levelRestrictionBlockFor } from '@rotra/data/session-roster/levelRestriction.rules'
import type { RosterAddPlacement } from '@rotra/data/session-roster/mutations'
import type { OtherSession } from '@rotra/data/session-roster/oneSession.rules'
import {
  checkOtherSession,
  type OtherSessionQuestion,
} from '@rotra/data/session-roster/otherSessionCheck'
import { ROSTER_DUPLICATE_ERROR } from '@rotra/data/session-roster/sessionRoster.rules'
import { useAddDirectoryPlayerToSession } from '@rotra/data/session-roster/useAddDirectoryPlayerToSession'
import { useAddNewPlayerToSession } from '@rotra/data/session-roster/useAddNewPlayerToSession'
import { useAddSavedPlayerToSession } from '@rotra/data/session-roster/useAddSavedPlayerToSession'
import { usePlayerLookup } from '@rotra/data/session-roster/usePlayerLookup'
import { useSessionRoster } from '@rotra/data/session-roster/useSessionRoster'
import {
  type AddPlayerCandidate,
  type AddPlayerClubConfirmInput,
  type AddPlayerConfirmInput,
  type AddPlayerPlacement,
  AddPlayerSheet,
} from '@rotra/ui/add-player-sheet'
import type { ClubPictureChoice } from '@rotra/ui/club-picture-field'
import type {
  NewPlayerFormValues,
  NewSavedPlayerFormValues,
} from '@rotra/ui/forms/new-player-form/schema'
import { profilePictureSrc } from '@rotra/ui/profile-picture'
import { toast } from '@rotra/ui/toaster'
import { useEffect, useRef, useState } from 'react'
import { OverfillConfirm } from '@/app/(operator)/_components/overfill-confirm/OverfillConfirm'

export type AddPlayerProps = {
  /** The session to add to. Without one (Saved players), the sheet saves to the club's saved players only. */
  sessionId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.'

/** "#214" from the mock lookup reads "Rank 214" on the sheet; "Not ranked" reads "Not ranked yet". */
const rankLabel = (label: string) =>
  label.startsWith('#') ? `Rank ${Number(label.slice(1)).toLocaleString()}` : 'Not ranked yet'

const EMAIL_SAVED = /^That email is already (.+) in your saved players\.$/

/**
 * "That email is already NAME in your saved players." refuses a new player's email: NAME shows under
 * the email field (the form's emailSavedAs), not as a second notice or toast.
 */
const emailSavedName = (error: unknown) =>
  error instanceof MockError && error.fieldErrors?.email
    ? EMAIL_SAVED.exec(error.fieldErrors.email)?.[1]
    : undefined

/** #1019: a refused social link ("That social link is already NAME…") shows under its field. */
const socialLinkFieldError = (error: unknown) =>
  error instanceof MockError ? error.fieldErrors?.socialLink : undefined

/** A refused phone ("NAME already has this number.") shows under its field. */
const phoneFieldError = (error: unknown) =>
  error instanceof MockError ? error.fieldErrors?.phone : undefined

/**
 * What both contexts share: the Player Information lookup (exact RTR ID, email or social link), the status line,
 * addedCount and the refusal. A conflict for which `returnsToList` says so is final for that pick:
 * the sheet returns to the list. A failed save (retryable, offline) keeps the card or form with what
 * was typed.
 */
/** Player Information search waits this long after the last keystroke before it looks up. */
const DIRECTORY_SEARCH_DEBOUNCE_MS = 300

function useAddSheet(open: boolean, returnsToList: (error: unknown) => boolean) {
  const submitting = useRef(false)
  const offline = !useConnectivity().online
  const [query, setQuery] = useState('')
  // The name search applies once typing pauses, so a quick "paolo" is one lookup, not five.
  const [appliedQuery, setAppliedQuery] = useState('')
  useEffect(() => {
    if (query === appliedQuery) return
    const timer = setTimeout(() => setAppliedQuery(query), DIRECTORY_SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, appliedQuery])
  const lookup = usePlayerLookup(appliedQuery)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const [addedCount, setAddedCount] = useState(0)
  const [serverError, setServerError] = useState<string | undefined>()
  const [errorReturnsToList, setErrorReturnsToList] = useState(false)
  const [emailSavedAs, setEmailSavedAs] = useState<string | undefined>()
  const [socialLinkError, setSocialLinkError] = useState<string | undefined>()
  const [phoneError, setPhoneError] = useState<string | undefined>()

  // A fresh sheet each time it opens: Cancel until someone is added, no stale status line.
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setLastAdded(null)
      setAddedCount(0)
      setServerError(undefined)
      setEmailSavedAs(undefined)
      setSocialLinkError(undefined)
      setPhoneError(undefined)
      setQuery('')
    }
  }

  // The one exact match, or none. Another club's unclaimed player (ownNameRequired) has no name,
  // picture, level or rank to show: the sheet reads "Not registered yet" and asks for this club's name.
  // The one exact match, or (D-2026-11-23-01) the unclaimed players whose name matches. Another
  // club's unclaimed player shows the first club's name and picture; this club enters its own name.
  const found = lookup.data?.player
  const directoryResults: AddPlayerCandidate[] = (
    found ? [found] : (lookup.data?.matches ?? [])
  ).map((p) => ({
    id: p.id,
    name: p.fullName,
    nickname: p.nickname,
    photoUrl: profilePictureSrc(p.picture, p.id, p.fullName),
    rtrId: p.rtrId,
    identity: p.identity,
    suggestion: p.suggestion,
    phoneHidden: p.phoneHidden,
    ownNameRequired: p.ownNameRequired,
    rankLabel: p.ownNameRequired ? undefined : rankLabel(p.rankLabel),
  }))

  const options = {
    onSettled: () => {
      submitting.current = false
    },
    onSuccess: (result: { message: string }) => {
      setServerError(undefined)
      setLastAdded(result.message)
      setAddedCount((n) => n + 1)
      toast(result.message)
    },
    onError: (error: unknown) => {
      const phoneRefused = phoneFieldError(error)
      if (phoneRefused) {
        setPhoneError(phoneRefused)
        setErrorReturnsToList(false)
        return
      }
      const linkError = socialLinkFieldError(error)
      if (linkError) {
        setSocialLinkError(linkError)
        setErrorReturnsToList(false)
        return
      }
      const savedAs = emailSavedName(error)
      if (savedAs) {
        setEmailSavedAs(savedAs)
        setErrorReturnsToList(false)
        return
      }
      const message = errorMessage(error)
      setErrorReturnsToList(returnsToList(error))
      setServerError(message)
      toast.error(message)
    },
  }
  /** Starts one add; false while another is still running. */
  const begin = () => {
    if (submitting.current) return false
    submitting.current = true
    setServerError(undefined)
    setEmailSavedAs(undefined)
    setSocialLinkError(undefined)
    setPhoneError(undefined)
    return true
  }

  /** Shows the level restriction warning in the sheet's error line (D-2026-11-19-12). */
  const warn = (message: string) => {
    setErrorReturnsToList(false)
    setServerError(message)
  }

  return {
    offline,
    begin,
    warn,
    options,
    sheet: {
      offline,
      onDirectorySearch: setQuery,
      directoryResults,
      directorySavedName: lookup.data?.savedName ?? undefined,
      newPlayerEmailSavedAs: emailSavedAs,
      newPlayerSocialLinkError: socialLinkError,
      newPlayerPhoneError: phoneError,
      directoryLoading:
        !offline && !!query && (query !== appliedQuery || (lookup.isFetching && !lookup.data)),
      serverErrorReturnsToList: errorReturnsToList,
      lastAdded,
      addedCount,
    },
    serverError,
  }
}

/**
 * Saves the Profile picture chosen on New player once the player exists (D-2026-11-09-12). A session
 * add lands with the roster batch, so that batch is sent first (`flushFirst`). If the upload fails
 * the player stays saved and the toast says to set the picture in Edit details.
 */
function useSaveNewPlayerPicture(flushFirst?: () => Promise<unknown>) {
  const setPicture = useSetClubPlayerPicture()
  return async (clubPlayerId: string, name: string, picture: ClubPictureChoice | null) => {
    if (!picture) return
    const fail = (error: unknown) =>
      toast.error(
        `${name.trim()} was saved, but the picture wasn't: ${errorMessage(error)} Set it in Edit details.`,
      )
    try {
      await flushFirst?.()
    } catch (error) {
      fail(error)
      return
    }
    setPicture.mutate(
      picture.kind === 'photo'
        ? { clubPlayerId, kind: 'photo', file: picture.file }
        : { clubPlayerId, kind: 'character', characterId: picture.characterId },
      { onError: fail },
    )
  }
}

/**
 * Q-ADD-PLAYER container. With a session it is shared by preparation (Add player) and the console
 * (Add late player): AddPlayerSheet on the saved, Player Information and new-player session adds.
 * Without one it is Saved players › Add player: the sheet's club context saves to the saved players
 * only. Either way the sheet stays open; every add toasts and bumps addedCount so the tab clears and
 * refocuses. Offline, new players save locally and the Player Information tab shows its notice; the
 * lookup never runs, so nothing spins.
 */
export function AddPlayer({ sessionId, ...props }: AddPlayerProps) {
  return sessionId ? (
    <SessionAddPlayer sessionId={sessionId} {...props} />
  ) : (
    <ClubAddPlayer {...props} />
  )
}

function SessionAddPlayer({
  sessionId,
  open,
  onOpenChange,
}: AddPlayerProps & { sessionId: string }) {
  const session = useQueueSession(sessionId)
  const roster = useSessionRoster(sessionId)
  const clubPlayers = useClubPlayers()
  const addSaved = useAddSavedPlayerToSession()
  const addDirectory = useAddDirectoryPlayerToSession()
  const addNew = useAddNewPlayerToSession()
  const add = useAddSheet(
    open,
    (error) =>
      error instanceof MockError &&
      error.kind === 'conflict' &&
      error.message === ROSTER_DUPLICATE_ERROR,
  )

  const s = session.data
  const rosterList = roster.data?.roster ?? []
  const waitlist = roster.data?.waitlist ?? []
  const capacity = s ? slotCapacity(s.courts.length, s.playersPerCourt) : 0
  // D-2026-12-03-01: the ordinary open slots and the reserved slots the Queue Master may hand out.
  const reservedSlots = s?.state === 'prepared' ? reservedSlotsOf(s) : 0
  const openSlots = ordinaryOpenSlots(capacity, rosterList.length, reservedSlots)
  const inSessionIds = [...rosterList, ...waitlist].map((p) => p.clubPlayerId)

  const savedPlayers: AddPlayerCandidate[] = (clubPlayers.data?.players ?? []).map((p) => ({
    id: p.id,
    name: p.fullName,
    nickname: p.nickname,
    clubNickname: p.clubNickname,
    photoUrl: profilePictureSrc(p.picture, p.playerId ?? p.id, p.pictureName ?? p.fullName),
    rtrId: p.rtrId,
    identity: p.identity,
    suggestion: p.suggestion,
    phoneHidden: p.phoneHidden,
    detailsRequired: p.detailsRequired,
  }))

  /** Asking whether the player is already in another session at this time (D-2026-11-29-02) */
  const checking = useRef(false)
  const [isChecking, setIsChecking] = useState(false)
  const isPending = isChecking || addSaved.isPending || addDirectory.isPending || addNew.isPending
  // The roster as it is when that answer arrives, not as it was when Add was pressed.
  const latest = useRef({ rosterList, capacity })
  useEffect(() => {
    latest.current = { rosterList, capacity }
  })
  /** D-OVERFILL (#735): the add waiting on Add anyway / Add to waitlist while the roster is full */
  const [overfill, setOverfill] = useState<{
    name: string
    run: (placement: RosterAddPlacement) => void
  } | null>(null)
  /**
   * D-2026-11-29-02: the add of a player already in another session at this time, waiting on the
   * same dialog. The full roster and the level restriction show there too, read live, so Add anyway
   * sends the flags for exactly what is on screen.
   */
  const [elsewhere, setElsewhere] = useState<{
    name: string
    level: PlayingLevel
    otherSession: OtherSession
    chosen?: AddPlayerPlacement
    run: (placement: RosterAddPlacement) => void
  } | null>(null)
  /** Why this level can't take a slot now; a reserved slot and the waitlist are never checked. */
  const levelBlockOf = (
    level: PlayingLevel,
    placement: RosterAddPlacement | undefined,
    list: typeof rosterList,
  ) =>
    placement?.toWaitlist || placement?.useReservedSlot
      ? null
      : levelRestrictionBlockFor(
          sessionLevelRestriction(s),
          level,
          list.map((r) => r.level),
        )
  /**
   * D-2026-11-19-12: a level outside the session's restriction (or into a full band) shows the
   * reason once; pressing the same add again adds anyway. Add to waitlist isn't checked.
   */
  const warned = useRef<string | null>(null)
  const guarded =
    (name: string, level: PlayingLevel, run: (placement: RosterAddPlacement) => void) =>
    (placement: RosterAddPlacement) => {
      const reason = levelBlockOf(level, placement, latest.current.rosterList)
      if (reason) {
        const key = `${name}|${level}`
        if (warned.current !== key) {
          warned.current = key
          add.warn(`${reason} Press it again to add ${name} anyway.`)
          return
        }
        warned.current = null
        run({ ...placement, allowOutsideLevels: true })
        return
      }
      warned.current = null
      run(placement)
    }
  /**
   * Runs the add now, or asks once first when the roster is already at the slot budget. In the
   * reserved state (D-2026-12-03-01) the sheet already asked: Use a reserved slot or Add to
   * waitlist. A player already in another session at this time always asks once first, whatever the
   * choice, with every warning in the one dialog.
   */
  const placeOrAsk = async (
    name: string,
    level: PlayingLevel,
    who: Omit<OtherSessionQuestion, 'sessionId'>,
    run: (placement: RosterAddPlacement) => void,
    chosen?: AddPlayerPlacement,
  ) => {
    if (checking.current) return
    checking.current = true
    setIsChecking(true)
    const otherSession = await checkOtherSession({ sessionId, ...who })
    checking.current = false
    setIsChecking(false)
    if (otherSession) {
      setElsewhere({ name, level, otherSession, chosen, run })
      return
    }
    const checked = guarded(name, level, run)
    const now = latest.current
    if (chosen?.useReservedSlot || chosen?.toWaitlist) checked(chosen)
    else if (now.rosterList.length >= now.capacity) setOverfill({ name, run: checked })
    else checked({})
  }

  const confirm = ({
    candidate,
    source,
    level,
    name,
    useReservedSlot,
    toWaitlist,
  }: AddPlayerConfirmInput) => {
    if (!s || !roster.data || !clubPlayers.data) return
    void placeOrAsk(
      candidate.name,
      level,
      // A guest has no identity across clubs: nothing to ask.
      candidate.identity === 'guest'
        ? {}
        : source === 'saved'
          ? { clubPlayerId: candidate.id }
          : { playerId: candidate.id },
      (placement) => {
        if (!add.begin()) return
        if (source === 'saved')
          addSaved.mutate(
            {
              sessionId,
              clubPlayerId: candidate.id,
              level,
              ...placement,
            },
            add.options,
          )
        else
          addDirectory.mutate(
            {
              sessionId,
              playerId: candidate.id,
              level,
              name,
              ...placement,
            },
            add.options,
          )
      },
      { useReservedSlot, toWaitlist },
    )
  }

  const savePicture = useSaveNewPlayerPicture(() => flushSessionRoster(sessionId))
  const submitNewPlayer = (
    values: NewPlayerFormValues,
    picture: ClubPictureChoice | null,
    chosen?: AddPlayerPlacement,
  ) => {
    if (!s || !roster.data) return
    void placeOrAsk(
      values.name.trim(),
      values.level,
      { email: values.email ?? undefined, socialLink: values.socialLink ?? undefined },
      (placement) => {
        if (!add.begin()) return
        addNew.mutate(
          {
            sessionId,
            name: values.name,
            nickname: values.nickname ?? undefined,
            gender: values.gender,
            email: values.email ?? undefined,
            socialLink: values.socialLink ?? undefined,
            phone: values.phone ?? undefined,
            level: values.level,
            ...placement,
          },
          {
            ...add.options,
            onSuccess: (result) => {
              add.options.onSuccess(result)
              void savePicture(result.data.clubPlayerId, values.name, picture)
            },
          },
        )
      },
      chosen,
    )
  }
  const answer = (placement: RosterAddPlacement) => {
    const pending = overfill
    setOverfill(null)
    pending?.run(placement)
  }
  // The other warnings for the player held elsewhere, as they are now: shown and sent together.
  const elsewhereFull =
    !!elsewhere &&
    !elsewhere.chosen?.useReservedSlot &&
    !elsewhere.chosen?.toWaitlist &&
    rosterList.length >= capacity
  const elsewhereBlock = elsewhere
    ? levelBlockOf(elsewhere.level, elsewhere.chosen, rosterList)
    : null
  const answerElsewhere = (placement: RosterAddPlacement) => {
    const pending = elsewhere
    setElsewhere(null)
    pending?.run({ ...pending.chosen, ...placement, allowOtherSession: true })
  }

  return (
    <>
      <AddPlayerSheet
        {...add.sheet}
        open={open}
        onOpenChange={onOpenChange}
        sessionTitle={s?.title ?? '…'}
        live={s?.state === 'active'}
        capacity={capacity}
        openSlots={openSlots}
        reservedSlots={reservedSlots}
        waitlistCount={waitlist.length}
        savedPlayers={savedPlayers}
        onSavedSearch={() => void clubPlayers.refetch()}
        savedSearching={clubPlayers.isRefetching}
        inSessionIds={inSessionIds}
        onConfirm={confirm}
        onSubmitNewPlayer={submitNewPlayer}
        isPending={isPending || session.isPending || roster.isPending || clubPlayers.isPending}
        serverError={
          add.serverError ??
          (session.error || roster.error || clubPlayers.error
            ? 'Could not load players. Close and reopen to retry.'
            : undefined)
        }
      />
      {s ? (
        <OverfillConfirm
          target={open && elsewhere ? { name: elsewhere.name } : null}
          session={s}
          rosterCount={rosterList.length}
          capacity={capacity}
          rosterFull={elsewhereFull}
          otherSession={elsewhere?.otherSession}
          levelBlock={elsewhereBlock}
          onCancel={() => setElsewhere(null)}
          onAddToWaitlist={elsewhereFull ? () => answerElsewhere({ toWaitlist: true }) : undefined}
          onAddAnyway={() =>
            answerElsewhere({
              ...(elsewhereFull ? { allowOverfill: true } : {}),
              ...(elsewhereBlock ? { allowOutsideLevels: true } : {}),
            })
          }
        />
      ) : null}
      {s ? (
        <OverfillConfirm
          target={open && overfill ? { name: overfill.name } : null}
          session={s}
          rosterCount={rosterList.length}
          capacity={capacity}
          onCancel={() => setOverfill(null)}
          onAddToWaitlist={() => answer({ toWaitlist: true })}
          onAddAnyway={() => answer({ allowOverfill: true })}
        />
      ) : null}
    </>
  )
}

/** Saved players › Add player: saves to the club's saved players only, never to a session. */
function ClubAddPlayer({ open, onOpenChange }: AddPlayerProps) {
  const addDirectory = useAddDirectoryPlayerToClub()
  const addNew = useAddNewSavedPlayer()
  // "NAME is already in your saved players" is final for that pick: back to the list.
  const add = useAddSheet(open, (error) => error instanceof MockError && error.kind === 'conflict')

  const confirm = ({ candidate, level, name }: AddPlayerClubConfirmInput) => {
    if (!add.begin()) return
    addDirectory.mutate({ playerId: candidate.id, level, name }, add.options)
  }

  const savePicture = useSaveNewPlayerPicture()
  const submitNewPlayer = (values: NewSavedPlayerFormValues, picture: ClubPictureChoice | null) => {
    if (!add.begin()) return
    addNew.mutate(
      {
        name: values.name,
        nickname: values.nickname,
        gender: values.gender,
        email: values.email,
        socialLink: values.socialLink,
        phone: values.phone,
        level: values.level,
      },
      {
        ...add.options,
        onSuccess: (result) => {
          add.options.onSuccess(result)
          void savePicture(result.data.clubPlayerId, values.name, picture)
        },
      },
    )
  }

  return (
    <AddPlayerSheet
      {...add.sheet}
      context="club"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={confirm}
      onSubmitNewPlayer={submitNewPlayer}
      isPending={addDirectory.isPending || addNew.isPending}
      serverError={add.serverError}
    />
  )
}
