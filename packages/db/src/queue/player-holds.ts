import 'server-only'
import {
  earlierHolds,
  type HoldTarget,
  type OtherSession,
  otherSessionOf,
  type PlayerHoldCandidate,
  playerHolds,
} from '@rotra/data/session-roster/oneSession.rules'
import { normalizeSocialLink } from '@rotra/schema/social-link'
import type { ClubContext } from '../auth/account-context'
import { prisma } from '../client/prisma'
import {
  normalizeEmail,
  openEntryByEmail,
  openEntryBySocialKey,
  registeredPlayerByEmail,
} from '../player/shared-entry'
import { ServiceError } from '../service/errors'
import { requireSessionAccess, type Tx } from './session-store'

/**
 * Who the player is across clubs: their ROTRA account, or the shared entry (one RTR ID) of an
 * unclaimed player. A guest has neither and is never held. A `ClubPlayer` row fits as it is.
 */
export type HoldIdentity = { playerId: string | null; sharedEntryId: string | null }

type HoldRow = Omit<PlayerHoldCandidate, 'since' | 'scheduledStartAt' | 'scheduledEndAt'> & {
  since: Date
  scheduledStartAt: Date
  scheduledEndAt: Date
}

/**
 * One join at a time per Player (#1223), for the rest of the transaction, so two joins sent at the
 * same instant to two sessions can't both pass the one-session check. A Queue Master's add or
 * confirm of the Player takes the same lock (`lockPlayersToPlace`), so neither can an add and a join,
 * or two clubs' adds.
 *
 * Lock order: these locks, then the session row. Whoever takes it takes it first (in ascending order
 * of the keys when there are several), so whoever waits for it holds no session lock and can never be
 * part of a deadlock. An advisory lock and not the `players` row, because Admin and claim commands
 * lock that row and every insert that names the Player needs a share of it.
 */
export async function lockPlayerJoins(tx: Tx, playerId: string) {
  await lockJoinKey(tx, playerJoinKey(playerId))
}

/*
 * The join locks, by key: the text the advisory lock is taken on. A ROTRA account's is the Player's
 * own join lock (`player-join:<player id>`); an unclaimed player's (no account) is their shared
 * entry's, one RTR ID across clubs, under a key of its own (`shared-entry-join:<entry id>`). The keys
 * of one command, of both kinds, are taken in one sorted order, each once. A guest has neither.
 */
const PLAYER_JOIN = 'player-join:'
const SHARED_ENTRY_JOIN = 'shared-entry-join:'
const playerJoinKey = (playerId: string) => `${PLAYER_JOIN}${playerId}`

/** The join lock of who: their account's, else their shared entry's; null for a guest (no lock). */
export function lockKeyOf(identity: HoldIdentity | null | undefined) {
  if (identity?.playerId) return playerJoinKey(identity.playerId)
  if (identity?.sharedEntryId) return `${SHARED_ENTRY_JOIN}${identity.sharedEntryId}`
  return null
}

async function lockJoinKey(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
  held(tx).add(key)
}

/** The join locks each open transaction took, by key, and the entries it created (`lockJoinKey`). */
const lockedPlayers = new WeakMap<Tx, Set<string>>()

function held(tx: Tx) {
  const keys = lockedPlayers.get(tx) ?? new Set<string>()
  lockedPlayers.set(tx, keys)
  return keys
}

/**
 * The internal refusal of a run that found, under the session lock, a player whose join lock (`key`)
 * it did not take first (their record changed after the first read): the one-session check would
 * race. The roster command runs again with that lock. Never an answer by itself.
 */
export class PlayerLockNeeded extends Error {
  constructor(readonly key: string) {
    super(`The join lock ${key} was not taken before the session lock`)
  }
}

/**
 * The guard of the one-session check (D-2026-11-29-02): it runs only for a player whose join lock
 * this transaction holds. A guest needs none.
 */
export function requirePlayerLock(tx: Tx, identity: HoldIdentity) {
  const key = lockKeyOf(identity)
  if (key && !lockedPlayers.get(tx)?.has(key)) throw new PlayerLockNeeded(key)
}

