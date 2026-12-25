import type { ApiReply, AppClient } from '../../src/api/client.ts'
import { ownClub, type Refusal, unique } from '../../src/api/clubs.ts'
import { clubLink } from '../../src/api/registration.ts'
import {
  detailPath,
  licensedClub,
  lookup,
  newEmail,
  onQueueApp,
  registerPlayer,
  savedDetails,
  savedPlayers,
  sendFound,
  sendNew,
} from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'

/**
 * A Queue Master adds people to the club's saved players (Saved players › Add player, no session) and
 * finds them with Player lookup.
 *
 * Sources, named at each expectation:
 * - [players] docs/business_logic/product/queue/modules/players/README.md
 * - [identity] docs/business_logic/product/player-information/modules/identity/README.md
 * - [product-terms] docs/product-terms.md
 * - [Q-ADD-PLAYER] docs/screens/product/modules/queue/players-roster.md
 * - D-… docs/mvp/decisions/
 *
 * A registered saved player is checked on the list only: "Registered players own their details; the club
 * cannot edit them" [players, Guests and incomplete profiles], so Go refuses the detail read (Edit details)
 * of one.
 *
 * Player lookup reads every club and answers at most 20 people, and earlier runs' clubs and players stay
 * in the database: every name, nickname and email here carries a token of its own.
 */
let clients: AppClient[] = []
const using = (client: AppClient) => {
  clients.push(client)
  return client
}
test.afterEach(async () => {
  for (const client of clients) await client.dispose()
  clients = []
})

