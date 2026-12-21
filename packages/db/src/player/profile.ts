import 'server-only'
import { deriveAccountVerification } from '@rotra/data/account-verification/rules'
import {
  normalizeOnboardingAnswers,
  type OnboardingAnswers,
} from '@rotra/data/player/onboarding-answers'
import { COURT_POSITIONS, FAVORITE_PLAYER_IDS, SHOT_IDS } from '@rotra/data/player/types'
import { PROFILE_BANNER_NOT_PICKABLE } from '@rotra/data/profile-banner/rules'
import { maskPublicName } from '@rotra/data/public-session/rules'
import { isProfileBannerPickable, resolvePlayerBanner } from '../admin/profile-banners'
import type { ClubContext, PlayerContext } from '../auth/account-context'
import { loginHasPassword } from '../auth/supabase-provider-admin'
import { prisma } from '../client/prisma'
import type { Prisma, ProfileVisibility, SocialProvider } from '../generated/prisma/client'
import { readOwnDetails } from '../queue/club-player-own-details'
import { requireRevision } from '../service/authorize'
import { ServiceError } from '../service/errors'
import { toDecimalString } from '../service/serialize'
import { readLeaderboardPlaces } from './leaderboard'
import { isMasked } from './masking'

type Db = Prisma.TransactionClient | typeof prisma

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const SOCIAL: SocialProvider[] = ['facebook', 'instagram', 'youtube', 'linkedin']

/**
 * Public profile allowlist (`PlayerProfile`). No contacts, account or claim fields; the visibility
 * level is read so the projection can mask an always-private player (D-2026-11-12-01). The
 * verification facts are read only to derive `verified` (D-2026-11-23-07) and never leave here.
 */
const PUBLIC_PLAYER_SELECT = {
  id: true,
  fullName: true,
  nickname: true,
  gender: true,
  avatarRef: true,
  bannerId: true,
  banner: { select: { id: true, image: true } },
  profileVisibility: true,
  profileState: true,
  clubPlayers: {
    where: { removedAt: null, player: { profileState: 'unclaimed' } },
    select: { displayName: true, nickname: true, club: { select: { name: true } } },
  },
  showProfileStats: true,
  showWeeklyPerformance: true,
  experienceMonths: true,
  experienceRecordedAt: true,
  personalDetails: true,
  idAllocation: { select: { rtrId: true } },
  socialLinks: { select: { provider: true, url: true } },
  verificationOverride: true,
  account: { select: { googleEmail: true } },
  privateContact: { select: { email: true, phoneE164: true } },
} satisfies Prisma.PlayerSelect

type PublicPlayerRow = Prisma.PlayerGetPayload<{ select: typeof PUBLIC_PLAYER_SELECT }>

export function playingStyle(details: Prisma.JsonValue | null): string {
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const style = (details as Record<string, unknown>).playingStyle
    if (typeof style === 'string') return style
  }
  return ''
}

/** `personal_details` as an object; anything else reads as empty. */
function detailsObject(details: Prisma.JsonValue | null): Record<string, unknown> {
  return details && typeof details === 'object' && !Array.isArray(details)
    ? (details as Record<string, unknown>)
    : {}
}

/** `personal_details` with `changes` laid over it, so keys saved by other screens survive. */
export function mergeDetails(
  details: Prisma.JsonValue | null,
  changes: Prisma.InputJsonObject,
): Prisma.InputJsonObject {
  return { ...(detailsObject(details) as Prisma.InputJsonObject), ...changes }
}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []

/**
 * The getting-to-know answers (D-2026-11-19-11) kept in `personal_details`: `court_position`,
 * `skills`, `skills_other`, `favorite_player`, `favorite_player_other`, using the app's ids. Unknown
 * ids read as not answered.
 */
export function gettingToKnowAnswers(details: Prisma.JsonValue | null): OnboardingAnswers {
  const stored = detailsObject(details)
  const position = COURT_POSITIONS.find((id) => id === stored.court_position) ?? null
  const favorite = FAVORITE_PLAYER_IDS.find((id) => id === stored.favorite_player) ?? null
  const skills = strings(stored.skills)
  return {
    playStyle: position,
    shots: SHOT_IDS.filter((id) => skills.includes(id)),
    shotsOther: strings(stored.skills_other),
    favoritePlayer: favorite,
    favoritePlayerOther:
      favorite === 'other' && typeof stored.favorite_player_other === 'string'
        ? stored.favorite_player_other
        : '',
  }
}

