import type { ApiReply, AppClient } from '../../src/api/client.ts'
import { type NewClub, signInClub, unique } from '../../src/api/clubs.ts'
import { errorOf, prepareSession, sessionDone } from '../../src/api/licenses.ts'
import { newPlayer, visitor } from '../../src/api/registration.ts'
import {
  addNewPlayer,
  addOwnClub,
  addTrustedHost,
  type Edit,
  freshEmail,
  freshName,
  move,
  openLink,
  prepareWith,
  readDetails,
  readProfile,
  readSlots,
  registerPlayer,
  said,
  savedPlayer,
  savedPlayers,
  saveRegistered,
  sendClaim,
  sendClubNickname,
  sendDelete,
  sendDetailsRead,
  sendEdit,
  sendRegistrationLink,
  sendRename,
  trustedHostIds,
} from '../../src/api/saved-player-edits.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { readClock, resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { finishRunningSessions } from '../../src/sim/engine.ts'

/**
 * What a Queue Master does to a player already in the club's saved players:
 * - REG-73 edits a guest's or an unclaimed player's name, nickname and level;
 * - REG-74 adds an email to a guest, and moves a guest into the saved player who has that email;
 * - REG-75 gives a registered player a club nickname;
 * - REG-76 issues a registration link;
 * - REG-77 deletes a saved player;
 * - REG-78 deletes or moves a trusted host.
 *
 * Sources, named at each expectation:
 * - [guests] docs/business_logic/product/queue/modules/players/README.md, Guests and incomplete profiles
 * - [identity states], [trusted hosts] the same file, the sections of those names
 * - [players-roster] docs/screens/product/modules/queue/players-roster.md
 * - D- ids: docs/mvp/decisions
 *
 * Every test adds its own clubs and registers its own players; they stay, with no running session.
 */
const MINUTE = 60_000

let clients: AppClient[] = []
/** A club whose session runs in this test, so that it can be finished after a failure. */
let playing: NewClub | undefined
let ended = false
const using = async (client: Promise<AppClient>) => {
  const made = await client
  clients.push(made)
  // A test that timed out keeps running for a moment: it gets no client to go on with.
  if (ended) await made.dispose()
  return made
}

/** A club of the test's own, and its Queue Master signed in. */
async function ownClub(label: string) {
  const admin = await using(asAdmin())
  const club = await addOwnClub(admin, label)
  return { club, queue: await using(signInClub(club)) }
}
const registered = async (label: string) => registerPlayer(await using(visitor()), label)

test.beforeEach(() => {
  test.setTimeout(5 * MINUTE)
  ended = false
  playing = undefined
})

// Here, not in the tests: Playwright runs the hooks after a timeout too, but leaves a test's `finally` behind.
test.afterEach(async () => {
  ended = true
  try {
    for (const client of clients) await client.dispose()
    clients = []
    if (playing) await finishWithin(MINUTE, playing)
  } finally {
    await resetClock()
  }
})
// Again with its own time limit, in case the hook above ran out of time.
test.afterAll(async () => {
  await resetClock()
})

/** Leaves no session of the club running, but never holds up the clock reset for longer than `ms`. */
async function finishWithin(ms: number, club: NewClub) {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('the running session was not finished')), ms)
  })
  const finish = async () => {
    const client = await signInClub(club)
    try {
      await finishRunningSessions(new QueueMasterApi(client))
    } finally {
      await client.dispose()
    }
  }
  try {
    await Promise.race([finish(), late])
  } finally {
    clearTimeout(timer)
  }
}

function expectRefused(what: string, reply: ApiReply, status: number, code: string) {
  expect(reply.status, `${what}: ${said(reply)}`).toBe(status)
  expect(errorOf(reply)?.code, what).toBe(code)
}
function expectOk(what: string, reply: ApiReply) {
  expect(reply.status, `${what}: ${said(reply)}`).toBe(200)
}