const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`

/** A club of the test's own, licensed; answers its Queue Master's session. */
async function newQueueMaster(admin: AppClient, label: string) {
  return using((await licensedClub(admin, label)).queue)
}
const owner = async () => using(await asAdmin())

/** Registers a Player whose session is disposed with the test. */
async function newRegistered(...args: Parameters<typeof registerPlayer>) {
  const player = await registerPlayer(...args)
  using(player.client)
  return player
}

/** Adds a New player and answers their saved-player id. */
async function addNew(queue: AppClient, person: Parameters<typeof sendNew>[1]) {
  const reply = await sendNew(queue, person)
  expect(reply.status, shown(reply)).toBe(201)
  return reply.body.clubPlayerId
}

/** The one saved player with this id in the club's list. */
async function cardOf(queue: AppClient, clubPlayerId: string) {
  const cards = (await savedPlayers(queue)).filter((card) => card.id === clubPlayerId)
  expect(cards).toHaveLength(1)
  return cards[0] as (typeof cards)[number]
}

function expectRefused(reply: ApiReply<unknown>, status: number, code: string) {
  expect(reply.status, shown(reply)).toBe(status)
  expect((reply.body as Refusal).error.code).toBe(code)
}

test('REG-67 a new player with a name only is saved as a guest; with an email, as unclaimed with an RTR ID', async () => {
  const queue = await newQueueMaster(await owner(), 'identity')
  const id = unique()

  // [players, Entry and identity, New player] "With neither an email nor a social link they are saved
  // as a guest"; [Identity states] Guest: "Name only: … no phone, no RTR ID".
  const guest = await sendNew(queue, { name: `Guest ${id}` })
  expect(guest.status, shown(guest)).toBe(201)
  expect(guest.body.name).toBe(`Guest ${id}`)
  expect(shown(guest)).not.toContain('RTR-')
  const guestId = guest.body.clubPlayerId
  expect(await cardOf(queue, guestId)).toMatchObject({
    fullName: `Guest ${id}`,
    identity: 'guest',
    rtrId: null,
    emailOnFile: false,
    hasPhone: false,
  })
  expect(await savedDetails(queue, guestId)).toMatchObject({
    fullName: `Guest ${id}`,
    identity: 'guest',
    phoneOnFile: false,
    // A guest has no email; the detail read carries it in `profile`.
    profile: null,
  })

  // [same sections] "with either, as an unclaimed player with an RTR ID"; Unclaimed: "Saved by the
  // club with their email …; has an RTR ID; not registered yet".
  const email = newEmail()
  const unclaimed = await sendNew(queue, { name: `Unclaimed ${id}`, email })
  expect(unclaimed.status, shown(unclaimed)).toBe(201)
  const unclaimedId = unclaimed.body.clubPlayerId
  const card = await cardOf(queue, unclaimedId)
  expect(card).toMatchObject({
    fullName: `Unclaimed ${id}`,
    identity: 'unclaimed',
    emailOnFile: true,
  })
  expect(card.rtrId).toBeTruthy()
  // [Q-ADD-PLAYER, From Saved players] The toast reads "NAME saved · unclaimed · RTR-…": the add's own
  // answer names the RTR ID the list shows.
  expect(shown(unclaimed)).toContain('unclaimed')
  expect(shown(unclaimed)).toContain(card.rtrId as string)
  expect(await savedDetails(queue, unclaimedId)).toMatchObject({
    fullName: `Unclaimed ${id}`,
    identity: 'unclaimed',
    profile: { email },
  })

  expect((await savedPlayers(queue)).map((saved) => saved.id).sort()).toEqual(
    [guestId, unclaimedId].sort(),
  )
})

test('REG-67b a phone with no email and no link is refused and saves nobody', async () => {
  const queue = await newQueueMaster(await owner(), 'phone')
  const id = unique()
  const person = { name: `Phone ${id}`, phone: '09191234567' }
  // [players, Entry and identity, New player] The phone "is refused with no email and no link: a guest
  // has no phone".
  expectRefused(await sendNew(queue, person), 422, 'invalid')
  expect(await savedPlayers(queue)).toEqual([])

  // [same row] "An optional phone is kept … for an unclaimed player": the same phone is fine with an email.
  const saved = await addNew(queue, { ...person, email: newEmail() })
  expect(await cardOf(queue, saved)).toMatchObject({ identity: 'unclaimed', hasPhone: true })
})

test("REG-68 a new player whose email is one of the club's saved players' is refused, and no second record exists", async () => {
  const queue = await newQueueMaster(await owner(), 'same email')
  const id = unique()
  const email = newEmail()
  const first = await addNew(queue, { name: `First ${id}`, nickname: `One ${id}`, email })
  const guest = await addNew(queue, { name: `Bystander ${id}` })
  const read = async () => {
    const list = await savedPlayers(queue)
    const details = []
    for (const card of list) details.push(await savedDetails(queue, card.id))
    return { list, details }
  }
  const before = await read()
  expect(before.list.map((card) => card.id).sort()).toEqual([first, guest].sort())

  // [players, Entry and identity] "a new player whose email already belongs to one of the club's saved
  // players, is refused", whatever name is typed.
  for (const name of [`Second ${id}`, `First ${id}`])
    expectRefused(await sendNew(queue, { name, email }), 409, 'conflict')

  const after = await read()
  expect(after).toEqual(before)
  expect(after.details.filter((d) => d.profile?.email === email)).toHaveLength(1)
})

test('REG-68b two guests with the same name stay two saved players', async () => {
  const queue = await newQueueMaster(await owner(), 'same name')
  const name = `Same Name ${unique()}`
  // [players, Entry and identity] "same-name guests stay separate".
  const ids = [await addNew(queue, { name }), await addNew(queue, { name })]
  expect(new Set(ids).size).toBe(2)
  const list = await savedPlayers(queue)
  expect(list.map((card) => card.id).sort()).toEqual([...ids].sort())
  for (const card of list) expect(card).toMatchObject({ fullName: name, identity: 'guest' })
})

test("REG-69 adding a registered player's email, or their lookup result, links the saved player to them", async () => {
  const admin = await owner()
  const home = await licensedClub(admin, 'home')
  using(home.queue)
  const byEmail = await newQueueMaster(admin, 'by email')
  const byLookup = await newQueueMaster(admin, 'by lookup')
  const id = unique()
  // Registered through the first club's invite link, so two other clubs do not have them yet.
  const { inviteCode } = await ownClub(home.queue)
  const player = await newRegistered(
    { fullName: `Linked ${id}`, nickname: `Link ${id}` },
    clubLink(home.clubId, inviteCode),
  )
  const { playerId, rtrId } = player.profile
  // On the list only: a registered player has no detail read (see the top of this file).
  const linked = { identity: 'registered', playerId, rtrId }

  // [players, Entry and identity, New player] "linked to the ROTRA player who already has that email";
  // [Guests and incomplete profiles] "links the record to that person and their RTR ID".
  const added = await addNew(byEmail, { name: `Typed ${id}`, email: player.typed.email })
  expect(await cardOf(byEmail, added)).toMatchObject(linked)
  expect(await savedPlayers(byEmail)).toHaveLength(1)

  // [players, Entry and identity] "Registered (claimed) profiles need no identity check …: tapping one
  // adds them at once".
  const found = await lookup(byLookup, rtrId)
  expect(found.players).toHaveLength(1)
  expect(found.players[0]).toMatchObject({ id: playerId, rtrId, identity: 'registered' })
  const picked = await sendFound(byLookup, playerId)
  expect(picked.status, shown(picked)).toBe(201)
  expect(await cardOf(byLookup, picked.body.clubPlayerId)).toMatchObject(linked)
  expect(await savedPlayers(byLookup)).toHaveLength(1)
})

test('REG-69b adding a registered or an unclaimed player the club already saved is refused', async () => {
  const admin = await owner()
  const other = await newQueueMaster(admin, 'saved first')
  const queue = await newQueueMaster(admin, 'saved twice')
  const id = unique()
  const player = await newRegistered({ fullName: `Twice ${id}`, nickname: `Twin ${id}` })
  const email = newEmail()
  await addNew(other, { name: `Elsewhere ${id}`, email })

  const people = [
    { typed: player.typed.email, ownName: undefined },
    { typed: email, ownName: `Here ${id}` },
  ]
  for (const { typed, ownName } of people) {
    const [person] = (await lookup(queue, typed)).players
    if (!person) throw new Error(`Player lookup did not find ${typed}`)
    const first = await sendFound(queue, person.id, ownName)
    expect(first.status, shown(first)).toBe(201)
    const before = await savedPlayers(queue)
    expect(before.filter((card) => card.rtrId === person.rtrId)).toHaveLength(1)

    // [players, Entry and identity] "A profile already saved, or a new player whose email already
    // belongs to one of the club's saved players, is refused".
    expectRefused(await sendFound(queue, person.id, ownName), 409, 'conflict')
    expectRefused(await sendNew(queue, { name: `Again ${id}`, email: typed }), 409, 'conflict')
    expect(await savedPlayers(queue)).toEqual(before)
    // [players, Player Information row] "A player already saved is not repeated".
    const again = await lookup(queue, typed)
    expect(again.players).toEqual([])
    expect(again.savedName).toBe(ownName ?? player.profile.fullName)
  }
  expect(await savedPlayers(queue)).toHaveLength(2)
})

test("REG-69c a saved player's card shows a registered player's own name and nickname, and the club's for an unclaimed one", async () => {
  const queue = await newQueueMaster(await owner(), 'cards')
  const id = unique()
  const own = { fullName: `Own Name ${id}`, nickname: `Own Nick ${id}` }
  const player = await newRegistered(own)
  expect(player.profile).toMatchObject(own)

  // [players, Identity states] "Saved players show a linked player's own name and nickname from their
  // ROTRA profile, not the copy the club saved" (D-2026-11-11, #705). The club set no club nickname.
  const registered = await addNew(queue, {
    name: `Typed Name ${id}`,
    nickname: `Typed Nick ${id}`,
    email: player.typed.email,
  })
  // On the list only: a registered player has no detail read (see the top of this file).
  const card = await cardOf(queue, registered)
  expect(card).toMatchObject({ ...own, identity: 'registered', clubNickname: null })
  expect(JSON.stringify(card)).not.toContain('Typed')

  // [same section] "An unclaimed player's card shows the club's own name, nickname, picture and level"
  // (the level: REG-69d).
  const typed = { name: `Club Name ${id}`, nickname: `Club Nick ${id}` }
  const unclaimed = await addNew(queue, { ...typed, email: newEmail() })
  expect(await cardOf(queue, unclaimed)).toMatchObject({
    identity: 'unclaimed',
    fullName: typed.name,
    nickname: typed.nickname,
  })
})

test("REG-69d an unclaimed player's card shows the level the club gave when adding them [known bug: the list has no level]", async () => {
  const queue = await newQueueMaster(await owner(), 'levels')
  const level = 'intermediate_mid'
  const saved = await addNew(queue, { name: `Level ${unique()}`, email: newEmail(), level })
  // [players, Entry and identity] The level "is optional and becomes the saved level": it was saved.
  expect((await savedDetails(queue, saved)).level).toBe(level)

  // [players, Identity states] The card shows the club's own level; D-2026-11-23-04: "Saved players
  // show it, or the latest session level when that is newer" (there is no session here).
  await knownDefect(
    {
      id: 'REG-69d',
      bug: 'the saved-players list leaves out the level given when adding',
      match: /^The card's level is null, not intermediate_mid$/,
    },
    async () => {
      const { playingLevel } = await cardOf(queue, saved)
      if (playingLevel !== level)
        throw new Error(`The card's level is ${playingLevel}, not ${level}`)
    },
  )
})

