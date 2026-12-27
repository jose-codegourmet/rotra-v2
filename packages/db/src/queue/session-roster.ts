import 'server-only'
import { formFromHistory } from '@rotra/data/match/win-chance'
import { sessionWeekday } from '@rotra/data/player/rules'
import { handicapSpotsOf, isHandicapSpot } from '@rotra/data/session-roster/handicap'
import { levelRestrictionBlockFor } from '@rotra/data/session-roster/levelRestriction.rules'
import {
  earlierHolds,
  otherSessionOf,
  otherSessionWarning,
} from '@rotra/data/session-roster/oneSession.rules'
import {
  normalizeSocialLink,
  SOCIAL_LINK_ERROR,
  socialLinkAlreadySaved,
} from '@rotra/schema/social-link'
import type { ClubContext } from '../auth/account-context'
import { prisma } from '../client/prisma'
import type { ClubPlayer, QueueSession, SessionWaitlistEntry } from '../generated/prisma/client'
import { notifySavedPlayer, notifyWaitlistPlace } from '../player/notification-events'
import {
  emailWords,
  normalizeEmail,
  openEntryByEmail,
  openEntryBySocialKey,
  pointRecordAt,
  registeredPlayerByEmail,
  resolveEmail,
  resolveSocialKey,
  savedRecordFor,
} from '../player/shared-entry'
import { ServiceError } from '../service/errors'
import { toIsoOrNull } from '../service/serialize'
import { ownDetailsJson, readOwnDetails } from './club-player-own-details'
import { joinRequestDto, levelRestrictionDto, rosterEntryDto, waitlistDto } from './dto'
import { countedGamesByEntry } from './finalization'
import { closeStaleMatchRequests } from './match-request-store'
import {
  type HoldIdentity,
  holdTargetOf,
  lockPlayersToPlace,
  noteCreatedEntry,
  PlayerLockNeeded,
  playerHoldsIn,
  requirePlayerLock,
} from './player-holds'
import {
  assessEntry,
  capacityOf,
  derivedId,
  fillFromWaitlist,
  isOffRoster,
  LIVE_ENTRY,
  levelCodeFor,
  levelIdFor,
  liveRoster,
  lockSession,
  mapDatabaseError,
  orderedWaitlist,
  ordinaryOpenOf,
  promoteWaiter,
  recomputeMinimum,
  requireSessionAccess,
  requireState,
  reservedSlotsHeld,
  rosterNamesFor,
  rosterNamesOf,
  type Tx,
  touchSession,
} from './session-store'

const E164 = /^\+[1-9][0-9]{7,14}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NEW_PLAYER_EMAIL_ERROR = 'Enter an email address, like name@example.com, or leave it empty.'

/** Bounds the runs of a roster command that keeps finding players it did not lock. */
const MAX_PLAYER_LOCK_ROUNDS = 5

/**
 * Runs a roster command on a locked session. Every roster change bumps the session revision and
 * recomputes a calculated minimum while prepared. `playersToPlace`, for an add or a confirm, names
 * who it may place (registered and unclaimed): their join locks come first, before the session row
 * (`lockPlayersToPlace`, D-2026-11-29-02). When the command finds, under the session lock, a player
 * whose lock it did not take (`PlayerLockNeeded`), it rolls back and runs again with that player
 * locked too; nothing of a rolled-back run is kept.
 */
async function rosterCommand<T>(
  context: ClubContext,
  sessionId: string,
  change: (tx: Tx, session: QueueSession) => Promise<T>,
  playersToPlace?: (tx: Tx) => Promise<(HoldIdentity | null)[]>,
) {
  const extra: string[] = []
  for (let round = 1; ; round++) {
    try {
      return await rosterCommandOnce(context, sessionId, change, playersToPlace, extra)
    } catch (error) {
      if (error instanceof PlayerLockNeeded && round < MAX_PLAYER_LOCK_ROUNDS) {
        extra.push(error.key)
        continue
      }
      mapDatabaseError(error)
    }
  }
}

/** One run of `rosterCommand`; `extra` are lock keys an earlier run found under the session lock. */
function rosterCommandOnce<T>(
  context: ClubContext,
  sessionId: string,
  change: (tx: Tx, session: QueueSession) => Promise<T>,
  playersToPlace: ((tx: Tx) => Promise<(HoldIdentity | null)[]>) | undefined,
  extra: string[],
) {
  return prisma.$transaction(async (tx) => {
    await lockPlayersToPlace(tx, extra, playersToPlace ? await playersToPlace(tx) : [])
    const session = await lockSession(tx, context, sessionId)
    await requireSessionAccess(context, session, tx)
    requireState(session, ['prepared', 'active'], 'This session is closed.')
    const result = await change(tx, session)
    // A match request naming anyone who stopped being present, or left the roster, closes.
    await closeStaleMatchRequests(tx, session.id)
    await recomputeMinimum(tx, await touchSession(tx, session))
    return result
  })
}

/*
 * One session at a time under simultaneous requests (D-2026-11-29-02): who an add or a confirm may
 * place across clubs, read before the session is locked so their join lock comes first (see
 * `rosterCommand`): a ROTRA account, else an unclaimed player's shared entry (`lockKeyOf`). Plain
 * reads; an id that is not one, or that matches nothing, is null (no lock), except a Player lookup id
 * that is no Player's, which is taken as a shared entry's (as `identityOf` does) and locked even when
 * it matches nothing; either way the command itself answers as it always did. A guest is null too:
 * never checked.
 */

/** Saved players: who the saved player is across clubs, if anyone. */
async function savedPlayerOf(
  tx: Tx,
  context: ClubContext,
  clubPlayerId: string,
): Promise<HoldIdentity | null> {
  if (!UUID_RE.test(clubPlayerId)) return null
  return tx.clubPlayer.findUnique({
    where: { clubId_id: { clubId: context.clubId, id: clubPlayerId } },
    select: { playerId: true, sharedEntryId: true },
  })
}

/** Player lookup: a ROTRA player, else the id is an unclaimed person's shared entry. */
async function directoryPlayerOf(tx: Tx, profileId: string): Promise<HoldIdentity | null> {
  if (!UUID_RE.test(profileId)) return null
  const player = await tx.player.findUnique({ where: { id: profileId }, select: { id: true } })
  return player
    ? { playerId: player.id, sharedEntryId: null }
    : { playerId: null, sharedEntryId: profileId }
}

/**
 * New player: the record a retry already made, else the open shared entry whose key its social link
 * is (the link decides who they are), else the registered player whose email it is
 * (`createClubPlayer` links them), else the open shared entry of that email. A new email or link
 * makes a new entry (`noteCreatedEntry`).
 */
async function newPlayerOf(
  tx: Tx,
  context: ClubContext,
  input: {
    operationId: string
    email?: string | null
    socialLink?: string | null
    clubPlayerId?: string | null
  },
): Promise<HoldIdentity | null> {
  const id =
    input.clubPlayerId && UUID_RE.test(input.clubPlayerId)
      ? input.clubPlayerId
      : await derivedId(input.operationId, 'club-player')
  const existing = await tx.clubPlayer.findUnique({
    where: { clubId_id: { clubId: context.clubId, id } },
    select: { playerId: true, sharedEntryId: true },
  })
  if (existing) return existing
  const entry = (found: { id: string } | null) =>
    found ? { playerId: null, sharedEntryId: found.id } : null
  if (input.socialLink?.trim()) {
    const link = normalizeSocialLink(input.socialLink.trim())
    return link ? entry(await openEntryBySocialKey(tx, link.key)) : null
  }
  const email = normalizeEmail(input.email?.trim() || '')
  if (!email) return null
  const playerId = await registeredPlayerByEmail(tx, email)
  if (playerId) return { playerId, sharedEntryId: null }
  return entry(await openEntryByEmail(tx, email))
}

/** A join request of the club: its Player (a guest's has none). A request never names an entry. */
async function requestPlayerOf(
  tx: Tx,
  context: ClubContext,
  requestId: string,
): Promise<HoldIdentity | null> {
  if (!UUID_RE.test(requestId)) return null
  const request = await tx.sessionJoinRequest.findUnique({
    where: { id: requestId },
    select: { clubId: true, playerId: true },
  })
  return request?.clubId === context.clubId
    ? { playerId: request.playerId, sharedEntryId: null }
    : null
}