test('REG-73 the club edits name, nickname and level of its guest and unclaimed players, never of a registered one', async () => {
  const { queue } = await ownClub('edits')
  const email = freshEmail()
  const own = [
    { what: 'guest', id: await addNewPlayer(queue, { name: freshName('Guest') }), email: '' },
    {
      what: 'unclaimed',
      id: await addNewPlayer(queue, { name: freshName('Unclaimed'), email }),
      email,
    },
  ] as const

  // [guests, Club edits before inviting] For its own guests and unclaimed players the Queue Master can
  // set name, nickname and level for this club.
  for (const player of own) {
    const edit: Edit = {
      fullName: freshName('Edited'),
      nickname: `Nick ${unique()}`,
      level: 'advanced_low',
      email: player.email,
    }
    const shown = { fullName: edit.fullName, nickname: edit.nickname, identity: player.what }
    expectOk(`${player.what}, Edit details`, await sendEdit(queue, player.id, edit))
    // The level on the list is REG-73b.
    expect(await savedPlayer(queue, player.id)).toMatchObject(shown)
    expect(await readDetails(queue, player.id)).toMatchObject({ ...shown, level: edit.level })

    // [guests, same rule] The name route sets the name and nickname; the level the club set is still theirs.
    const renamed = { fullName: freshName('Renamed'), nickname: `Nick ${unique()}` }
    expectOk(`${player.what}, name`, await sendRename(queue, player.id, renamed))
    expect(await savedPlayer(queue, player.id)).toMatchObject(renamed)
    expect(await readDetails(queue, player.id)).toMatchObject({ ...renamed, level: edit.level })
  }

  // [guests, same rule] Registered players own their details; the club cannot edit them.
  const player = await registered('Edits')
  const id = await saveRegistered(queue, player.playerId)
  const before = { saved: await savedPlayer(queue, id), profile: await readProfile(player) }
  expect(before.saved).toMatchObject({
    identity: 'registered',
    fullName: player.fullName,
    nickname: player.nickname,
  })
  expect(before.profile).toMatchObject({
    playerId: player.playerId,
    fullName: player.fullName,
    nickname: player.nickname,
  })
  const same = { fullName: player.fullName, nickname: player.nickname }
  const asItIs: Edit = { ...same, level: 'intermediate_mid', email: '' }
  const refusals = {
    'name, Edit details': () => sendEdit(queue, id, { ...asItIs, fullName: freshName('Not') }),
    'nickname, Edit details': () => sendEdit(queue, id, { ...asItIs, nickname: 'Not theirs' }),
    'level, Edit details': () => sendEdit(queue, id, { ...asItIs, level: 'advanced_high' }),
    'name, name route': () => sendRename(queue, id, { ...same, fullName: freshName('Not') }),
    'nickname, name route': () => sendRename(queue, id, { ...same, nickname: 'Not theirs' }),
  }
  for (const [what, edit] of Object.entries(refusals)) {
    expectRefused(what, await edit(), 403, 'forbidden')
    expect(await savedPlayer(queue, id), what).toEqual(before.saved)
    expect(await readProfile(player), what).toEqual(before.profile)
  }
})

test('REG-73b the level set in Edit details shows in Saved players [known bug: the list shows none]', async () => {
  const { queue } = await ownClub('level')
  const email = freshEmail()
  const guest = { fullName: freshName('Guest'), nickname: '', email: '' }
  const unclaimed = { fullName: freshName('Unclaimed'), nickname: '', email }
  const guestId = await addNewPlayer(queue, { name: guest.fullName })
  const unclaimedId = await addNewPlayer(queue, { name: unclaimed.fullName, email })
  expectOk('guest', await sendEdit(queue, guestId, { ...guest, level: 'advanced_low' }))
  expectOk(
    'unclaimed',
    await sendEdit(queue, unclaimedId, { ...unclaimed, level: 'beginner_high' }),
  )
  // Saved: Edit details reads both back.
  expect((await readDetails(queue, guestId)).level).toBe('advanced_low')
  expect((await readDetails(queue, unclaimedId)).level).toBe('beginner_high')

  const listed = {
    guest: (await savedPlayer(queue, guestId)).playingLevel,
    unclaimed: (await savedPlayer(queue, unclaimedId)).playingLevel,
  }
  await knownDefect(
    {
      id: 'REG-73b',
      bug: 'Saved players does not show the level the club set in Edit details',
      match: /^Saved players lists the guest at null and the unclaimed player at null$/,
    },
    async () => {
      // [players-roster, Level outside a session] The Level for this club chosen in Edit details is the
      // saved player's level and shows on their card.
      if (listed.guest !== 'advanced_low' || listed.unclaimed !== 'beginner_high')
        throw new Error(
          `Saved players lists the guest at ${listed.guest} and the unclaimed player at ${listed.unclaimed}`,
        )
    },
  )
})

