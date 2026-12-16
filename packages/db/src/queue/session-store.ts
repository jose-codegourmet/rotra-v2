import 'server-only'
import { PLAYING_LEVELS, type PlayingLevel } from '@rotra/data/player/types'
import {
  estimateMinimum,
  ordinaryOpenSlots,
  sessionMinutes,
  slotCapacity,
} from '@rotra/data/queue-session/queueSession.rules'
import type { PlayerDiscount } from '@rotra/schema/player-discount'
import type { ClubContext } from '../auth/account-context'
import type { Prisma, QueueSession } from '../generated/prisma/client'
import { appendLiveUpdateEvent } from '../live/append-event'
import { notifySpotConfirmed } from '../player/notification-events'
import { requireClubEntitlement } from '../service/authorize'
import { denyScope, ServiceError } from '../service/errors'

export type Tx = Prisma.TransactionClient

/**
 * Locks the club's session row for the rest of the transaction (`FOR UPDATE`), so admissions,
 * budget changes and start are serialized per session. Another club's session ID is `not_found`.
 */
/** Locks the club's session row; only `clubId` is read, so a Player write can lock it too. */
export async function lockSession(tx: Tx, context: Pick<ClubContext, 'clubId'>, sessionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "queue_sessions"
    WHERE "club_id" = ${context.clubId}::uuid AND "id" = ${sessionId}::uuid
    FOR UPDATE`
  if (!rows.length) denyScope()
  return tx.queueSession.findUniqueOrThrow({
    where: { clubId_id: { clubId: context.clubId, id: sessionId } },
  })
}

/**
 * Bumps the session revision after any change to it or its roster, courts or waitlist, and adds the
 * live-update event that tells open screens to re-read (B-26): the beta's writes that have not moved to
 * the Go API update live through this one call.
 */
export async function touchSession(tx: Tx, session: QueueSession) {
  const touched = await tx.queueSession.update({
    where: { id: session.id },
    data: { revision: { increment: 1 } },
  })
  await appendLiveUpdateEvent(tx, {
    clubId: session.clubId,
    sessionId: session.id,
    kind: 'session',
  })
  return touched
}

/**
 * Club access for preparation writes. An active session may keep running after expiry (the
 * active-session completion exception), but only under the term that authorized its start.
 */
/** Inside a transaction pass `tx`, so the entitlement read shares its connection (see authorize). */
export async function requireSessionAccess(
  context: ClubContext,
  session: QueueSession,
  db?: Prisma.TransactionClient,
) {
  if (session.state === 'active' && session.startLicenseTermId) return
  await requireClubEntitlement(context, new Date(), db)
}

export function requireState(
  session: QueueSession,
  states: QueueSession['state'][],
  message: string,
) {
  if (!states.includes(session.state)) throw new ServiceError('invalid', { state: message })
}

/** `skill_levels` is seeded so that id = display order = index in PLAYING_LEVELS. */
export function levelIdFor(level: string): number {
  const id = PLAYING_LEVELS.indexOf(level as PlayingLevel)
  if (id < 0)
    throw new ServiceError('invalid', { level: 'Choose a level for this club before confirming.' })
  return id
}

export function levelCodeFor(id: number | null): PlayingLevel | null {
  return id == null ? null : (PLAYING_LEVELS[id] ?? null)
}

/**
 * Court order (owner decision, 2026-11-25): position, then created_at and id. Every read of a
 * session's courts uses it, so court lists and Auto Queue's fill follow the Queue Master's order.
 */
export const COURT_ORDER = [
  { position: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.SessionCourtOrderByWithRelationInput[]

/** The session's live (not removed) courts in court order. */
export function liveCourts(tx: Tx, sessionId: string) {
  return tx.sessionCourt.findMany({
    where: { sessionId, removedAt: null },
    orderBy: COURT_ORDER,
  })
}

/** The position a new court of the session takes: after every court, removed ones included. */
export async function nextCourtPosition(tx: Tx, sessionId: string) {
  const { _max } = await tx.sessionCourt.aggregate({
    where: { sessionId },
    _max: { position: true },
  })
  return (_max.position ?? 0) + 1
}

/**
 * The live-roster filter on `session_players`: not released and not marked No show (cancelled)
 * (#839). Every roster count, capacity check, standings read, payment list and public or history
 * read uses it, so a no show is out of all of them until Back to roster clears `no_show_at`.
 */
export const LIVE_ENTRY = { releasedAt: null, noShowAt: null } as const

/**
 * The names a Queue Master read shows for a saved player (D-2026-11-18-03): `nickname` is the one
 * players see (a registered player's account nickname; for a guest or unclaimed player, the club's,
 * their only one) and `clubNickname` the club's own nickname for a registered player, stored in
 * `club_players.nickname` and returned to that club's Queue Master reads only.
 */
export type RosterNames = { nickname: string | null; clubNickname: string | null }

export async function rosterNamesOf(tx: Tx, clubPlayerIds: string[]) {
  const rows = clubPlayerIds.length
    ? await tx.clubPlayer.findMany({
        where: { id: { in: [...new Set(clubPlayerIds)] } },
        select: {
          id: true,
          nickname: true,
          player: { select: { nickname: true, profileState: true } },
        },
      })
    : []
  return new Map<string, RosterNames>(
    rows.map((row) => [
      row.id,
      row.player?.profileState === 'claimed'
        ? { nickname: row.player.nickname, clubNickname: row.nickname?.trim() || null }
        : { nickname: row.nickname, clubNickname: null },
    ]),
  )
}

export async function rosterNamesFor(tx: Tx, clubPlayerId: string) {
  return (await rosterNamesOf(tx, [clubPlayerId])).get(clubPlayerId) ?? null
}

/**
 * A roster entry's discount (#1215, D-2026-12-15-03), or null. Only for `amountDueFor` and the Queue
 * Master's Payments read; never put it in a public or player response.
 */
export function entryDiscount(entry: {
  discountType: PlayerDiscount['type'] | null
  discountValue: number | null
}): PlayerDiscount | null {
  return entry.discountType && entry.discountValue !== null
    ? { type: entry.discountType, value: entry.discountValue }
    : null
}

/** True when an entry read by id is off the live roster (released, or a no show). */
export function isOffRoster(entry: { releasedAt: Date | null; noShowAt: Date | null }) {
  return entry.releasedAt != null || entry.noShowAt != null
}

/** Live roster entries (not released, not a no show) in slot order: confirmed_at, then id. */
export function liveRoster(tx: Tx, sessionId: string) {
  return tx.sessionPlayer.findMany({
    where: { sessionId, ...LIVE_ENTRY },
    orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
  })
}

/**
 * When the entry joined the waitlist: the demotion time for a player moved off the roster, otherwise
 * `added_at` (a confirmed join request keeps its requested_at).
 */
export function waitlistJoinedAt(entry: { addedAt: Date; demotedAt: Date | null }) {
  return entry.demotedAt ?? entry.addedAt
}

/**
 * Waitlist order (D-2026-11-23-06, replacing proposal #245): strictly first come, first served by
 * the time each entry joined the waitlist; a demotion batch keeps its original slot order; id last.
 */
export async function orderedWaitlist(tx: Tx, sessionId: string) {
  const rows = await tx.sessionWaitlistEntry.findMany({ where: { sessionId } })
  return rows.sort(
    (a, b) =>
      waitlistJoinedAt(a).getTime() - waitlistJoinedAt(b).getTime() ||
      (a.demotedConfirmedAt?.getTime() ?? 0) - (b.demotedConfirmedAt?.getTime() ?? 0) ||
      a.id.localeCompare(b.id),
  )
}

export async function capacityOf(tx: Tx, session: QueueSession) {
  return slotCapacity((await liveCourts(tx, session.id)).length, session.playersPerCourt)
}

/**
 * The reserved slots still unassigned (D-2026-12-03-01), read from the row as it is now: inside a
 * batch the locked `session` object goes stale after a decrement, so never trust its field.
 */
export async function reservedSlotsHeld(tx: Tx, sessionId: string) {
  const { reservedSlots } = await tx.queueSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { reservedSlots: true },
  })
  return Math.max(0, reservedSlots)
}

/**
 * Ordinary open slots (D-2026-12-03-01): slots − live roster − unassigned reserved slots, never
 * below 0. Every "while a slot is open" rule reads this: member joins, join requests and their
 * confirmation, Fill open slots, host registration, approved transfers and the public page.
 */
export async function ordinaryOpenOf(tx: Tx, session: QueueSession) {
  const [capacity, roster, reserved] = await Promise.all([
    capacityOf(tx, session),
    tx.sessionPlayer.count({ where: { sessionId: session.id, ...LIVE_ENTRY } }),
    reservedSlotsHeld(tx, session.id),
  ])
  return ordinaryOpenSlots(capacity, roster, reserved)
}

/** While prepared with a calculated minimum, recompute it from courts, length, players and formats. */
export async function recomputeMinimum(tx: Tx, session: QueueSession) {
  if (session.state !== 'prepared' || !session.minimumIsCalculated) return session
  const courts = (await liveCourts(tx, session.id)).length
  const rosterCount = await tx.sessionPlayer.count({
    where: { sessionId: session.id, ...LIVE_ENTRY },
  })
  const minimumGames = estimateMinimum({
    courts,
    minutes: sessionMinutes(session.scheduledStartAt.getTime(), session.scheduledEndAt.getTime()),
    players:
      rosterCount || session.expectedPlayers || slotCapacity(courts, session.playersPerCourt),
    allowSingles: session.allowSingles,
    allowDoubles: session.allowDoubles,
  }).low
  if (minimumGames === session.minimumGames) return session
  return tx.queueSession.update({ where: { id: session.id }, data: { minimumGames } })
}

/**
 * Appends an assessment for this exact roster entry and selects it, superseding the entry's
 * previous selection. Repeat-safe on `operationId`. Refused once the entry's level is locked,
 * unless `duringPlay` (Edit player › Level, D-2026-12-14-01): then `level_locked_at` is kept as it
 * is and only the level and selected assessment change.
 */
export async function assessEntry(
  tx: Tx,
  context: ClubContext,
  entry: {
    id: string
    sessionId: string
    clubPlayerId: string
    playerIdAtEntry: string | null
    assessmentId: string | null
    levelLockedAt: Date | null
  },
  skillLevelId: number,
  operationId: string,
  now: Date,
  { duringPlay = false }: { duringPlay?: boolean } = {},
) {
  const existing = await tx.clubAssessment.findUnique({ where: { sourceOperationId: operationId } })
  if (existing) {
    if (existing.sessionPlayerId !== entry.id) throw new ServiceError('conflict')
    return existing
  }
  if (entry.levelLockedAt && !duringPlay)
    throw new ServiceError('invalid', { level: 'Levels are locked after the session starts.' })
  const session = await tx.queueSession.findUniqueOrThrow({
    where: { id: entry.sessionId },
    select: { revision: true },
  })
  const assessment = await tx.clubAssessment.create({
    data: {
      id: crypto.randomUUID(),
      clubId: context.clubId,
      clubPlayerId: entry.clubPlayerId,
      sessionId: entry.sessionId,
      sessionPlayerId: entry.id,
      playerIdAtAssessment: entry.playerIdAtEntry,
      skillLevelId,
      supersedesId: entry.assessmentId,
      sourceOperationId: operationId,
      assessedAt: now,
      acceptedRevision: session.revision,
      actorClubId: context.clubId,
    },
  })
  await tx.sessionPlayer.update({
    where: { id: entry.id },
    data: { assessmentId: assessment.id, skillLevelId, revision: { increment: 1 } },
  })
  return assessment
}

/** Maps constraint failures to service errors; the database is the backstop for races. */
export function mapDatabaseError(error: unknown): never {
  const code = (error as { code?: string; meta?: { code?: string } })?.code
  const dbCode =
    (error as { meta?: { code?: string } })?.meta?.code ??
    (error as { cause?: { code?: string } })?.cause?.code
  if (code === 'P2002' || dbCode === '23505' || dbCode === '23P01')
    throw new ServiceError('conflict')
  if (code === 'P2003' || dbCode === '23503') throw new ServiceError('invalid')
  if (code === 'P2025') throw new ServiceError('not_found')
  throw error
}

/** A stable UUID derived from a command ID, for the extra rows one command writes (series, moves). */
export async function derivedId(commandId: string, part: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${commandId}:${part}`)),
  ).slice(0, 16)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80 // version 8 (custom)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Gives a waitlisted player a slot: deletes the waitlist row and reactivates that player's released
 * roster entry (keeping its paid marks and assessments) or inserts a new one, then selects an
 * assessment for the waitlist level. In an active session the entry is present and its level locks.
 */