/** An add of the roster batch, by its source. */
function addPlayerOf(
  tx: Tx,
  context: ClubContext,
  operation: Extract<RosterBatchOperation, { op: 'add' }>,
) {
  return operation.source === 'saved'
    ? savedPlayerOf(tx, context, operation.clubPlayerId)
    : operation.source === 'directory'
      ? directoryPlayerOf(tx, operation.playerId)
      : newPlayerOf(tx, context, operation)
}

async function waitlistPosition(tx: Tx, sessionId: string, entryId: string) {
  return (await orderedWaitlist(tx, sessionId)).findIndex((w) => w.id === entryId) + 1
}

/**
 * Add anyway / Add to waitlist on a full roster (#735, D-OVERFILL). `allowOverfill` is the Queue
 * Master's explicit choice to go past the slot budget (marked `over_budget_at`); `toWaitlist`
 * always waits. Neither keeps the budget rule.
 */
export type AddPlacement = {
  allowOverfill?: boolean
  toWaitlist?: boolean
  /**
   * Level restrictions (D-2026-11-19-12): the Queue Master's second press, after the warning, adds
   * or confirms a player outside the session's restriction (or into a full band). Without it such
   * a slot is refused with the reason. The waitlist is never checked.
   */
  allowOutsideLevels?: boolean
  /**
   * Use a reserved slot (D-2026-12-03-01): the Queue Master assigns one of the session's reserved
   * slots. Prepared sessions only, while a reserved slot is left (otherwise `conflict`); the slot
   * skips the level bands and the reserved count drops by one in the same transaction.
   */
  useReservedSlot?: boolean
  /**
   * One session at a time (D-2026-11-29-02): Add anyway for a player who already has a place or a
   * pending request in another session at this time. Without it the add is refused as a warning
   * (`otherSession`), which says only whether the other session is another club's or this club's.
   * Checked for a slot, a reserved slot and the waitlist alike. A guest is never checked.
   */
  allowOtherSession?: boolean
}

/**
 * Takes one reserved slot (D-2026-12-03-01): refused unless the session is prepared and a reserved
 * slot is still unassigned; the count drops by one. The caller holds the session lock.
 */
async function takeReservedSlot(tx: Tx, session: QueueSession) {
  if (session.state !== 'prepared')
    throw new ServiceError('conflict', {
      reservedSlots: 'Only a prepared session has reserved slots.',
    })
  if ((await reservedSlotsHeld(tx, session.id)) < 1)
    throw new ServiceError('conflict', { reservedSlots: 'No reserved slots are left.' })
  await tx.queueSession.update({
    where: { id: session.id },
    data: { reservedSlots: { decrement: 1 } },
  })
}

/**
 * Level restrictions on slots (D-2026-11-19-12): why a player of this level can't take a slot in the
 * session now, or null. Counts the live roster by band; the caller holds the session lock.
 * `excludeEntryId` leaves one entry out of the count: a live entry changing its own level
 * (D-2026-12-14-01) doesn't take a second slot in its band.
 */
export async function levelRestrictionBlockIn(
  tx: Tx,
  session: QueueSession,
  skillLevelId: number | null,
  excludeEntryId?: string,
) {
  if (session.levelRestriction === 'all' || skillLevelId == null) return null
  return levelRestrictionBlockFor(
    levelRestrictionDto(session),
    levelCodeFor(skillLevelId),
    (await liveRoster(tx, session.id))
      .filter((entry) => entry.id !== excludeEntryId)
      .map((entry) => levelCodeFor(entry.skillLevelId)),
  )
}

/**
 * Places a club player: a slot while one is open, otherwise the waitlist. `toWaitlist` (a Be
 * waitlisted request, D-2026-11-11-02, or Add to waitlist) always gives the waitlist place, even
 * during play; `allowOverfill` (Add anyway, #735) gives the slot beyond the budget. Refuses a
 * player already live on the roster or waiting. Concurrent admissions are serialized by the session
 * lock, so they cannot exceed capacity without `allowOverfill`. A slot outside the session's level
 * restriction (D-2026-11-19-12) is refused with the reason unless `allowOutsideLevels`; a retry of
 * an operation that already placed the player is never re-checked. "Open" means an ordinary open
 * slot (D-2026-12-03-01): slots − live roster − reserved slots; `useReservedSlot` takes a reserved
 * slot instead (prepared only, one must be left), skipping the band check and never over budget.
 *
 * One session at a time (D-2026-11-29-02): a player held in another session at this time is refused
 * with the warning unless `allowOtherSession`; `heldBefore` (a join request's time) leaves out every
 * hold that began later, because the earliest request holds the player. Both warnings that apply
 * are sent together. Repeat-safe on `operationId`.
 */
async function place(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  clubPlayer: ClubPlayer,
  skillLevelId: number,
  operationId: string,
  addedAt: Date,
  toWaitlist = false,
  allowOverfill = false,
  allowOutsideLevels = false,
  useReservedSlot = false,
  allowOtherSession = false,
  heldBefore: Date | null = null,
) {
  const waitlistId = await derivedId(operationId, 'waitlist')
  // A retry of the same operation returns what it already did.
  const admitted = await tx.clubAssessment.findUnique({ where: { sourceOperationId: operationId } })
  if (admitted) {
    const entry = await tx.sessionPlayer.findUniqueOrThrow({
      where: { id: admitted.sessionPlayerId },
    })
    return {
      rosterEntry: rosterEntryDto(entry, await rosterNamesFor(tx, clubPlayer.id)),
      waitlist: null,
    }
  }
  const waiting = await tx.sessionWaitlistEntry.findUnique({
    where: { sessionId_clubPlayerId: { sessionId: session.id, clubPlayerId: clubPlayer.id } },
  })
  if (waiting?.id === waitlistId)
    return {
      rosterEntry: null,
      waitlist: waitlistDto(waiting, await waitlistPosition(tx, session.id, waiting.id)),
    }
  const live = await tx.sessionPlayer.findUnique({
    where: { sessionId_clubPlayerId: { sessionId: session.id, clubPlayerId: clubPlayer.id } },
  })
  if (waiting || (live && !live.releasedAt))
    throw new ServiceError('conflict', {
      player: 'This player is already on the roster or waitlist.',
    })

  const reserved = !toWaitlist && useReservedSlot
  const rosterCount = (await liveRoster(tx, session.id)).length
  const capacity = await capacityOf(tx, session)
  // Every ordinary slot taken: the reserved slots still held do not count as open.
  const ordinaryFull = rosterCount + (await reservedSlotsHeld(tx, session.id)) >= capacity
  const waits = toWaitlist || (ordinaryFull && !allowOverfill && !reserved)
  // Only for a player whose join lock this transaction took first (`requirePlayerLock`): otherwise
  // the roster command runs again with it.
  if (!allowOtherSession) requirePlayerLock(tx, clubPlayer)
  const otherSession = allowOtherSession
    ? null
    : otherSessionOf(
        earlierHolds(
          await playerHoldsIn(tx, clubPlayer, holdTargetOf(session), new Date()),
          heldBefore?.getTime(),
        ),
        session.clubId,
      )
  // A reserved slot ignores the bands (D-2026-12-03-01); the waitlist is never checked.
  const levelBlock =
    waits || reserved || allowOutsideLevels
      ? null
      : await levelRestrictionBlockIn(tx, session, skillLevelId)
  // Refused: the transaction rolls back, so nothing of this add or confirm is kept.
  if (otherSession || levelBlock)
    throw new ServiceError('forbidden', {
      ...(otherSession
        ? { otherSession: otherSessionWarning(clubPlayer.displayName, otherSession) }
        : {}),
      ...(levelBlock ? { levelRestriction: levelBlock } : {}),
    })

  const waiter = await tx.sessionWaitlistEntry.create({
    data: {
      id: waitlistId,
      clubId: context.clubId,
      sessionId: session.id,
      clubPlayerId: clubPlayer.id,
      skillLevelId,
      addedAt,
    },
  })
  if (waits) {
    const position = await waitlistPosition(tx, session.id, waiter.id)
    await notifyWaitlistPlace(tx, session, clubPlayer.playerId, waiter.id, position)
    return { rosterEntry: null, waitlist: waitlistDto(waiter, position) }
  }
  // Refused when no reserved slot is left.
  if (reserved) await takeReservedSlot(tx, session)
  // Over budget only when the roster itself is at the slot budget (Add anyway, #735).
  const entry = await promoteWaiter(
    tx,
    context,
    session,
    waiter,
    operationId,
    new Date(),
    !reserved && rosterCount >= capacity,
  )
  return {
    rosterEntry: rosterEntryDto(entry, await rosterNamesFor(tx, clubPlayer.id)),
    waitlist: null,
  }
}

