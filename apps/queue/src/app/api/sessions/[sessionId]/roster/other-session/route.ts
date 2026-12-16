import { otherSessionFor } from '@rotra/db/queue/player-holds'
import { handleAccountRequest } from '@rotra/db/service/handler'
import { readJsonBody, text } from '@rotra/db/service/request'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * Q-ROSTER › asked before an add or a confirm: is this player already in another session at this
 * time (D-2026-11-29-02)? Answers only `{ otherSession: 'other_club' | 'own_club' | null }`, never
 * which club or session. A POST that writes nothing: the email stays out of the URL.
 */
export async function POST(
  request: Request,
  ctx: RouteContext<'/api/sessions/[sessionId]/roster/other-session'>,
) {
  const { sessionId } = await ctx.params
  return handleAccountRequest('club', routeCookieAdapter(await cookies()), async (club) => {
    const body = await readJsonBody(request)
    return {
      body: await otherSessionFor(club, sessionId, {
        clubPlayerId: text(body.clubPlayerId) || null,
        playerId: text(body.playerId) || null,
        email: text(body.email) || null,
        socialLink: text(body.socialLink) || null,
        requestId: text(body.requestId) || null,
      }),
    }
  })
}
