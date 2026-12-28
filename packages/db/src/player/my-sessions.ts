import 'server-only'
import { sharePositions } from '@rotra/data/match/match.rules'
import { effectiveVisibility } from '@rotra/data/player/visibility-rules'
import { maskPublicName } from '@rotra/data/public-session/rules'
import type { PlayerContext } from '../auth/account-context'
import { prisma } from '../client/prisma'
import type { Prisma } from '../generated/prisma/client'
import { LIVE_ENTRY, orderedWaitlist } from '../queue/session-store'
import { toIso } from '../service/serialize'
import { isMasked } from './masking'
import { ENTRY_PLAYER_SELECT, entryPlayer, readPlayerMatchHistory } from './projections'

type Tx = Prisma.TransactionClient

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Upcoming and running sessions. `finalizing` reads as live until Session done commits. */
const OPEN_STATES = ['prepared', 'active', 'finalizing'] as const

/**
 * Every club identity that is the player's: their own saved players at each club (removed rows
 * too, as history keeps them) plus guest identities confirmed as theirs and not revoked.
 */
async function myClubPlayerIds(tx: Tx, playerId: string) {
  const [own, attributed] = await Promise.all([
    tx.clubPlayer.findMany({ where: { playerId }, select: { id: true } }),
    tx.playerHistoryAttribution.findMany({
      where: { playerId, revokedAt: null },
      select: { clubPlayerId: true },
    }),
  ])
  return [...new Set([...own.map((r) => r.id), ...attributed.map((r) => r.clubPlayerId)])]
}

/** Results count as shared only while the page is published with the standings slide. */
async function sharedStandings(tx: Tx | typeof prisma, sessionIds: string[]) {
  if (!sessionIds.length) return new Set<string>()
  const rows = await tx.sessionPublication.findMany({
    where: {
      sessionId: { in: sessionIds },
      state: 'published',
      publishedSlides: { has: 'standings' },
    },
    select: { sessionId: true },
  })
  return new Set(rows.map((r) => r.sessionId))
}

/**
 * P-OWN-PROFILE · My sessions: open sessions where the player holds a slot, waits on the waitlist
 * or has a pending join request, plus their finished sessions from saved history and whether each
 * one's results are shared. Times are raw; the client formats them as the mock does.
 */
