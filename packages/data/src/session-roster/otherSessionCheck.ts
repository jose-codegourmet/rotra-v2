import { normalizeSocialLink } from '@rotra/schema/social-link'
import { getConnectivity } from '../connectivity/connectivity'
import { MockError } from '../mock/errors'
import { type MockState, readMockState } from '../mock/store'
import { accountByEmail, accountBySocialKey } from '../player/unclaimed'
import { realRequest } from '../real/client'
import { isRealDataMode } from '../real/mode'
import type { OtherSession } from './oneSession.rules'
import { otherSessionInStore } from './playerHolds'

/** Who the Queue Master is about to add, as the sheet knows them. No id and no email is a guest. */
export type OtherSessionQuestion = {
  sessionId: string
  clubPlayerId?: string
  /** A Player lookup match */
  playerId?: string
  email?: string
  /** Wins over the email, as when the player is saved (#1019) */
  socialLink?: string
  /** A join request: only a session the player asked for earlier counts */
  requestId?: string
}

/** A slow answer must not hold up an add: the add itself checks again on the server. */
const TIMEOUT_MS = 3000

/**
 * Asked before an add or a confirm, so one dialog shows every warning (D-2026-11-29-02). Null when
 * the player is free, is a guest, or the answer can't be had (offline, slow, failed): then the add
 * goes on, and the server refuses it with the same warning if there is one.
 */
export async function checkOtherSession({
  sessionId,
  ...question
}: OtherSessionQuestion): Promise<OtherSession | null> {
  if (!Object.values(question).some((value) => value?.trim())) return null
  if (getConnectivity() === 'offline') return null
  if (!isRealDataMode()) return inStore(readMockState(), { sessionId, ...question })
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const { otherSession } = await realRequest<{ otherSession: OtherSession | null }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/roster/other-session`,
      { method: 'POST', body: question, signal: abort.signal },
    )
    return otherSession
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function inStore(s: MockState, question: OtherSessionQuestion) {
  const { sessionId, clubPlayerId, requestId, email, socialLink } = question
  if (requestId) {
    const request = s.joinRequests.find((r) => r.id === requestId)
    // Join from waitlist: they already have their place in this session.
    if (!request || request.placement === 'from_waitlist') return null
    return otherSessionInStore(s, sessionId, request.playerId, request.requestedAt)
  }
  if (clubPlayerId) {
    const saved = s.clubPlayers.find((p) => p.id === clubPlayerId)
    return otherSessionInStore(s, sessionId, saved?.playerId)
  }
  if (question.playerId) return otherSessionInStore(s, sessionId, question.playerId)
  const link = socialLink?.trim() ? normalizeSocialLink(socialLink) : null
  const account = link
    ? accountBySocialKey(s, link.key)
    : email?.trim()
      ? accountByEmail(s, email)
      : undefined
  return otherSessionInStore(s, sessionId, account?.playerId)
}

/**
 * "[Player] is playing at another club right now.": the match step's refusal to show as it is, or
 * null for every other failure (those keep the sheet's own text).
 */
export const playingElsewhereText = (error: unknown) =>
  error instanceof MockError ? (error.fieldErrors?.playingElsewhere ?? null) : null

/**
 * The player's own join declined because another session holds them at this time (#1223): the text
 * to show as it is and the holding session's slug, or null for every other failure.
 */
export function heldJoinOf(error: unknown): { text: string; slug: string | null } | null {
  const fields = error instanceof MockError ? error.fieldErrors : undefined
  return fields?.heldJoin ? { text: fields.heldJoin, slug: fields.heldJoinSlug ?? null } : null
}