/**
 * A shared entry this transaction created: no other transaction can find it before the commit, and
 * one that finds it after waits for its email or link lock first, so its place needs no join lock.
 */
export function noteCreatedEntry(tx: Tx, entryId: string) {
  held(tx).add(`${SHARED_ENTRY_JOIN}${entryId}`)
}

/**
 * The join locks of everyone a Queue Master's command may place, registered and unclaimed together,
 * and of `extra` (keys an earlier run found under the session lock), each once, in ascending order
 * of the key's text, before the session is locked (D-2026-11-29-02). A null is a guest or an id that
 * matched nothing: no lock.
 */
export async function lockPlayersToPlace(
  tx: Tx,
  extra: string[],
  players: (HoldIdentity | null | undefined)[],
) {
  const keys = [
    ...new Set([...extra, ...players.map(lockKeyOf).filter((k): k is string => !!k)]),
  ].sort()
  for (const key of keys) await lockJoinKey(tx, key)
}

/**
 * A player's holds in other unfinished sessions whose planned times overlap the target's, across all
 * clubs, earliest first (D-2026-11-29-02). One statement, led by the player's own rows
 * (`club_players` by player and shared entry, join requests by player) and then by each club's
 * sessions; `playerHolds` in `@rotra/data` decides what counts.
 *
 * `since` is when the player first asked or was added. A confirmed request keeps its own time
 * through the admission; a Queue Master's waitlist place that later got a slot counts from the slot,
 * because the waitlist row is gone by then.
 *
 * The result names other clubs and sessions. It is for the player's own screens; a Queue Master
 * gets `otherSessionOf` only.
 */
export async function playerHoldsIn(tx: Tx, identity: HoldIdentity, target: HoldTarget, now: Date) {
  const { playerId, sharedEntryId } = identity
  if (!playerId && !sharedEntryId) return []
  const startAt = new Date(target.startAt)
  const endAt = new Date(target.endAt)
  const rows = await tx.$queryRaw<HoldRow[]>`
    WITH "records" AS (
      SELECT "id", "club_id" FROM "club_players"
      WHERE "player_id" = ${playerId}::uuid OR "shared_entry_id" = ${sharedEntryId}::uuid
    ),
    "held" AS (
      SELECT 'roster' AS "kind", p."session_id", p."club_player_id", p."confirmed_at" AS "since"
      FROM "records" c
      JOIN "session_players" p ON p."club_id" = c."club_id" AND p."club_player_id" = c."id"
      WHERE p."released_at" IS NULL AND p."no_show_at" IS NULL
      UNION ALL
      SELECT 'waitlist', w."session_id", w."club_player_id", w."added_at"
      FROM "records" c
      JOIN "queue_sessions" q ON q."club_id" = c."club_id"
        AND q."scheduled_start_at" < ${endAt}::timestamptz
        AND q."scheduled_end_at" > ${startAt}::timestamptz
      JOIN "session_waitlist" w ON w."session_id" = q."id" AND w."club_player_id" = c."id"
      UNION ALL
      SELECT 'request', r."session_id", NULL, r."requested_at"
      FROM "session_join_requests" r
      WHERE r."player_id" = ${playerId}::uuid AND r."status" = 'pending'
    )
    SELECT h."kind",
      LEAST(h."since", (
        SELECT MIN(r."requested_at") FROM "session_join_requests" r
        WHERE r."session_id" = h."session_id" AND r."status" = 'confirmed'
          AND r."club_player_id" = h."club_player_id"
      )) AS "since",
      s."id"::text AS "sessionId", s."title" AS "sessionTitle", s."state"::text AS "state",
      s."scheduled_start_at" AS "scheduledStartAt", s."scheduled_end_at" AS "scheduledEndAt",
      b."id"::text AS "clubId", b."name" AS "clubName"
    FROM "held" h
    JOIN "queue_sessions" s ON s."id" = h."session_id"
    JOIN "clubs" b ON b."id" = s."club_id"
    WHERE s."state" IN ('prepared', 'active', 'finalizing')
      AND s."scheduled_start_at" < ${endAt}::timestamptz
      AND s."scheduled_end_at" > ${startAt}::timestamptz
      AND s."scheduled_end_at" > ${now}::timestamptz`
  return playerHolds(
    rows.map((row) => ({
      ...row,
      since: row.since.getTime(),
      scheduledStartAt: row.scheduledStartAt.getTime(),
      scheduledEndAt: row.scheduledEndAt.getTime(),
    })),
    target,
    now.getTime(),
  )
}

