import { type PersonalProfileValues, personalProfileSchema } from '@rotra/schema/personal-details'
import type { MockSession, SignInInput } from '../auth/auth.types'
import { MockError } from '../mock/errors'
import type { OnboardingAnswers } from '../player/onboardingAnswers.rules'
import type { PlayerPictureChoice } from '../player/picture'
import type {
  PlayerProfile,
  PlayerRank,
  PlayerSessionRecord,
  ProfileVisibility,
} from '../player/player.types'
import { PROFILE_LOGIN_MESSAGE, PROFILE_PRIVATE_MESSAGE } from '../player/visibility.rules'
import type {
  ClaimLink,
  CompleteClaimResult,
  MyAccount,
} from '../player-account/playerAccount.types'
import { RealRequestError, realRequest } from './client'

/** A public read that answers 404 is a missing player (null), never an error state. */
async function orNull<T>(read: Promise<T>, statuses = [404]): Promise<T | null> {
  try {
    return await read
  } catch (error) {
    if (error instanceof RealRequestError && statuses.includes(error.status)) return null
    throw error
  }
}

// ---------- Auth (P-LOGIN): email + password only ----------

export function realGetPlayerSession() {
  return realRequest<MockSession | null>('/api/auth/session')
}
export function realSignInPlayer(input: SignInInput) {
  return realRequest<MockSession>('/api/auth/sign-in', {
    method: 'POST',
    body: { identifier: input.identifier, password: input.password },
  })
}
export function realSignOutPlayer() {
  return realRequest<null>('/api/auth/sign-out', { method: 'POST', body: {} })
}

// ---------- Registration link and password reset (P-CLAIM, P-FORGOT, P-RESET) ----------

/** Unknown or revoked links are null, which the page shows as expired. */
export async function realGetClaimLink(token: string, signal?: AbortSignal) {
  const body = await orNull(
    realRequest<{ link: Omit<ClaimLink, 'token'> }>(`/api/claim/${encodeURIComponent(token)}`, {
      signal,
    }),
  )
  return body ? { ...body.link, token } : null
}
export function realCompleteClaim({
  token,
  values,
}: {
  token: string
  values: PersonalProfileValues & { email: string; password: string; phone?: string }
}) {
  const { email, password, phone, ...rest } = values
  const personal = personalProfileSchema.parse(rest)
  const number = (typed: string) => (typed ? Number(typed) : null)
  return realRequest<CompleteClaimResult & { session: MockSession }>(
    `/api/claim/${encodeURIComponent(token)}`,
    {
      method: 'POST',
      body: {
        email,
        password,
        phone,
        fullName: personal.fullName,
        nickname: personal.nickname,
        playingStyle: personal.playingStyle,
        experienceYears: number(personal.experienceYears),
        experienceMonths: number(personal.experienceMonths),
        socialLinks: {
          facebook: personal.facebook,
          instagram: personal.instagram,
          youtube: personal.youtube,
          linkedin: personal.linkedin,
        },
      },
      fields: { experience: 'experienceYears' },
    },
  )
}
export function realRequestPasswordReset(email: string) {
  return realRequest<{ acknowledged: boolean; signsInWithGoogle?: boolean }>(
    '/api/auth/password-reset',
    { method: 'POST', body: { email } },
  )
}
export function realResetPassword(input: { token: string; password: string }) {
  return realRequest<{ saved: boolean }>('/api/auth/reset-password', {
    method: 'POST',
    body: input,
  })
}

// ---------- Public reads (P-PUBLIC-PROFILE, P-RANK-DETAIL, P-MATCH-HISTORY, /find) ----------

/** 401 and 403 on a profile read are the sign-in and the private-profile states the pages show. */
async function withProfileAccess<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof RealRequestError && error.status === 401)
      throw new MockError('permission', PROFILE_LOGIN_MESSAGE)
    if (error instanceof RealRequestError && error.status === 403)
      throw new MockError('permission', PROFILE_PRIVATE_MESSAGE)
    throw error
  }
}

