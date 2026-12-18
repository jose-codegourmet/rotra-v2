import 'server-only'
import { creditedPlayers } from '@rotra/data/match/match.rules'
import { presentPlayerCount, rankedAtFinish } from '@rotra/data/queue-session/queueSession.rules'
import type { ClubContext } from '../auth/account-context'
import { prisma } from '../client/prisma'
import type { Prisma, ProjectionKind, SessionFinalization } from '../generated/prisma/client'
import { ServiceError } from '../service/errors'
import { toIso, toIsoOrNull } from '../service/serialize'
import { closeSessionMatchRequests } from './match-request-store'
import { freezeSessionHostsIn } from './session-host-snapshots'
import {
  LIVE_ENTRY,
  liveCourts,
  lockSession,
  mapDatabaseError,
  requireSessionAccess,
  type Tx,
} from './session-store'
import { sessionCompleteness } from './sync'

/** Reducer versions. A version is never permission to change a winner. */
export const FACT_VERSION = 1
export const SUMMARY_VERSION = 1

/** Downstream work Session done enqueues; each is unique per source + kind + version. */
export const FINALIZATION_JOBS: { kind: ProjectionKind; kindVersion: number }[] = [
  { kind: 'result_snapshot', kindVersion: 1 },
  { kind: 'player_history', kindVersion: 1 },
  { kind: 'player_rank', kindVersion: 1 },
]

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Accepted (committed) versus processing (later stages still running) for the Session done screen. */
async function statusDto(tx: Tx | typeof prisma, finalization: SessionFinalization) {
  const jobs = await tx.projectionJob.findMany({
    where: { sourceFinalizationId: finalization.sessionId },
    select: { kind: true, status: true, attempts: true, lastErrorCode: true },
  })
  const session = await tx.queueSession.findUnique({
    where: { id: finalization.sessionId },
    select: { recordGames: true },
  })
  return {
    sessionId: finalization.sessionId,
    commandId: finalization.commandId,
    state: finalization.state,
    stage: finalization.stage,
    accepted: !!finalization.committedAt,
    committedAt: toIsoOrNull(finalization.committedAt),
    completedAt: toIsoOrNull(finalization.completedAt),
    failedStage: finalization.failedStage,
    failureCode: finalization.failureCode,
    /** Record games (D-2026-11-20-02): false = not ranked; the done toast says so. */
    recordGames: session?.recordGames ?? true,
    jobs: jobs.map((j) => ({
      kind: j.kind,
      status: j.status,
      attempts: j.attempts,
      lastErrorCode: j.lastErrorCode,
    })),
  }
}

/**
 * The barriers Session done needs, read under the session lock: completeness proven (every stream
 * sealed and settled, no open conflict), no active match, and an effective ranking policy.
 * Returns what blocks, never a fabricated outcome.
 */
async function barriers(tx: Tx, sessionId: string, now: Date) {
  const [completeness, active, policy] = await Promise.all([
    sessionCompleteness(tx, sessionId),
    tx.match.count({ where: { sessionId, state: 'active' } }),
    tx.rankingPolicyVersion.findFirst({
      where: { effectiveAt: { lte: now } },
      orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
    }),
  ])
  const blocking: string[] = []
  if (active) blocking.push('active_matches')
  if (completeness.openStreams) blocking.push('unsealed_streams')
  if (completeness.openConflicts) blocking.push('open_conflicts')
  if (completeness.pendingOperations) blocking.push('pending_operations')
  if (!policy) blocking.push('no_ranking_policy')
  return { blocking, completeness, activeMatches: active, policy }
}

/**
 * Drops every match that never started. Waiting ones leave the queue; On court ones (placed, never
 * started, so not results) first give up their court and player holds, then go back to waiting and
 * are removed the same way. Their court usage closes with `operationId` as its release operation
 * (the Session done command, or a server id for Back to preparation). Runs inside the caller's
 * transaction, so the courts are free the moment it commits.
 */
