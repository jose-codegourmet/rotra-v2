import { optionalPlayerId } from '@rotra/db/player/club-page'
import { requireProfileAccess } from '@rotra/db/player/profile'
import { readPlayerRank } from '@rotra/db/player/projections'
import { handleVisitorRequest } from '@rotra/db/service/handler'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * P-RANK-DETAIL read: the stored rank projection of an approved algorithm, or null (no rank yet).
 * No rank formula is approved (#247), so the level stays null and nobody is leaderboard-eligible. It
 * carries the player's name, so it is refused like the profile page for a viewer who may not open it
 * (D-2026-12-15-01), and a masked player (B-54, B-63) reads as the masked name only. The answer is
 * per viewer and never cached.
 */
export async function GET(_request: Request, ctx: RouteContext<'/api/players/[playerId]/rank'>) {
  const { playerId } = await ctx.params
  return handleVisitorRequest('player.public-profile', async () => {
    const viewerId = await optionalPlayerId(routeCookieAdapter(await cookies()))
    await requireProfileAccess(playerId, viewerId)
    return { body: { rank: await readPlayerRank(playerId, viewerId) } }
  })
}
