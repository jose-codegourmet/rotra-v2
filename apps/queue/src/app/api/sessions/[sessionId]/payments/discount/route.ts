import { setPlayerDiscount } from '@rotra/db/queue/financials'
import { handleAccountRequest } from '@rotra/db/service/handler'
import { readJsonBody, text } from '@rotra/db/service/request'
import { routeCookieAdapter } from '@rotra/db/service/route-cookies'
import { cookies } from 'next/headers'

/**
 * Q-MONEY › Discount (#1215, D-2026-12-15-03): `{ operationId, clubPlayerId, discount }`, where
 * `discount` is `{ type: 'fixed' | 'percent', value }` (fixed in centavos, whole pesos) or null to
 * remove it. Amounts received never change. Club accounts only; no public or player read returns it.
 */
export async function POST(
  request: Request,
  ctx: RouteContext<'/api/sessions/[sessionId]/payments/discount'>,
) {
  const { sessionId } = await ctx.params
  return handleAccountRequest('club', routeCookieAdapter(await cookies()), async (club) => {
    const body = await readJsonBody(request)
    return {
      body: await setPlayerDiscount(club, sessionId, {
        operationId: text(body.operationId),
        clubPlayerId: text(body.clubPlayerId),
        discount: body.discount,
      }),
    }
  })
}