test('REG-70 Player lookup finds registered and unclaimed players by any part of a name or nickname, and by full RTR ID or email', async () => {
  const admin = await owner()
  const other = await newQueueMaster(admin, 'saved them')
  const queue = await newQueueMaster(admin, 'looks them up')

  const [r, u] = [unique(), unique()]
  const registered = await newRegistered({
    fullName: `Andres${r} Villar${r}`,
    nickname: `Kidlat${r}`,
  })
  const email = newEmail()
  const saved = await addNew(other, {
    name: `Benita${u} Salcedo${u}`,
    nickname: `Bituin${u}`,
    email,
  })
  const unclaimedRtrId = (await cardOf(other, saved)).rtrId as string

  for (const who of [
    {
      identity: 'registered',
      rtrId: registered.profile.rtrId,
      email: registered.typed.email,
      token: r,
      words: ['Andres', 'Villar', 'Kidlat'],
    },
    {
      identity: 'unclaimed',
      rtrId: unclaimedRtrId,
      email,
      token: u,
      words: ['Benita', 'Salcedo', 'Bituin'],
    },
  ] as const) {
    const [first, last, nick] = who.words.map((word) => `${word}${who.token}`) as [
      string,
      string,
      string,
    ]
    // [players, Entry and identity] "by any part of their name or nickname as it is typed (…, every
    // typed word must match, accents and case ignored …)" (D-2026-12-09-01).
    const typedText = {
      'the start of the first name': first.slice(0, -2),
      'the middle of the first name': first.slice(2, -2),
      'the start of the nickname': nick.slice(0, -2),
      'the middle of the nickname': nick.slice(2, -2),
      'first name, last name': `${first} ${last}`,
      'last name, first name': `${last} ${first}`,
      'parts of both names, last first': `${last.slice(0, -2)} ${first.slice(0, -2)}`,
      'a name and the nickname': `${nick} ${last}`,
      'upper case': `${first} ${last}`.toUpperCase(),
      'lower case': `${first} ${last}`.toLowerCase(),
    }
    for (const [what, typed] of Object.entries(typedText)) {
      const { players } = await lookup(queue, typed)
      expect(
        players.map((p) => [p.identity, p.rtrId]),
        `${who.identity}, ${what}: ${typed}`,
      ).toContainEqual([who.identity, who.rtrId])
    }

    // [same sentence] "every typed word must match".
    for (const typed of [`Nobody${unique()}`, `${first} Nobody${unique()}`])
      expect((await lookup(queue, typed)).players, typed).toEqual([])

    // [same paragraph] "a full RTR ID or email returns that one player".
    for (const typed of [who.rtrId, who.email])
      expect(
        (await lookup(queue, typed)).players.map((p) => [p.identity, p.rtrId]),
        typed,
      ).toEqual([[who.identity, who.rtrId]])
  }
})