export async function promoteWaiter(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  waiter: { id: string; clubPlayerId: string; skillLevelId: number | null },
  operationId: string,
  now: Date,
  overBudget = false,
) {
  if (waiter.skillLevelId == null)
    throw new ServiceError('invalid', { level: 'Choose a level before giving a slot.' })
  const clubPlayer = await tx.clubPlayer.findUniqueOrThrow({
    where: { clubId_id: { clubId: context.clubId, id: waiter.clubPlayerId } },
  })
  await tx.sessionWaitlistEntry.delete({ where: { id: waiter.id } })
  const active = session.state === 'active'
  const released = await tx.sessionPlayer.findUnique({
    where: { sessionId_clubPlayerId: { sessionId: session.id, clubPlayerId: clubPlayer.id } },
  })
  const entry = released
    ? await tx.sessionPlayer.update({
        where: { id: released.id },
        data: {
          releasedAt: null,
          releaseReason: null,
          confirmedAt: now,
          present: active,
          presentChangedAt: now,
          overBudgetAt: overBudget ? now : null,
          revision: { increment: 1 },
        },
      })
    : await tx.sessionPlayer.create({
        data: {
          id: await derivedId(operationId, 'entry'),
          clubId: context.clubId,
          sessionId: session.id,
          clubPlayerId: clubPlayer.id,
          playerIdAtEntry: clubPlayer.playerId,
          nameSnapshot: clubPlayer.displayName,
          present: active,
          presentChangedAt: now,
          confirmedAt: now,
          joinedAt: now,
          overBudgetAt: overBudget ? now : null,
        },
      })
  // Each admission records its level as new assessment evidence, keyed on the operation.
  const assessment = await assessEntry(tx, context, entry, waiter.skillLevelId, operationId, now)
  await notifySpotConfirmed(tx, session, clubPlayer.playerId, assessment.id)
  if (active)
    await tx.sessionPlayer.update({ where: { id: entry.id }, data: { levelLockedAt: now } })
  return tx.sessionPlayer.findUniqueOrThrow({ where: { id: entry.id } })
}

/**
 * Fills up to `open` slots from the front of the waitlist (D-2026-11-23-06: first come, first
 * served), skipping entries without a level. Fill open slots, a bigger budget on Edit preparation,
 * Release reserved slots and Start all promote this way. Each promotion's operation id derives from
 * `operationId` and the entry, so a retried command repeats nothing. Returns how many moved.
 */
export async function fillFromWaitlist(
  tx: Tx,
  context: ClubContext,
  session: QueueSession,
  open: number,
  operationId: string,
  now: Date,
) {
  let moved = 0
  if (open <= 0) return moved
  for (const entry of await orderedWaitlist(tx, session.id)) {
    if (moved >= open) break
    if (entry.skillLevelId == null) continue
    await promoteWaiter(tx, context, session, entry, await derivedId(operationId, entry.id), now)
    moved++
  }
  return moved
}
