import { request } from '@playwright/test'
import { clubAccount } from '../../src/accounts.ts'
import { AppClient } from '../../src/api/client.ts'
import {
  ADMIN_LINK,
  clubLink,
  e164,
  type NewPlayer,
  newPlayer,
  type PlayerSession,
  type Refusal,
  register,
  sendRegistration,
  sendSignIn,
  visitor,
} from '../../src/api/registration.ts'
import { asQueueMaster } from '../../src/api/sign-in.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { appUrl } from '../../src/stack.ts'

/**
 * Player registration, sign-in and joining a club, with email and password (the feature flag
 * `player_google_sign_in` is off here, so the identity module's "Earlier rules" apply).
 *
 * Sources: "Identity" is docs/business_logic/product/player-information/modules/identity/README.md;
 * "Registration screens" is docs/screens/product/modules/player-information/access-registration.md.
 *
 * Every test makes its own accounts. Tests that are not about a club register through the Admin link,
 * which joins none; the others use the extra clubs and leave them again.
 */

const CLUB_LINK_REFUSED = 'This club link is not available.'
const BAD_CREDENTIALS = "That email and password don't match. Check them and try again."

type MyClubs = { clubs: { id: string; name: string }[] }

const readSession = (client: AppClient) => client.get<PlayerSession | null>('/api/auth/session')
const myClubIds = async (client: AppClient) =>
  (await client.get<MyClubs>('/api/me/clubs')).clubs.map((club) => club.id)

/** A visitor that is disposed when the body ends. */
async function withVisitor<T>(body: (client: AppClient) => Promise<T>) {
  const client = await visitor()
  try {
    return await body(client)
  } finally {
    await client.dispose()
  }
}

/** Leave club for each club the player is in, so the extra clubs' Saved players stay as seeded. */
async function leaveClubs(client: AppClient) {
  for (const id of await myClubIds(client)) await client.delete(`/api/me/clubs/${id}`)
}

test('REG-39 registration makes an account that signs in; its reads show the details and Private', async () => {
  const player = newPlayer('Account')
  await withVisitor(async (client) => {
    const made = await register(client, ADMIN_LINK, player)
    // The Admin link's RTR ID takes the picked city, and it gives no club (D-2026-11-20-01).
    expect(made.rtrId).toMatch(/^RTR-PH-CEB-/)
    expect(made.clubName).toBeNull()
    // "The player is signed in at once" (Identity, Profile fields and registration).
    expect((await readSession(client))?.account.id).toBe(made.playerId)

    // "Sign in with email + password" (Identity, Login and recovery), on another device.
    await withVisitor(async (device) => {
      const signedIn = await sendSignIn<PlayerSession>(device, player.email, player.password)
      expect(signedIn.status, JSON.stringify(signedIn.body)).toBe(200)
      expect((await readSession(device))?.account).toEqual({
        id: made.playerId,
        name: player.fullName,
        audience: 'player',
      })

      // Email and phone are required and kept on the account (Identity, Profile fields and
      // registration); "the default is Private, including for new registrations" (Identity, Personal
      // editing and privacy, D-2026-11-11-11).
      const { account } = await device.get<{ account: Record<string, unknown> }>('/api/me/account')
      expect(account).toMatchObject({
        playerId: made.playerId,
        email: player.email,
        phone: e164(player.phone),
        profileVisibility: 'private',
      })
      const { profile } = await device.get<{ profile: Record<string, unknown> }>('/api/me/profile')
      expect(profile).toMatchObject({
        playerId: made.playerId,
        rtrId: made.rtrId,
        fullName: player.fullName,
        profileVisibility: 'private',
      })
      // "The Admin link gives no club" (D-2026-11-09-06).
      expect(await myClubIds(device)).toEqual([])
    })
  })
})