export async function dropUnstarted(tx: Tx, sessionId: string, now: Date, operationId: string) {
  const placed = await tx.match.findMany({
    where: { sessionId, state: 'on_court', removedAt: null },
    select: { id: true },
  })
  const ids = placed.map((m) => m.id)
  if (ids.length) {
    await tx.matchCourtUsage.updateMany({
      where: { matchId: { in: ids }, releasedAt: null },
      // A release always names its operation (match_court_usage_release_check).
      data: { releasedAt: now, releaseOperationId: operationId },
    })
    await tx.activeCourtHold.deleteMany({ where: { matchId: { in: ids } } })
    await tx.activePlayerHold.deleteMany({ where: { matchId: { in: ids } } })
    await tx.match.updateMany({
      where: { id: { in: ids } },
      data: { state: 'waiting', placedAt: null },
    })
  }
  await tx.match.updateMany({
    where: { sessionId, state: 'waiting', removedAt: null },
    data: { removedAt: now, queuePosition: null },
  })
}

/**
 * D-2026-11-26-01: Session done takes each shuttle plan line's planned tubes off its inventory
 * item, never below zero. Removed items are skipped; no estimate means no lines. Runs inside the
 * one Session done transaction, so a retry or another device never deducts twice.
 */
async function deductPlannedShuttles(tx: Tx, clubId: string, sessionId: string) {
  // One statement: a − / + tap racing Session done is never lost (same pattern as the stock step).
  await tx.$executeRaw`
    UPDATE "inventory_items" AS i
    SET "stock" = GREATEST(i."stock" - p."tubes", 0), "revision" = i."revision" + 1, "updated_at" = now()
    FROM (
      SELECT "inventory_item_id", SUM("tubes")::int AS "tubes"
      FROM "session_shuttle_plan_lines"
      WHERE "club_id" = ${clubId}::uuid AND "session_id" = ${sessionId}::uuid
      GROUP BY "inventory_item_id"
    ) AS p
    WHERE i."id" = p."inventory_item_id" AND i."club_id" = ${clubId}::uuid AND i."removed_at" IS NULL`
}

/** Q-DONE review: what would block, plus the minimum-games shortfall warning (never a blocker). */
export async function reviewSessionDone(context: ClubContext, sessionId: string) {
  const session = await prisma.queueSession.findUnique({
    where: { clubId_id: { clubId: context.clubId, id: sessionId } },
  })
  if (!session) throw new ServiceError('not_found')
  await requireSessionAccess(context, session)
  return prisma.$transaction(async (tx) => {
    const check = await barriers(tx, sessionId, new Date())
    return {
      blocking: check.blocking,
      activeMatches: check.activeMatches,
      completeness: check.completeness,
      belowMinimum: await belowMinimum(tx, sessionId, session.minimumGames),
      unresolvedGuests: await unresolvedGuests(tx, context.clubId, sessionId),
    }
  })
}

const normalizedName = (name: string | null | undefined) =>
  (name ?? '').trim().toLocaleLowerCase().replace(/\s+/g, ' ')

/**
 * Guest review at Session done (D-2026-11-07-03, #722): roster entries whose saved player has no
 * ROTRA profile (`playerId` null: a guest, or a pending phone lookup), each with the club's own saved
 * profiles whose saved name or nickname is the same, as lightweight candidates. Club first, exact
 * name only, never a scan of similar names; the global directory is the client's online search.
 * A review surface only: nothing here links, creates or blocks (the existing tables cannot record a
 * guest → saved player link, see the ticket's notes).
 */
async function unresolvedGuests(tx: Tx, clubId: string, sessionId: string) {
  const roster = await tx.sessionPlayer.findMany({
    where: { sessionId, ...LIVE_ENTRY, clubPlayer: { playerId: null } },
    select: {
      id: true,
      clubPlayerId: true,
      nameSnapshot: true,
      clubPlayer: { select: { displayName: true, nickname: true } },
    },
    orderBy: { confirmedAt: 'asc' },
  })
  if (!roster.length) return []
  const profiles = await tx.clubPlayer.findMany({
    where: { clubId, removedAt: null, playerId: { not: null } },
    select: {
      id: true,
      displayName: true,
      nickname: true,
      player: {
        select: {
          fullName: true,
          nickname: true,
          profileState: true,
          idAllocation: { select: { rtrId: true } },
        },
      },
    },
  })
  return roster.map((entry) => {
    const names = new Set(
      [entry.clubPlayer.displayName, entry.clubPlayer.nickname, entry.nameSnapshot]
        .map(normalizedName)
        .filter(Boolean),
    )
    return {
      clubPlayerId: entry.clubPlayerId,
      sessionPlayerId: entry.id,
      name: entry.nameSnapshot,
      candidates: profiles
        .filter((p) =>
          [p.displayName, p.nickname, p.player?.fullName, p.player?.nickname].some((n) =>
            names.has(normalizedName(n)),
          ),
        )
        .map((p) => ({
          clubPlayerId: p.id,
          name: p.player?.fullName || p.displayName,
          identity: (p.player?.profileState === 'claimed' ? 'registered' : 'unclaimed') as
            | 'registered'
            | 'unclaimed',
          rtrId: p.player?.idAllocation?.rtrId ?? null,
        })),
    }
  })
}

