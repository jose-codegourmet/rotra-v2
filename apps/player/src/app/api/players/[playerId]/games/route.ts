import { optionalPlayerId } from '@rotra/db/player/club-page'
import { readPlayerMatchHistory } from '@rotra/db/player/projections'
import { handleVisitorRequest } from '@rotra/db/service/handler'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * P-MATCH-HISTORY public read: valid finalized sessions only, grouped by session. Each game court
 * carries its win chance (D-2026-11-27-03), which only this ROTRA Player read asks for.
 * Names and links follow the viewer (D-2026-12-15-01), so the response is private and never cached.
 */
export async function GET(_request: Request, ctx: RouteContext<'/api/players/[playerId]/games'>) {
  const { playerId } = await ctx.params
  const store = routeCookieAdapter(await cookies())
  return handleVisitorRequest('player.match-history', async () => ({
    body: {
      games: await readPlayerMatchHistory(playerId, {
        viewerId: await optionalPlayerId(store),
        winChance: true,
      }),
    },
  }))
}