export async function realGetPlayerProfile(playerId: string, signal?: AbortSignal) {
  const body = await withProfileAccess(() =>
    orNull(
      realRequest<{ profile: PlayerProfile }>(`/api/players/${encodeURIComponent(playerId)}`, {
        signal,
      }),
    ),
  )
  return body?.profile ?? null
}

/** The stored projection only; null is "no rank yet". No rank formula is approved (#247). */
export async function realGetPlayerRank(playerId: string, signal?: AbortSignal) {
  const { rank } = await withProfileAccess(() =>
    realRequest<{ rank: PlayerRank | null }>(`/api/players/${encodeURIComponent(playerId)}/rank`, {
      signal,
    }),
  )
  return rank
}

export async function realGetPlayerGames(playerId: string, signal?: AbortSignal) {
  const { games } = await realRequest<{ games: PlayerSessionRecord[] }>(
    `/api/players/${encodeURIComponent(playerId)}/games`,
    { signal },
  )
  return games
}

export async function realFindPlayerByRtrId(rtrId: string, signal?: AbortSignal) {
  return orNull(
    realRequest<{ playerId: string }>(
      `/api/rtr-ids/${encodeURIComponent(rtrId.trim().toUpperCase())}`,
      { signal },
    ),
    [401, 403, 404],
  )
}

// ---------- Own account (P-OWN-PROFILE, P-EDIT-PROFILE, P-PHONE-PRIVACY) ----------

type WireMyAccount = MyAccount & { revision: string }

/**
 * The player revision of the account the screen last loaded (or last saved). Saves send it as the
 * expected revision, so an edit made elsewhere since then is a conflict, not an overwrite. Empty
 * before any account read, which the server refuses.
 */
let loadedRevision = ''

function myAccountOf(account: WireMyAccount): MyAccount {
  loadedRevision = account.revision
  return {
    playerId: account.playerId,
    phone: account.phone,
    email: account.email,
    phoneHidden: account.phoneHidden,
    profileVisibility: account.profileVisibility,
    hiddenFromDirectory: account.hiddenFromDirectory,
    googleEmail: account.googleEmail ?? null,
    googleLinkedAt: account.googleLinkedAt ?? null,
    hasPassword: account.hasPassword ?? true,
  }
}

/** The own profile with its Admin change note; signed out (or another account) is null. */
export async function realGetMyProfile(signal?: AbortSignal) {
  const body = await orNull(
    realRequest<{ profile: PlayerProfile }>('/api/me/profile', { signal }),
    [401, 403, 404],
  )
  return body?.profile ?? null
}

/** Signed out (or not a player account) is null, like the mock; never a public read. */
export async function realGetMyAccount(signal?: AbortSignal) {
  const body = await orNull(
    realRequest<{ account: WireMyAccount }>('/api/me/account', { signal }),
    [401, 403],
  )
  return body ? myAccountOf(body.account) : null
}

/**
 * Strict like the mock: phone, email, the RTR ID or rank in the input are rejected. Gender saves
 * through realSetMyGender, the getting-to-know answers through realSaveMyOnboardingAnswers.
 */
export async function realUpdateMyProfile(input: PersonalProfileValues) {
  const values = personalProfileSchema.parse(input)
  const number = (typed: string) => (typed ? Number(typed) : null)
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/profile',
    {
      method: 'PATCH',
      body: {
        expectedRevision: loadedRevision,
        fullName: values.fullName,
        nickname: values.nickname,
        playingStyle: values.playingStyle,
        experienceYears: number(values.experienceYears),
        experienceMonths: number(values.experienceMonths),
        socialLinks: {
          facebook: values.facebook,
          instagram: values.instagram,
          youtube: values.youtube,
          linkedin: values.linkedin,
        },
      },
      fields: { experience: 'experienceYears' },
    },
  )
  loadedRevision = revision
  return profile
}