/**
 * Session game credit after in-game substitutions (QM choice), as `match:entry` keys. `credit_to`
 * sits on the incoming segment: `incoming` gives the game to that entry, `outgoing` to the entry
 * whose segment the same operation closed. The substitute command keeps one choice per team slot.
 * Session counting only (minimum, session summaries); facts keep `fullParticipation` strict, so
 * long-term performance and rank never see it.
 */
function creditedKeys(
  parts: {
    id: string
    matchId: string
    sessionPlayerId: string
    joinedOperationId: string
    leftOperationId: string | null
    creditTo: 'none' | 'incoming' | 'outgoing'
  }[],
) {
  const keys = new Set<string>()
  for (const p of parts) {
    if (p.creditTo === 'incoming') keys.add(`${p.matchId}:${p.sessionPlayerId}`)
    if (p.creditTo !== 'outgoing') continue
    const out = parts.find(
      (o) => o.matchId === p.matchId && o.id !== p.id && o.leftOperationId === p.joinedOperationId,
    )
    if (out) keys.add(`${p.matchId}:${out.sessionPlayerId}`)
  }
  return keys
}

/**
 * D-2026-12-18-01: the team each credited game counts for, as `match:entry` keys: the credited
 * slot's team, the side `countedTeam` in the data rules picks. The substitutions are built as
 * `matchView` builds them (a closed segment and the segment its operation opened, team of the
 * closed one, which Switch sides never changes) and read by `creditedPlayers`, so a person credited
 * in more than one slot takes the same team the standings give them.
 */
function creditedTeams(
  parts: {
    id: string
    matchId: string
    sessionPlayerId: string
    team: 'A' | 'B'
    joinedOperationId: string
    leftOperationId: string | null
    leftAt: Date | null
    creditTo: 'none' | 'incoming' | 'outgoing'
  }[],
) {
  const teams = new Map<string, 'A' | 'B'>()
  for (const matchId of new Set(parts.map((p) => p.matchId))) {
    const segments = parts.filter((p) => p.matchId === matchId)
    const substitutions = segments
      .filter((out) => out.leftAt && out.leftOperationId)
      .flatMap((out) => {
        const incoming = segments.find(
          (p) => p.joinedOperationId === out.leftOperationId && p.id !== out.id,
        )
        return incoming
          ? [
              {
                outId: out.sessionPlayerId,
                inId: incoming.sessionPlayerId,
                team: out.team,
                at: out.leftAt?.getTime() ?? 0,
                creditTo: incoming.creditTo,
              },
            ]
          : []
      })
    for (const [entryId, team] of creditedPlayers({ substitutions }))
      teams.set(`${matchId}:${entryId}`, team)
  }
  return teams
}

/**
 * Participations of the session's completed matches, with what session credit needs, in the
 * order `matchView` reads them (joined, then id).
 */
async function completedParticipations(tx: Tx, sessionId: string) {
  return tx.matchParticipation.findMany({
    where: { sessionId, match: { state: 'completed', decision: { kind: 'completed' } } },
    select: {
      id: true,
      sessionPlayerId: true,
      matchId: true,
      team: true,
      startedWithMatch: true,
      finishedWithMatch: true,
      joinedOperationId: true,
      leftOperationId: true,
      leftAt: true,
      creditTo: true,
    },
    orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
  })
}

/**
 * Entries with fewer counted games than the target: full games plus games the operator gave them
 * after a substitution. A warning only (Match done ≠ Session done). Invalid matches give nothing.
 */
async function belowMinimum(tx: Tx, sessionId: string, minimumGames: number) {
  if (minimumGames <= 0) return []
  const roster = await tx.sessionPlayer.findMany({ where: { sessionId, ...LIVE_ENTRY } })
  const games = await countedGamesByEntry(tx, sessionId)
  return roster
    .map((r) => ({ sessionPlayerId: r.id, name: r.nameSnapshot, games: games.get(r.id) ?? 0 }))
    .filter((r) => r.games < minimumGames)
}