test('REG-40 a club invite with a wrong or missing code is refused and makes no account; the right code reads the club', async () => {
  const club = clubAccount(1)
  const player = newPlayer('Invite')
  // Same shape as a real code, one character off.
  const last = club.inviteCode.slice(-1)
  const wrongCode = `${club.inviteCode.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`

  await withVisitor(async (client) => {
    // "A missing, wrong or regenerated code is refused with 'This club link is not available.', never
    // a silent join" (Identity, Registration sources, D-2026-11-09-06, #712).
    for (const code of [wrongCode, null]) {
      const what = code === null ? 'missing code' : 'wrong code'
      const read = await client.send<Refusal>('GET', clubLink(club.clubId, code))
      expect(read.body.error?.fields, `${what}, read`).toEqual({ club: CLUB_LINK_REFUSED })
      const sent = await sendRegistration<Refusal>(client, clubLink(club.clubId, code), player)
      expect(sent.body.error?.fields, `${what}, register`).toEqual({ club: CLUB_LINK_REFUSED })
      expect(await readSession(client), `${what}: nobody is signed in`).toBeNull()
      const signIn = await sendSignIn<Refusal>(client, player.email, player.password)
      expect(signIn.body.error?.message, `${what}: no login`).toBe(BAD_CREDENTIALS)
    }

    // The registration page names the club: "Registration link from <club>" (Registration screens).
    const context = await client.get<{ clubName: string }>(clubLink(club.clubId, club.inviteCode))
    expect(context.clubName).toBe(club.name)

    // The refusals left nothing behind: the same email and phone still make a new account (a kept
    // contact would answer `account-match`), and the club link adds the player (D-2026-11-09-06).
    const made = await register(client, clubLink(club.clubId, club.inviteCode), player)
    try {
      expect(made.clubName).toBe(club.name)
      expect(await myClubIds(client)).toEqual([club.clubId])
    } finally {
      await leaveClubs(client)
    }
  })
})

test('REG-41 an email that already has an account is refused; the first account still signs in', async () => {
  const first = newPlayer('First')
  const second = { ...newPlayer('Second'), email: first.email, password: 'another-Passw0rd' }
  const made = await withVisitor((client) => register(client, ADMIN_LINK, first))

  await withVisitor(async (client) => {
    // "Never create duplicate contacts"; "No matched identity or private details are revealed"
    // (Identity, guest registration decision, #490): the answer says only that something matched.
    const refused = await sendRegistration(client, ADMIN_LINK, second)
    expect(refused.body).toEqual({ status: 'account-match' })
    expect(await readSession(client), 'nobody is signed in').toBeNull()

    // The first account is untouched: "No answer claims an account" and "Existing contact uniqueness
    // remains enforced" (Registration screens, guest registration invitation, #490). The second
    // password gets the one generic error (Identity, Login and recovery); the first one signs in.
    const wrong = await sendSignIn<Refusal>(client, first.email, second.password)
    expect(wrong.body.error?.message).toBe(BAD_CREDENTIALS)
    const signedIn = await sendSignIn<PlayerSession>(client, first.email, first.password)
    expect(signedIn.body.account).toMatchObject({ id: made.playerId, name: first.fullName })
    const { account } = await client.get<{ account: { phone: string } }>('/api/me/account')
    expect(account.phone).toBe(e164(first.phone))
  })
})

test('REG-42 a password under 8 characters is refused and one of exactly 8 is accepted [known bug: 7 characters are accepted]', async () => {
  // "Password rule: at least 8 characters, nothing else" (Identity, Login and recovery,
  // D-2026-11-11-08): lower-case letters alone are enough.
  const eight = 'abcdefgh'
  const refusedFor = async (client: AppClient, player: NewPlayer) => {
    const sent = await sendRegistration(client, ADMIN_LINK, player)
    const characters = `${player.password.length} characters`
    // The answer is in the message too: the matcher's coloured diff cannot be matched reliably.
    const answer = 'status' in sent.body ? sent.body.status : 'refused'
    expect(answer, `${characters}: ${answer}`).toBe('refused')
    const { error } = sent.body as Refusal
    expect(Object.keys(error?.fields ?? {}), JSON.stringify(sent.body)).toEqual(['password'])
    expect(await readSession(client), `${characters}: nobody is signed in`).toBeNull()
    const signIn = await sendSignIn<Refusal>(client, player.email, player.password)
    expect(signIn.body.error?.message, `${characters}: no account`).toBe(BAD_CREDENTIALS)
  }

  await withVisitor(async (client) => {
    const player = newPlayer('Password')
    await refusedFor(client, { ...player, password: 'abcde' })
    // The refusal made no account, so the same email and phone are free: 8 characters make one.
    const made = await register(client, ADMIN_LINK, { ...player, password: eight })
    await withVisitor(async (device) => {
      const signedIn = await sendSignIn<PlayerSession>(device, player.email, eight)
      expect(signedIn.body.account?.id, JSON.stringify(signedIn.body)).toBe(made.playerId)
    })
  })

  // Go's shared password check still has the sign-in provider's old minimum of 6
  // (apps/api/internal/auth/password/validate.go, MinLength).
  await knownDefect(
    {
      id: 'REG-42',
      bug: 'registration accepts a password of 7 characters',
      match: /7 characters: registered/,
    },
    () =>
      withVisitor((client) =>
        refusedFor(client, { ...newPlayer('Seven'), password: eight.slice(0, 7) }),
      ),
  )
})