test('REG-70b Player lookup finds an accented name typed without the accent [known bug: it is not found]', async () => {
  const admin = await owner()
  const other = await newQueueMaster(admin, 'accents')
  const queue = await newQueueMaster(admin, 'no accents')
  const [r, u] = [unique(), unique()]
  const registered = await newRegistered({ fullName: `José${r}`, nickname: `Pepe${r}` })
  const saved = await addNew(other, { name: `Niña${u}`, nickname: `Nene${u}`, email: newEmail() })
  const unclaimedRtrId = (await cardOf(other, saved)).rtrId as string
  const finds = async (typed: string, rtrId: string) =>
    (await lookup(queue, typed)).players.some((p) => p.rtrId === rtrId)

  // Both can be found: their nicknames have no accent.
  expect(await finds(`pepe${r}`, registered.profile.rtrId)).toBe(true)
  expect(await finds(`nene${u}`, unclaimedRtrId)).toBe(true)

  // [players, Entry and identity] "accents and case ignored" (D-2026-12-09-01).
  await knownDefect(
    {
      id: 'REG-70b',
      bug: 'Player lookup does not find an accented name typed without the accent',
      match: /^Not found without the accent: registered, unclaimed$/,
    },
    async () => {
      const missed: string[] = []
      if (!(await finds(`jose${r}`, registered.profile.rtrId))) missed.push('registered')
      if (!(await finds(`nina${u}`, unclaimedRtrId))) missed.push('unclaimed')
      if (missed.length > 0) throw new Error(`Not found without the accent: ${missed.join(', ')}`)
    },
  )
})

