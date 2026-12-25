import { randomUUID } from 'node:crypto'
import {
  type AdminContactRequest,
  adminAppWithPlayerCookies,
  adminAppWithPlayerPass,
  claimPlayer,
  contactRequestsOf,
  declinePending,
  freshEmail,
  ownContactRequest,
  readAccount,
  registerPlayer,
  requestPasswordReset,
  resetRequestsOf,
  sendEmailChange,
  signInPlayer,
  signInStatus,
  usePasswordLink,
} from '../../src/api/account-requests.ts'
import type { AppClient } from '../../src/api/client.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'

/**
 * The account requests a Player sends and ROTRA Admin reviews, for password accounts
 * (`player_google_sign_in` is off):
 * - REG-45 / REG-46 the password reset: the request, the Admin's link, its single use;
 * - REG-47 / REG-48 the contact (email) change, approved and declined;
 * - REG-49 a Player's session cannot use the Admin review routes.
 *
 * Sources, named at each expectation:
 * - [identity] docs/business_logic/product/player-information/modules/identity/README.md
 * - [player-management] docs/business_logic/product/admin/modules/player-management/README.md
 * - [contact-change flow] player-management/flow/contact-change.md
 *
 * Every account is made here. The link's lifetime is not tested: D-2026-11-07-01 prescribes no duration.
 * Approval evidence and recovery from Application failed are open decisions and are not asserted.
 */
const NEW_PASSWORD = 'rotra-e2e-local-N3w-Passw0rd'
const REFUSED_PASSWORD = 'rotra-e2e-local-R3fused-Passw0rd'

/** The Admin's decision on a password reset; `token` is the link's secret, null on a decline. */
const issueLink = (admin: AppClient, requestId: string) =>
  admin.post<{ token: string }>(`/api/password-reset-requests/${requestId}`, {
    action: 'issue',
    ownershipVerified: true,
  })

test('REG-45 password reset: request, Admin review, link, then only the new password signs in', async () => {
  const player = await registerPlayer('reset')
  const unknown = freshEmail('nobody')
  const admin = await asAdmin()
  try {
    // [player-management, Reviewed password recovery] Known and unknown addresses get the same answer.
    const sent = await requestPasswordReset(player.email)
    expect(sent.status, JSON.stringify(sent.body)).toBe(200)
    const nobody = await requestPasswordReset(unknown)
    expect([nobody.status, nobody.body]).toEqual([sent.status, sent.body])

    // [same section] A repeat while pending reuses the request.
    expect((await requestPasswordReset(player.email)).status).toBe(200)
    const rows = await resetRequestsOf(admin, player.email)
    expect(rows).toHaveLength(1)
    const row = rows[0]
    if (!row) throw new Error('[e2e] the request is not in the Admin list')
    expect(row).toMatchObject({ status: 'pending', playerId: player.playerId, canIssue: true })

    // [same section] Admin sees an unmatched address too, and it is no account.
    expect(await resetRequestsOf(admin, unknown)).toMatchObject([
      { status: 'pending', playerId: null, canIssue: false },
    ])

    // [same section] No link before Admin has verified ownership.
    const unverified = await admin.send('POST', `/api/password-reset-requests/${row.id}`, {
      action: 'issue',
      ownershipVerified: false,
    })
    expect(unverified.status, JSON.stringify(unverified.body)).toBe(422)
    expect(await resetRequestsOf(admin, player.email)).toMatchObject([{ status: 'pending' }])

    // [identity, Login and recovery] Admin verifies ownership and provides the link.
    const { token } = await issueLink(admin, row.id)
    expect(token).toBeTruthy()
    expect(await resetRequestsOf(admin, player.email)).toMatchObject([{ status: 'issued' }])
    // [D-2026-11-07-01] The player chooses the password: an issued link alone changes nothing.
    expect(await signInStatus(player.email, player.password)).toBe(200)

    const saved = await usePasswordLink(token, NEW_PASSWORD)
    expect(saved.status, JSON.stringify(saved.body)).toBe(200)

    // [identity, Login and recovery] Sign in with email + password: the new one, no longer the old one.
    expect(await signInStatus(player.email, player.password)).toBe(401)
    expect((await readAccount(player.email, NEW_PASSWORD)).playerId).toBe(player.playerId)
  } finally {
    await declinePending(admin, [player.email, unknown], [])
    await admin.dispose()
  }
})

