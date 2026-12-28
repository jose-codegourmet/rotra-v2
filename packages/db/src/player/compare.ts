import 'server-only'
import { matchFaceAccess, projectMatchFace } from '@rotra/data/match-page/rules'
import type {
  ComparePlayer,
  PlayerCompare,
  PlayerCompareFilter,
  PlayerCompareOptions,
  PlayerCompareStats,
  SharedGamePlayer,
  SharedPlayerGame,
} from '@rotra/data/player-compare/types'
import type { PlayerContext } from '../auth/account-context'
import { prisma } from '../client/prisma'
import type { Prisma } from '../generated/prisma/client'
import { ServiceError } from '../service/errors'
import { readLeaderboardPlaces } from './leaderboard'
import { readVisibleProfile } from './profile'
import { entryIdentity, readPlayerMatchHistory, readPlayerRank } from './projections'

const PAGE_SIZE = 3
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type ComparePageRow = {
  all_count: number
  h2h_count: number
  together_count: number
  all_my_wins: number
  h2h_my_wins: number
  together_my_wins: number
  page: number
  total: number
  games: SharedPlayerGame[]
}

const percentage = (wins: number, games: number) =>
  games ? Math.round((wins / games) * 100) : null

function stats(games: number, myWins: number, otherWins: number): PlayerCompareStats {
  return {
    games,
    myWins,
    otherWins,
    myWinRate: percentage(myWins, games),
    otherWinRate: percentage(otherWins, games),
  }
}

async function comparePlayer(
  profile: Awaited<ReturnType<typeof readVisibleProfile>>,
  places: Awaited<ReturnType<typeof readLeaderboardPlaces>>,
): Promise<ComparePlayer> {
  const playerId = profile.playerId
  const [rank, history] = await Promise.all([
    readPlayerRank(playerId),
    readPlayerMatchHistory(playerId),
  ])
  const games = history
    .flatMap((session) => session.games)
    .filter(
      (game) =>
        game.counting === 'counted' && (game.format === 'singles' || game.format === 'doubles'),
    )
  return {
    profile: {
      playerId: profile.playerId,
      fullName: profile.fullName,
      nickname: profile.nickname,
      picture: profile.picture,
      leaderboardPlaces: places.get(playerId) ?? [],
    },
    rank,
    overallWinRate: percentage(games.filter((game) => game.result === 'won').length, games.length),
  }
}

const COURT_PLAYER = {
  id: true,
  avatarRef: true,
  profileState: true,
  profileVisibility: true,
  idAllocation: { select: { rtrId: true } },
} as const satisfies Prisma.PlayerSelect

const readCourtEntries = (ids: string[]) =>
  prisma.sessionPlayer.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      nameSnapshot: true,
      clubPlayer: { select: { player: { select: COURT_PLAYER } } },
      playerAtEntry: { select: COURT_PLAYER },
    },
  })
type CourtEntry = Awaited<ReturnType<typeof readCourtEntries>>[number]

/**
 * A face as the match page shows it to this viewer (`projectMatchFace`). The player of an entry is
 * the one it was made for, else the player its club record is linked to now (registered after the
 * game). The name and picture `rotra_player_compare` gives stay only when it names that player and
 * the viewer may see the name. An entry that is not found is a guest with no name.
 */
function projectSharedFace(
  face: SharedGamePlayer,
  entry: CourtEntry | undefined,
  viewerId: string,
): SharedGamePlayer {
  const player = entry?.playerAtEntry ?? entry?.clubPlayer.player ?? null
  const identity = entryIdentity(entry && { ...entry, playerAtEntry: player })
  const access = matchFaceAccess(identity, viewerId)
  if (identity.kind === 'player' && !access.nameMasked && face.playerId === identity.playerId)
    return face
  const shown = projectMatchFace(
    { name: entry?.nameSnapshot ?? '', picture: player?.avatarRef ?? null },
    identity,
    viewerId,
  )
  return {
    ...face,
    name: shown.name,
    pictureName: shown.name,
    playerId: shown.playerId,
    pictureUrl: shown.picture,
    level: access.levelHidden ? null : face.level,
  }
}

/** The page's games, with the viewer's rules on the people on court who are not being compared. */
async function projectSharedGames(games: SharedPlayerGame[], viewerId: string, otherId: string) {
  const compared = (face: SharedGamePlayer) =>
    face.playerId === viewerId || face.playerId === otherId
  const ids = games
    .flatMap((game) => [...game.mine, ...game.theirs])
    .filter((face) => !compared(face))
    .map((face) => face.id)
  if (!ids.length) return games
  const byEntry = new Map((await readCourtEntries(ids)).map((entry) => [entry.id, entry]))
  const project = (face: SharedGamePlayer) =>
    compared(face) ? face : projectSharedFace(face, byEntry.get(face.id), viewerId)
  return games.map((game) => ({
    ...game,
    mine: game.mine.map(project),
    theirs: game.theirs.map(project),
  }))
}