const EMPTY_ANSWERS: OnboardingAnswers = {
  playStyle: null,
  shots: [],
  shotsOther: [],
  favoritePlayer: null,
  favoritePlayerOther: '',
}

/**
 * Experience as of today. The stored months are a snapshot taken at `recordedAt`, so playing since is
 * fixed and the count keeps going (owner, 2026-11-08). Whole months only.
 */
export function currentExperienceMonths(
  months: number | null,
  recordedAt: Date | null,
  now = new Date(),
) {
  if (months == null) return null
  if (!recordedAt) return months
  const elapsed =
    (now.getUTCFullYear() - recordedAt.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - recordedAt.getUTCMonth())
  return months + Math.max(0, elapsed)
}

/** Shape version of `players.personal_details`; the database requires it whenever details are set. */
export const PERSONAL_DETAILS_VERSION = 1

/**
 * The experience columns for a save. Months and their recorded date are set or cleared together
 * (`players_experience_recorded_check`); an unchanged value keeps its original recorded date.
 */
export function experienceUpdate(next: number | null, shown: number | null, now: Date) {
  if (next === shown) return {}
  return next == null
    ? { experienceMonths: null, experienceRecordedAt: null }
    : { experienceMonths: next, experienceRecordedAt: now }
}

/** D-2026-11-23-07: the result only; undefined for an unclaimed player, who has no account. */
function verifiedOf(row: PublicPlayerRow): boolean | undefined {
  if (row.profileState !== 'claimed' || !row.account) return undefined
  return deriveAccountVerification(
    {
      playerId: row.id,
      googleEmail: row.account.googleEmail,
      email: row.privateContact?.email ?? '',
      phone: row.privateContact?.phoneE164 ?? '',
    },
    [],
    row.verificationOverride === 'verified',
  ).verified
}

/**
 * Shapes `PlayerProfile`. Only profiles with a permanent RTR ID are public. A masked profile (the
 * one rule of `./masking`, B-54) leaves here with the name masked, no nickname, no details and no
 * RTR ID; the picture and banner stay. The player's own read keeps everything.
 */
function publicProfileDto(row: PublicPlayerRow, viewerId: string | null = null) {
  if (!row.idAllocation) return null
  const links = Object.fromEntries(SOCIAL.map((p) => [p, ''])) as Record<SocialProvider, string>
  for (const link of row.socialLinks) links[link.provider] = link.url
  const months = currentExperienceMonths(row.experienceMonths, row.experienceRecordedAt)
  const savingClub = row.clubPlayers.length === 1 ? row.clubPlayers[0] : undefined
  const visibility = savingClub ? 'public' : row.profileVisibility
  const masked = isMasked(visibility, viewerId, row.id)
  return {
    playerId: row.id,
    ...(masked ? {} : { rtrId: row.idAllocation.rtrId }),
    fullName: masked ? maskPublicName(row.fullName) : (savingClub?.displayName ?? row.fullName),
    nickname: masked ? null : savingClub ? savingClub.nickname : row.nickname,
    // Public (D-2026-11-19-01); an always-private profile hides it with the name. Null = not added.
    gender: masked ? null : row.gender,
    picture: row.avatarRef,
    bannerId: row.bannerId,
    profileVisibility: visibility,
    ...(masked ? {} : { unclaimedSavedBy: savingClub?.club.name, verified: verifiedOf(row) }),
    // Stats on your profile: the flags only. The Player app hides Latest stats and the Weekly
    // performance chart from everyone but the player, like mock mode.
    showProfileStats: row.showProfileStats,
    showWeeklyPerformance: row.showWeeklyPerformance,
    playingStyle: masked ? '' : playingStyle(row.personalDetails),
    // Public answers (D-2026-11-19-11); an always-private profile hides them with the details.
    ...(masked ? EMPTY_ANSWERS : gettingToKnowAnswers(row.personalDetails)),
    experienceYears: masked || months == null ? null : Math.floor(months / 12),
    experienceMonths: masked || months == null ? null : months % 12,
    socialLinks: masked
      ? (Object.fromEntries(SOCIAL.map((p) => [p, ''])) as Record<SocialProvider, string>)
      : links,
  }
}