/**
 * Counted games per roster entry from the session's completed matches: full games plus games the
 * operator gave after a substitution (the same count as `countedGames` in the data rules). Set games
 * played (#717) stores its adjustment against this number.
 */
export async function countedGamesByEntry(tx: Tx, sessionId: string) {
  const parts = await completedParticipations(tx, sessionId)
  const segments = new Map<string, number>()
  for (const p of parts)
    segments.set(
      `${p.matchId}:${p.sessionPlayerId}`,
      (segments.get(`${p.matchId}:${p.sessionPlayerId}`) ?? 0) + 1,
    )
  const counted = creditedKeys(parts)
  for (const p of parts)
    if (
      p.startedWithMatch &&
      p.finishedWithMatch &&
      segments.get(`${p.matchId}:${p.sessionPlayerId}`) === 1
    )
      counted.add(`${p.matchId}:${p.sessionPlayerId}`)
  const games = new Map<string, number>()
  for (const key of counted) {
    const entryId = key.slice(key.indexOf(':') + 1)
    games.set(entryId, (games.get(entryId) ?? 0) + 1)
  }
  return games
}

/**
 * Builds the authoritative fact rows: one per (completed match, participant), with full
 * participation recomputed from segments (started, finished, one segment). Invalid matches have no
 * decision of kind completed and so produce nothing.
 */
async function buildFacts(tx: Tx, sessionId: string) {
  const matches = await tx.match.findMany({
    where: { sessionId, state: 'completed', decision: { kind: 'completed' } },
    // Segment order: a player's last segment (their team) is the latest, whatever the row order.
    include: {
      participations: { orderBy: [{ segmentNo: 'asc' }, { id: 'asc' }] },
      decision: true,
    },
    orderBy: { matchNo: 'asc' },
  })
  const entries = new Map(
    (await tx.sessionPlayer.findMany({ where: { sessionId } })).map((e) => [e.id, e]),
  )
  const facts: Prisma.PlayerMatchFactCreateManyInput[] = []
  for (const match of matches) {
    const decision = match.decision
    if (!decision?.winningTeam) continue
    const byPlayer = new Map<string, typeof match.participations>()
    for (const p of match.participations)
      byPlayer.set(p.sessionPlayerId, [...(byPlayer.get(p.sessionPlayerId) ?? []), p])
    const finishers = match.participations.filter((p) => p.finishedWithMatch)
    for (const [entryId, segments] of byPlayer) {
      const entry = entries.get(entryId)
      if (!entry) continue
      if (entry.skillLevelId == null)
        throw new ServiceError('invalid', { roster: `${entry.nameSnapshot} has no level.` })
      const last = segments[segments.length - 1] as (typeof segments)[number]
      const team = last.team
      facts.push({
        clubId: match.clubId,
        sessionId,
        matchId: match.id,
        sessionPlayerId: entryId,
        clubPlayerId: entry.clubPlayerId,
        playerIdAtFinalization: entry.playerIdAtEntry,
        playedAt: match.startedAt ?? match.endedAt ?? decision.confirmedAt,
        format: match.format,
        team,
        winningTeam: decision.winningTeam,
        fullParticipation: segments.length === 1 && last.startedWithMatch && last.finishedWithMatch,
        standardMatch: match.format === 'singles' || match.format === 'doubles',
        skillLevelSnapshotId: entry.skillLevelId,
        partnerEntryIds: finishers
          .filter((p) => p.team === team && p.sessionPlayerId !== entryId)
          .map((p) => p.sessionPlayerId),
        opponentEntryIds: finishers.filter((p) => p.team !== team).map((p) => p.sessionPlayerId),
        teamAScore: decision.teamAScore,
        teamBScore: decision.teamBScore,
        factVersion: FACT_VERSION,
      })
    }
  }
  return facts
}

/**
 * Per-entry session totals from the facts: full games plus credited substitute games (`credited`,
 * `match:entry` keys), so they agree with the session standings. Partial games nobody was given
 * count nothing. A full game is won or lost with the fact's team; a credited game with the
 * credited slot's team (`teams`, D-2026-12-18-01), even when the player finished on the other team.
 */