/**
 * A club member's direct join from the session page (D-2026-11-12-02, #764): the same placement a
 * confirmed join request gets (`place`: a slot while one is open and `toWaitlist` is false, else the
 * waitlist), with the member's saved level as the admission's assessment, so Queue's sync, revisions
 * and roster counts see it exactly like a confirmed request. The caller holds the session lock and
 * bumps the revision. No join request row is written.
 */
export function placeClubMember(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  clubPlayer: ClubPlayer,
  skillLevelId: number,
  operationId: string,
  now: Date,
  toWaitlist: boolean,
) {
  // No level restriction check here (D-2026-11-19-12): the Player's own join ran it before this
  // call, and a host is the Queue Master's own pick. The same goes for one session at a time
  // (D-2026-11-29-02): the Player's own refusal belongs to the join itself.
  return place(
    tx,
    context,
    session,
    clubPlayer,
    skillLevelId,
    operationId,
    now,
    toWaitlist,
    false,
    true,
    false,
    true,
  )
}

/**
 * Adds a saved club player to the session (Q-ROSTER · Saved players). An unclaimed profile is the
 * club's own record, so no identity check applies (D-2026-11-11-03).
 */
export async function addSavedPlayerToSession(
  context: ClubContext,
  sessionId: string,
  input: AddPlacement & {
    operationId: string
    clubPlayerId: string
    level: string
  },
) {
  return rosterCommand(
    context,
    sessionId,
    (tx, session) => addSavedPlayerIn(tx, context, session, input),
    async (tx) => [await savedPlayerOf(tx, context, input.clubPlayerId)],
  )
}
async function addSavedPlayerIn(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  input: AddPlacement & {
    operationId: string
    clubPlayerId: string
    level: string
  },
) {
  const skillLevelId = levelIdFor(input.level)
  const clubPlayer = await tx.clubPlayer.findUnique({
    where: { clubId_id: { clubId: context.clubId, id: input.clubPlayerId } },
  })
  if (!clubPlayer || clubPlayer.removedAt) throw new ServiceError('not_found')
  return place(
    tx,
    context,
    session,
    clubPlayer,
    skillLevelId,
    input.operationId,
    new Date(),
    input.toWaitlist,
    input.allowOverfill,
    input.allowOutsideLevels,
    input.useReservedSlot,
    input.allowOtherSession,
  )
}

/**
 * New guest or phone-entered player (Q-ROSTER · New player). A phone is kept only as private intake
 * awaiting identity resolution after sync (F07.22); it never reaches roster payloads. An email that
 * links a registered player also tells them, as a Player lookup add does.
 */
export async function createClubPlayer(
  tx: Tx,
  context: ClubContext,
  operationId: string,
  input: {
    name: string
    nickname?: string | null
    phone?: string | null
    email?: string | null
    /** #1019: a social link is an entry key too, and wins over the email */
    socialLink?: string | null
    /** An id chosen on the device (session Add player); else derived from the operation */
    clubPlayerId?: string | null
  },
  now: Date,
) {
  // The session Add player chooses the id on the device so the club-set picture can follow it
  // (repeat-safe: a retried operation carries the same id); otherwise it comes from the operation.
  const id =
    input.clubPlayerId && UUID_RE.test(input.clubPlayerId)
      ? input.clubPlayerId
      : await derivedId(operationId, 'club-player')
  const existing = await tx.clubPlayer.findUnique({
    where: { clubId_id: { clubId: context.clubId, id } },
  })
  if (existing) return { clubPlayer: existing, words: null }
  const name = input.name.trim()
  if (!name) throw new ServiceError('invalid', { name: 'Enter a name.' })
  const phone = input.phone?.trim() || null
  if (phone && !E164.test(phone))
    throw new ServiceError('invalid', { phone: 'Enter a full mobile number, or leave it empty.' })
  const typedEmail = input.email?.trim() || ''
  const email = typedEmail ? normalizeEmail(typedEmail) : null
  if (typedEmail && !email) throw new ServiceError('invalid', { email: NEW_PLAYER_EMAIL_ERROR })
  const typedLink = input.socialLink?.trim() || ''
  const link = typedLink ? normalizeSocialLink(typedLink) : null
  if (typedLink && !link) throw new ServiceError('invalid', { socialLink: SOCIAL_LINK_ERROR })
  // A phone is kept for an unclaimed player only: a guest (no email, no link) has none.
  if (phone && !email && !link)
    throw new ServiceError('invalid', {
      phone: 'Add an email or a social link to save a phone, or leave the phone empty.',
    })
  // #1019: a social link makes the record unclaimed, or links the unclaimed player who has it; the
  // link decides who they are, so the email's owner is not checked. One the club saved is refused.
  const linked = link ? await resolveSocialKey(tx, context.clubId, link.key, now, false) : null
  if (linked) {
    const same = await savedRecordFor(tx, context.clubId, linked)
    if (same)
      throw new ServiceError('conflict', {
        socialLink: socialLinkAlreadySaved(same.player?.fullName || same.displayName),
      })
  }
  // D-2026-11-16-04: an email makes the record unclaimed (or links a registered player); one the
  // club already saved is refused, naming that player.
  const resolution =
    email && !link ? await resolveEmail(tx, context.clubId, email, now, false) : null
  if (resolution) {
    const same = await savedRecordFor(tx, context.clubId, resolution)
    if (same) {
      const text = `That email is already ${same.player?.fullName || same.displayName} in your saved players.`
      throw new ServiceError('conflict', { email: text })
    }
  }
  let clubPlayer = await tx.clubPlayer.create({
    data: {
      id,
      clubId: context.clubId,
      displayName: name,
      nickname: input.nickname?.trim() || null,
      addedAt: now,
    },
  })
  if (phone)
    await tx.clubPlayerPrivateInput.create({
      data: { clubPlayerId: id, clubId: context.clubId, phoneE164: phone, capturedAt: now },
    })
  if (link) {
    const resolvedLink =
      linked ?? (await resolveSocialKey(tx, context.clubId, link.key, now, true, email))
    if (!resolvedLink) throw new Error('Social link resolution failed')
    if (resolvedLink.created) noteCreatedEntry(tx, resolvedLink.entryId)
    await pointRecordAt(tx, context.clubId, id, resolvedLink)
    // The link is public on the profile card: it is kept in this club's own details.
    await keepClubLink(tx, context.clubId, id, link, now)
    clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
      where: { clubId_id: { clubId: context.clubId, id } },
    })
    return { clubPlayer, words: emailWords(resolvedLink) }
  }
  if (!email) return { clubPlayer, words: null }
  const resolved = resolution ?? (await resolveEmail(tx, context.clubId, email, now))
  if (!resolved) throw new Error('Email resolution failed')
  if (resolved.kind === 'unclaimed' && resolved.created) noteCreatedEntry(tx, resolved.entryId)
  await pointRecordAt(tx, context.clubId, id, resolved)
  if (resolved.kind === 'registered')
    await notifySavedPlayer(tx, context.clubId, resolved.playerId, operationId)
  clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
    where: { clubId_id: { clubId: context.clubId, id } },
  })
  return { clubPlayer, words: emailWords(resolved) }
}