test("REG-71 another club never finds or reads a club's guest, and finds an unclaimed player with the RTR ID and the first club's name, without level or contacts", async () => {
  const admin = await owner()
  const clubA = await newQueueMaster(admin, 'private A')
  const clubB = await newQueueMaster(admin, 'private B')
  const [g, u] = [unique(), unique()]
  const level = 'intermediate_mid'
  const guest = await addNew(clubA, { name: `Lihim${g}`, nickname: `Tago${g}`, level })
  const person = {
    name: `Hayag${u}`,
    nickname: `Kita${u}`,
    email: newEmail(),
    phone: '09197654321',
    level,
  }
  const unclaimed = await addNew(clubA, person)
  const { rtrId } = await cardOf(clubA, unclaimed)
  // Club A did save a level, so a level in club B's answers would be a leak.
  for (const id of [guest, unclaimed]) expect((await savedDetails(clubA, id)).level).toBe(level)
  const read = async () => ({
    list: await savedPlayers(clubA),
    details: [await savedDetails(clubA, guest), await savedDetails(clubA, unclaimed)],
  })
  const before = await read()

  // [players, Entry and identity] "A guest is never found by another club."
  for (const typed of [`Lihim${g}`, `Tago${g}`, g])
    expect((await lookup(clubB, typed)).players, typed).toEqual([])
  // [same section] "each club keeps its own name, nickname, picture, level and optional phone for an
  // unclaimed player … and is never shown another club's"; a guest is "a name only, in one club's Saved
  // players" [product-terms, Guest]. So neither is in the other club's list, nor opened by its id.
  expect(await savedPlayers(clubB)).toEqual([])
  for (const id of [guest, unclaimed]) {
    const reply = await clubB.send('GET', detailPath(id))
    expect([403, 404], shown(reply)).toContain(reply.status)
    for (const text of [g, u]) expect(shown(reply)).not.toContain(text)
  }

  // Player lookup shows an unclaimed player with the RTR ID and "the first club's name and picture"
  // (D-2026-12-09-01; D-2026-11-23-01, "the version of the club that saved them first", which replaces the
  // older "no name, picture or level" for lookup results). Club A set no picture. "Levels stay club-only"
  // (D-2026-11-23-01); the "email and phone stay private" [identity; D-2026-11-16-04].
  const expectClubAsVersion = async (queue: AppClient, typed: string) => {
    const { players } = await lookup(queue, typed)
    expect(players, typed).toHaveLength(1)
    expect(players[0], typed).toMatchObject({
      rtrId,
      identity: 'unclaimed',
      fullName: person.name,
      picture: null,
      suggestion: null,
    })
    const text = JSON.stringify(players)
    for (const secret of [level, person.email, '9197654321']) expect(text).not.toContain(secret)
  }
  for (const typed of [person.name, person.nickname, person.email, rtrId as string])
    await expectClubAsVersion(clubB, typed)
  // Looking them up saved nothing in club B.
  expect(await savedPlayers(clubB)).toEqual([])

  // Once club B saves them too, its list and detail show its own name for them, and not club A's name,
  // nickname, level or phone (the email: REG-71b).
  const [found] = (await lookup(clubB, rtrId as string)).players
  const picked = await sendFound(clubB, found?.id ?? '', `Sarili ${unique()}`)
  expect(picked.status, shown(picked)).toBe(201)
  const { clubPlayerId, name } = picked.body
  const card = await cardOf(clubB, clubPlayerId)
  expect(card).toMatchObject({ fullName: name, nickname: null, rtrId, identity: 'unclaimed' })
  const details = await savedDetails(clubB, clubPlayerId)
  expect(details).toMatchObject({ fullName: name, nickname: null, level: null, phoneOnFile: false })
  expect(name).toContain('Sarili')
  for (const secret of [`Hayag${u}`, `Kita${u}`, level, '9197654321'])
    expect(JSON.stringify([card, details])).not.toContain(secret)

  // A third club still sees the first club's name, also when it types club B's: unclaimed players "match on
  // any club's name or nickname for them and show the first club's name" (D-2026-12-09-01).
  const clubC = await newQueueMaster(admin, 'private C')
  for (const typed of [rtrId as string, name]) await expectClubAsVersion(clubC, typed)

  expect(await read()).toEqual(before)
})