/**
 * The profile with the banner its card draws (`bannerKey`, `bannerImageUrl`). The banner is public,
 * like the picture, so an always-private profile keeps it.
 */
async function profileWithBanner(db: Db, row: PublicPlayerRow, viewerId: string | null = null) {
  const dto = publicProfileDto(row, viewerId)
  if (!dto) return null
  return { ...dto, ...(await resolvePlayerBanner(row.banner, db)) }
}

/**
 * Refuses a viewer who may not open this profile: 401 sign in to see it (a private profile, or an
 * unclaimed one saved by more than one club, and no signed-in viewer). Always private (B-63):
 * `refuse` answers 403 to everyone but the owner; `mask` lets the masked profile through
 * (`publicProfileDto` masks it).
 */
function requireProfileAudience(
  row: Pick<PublicPlayerRow, 'id' | 'profileState' | 'profileVisibility'> & {
    clubPlayers: unknown[]
  },
  viewerId: string | null,
  alwaysPrivate: 'refuse' | 'mask',
) {
  if (viewerId === row.id) return
  if (row.profileState === 'unclaimed' && row.clubPlayers.length === 1) return
  const hidden = row.profileVisibility === 'always_private'
  if (hidden && alwaysPrivate === 'refuse') throw new ServiceError('forbidden')
  if (
    !viewerId &&
    (row.profileState === 'unclaimed' || (!hidden && row.profileVisibility === 'private'))
  )
    throw new ServiceError('unauthenticated')
}

/**
 * The refusal for a read beside the profile that carries the player's name (the rank read,
 * D-2026-12-15-01), in the profile's order with `refuse`: an always-private player answers 403 to
 * everyone but the player, a visitor included (owner, December 21, 2026, amending B-63 for this
 * read). An id with no `players` row passes: the read answers for it.
 */
export async function requireProfileAccess(playerId: string, viewerId: string | null) {
  if (viewerId === playerId || !UUID.test(playerId)) return
  const row = await prisma.player.findUnique({
    where: { id: playerId },
    select: {
      id: true,
      profileState: true,
      profileVisibility: true,
      clubPlayers: PUBLIC_PLAYER_SELECT.clubPlayers,
    },
  })
  if (row) requireProfileAudience(row, viewerId, 'refuse')
}

/** Loads the profile for this viewer, refused or masked per `requireProfileAudience`. */
async function loadProfile(
  playerId: string,
  viewerId: string | null,
  alwaysPrivate: 'refuse' | 'mask',
) {
  // A URL segment that is not a UUID can name no player.
  if (!UUID.test(playerId)) throw new ServiceError('not_found')
  const row = await prisma.player.findUnique({
    where: { id: playerId },
    select: PUBLIC_PLAYER_SELECT,
  })
  // An unclaimed player a club saved with an email or a social link is a shared entry, not a
  // `players` row: its id is the entry's (D-2026-11-16-04, D-2026-11-23-01).
  if (!row) return readEntryProfile(playerId, viewerId)
  if (!row.idAllocation) throw new ServiceError('not_found')
  requireProfileAudience(row, viewerId, alwaysPrivate)
  const dto = await profileWithBanner(prisma, row, viewerId)
  if (!dto) throw new ServiceError('not_found')
  return dto
}

/** Verify the audience before reading a profile's places or Compare statistics. */
export async function readVisibleProfile(playerId: string, viewerId: string | null) {
  return loadProfile(playerId, viewerId, 'refuse')
}

/**
 * The profile page read. An always-private profile answers masked for everyone but the owner
 * (B-63): picture, banner and masked name, and no leaderboard places.
 */
export async function readPublicProfile(playerId: string, viewerId: string | null = null) {
  const profile = await loadProfile(playerId, viewerId, 'mask')
  if (profile.profileVisibility === 'always_private' && viewerId !== playerId)
    return { ...profile, leaderboardPlaces: [] }
  const places = await readLeaderboardPlaces([playerId])
  return { ...profile, leaderboardPlaces: places.get(playerId) ?? [] }
}

