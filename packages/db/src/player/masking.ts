import type { ProfileVisibility } from '../generated/prisma/client'

/**
 * The masking rule of the public player reads (B-54: leaderboard, profile, a games subject).
 * An `always_private` player is masked for every caller but themself; a `private` one only for a
 * caller who is not signed in (a signed-in ROTRA player still sees a private profile). `viewerId`
 * is the signed-in player, or null. A masked player is sent as the masked name only: no full name
 * or nickname, no playing level, no game history; the picture and banner stay (D-2026-11-12-01).
 * Faces on game rows and the rank read follow D-2026-12-15-01 instead (owner, December 21, 2026):
 * a face takes `projectPlayerName`, so a signed-in viewer keeps an always-private player's id, and
 * the rank read refuses an always-private player with 403 (`requireProfileAccess`).
 */
export function isMasked(
  visibility: ProfileVisibility | string,
  viewerId: string | null,
  playerId: string,
) {
  if (viewerId !== null && viewerId === playerId) return false
  if (visibility === 'always_private') return true
  return visibility === 'private' && viewerId === null
}