test('REG-74 an email makes a guest unclaimed with an RTR ID, and the club cannot change it afterwards', async () => {
  const { queue } = await ownClub('email')
  const edit: Edit = {
    fullName: freshName('Guest'),
    nickname: `Nick ${unique()}`,
    level: 'intermediate_mid',
    email: '',
  }
  const id = await addNewPlayer(queue, { name: edit.fullName })
  // [identity states] Guest: name only, no email, no RTR ID.
  expect(await savedPlayer(queue, id)).toMatchObject({ identity: 'guest', rtrId: null })

  // [guests, A guest becomes unclaimed; D-2026-11-16-04] When the Queue Master adds an email in Edit
  // details; they get the RTR ID then.
  const email = freshEmail()
  const added = await sendEdit(queue, id, { ...edit, email })
  expectOk('add the email', added)
  expect(added.body.samePerson).toBeNull()
  const saved = await savedPlayer(queue, id)
  expect(saved).toMatchObject({ identity: 'unclaimed', fullName: edit.fullName })
  expect(saved.rtrId).toEqual(expect.any(String))
  expect(saved.rtrId).not.toBe('')
  const details = await readDetails(queue, id)
  expect(details).toMatchObject({ identity: 'unclaimed', profile: { email } })

  // [guests; D-2026-11-16-04] A club can't change an email once it is saved. Whether the save is refused or
  // accepted without the email is not written down, so either will do, but not a crash, which would also
  // leave everything as it was.
  const changed = await sendEdit(queue, id, { ...edit, email: freshEmail() })
  expect(changed.status, `another email: ${said(changed)}`).toBeLessThan(500)
  expect(await readDetails(queue, id)).toEqual(details)
  expect(await savedPlayer(queue, id)).toEqual(saved)
})

/** [guests, A guest becomes unclaimed; players-roster, Saving an email] */
test("REG-74b another saved player's email asks Same person; Move gives them the guest's slot and removes the guest", async () => {
  const { queue } = await ownClub('same person')
  const email = freshEmail()
  const name = freshName('Known')
  const targetId = await addNewPlayer(queue, { name, email })
  const guest: Edit = {
    fullName: freshName('Guest'),
    nickname: '',
    level: 'intermediate_mid',
    email: '',
  }
  const guestId = await addNewPlayer(queue, { name: guest.fullName })
  const otherId = await addNewPlayer(queue, { name: freshName('Other') })
  const sessionId = await prepareWith(new QueueMasterApi(queue), 'REG-74b', [guestId, otherId])
  const before = await readSlots(queue, sessionId)
  const slot = before.find((s) => s.clubPlayerId === guestId)
  const otherSlot = before.find((s) => s.clubPlayerId === otherId)
  expect(before).toHaveLength(2)
  expect(slot).toBeDefined()
  expect(otherSlot).toBeDefined()

  // The Queue Master is asked "Same person as NAME?"; until they move it, the guest stays a guest.
  const asked = await sendEdit(queue, guestId, { ...guest, email })
  expectOk('the email of another saved player', asked)
  expect(asked.body.samePerson).toEqual({ clubPlayerId: targetId, name })
  expect((await savedPlayer(queue, guestId)).identity).toBe('guest')
  expect((await readDetails(queue, guestId)).identity).toBe('guest')
  expect(await readSlots(queue, sessionId)).toEqual(before)
  const target = await savedPlayer(queue, targetId)

  // Move to NAME moves the guest's slots into that player's record and removes the guest.
  await move(queue, guestId, targetId, email)
  const after = await readSlots(queue, sessionId)
  expect(after).toHaveLength(2)
  expect(after.find((s) => s.id === slot?.id)).toMatchObject({
    clubPlayerId: targetId,
    nameSnapshot: name,
  })
  expect(after.find((s) => s.id === otherSlot?.id)).toEqual(otherSlot)
  expect((await savedPlayers(queue)).map((p) => p.id).sort()).toEqual([targetId, otherId].sort())
  expectRefused('the guest', await sendDetailsRead(queue, guestId), 404, 'not_found')
  expect(await savedPlayer(queue, targetId)).toMatchObject({
    fullName: name,
    identity: 'unclaimed',
    rtrId: target.rtrId,
  })
})

