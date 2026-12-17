import { minVersionQuery } from '../live/snapshotVersion'
import { playerOrigin } from '../public-session/context'
import type {
  MyJoinRequest,
  MyNight,
  PublicMatchHistory,
  PublicSessionPage,
  SendJoinRequestInput,
} from '../public-session/publicSession.types'
import type { JoinRequestPlacement } from '../session-roster/sessionRoster.types'
import { saveToastText } from '../sync/fetchers'
import type { SaveOutcome } from '../sync/sync.types'
import { msOf, realRequest } from './client'

// ---------- Public session (Q-PUBLIC-*), no account ----------

const base = (slug: string) => `/api/public-sessions/${encodeURIComponent(slug)}`

/**
 * The allowlisted page, already in the `PublicSessionPage` shape (epoch-ms times, published
 * slides only). A 404 stays a `RealRequestError`; the fetcher turns it into
 * `PublicSessionNotFoundError`.
 */
export function realGetPublicSession(slug: string) {
  // After a live message the read asks for that snapshot version or newer (B-25); never part of the query key.
  return realRequest<PublicSessionPage>(`${base(slug)}${minVersionQuery(slug)}`)
}

/**
 * Share payment status (#1010): the confirmed roster's masked names and amounts received. Null for
 * a cancelled or invalid session; any failure hides the optional card instead of erroring the page.
 */
export async function realGetPublicPaymentStatus(slug: string) {
  try {
    const { paymentStatus } = await realRequest<{
      paymentStatus: {
        amountDue: number | null
        rows: {
          name: string
          receivedMinor: number | null
          /** #1013: waived on a transferred slot (never cash); missing before #1013 */
          waivedMinor?: number
          viaTransfer?: boolean
          /** The status alone: the server sent no amounts for this person (#1215) */
          status?: 'paid' | 'partial' | 'unpaid'
        }[]
      } | null
    }>(`${base(slug)}/payment-status`)
    return paymentStatus
  } catch {
    return null
  }
}

/**
 * Request to join. `requestId` is the sheet's stable ID, so a retry with the same fields returns
 * the same request. The server keeps the visitor's receipt in an httpOnly cookie.
 */
export async function realSendJoinRequest(
  slug: string,
  input: SendJoinRequestInput,
): Promise<SaveOutcome & { data: { requestId: string } }> {
  const mine = await realRequest<MyJoinRequest>(`${base(slug)}/join-request`, {
    method: 'POST',
    body: {
      requestId: input.requestId ?? crypto.randomUUID(),
      name: input.name,
      nickname: input.nickname ?? null,
      // A guest request carries no phone (D-2026-11-16-04); the server still takes the field.
      phone: null,
      statedBand: input.statedBand,
      placement: input.placement ?? 'slot',
    },
  })
  return {
    savedOffline: false,
    message: saveToastText('Request sent', { savedOffline: false }),
    data: { requestId: mine.requestId },
  }
}

/** This browser's own request (from its receipt cookie), or null when it holds none. */
export function realGetMyJoinRequest(slug: string) {
  return realRequest<MyJoinRequest | null>(`${base(slug)}/my-request`)
}

// ---------- Signed-in ROTRA Player on the session page (#687), on the Player origin ----------

/**
 * **Request to join as NAME** / **Cancel request**: credentialed calls to the Player app, which
 * reads the Player's own sign-in. No Player token or cookie is ever copied into the Queue app.
 */
export async function playerPost<T>(slug: string, action: string, body: Record<string, unknown>) {
  const origin = typeof location === 'undefined' ? null : playerOrigin(location.origin)
  if (!origin) throw new Error('Sign in with ROTRA Player to send a request.')
  return realRequest<T>(`${origin}${base(slug)}/${action}`, {
    method: 'POST',
    body,
    credentials: 'include',
  })
}
async function playerSessionWrite(
  slug: string,
  action: 'join' | 'cancel',
  body: Record<string, unknown> = {},
) {
  // A club member's direct join (D-2026-11-12-02) writes no request: `requestId` is null then.
  const done = await playerPost<{ requestId: string | null; message: string }>(slug, action, body)
  return { savedOffline: false, message: done.message, data: { requestId: done.requestId } }
}

/** The body carries the player's choice (D-2026-11-11-02): slot, waitlist or from_waitlist. */
export const realJoinAsPlayer = (slug: string, placement: JoinRequestPlacement = 'slot') =>
  playerSessionWrite(slug, 'join', { placement })