test('REG-46 a password reset link works once, and a replaced link never', async () => {
  const player = await registerPlayer('single-use')
  const admin = await asAdmin()
  try {
    await requestPasswordReset(player.email)
    const row = (await resetRequestsOf(admin, player.email))[0]
    if (!row) throw new Error('[e2e] the request is not in the Admin list')
    const replaced = await issueLink(admin, row.id)
    const link = await issueLink(admin, row.id)
    expect(link.token).not.toBe(replaced.token)

    // [player-management, Reviewed password recovery] ROTRA rejects replaced links.
    const old = await usePasswordLink(replaced.token, REFUSED_PASSWORD)
    expect(old.status, JSON.stringify(old.body)).toBe(403)
    expect(old.body.error?.fields?.link).toBeTruthy()

    const first = await usePasswordLink(link.token, NEW_PASSWORD)
    expect(first.status, JSON.stringify(first.body)).toBe(200)

    // [identity, Login and recovery; D-2026-11-07-01] A single-use link: the second use is refused.
    const second = await usePasswordLink(link.token, REFUSED_PASSWORD)
    expect(second.status, JSON.stringify(second.body)).toBe(403)
    expect(second.body.error?.fields?.link).toBeTruthy()

    // [identity, Login and recovery] Single use: the refused uses changed nothing, and the password from
    // the first use is the one that signs in.
    expect(await signInStatus(player.email, REFUSED_PASSWORD)).toBe(401)
    expect(await signInStatus(player.email, NEW_PASSWORD)).toBe(200)
  } finally {
    await declinePending(admin, [player.email], [])
    await admin.dispose()
  }
})

test('REG-47 contact change approved: the new email is on the account and signs in, the old one does not', async () => {
  const player = await claimPlayer('approved')
  const newEmail = freshEmail('approved-new')
  const admin = await asAdmin()
  const client = await signInPlayer(player.email, player.password)
  try {
    const sent = await sendEmailChange(client, newEmail)
    expect(sent.status, JSON.stringify(sent.body)).toBe(201)

    // [contact-change flow, step 2] The login identity stays until the request is reviewed.
    expect(await ownContactRequest(client)).toMatchObject({
      id: sent.body.request.id,
      field: 'email',
      originalValue: player.email,
      proposedValue: newEmail,
      status: 'pending',
    })
    const before = await readAccount(player.email, player.password)
    expect(before.email).toBe(player.email)
    expect(await signInStatus(newEmail, player.password)).toBe(401)

    // [player-management] The owner reviews the request in Admin.
    const waiting = await contactRequestsOf(admin, player.playerId)
    expect(waiting).toMatchObject([
      {
        requestId: sent.body.request.id,
        field: 'email',
        fromValue: player.email,
        toValue: newEmail,
        status: 'pending',
      },
    ])

    // [business open-decisions, #575] Approve reviews, then applies.
    const { request } = await admin.post<{ request: AdminContactRequest }>(
      `/api/contact-change-requests/${sent.body.request.id}/approve`,
    )
    expect(request.status).toBe('applied')
    expect(await ownContactRequest(client)).toMatchObject({ status: 'applied' })

    // [identity, Login and recovery] Email is the only login: the new one signs in to the same account.
    expect(await signInStatus(player.email, player.password)).toBe(401)
    const after = await readAccount(newEmail, player.password)
    expect(after).toMatchObject({ playerId: player.playerId, email: newEmail, phone: before.phone })
    // [player-management] The RTR ID stays the same.
    expect(waiting[0]?.player.rtrId).toBeTruthy()
    expect(request.player.rtrId).toBe(waiting[0]?.player.rtrId)
  } finally {
    await declinePending(admin, [], [player.playerId])
    await client.dispose()
    await admin.dispose()
  }
})

/** [identity, Registration sources; D-2026-11-09-06] Until the email is confirmed, the request is refused. */
test('REG-47b contact change before the email is confirmed is refused [known bug: Go has no email confirmation]', async () => {
  const player = await registerPlayer('unconfirmed')
  const admin = await asAdmin()
  const client = await signInPlayer(player.email, player.password)
  try {
    await knownDefect(
      {
        id: 'REG-47b',
        bug: 'Go accepts a contact change from an account whose email is not confirmed',
        match: /contact change with an unconfirmed email was accepted \(201\)/,
      },
      async () => {
        const sent = await sendEmailChange(client, freshEmail('unconfirmed-new'))
        if (sent.status === 201)
          throw new Error('contact change with an unconfirmed email was accepted (201)')
        expect(sent.status, JSON.stringify(sent.body)).toBeGreaterThanOrEqual(400)
        expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(500)
        expect(JSON.stringify(sent.body)).toContain('Confirm your email first.')
        expect(await contactRequestsOf(admin, player.playerId)).toHaveLength(0)
      },
    )
  } finally {
    await declinePending(admin, [], [player.playerId])
    await client.dispose()
    await admin.dispose()
  }
})

