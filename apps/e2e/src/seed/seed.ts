import { randomBytes, randomUUID } from 'node:crypto'
import { type SeededAccounts, type SeededPlayer, writeAccounts } from '../accounts.ts'
import { type AppClient, anonymous } from '../api/client.ts'
import { signIn } from '../api/sign-in.ts'
import { assertE2eEnv } from '../guard.ts'
import { sql } from '../postgres.ts'
import { e2eEnv } from '../stack.ts'
import {
  ADMIN,
  CLUB,
  EXTRA_CLUB_PLAYER_COUNT,
  EXTRA_CLUBS,
  extraPlayerEmail,
  extraPlayerName,
  extraPlayerPhone,
  PLAYER_COUNT,
  playerEmail,
  playerName,
  playerPhone,
  TEST_PASSWORD,
} from './config.ts'
import { argon2idHash } from './password.ts'
import { ensureRankingPolicy } from './ranking-policy.ts'

const today = () => new Date().toISOString().slice(0, 10)

type Identity = { n: number; fullName: string; email: string; phone: string }

/** Admin creates a club with its login and a paid Monthly license; the Queue Master reads the invite code. */
async function createClub(admin: AppClient, name: string, username: string) {
  const club = await admin.post<{ clubId: string; name: string }>('/api/clubs', {
    sourceCommandId: randomUUID(),
    name,
    cityCode: CLUB.cityCode,
    foundingAddress: CLUB.foundingAddress,
    username,
    password: TEST_PASSWORD,
    price: { pricing: 'paid', monthly: CLUB.monthlyMinor, yearly: CLUB.yearlyMinor },
  })
  await admin.post(`/api/clubs/${club.clubId}/licenses`, {
    sourceCommandId: randomUUID(),
    plan: 'Monthly',
    amountMinor: CLUB.monthlyMinor,
    paidOn: today(),
    reference: 'E2E seed',
  })
  const queue = await signIn('queue', username, TEST_PASSWORD)
  const { inviteCode } = await queue.get<{ inviteCode: string }>('/api/club/invite')
  await queue.dispose()
  return { clubId: club.clubId, name: club.name, username, password: TEST_PASSWORD, inviteCode }
}

/** Registers each identity through the club's invite link, which also saves them to the club. */
async function registerPlayers(
  club: { clubId: string; inviteCode: string },
  identities: Identity[],
) {
  const players: SeededPlayer[] = []
  for (const identity of identities) {
    const visitor = await anonymous('player')
    const values = {
      fullName: identity.fullName,
      nickname: identity.fullName,
      playingStyle: '',
      experienceYears: '',
      experienceMonths: '',
      facebook: '',
      instagram: '',
      youtube: '',
      linkedin: '',
      email: identity.email,
      phone: identity.phone,
      password: TEST_PASSWORD,
    }
    const result = await visitor.post<{ status: string; playerId?: string }>(
      `/api/register/${club.clubId}?k=${encodeURIComponent(club.inviteCode)}`,
      { attempt: randomBytes(32).toString('hex'), values },
    )
    await visitor.dispose()
    if (result.status !== 'registered' || !result.playerId)
      throw new Error(`[e2e] Registering ${identity.email} returned ${result.status}.`)
    players.push({
      n: identity.n,
      email: values.email,
      password: TEST_PASSWORD,
      phone: values.phone,
      fullName: values.fullName,
      playerId: result.playerId,
    })
  }
  return players
}

const numbered = (count: number) => Array.from({ length: count }, (_, i) => i + 1)

/**
 * Seeds the freshly rebuilt `rotra_disposable_e2e` through the real stack:
 * 1. Admin: a Go sign-in identity (`auth_identities`, argon2id) + its `admin_accounts` row, written as
 *    SQL because no route makes the first admin (the pattern of apps/api/internal/writetest).
 * 2. Club + club login: Admin `POST /api/clubs`, then a license: `POST /api/clubs/:id/licenses`.
 * 3. Players: the club invite code from Queue `GET /api/club/invite`, then Player Information
 *    `POST /api/register/:clubId?k=<code>` per player, which also saves each one to the club.
 * 4. The extra clubs (EXTRA_CLUBS): steps 2 and 3 again for each, with its own players.
 */
export async function seed(): Promise<SeededAccounts> {
  assertE2eEnv(e2eEnv())

  const subject = randomUUID()
  const adminId = sql(
    `INSERT INTO auth_identities (id, audience, login_key, password_hash, password_scheme, password_changed_at)
     VALUES (:'subject'::uuid, 'admin', lower(:'login'), :'hash', 'argon2id', now());
     INSERT INTO admin_accounts (id, auth_provider, auth_subject, display_name, updated_at)
     VALUES (gen_random_uuid(), 'rotra', :'subject'::uuid, :'name', now()) RETURNING id`,
    'app',
    { subject, login: ADMIN.email, hash: argon2idHash(TEST_PASSWORD), name: ADMIN.displayName },
  )

  const admin = await signIn('admin', ADMIN.email, TEST_PASSWORD)
  await ensureRankingPolicy(admin)
  const club = await createClub(admin, CLUB.name, CLUB.username)
  const extras = []
  for (const extra of EXTRA_CLUBS) extras.push(await createClub(admin, extra.name, extra.username))
  await admin.dispose()

  const players = await registerPlayers(
    club,
    numbered(PLAYER_COUNT).map((n) => ({
      n,
      fullName: playerName(n),
      email: playerEmail(n),
      phone: playerPhone(n),
    })),
  )
  const extraClubs: SeededAccounts['extraClubs'] = []
  for (const [i, extra] of extras.entries()) {
    const own = await registerPlayers(
      extra,
      numbered(EXTRA_CLUB_PLAYER_COUNT).map((n) => ({
        n,
        fullName: extraPlayerName(i + 1, n),
        email: extraPlayerEmail(i + 1, n),
        phone: extraPlayerPhone(i + 1, n),
      })),
    )
    extraClubs.push({ ...extra, players: own })
  }

  const accounts: SeededAccounts = {
    admin: { email: ADMIN.email, password: TEST_PASSWORD, adminId },
    club,
    players,
    extraClubs,
  }
  writeAccounts(accounts)
  return accounts
}