/** Find a player by RTR ID (public). Identifies a profile; never authorizes claiming. */
export async function findPublicProfileByRtrId(rtrId: string, viewerId: string | null) {
  const id = rtrId.trim().toUpperCase()
  const allocation = await prisma.playerIdAllocation.findUnique({
    where: { rtrId: id },
    select: { playerId: true, player: { select: { hiddenFromDirectory: true } } },
  })
  if (allocation) {
    // B-53: Hide me from Player Information also hides the RTR ID lookup, for every caller.
    if (allocation.player?.hiddenFromDirectory) throw new ServiceError('not_found')
    try {
      return await readVisibleProfile(allocation.playerId, viewerId)
    } catch (error) {
      // B-63: an RTR ID whose profile this viewer may not open answers like an unknown one.
      if (
        error instanceof ServiceError &&
        (error.code === 'forbidden' || error.code === 'unauthenticated')
      )
        throw new ServiceError('not_found')
      throw error
    }
  }
  // An unclaimed player saved by a club (shared entry): found by their RTR ID too.
  const entry = await prisma.sharedPlayerEntry.findFirst({
    where: { rtrId: id, claimedPlayerId: null, retiredAt: null },
    select: { id: true },
  })
  if (!entry) throw new ServiceError('not_found')
  return readEntryProfile(entry.id, viewerId)
}

/**
 * The public profile of an unclaimed player a club saved (a shared entry, D-2026-11-16-04): the
 * name, nickname, picture and profile details of the club that saved them first, their RTR ID and
 * "saved by" that club. Public while exactly one club has them; with more, signed-in players only,
 * as for older unclaimed profiles. No rank, banner choice or leaderboard place.
 */
async function readEntryProfile(entryId: string, viewerId: string | null) {
  const entry = await prisma.sharedPlayerEntry.findFirst({
    where: { id: entryId, claimedPlayerId: null, retiredAt: null },
    select: {
      id: true,
      rtrId: true,
      clubPlayers: {
        where: { removedAt: null, linkedToClubPlayerId: null, playerId: null },
        orderBy: [{ addedAt: 'asc' }, { id: 'asc' }],
        select: {
          displayName: true,
          nickname: true,
          avatarRef: true,
          club: { select: { name: true } },
          privateInput: { select: { presetFields: true } },
        },
      },
    },
  })
  const first = entry?.clubPlayers[0]
  if (!entry || !first) throw new ServiceError('not_found')
  if (entry.clubPlayers.length > 1 && !viewerId) throw new ServiceError('unauthenticated')
  const own = readOwnDetails(first.privateInput?.presetFields)
  const months = currentExperienceMonths(own.experienceMonths, own.experienceRecordedAt)
  return {
    playerId: entry.id,
    rtrId: entry.rtrId,
    fullName: first.displayName,
    nickname: first.nickname,
    gender: null,
    picture: first.avatarRef,
    bannerId: null,
    profileVisibility: 'public' as ProfileVisibility,
    unclaimedSavedBy: entry.clubPlayers.length === 1 ? first.club.name : undefined,
    verified: undefined,
    showProfileStats: true,
    showWeeklyPerformance: true,
    playingStyle: own.playingStyle,
    // A club-saved entry has no getting-to-know answers; only a registered player gives them.
    ...EMPTY_ANSWERS,
    experienceYears: months == null ? null : Math.floor(months / 12),
    experienceMonths: months == null ? null : months % 12,
    socialLinks: own.socialLinks,
    ...(await resolvePlayerBanner(null)),
  }
}

/** `MyAccount`: the signed-in player's own private contacts. Private, no-store. */
export async function readMyAccount(context: PlayerContext) {
  const player = await prisma.player.findUniqueOrThrow({
    where: { id: context.playerId },
    select: {
      id: true,
      hidePhoneFromClubs: true,
      profileVisibility: true,
      hiddenFromDirectory: true,
      revision: true,
      privateContact: true,
      account: { select: { authSubject: true, googleEmail: true, googleLinkedAt: true } },
    },
  })
  const google = player.account?.googleEmail ?? null
  return {
    playerId: player.id,
    phone: player.privateContact?.phoneE164 ?? '',
    email: player.privateContact?.email ?? '',
    phoneHidden: player.hidePhoneFromClubs,
    profileVisibility: player.profileVisibility,
    hiddenFromDirectory: player.hiddenFromDirectory,
    // Google identity (D-2026-11-16-01): ROTRA's own record. Null for every account until connected.
    googleEmail: google,
    googleLinkedAt: player.account?.googleLinkedAt?.toISOString() ?? null,
    // Only an account made with Google can have no password, so the provider is asked only then.
    hasPassword:
      google && player.account ? await loginHasPassword(player.account.authSubject) : true,
    revision: toDecimalString(player.revision),
  }
}