/**
 * Signed-in P-COMPARE. The caller supplies only the other player; the verified account identifies
 * the viewer. Rank readers are reused unchanged, with their existing provisional/null behavior.
 * One SQL function reads shared final matches; this wrapper aggregates the full record while
 * returning only three game rows. No projection job, cron or finalization side effect is involved.
 * The other people on court are shown as on the match page (`projectSharedGames`).
 */
export async function readPlayerCompare(
  context: PlayerContext,
  otherId: string,
  options: PlayerCompareOptions = {},
): Promise<PlayerCompare | null> {
  if (!UUID.test(otherId)) throw new ServiceError('not_found')
  if (context.playerId === otherId) return null
  const filter: PlayerCompareFilter = options.filter ?? 'all'
  const requested = options.page ?? 0
  if (
    !['all', 'h2h', 'together'].includes(filter) ||
    !Number.isSafeInteger(requested) ||
    requested < 0
  )
    throw new ServiceError('invalid')
  const [viewerProfile, otherProfile] = await Promise.all([
    readVisibleProfile(context.playerId, context.playerId),
    readVisibleProfile(otherId, context.playerId),
  ])
  const places = await readLeaderboardPlaces([context.playerId, otherId])
  const [viewer, other, rows] = await Promise.all([
    comparePlayer(viewerProfile, places),
    comparePlayer(otherProfile, places),
    prisma.$queryRaw<ComparePageRow[]>`
      WITH shared AS MATERIALIZED (
        SELECT c.* FROM public.rotra_player_compare(${context.playerId}::uuid, ${otherId}::uuid) c
        -- A session with Record games off is not ranked (D-2026-11-20-02): out of the win rates.
        WHERE NOT EXISTS (
          SELECT 1 FROM "queue_sessions" s WHERE s."id" = c.session_id AND s."record_games" = false
        )
      ), totals AS (
        SELECT count(*)::integer AS all_count,
          (count(*) FILTER (WHERE NOT together))::integer AS h2h_count,
          (count(*) FILTER (WHERE together))::integer AS together_count,
          (count(*) FILTER (WHERE me_won))::integer AS all_my_wins,
          (count(*) FILTER (WHERE NOT together AND me_won))::integer AS h2h_my_wins,
          (count(*) FILTER (WHERE together AND me_won))::integer AS together_my_wins
        FROM shared
      ), filtered AS (
        SELECT * FROM shared
        WHERE ${filter} = 'all' OR (${filter} = 'h2h' AND NOT together)
          OR (${filter} = 'together' AND together)
      ), paging AS (
        SELECT count(*)::integer AS total,
          least(${requested}::bigint, greatest(0, (count(*) - 1) / ${PAGE_SIZE}))::integer AS page
        FROM filtered
      ), page_rows AS (
        SELECT * FROM filtered
        ORDER BY finished_at DESC, match_id
        LIMIT ${PAGE_SIZE} OFFSET (SELECT page::bigint * ${PAGE_SIZE} FROM paging)
      )
      SELECT totals.*, paging.page, paging.total,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id', match_id,
            'format', format,
            'mine', mine,
            'theirs', theirs,
            'meWon', me_won,
            'together', together,
            'score', CASE WHEN team_a_score IS NULL OR team_b_score IS NULL THEN NULL
              WHEN viewer_team = 'A' THEN team_a_score::text || '–' || team_b_score::text
              ELSE team_b_score::text || '–' || team_a_score::text END,
            'finishedAt', finished_at,
            'sessionId', session_id,
            'sessionTitle', session_title,
            'clubId', club_id,
            'clubName', club_name
          ) ORDER BY finished_at DESC, match_id) FROM page_rows
        ), '[]'::jsonb) AS games
      FROM totals CROSS JOIN paging
    `,
  ])
  const row = rows[0]
  if (!row) throw new ServiceError('unavailable')
  return {
    viewer,
    other,
    counts: { all: row.all_count, h2h: row.h2h_count, together: row.together_count },
    stats: {
      all: stats(
        row.all_count,
        row.all_my_wins,
        row.h2h_count - row.h2h_my_wins + row.together_my_wins,
      ),
      h2h: stats(row.h2h_count, row.h2h_my_wins, row.h2h_count - row.h2h_my_wins),
      together: stats(row.together_count, row.together_my_wins, row.together_my_wins),
    },
    filter,
    page: row.page,
    pageSize: PAGE_SIZE,
    total: row.total,
    games: await projectSharedGames(row.games, context.playerId, otherId),
  }
}