function summaries(
  sessionId: string,
  facts: Prisma.PlayerMatchFactCreateManyInput[],
  credited: Set<string>,
  teams: Map<string, 'A' | 'B'>,
  roster: {
    id: string
    clubId: string
    clubPlayerId: string
    playerIdAtEntry: string | null
    skillLevelId: number | null
  }[],
  now: Date,
) {
  return roster.map((entry) => {
    const full = facts.filter(
      (f) =>
        f.sessionPlayerId === entry.id &&
        (f.fullParticipation || credited.has(`${f.matchId}:${f.sessionPlayerId}`)),
    )
    const wins = full.filter(
      (f) =>
        (f.fullParticipation
          ? f.team
          : (teams.get(`${f.matchId}:${f.sessionPlayerId}`) ?? f.team)) === f.winningTeam,
    ).length
    return {
      clubId: entry.clubId,
      sessionId,
      sessionPlayerId: entry.id,
      clubPlayerId: entry.clubPlayerId,
      playerIdSnapshot: entry.playerIdAtEntry,
      fullGames: full.length,
      standardGames: full.filter((f) => f.standardMatch).length,
      funGames: full.filter((f) => !f.standardMatch).length,
      wins,
      losses: full.length - wins,
      skillLevelSnapshotId: entry.skillLevelId,
      summaryVersion: SUMMARY_VERSION,
      projectedAt: now,
    }
  })
}

/**
 * D-2026-12-14-02: whether Session done turns Record games off. A Record games session stays ranked
 * only with 2+ live courts and 16+ counted players (`presentPlayerCount`): roster entries present at
 * Finish (live, not released or No show) or that took part in a started match. A participation
 * counts when it was in at the start or still in after it (a pre-start swap does not); a player who
 * played and then left still counts.
 */
async function rankedDowngradeAtFinish(tx: Tx, sessionId: string, recordGames: boolean) {
  if (!recordGames) return false
  const [courts, entries, parts] = await Promise.all([
    liveCourts(tx, sessionId),
    tx.sessionPlayer.findMany({
      where: { sessionId },
      select: { id: true, present: true, releasedAt: true, noShowAt: true },
    }),
    tx.matchParticipation.findMany({
      where: { sessionId, match: { startedAt: { not: null } } },
      select: {
        sessionPlayerId: true,
        startedWithMatch: true,
        leftAt: true,
        match: { select: { startedAt: true } },
      },
    }),
  ])
  const played = new Set(
    parts
      .filter(
        (p) =>
          p.startedWithMatch ||
          p.leftAt == null ||
          (p.match.startedAt != null && p.leftAt > p.match.startedAt),
      )
      .map((p) => p.sessionPlayerId),
  )
  return !rankedAtFinish({
    courts: courts.length,
    players: presentPlayerCount(
      entries.map((e) => ({
        id: e.id,
        present: e.present && e.releasedAt == null && e.noShowAt == null,
      })),
      played,
    ),
  })
}

/**
 * Q-DONE · Session done, once. One transaction under the session lock checks every barrier, then
 * commits the one `session_finalizations` row (frozen by trigger), the facts, the session
 * summaries, `completed` state, the released offline reservation and the downstream projection
 * jobs. A retry with the same command returns the committed status; another command for an
 * already-finalized session gets the same status and never double-counts. Projection or slide
 * failures retry their jobs without repeating this.
 *
 * A session with Record games off (D-2026-11-20-02) finishes exactly like any other: the same
 * barriers, facts, session summaries, result snapshot and player history. Only the leaderboard,
 * win-rate and rank reads skip its facts (by `queue_sessions.record_games`), so it enqueues no rank
 * job. A Record games session short of 2 courts or 16 counted players turns Record games off first,
 * in the same transaction, and finishes Not ranked (D-2026-12-14-02): `rankedDowngraded` says so.
 */
