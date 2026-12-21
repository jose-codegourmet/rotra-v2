import { optionalPlayerId } from '@rotra/db/player/club-page'
import { requireProfileAccess } from '@rotra/db/player/profile'
import { readPlayerRank } from '@rotra/db/player/projections'
import { handleVisitorRequest } from '@rotra/db/service/handler'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * P-RANK-DETAIL read: the stored rank projection of an approved algorithm, or null (no rank yet).
 * No rank formula is approved (#247), so the level stays null and nobody is leaderboard-eligible. It
 * carries the player's name, so a viewer who may not open the profile is refused first
 * (`requireProfileAccess`, D-2026-12-15-01; owner, December 21, 2026): an Always private player
 * answers 403 to everyone but the player, a visitor included, and a visitor gets 401 for a Private
 * player or an unclaimed one saved by more than one club. The answer is per viewer and never cached.
 */
export async function GET(_request: Request, ctx: RouteContext<'/api/players/[playerId]/rank'>) {
  const { playerId } = await ctx.params
  return handleVisitorRequest('player.public-profile', async () => {
    const viewerId = await optionalPlayerId(routeCookieAdapter(await cookies()))
    await requireProfileAccess(playerId, viewerId)
    return { body: { rank: await readPlayerRank(playerId, viewerId) } }
  })
}
