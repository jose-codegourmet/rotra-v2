import { releaseReservedSlots } from '@rotra/db/queue/session-roster'
import { handleAccountRequest } from '@rotra/db/service/handler'
import { int, readJsonBody, text } from '@rotra/db/service/request'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * Q-PREPARE › Roster and levels › Release one / Release all reserved slots (D-2026-12-03-01,
 * D-RELEASE-RESERVED). Body `{ count: number | "all", operationId? }`; Queue Master only, prepared
 * sessions only. The freed slots fill from the front of the waitlist in the same transaction. Replies
 * `{ released, filled }`.
 */
export async function POST(
  request: Request,
  ctx: RouteContext<'/api/sessions/[sessionId]/reserved-slots/release'>,
) {
  const { sessionId } = await ctx.params
  return handleAccountRequest('club', routeCookieAdapter(await cookies()), async (club) => {
    const body = await readJsonBody(request)
    return {
      body: await releaseReservedSlots(club, sessionId, {
        count: body.count === 'all' ? 'all' : int(body.count),
        operationId: text(body.operationId) || undefined,
      }),
    }
  })
}