/** [guests, Club nickname; D-2026-11-18-03] */
test("REG-75 a club nickname is a registered player's, on the Queue Master's reads of that club only", async () => {
  const { queue } = await ownClub('nickname')
  const { queue: elsewhere } = await ownClub('elsewhere')
  const player = await registered('Nickname')
  const id = await saveRegistered(queue, player.playerId)

  // Only a registered player has one: guests and unclaimed players keep the nickname in Edit details.
  const others = [
    await addNewPlayer(queue, { name: freshName('Guest'), nickname: 'Guest nick' }),
    await addNewPlayer(queue, {
      name: freshName('Unclaimed'),
      nickname: 'Unclaimed nick',
      email: freshEmail(),
    }),
  ]
  for (const other of others) {
    const before = await savedPlayer(queue, other)
    expect(before).toMatchObject({ clubNickname: null, nickname: expect.any(String) })
    const refused = await sendClubNickname(queue, other, `Club ${unique()}`)
    expectRefused(before.identity, refused, 403, 'forbidden')
    expect(await savedPlayer(queue, other)).toEqual(before)
  }

  const api = new QueueMasterApi(queue)
  const sessionId = await prepareWith(api, 'REG-75', [id])
  const clubNickname = `Club ${unique()}`
  expectOk('Save nickname', await sendClubNickname(queue, id, clubNickname))

  // Shown in Saved players and on the Queue Master's roster, next to the account's own nickname.
  expect(await savedPlayer(queue, id)).toMatchObject({ clubNickname, nickname: player.nickname })
  expect(await readSlots(queue, sessionId)).toMatchObject([
    { clubPlayerId: id, clubNickname, nicknameSnapshot: player.nickname },
  ])

  // It never changes their ROTRA account.
  const profile = await readProfile(player)
  expect(profile).toMatchObject({ playerId: player.playerId, nickname: player.nickname })
  expect(JSON.stringify(profile)).not.toContain(clubNickname)

  // The session page: what every visitor reads, and what it adds for a signed-in Player (the only one of
  // the two that names people in full).
  const slug = (await api.readSession(sessionId)).session.publicSlug
  const page = await player.client.get<{ participantCount: number }>(`/api/public-sessions/${slug}`)
  expect(page.participantCount).toBe(1)
  expect(JSON.stringify(page)).not.toContain(clubNickname)
  const signedIn = await player.client.get<{ participants: object[] }>(
    `/api/public-sessions/${slug}/access`,
  )
  expect(signedIn.participants).toMatchObject([
    { name: player.fullName, nickname: player.nickname },
  ])
  expect(JSON.stringify(signedIn)).not.toContain(clubNickname)

  // Another club never sees it.
  const elsewhereId = await saveRegistered(elsewhere, player.playerId)
  const theirs = await savedPlayers(elsewhere)
  expect(theirs).toMatchObject([
    { id: elsewhereId, playerId: player.playerId, nickname: player.nickname, clubNickname: null },
  ])
  expect(JSON.stringify(theirs)).not.toContain(clubNickname)

  // Saving it empty removes it.
  expectOk('Save it empty', await sendClubNickname(queue, id, ''))
  expect(await savedPlayer(queue, id)).toMatchObject({
    clubNickname: null,
    nickname: player.nickname,
  })
  expect(await readSlots(queue, sessionId)).toMatchObject([
    { clubPlayerId: id, clubNickname: null, nicknameSnapshot: player.nickname },
  ])
})

