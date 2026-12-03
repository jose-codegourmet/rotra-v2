import { getConnectivity } from '../connectivity/connectivity'
import { PLAYER_GOOGLE_SIGN_IN_FLAG } from '../feature-flag/featureFlag.keys'
import { isMockFlagOn } from '../feature-flag/mockFlagOverride'
import { DEMO_CLUB_ID } from '../fixtures/clubs'
import { players } from '../fixtures/players'
import { requireOnline } from '../mock/bridge'
import { MockError } from '../mock/errors'
import { delay } from '../mock/latency'
import { readMockState } from '../mock/store'
import { clearDeviceCopyOnSignOut, noteSignedIn, noteSignedOut } from '../real/device'
import { isRealDataMode } from '../real/mode'
import { realGetPlayerSession, realSignInPlayer, realSignOutPlayer } from '../real/player'
import { realGetClubSession, realSignInClub, realSignOutClub } from '../real/queue'
import type { AuthAudience, MockSession, SignInInput } from './auth.types'
import { mockCookieName, parseMockSession } from './cookie'

const passwords = new Map<AuthAudience, string>()
function readSession(audience: AuthAudience) {
  if (typeof document === 'undefined') return null
  const name = `${mockCookieName(audience)}=`
  return parseMockSession(
    document.cookie
      .split('; ')
      .find((cookie) => cookie.startsWith(name))
      ?.slice(name.length),
    audience,
  )
}
export async function getSession(audience: AuthAudience): Promise<MockSession | null> {
  if (isRealDataMode() && audience === 'club') return realGetClubSession()
  if (isRealDataMode() && audience === 'player') return realGetPlayerSession()
  return readSession(audience)
}
/** Mock players match a claimed fixture by email; club/Admin use nonempty demo credentials. */
export async function signIn(audience: AuthAudience, input: SignInInput): Promise<MockSession> {
  // Real mode: the sign-in reply names the account, so this tab learns it now (no GET of the session
  // follows a form sign-in) and reads that account's outbox.
  if (isRealDataMode() && audience === 'club') {
    const session = await realSignInClub(input)
    await noteSignedIn(session)
    return session
  }
  if (isRealDataMode() && audience === 'player') {
    const session = await realSignInPlayer(input)
    await noteSignedIn(session)
    return session
  }
  await delay()
  if (audience === 'player' && getConnectivity() === 'offline')
    throw new MockError('offline', "You're offline. Signing in needs an internet connection.")
  requireOnline()
  if (!input.identifier.trim() || !input.password)
    throw new MockError('permission', 'Enter your sign-in details.')
  if (typeof document === 'undefined')
    throw new MockError('permission', 'Mock sign-in needs a browser.')
  let player = players.find((entry) => entry.fullName === 'Jose')
  // The developer-menu shortcut remains separate from the real form's email input.
  if (audience === 'player' && input.identifier !== 'demo') {
    const email = input.identifier.trim().toLowerCase()
    const account = readMockState().playerAccounts.find(
      (entry) => entry.claimed && entry.email?.toLowerCase() === email,
    )
    // A Google-only account has no password (P12), so a password never signs it in. Only while the
    // flag is on: with it off the mock signs in as it always did.
    const googleOnly = account?.hasPassword === false && isMockFlagOn(PLAYER_GOOGLE_SIGN_IN_FLAG)
    player =
      account && !googleOnly
        ? readMockState().players.find((entry) => entry.id === account.playerId)
        : undefined
    if (!player)
      throw new MockError(
        'permission',
        "That email and password don't match. Check them and try again.",
      )
  }
  if (!player) throw new Error('Missing mock account fixture.')
  const account =
    audience === 'club'
      ? { id: DEMO_CLUB_ID, name: 'Lahug Smash Club', audience }
      : audience === 'player'
        ? { id: player.id, name: player.fullName, audience }
        : { id: 'platform-owner', name: 'Platform owner', audience }
  const session = { account }
  writeMockSession(audience, session)
  if (audience !== 'player') passwords.set(audience, input.password)
  return session
}
function writeMockSession(audience: AuthAudience, session: MockSession) {
  // biome-ignore lint/suspicious/noDocumentCookie: browser-readable mock marker explicitly required by F06.4
  document.cookie = `${mockCookieName(audience)}=${encodeURIComponent(JSON.stringify(session))}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
}
/**
 * Mock only: starts a Player session without a password, for a Google sign-in, link, registration
 * or claim (P12). Real mode signs in through Supabase and never calls this.
 */
export function startMockPlayerSession(playerId: string, name: string): MockSession {
  if (typeof document === 'undefined')
    throw new MockError('permission', 'Mock sign-in needs a browser.')
  const session: MockSession = { account: { id: playerId, name, audience: 'player' } }
  writeMockSession('player', session)
  return session
}
export async function signOut(audience: AuthAudience) {
  if (isRealDataMode() && audience === 'club') {
    const result = await realSignOutClub()
    // Only after the server ended the session: the account's device copy leaves this device (#477).
    await clearDeviceCopyOnSignOut()
    return result
  }
  if (isRealDataMode() && audience === 'player') {
    const result = await realSignOutPlayer()
    noteSignedOut()
    return result
  }
  if (typeof document !== 'undefined') {
    // biome-ignore lint/suspicious/noDocumentCookie: remove the F06.4 mock session marker
    document.cookie = `${mockCookieName(audience)}=; Path=/; Max-Age=0; SameSite=Lax`
  }
  passwords.delete(audience)
  return null
}
/** Password stays in memory only. After reload, sign in again before changing the mock password. */
export function validateMockClubPassword(current: string, next: string) {
  requireOnline()
  if (!readSession('club') || passwords.get('club') !== current)
    throw new MockError('permission', "That isn't your current password.", {
      current: "That isn't your current password.",
    })
  if (!next)
    throw new MockError('permission', 'Enter a new password.', { next: 'Enter a new password.' })
}
export function applyMockClubPassword(next: string) {
  passwords.set('club', next)
}