export const realCancelMyJoinRequest = (slug: string) => playerSessionWrite(slug, 'cancel')

/**
 * **Move me to the waitlist** (#735): the signed-in Player's own step-down, on the Player origin
 * like Request to join. One `operationId` per tap, so a retry repeats nothing. A 409 carries
 * “You're in a match. Ask the Queue Master to finish or remove it first.” for the toast.
 */
export async function realMoveMeToWaitlist(slug: string) {
  const done = await playerPost<{ clubPlayerId: string; message: string }>(slug, 'step-down', {
    operationId: crypto.randomUUID(),
  })
  return { savedOffline: false, message: done.message, data: { clubPlayerId: done.clubPlayerId } }
}

/**
 * **I'm here** / **I'm leaving** (D-2026-11-09-03): the signed-in Player's own presence, on the
 * Player origin like Request to join. A 409 carries “You're already marked present.” or “You're not
 * marked present.” for the toast.
 */
async function presenceWrite(slug: string, action: 'check-in' | 'leave') {
  const done = await playerPost<{ rosterId: string; message: string }>(slug, action, {})
  return { savedOffline: false, message: done.message, data: { rosterId: done.rosterId } }
}
export const realSelfCheckIn = (slug: string) => presenceWrite(slug, 'check-in')
export const realLeaveSession = (slug: string) => presenceWrite(slug, 'leave')

/**
 * **I can't make it** (D-2026-11-09-03): the signed-in Player's own drop-out notice for the Queue
 * Master, on the Player origin like I'm here. Before the start only; a 409 carries “Told the QM you
 * can't make it” when a notice is already open.
 */
export async function realSendDropOutNotice(slug: string) {
  const done = await playerPost<{ noticeId: string; message: string }>(slug, 'drop-out', {})
  return { savedOffline: false, message: done.message, data: { noticeId: done.noticeId } }
}

/**
 * **Session invite** (D-2026-11-09-08): this Player's code, made on the first call and the same
 * after. A POST on the Player origin because the first call writes.
 */
export const realGetSessionInviteCode = (slug: string) =>
  playerPost<{ code: string }>(slug, 'invite-code', {})

/**
 * **Sign out** from the session page's account bar (#693): signs the Player out of ROTRA Player on
 * this device. A credentialed call to the Player app, like Request to join.
 */
export async function realSignOutOnSessionPage(slug: string) {
  const origin = typeof location === 'undefined' ? null : playerOrigin(location.origin)
  if (!origin) return null
  await realRequest<null>(`${origin}${base(slug)}/sign-out`, {
    method: 'POST',
    body: {},
    credentials: 'include',
  })
  return null
}

/**
 * **My night** (D-2026-11-09-09): the signed-in Player's own night, a credentialed read on the
 * Player origin like the access read.
 */
export async function realGetMyNight(slug: string): Promise<MyNight> {
  const origin = typeof location === 'undefined' ? null : playerOrigin(location.origin)
  if (!origin) throw new Error('Sign in with ROTRA Player to see your night.')
  const wire = await realRequest<
    Omit<MyNight, 'matchRequest' | 'slotTransfer'> & {
      matchRequest: (Omit<NonNullable<MyNight['matchRequest']>, 'at'> & { at: string }) | null
      /** Missing on a server from before slot transfers (#1011) */
      slotTransfer?: (Omit<NonNullable<MyNight['slotTransfer']>, 'at'> & { at: string }) | null
    }
  >(`${origin}${base(slug)}/my-night`, { credentials: 'include' })
  return {
    ...wire,
    matchRequest: wire.matchRequest && { ...wire.matchRequest, at: msOf(wire.matchRequest.at) },
    slotTransfer: wire.slotTransfer
      ? { ...wire.slotTransfer, at: msOf(wire.slotTransfer.at) }
      : null,
  }
}

/**
 * **Match history** (2026-11-13 finished session log): a finished session's matches for the
 * signed-in Player, a credentialed read on the Player origin like My night; `null` before the
 * finish. Times are already epoch ms.
 */
export function realGetPublicMatchHistory(slug: string): Promise<PublicMatchHistory | null> {
  const origin = typeof location === 'undefined' ? null : playerOrigin(location.origin)
  if (!origin) throw new Error('Sign in with ROTRA Player to see the match history.')
  return realRequest<PublicMatchHistory | null>(`${origin}${base(slug)}/match-history`, {
    credentials: 'include',
  })
}