/** [guests, Who issues registration links, and a guest's invite link; D-2026-11-18-07] */
test("REG-76 a registration link: a new one cancels the earlier one, and a guest's claims that guest's record", async () => {
  const { queue } = await ownClub('link')
  const guestId = await addNewPlayer(queue, { name: freshName('Guest') })
  const unclaimedId = await addNewPlayer(queue, {
    name: freshName('Unclaimed'),
    email: freshEmail(),
  })
  const sessionId = await prepareWith(new QueueMasterApi(queue), 'REG-76', [guestId])
  const slots = await readSlots(queue, sessionId)
  expect(slots).toMatchObject([{ clubPlayerId: guestId }])
  const before = await savedPlayers(queue)
  const person = newPlayer('Claims')

  const issue = async (id: string) => {
    const reply = await sendRegistrationLink(queue, id)
    expectOk('Invite', reply)
    return reply.body.token
  }
  // For a guest and an unclaimed player alike: the link opens, until a new one cancels it.
  const current: Record<string, string> = {}
  for (const id of [guestId, unclaimedId]) {
    const first = await issue(id)
    expect((await openLink(first)).body.link?.status).toBe('valid')
    const second = await issue(id)
    expectRefused('open the earlier link', await openLink(first), 404, 'not_found')
    const used = await sendClaim(first, person)
    expectRefused('use the earlier link', used, 403, 'forbidden')
    // Refused for the link itself, not for anything the person typed.
    expect(Object.keys(errorOf(used)?.fields ?? {})).toEqual(['link'])
    expect((await openLink(second)).body.link?.status).toBe('valid')
    current[id] = second
  }
  // The refused registrations claimed nothing.
  expect(await savedPlayers(queue)).toEqual(before)

  // Registering through the guest's link claims that record: no second one, and the slot stays theirs.
  const claimed = await sendClaim(current[guestId] ?? '', person)
  expectOk('register through the link', claimed)
  const after = await savedPlayers(queue)
  expect(after.map((p) => p.id).sort()).toEqual(before.map((p) => p.id).sort())
  expect(after.filter((p) => p.playerId === claimed.body.playerId)).toMatchObject([
    { id: guestId, identity: 'registered', fullName: person.fullName },
  ])
  expect(after.find((p) => p.id === unclaimedId)).toEqual(before.find((p) => p.id === unclaimedId))
  expect((await readSlots(queue, sessionId)).map((s) => [s.id, s.clubPlayerId])).toEqual(
    slots.map((s) => [s.id, guestId]),
  )

  // The link is for a guest or an unclaimed player: a registered one gets none.
  const registeredNow = await savedPlayer(queue, guestId)
  const refused = await sendRegistrationLink(queue, guestId)
  expectRefused('a registered player', refused, 409, 'conflict')
  expect(refused.body.token).toBeUndefined()
  expect(await savedPlayer(queue, guestId)).toEqual(registeredNow)
})

/** [guests, Deleting a saved player] */
test('REG-77 Delete removes a saved player from this club only and releases their slot; adding them again restores the record', async () => {
  const { queue } = await ownClub('delete')
  const { queue: elsewhere } = await ownClub('keeps')
  const player = await registered('Deleted')
  const id = await saveRegistered(queue, player.playerId)
  const guestId = await addNewPlayer(queue, { name: freshName('Guest') })
  const staysId = await addNewPlayer(queue, { name: freshName('Stays') })
  const elsewhereId = await saveRegistered(elsewhere, player.playerId)
  const api = new QueueMasterApi(queue)
  const sessionId = await prepareWith(api, 'REG-77', [id, guestId, staysId])
  const slots = await readSlots(queue, sessionId)
  expect(slots.map((s) => s.clubPlayerId).sort()).toEqual([id, guestId, staysId].sort())
  const before = {
    elsewhere: await savedPlayer(elsewhere, elsewhereId),
    profile: await readProfile(player),
    stays: await savedPlayer(queue, staysId),
  }
  expect(before.elsewhere).toMatchObject({ playerId: player.playerId, identity: 'registered' })
  expect(before.profile.playerId).toBe(player.playerId)

  // Any saved player can be deleted, a guest or a registered one. The guest's details could be read.
  // [players-roster, Edit details] Registered players have no Edit details (403), so for them only 404 says
  // that the record is gone.
  expect((await readDetails(queue, guestId)).clubPlayerId).toBe(guestId)
  expect((await sendDetailsRead(queue, id)).status).toBe(403)
  for (const deleted of [guestId, id]) {
    expectOk('Delete player', await sendDelete(queue, deleted))
    expectRefused('its details', await sendDetailsRead(queue, deleted), 404, 'not_found')
  }
  expect(await savedPlayers(queue)).toEqual([before.stays])
  // In prepared and upcoming sessions their roster slot is released.
  expect(await readSlots(queue, sessionId)).toEqual(slots.filter((s) => s.clubPlayerId === staysId))
  // From this club only; their ROTRA profile is untouched.
  expect(await savedPlayer(elsewhere, elsewhereId)).toEqual(before.elsewhere)
  expect(await readProfile(player)).toEqual(before.profile)

  // Adding a deleted linked player again (Player Information) restores the same saved player.
  expect(await saveRegistered(queue, player.playerId)).toBe(id)
  expect((await savedPlayers(queue)).map((p) => p.id).sort()).toEqual([id, staysId].sort())
  expect(await savedPlayer(queue, id)).toMatchObject({
    playerId: player.playerId,
    identity: 'registered',
  })
})