/**
 * Edit profile › Name › Gender (D-2026-11-19-01), under the account revision the screen loaded. The
 * player's own gender only; null clears it. The saved profile comes back.
 */
export async function realSetMyGender(gender: 'male' | 'female' | null) {
  if (!loadedRevision) await realGetMyAccount()
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/gender',
    { method: 'POST', body: { gender, expectedRevision: loadedRevision } },
  )
  loadedRevision = revision
  return profile
}

/** The getting-to-know answers (D-2026-11-19-11), already checked by the caller. */
export async function realSaveMyOnboardingAnswers(answers: OnboardingAnswers) {
  if (!loadedRevision) await realGetMyAccount()
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/onboarding-answers',
    { method: 'POST', body: { answers, expectedRevision: loadedRevision } },
  )
  loadedRevision = revision
  return profile
}

export async function realSetPhonePrivacy(input: { phoneHidden: boolean }) {
  const { account } = await realRequest<{ account: WireMyAccount }>('/api/me/phone-privacy', {
    method: 'POST',
    body: { phoneHidden: input.phoneHidden, expectedRevision: loadedRevision },
  })
  return myAccountOf(account)
}

/** P-PROFILE-PRIVACY › Profile visibility, under the account revision the screen loaded. */
export async function realSetProfileVisibility(input: { profileVisibility: ProfileVisibility }) {
  if (!loadedRevision) await realGetMyAccount()
  const { account } = await realRequest<{ account: WireMyAccount }>('/api/me/profile-visibility', {
    method: 'POST',
    body: { profileVisibility: input.profileVisibility, expectedRevision: loadedRevision },
  })
  return myAccountOf(account)
}

/** P-PROFILE-PRIVACY › Hide me from Player Information. */
export async function realSetHiddenFromDirectory(input: { hiddenFromDirectory: boolean }) {
  if (!loadedRevision) await realGetMyAccount()
  const { account } = await realRequest<{ account: WireMyAccount }>(
    '/api/me/directory-visibility',
    {
      method: 'POST',
      body: { hiddenFromDirectory: input.hiddenFromDirectory, expectedRevision: loadedRevision },
    },
  )
  return myAccountOf(account)
}

/** P-PROFILE-PRIVACY › Stats on your profile; a switch left out keeps its value. */
export async function realSetStatsVisibility(input: {
  showProfileStats?: boolean
  showWeeklyPerformance?: boolean
}) {
  if (!loadedRevision) await realGetMyAccount()
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/stats-visibility',
    {
      method: 'POST',
      body: {
        showProfileStats: input.showProfileStats,
        showWeeklyPerformance: input.showWeeklyPerformance,
        expectedRevision: loadedRevision,
      },
    },
  )
  loadedRevision = revision
  return profile
}

/** The same explicit Done picture command as mock mode, sent to the authenticated server. */
export async function realSetMyProfilePicture(choice: PlayerPictureChoice) {
  if (!loadedRevision) await realGetMyAccount()
  const form = new FormData()
  form.set('kind', choice.kind)
  form.set('expectedRevision', loadedRevision)
  if (choice.kind === 'character') form.set('id', choice.id)
  if (choice.kind === 'photo' && 'file' in choice) {
    form.set('photo', choice.file)
    if (choice.crop) form.set('crop', JSON.stringify(choice.crop))
  }
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/profile',
    { method: 'PATCH', body: form },
  )
  loadedRevision = revision
  return profile
}

/** Edit profile › Name › Banner, under the account revision the screen loaded. */
export async function realSetMyProfileBanner(bannerId: string) {
  if (!loadedRevision) await realGetMyAccount()
  const { profile, revision } = await realRequest<{ profile: PlayerProfile; revision: string }>(
    '/api/me/profile-banner',
    { method: 'POST', body: { bannerId, expectedRevision: loadedRevision } },
  )
  loadedRevision = revision
  return profile
}