test('REG-71b a club that saved an unclaimed player by RTR ID is not shown the email another club typed [known bug: the detail read has it]', async () => {
  const admin = await owner()
  const clubA = await newQueueMaster(admin, 'typed the email')
  const clubB = await newQueueMaster(admin, 'has the RTR ID')
  const id = unique()
  const email = newEmail()
  const saved = await addNew(clubA, { name: `Una ${id}`, email })
  const { rtrId } = await cardOf(clubA, saved)
  expect((await savedDetails(clubA, saved)).profile?.email).toBe(email)

  // Club B only ever types the RTR ID and its own name for them.
  const [found] = (await lookup(clubB, rtrId as string)).players
  const picked = await sendFound(clubB, found?.id ?? '', `Dos ${id}`)
  expect(picked.status, shown(picked)).toBe(201)
  const { clubPlayerId } = picked.body
  const card = await cardOf(clubB, clubPlayerId)
  expect(card).toMatchObject({ rtrId, identity: 'unclaimed' })

  // [identity, Accepted risk] Other clubs can find an unclaimed player "by email or RTR ID. Their email and
  // phone stay private as everywhere else" (D-2026-11-16-04). Neither the add nor the list has the email.
  for (const answer of [found, picked.body, card])
    expect(JSON.stringify(answer)).not.toContain(email)
  const details = await savedDetails(clubB, clubPlayerId)
  expect(details).toMatchObject({ fullName: `Dos ${id}`, identity: 'unclaimed' })
  await knownDefect(
    {
      id: 'REG-71b',
      bug: "the saved player's detail read shows a club the email only another club typed",
      match: /^Club B's detail read has the email only club A typed, in: profile\.email$/,
    },
    async () => {
      const { profile, ...rest } = details
      const leaks = [
        ...Object.entries(profile ?? {}).map(([key, value]) => [`profile.${key}`, value] as const),
        ...Object.entries(rest),
      ].filter(([, value]) => JSON.stringify(value)?.includes(email))
      if (leaks.length > 0)
        throw new Error(
          `Club B's detail read has the email only club A typed, in: ${leaks.map(([key]) => key).join(', ')}`,
        )
    },
  )
})

test("REG-72 another club's Queue Master and a Player's session cannot read a club's saved players", async () => {
  const admin = await owner()
  const clubA = await newQueueMaster(admin, 'guarded')
  const clubB = await newQueueMaster(admin, 'outsider')
  const [a, b] = [unique(), unique()]
  const guest = await addNew(clubA, { name: `Guest ${a}` })
  const unclaimed = await addNew(clubA, { name: `Unclaimed ${a}`, email: newEmail() })
  const own = await addNew(clubB, { name: `Own ${b}` })
  const rtrId = (await cardOf(clubA, unclaimed)).rtrId as string
  // What must not be in an answer: the players' names (the token), ids and RTR ID.
  const expectNothingOf = (reply: ApiReply, where: string) => {
    for (const secret of [a, guest, unclaimed, rtrId])
      expect(JSON.stringify(reply.body), where).not.toContain(secret)
  }

  // [players, Entry and identity] The saved players are the club's own list: "A guest is never found by
  // another club", and no club is "shown another club's" version of an unclaimed player. The list has no
  // club in its address: each club gets its own.
  const list = await clubB.send<{ players: { id: string }[] }>('GET', '/api/club/players')
  expect(list.status, shown(list)).toBe(200)
  expect(list.body.players.map((card) => card.id)).toEqual([own])
  expectNothingOf(list, "Queue Master B's list")
  for (const id of [guest, unclaimed]) {
    const reply = await clubB.send('GET', detailPath(id))
    const where = `Queue Master B: ${detailPath(id)} -> ${reply.status}`
    expect([403, 404], where).toContain(reply.status)
    expectNothingOf(reply, where)
  }

  // [players, Trusted hosts] "the club account stays the only way to operate the Queue app": a Player's
  // session is refused, by cookies and by access pass.
  const player = await newRegistered({ fullName: `Player ${b}`, nickname: `Nick ${b}` })
  const { cookies, pass } = await onQueueApp(player.client)
  for (const [how, intruder] of [
    ['cookies', using(cookies)],
    ['access pass', using(pass)],
  ] as const)
    for (const path of ['/api/club/players', detailPath(guest), detailPath(unclaimed)]) {
      const reply = await intruder.send('GET', path)
      const where = `Player's ${how}: ${path} -> ${reply.status}`
      expect([401, 403], where).toContain(reply.status)
      expectNothingOf(reply, where)
    }

  // The same reads answer the club itself, so the refusals were about who asked.
  expect((await savedPlayers(clubA)).map((card) => card.id).sort()).toEqual(
    [guest, unclaimed].sort(),
  )
  for (const id of [guest, unclaimed]) expect((await savedDetails(clubA, id)).fullName).toContain(a)
})