export async function finalizeSession(
  context: ClubContext,
  sessionId: string,
  input: { commandId: string },
) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const session = await lockSession(tx, context, sessionId)
        const existing = await tx.sessionFinalization.findUnique({ where: { sessionId } })
        if (existing)
          return {
            status: await statusDto(tx, existing),
            warnings: { belowMinimum: [] },
            rankedDowngraded: false,
          }
        await requireSessionAccess(context, session, tx)
        if (session.state !== 'active')
          throw new ServiceError('invalid', { state: 'Only a running session can be finished.' })
        const now = new Date()
        const check = await barriers(tx, sessionId, now)
        if (check.blocking.length || !check.policy)
          throw new ServiceError('conflict', Object.fromEntries(check.blocking.map((b) => [b, b])))
        const streams = await tx.deviceSessionStream.findMany({
          where: { sessionId, state: 'sealed' },
          orderBy: { id: 'asc' },
        })
        const manifest = streams.map((s) => ({
          streamId: s.id,
          finalSequence: s.sealedFinalSequence?.toString() ?? '0',
          digest: s.sealedDigest ? Buffer.from(s.sealedDigest).toString('hex') : null,
        }))
        const warnings = { belowMinimum: await belowMinimum(tx, sessionId, session.minimumGames) }
        // D-2026-12-14-02: short of 2 courts or 16 counted players, Record games turns off before
        // anything is written, so the session finishes Not ranked (the trigger allows exactly
        // true → false while the session is active).
        const rankedDowngraded = await rankedDowngradeAtFinish(tx, sessionId, session.recordGames)
        if (rankedDowngraded)
          await tx.queueSession.update({ where: { id: sessionId }, data: { recordGames: false } })
        const ranked = session.recordGames && !rankedDowngraded
        // Record games off (D-2026-11-20-02): facts, summaries and results are written like any
        // session; only the leaderboard, win-rate and rank reads skip the session.
        const facts = await buildFacts(tx, sessionId)
        const factsDigest = await sha256(
          JSON.stringify(
            facts
              .map((f) => [
                f.matchId,
                f.sessionPlayerId,
                f.team,
                f.winningTeam,
                f.fullParticipation,
                f.teamAScore,
                f.teamBScore,
              ])
              .sort((a, b) => `${a[0]}${a[1]}`.localeCompare(`${b[0]}${b[1]}`)),
          ),
        )
        const finalization = await tx.sessionFinalization.create({
          data: {
            sessionId,
            clubId: context.clubId,
            commandId: input.commandId,
            state: 'committed',
            stage: 'player_records',
            streamManifest: manifest,
            manifestDigest: await sha256(JSON.stringify(manifest)),
            acceptedSessionRevision: session.revision,
            policyVersionId: check.policy.id,
            startedAt: now,
            committedAt: now,
            factsDigest,
          },
        })
        if (facts.length) await tx.playerMatchFact.createMany({ data: facts })
        const roster = await tx.sessionPlayer.findMany({ where: { sessionId, ...LIVE_ENTRY } })
        const parts = await completedParticipations(tx, sessionId)
        await tx.clubSessionPlayerSummary.createMany({
          data: summaries(sessionId, facts, creditedKeys(parts), creditedTeams(parts), roster, now),
        })
        await dropUnstarted(tx, sessionId, now, input.commandId)
        // Handicap · tonight is session only (D-2026-11-25-03): Session done clears it.
        await tx.sessionPlayer.updateMany({
          where: { sessionId, NOT: { handicapSpots: { isEmpty: true } } },
          data: { handicapSpots: [] },
        })
        // Finishing closes every open match request (kept on the record, hidden).
        await closeSessionMatchRequests(tx, sessionId, now)
        await tx.queueSession.update({
          where: { id: sessionId },
          data: { state: 'completed', finalizedAt: now, revision: { increment: 1 } },
        })
        // #1008: the hosts current at the end are this session's hosts from now on (name refreshed).
        await freezeSessionHostsIn(tx, sessionId, now)
        await tx.clubSessionReservation.deleteMany({ where: { clubId: context.clubId, sessionId } })
        await deductPlannedShuttles(tx, context.clubId, sessionId)
        await tx.projectionJob.create({
          data: {
            kind: 'club_session_summaries',
            kindVersion: SUMMARY_VERSION,
            sourceType: 'finalization',
            sourceFinalizationId: sessionId,
            status: 'done',
            completedAt: now,
          },
        })
        // A not ranked session never moves the skill rank, so it enqueues no rank job (and sends
        // no "Your rank was updated" notification); its snapshot and history jobs run as usual.
        for (const job of FINALIZATION_JOBS.filter((j) => ranked || j.kind !== 'player_rank'))
          await tx.projectionJob.create({
            data: {
              kind: job.kind,
              kindVersion: job.kindVersion,
              sourceType: 'finalization',
              sourceFinalizationId: sessionId,
            },
          })
        return { status: await statusDto(tx, finalization), warnings, rankedDowngraded }
      },
      { timeout: 30_000 },
    )
  } catch (error) {
    if (error instanceof ServiceError) throw error
    // A concurrent Session done lost the PK race: return the winner's committed status.
    if ((error as { code?: string })?.code === 'P2002')
      return {
        status: await readFinalizationStatus(context, sessionId),
        warnings: { belowMinimum: [] },
        rankedDowngraded: false,
      }
    mapDatabaseError(error)
  }
}