/** Writes the link into this club's own details for the record (its preset fields). */
async function keepClubLink(
  tx: Tx,
  clubId: string,
  clubPlayerId: string,
  link: NonNullable<ReturnType<typeof normalizeSocialLink>>,
  now: Date,
) {
  const input = await tx.clubPlayerPrivateInput.findUnique({ where: { clubPlayerId } })
  const own = readOwnDetails(input?.presetFields)
  const presetFields = ownDetailsJson({
    ...own,
    socialLinks: { ...own.socialLinks, [link.provider]: link.url },
  })
  await tx.clubPlayerPrivateInput.upsert({
    where: { clubPlayerId },
    update: { presetFields, revision: { increment: 1 } },
    create: { clubPlayerId, clubId, presetFields, capturedAt: now },
  })
}

const OWN_NAME_ERROR = 'Enter a name.'

/**
 * The club's saved player for a Player lookup match (D-2026-11-16-04), created when the club has
 * not saved them yet. `profileId` is a registered player's id, or the id of an unclaimed person's
 * shared entry: then the club's own record is made with `ownName` and no nickname, starting with the
 * picture of the club that saved them first, the one Player lookup showed (D-2026-11-23-01; the
 * level is never copied). A deleted saved player is restored rather than
 * duplicated (one row per person per club). A registered player's row keeps no nickname: the
 * account's shows, and the club nickname is set on its own (D-2026-11-18-03).
 */
export async function clubPlayerForProfile(
  tx: Tx,
  context: ClubContext,
  operationId: string,
  profileId: string,
  now: Date,
  ownName?: string | null,
) {
  const player = await tx.player.findUnique({
    where: { id: profileId },
    select: {
      fullName: true,
      profileState: true,
      archivedAt: true,
      idAllocation: { select: { rtrId: true } },
    },
  })
  const entry = player
    ? null
    : await tx.sharedPlayerEntry.findFirst({
        where: { id: profileId, claimedPlayerId: null, retiredAt: null },
        select: { id: true, archivedAt: true },
      })
  if (!(player?.idAllocation && player.profileState === 'claimed') && !entry)
    throw new ServiceError('not_found', { player: 'Player not available.' })
  // Admin Archive: an archived person can't be added (as in mock mode).
  if (player?.archivedAt || entry?.archivedAt)
    throw new ServiceError('not_found', { player: 'Player not available.' })
  const key = entry ? { sharedEntryId: entry.id } : { playerId: profileId }
  const saved = await tx.clubPlayer.findFirst({ where: { clubId: context.clubId, ...key } })
  if (saved && !saved.removedAt) return { clubPlayer: saved, created: false }
  const name = entry ? (ownName?.trim() ?? '') : (player?.fullName ?? '')
  if (!name) throw new ServiceError('invalid', { name: OWN_NAME_ERROR })
  // D-2026-11-23-01: an unclaimed person keeps the picture lookup showed (the first club's record).
  const picture = entry
    ? ((
        await tx.clubPlayer.findFirst({
          where: {
            sharedEntryId: entry.id,
            removedAt: null,
            linkedToClubPlayerId: null,
            playerId: null,
            NOT: { clubId: context.clubId },
          },
          orderBy: [{ addedAt: 'asc' }, { id: 'asc' }],
          select: { avatarRef: true },
        })
      )?.avatarRef ?? null)
    : null
  // A deleted saved player is restored rather than duplicated (one saved row per person per club).
  // The guarded write restores once, so a replayed operation tells a registered player once.
  if (saved) {
    const restored = await tx.clubPlayer.updateMany({
      where: { clubId: context.clubId, id: saved.id, removedAt: { not: null } },
      data: {
        removedAt: null,
        linkedToClubPlayerId: null,
        ...(entry ? { displayName: name } : {}),
        ...(picture && !saved.avatarRef ? { avatarRef: picture } : {}),
        revision: { increment: 1 },
      },
    })
    if (restored.count && !entry)
      await notifySavedPlayer(tx, context.clubId, profileId, operationId)
    const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({ where: { id: saved.id } })
    return { clubPlayer, created: restored.count > 0 }
  }
  const clubPlayer = await tx.clubPlayer.create({
    data: {
      id: await derivedId(operationId, 'club-player'),
      clubId: context.clubId,
      ...key,
      displayName: name,
      nickname: null,
      avatarRef: picture,
      addedAt: now,
    },
  })
  // Only a registered player has an inbox; an unclaimed person's shared entry has no account.
  if (!entry) await notifySavedPlayer(tx, context.clubId, profileId, operationId)
  return { clubPlayer, created: true }
}

/** Adds a Player Information profile to the session, saving them to the club on the way (Q-ROSTER). */
export async function addDirectoryPlayerToSession(
  context: ClubContext,
  sessionId: string,
  input: AddPlacement & {
    operationId: string
    playerId: string
    /** This club's own name for another club's unclaimed player (required for one) */
    name?: string | null
    level: string
  },
) {
  return rosterCommand(
    context,
    sessionId,
    (tx, session) => addDirectoryPlayerIn(tx, context, session, input),
    async (tx) => [await directoryPlayerOf(tx, input.playerId)],
  )
}
async function addDirectoryPlayerIn(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  input: AddPlacement & {
    operationId: string
    playerId: string
    name?: string | null
    level: string
  },
) {
  const skillLevelId = levelIdFor(input.level)
  const now = new Date()
  const { clubPlayer } = await clubPlayerForProfile(
    tx,
    context,
    input.operationId,
    input.playerId,
    now,
    input.name,
  )
  return place(
    tx,
    context,
    session,
    clubPlayer,
    skillLevelId,
    input.operationId,
    now,
    input.toWaitlist,
    input.allowOverfill,
    input.allowOutsideLevels,
    input.useReservedSlot,
    input.allowOtherSession,
  )
}

/** `phone` is already normalized to E.164 by `@rotra/schema/phone` at the Route Handler. */
export async function addNewPlayerToSession(
  context: ClubContext,
  sessionId: string,
  input: AddPlacement & {
    operationId: string
    name: string
    nickname?: string
    phone?: string
    /** D-2026-11-16-04: no email adds a guest; an email adds an unclaimed player or links one */
    email?: string | null
    socialLink?: string | null
    clubPlayerId?: string | null
    level: string
  },
) {
  return rosterCommand(
    context,
    sessionId,
    (tx, session) => addNewPlayerIn(tx, context, session, input),
    async (tx) => [await newPlayerOf(tx, context, input)],
  )
}
async function addNewPlayerIn(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  input: AddPlacement & {
    operationId: string
    name: string
    nickname?: string
    phone?: string
    email?: string | null
    socialLink?: string | null
    clubPlayerId?: string | null
    level: string
  },
) {
  const skillLevelId = levelIdFor(input.level)
  const now = new Date()
  const { clubPlayer, words } = await createClubPlayer(tx, context, input.operationId, input, now)
  const placed = await place(
    tx,
    context,
    session,
    clubPlayer,
    skillLevelId,
    input.operationId,
    now,
    input.toWaitlist,
    input.allowOverfill,
    input.allowOutsideLevels,
    input.useReservedSlot,
    input.allowOtherSession,
  )
  // What the email did, for the toast ("unclaimed · RTR-…"); null for a guest.
  return { ...placed, emailWords: words }
}

async function liveEntry(tx: Tx, sessionId: string, rosterId: string) {
  const entry = await tx.sessionPlayer.findUnique({ where: { id: rosterId } })
  if (!entry || entry.sessionId !== sessionId || isOffRoster(entry))
    throw new ServiceError('not_found')
  return entry
}

async function waiter(
  tx: Tx,
  sessionId: string,
  waitlistId: string,
): Promise<SessionWaitlistEntry> {
  const entry = await tx.sessionWaitlistEntry.findUnique({ where: { id: waitlistId } })
  if (!entry || entry.sessionId !== sessionId) throw new ServiceError('not_found')
  return entry
}

/**
 * Changes an entry's level by appending a new assessment (never rewriting the old one): before
 * Start, or during play from Edit player (D-2026-12-14-01). A released or no show entry is not on
 * the roster (`not_found`). During play a level outside the session's restriction, or into a full
 * band (the entry itself not counted), is refused with the reason unless `allowOutsideLevels`; a
 * retry of an operation that already applied is never re-checked. `level_locked_at` stays as it
 * is, and matches already made keep their teams. Repeat-safe on `operationId`.
 */
