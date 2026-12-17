import { maskPublicName } from '../public-session/publicSession.rules'
import type { PlayerGamePlayer, ProfileVisibility } from './player.types'

export const PROFILE_LOGIN_MESSAGE = 'Log in with ROTRA to see this profile.'
/** The always-private profile card (P-PROFILE › Profile states): no sign-in button goes with it. */
export const PROFILE_PRIVATE_MESSAGE = 'This player keeps their profile private.'

/** Who is looking at a name. `queueMaster`: the Queue Master of a session the player joined. */
export type NameViewer = { signedIn: boolean; isSelf: boolean; queueMaster?: boolean }

/**
 * D-2026-11-12-01: whether another person sees this player's name masked. Public: never. Private:
 * only visitors who are not signed in. Always private: everyone except the player themselves and the
 * Queue Master of a session they joined. The picture and banner are never masked by this rule.
 */
export function isNameMasked(visibility: ProfileVisibility, viewer: NameViewer) {
  if (viewer.isSelf) return false
  if (visibility === 'always_private') return !viewer.queueMaster
  if (visibility === 'private') return !viewer.signedIn
  return false
}

/**
 * The level that applies to a stored profile: an unclaimed player is public until they register
 * (D-2026-11-16-04); Always private is always kept.
 */
export function effectiveVisibility(profile: {
  profileState: string
  profileVisibility: ProfileVisibility
}): ProfileVisibility {
  return profile.profileVisibility === 'always_private' || profile.profileState === 'claimed'
    ? profile.profileVisibility
    : 'public'
}

/**
 * The one name and link rule for Player Information (D-2026-12-15-01). Signed out: a Public player
 * shows their name and opens their profile; a Private or Always private player shows a masked name
 * and opens nothing. Signed in: the name follows `isNameMasked` and the face still opens its card
 * (the private card for an Always private player). Pictures and banners are never part of it.
 * Leaderboards and the public session page have their own rules and never call this.
 */
export function playerNameAccess(visibility: ProfileVisibility, viewer: NameViewer) {
  const nameMasked = isNameMasked(visibility, viewer)
  return { nameMasked, opensProfile: viewer.signedIn || !nameMasked }
}

/**
 * A registered player's name and link as this viewer may see them, per `playerNameAccess`.
 * `viewerPlayerId` is null for a visitor. A player who opens nothing carries no id, and
 * `opensProfile: false` tells them apart from a guest, who has no id either.
 */
export function projectPlayerName(
  player: { playerId: string; name: string },
  visibility: ProfileVisibility,
  viewerPlayerId: string | null,
): Pick<PlayerGamePlayer, 'name' | 'opensProfile'> & { playerId: string | null } {
  const { nameMasked, opensProfile } = playerNameAccess(visibility, {
    signedIn: !!viewerPlayerId,
    isSelf: viewerPlayerId === player.playerId,
  })
  const name = nameMasked ? maskPublicName(player.name) : player.name
  return opensProfile
    ? { name, playerId: player.playerId }
    : { name, playerId: null, opensProfile: false }
}

/** Hide me from Player Information: left out of Queue's Add player › Player Information and RTR ID search. */
export function isListedInDirectory(profile: { hiddenFromDirectory?: boolean } | undefined) {
  return !profile?.hiddenFromDirectory
}
