import { randomUUID } from 'node:crypto'
import type { ApiReply, AppClient } from '../../src/api/client.ts'
import { anonymous } from '../../src/api/client.ts'
import {
  activateFreeLicense,
  addClub,
  adminClub,
  adminClubs,
  approveName,
  clubIdentities,
  clubSignInStatus,
  everywhere,
  freeShortUsername,
  type NewClub,
  namesShown,
  newClub,
  onAdminApp,
  ownClub,
  playerClubPage,
  type Refusal,
  requestName,
  sendClub,
  signInClub,
  unique,
} from '../../src/api/clubs.ts'
import { asAdmin, asPlayer, asQueueMaster } from '../../src/api/sign-in.ts'
import { readClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'
import { CLUB } from '../../src/seed/config.ts'

/**
 * The platform owner adds a club in Admin, and the club's identity is managed:
 * - REG-56 the club added, and its fixed founding address and city;
 * - REG-57 a new club has no license;
 * - REG-58 duplicates, the username rules and the initial password;
 * - REG-59 the name change request;
 * - REG-60 only the platform owner uses the Admin club routes.
 *
 * Sources, named at each expectation:
 * - [clubs-licenses] docs/business_logic/product/admin/modules/clubs-licenses/README.md
 * - [A-CLUBS], [A-ADD-CLUB], [A-CLUB-DETAIL] docs/screens/product/modules/admin/clubs-licenses.md
 * - [Q-ACCESS], [Q-VENUES], [Q-CLUB] docs/screens/product/modules/queue/access-home.md
 * - [state-matrix] docs/screens/product/state-matrix.md, Club entitlement
 *
 * Every club is made here and stays (ROTRA has no club delete), with no running session. Except for
 * REG-56's price they are Free, so no payment is recorded. Whether names that differ only in case or
 * spaces are duplicates is not decided (#245) and not tested.
 */
const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`

/** Refused for what was sent: 422 `invalid`, so neither a duplicate (409) nor a crash (500). */
function expectInvalid(reply: ApiReply<unknown>) {
  expect(reply.status, shown(reply)).toBe(422)
  expect((reply.body as Refusal).error.code).toBe('invalid')
}

/** No club has this name or this username, in the Admin list or among the taken identities. */
async function expectNoClub(admin: AppClient, values: Pick<NewClub, 'name' | 'username'>) {
  const username = values.username.trim().toLowerCase()
  const clubs = await adminClubs(admin)
  expect(clubs.length).toBeGreaterThan(0)
  expect(clubs.filter((c) => c.name === values.name || c.username === username)).toEqual([])
  const taken = await clubIdentities(admin)
  expect(taken.names).not.toContain(values.name)
  expect(taken.usernames).not.toContain(username)
}

test('REG-56 a club added in Admin shows in the list and detail, and its login signs in to Queue', async () => {
  const admin = await asAdmin()
  try {
    const values = newClub('added', {
      price: { pricing: 'paid', monthly: 120_000, yearly: 1_200_000 },
    })
    await expectNoClub(admin, values)
    const created = await sendClub(admin, values)
    expect(created.status, shown(created)).toBe(201)
    const { clubId } = created.body

    // [clubs-licenses, Adding a club] Name, founding address and city, username and price.
    // [A-CLUBS; A-CLUB-DETAIL] The directory and the detail show them.
    const details = {
      id: clubId,
      name: values.name,
      username: values.username,
      foundingAddress: values.foundingAddress,
      // [A-ADD-CLUB, City; club-page.md, Hero card] The city and its RTR city code.
      cityCode: 'PH-CEB',
      city: 'Cebu City',
      licensePricing: 'paid',
      licenseMonthly: { amountMinor: 120_000 },
      licenseYearly: { amountMinor: 1_200_000 },
      // [same section] A new club has no license.
      terms: [],
    }
    const detail = await adminClub(admin, clubId)
    expect(detail).toMatchObject(details)
    const listed = (await adminClubs(admin)).filter((club) => club.username === values.username)
    expect(listed).toEqual([detail])
    // [same section] ROTRA never shows the password again after the club is created.
    expect(JSON.stringify([created.body, detail])).not.toContain(values.password)

    // [clubs-licenses, Adding a club] The username is the club's sign-in name for the Queue app.
    const queue = await signInClub(values)
    try {
      const { account } = await queue.get<{ account: { id: string; name: string } }>(
        '/api/auth/session',
      )
      expect(account).toMatchObject({ id: clubId, name: values.name })
    } finally {
      await queue.dispose()
    }
    expect(await clubSignInStatus(values.username, `${values.password}x`)).toBe(401)
  } finally {
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club] Founding address and city: fixed once saved. */
test('REG-56b no Admin or Queue edit of a club changes its founding address or city', async () => {
  const admin = await asAdmin()
  const visitor = await anonymous('player')
  let queue: AppClient | undefined
  try {
    const { clubId, values } = await addClub(admin, 'fixed')
    // A real other city, so an edit that saved these fields would show.
    const other = await addClub(admin, 'elsewhere', { cityCode: 'PH-MNL' })
    const elsewhere = await adminClub(admin, other.clubId)
    const moved = {
      foundingAddress: elsewhere.foundingAddress,
      foundingLocationCodeId: elsewhere.foundingLocationCodeId,
      city: elsewhere.city,
      cityCode: elsewhere.cityCode,
    }
    // Licensed first: without a license the club may not read its club settings (REG-57b).
    await activateFreeLicense(admin, clubId)
    const qm = await signInClub(values)
    queue = qm

    const founding = async () => {
      const detail = await adminClub(admin, clubId)
      const own = await ownClub(qm)
      return {
        admin: [
          detail.foundingAddress,
          detail.foundingLocationCodeId,
          detail.city,
          detail.cityCode,
        ],
        queue: [own.foundingAddress, own.city, own.cityCode],
        player: (await playerClubPage(visitor, clubId)).city,
      }
    }
    const before = await founding()
    expect(before.queue).toEqual([values.foundingAddress, 'Cebu City', CLUB.cityCode])
    expect(before.admin).not.toContain(moved.foundingLocationCodeId)
    expect(before.player).not.toBe(moved.city)

    const newName = `Reg K moved ${unique()}`
    let requestId = ''
    // Each edit is one that saves (so the fields were ignored), except the one marked refused.
    const edits: [string, () => Promise<unknown>][] = [
      ['Admin license renewal', () => activateFreeLicense(admin, clubId, moved)],
      [
        'Admin edit with only the founding fields (refused)',
        async () => expectInvalid(await admin.send('PATCH', `/api/clubs/${clubId}`, moved)),
      ],
      [
        'Admin price',
        async () =>
          admin.patch(`/api/clubs/${clubId}/price`, {
            ...moved,
            sourceCommandId: randomUUID(),
            expectedRevision: (await adminClub(admin, clubId)).revision,
            price: { pricing: 'free' },
          }),
      ],
      [
        'Admin Add club, the same command again',
        async () => {
          const again = await admin.post<{ clubId: string }>('/api/clubs', { ...values, ...moved })
          expect(again.clubId).toBe(clubId)
        },
      ],
      [
        'Queue club settings',
        async () => {
          await qm.patch('/api/club', {
            ...moved,
            description: 'Edited',
            expectedRevision: (await ownClub(qm)).revision,
          })
          expect((await ownClub(qm)).description).toBe('Edited')
        },
      ],
      [
        'Queue logo removal',
        async () =>
          qm.patch('/api/club', {
            ...moved,
            logoUrl: null,
            expectedRevision: (await ownClub(qm)).revision,
          }),
      ],
      ['Queue invite code', () => qm.post('/api/club/invite', moved)],
      [
        'Queue name change request',
        async () => {
          const sent = await requestName(qm, newName, moved)
          expect(sent.status, shown(sent)).toBe(200)
          requestId = sent.body.request.id
        },
      ],
      [
        'Admin name change approval',
        async () => {
          const reply = await approveName(admin, clubId, requestId, moved)
          expect(reply.status, shown(reply)).toBe(200)
          expect((await adminClub(admin, clubId)).name).toBe(newName)
        },
      ],
    ]
    for (const [name, edit] of edits)
      await test.step(name, async () => {
        await edit()
        expect(await founding(), name).toEqual(before)
      })
  } finally {
    await queue?.dispose()
    await visitor.dispose()
    await admin.dispose()
  }
})

/**
 * [state-matrix; Q-ACCESS; Q-VENUES; Q-CLUB] What a club without a license may not read: saved players,
 * inventory, venues and the Club settings sections with a read of their own (club identity and defaults,
 * Club invite link, Trusted hosts).
 * Left out, because the license gate (Q-ACCESS) itself makes them:
 * - `GET /api/license`: whether there is a license;
 * - `GET /api/sessions`: the active session behind "You can still finish this session". Whether it must be
 *   refused to a club without a license is not decided. A new club has no past report to ask for either.
 */
const LICENSED_READS = [
  '/api/club/players',
  '/api/inventory',
  '/api/venues',
  '/api/club',
  '/api/club/invite',
  '/api/club/trusted-hosts',
]

/** [clubs-licenses, Adding a club] No license: no Queue app until the platform owner activates one. */
test('REG-57 a new club cannot add anything in Queue until its license is activated', async () => {
  const admin = await asAdmin()
  let queue: AppClient | undefined
  try {
    const { clubId, values } = await addClub(admin, 'unlicensed')
    const qm = await signInClub(values)
    queue = qm
    const { nowMs } = await readClock('go')
    const hour = 3_600_000
    const at = (hours: number) => new Date(nowMs + hours * hour).toISOString()
    const venueId = randomUUID()
    const calls: [string, object][] = [
      ['/api/venues', { id: venueId, name: 'Reg K Venue', address: '1 Test Street' }],
      [
        '/api/club/players',
        { operationId: randomUUID(), name: 'Reg K Guest', level: 'intermediate_mid' },
      ],
      [
        '/api/inventory',
        {
          id: randomUUID(),
          name: 'Reg K Shuttlecocks',
          category: 'shuttlecocks',
          unit: 'tube',
          stock: 1,
          unitCostMinor: 0,
        },
      ],
      [
        '/api/sessions',
        {
          commandId: randomUUID(),
          input: {
            title: 'Reg K Session',
            notes: '',
            venueId,
            scheduledStartAt: at(24),
            scheduledEndAt: at(26),
            sessionMode: 'fair',
            allowSingles: false,
            allowDoubles: true,
            minimumGames: 3,
            minimumIsCalculated: false,
            expectedPlayers: 8,
            playersPerCourt: 8,
            courts: [{ label: 'Court 1', startsAt: null, openUntil: null }],
            costEstimate: null,
          },
        },
      ],
    ]
    const saved = async () => {
      const { venues } = await qm.get<{ venues: unknown[] }>('/api/venues')
      const { players } = await qm.get<{ players: unknown[] }>('/api/club/players')
      const { items } = await qm.get<{ items: unknown[] }>('/api/inventory')
      const { sessions } = await qm.get<{ sessions: unknown[] }>('/api/sessions')
      return {
        venues: venues.length,
        players: players.length,
        inventory: items.length,
        sessions: sessions.length,
      }
    }

    for (const [path, body] of calls) {
      const reply = await qm.send<Refusal>('POST', path, body)
      expect(reply.status, `${path} ${shown(reply)}`).toBe(403)
      expect(reply.body.error.code, path).toBe('entitlement_required')
    }

    await activateFreeLicense(admin, clubId)
    expect((await adminClub(admin, clubId)).terms).toHaveLength(1)

    // Every read of REG-57b works now, and so does the session list (in `saved`).
    for (const path of LICENSED_READS) await qm.get(path)
    const own = await ownClub(qm)
    expect(own.name).toBe(values.name)
    expect(own.inviteCode).not.toBe('')
    expect(await qm.get('/api/club/invite')).toEqual({ inviteCode: own.inviteCode })
    expect(await qm.get('/api/club/trusted-hosts')).toEqual({ trustedHosts: [] })
    // The refused calls saved nothing, and the very same calls work now.
    expect(await saved()).toEqual({ venues: 0, players: 0, inventory: 0, sessions: 0 })
    for (const [path, body] of calls) await qm.post(path, body)
    expect(await saved()).toEqual({ venues: 1, players: 1, inventory: 1, sessions: 1 })
  } finally {
    await queue?.dispose()
    await admin.dispose()
  }
})

/**
 * [clubs-licenses, Adding a club; state-matrix; Q-ACCESS; Q-VENUES; Q-CLUB] Without a license: no saved
 * players, inventory, venues or club settings. `LICENSED_READS` says which reads are left out, and why.
 */
test('REG-57b a new club cannot read its Queue lists or club settings without a license [known bug: Go answers all six reads]', async () => {
  const admin = await asAdmin()
  let queue: AppClient | undefined
  try {
    const { values } = await addClub(admin, 'unlicensed reads')
    const qm = await signInClub(values)
    queue = qm
    await knownDefect(
      {
        id: 'REG-57b',
        bug: 'Go answers the saved players, inventory, venues and club settings without a license',
        match:
          /^Queue reads answered without a license: \/api\/club\/players, \/api\/inventory, \/api\/venues, \/api\/club, \/api\/club\/invite, \/api\/club\/trusted-hosts$/,
      },
      async () => {
        const answered: string[] = []
        for (const path of LICENSED_READS) {
          const reply = await qm.send<Refusal>('GET', path)
          if (reply.status === 200) answered.push(path)
          else {
            expect(reply.status, `${path} ${shown(reply)}`).toBe(403)
            expect(reply.body.error.code, path).toBe('entitlement_required')
          }
        }
        if (answered.length > 0)
          throw new Error(`Queue reads answered without a license: ${answered.join(', ')}`)
      },
    )
  } finally {
    await queue?.dispose()
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club; A-ADD-CLUB] Name and username are each unique among clubs. */
test('REG-58 a duplicate club name and a duplicate username are refused, and no second club exists', async () => {
  const admin = await asAdmin()
  try {
    const { clubId, values } = await addClub(admin, 'first')
    const before = await adminClub(admin, clubId)
    const password = 'rotra-e2e-local-0ther-Passw0rd'
    const sameName = newClub('same name', { name: values.name, password })
    const sameUsername = newClub('same username', { username: values.username, password })
    for (const attempt of [sameName, sameUsername]) {
      const reply = await sendClub(admin, attempt)
      expect(reply.status, shown(reply)).toBe(409)
      expect(reply.body.error.code).toBe('conflict')
    }

    const clubs = await adminClubs(admin)
    const matching = clubs.filter(
      (club) =>
        [values.name, sameUsername.name].includes(club.name) ||
        [values.username, sameName.username].includes(club.username),
    )
    expect(matching).toEqual([before])
    await expectNoClub(admin, { name: sameUsername.name, username: sameName.username })
    // The first club's login is untouched, and the refused password opens neither username.
    expect(await clubSignInStatus(values.username, password)).toBe(401)
    expect(await clubSignInStatus(sameName.username, password)).toBe(401)
    expect(await clubSignInStatus(values.username, values.password)).toBe(200)

    // Nothing of the refused clubs is kept: their own name and username are still free together.
    const next = await addClub(admin, 'next', {
      name: sameUsername.name,
      username: sameName.username,
    })
    expect(await adminClub(admin, next.clubId)).toMatchObject({
      name: sameUsername.name,
      username: sameName.username,
    })
  } finally {
    await admin.dispose()
  }
})

/**
 * [clubs-licenses, Adding a club] Username: lowercase letters and numbers, optionally separated by dots,
 * 3–30 characters. Initial password: at least 8 characters (D-2026-11-11-07).
 */
test('REG-58b usernames of 3 and 30 characters and with dots are accepted; a password of 7 characters is not', async () => {
  const admin = await asAdmin()
  try {
    const usernames = [
      await freeShortUsername(admin, 3),
      `regk${unique()}`.padEnd(30, '0'),
      `reg.k.${unique()}.1`,
    ]
    expect(usernames.map((username) => username.length).slice(0, 2)).toEqual([3, 30])
    for (const username of usernames) {
      const { clubId, values } = await addClub(admin, 'username', { username })
      expect((await adminClub(admin, clubId)).username).toBe(username)
      expect(await clubSignInStatus(username, values.password), username).toBe(200)
    }

    const short = newClub('password', { password: 'abcdef7' })
    const refused = await sendClub(admin, short)
    expectInvalid(refused)
    expect(refused.body.error.fields).toHaveProperty('password')
    await expectNoClub(admin, short)
    expect(await clubSignInStatus(short.username, short.password)).toBe(401)
    // The same club with one character more is accepted, so only the length was wrong.
    const longer = { ...short, sourceCommandId: randomUUID(), password: 'abcdefg8' }
    const accepted = await sendClub(admin, longer)
    expect(accepted.status, shown(accepted)).toBe(201)
    expect(await clubSignInStatus(longer.username, longer.password)).toBe(200)
  } finally {
    await admin.dispose()
  }
})

/** Sends one club per username; throws naming the ones that were accepted, expects the rest refused. */
async function expectUsernamesRefused(admin: AppClient, usernames: [string, string][]) {
  const accepted: string[] = []
  for (const [what, username] of usernames) {
    const values = newClub('refused username', { username })
    const reply = await sendClub(admin, values)
    if (reply.status === 201) accepted.push(what)
    else {
      expectInvalid(reply)
      await expectNoClub(admin, values)
    }
  }
  if (accepted.length > 0) throw new Error(`usernames accepted: ${accepted.join(', ')}`)
}

/** [clubs-licenses, Adding a club] Username: 3–30 characters. */
test('REG-58c a username of 2 or 31 characters is refused [known bug: Go does not check the length]', async () => {
  const admin = await asAdmin()
  try {
    const short = await freeShortUsername(admin, 2)
    const long = `regk${unique()}`.padEnd(31, '0')
    await knownDefect(
      {
        id: 'REG-58c',
        bug: 'Go adds a club whose username is under 3 or over 30 characters',
        match: /^usernames accepted: 2 characters, 31 characters$/,
      },
      () =>
        expectUsernamesRefused(admin, [
          ['2 characters', short],
          ['31 characters', long],
        ]),
    )
  } finally {
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club] Username: lowercase letters. */
test('REG-58d a username with upper case is refused [known bug: Go saves it in lower case]', async () => {
  const admin = await asAdmin()
  try {
    await knownDefect(
      {
        id: 'REG-58d',
        bug: 'Go adds a club whose username has upper case, saved in lower case',
        match: /^usernames accepted: upper case$/,
      },
      () => expectUsernamesRefused(admin, [['upper case', `RegK.${unique()}`]]),
    )
  } finally {
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club] Username: letters and numbers, optionally separated by dots. */
test('REG-58e a username with other symbols, or dots that separate nothing, is refused [known bug: Go does not check them]', async () => {
  const admin = await asAdmin()
  try {
    const id = unique()
    await knownDefect(
      {
        id: 'REG-58e',
        bug: 'Go adds a club whose username has other symbols or misplaced dots',
        match: /^usernames accepted: hyphen, underscore, space, first dot, double dot$/,
      },
      () =>
        expectUsernamesRefused(admin, [
          ['hyphen', `regk-${id}`],
          ['underscore', `regk_${id}`],
          ['space', `regk ${id}`],
          ['first dot', `.regk${id}`],
          ['double dot', `regk..${id}`],
        ]),
    )
  } finally {
    await admin.dispose()
  }
})

/**
 * [clubs-licenses, Adding a club; product-terms, Club name change] The old name shows everywhere until
 * the platform owner approves; one pending request at a time.
 */
test('REG-59 a name change shows the old name everywhere until Admin approves it, then the new one', async () => {
  const admin = await asAdmin()
  let queue: AppClient | undefined
  try {
    const { clubId, values } = await addClub(admin, 'old name')
    await activateFreeLicense(admin, clubId)
    const qm = await signInClub(values)
    queue = qm
    const newName = `Reg K new name ${unique()}`
    expect(await namesShown(admin, qm, clubId)).toEqual(everywhere(values.name))

    const sent = await requestName(qm, newName)
    expect(sent.status, shown(sent)).toBe(200)
    const requestId = sent.body.request.id
    const expectWaiting = async () => {
      expect(await namesShown(admin, qm, clubId)).toEqual(everywhere(values.name))
      expect((await ownClub(qm)).pendingNameChange).toMatchObject({ requestedName: newName })
      expect((await adminClub(admin, clubId)).pendingNameRequest).toMatchObject({
        id: requestId,
        requestedName: newName,
      })
    }
    await expectWaiting()

    const second = await requestName(qm, `Reg K second name ${unique()}`)
    expect(second.status, shown(second)).toBe(409)
    expect(second.body.error.code).toBe('conflict')
    await expectWaiting()

    const approved = await approveName(admin, clubId, requestId)
    expect(approved.status, shown(approved)).toBe(200)
    expect(await namesShown(admin, qm, clubId)).toEqual(everywhere(newName))
    expect((await ownClub(qm)).pendingNameChange).toBeNull()
    expect((await adminClub(admin, clubId)).pendingNameRequest).toBeNull()
  } finally {
    await queue?.dispose()
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club] Until it is approved, the club can cancel the request. */
test('REG-59b a cancelled name change changes nothing and can no longer be approved', async () => {
  const admin = await asAdmin()
  let queue: AppClient | undefined
  try {
    const { clubId, values } = await addClub(admin, 'kept name')
    await activateFreeLicense(admin, clubId)
    const qm = await signInClub(values)
    queue = qm
    const read = async () => ({
      names: await namesShown(admin, qm, clubId),
      admin: await adminClub(admin, clubId),
      queue: await ownClub(qm),
    })
    const before = await read()
    expect(before.names).toEqual(everywhere(values.name))

    const newName = `Reg K cancelled name ${unique()}`
    const sent = await requestName(qm, newName)
    expect(sent.status, shown(sent)).toBe(200)
    expect((await adminClub(admin, clubId)).pendingNameRequest?.requestedName).toBe(newName)

    await qm.delete('/api/club/name-change')
    expect(await read()).toEqual(before)
    // The cancelled request is closed: Admin cannot approve it any more.
    const late = await approveName(admin, clubId, sent.body.request.id)
    expect(late.status, shown(late)).toBe(409)
    expect(await read()).toEqual(before)

    // It is not pending any more either: the club can send the next request.
    const next = await requestName(qm, newName)
    expect(next.status, shown(next)).toBe(200)
    expect(next.body.request.id).not.toBe(sent.body.request.id)
    await qm.delete('/api/club/name-change')
    expect(await read()).toEqual(before)
  } finally {
    await queue?.dispose()
    await admin.dispose()
  }
})

/** [clubs-licenses, Adding a club; product-terms, Platform owner] Only the platform owner uses Admin. */
test("REG-60 a Queue Master's or Player's session cannot use the Admin club routes", async () => {
  const admin = await asAdmin()
  const clients = [admin]
  try {
    const { clubId, values } = await addClub(admin, 'guarded')
    await activateFreeLicense(admin, clubId)
    const own = await signInClub(values)
    clients.push(own)
    // A real pending request and a complete new club, so a refusal is never about what was sent.
    const newName = `Reg K guarded name ${unique()}`
    const sent = await requestName(own, newName)
    expect(sent.status, shown(sent)).toBe(200)
    const intruderClub = newClub('intruder')
    const approval = { requestId: sent.body.request.id, decision: 'approved' }
    const { revision } = await adminClub(admin, clubId)
    const calls: ['GET' | 'POST' | 'PATCH', string, unknown?][] = [
      ['GET', '/api/clubs'],
      ['GET', '/api/clubs/identity'],
      ['GET', `/api/clubs/${clubId}`],
      ['POST', '/api/clubs', intruderClub],
      ['PATCH', `/api/clubs/${clubId}`, approval],
      [
        'PATCH',
        `/api/clubs/${clubId}/price`,
        {
          sourceCommandId: randomUUID(),
          expectedRevision: revision,
          price: { pricing: 'paid', monthly: 100_000, yearly: 1_000_000 },
        },
      ],
      ['POST', `/api/clubs/${clubId}/licenses`, { sourceCommandId: randomUUID(), plan: 'Monthly' }],
    ]
    const read = async () => ({
      clubs: await adminClubs(admin),
      taken: await clubIdentities(admin),
    })
    const before = await read()

    const queueMaster = await asQueueMaster()
    const player = await asPlayer(1)
    clients.push(queueMaster, player)
    for (const [who, session] of [
      ['Queue Master', queueMaster],
      ['Player', player],
    ] as const) {
      const { cookies, pass } = await onAdminApp(session)
      clients.push(cookies, pass)
      for (const [how, intruder] of [
        ['cookies', cookies],
        ['pass', pass],
      ] as const)
        for (const [method, path, body] of calls) {
          const reply = await intruder.send(method, path, body)
          const where = `${who}'s ${how}: ${method} ${path} -> ${reply.status}`
          expect([401, 403], where).toContain(reply.status)
          expect(JSON.stringify(reply.body), where).not.toContain(values.name)
        }
    }

    expect(await read()).toEqual(before)
    await expectNoClub(admin, intruderClub)

    // The same two writes work for the platform owner.
    const approved = await admin.send('PATCH', `/api/clubs/${clubId}`, approval)
    expect(approved.status, shown(approved)).toBe(200)
    const created = await sendClub(admin, intruderClub)
    expect(created.status, shown(created)).toBe(201)
  } finally {
    for (const client of clients) await client.dispose()
  }
})