export async function setRosterLevel(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; rosterId: string; level: string; allowOutsideLevels?: boolean },
) {
  const skillLevelId = levelIdFor(input.level)
  return rosterCommand(context, sessionId, async (tx, session) => {
    requireState(session, ['prepared', 'active'], 'This session is closed.')
    const entry = await liveEntry(tx, sessionId, input.rosterId)
    const applied = await tx.clubAssessment.findUnique({
      where: { sourceOperationId: input.operationId },
    })
    if (!applied && session.state === 'active' && !input.allowOutsideLevels) {
      const blocked = await levelRestrictionBlockIn(tx, session, skillLevelId, entry.id)
      if (blocked) throw new ServiceError('forbidden', { levelRestriction: blocked })
    }
    await assessEntry(tx, context, entry, skillLevelId, input.operationId, new Date(), {
      duringPlay: true,
    })
    const updated = await tx.sessionPlayer.findUniqueOrThrow({ where: { id: entry.id } })
    const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({ where: { id: entry.clubPlayerId } })
    return rosterEntryDto(updated, await rosterNamesFor(tx, clubPlayer.id))
  })
}

/**
 * Removes a prepared entry by releasing it (reason `removed`). The row, its assessments and any paid
 * marks are kept; whether those assessments still count is open (#245, #247). Active sessions turn
 * presence off instead.
 */
export async function removeRosterPlayer(
  context: ClubContext,
  sessionId: string,
  rosterId: string,
) {
  return rosterCommand(context, sessionId, (tx, session) =>
    removeRosterPlayerIn(tx, session, rosterId),
  )
}
export async function removeRosterPlayerIn(tx: Tx, session: QueueSession, rosterId: string) {
  requireState(session, ['prepared'], 'Only a prepared roster can remove players.')
  const entry = await tx.sessionPlayer.findUnique({ where: { id: rosterId } })
  if (!entry || entry.sessionId !== session.id) throw new ServiceError('not_found')
  if (entry.releasedAt) return null
  await tx.sessionPlayer.update({
    where: { id: entry.id },
    data: { releasedAt: new Date(), releaseReason: 'removed', revision: { increment: 1 } },
  })
  return null
}

/**
 * Move to waitlist (#735): the admitted player steps down to the **back** of the waitlist, before
 * and after Start. Like a budget demotion, the roster entry is released (reason `demoted`), so its
 * assessments, paid mark and finished matches stay on the record and regaining a slot reactivates
 * the same entry; the waitlist row carries the level and `demoted_at` is its waitlist time (D-2026-11-23-06). Refused while
 * the player is in any waiting, On court or Playing match. Repeat-safe on `operationId`.
 */
export async function stepDownToWaitlist(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; rosterId: string },
) {
  if (!input.operationId)
    throw new ServiceError('invalid', { operationId: 'Missing operation id.' })
  return rosterCommand(context, sessionId, (tx, session) =>
    stepDownIn(tx, session, input, (name) => `Finish or remove ${name}'s match first.`),
  )
}

/**
 * The step-down itself, on a locked prepared or active session (shared by the Queue Master's Move
 * to waitlist and the signed-in Player's Move me to the waitlist). `blocked` words the 409.
 */
export async function stepDownIn(
  tx: Tx,
  session: QueueSession,
  input: { operationId: string; rosterId: string },
  blocked: (shortName: string) => string,
) {
  const sessionId = session.id
  const waitlistId = await derivedId(input.operationId, 'step-down')
  const entry = await tx.sessionPlayer.findUnique({ where: { id: input.rosterId } })
  if (!entry || entry.sessionId !== sessionId) throw new ServiceError('not_found')
  // A retry of the same operation returns what it already did.
  if (await tx.sessionWaitlistEntry.findUnique({ where: { id: waitlistId } }))
    return { name: entry.nameSnapshot, clubPlayerId: entry.clubPlayerId }
  if (isOffRoster(entry)) throw new ServiceError('not_found')
  // Before Start a prepared match never holds them back (#1218): it keeps its place and needs
  // attention, and a refusal would tell the player about a match only the Queue Master may see.
  const busy =
    session.state === 'active' &&
    (await tx.matchParticipation.findFirst({
      where: {
        sessionId,
        sessionPlayerId: entry.id,
        leftAt: null,
        match: { state: { in: ['waiting', 'on_court', 'active'] }, removedAt: null },
      },
      select: { id: true },
    }))
  if (busy) throw new ServiceError('conflict', { player: blocked(await shortNameOf(tx, entry)) })
  const now = new Date()
  await tx.sessionPlayer.update({
    where: { id: entry.id },
    data: { releasedAt: now, releaseReason: 'demoted', revision: { increment: 1 } },
  })
  await tx.sessionWaitlistEntry.create({
    data: {
      id: waitlistId,
      clubId: session.clubId,
      sessionId,
      clubPlayerId: entry.clubPlayerId,
      skillLevelId: entry.skillLevelId,
      addedAt: entry.joinedAt,
      demotedAt: now,
      demotedConfirmedAt: entry.confirmedAt,
    },
  })
  const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
    where: { id: entry.clubPlayerId },
    select: { playerId: true },
  })
  await notifyWaitlistPlace(
    tx,
    session,
    clubPlayer.playerId,
    waitlistId,
    await waitlistPosition(tx, session.id, waitlistId),
  )
  return { name: entry.nameSnapshot, clubPlayerId: entry.clubPlayerId }
}

/** The short name the roster toasts use: the club nickname, else the first word of the name. */
export async function shortNameOf(tx: Tx, entry: { clubPlayerId: string; nameSnapshot: string }) {
  // queueMasterName: the club nickname, else the nickname, else the first name (D-2026-11-18-03).
  const names = await rosterNamesFor(tx, entry.clubPlayerId)
  return (
    names?.clubNickname || names?.nickname || entry.nameSnapshot.split(' ')[0] || entry.nameSnapshot
  )
}

/** Live roster count and slot capacity, for the No show toasts ("· 23/24"). */
async function rosterCount(tx: Tx, session: QueueSession) {
  return {
    count: await tx.sessionPlayer.count({ where: { sessionId: session.id, ...LIVE_ENTRY } }),
    capacity: await capacityOf(tx, session),
  }
}

/**
 * No show (cancelled) (#839, D-2026-11-14-02): on a live (`active`) session only, an away entry with
 * no games and in no match comes off tonight's roster by setting `no_show_at`; the row stays live
 * (never released, so the level lock and CHECK hold) and its slot opens. A no show owes nothing and
 * is left out of Payments, the fee split, standings, finalization facts, the public page and the
 * player's history while marked; a stored paid mark is kept. Refused 409 while the entry is in any
 * waiting, On court or Playing match. Repeat-safe in effect: marking an entry that is already a no
 * show returns the same result (`operationId` is accepted for the sync log; no operation row yet).
 */
export async function markNoShow(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; rosterId: string },
) {
  if (!input.operationId)
    throw new ServiceError('invalid', { operationId: 'Missing operation id.' })
  return rosterCommand(context, sessionId, async (tx, session) => {
    if (session.state !== 'active')
      throw new ServiceError('conflict', { state: 'This session is not live.' })
    const entry = await tx.sessionPlayer.findUnique({ where: { id: input.rosterId } })
    if (!entry || entry.sessionId !== sessionId || entry.releasedAt)
      throw new ServiceError('not_found')
    if (entry.noShowAt) return { name: entry.nameSnapshot, ...(await rosterCount(tx, session)) }
    const busy = await tx.matchParticipation.findFirst({
      where: {
        sessionId,
        sessionPlayerId: entry.id,
        leftAt: null,
        match: { state: { in: ['waiting', 'on_court', 'active'] }, removedAt: null },
      },
      select: { id: true },
    })
    if (busy)
      throw new ServiceError('conflict', {
        player: `Remove ${await shortNameOf(tx, entry)} from their match first.`,
      })
    const decided = await tx.matchParticipation.findFirst({
      where: { sessionId, sessionPlayerId: entry.id, match: { decision: { isNot: null } } },
      select: { id: true },
    })
    const games = Math.max(
      0,
      ((await countedGamesByEntry(tx, sessionId)).get(entry.id) ?? 0) + entry.gamesAdjustment,
    )
    if (entry.present || decided || games > 0)
      throw new ServiceError('conflict', {
        player: `${await shortNameOf(tx, entry)} is here or has played tonight.`,
      })
    await tx.sessionPlayer.update({
      where: { id: entry.id },
      data: { noShowAt: new Date(), revision: { increment: 1 } },
    })
    return { name: entry.nameSnapshot, ...(await rosterCount(tx, session)) }
  })
}