test('REG-48 contact change declined: the account and its sign-in stay as they were', async () => {
  const player = await claimPlayer('declined')
  const newEmail = freshEmail('declined-new')
  const admin = await asAdmin()
  const client = await signInPlayer(player.email, player.password)
  try {
    const before = await readAccount(player.email, player.password)
    const sent = await sendEmailChange(client, newEmail)
    expect(sent.status, JSON.stringify(sent.body)).toBe(201)

    const { request } = await admin.post<{ request: AdminContactRequest }>(
      `/api/contact-change-requests/${sent.body.request.id}/decline`,
    )
    // [product-terms, Contact-change request] A declined request is `rejected`.
    expect(request.status).toBe('rejected')
    expect(await ownContactRequest(client)).toMatchObject({ status: 'rejected' })

    // [contact-change flow, step 4] Applied only after approval: the whole account reads as before.
    expect(await readAccount(player.email, player.password)).toEqual(before)
    expect(await signInStatus(newEmail, player.password)).toBe(401)
  } finally {
    await declinePending(admin, [], [player.playerId])
    await client.dispose()
    await admin.dispose()
  }
})

test("REG-49 a Player's session cannot read or act on the Admin review routes", async () => {
  const player = await claimPlayer('not-admin')
  const newEmail = freshEmail('not-admin-new')
  const admin = await asAdmin()
  const client = await signInPlayer(player.email, player.password)
  // The Player app serves no Admin route (404); the Admin app refuses anyone who is not an Admin.
  const callers: { name: string; client: AppClient; refusals: number[] }[] = [
    { name: 'Player app', client, refusals: [404] },
  ]
  try {
    callers.push(
      {
        name: 'Admin app, Player cookies',
        client: await adminAppWithPlayerCookies(client),
        refusals: [401, 403],
      },
      {
        name: 'Admin app, Player pass',
        client: await adminAppWithPlayerPass(client),
        refusals: [401, 403],
      },
    )
    // One real pending request of each kind, so a refusal is never just an unknown id.
    await requestPasswordReset(player.email)
    const reset = (await resetRequestsOf(admin, player.email))[0]
    const sent = await sendEmailChange(client, newEmail)
    expect(sent.status, JSON.stringify(sent.body)).toBe(201)
    if (!reset) throw new Error('[e2e] the request is not in the Admin list')
    const resetPath = `/api/password-reset-requests/${reset.id}`
    const contactPath = `/api/contact-change-requests/${sent.body.request.id}`
    const before = await admin.get<{ request: AdminContactRequest }>(contactPath)
    expect(before.request.toValue).toBe(newEmail)

    const calls: ['GET' | 'POST', string, unknown?][] = [
      ['GET', '/api/password-reset-requests'],
      ['POST', resetPath, { action: 'issue', ownershipVerified: true }],
      ['POST', resetPath, { action: 'decline' }],
      ['GET', '/api/contact-change-requests'],
      ['GET', contactPath],
      ['POST', `${contactPath}/approve`, {}],
      ['POST', `${contactPath}/decline`, {}],
      ['POST', `${contactPath}/check`, {}],
      ['POST', `${contactPath}/retry`, {}],
      [
        'POST',
        '/api/contact-change-requests',
        {
          commandId: randomUUID(),
          playerId: player.playerId,
          field: 'email',
          value: freshEmail('not-admin-direct'),
          reason: 'E2E',
        },
      ],
    ]
    // [player-management, Reviewed password recovery] Admin alone sees and decides reset requests.
    // [identity; player-management] Players cannot change their email themselves: the owner approves it.
    for (const caller of callers)
      for (const [method, path, body] of calls) {
        const reply = await caller.client.send(method, path, body)
        const where = `${caller.name}: ${method} ${path} -> ${reply.status}`
        expect(caller.refusals, where).toContain(reply.status)
        expect(JSON.stringify(reply.body), where).not.toContain(player.email)
        expect(JSON.stringify(reply.body), where).not.toContain(newEmail)
      }

    // [player-management; contact-change flow, steps 2 and 4] Nothing moved without Admin: both requests
    // still wait, exactly as Admin read them, and the login is the same.
    expect(await resetRequestsOf(admin, player.email)).toEqual([reset])
    expect(await admin.get(contactPath)).toEqual(before)
    expect(await contactRequestsOf(admin, player.playerId)).toHaveLength(1)
    expect((await readAccount(player.email, player.password)).email).toBe(player.email)
  } finally {
    await declinePending(admin, [player.email], [player.playerId])
    for (const caller of callers) await caller.client.dispose()
    await admin.dispose()
  }
})