/** Q-DONE · status after a lost response: recover by session, never by repeating the commit. */
export async function readFinalizationStatus(context: ClubContext, sessionId: string) {
  const finalization = await prisma.sessionFinalization.findUnique({ where: { sessionId } })
  if (!finalization || finalization.clubId !== context.clubId) throw new ServiceError('not_found')
  return statusDto(prisma, finalization)
}

/**
 * Marks the finalization `done` once every downstream job is done, or records the failed stage
 * when a job has failed. Canonical columns are frozen; only state/stage move.
 */
export async function settleFinalization(tx: Tx, sessionId: string) {
  const finalization = await tx.sessionFinalization.findUnique({ where: { sessionId } })
  if (!finalization?.committedAt || finalization.state === 'done') return finalization
  const jobs = await tx.projectionJob.findMany({ where: { sourceFinalizationId: sessionId } })
  const failed = jobs.find((j) => j.status === 'failed')
  if (failed)
    return tx.sessionFinalization.update({
      where: { sessionId },
      data: {
        state: 'failed',
        failedStage: failed.kind === 'result_snapshot' ? 'slides' : 'player_records',
        failureCode: failed.lastErrorCode ?? 'projection_failed',
        revision: { increment: 1 },
      },
    })
  if (jobs.every((j) => j.status === 'done'))
    return tx.sessionFinalization.update({
      where: { sessionId },
      data: {
        state: 'done',
        stage: 'slides',
        failedStage: null,
        failureCode: null,
        completedAt: new Date(),
        revision: { increment: 1 },
      },
    })
  const snapshotDone = jobs.some((j) => j.kind === 'result_snapshot' && j.status === 'done')
  return tx.sessionFinalization.update({
    where: { sessionId },
    data: {
      state: 'committed',
      stage: snapshotDone ? 'slides' : 'player_records',
      failedStage: null,
      failureCode: null,
      revision: { increment: 1 },
    },
  })
}

/**
 * Q-DONE · Mark session invalid. No finalization, facts or official contribution; the reservation
 * is released. Refused while a match is active or after Session done.
 */
export async function invalidateSession(
  context: ClubContext,
  sessionId: string,
  input: { reason: string },
) {
  const reason = input.reason.trim()
  if (!reason) throw new ServiceError('invalid', { reason: 'Say why this session is invalid.' })
  return prisma.$transaction(async (tx) => {
    const session = await lockSession(tx, context, sessionId)
    if (session.state === 'invalid')
      return { state: 'invalid' as const, invalidReason: session.invalidReason }
    if (session.state === 'completed' || session.state === 'finalizing')
      throw new ServiceError('invalid', { state: 'A finished session can’t be marked invalid.' })
    await requireSessionAccess(context, session, tx)
    if (await tx.match.count({ where: { sessionId, state: 'active' } }))
      throw new ServiceError('conflict', {
        matches: 'Finish or mark invalid every active match first.',
      })
    await tx.match.updateMany({
      where: { sessionId, state: 'waiting', removedAt: null },
      data: { removedAt: new Date(), queuePosition: null },
    })
    await closeSessionMatchRequests(tx, sessionId)
    await tx.queueSession.update({
      where: { id: sessionId },
      data: { state: 'invalid', invalidReason: reason, revision: { increment: 1 } },
    })
    // #1008: an invalid session keeps the hosts it had when it ended, like a finished one.
    const now = new Date()
    await freezeSessionHostsIn(tx, sessionId, now)
    await tx.clubSessionReservation.deleteMany({ where: { clubId: context.clubId, sessionId } })
    return { state: 'invalid' as const, invalidReason: reason, at: toIso(now) }
  })
}