/** The target of a session being joined. */
export const holdTargetOf = (session: {
  id: string
  scheduledStartAt: Date
  scheduledEndAt: Date
}): HoldTarget => ({
  exceptSessionId: session.id,
  startAt: session.scheduledStartAt.getTime(),
  endAt: session.scheduledEndAt.getTime(),
})

/** Who the Queue Master is about to add: one of these, as the Add player sheet knows them. */
export type OtherSessionQuestion = {
  clubPlayerId?: string | null
  /** A Player lookup match: a registered player, or an unclaimed person's shared entry */
  playerId?: string | null
  email?: string | null
  /** Wins over the email, as when the player is saved (#1019) */
  socialLink?: string | null
  /** A join request: only a hold that began before it counts */
  requestId?: string | null
}

/**
 * Asked before an add or a confirm (D-2026-11-29-02), so one dialog can show every warning at once:
 * is this player already in another session at this time? Answers only `other_club`, `own_club` or
 * null, never which club, which session or what kind of hold. It reads and locks nothing; the add
 * itself checks again (`place`). A guest, or anyone it can't find, is null.
 */
export async function otherSessionFor(
  context: ClubContext,
  sessionId: string,
  question: OtherSessionQuestion,
): Promise<{ otherSession: OtherSession | null }> {
  return prisma.$transaction(async (tx) => {
    const session = await tx.queueSession.findUnique({
      where: { clubId_id: { clubId: context.clubId, id: sessionId } },
    })
    if (!session) throw new ServiceError('not_found')
    await requireSessionAccess(context, session, tx)
    const asked = await identityOf(tx, context, sessionId, question)
    if (!asked) return { otherSession: null }
    const holds = await playerHoldsIn(tx, asked.identity, holdTargetOf(session), new Date())
    return {
      otherSession: otherSessionOf(earlierHolds(holds, asked.before), context.clubId),
    }
  })
}

async function identityOf(
  tx: Tx,
  context: ClubContext,
  sessionId: string,
  question: OtherSessionQuestion,
): Promise<{ identity: HoldIdentity; before?: number } | null> {
  const unclaimed = (entry: { id: string } | null) =>
    entry ? { identity: { playerId: null, sharedEntryId: entry.id } } : null
  if (question.requestId) {
    const request = await tx.sessionJoinRequest.findUnique({
      where: { id: question.requestId },
      select: { clubId: true, sessionId: true, playerId: true, placement: true, requestedAt: true },
    })
    if (!request || request.clubId !== context.clubId || request.sessionId !== sessionId)
      throw new ServiceError('not_found')
    // Join from waitlist: they already have their place in this session.
    if (request.placement === 'from_waitlist') return null
    const identity = { playerId: request.playerId, sharedEntryId: null }
    return { identity, before: request.requestedAt.getTime() }
  }
  if (question.clubPlayerId) {
    const identity = await tx.clubPlayer.findUnique({
      where: { clubId_id: { clubId: context.clubId, id: question.clubPlayerId } },
      select: { playerId: true, sharedEntryId: true },
    })
    return identity && { identity }
  }
  if (question.playerId) {
    const player = await tx.player.findUnique({
      where: { id: question.playerId },
      select: { id: true },
    })
    return {
      identity: player
        ? { playerId: player.id, sharedEntryId: null }
        : { playerId: null, sharedEntryId: question.playerId },
    }
  }
  const link = question.socialLink?.trim() ? normalizeSocialLink(question.socialLink) : null
  if (link) return unclaimed(await openEntryBySocialKey(tx, link.key))
  const email = normalizeEmail(question.email)
  if (!email) return null
  const playerId = await registeredPlayerByEmail(tx, email)
  if (playerId) return { identity: { playerId, sharedEntryId: null } }
  return unclaimed(await openEntryByEmail(tx, email))
}