/**
 * Back to roster (#839): a no show takes a free slot again by clearing `no_show_at`, keeping its
 * slot order, level and any paid mark. Refused 409 while the live roster is full. Repeat-safe in
 * effect: an entry already back returns the same result.
 */
export async function undoNoShow(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; rosterId: string },
) {
  if (!input.operationId)
    throw new ServiceError('invalid', { operationId: 'Missing operation id.' })
  return rosterCommand(context, sessionId, async (tx, session) => {
    const entry = await tx.sessionPlayer.findUnique({ where: { id: input.rosterId } })
    if (!entry || entry.sessionId !== sessionId || entry.releasedAt)
      throw new ServiceError('not_found')
    const before = await rosterCount(tx, session)
    if (!entry.noShowAt) return { name: entry.nameSnapshot, ...before }
    if (before.count >= before.capacity)
      throw new ServiceError('conflict', {
        roster: 'The roster is full. Free a slot to bring someone back.',
      })
    await tx.sessionPlayer.update({
      where: { id: entry.id },
      data: { noShowAt: null, revision: { increment: 1 } },
    })
    return { name: entry.nameSnapshot, ...(await rosterCount(tx, session)) }
  })
}

export async function setPresence(
  context: ClubContext,
  sessionId: string,
  input: { rosterId: string; present: boolean },
) {
  return rosterCommand(context, sessionId, async (tx) => {
    const entry = await liveEntry(tx, sessionId, input.rosterId)
    if (entry.present === input.present) return null
    await tx.sessionPlayer.update({
      where: { id: entry.id },
      data: { present: input.present, presentChangedAt: new Date(), revision: { increment: 1 } },
    })
    return null
  })
}

export const GAMES_PLAYED_MAX = 99

/**
 * Set games played (#717, D-SET-GAMES): one live entry, or every live entry (`all`), shows `games`
 * from now on. Stored as `games_adjustment = games − counted games` so later matches keep counting
 * up; the shown count is `max(0, counted + adjustment)`. Active sessions only. Repeat-safe in effect:
 * a retry with the same target and count rewrites the same adjustment as long as no match completed
 * in between (no operation row exists for this command yet; `operationId` is accepted for the sync
 * log and future idempotency).
 */
export async function setGamesPlayed(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; games: number; rosterId?: string; all?: boolean },
) {
  return rosterCommand(context, sessionId, async (tx, session) => {
    requireState(session, ['active'], 'Start the session first.')
    if (!Number.isSafeInteger(input.games) || input.games < 0 || input.games > GAMES_PLAYED_MAX)
      throw new ServiceError('invalid', {
        games: `Enter a whole number of games, 0 to ${GAMES_PLAYED_MAX}.`,
      })
    const entries = input.all
      ? await liveRoster(tx, sessionId)
      : [await liveEntry(tx, sessionId, input.rosterId ?? '')]
    if (!entries.length)
      throw new ServiceError('invalid', { roster: 'No players on the roster yet.' })
    const counted = await countedGamesByEntry(tx, sessionId)
    const changed: { rosterId: string; name: string; games: number }[] = []
    for (const entry of entries) {
      const played = counted.get(entry.id) ?? 0
      const adjustment = input.games - played
      if (entry.gamesAdjustment !== adjustment)
        await tx.sessionPlayer.update({
          where: { id: entry.id },
          data: { gamesAdjustment: adjustment, revision: { increment: 1 } },
        })
      changed.push({
        rosterId: entry.id,
        name: entry.nameSnapshot,
        games: Math.max(0, played + adjustment),
      })
    }
    return { changed }
  })
}

/**
 * Handicap · tonight (D-2026-11-25-03): the whole set of marked spots on one live entry (empty
 * clears it). Active sessions only; Session done empties every entry. Repeat-safe: the same set
 * writes nothing.
 */
export async function setHandicap(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; rosterId: string; spots: unknown[] },
) {
  return rosterCommand(context, sessionId, async (tx, session) => {
    // Mockup change 2026-11-27: the handicap can be set while preparing too; it clears when the session ends.
    requireState(session, ['prepared', 'active'], 'This session has ended.')
    if (!input.spots.every(isHandicapSpot))
      throw new ServiceError('invalid', { spots: 'Choose spots on the figure.' })
    const entry = await liveEntry(tx, sessionId, input.rosterId)
    const spots = handicapSpotsOf(input.spots)
    if (handicapSpotsOf(entry.handicapSpots).join() !== spots.join())
      await tx.sessionPlayer.update({
        where: { id: entry.id },
        data: { handicapSpots: spots, revision: { increment: 1 } },
      })
    return { rosterId: entry.id, name: entry.nameSnapshot, spots }
  })
}

export async function setAllPresence(context: ClubContext, sessionId: string, present: boolean) {
  return rosterCommand(context, sessionId, async (tx, session) => {
    requireState(session, ['prepared'], 'Mark players individually after the session starts.')
    await tx.sessionPlayer.updateMany({
      where: { sessionId, ...LIVE_ENTRY, present: !present },
      data: { present, presentChangedAt: new Date(), revision: { increment: 1 } },
    })
    return null
  })
}

/**
 * Gives one waitlisted player a slot, even over budget (the operator's explicit choice), or a
 * reserved slot (`useReservedSlot`, D-2026-12-03-01: prepared only, one must be left; the reserved
 * count drops by one and the entry is never over budget). Repeat-safe on `operationId`.
 */
export async function giveSlot(
  context: ClubContext,
  sessionId: string,
  input: { operationId: string; waitlistId: string; useReservedSlot?: boolean },
) {
  return rosterCommand(context, sessionId, async (tx, session) => {
    const done = await tx.clubAssessment.findUnique({
      where: { sourceOperationId: input.operationId },
    })
    if (done) {
      const entry = await tx.sessionPlayer.findUniqueOrThrow({
        where: { id: done.sessionPlayerId },
      })
      return rosterEntryDto(entry, null)
    }
    const entry = await waiter(tx, sessionId, input.waitlistId)
    const reserved = input.useReservedSlot === true
    if (reserved) await takeReservedSlot(tx, session)
    const over =
      !reserved && (await liveRoster(tx, sessionId)).length >= (await capacityOf(tx, session))
    const promoted = await promoteWaiter(
      tx,
      context,
      session,
      entry,
      input.operationId,
      new Date(),
      over,
    )
    const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
      where: { id: promoted.clubPlayerId },
    })
    return rosterEntryDto(promoted, await rosterNamesFor(tx, clubPlayer.id))
  })
}

/**
 * Fills the ordinary open slots from the front of the waitlist; entries without a level are
 * skipped. Reserved slots stay held (D-2026-12-03-01).
 */
export async function fillOpenSlots(context: ClubContext, sessionId: string, operationId: string) {
  return rosterCommand(context, sessionId, async (tx, session) => ({
    moved: await fillFromWaitlist(
      tx,
      context,
      session,
      await ordinaryOpenOf(tx, session),
      operationId,
      new Date(),
    ),
  }))
}

/**
 * Release one / Release all reserved slots (D-2026-12-03-01, D-RELEASE-RESERVED): prepared sessions
 * only (an active or later session is `conflict`). `count` is clamped to the reserved slots still
 * unassigned; the freed slots (and any other ordinary open slot) fill from the front of the waitlist,
 * skipping entries without a level, in the same transaction. Only unassigned reserved slots are
 * released, so the roster never goes over the budget. Repeat-safe on `operationId`: the promotions
 * derive from it, and a second call finds fewer or no reserved slots.
 */