export async function readMySessions(context: PlayerContext) {
  const { playerId } = context
  const open = await prisma.$transaction(async (tx) => {
    const ids = await myClubPlayerIds(tx, playerId)
    const sessions = await tx.queueSession.findMany({
      where: {
        state: { in: [...OPEN_STATES] },
        OR: [
          { rosterEntries: { some: { clubPlayerId: { in: ids }, ...LIVE_ENTRY } } },
          { waitlistEntries: { some: { clubPlayerId: { in: ids } } } },
          {
            joinRequests: {
              some: { status: 'pending', OR: [{ playerId }, { clubPlayerId: { in: ids } }] },
            },
          },
        ],
      },
      orderBy: [{ scheduledStartAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        title: true,
        state: true,
        publicSlug: true,
        scheduledStartAt: true,
        scheduledEndAt: true,
        club: { select: { name: true } },
        rosterEntries: {
          where: { clubPlayerId: { in: ids }, ...LIVE_ENTRY },
          select: { id: true },
          take: 1,
        },
      },
    })
    const mine = new Set(ids)
    const rows = []
    for (const s of sessions) {
      const waitlist = s.rosterEntries.length ? [] : await orderedWaitlist(tx, s.id)
      const index = waitlist.findIndex((w) => mine.has(w.clubPlayerId))
      rows.push({
        id: s.id,
        title: s.title,
        slug: s.publicSlug,
        start: toIso(s.scheduledStartAt),
        end: toIso(s.scheduledEndAt),
        clubName: s.club.name,
        status: s.rosterEntries.length
          ? s.state === 'prepared'
            ? ('confirmed' as const)
            : ('live' as const)
          : index >= 0
            ? ('waitlist' as const)
            : ('requested' as const),
        waitlistPosition: index >= 0 ? index + 1 : null,
      })
    }
    return rows
  })
  const history = await readPlayerMatchHistory(playerId)
  const shared = await sharedStandings(
    prisma,
    history.map((s) => s.id),
  )
  return {
    sessions: open,
    finished: history
      .filter((s) => s.finishedAt)
      .map((s) => ({
        id: s.id,
        title: s.title,
        clubName: s.clubName,
        finishedAt: s.finishedAt as string,
        published: shared.has(s.id),
      })),
  }
}

/**
 * The share card's saved results for one finished session of the signed-in player: whether the
 * club shared its standings, the player's published standing, and each of the player's own games'
 * other players. Own games are shareable before the club publishes (D-2026-11-13-06), so the
 * people come back for an unpublished session too; only `published` and `position` (Share result)
 * wait for the standings to be shared. Only games the player played are read. The card is an image
 * anyone may see, so names are the ones a visitor gets: a guest (no profile with an RTR ID) shows a
 * masked name and the picture the club set for it (D-2026-11-09-12), else initials, as on the
 * session page; a Private or Always private player shows a masked name and their own picture.
 */
export async function readMyShareSession(context: PlayerContext, sessionId: string) {
  const empty = { published: false, position: null, games: {} }
  if (!UUID.test(sessionId)) return empty
  return prisma.$transaction(async (tx) => {
    const publication = await tx.sessionPublication.findUnique({
      where: { sessionId },
      select: {
        state: true,
        publishedSlides: true,
        publishedSnapshot: { select: { standings: true } },
      },
    })
    const published =
      publication?.state === 'published' && publication.publishedSlides.includes('standings')
    const ids = await myClubPlayerIds(tx, context.playerId)
    const mine = new Set(ids)
    const saved = published ? publication?.publishedSnapshot?.standings : undefined
    const standings = Array.isArray(saved)
      ? sharePositions(
          saved as { clubPlayerId?: unknown; position: number; wins: number; losses: number }[],
        )
      : []
    const standing = standings.find(
      (row) => typeof row.clubPlayerId === 'string' && mine.has(row.clubPlayerId),
    )
    const facts = await tx.playerMatchFact.findMany({
      where: { sessionId, clubPlayerId: { in: ids } },
      select: { matchId: true, partnerEntryIds: true, opponentEntryIds: true },
    })
    const entryIds = [
      ...new Set(facts.flatMap((f) => [...f.partnerEntryIds, ...f.opponentEntryIds])),
    ]
    const entries = await tx.sessionPlayer.findMany({
      where: { sessionId, id: { in: entryIds } },
      select: {
        id: true,
        nameSnapshot: true,
        clubPlayer: { select: { avatarRef: true, player: { select: ENTRY_PLAYER_SELECT } } },
        playerAtEntry: { select: ENTRY_PLAYER_SELECT },
      },
    })
    // Masked as for a visitor, not for the signed-in player who shares; the picture stays.
    const byId = new Map(
      entries.map((e) => {
        const player = entryPlayer(e)
        return [
          e.id,
          !player?.idAllocation
            ? { name: maskPublicName(e.nameSnapshot), picture: e.clubPlayer.avatarRef ?? null }
            : isMasked(effectiveVisibility(player), null, player.id)
              ? { name: maskPublicName(e.nameSnapshot), picture: player.avatarRef }
              : { name: e.nameSnapshot, picture: player.avatarRef },
        ]
      }),
    )
    const participant = (id: string) => byId.get(id) ?? { name: maskPublicName(''), picture: null }
    return {
      published,
      position: published && typeof standing?.position === 'number' ? standing.position : null,
      games: Object.fromEntries(
        facts.map((f) => [
          f.matchId,
          {
            partners: f.partnerEntryIds.map(participant),
            opponents: f.opponentEntryIds.map(participant),
          },
        ]),
      ),
    }
  })
}