test('REG-43 failed sign-ins answer the same, a phone number does not sign in, and sign-out ends the session', async () => {
  const player = newPlayer('SignIn')
  await withVisitor((client) => register(client, ADMIN_LINK, player))

  await withVisitor(async (client) => {
    // "A failed sign-in never reveals whether an email exists" (Identity, Login and recovery); the
    // one message is in Registration screens, P-LOGIN.
    const answer = async (identifier: string, password: string) => {
      const { status, body } = await sendSignIn<Refusal>(client, identifier, password)
      return { status, body }
    }
    const wrongPassword = await answer(player.email, 'not-the-password')
    expect(wrongPassword.body.error?.message).toBe(BAD_CREDENTIALS)
    expect(await answer(newPlayer('Nobody').email, player.password)).toEqual(wrongPassword)

    // "Phone is not a sign-in identifier" (Identity, Login and recovery), with the right password.
    for (const phone of [player.phone, e164(player.phone)])
      expect(await answer(phone, player.password), phone).toEqual(wrongPassword)
    expect(await readSession(client)).toBeNull()

    // "Email is the only login" (Identity, Login and recovery): the same password signs in with it.
    const signedIn = await sendSignIn<PlayerSession>(client, player.email, player.password)
    expect(signedIn.body.account?.name, JSON.stringify(signedIn.body)).toBe(player.fullName)
    const before = await client.context.storageState()

    // Own-profile and account reads need a sign-in (Registration screens, P-LOGIN), so after sign-out
    // this browser reads as signed out and the account read is refused.
    await client.post('/api/auth/sign-out')
    expect(await readSession(client), 'signed out').toBeNull()
    const account = await client.send<Refusal>('GET', '/api/me/account')
    expect(account.body.error?.code).toBe('unauthenticated')

    // The session ended on the server too, not only in this browser: "signing out … revokes the
    // auth_sessions row, so the next refresh is refused" (backend decision B-27). Reads with the old
    // access pass may last up to 15 minutes by the same decision, so they are not checked.
    const replay = new AppClient(
      'player',
      await request.newContext({ baseURL: appUrl('player'), storageState: before }),
    )
    try {
      const refreshed = await replay.send<Refusal>('POST', '/api/auth/refresh', {})
      expect(refreshed.body.error?.code, JSON.stringify(refreshed.body)).toBe('unauthenticated')
    } finally {
      await replay.dispose()
    }
  })
})

test('REG-44 a signed-in Player joins a second club by its invite and is in both clubs', async () => {
  const [first, second] = [clubAccount(1), clubAccount(2)]
  const player = newPlayer('Joins')
  const qm = await asQueueMaster(2)
  const savedPlayerIds = async () =>
    (await new QueueMasterApi(qm).clubPlayers()).map((saved) => saved.playerId)
  try {
    await withVisitor(async (client) => {
      const made = await register(client, clubLink(first.clubId, first.inviteCode), player)
      try {
        // "A club or session link adds the player to that club's saved players" (Identity, Registration
        // sources, D-2026-11-09-06): the first club only.
        expect(await myClubIds(client)).toEqual([first.clubId])
        expect(await savedPlayerIds()).not.toContain(made.playerId)

        // "A club link works only with the club's current invite code … never a silent join" (Identity,
        // Registration sources): the first club's code does not open the second.
        const refused = await client.send<Refusal>('POST', '/api/me/clubs', {
          clubId: second.clubId,
          inviteCode: first.inviteCode,
        })
        expect(refused.body.error?.fields).toEqual({ club: CLUB_LINK_REFUSED })
        expect(await savedPlayerIds()).not.toContain(made.playerId)

        // "A player can be in several, and a signed-in player opening a club link taps Join <club>
        // once"; being in the Saved players is membership (Identity, D-2026-11-09-06).
        await client.post('/api/me/clubs', {
          clubId: second.clubId,
          inviteCode: second.inviteCode,
        })
        expect((await myClubIds(client)).sort()).toEqual([first.clubId, second.clubId].sort())
        expect((await savedPlayerIds()).filter((id) => id === made.playerId)).toHaveLength(1)
      } finally {
        await leaveClubs(client)
      }
      // "Leave club removes the player from that club's saved players" (Identity, D-2026-11-09-06).
      expect(await myClubIds(client)).toEqual([])
      expect(await savedPlayerIds()).not.toContain(made.playerId)
    })
  } finally {
    await qm.dispose()
  }
})