export async function releaseReservedSlots(
  context: ClubContext,
  sessionId: string,
  input: { count: number | 'all'; operationId?: string },
) {
  if (
    input.count !== 'all' &&
    (typeof input.count !== 'number' || !Number.isInteger(input.count) || input.count < 1)
  )
    throw new ServiceError('invalid', { count: 'Choose how many reserved slots to release.' })
  return rosterCommand(context, sessionId, async (tx, session) => {
    if (session.state !== 'prepared')
      throw new ServiceError('conflict', {
        reservedSlots: 'Only a prepared session has reserved slots to release.',
      })
    const held = Math.max(0, session.reservedSlots)
    const released = Math.min(held, input.count === 'all' ? held : input.count)
    if (released > 0)
      await tx.queueSession.update({
        where: { id: sessionId },
        data: { reservedSlots: held - released },
      })
    const filled = await fillFromWaitlist(
      tx,
      context,
      session,
      await ordinaryOpenOf(tx, session),
      input.operationId || crypto.randomUUID(),
      new Date(),
    )
    return { released, filled }
  })
}

export async function removeFromWaitlist(
  context: ClubContext,
  sessionId: string,
  waitlistId: string,
) {
  return rosterCommand(context, sessionId, async (tx) => {
    const entry = await tx.sessionWaitlistEntry.findUnique({ where: { id: waitlistId } })
    if (!entry) return null
    if (entry.sessionId !== sessionId) throw new ServiceError('not_found')
    await tx.sessionWaitlistEntry.delete({ where: { id: entry.id } })
    return null
  })
}

/** The requesting Player's picture (and its name seed) for `joinRequestDto`; a guest's request has no Player. */
const withPlayerPicture = { player: { select: { avatarRef: true, fullName: true } } } as const

async function pendingRequest(tx: Tx, context: ClubContext, requestId: string) {
  const request = await tx.sessionJoinRequest.findUnique({
    where: { id: requestId },
    include: withPlayerPicture,
  })
  if (!request || request.clubId !== context.clubId) throw new ServiceError('not_found')
  return request
}

/**
 * Confirms a join request: a guest's creates the club player (phone kept as private intake); a
 * signed-in Player's (`player_id`, D-2026-11-09-02) uses their saved player in this club, created
 * or restored from the profile when needed, never a new guest. Then a slot or a waitlist entry that
 * arrives at the request's time, in one transaction. Repeat-safe.
 */
export async function confirmJoinRequest(
  context: ClubContext,
  input: {
    operationId: string
    requestId: string
    level: string
    deviceId?: string | null
    /** Confirm again after the level restriction warning (D-2026-11-19-12) */
    allowOutsideLevels?: boolean
    /** Add anyway after the one-session warning (D-2026-11-29-02): the player asked elsewhere first */
    allowOtherSession?: boolean
  },
) {
  levelIdFor(input.level)
  const request = await prisma.sessionJoinRequest.findUnique({
    where: { id: input.requestId },
    select: { sessionId: true, clubId: true },
  })
  if (!request || request.clubId !== context.clubId) throw new ServiceError('not_found')
  return rosterCommand(
    context,
    request.sessionId,
    (tx, session) => confirmJoinRequestIn(tx, context, session, input),
    async (tx) => [await requestPlayerOf(tx, context, input.requestId)],
  )
}
/** The confirm inside a locked session; a request of another session is not found here. */
async function confirmJoinRequestIn(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  input: {
    operationId: string
    requestId: string
    level: string
    deviceId?: string | null
    /** Confirm again after the level restriction warning (D-2026-11-19-12) */
    allowOutsideLevels?: boolean
    /** Add anyway after the one-session warning (D-2026-11-29-02): the player asked elsewhere first */
    allowOtherSession?: boolean
  },
) {
  const skillLevelId = levelIdFor(input.level)
  const current = await pendingRequest(tx, context, input.requestId)
  if (current.sessionId !== session.id) throw new ServiceError('not_found')
  if (current.status !== 'pending') {
    // A Player's request keeps their own saved player, so the derived ID can't identify a replay;
    // confirming it again has the same outcome.
    if (
      current.status === 'confirmed' &&
      (current.playerId != null ||
        current.clubPlayerId === (await derivedId(input.operationId, 'club-player')))
    )
      return { request: joinRequestDto(current), rosterEntry: null, waitlist: null }
    throw new ServiceError('conflict', { request: 'This join request has already been decided.' })
  }
  const now = new Date()
  // D-2026-11-11-02: Join from waitlist. Give slot (prepared, never over the budget) / Admit
  // player (live, over the budget allowed) on the Player's own waitlist entry.
  if (current.placement === 'from_waitlist') {
    const entry = current.clubPlayerId
      ? await tx.sessionWaitlistEntry.findUnique({
          where: {
            sessionId_clubPlayerId: { sessionId: session.id, clubPlayerId: current.clubPlayerId },
          },
        })
      : null
    // Removed from the waitlist meanwhile: refused, the QM declines the request.
    if (!entry)
      throw new ServiceError('conflict', {
        request: `${current.name} is no longer on the waitlist.`,
      })
    const over = (await liveRoster(tx, session.id)).length >= (await capacityOf(tx, session))
    // Before start, "open" means an ordinary open slot (D-2026-12-03-01): reserved slots stay held.
    if (session.state !== 'active' && (await ordinaryOpenOf(tx, session)) < 1)
      throw new ServiceError('conflict', {
        request: `Slots are full again. ${current.name} stays on the waitlist.`,
      })
    const levelled = await tx.sessionWaitlistEntry.update({
      where: { id: entry.id },
      data: { skillLevelId },
    })
    const promoted = await promoteWaiter(
      tx,
      context,
      session,
      levelled,
      input.operationId,
      now,
      over,
    )
    const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
      where: { id: promoted.clubPlayerId },
    })
    const decided = await tx.sessionJoinRequest.update({
      where: { id: current.id },
      data: {
        status: 'confirmed',
        decidedAt: now,
        decidedByDeviceId: input.deviceId ?? null,
        revision: { increment: 1 },
      },
      include: withPlayerPicture,
    })
    return {
      request: joinRequestDto(decided),
      rosterEntry: rosterEntryDto(promoted, await rosterNamesFor(tx, clubPlayer.id)),
      waitlist: null,
    }
  }
  const clubPlayer = current.playerId
    ? (await clubPlayerForProfile(tx, context, input.operationId, current.playerId, now)).clubPlayer
    : // A guest's request saves a guest: a name only (D-2026-11-16-04 removed the request phone
      // and its phone linking, reversing part of P08.9).
      (
        await createClubPlayer(
          tx,
          context,
          input.operationId,
          { name: current.name, nickname: current.nickname },
          now,
        )
      ).clubPlayer
  const placed = await place(
    tx,
    context,
    session,
    clubPlayer,
    skillLevelId,
    input.operationId,
    current.requestedAt,
    current.placement === 'waitlist',
    false,
    input.allowOutsideLevels,
    false,
    input.allowOtherSession,
    // The player asked here at this time: only a session they asked for earlier holds them.
    current.requestedAt,
  )
  const decided = await tx.sessionJoinRequest.update({
    where: { id: current.id },
    data: {
      status: 'confirmed',
      decidedAt: now,
      decidedByDeviceId: input.deviceId ?? null,
      clubPlayerId: clubPlayer.id,
      revision: { increment: 1 },
    },
    include: withPlayerPicture,
  })
  return { request: joinRequestDto(decided), ...placed }
}

export async function declineJoinRequest(
  context: ClubContext,
  input: { requestId: string; deviceId?: string | null },
) {
  const request = await prisma.sessionJoinRequest.findUnique({
    where: { id: input.requestId },
    select: { sessionId: true, clubId: true },
  })
  if (!request || request.clubId !== context.clubId) throw new ServiceError('not_found')
  return rosterCommand(context, request.sessionId, (tx, session) =>
    declineJoinRequestIn(tx, context, session, input),
  )
}
async function declineJoinRequestIn(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  input: { requestId: string; deviceId?: string | null },
) {
  const current = await pendingRequest(tx, context, input.requestId)
  if (current.sessionId !== session.id) throw new ServiceError('not_found')
  if (current.status === 'declined') return joinRequestDto(current)
  if (current.status !== 'pending')
    throw new ServiceError('conflict', { request: 'This join request has already been decided.' })
  const decided = await tx.sessionJoinRequest.update({
    where: { id: current.id },
    data: {
      status: 'declined',
      decidedAt: new Date(),
      decidedByDeviceId: input.deviceId ?? null,
      revision: { increment: 1 },
    },
    include: withPlayerPicture,
  })
  return joinRequestDto(decided)
}

