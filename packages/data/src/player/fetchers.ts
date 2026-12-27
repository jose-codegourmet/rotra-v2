import { type PersonalProfileValues, personalProfileSchema } from '@rotra/schema/personal-details'
import { accountVerificationIn } from '../account-verification/mockVerification'
import { appOrigin } from '../app-origins'
import { getSession } from '../auth/fetchers'
import type { Gender } from '../club-player/clubPlayer.types'
import { clubPictureState, takesClubPicture } from '../club-player/clubPlayerPicture.rules'
import { getConnectivity } from '../connectivity/connectivity'
import { unclaimedClubCount } from '../leaderboard/identity'
import { leaderboardTop } from '../leaderboard/leaderboard.rules'
import { mockLeaderboard } from '../leaderboard/projection'
import { playerRequest } from '../leaderboard/request'
import { winChanceHidden } from '../match-page/matchPage.rules'
import { checkMockSave } from '../mock/bridge'
import { MockError } from '../mock/errors'
import { delay } from '../mock/latency'
import { mockStore, readMockState } from '../mock/store'
import { isProfileBannerShown, resolveMockProfileBanner } from '../profile-banner/fetchers'
import { PROFILE_BANNER_NOT_PICKABLE } from '../profile-banner/profileBanner.rules'
import { isProfileCharacterShown, profileCharacterImage } from '../profile-character/fetchers'
import { isRealDataMode } from '../real/mode'
import {
  realFindPlayerByRtrId,
  realGetMyProfile,
  realGetPlayerGames,
  realGetPlayerProfile,
  realGetPlayerRank,
  realSaveMyOnboardingAnswers,
  realSetMyGender,
  realSetMyProfileBanner,
  realSetMyProfilePicture,
  realUpdateMyProfile,
} from '../real/player'
import { gameWinChanceFields } from './gameWinChance.rules'
import { mockGameWinChanceFaces } from './mockGameWinChance'
import { normalizeOnboardingAnswers, type OnboardingAnswers } from './onboardingAnswers.rules'
import { mockPhotoReference } from './photo'
import { characterPictureReference, type PlayerPictureChoice } from './picture'
import type {
  PlayerGamePlayer,
  PlayerProfile,
  PlayerRank,
  PlayerSessionRecord,
} from './player.types'
import { playerProjection } from './projection'
import {
  isPrivatePlayer,
  PROFILE_PRIVATE_MESSAGE,
  profileVisibility,
  requireProfileAccess,
} from './visibility'
import { projectPlayerName } from './visibility.rules'

