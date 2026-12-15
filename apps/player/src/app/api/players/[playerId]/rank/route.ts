import { optionalPlayerId } from '@rotra/db/player/club-page'
import { requireProfileAccess } from '@rotra/db/player/profile'
import { readPlayerRank } from '@rotra/db/player/projections'
import { handleVisitorRequest } from '@rotra/db/service/handler'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * P-RANK-DETAIL public read: the stored rank projection, or null (no rank yet). No rank formula is
 * approved (#247), so the level stays null and nobody is leaderboard-eligible. It carries the
 * player's name, so it is refused like the profile for a viewer who may not open it
 * (D-2026-12-15-01), and the response is private and never cached.
 */
export async function GET(_request: Request, ctx: RouteContext<'/api/players/[playerId]/rank'>) {
  const { playerId } = await ctx.params
  return handleVisitorRequest('player.public-profile', async () => {
    await requireProfileAccess(
      playerId,
      await optionalPlayerId(routeCookieAdapter(await cookies())),
    )
    return { body: { rank: await readPlayerRank(playerId) } }
  })
}