/** Q-ROSTER read: live roster in slot order, waitlist in its order with positions, pending requests. */
export async function readSessionRoster(context: ClubContext, sessionId: string) {
  const session = await prisma.queueSession.findUnique({
    where: { clubId_id: { clubId: context.clubId, id: sessionId } },
  })
  if (!session) throw new ServiceError('not_found')
  await requireSessionAccess(context, session)
  return prisma.$transaction((tx) => readSessionRosterIn(tx, context, session))
}
async function readSessionRosterIn(tx: Tx, context: ClubContext, session: QueueSession) {
  const sessionId = session.id
  const roster = await liveRoster(tx, sessionId)
  // No show (cancelled) entries (#839): still unreleased, off the live roster, oldest first.
  const noShows = await tx.sessionPlayer.findMany({
    where: { sessionId, releasedAt: null, noShowAt: { not: null } },
    orderBy: [{ noShowAt: 'asc' }, { id: 'asc' }],
  })
  const waitlist = await orderedWaitlist(tx, sessionId)
  const nicknames = await rosterNamesOf(
    tx,
    [...roster, ...noShows].map((r) => r.clubPlayerId),
  )
  const clubPlayerIds = [...new Set(roster.map((entry) => entry.clubPlayerId))]
  const prior = clubPlayerIds.length
    ? await tx.clubSessionPlayerSummary.findMany({
        where: {
          clubId: context.clubId,
          clubPlayerId: { in: clubPlayerIds },
          sessionId: { not: sessionId },
          finalization: { committedAt: { lt: session.finalizedAt ?? new Date() } },
        },
        select: { clubPlayerId: true, sessionId: true, wins: true, losses: true },
      })
    : []
  const returning = new Set(prior.map((row) => row.clubPlayerId))
  // Win chance inputs (D-2026-11-27-02): each player's win and loss record at this club, by the
  // weekday of the session. A player with no finalized session here (a first-timer) has no form.
  const priorSessions = prior.length
    ? await tx.queueSession.findMany({
        where: { id: { in: [...new Set(prior.map((row) => row.sessionId))] } },
        select: { id: true, scheduledStartAt: true },
      })
    : []
  const weekdayOf = new Map(priorSessions.map((s) => [s.id, sessionWeekday(s.scheduledStartAt)]))
  const history = new Map<string, { weekday: number; wins: number; losses: number }[]>()
  for (const row of prior) {
    const rows = history.get(row.clubPlayerId) ?? []
    rows.push({ weekday: weekdayOf.get(row.sessionId) ?? -1, wins: row.wins, losses: row.losses })
    history.set(row.clubPlayerId, rows)
  }
  const tonightWeekday = sessionWeekday(session.scheduledStartAt)
  const formOf = (clubPlayerId: string) => {
    const rows = history.get(clubPlayerId)
    return rows ? { form: formFromHistory(rows, tonightWeekday) } : {}
  }
  const requests = await tx.sessionJoinRequest.findMany({
    where: { sessionId, status: 'pending' },
    orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
    include: withPlayerPicture,
  })
  return {
    capacity: await capacityOf(tx, session),
    roster: roster.map((entry) => ({
      ...rosterEntryDto(entry, nicknames.get(entry.clubPlayerId) ?? null),
      hasPlayedAtClubBefore: returning.has(entry.clubPlayerId),
      ...formOf(entry.clubPlayerId),
    })),
    noShows: noShows.map((entry) => ({
      ...rosterEntryDto(entry, nicknames.get(entry.clubPlayerId) ?? null),
      noShowAt: toIsoOrNull(entry.noShowAt),
    })),
    waitlist: waitlist.map((entry, index) => waitlistDto(entry, index + 1)),
    joinRequests: requests.map(joinRequestDto),
  }
}

// ---------- Roster burst batch (#718) ----------

/** One operation of the roster burst batch, as the Route Handler validated it. */
export type RosterBatchOperation =
  | (AddPlacement & {
      op: 'add'
      operationId: string
      source: 'saved'
      clubPlayerId: string
      level: string
    })
  | (AddPlacement & {
      op: 'add'
      operationId: string
      source: 'directory'
      playerId: string
      name?: string | null
      level: string
    })
  | (AddPlacement & {
      op: 'add'
      operationId: string
      source: 'new'
      name: string
      nickname?: string
      phone?: string
      email?: string | null
      socialLink?: string | null
      clubPlayerId?: string | null
      level: string
    })
  | { op: 'remove'; operationId: string; rosterId: string }
  | {
      op: 'acceptRequest'
      operationId: string
      requestId: string
      level: string
      allowOutsideLevels?: boolean
      allowOtherSession?: boolean
    }
  | { op: 'declineRequest'; operationId: string; requestId: string }

export const MAX_ROSTER_BATCH_OPERATIONS = 100

/**
 * The Queue Master's burst of adds, removes and join-request decisions (#718), applied in the
 * order given inside one locked-session transaction: all of it lands or none of it does, with one
 * revision bump and one minimum recomputation. Each operation runs the same rules as its single-op
 * service and is repeat-safe on its `operationId`, so a retried batch repeats nothing. The reply
 * carries every operation's outcome and the roster as saved now.
 */
export async function applyRosterBatch(
  context: ClubContext,
  sessionId: string,
  operations: RosterBatchOperation[],
  deviceId: string | null = null,
) {
  if (!operations.length || operations.length > MAX_ROSTER_BATCH_OPERATIONS)
    throw new ServiceError('invalid', { operations: 'Send between 1 and 100 roster changes.' })
  const ids = new Set(operations.map((operation) => operation.operationId))
  if (ids.size !== operations.length || [...ids].some((id) => !id))
    throw new ServiceError('invalid', { operations: 'Every change needs its own operation id.' })
  return rosterCommand(
    context,
    sessionId,
    async (tx, session) => {
      const results: {
        operationId: string
        op: RosterBatchOperation['op']
        rosterEntry: ReturnType<typeof rosterEntryDto> | null
        waitlist: ReturnType<typeof waitlistDto> | null
        request: ReturnType<typeof joinRequestDto> | null
      }[] = []
      for (const operation of operations) {
        const base = { operationId: operation.operationId, op: operation.op }
        switch (operation.op) {
          case 'add': {
            const placed =
              operation.source === 'saved'
                ? await addSavedPlayerIn(tx, context, session, operation)
                : operation.source === 'directory'
                  ? await addDirectoryPlayerIn(tx, context, session, operation)
                  : await addNewPlayerIn(tx, context, session, operation)
            results.push({ ...base, ...placed, request: null })
            break
          }
          case 'remove':
            await removeRosterPlayerIn(tx, session, operation.rosterId)
            results.push({ ...base, rosterEntry: null, waitlist: null, request: null })
            break
          case 'acceptRequest': {
            const confirmed = await confirmJoinRequestIn(tx, context, session, {
              ...operation,
              deviceId,
            })
            results.push({ ...base, ...confirmed })
            break
          }
          case 'declineRequest':
            results.push({
              ...base,
              rosterEntry: null,
              waitlist: null,
              request: await declineJoinRequestIn(tx, context, session, { ...operation, deviceId }),
            })
            break
        }
      }
      return { results, roster: await readSessionRosterIn(tx, context, session) }
    },
    async (tx) => {
      const ids: (HoldIdentity | null)[] = []
      for (const operation of operations) {
        if (operation.op === 'add') ids.push(await addPlayerOf(tx, context, operation))
        else if (operation.op === 'acceptRequest')
          ids.push(await requestPlayerOf(tx, context, operation.requestId))
      }
      return ids
    },
  )
}