export async function getPlayerRank(
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerRank | null> {
  if (isRealDataMode()) return realGetPlayerRank(playerId, signal)
  await playerRequest(signal)
  await requireProfileAccess(playerId)
  const state = readMockState()
  const annual = leaderboardTop(mockLeaderboard(state).standings('year')).find(
    (row) => row.id === playerId,
  )
  const rank = playerProjection(state).ranks[playerId]
  return rank ? { ...rank, position: annual?.position ?? null } : null
}
export async function getPlayerGames(
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerSessionRecord[]> {
  if (isRealDataMode()) {
    // The server sends picture references; resolve characters to images as the mock does.
    const face = (player: PlayerGamePlayer): PlayerGamePlayer => ({
      ...player,
      picture: profileCharacterImage(player.picture) ?? player.picture ?? null,
    })
    return (await realGetPlayerGames(playerId, signal)).map((session) => ({
      ...session,
      // The server sends the public session page as a path; it lives on the Player app (D-2026-11-28-01).
      sessionPageUrl: session.sessionPageUrl?.startsWith('/')
        ? `${appOrigin('player')}${session.sessionPageUrl}`
        : (session.sessionPageUrl ?? null),
      games: session.games.map((game) => ({
        ...game,
        partnerPlayers: game.partnerPlayers?.map(face),
        opponentPlayers: game.opponentPlayers?.map(face),
      })),
    }))
  }
  await playerRequest(signal)
  await requireProfileAccess(playerId)
  const state = readMockState()
  const viewerId = (await getSession('player').catch(() => null))?.account.id ?? null
  // The name and link rule for this viewer (D-2026-12-15-01), as the server applies it.
  const shown = (player: PlayerGamePlayer): PlayerGamePlayer =>
    player.playerId
      ? {
          ...player,
          ...projectPlayerName(
            { playerId: player.playerId, name: player.name },
            profileVisibility(player.playerId, state),
            viewerId,
          ),
        }
      : player
  // By the stored face: a shown one may have lost its id. No id here is a guest, who hides nothing.
  const chanceHidden = (id: string | null | undefined) =>
    !!id &&
    winChanceHidden(
      { kind: 'player', playerId: id, visibility: profileVisibility(id, state) },
      viewerId,
    )
  return (playerProjection(state).games[playerId] ?? []).map((session) => {
    const chanceFace = mockGameWinChanceFaces(state, session)
    return {
      ...session,
      // Games are stored oldest first; each face counts that person's games so far, this one included.
      games: session.games.map((game, index) => {
        const played = (name: string) =>
          session.games
            .slice(0, index + 1)
            .filter((g) => g.partners.includes(name) || g.opponents.includes(name)).length
        const face = (name: string): PlayerGamePlayer => ({
          ...gamePlayer(name, state.playerProfiles),
          sessionGameNumber: played(name),
        })
        const partnerFaces = game.partners.map(face)
        const opponentFaces = game.opponents.map(face)
        const partnerPlayers = partnerFaces.map(shown)
        const opponentPlayers = opponentFaces.map(shown)
        const left = [playerId, ...partnerFaces.map((p) => p.playerId)]
        const right = opponentFaces.map((p) => p.playerId)
        return {
          ...game,
          sessionGameNumber: index + 1,
          partners: partnerPlayers.map((p) => p.name),
          opponents: opponentPlayers.map((p) => p.name),
          partnerPlayers,
          opponentPlayers,
          // Win chance (D-2026-11-27-03): the profile owner's side is the left side.
          ...gameWinChanceFields(
            game,
            left.map(chanceFace),
            right.map(chanceFace),
            [...left, ...right].some(chanceHidden),
          ),
        }
      }),
    }
  })
}
/**
 * The picture a club set for its guest (D-2026-11-09-12), by full name or nickname, resolved to an
 * image, else null (initials). The same rule as the session page; registered players never match.
 */
export function guestClubPicture(name: string, state = readMockState()): string | null {
  const row = state.clubPlayers.find(
    (p) =>
      !p.removedAt &&
      !p.linkedToClubPlayerId &&
      takesClubPicture(p) &&
      p.picture &&
      (p.fullName === name || p.nickname === name),
  )
  const reference = row ? clubPictureState(row, null).reference : null
  return profileCharacterImage(reference) ?? reference
}
/**
 * A face on a game court: a ROTRA profile by full name or nickname, else a guest (no playerId) with
 * the picture the club set for it, if any.
 */
function gamePlayer(name: string, profiles: PlayerProfile[]): PlayerGamePlayer {
  const profile = profiles.find((p) => p.fullName === name || p.nickname === name)
  if (!profile) return { name, picture: guestClubPicture(name), playerId: null }
  return {
    name,
    picture: profileCharacterImage(profile.picture) ?? profile.picture ?? null,
    playerId: profile.playerId,
  }
}
export async function findPlayerByRtrId(
  rtrId: string,
  signal?: AbortSignal,
): Promise<{ playerId: string } | null> {
  if (isRealDataMode()) return realFindPlayerByRtrId(rtrId, signal)
  await playerRequest(signal)
  const player = playerProjection().players.find((p) => p.rtrId === rtrId.trim().toUpperCase())
  if (player && isPrivatePlayer(player.id) && !(await getSession('player'))) return null
  return player && !readMockState().adminPlayerRecords[player.id]?.archivedAt
    ? { playerId: player.id }
    : null
}

export async function getPlayerProfile(
  playerId: string,
  signal?: AbortSignal,
): Promise<PlayerProfile | null> {
  if (isRealDataMode()) {
    // Like the mock, only the signed-in owner sees the Admin change note; that read is private.
    const session = await getSession('player').catch(() => null)
    if (session?.account.id === playerId) return realGetMyProfile(signal)
    const profile = await realGetPlayerProfile(playerId, signal)
    // The server already masked the name; the page shows the private card instead (D-2026-11-12-01).
    if (profile?.profileVisibility === 'always_private')
      throw new MockError('permission', PROFILE_PRIVATE_MESSAGE)
    return profile
  }
  await playerRequest(signal)
  await requireProfileAccess(playerId)
  const state = readMockState()
  const profile = state.playerProfiles.find((player) => player.playerId === playerId)
  if (!profile) return null
  if (profile.adminChangeNote && (await getSession('player'))?.account.id !== playerId)
    delete profile.adminChangeNote
  const savingClub =
    unclaimedClubCount(state, playerId) === 1
      ? state.clubPlayers.find(
          (entry) =>
            entry.playerId === playerId && entry.identity === 'unclaimed' && !entry.removedAt,
        )?.clubId
      : undefined
  const unclaimedSavedBy = savingClub
    ? state.clubs.find((club) => club.id === savingClub)?.name
    : undefined
  return withBanner({
    ...profile,
    leaderboardPlaces: mockLeaderboard(state).places(playerId),
    unclaimedSavedBy,
    verified: accountVerificationIn(state, playerId)?.verified,
  })
}

/** Mock mode: the profile with its resolved banner (bannerKey, bannerImageUrl), like the server's. */
function withBanner(profile: PlayerProfile): PlayerProfile {
  return {
    ...profile,
    bannerId: profile.bannerId ?? null,
    ...resolveMockProfileBanner(profile.bannerId),
  }
}

/** Writes validated personal fields onto a store profile; blank experience is stored as null. */
export function applyPersonalProfile(profile: PlayerProfile, values: PersonalProfileValues) {
  const toNumber = (text: string) => (text ? Number(text) : null)
  profile.fullName = values.fullName
  profile.nickname = values.nickname || null
  profile.playingStyle = values.playingStyle
  profile.experienceYears = toNumber(values.experienceYears)
  profile.experienceMonths = toNumber(values.experienceMonths)
  profile.socialLinks = {
    facebook: values.facebook,
    instagram: values.instagram,
    youtube: values.youtube,
    linkedin: values.linkedin,
  }
}

/** Saves the signed-in player's personal fields. Offline and failed saves leave the store unchanged. */
export async function updateMyProfile(input: PersonalProfileValues): Promise<PlayerProfile> {
  if (isRealDataMode()) return realUpdateMyProfile(input)
  await delay(900)
  if (getConnectivity() === 'offline')
    throw new MockError(
      'offline',
      "You're offline, so nothing was saved. Your edits are still here; save again when you're connected.",
    )
  const session = await getSession('player')
  if (!session) throw new MockError('permission', 'Sign in to edit your profile.')
  // Strict: phone, email, the RTR ID or rank in the input are rejected, never silently dropped.
  const values = personalProfileSchema.parse(input)
  checkMockSave()
  let saved: PlayerProfile | undefined
  mockStore.update((draft) => {
    const profile = draft.playerProfiles.find((entry) => entry.playerId === session.account.id)
    if (!profile) throw new MockError('permission', 'This profile is not yours to edit.')
    applyPersonalProfile(profile, values)
    saved = structuredClone(profile)
  })
  if (!saved) throw new Error('Profile save produced no result.')
  return withBanner(saved)
}

/** Set the signed-in player's picture in the mock store, independent of profile edits. */
export async function setMyProfilePicture(choice: PlayerPictureChoice): Promise<PlayerProfile> {
  if (isRealDataMode()) {
    if (choice.kind === 'previous' || (choice.kind === 'photo' && 'src' in choice))
      throw new MockError('permission', "This part of ROTRA isn't connected to saved data yet.")
    return realSetMyProfilePicture(choice)
  }
  const session = await getSession('player')
  if (!session) throw new MockError('permission', 'Sign in to edit your profile.')
  let picture: string | null
  if (choice.kind === 'initials') picture = null
  else if (choice.kind === 'character') {
    if (!isProfileCharacterShown(choice.id)) throw new MockError('conflict', 'Choose a character.')
    picture = characterPictureReference(choice.id)
  } else if (choice.kind === 'previous' || (choice.kind === 'photo' && 'src' in choice)) {
    const state = readMockState()
    const previous = state.playerAccounts.find(
      (a) => a.playerId === session.account.id,
    )?.avatarPreviousRef
    const current = state.playerProfiles.find((p) => p.playerId === session.account.id)?.picture
    const src = choice.kind === 'previous' ? previous : choice.src
    if (!src || (src !== previous && src !== current))
      throw new MockError('conflict', 'That previous picture is no longer available.')
    picture = src
  } else if (choice.kind === 'photo' && 'file' in choice) {
    if (!choice.file.type.startsWith('image/')) throw new Error('Choose an image file')
    picture = await mockPhotoReference(choice.file, choice.crop)
  } else throw new Error('Choose a profile picture.')
  await delay(900)
  if (getConnectivity() === 'offline')
    throw new MockError('offline', "You're offline. Reconnect and try again.")
  // Do not write to the previously signed-in player's account if the session changed while reading.
  const currentSession = await getSession('player')
  if (currentSession?.account.id !== session.account.id)
    throw new MockError('permission', 'Sign in to edit your profile.')
  checkMockSave()
  let saved: PlayerProfile | undefined
  mockStore.update((draft) => {
    const profile = draft.playerProfiles.find((entry) => entry.playerId === session.account.id)
    if (!profile) throw new MockError('permission', 'This profile is not yours to edit.')
    const account = draft.playerAccounts.find((a) => a.playerId === session.account.id)
    if (!account) throw new MockError('permission', 'Sign in to edit your profile.')
    const originalPrevious = account.avatarPreviousRef ?? null
    if (profile.picture && !profile.picture.startsWith('character:') && profile.picture !== picture)
      account.avatarPreviousRef = profile.picture
    else if (picture === account.avatarPreviousRef) account.avatarPreviousRef = null
    if ('previousPhoto' in choice) {
      const allowed = [
        null,
        originalPrevious,
        profile.picture && !profile.picture.startsWith('character:') ? profile.picture : null,
      ]
      if (!allowed.includes(choice.previousPhoto ?? null))
        throw new MockError('conflict', 'That previous picture is no longer available.')
      account.avatarPreviousRef = choice.previousPhoto ?? null
    }
    profile.picture = picture
    saved = structuredClone(profile)
  })
  if (!saved) throw new Error('Profile picture save produced no result.')
  return withBanner(saved)
}

/**
 * Edit profile › Name › Banner: applies a shown banner at once, outside Save changes. A hidden,
 * deleted or unknown banner is refused with MockError('conflict', 'Choose a banner.'); offline
 * saves nothing.
 */
export async function setMyProfileBanner(bannerId: string): Promise<PlayerProfile> {
  if (isRealDataMode()) return realSetMyProfileBanner(bannerId)
  const session = await getSession('player')
  if (!session) throw new MockError('permission', 'Sign in to edit your profile.')
  await delay(400)
  if (getConnectivity() === 'offline')
    throw new MockError('offline', "You're offline. Reconnect and try again.")
  const currentSession = await getSession('player')
  if (currentSession?.account.id !== session.account.id)
    throw new MockError('permission', 'Sign in to edit your profile.')
  checkMockSave()
  const pickable = isProfileBannerShown(bannerId)
  let saved: PlayerProfile | undefined
  mockStore.update((draft) => {
    const profile = draft.playerProfiles.find((entry) => entry.playerId === session.account.id)
    if (!profile) throw new MockError('permission', 'This profile is not yours to edit.')
    if (profile.bannerId !== bannerId && !pickable)
      throw new MockError('conflict', PROFILE_BANNER_NOT_PICKABLE)
    profile.bannerId = bannerId
    saved = structuredClone(profile)
  })
  if (!saved) throw new Error('Profile banner save produced no result.')
  return withBanner(saved)
}

/**
 * Sets (or clears, with null) the signed-in player's own gender (D-2026-11-19-01).
 */
export async function setMyGender(gender: Gender | null): Promise<PlayerProfile> {
  if (gender !== null && gender !== 'male' && gender !== 'female')
    throw new MockError('conflict', 'Choose Male or Female.')
  if (isRealDataMode()) return realSetMyGender(gender)
  await delay(900)
  if (getConnectivity() === 'offline')
    throw new MockError('offline', "You're offline. Reconnect and try again.")
  const session = await getSession('player')
  if (!session) throw new MockError('permission', 'Sign in to edit your profile.')
  checkMockSave()
  let saved: PlayerProfile | undefined
  mockStore.update((draft) => {
    const profile = draft.playerProfiles.find((entry) => entry.playerId === session.account.id)
    if (!profile) throw new MockError('permission', 'This profile is not yours to edit.')
    profile.gender = gender
    saved = structuredClone(profile)
  })
  if (!saved) throw new Error('Gender save produced no result.')
  return withBanner(saved)
}

/**
 * Saves the signed-in player's getting-to-know answers (D-2026-11-19-11): where you play, shots,
 * favourite player. Every answer may be empty. At most 6 own shots, 24 characters each, none that
 * repeats the list or another own shot. Real mode keeps them in `players.personal_details`.
 */
export async function saveMyOnboardingAnswers(input: OnboardingAnswers): Promise<PlayerProfile> {
  const checked = normalizeOnboardingAnswers(input)
  if (checked.error !== undefined) throw new MockError('conflict', checked.error)
  if (isRealDataMode()) return realSaveMyOnboardingAnswers(checked.answers)
  await delay(900)
  if (getConnectivity() === 'offline')
    throw new MockError('offline', "You're offline. Reconnect and try again.")
  const session = await getSession('player')
  if (!session) throw new MockError('permission', 'Sign in to edit your profile.')
  checkMockSave()
  let saved: PlayerProfile | undefined
  mockStore.update((draft) => {
    const profile = draft.playerProfiles.find((entry) => entry.playerId === session.account.id)
    if (!profile) throw new MockError('permission', 'This profile is not yours to edit.')
    Object.assign(profile, checked.answers)
    saved = structuredClone(profile)
  })
  if (!saved) throw new Error('Answers save produced no result.')
  return withBanner(saved)
}