test('REG-77b a player on court cannot be deleted', async () => {
  const { club, queue } = await ownClub('on court')
  playing = club
  const api = new QueueMasterApi(queue)
  const startAt = Math.ceil((await readClock('go')).nowMs / MINUTE) * MINUTE + 10 * MINUTE
  const sessionId = await prepareSession(api, 'REG-77b', startAt, startAt + 60 * MINUTE)
  await setClock(startAt)
  await api.startSession(sessionId)
  await api.setCourtFillMode(sessionId, 'auto')
  const roster = await api.readRoster(sessionId)
  const [a, b, c, d] = roster.map((p) => p.id) as [string, string, string, string]
  const { autoPlaced } = await api.transferDrafts(sessionId, await api.readQueue(sessionId), [
    { format: 'doubles', teamA: [a, b], teamB: [c, d], mode: 'fewest' },
  ])
  const matchId = autoPlaced[0]?.id ?? ''
  const playerId = roster[0]?.clubPlayerId ?? ''
  const saved = await savedPlayers(queue)
  expect(saved.map((p) => p.id)).toContain(playerId)

  // [guests, Deleting a saved player] A player on court or playing cannot be deleted until that match is
  // finished or substituted.
  const expectKept = async (state: 'on_court' | 'active') => {
    const inMatch = async () => {
      const match = (await api.readQueue(sessionId)).matches.find((m) => m.id === matchId)
      // The two players of a team come back in either order.
      return { state: match?.state, a: match?.teamA.sort(), b: match?.teamB.sort() }
    }
    expect(await inMatch()).toEqual({ state, a: [a, b].sort(), b: [c, d].sort() })
    const slots = await readSlots(queue, sessionId)
    expectRefused(state, await sendDelete(queue, playerId), 409, 'conflict')
    expect(await savedPlayers(queue)).toEqual(saved)
    expect(await readSlots(queue, sessionId)).toEqual(slots)
    expect(await inMatch()).toEqual({ state, a: [a, b].sort(), b: [c, d].sort() })
  }
  await expectKept('on_court')
  expectOk('Start match', await api.sendStart(sessionId, matchId))
  await expectKept('active')

  await api.result(sessionId, matchId, 'A')
  expect(await sessionDone(api, sessionId)).toMatchObject({ state: 'done' })
})

test('REG-78 a trusted host who is deleted, or moved into another saved player, drops off the trusted-host list', async () => {
  const { queue } = await ownClub('hosts')
  const email = freshEmail()
  const deletedId = await addNewPlayer(queue, { name: freshName('Deleted') })
  const movedId = await addNewPlayer(queue, { name: freshName('Moved') })
  const staysId = await addNewPlayer(queue, { name: freshName('Stays') })
  const targetId = await addNewPlayer(queue, { name: freshName('Target'), email })
  for (const id of [deletedId, movedId, staysId]) await addTrustedHost(queue, id)
  expect((await trustedHostIds(queue)).sort()).toEqual([deletedId, movedId, staysId].sort())

  // [trusted hosts] A saved player the club deletes, or moves into another saved player (Same person),
  // drops off the list.
  expectOk('Delete player', await sendDelete(queue, deletedId))
  expect((await trustedHostIds(queue)).sort()).toEqual([movedId, staysId].sort())
  await move(queue, movedId, targetId, email)
  const hosts = await trustedHostIds(queue)
  expect(hosts).not.toContain(movedId)
  expect(hosts).toContain(staysId)
})