/**
 * "Changed by ROTRA Admin: <reason>" on the player's own profile: the reason of the latest Admin
 * profile edit made while the profile was claimed (the mock notes only registered players). Never
 * part of the public profile.
 */
async function adminChangeNoteOf(db: Db, playerId: string) {
  const account = await db.playerAccount.findUnique({
    where: { playerId },
    select: { claimedAt: true, player: { select: { profileState: true } } },
  })
  if (!account || account.player.profileState !== 'claimed') return null
  const event = await db.adminAuditEvent.findFirst({
    where: {
      targetType: 'player',
      targetId: playerId,
      action: { in: ['player.profile_updated', 'player.password_set'] },
      occurredAt: { gte: account.claimedAt },
    },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    select: { metadata: true },
  })
  const metadata = event?.metadata
  const reason =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>).reason
      : null
  return typeof reason === 'string' && reason ? reason : null
}

/** The public profile plus the owner-only Admin change note (P-EDIT-PROFILE). Private, no-store. */
async function ownProfile(db: Db, profile: Awaited<ReturnType<typeof profileWithBanner>>) {
  if (!profile) return profile
  const note = await adminChangeNoteOf(db, profile.playerId)
  return note ? { ...profile, adminChangeNote: note } : profile
}

export async function readMyProfile(context: PlayerContext) {
  return ownProfile(prisma, await readPublicProfile(context.playerId, context.playerId))
}

/**
 * P-PROFILE edit: name, nickname, style details, experience and social links under the
 * loaded revision. Contacts are never editable here (they go through a contact change request).
 */
export async function updateMyProfile(
  context: PlayerContext,
  input: {
    expectedRevision: string
    fullName: string
    nickname: string | null
    playingStyle: string
    experienceYears: number | null
    experienceMonths: number | null
    socialLinks: Partial<Record<SocialProvider, string>>
  },
) {
  const fullName = input.fullName.trim()
  if (!fullName) throw new ServiceError('invalid', { fullName: 'Enter your full name.' })
  const years = input.experienceYears ?? 0
  const months = input.experienceMonths ?? 0
  if (
    !Number.isInteger(years) ||
    !Number.isInteger(months) ||
    years < 0 ||
    months < 0 ||
    months > 11
  )
    throw new ServiceError('invalid', { experience: 'Enter years and months of experience.' })
  const experience =
    input.experienceYears == null && input.experienceMonths == null ? null : years * 12 + months
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "players" WHERE "id" = ${context.playerId}::uuid FOR UPDATE`
    if (!rows.length) throw new ServiceError('not_found')
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    requireRevision(player.revision, input.expectedRevision)
    const now = new Date()
    await tx.player.update({
      where: { id: player.id },
      data: {
        fullName,
        nickname: input.nickname?.trim() || null,
        ...experienceUpdate(
          experience,
          currentExperienceMonths(player.experienceMonths, player.experienceRecordedAt),
          now,
        ),
        // Merged so the getting-to-know answers kept beside it survive.
        personalDetails: mergeDetails(player.personalDetails, {
          playingStyle: input.playingStyle.trim(),
        }),
        detailsVersion: PERSONAL_DETAILS_VERSION,
        revision: { increment: 1 },
      },
    })
    for (const provider of SOCIAL) {
      const url = input.socialLinks[provider]?.trim()
      if (url === undefined) continue
      if (!url) await tx.playerSocialLink.deleteMany({ where: { playerId: player.id, provider } })
      else
        await tx.playerSocialLink.upsert({
          where: { playerId_provider: { playerId: player.id, provider } },
          create: { playerId: player.id, provider, url },
          update: { url },
        })
    }
    const row = await tx.player.findUniqueOrThrow({
      where: { id: player.id },
      select: PUBLIC_PLAYER_SELECT,
    })
    return ownProfile(tx, await profileWithBanner(tx, row, row.id))
  })
}

/**
 * Edit profile › Name › Banner, applied at once under the loaded revision. Only a shown, not deleted
 * banner can be newly picked; keeping the current one is allowed even when it is hidden. Players
 * never upload a banner.
 */
export async function setMyProfileBanner(
  context: PlayerContext,
  input: { bannerId: string; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "players" WHERE "id" = ${context.playerId}::uuid FOR UPDATE`
    if (!rows.length) throw new ServiceError('not_found')
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    if (player.bannerId !== input.bannerId) {
      requireRevision(player.revision, input.expectedRevision)
      if (!(await isProfileBannerPickable(input.bannerId, tx)))
        throw new ServiceError('conflict', { banner: PROFILE_BANNER_NOT_PICKABLE })
      await tx.player.update({
        where: { id: player.id },
        data: { bannerId: input.bannerId, revision: { increment: 1 } },
      })
    }
    const row = await tx.player.findUniqueOrThrow({
      where: { id: player.id },
      select: PUBLIC_PLAYER_SELECT,
    })
    return ownProfile(tx, await profileWithBanner(tx, row, row.id))
  })
}

/** P-ACCOUNT · Hide my phone from clubs. */
export async function setPhonePrivacy(
  context: PlayerContext,
  input: { phoneHidden: boolean; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    if (player.hidePhoneFromClubs !== input.phoneHidden) {
      requireRevision(player.revision, input.expectedRevision)
      await tx.player.update({
        where: { id: player.id },
        data: { hidePhoneFromClubs: input.phoneHidden, revision: { increment: 1 } },
      })
    }
    return { phoneHidden: input.phoneHidden }
  })
}

/** P-PROFILE-PRIVACY · Profile visibility (D-2026-11-12-01), under the loaded account revision. */
export async function setProfileVisibility(
  context: PlayerContext,
  input: { profileVisibility: ProfileVisibility; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    if (player.profileVisibility !== input.profileVisibility) {
      requireRevision(player.revision, input.expectedRevision)
      await tx.player.update({
        where: { id: player.id },
        data: { profileVisibility: input.profileVisibility, revision: { increment: 1 } },
      })
    }
    return { profileVisibility: input.profileVisibility }
  })
}

/** P-PROFILE-PRIVACY · Hide me from Player Information, under the loaded account revision. */
export async function setHiddenFromDirectory(
  context: PlayerContext,
  input: { hiddenFromDirectory: boolean; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    if (player.hiddenFromDirectory !== input.hiddenFromDirectory) {
      requireRevision(player.revision, input.expectedRevision)
      await tx.player.update({
        where: { id: player.id },
        data: { hiddenFromDirectory: input.hiddenFromDirectory, revision: { increment: 1 } },
      })
    }
    return { hiddenFromDirectory: input.hiddenFromDirectory }
  })
}

/**
 * P-PROFILE-PRIVACY › Stats on your profile: Show my profile stats and Show my weekly performance,
 * under the loaded account revision. A switch left out keeps its value; nothing changed is not a
 * write. Returns the saved own profile.
 */
export async function setStatsVisibility(
  context: PlayerContext,
  input: { showProfileStats?: boolean; showWeeklyPerformance?: boolean; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    const data: { showProfileStats?: boolean; showWeeklyPerformance?: boolean } = {}
    if (input.showProfileStats !== undefined && input.showProfileStats !== player.showProfileStats)
      data.showProfileStats = input.showProfileStats
    if (
      input.showWeeklyPerformance !== undefined &&
      input.showWeeklyPerformance !== player.showWeeklyPerformance
    )
      data.showWeeklyPerformance = input.showWeeklyPerformance
    if (Object.keys(data).length) {
      requireRevision(player.revision, input.expectedRevision)
      await tx.player.update({
        where: { id: player.id },
        data: { ...data, revision: { increment: 1 } },
      })
    }
    const row = await tx.player.findUniqueOrThrow({
      where: { id: player.id },
      select: PUBLIC_PLAYER_SELECT,
    })
    return ownProfile(tx, await profileWithBanner(tx, row, row.id))
  })
}

/**
 * Edit profile › Name › Gender (D-2026-11-19-01): the player sets or clears (null) their own gender
 * under the loaded account revision. Setting the same value again is not a write. Returns the saved
 * own profile.
 */
export async function setMyGender(
  context: PlayerContext,
  input: { gender: 'male' | 'female' | null; expectedRevision: string },
) {
  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    if (input.gender !== player.gender) {
      requireRevision(player.revision, input.expectedRevision)
      await tx.player.update({
        where: { id: player.id },
        data: { gender: input.gender, revision: { increment: 1 } },
      })
    }
    const row = await tx.player.findUniqueOrThrow({
      where: { id: player.id },
      select: PUBLIC_PLAYER_SELECT,
    })
    return ownProfile(tx, await profileWithBanner(tx, row, row.id))
  })
}

/**
 * Edit profile › Playing style and the onboarding steps 2 to 4 (D-2026-11-19-11): the player's own
 * getting-to-know answers, checked like the mock and merged into `personal_details` (other keys such
 * as `playingStyle` stay). Saved answers that are unchanged are not a write. Returns the saved own
 * profile.
 */
export async function saveMyGettingToKnowAnswers(
  context: PlayerContext,
  input: { answers: OnboardingAnswers; expectedRevision: string },
) {
  const checked = normalizeOnboardingAnswers(input.answers)
  if (checked.error !== undefined) throw new ServiceError('invalid', { answers: checked.error })
  const next = checked.answers
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "players" WHERE "id" = ${context.playerId}::uuid FOR UPDATE`
    if (!rows.length) throw new ServiceError('not_found')
    const player = await tx.player.findUniqueOrThrow({ where: { id: context.playerId } })
    const current = gettingToKnowAnswers(player.personalDetails)
    if (JSON.stringify(current) !== JSON.stringify(next)) {
      requireRevision(player.revision, input.expectedRevision)
      const details = mergeDetails(player.personalDetails, {
        court_position: next.playStyle,
        skills: next.shots,
        skills_other: next.shotsOther,
        favorite_player: next.favoritePlayer,
        favorite_player_other: next.favoritePlayerOther,
      })
      await tx.player.update({
        where: { id: player.id },
        data: {
          personalDetails: details,
          detailsVersion: PERSONAL_DETAILS_VERSION,
          revision: { increment: 1 },
        },
      })
    }
    const row = await tx.player.findUniqueOrThrow({
      where: { id: player.id },
      select: PUBLIC_PLAYER_SELECT,
    })
    return ownProfile(tx, await profileWithBanner(tx, row, row.id))
  })
}

/**
 * The phone a club may see for its own linked player: only when the player has not hidden it.
 * Returns no other contact field. Never used by public reads.
 */
export async function readClubVisiblePhone(context: ClubContext, clubPlayerId: string) {
  const clubPlayer = await prisma.clubPlayer.findUnique({
    where: { clubId_id: { clubId: context.clubId, id: clubPlayerId } },
    select: {
      player: {
        select: { hidePhoneFromClubs: true, privateContact: { select: { phoneE164: true } } },
      },
    },
  })
  if (!clubPlayer) throw new ServiceError('not_found')
  const player = clubPlayer.player
  if (!player || player.hidePhoneFromClubs) return { phoneE164: null, hidden: !!player }
  return { phoneE164: player.privateContact?.phoneE164 ?? null, hidden: false }
}

/**
 * Show my profile stats (2026-11-13-player-stats-visibility): true when the player behind this RTR
 * ID turned the switch off and the viewer is someone else. The stats read answers `{ hidden: true }`
 * then, without numbers. An unknown RTR ID is not hidden (the stats read reports not found).
 */
export async function isStatsHiddenByRtrId(rtrId: string, viewerPlayerId: string) {
  const allocation = await prisma.playerIdAllocation.findUnique({
    where: { rtrId: rtrId.trim().toUpperCase() },
    select: { playerId: true, player: { select: { showProfileStats: true } } },
  })
  if (!allocation || allocation.playerId === viewerPlayerId) return false
  return allocation.player?.showProfileStats === false
}
