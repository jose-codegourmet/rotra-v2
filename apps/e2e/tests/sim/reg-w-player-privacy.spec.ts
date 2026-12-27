import { type ApiReply, type AppClient, anonymous } from '../../src/api/client.ts'
import { unique } from '../../src/api/clubs.ts'
import {
  facesOf,
  joinableClub,
  ownPhone,
  type Person,
  type Privacy,
  person,
  preparedSession,
  privacyNight,
  readPrivacy,
  save,
  sendClubPage,
  sendGamePage,
  sendGames,
  sendLookup,
  sendProfile,
  sendRank,
  sendRtrId,
  sendSavedToRoster,
  type Visibility,
  valuesIn,
  WINNER_LEVEL,
  type WinChance,
} from '../../src/api/player-privacy.ts'
import { visitor } from '../../src/api/registration.ts'
import { licensedClub, lookup, savedPlayers } from '../../src/api/saved-players.ts'
import type { ValidityClub } from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { type BoardRow, PERIODS, readBoards } from '../../src/api/standings.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'

/**
 * A player's three privacy settings: profile visibility (Public, Private, Always private), phone
 * privacy, and Hide me from Player Information.
 *
 * Sources, named at each expectation:
 * - [identity] docs/business_logic/product/player-information/modules/identity/README.md, Personal
 *   editing and privacy
 * - [club page] docs/screens/product/modules/player-information/club-page.md
 * - [match page] docs/screens/product/modules/player-information/match-page.md
 * - [Q-ADD-PLAYER], [Q-IDENTIFY] docs/screens/product/modules/queue/players-roster.md
 * - [experience] docs/screens/product/experience-contract.md
 * - D-… docs/mvp/decisions/, B-… docs/backend/open-decisions.md
 *
 * Every "not shown" is read back first by someone allowed to see it, nearly always the same read by the
 * same viewer while the player is Public. The restricted answer is then searched whole for each word of
 * the name, the nickname and the player ID. Players and clubs are each test's own.
 */
const LEVELS: Visibility[] = ['public', 'private', 'always_private']

let admin: AppClient | undefined
let club: ValidityClub | undefined
let clients: AppClient[] = []
let cleanUps: (() => Promise<unknown>)[] = []

test.beforeEach(() => test.setTimeout(3 * 60_000))
test.beforeAll(async () => {
  // An earlier spec may have left the clock ahead.
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  try {
    for (const cleanUp of cleanUps) await cleanUp()
    await club?.close()
  } finally {
    for (const client of clients) await client.dispose()
    cleanUps = []
    clients = []
    club = undefined
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
})

const using = <T extends AppClient>(client: T) => {
  clients.push(client)
  return client
}
const owner = () => {
  if (!admin) throw new Error('[e2e] no Admin session')
  return admin
}
const newVisitor = async () => using(await visitor())
async function newPerson(first: string, last: string) {
  const made = await person(first, last)
  using(made.client)
  return made
}
async function newClub(label: string) {
  const made = await joinableClub(owner(), label)
  using(made.queue)
  return {
    ...made,
    join: async (first: string, last: string) => {
      const joined = await made.join(first, last)
      using(joined.client)
      return joined
    },
  }
}
/** The night's four people; the club closes with the test. */
const newNight = (label: string) =>
  privacyNight(owner(), label, (opened) => {
    club = opened
  })
const setVisibility = (who: Person, level: Visibility) =>
  save(who.client, 'profileVisibility', level)

const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`
function expectStatus(reply: ApiReply, status: number, where: string) {
  expect(reply.status, `${where}: ${shown(reply)}`).toBe(status)
}
/** Searches the whole answer, whatever the field. */
function expectNone(answer: unknown, secrets: string[], where: string) {
  const text = JSON.stringify(answer).toLowerCase()
  for (const secret of secrets)
    expect(text, `${where}: ${secret} is not in the answer`).not.toContain(secret.toLowerCase())
}
/** Each value is in the answer: the same search that `expectNone` makes would find it. */
function expectAll(answer: unknown, values: string[], where: string) {
  const text = JSON.stringify(answer).toLowerCase()
  for (const value of values)
    expect(text, `${where}: ${value} is in the answer`).toContain(value.toLowerCase())
}

// ---------- Profile visibility ----------

test('REG-136 a visitor sees the profile of a Public player, is asked to sign in for a Private one, and gets a masked name for an Always private one', async () => {
  const who = await newPerson('Amalia', 'Reyes')
  const guest = await newVisitor()

  // [identity, Profile visibility] Public: anyone sees the name and profile (D-2026-12-15-01).
  await setVisibility(who, 'public')
  const open = await sendProfile(guest, who.playerId)
  expectStatus(open, 200, 'Public')
  expect(open.body.profile).toMatchObject({ fullName: who.fullName, nickname: who.nickname })
  expectAll(open.body, who.names, 'Public')

  // B-63 (3): "Private, caller not signed in, direct profile route: 401 unauthenticated".
  await setVisibility(who, 'private')
  const refused = await sendProfile(guest, who.playerId)
  expectStatus(refused, 401, 'Private')
  expect(refused.body).toMatchObject({ error: { code: 'unauthenticated' } })
  expectNone(refused.body, who.names, 'Private')

  // B-63 (1): "Always private, any caller but the owner …: the masked profile, status 200". The mask is
  // the "first letter of each word followed by `***`" [identity, Always private, what is exposed].
  await setVisibility(who, 'always_private')
  const masked = await sendProfile(guest, who.playerId)
  expectStatus(masked, 200, 'Always private')
  expect(masked.body.profile).toMatchObject({ fullName: who.masked, nickname: null })
  expectNone(masked.body, who.names, 'Always private')
})

test('REG-136b nobody but the player sees the level and games of an Always private player', async () => {
  const { club: of, people, sessionId, matchIds } = await newNight('level and games')
  const { winner: who, loser: other } = people
  const guest = await newVisitor()
  // Nobody else at this club is Advanced, so the level is theirs wherever an answer has it.
  const level = WINNER_LEVEL.group
  const games = [sessionId, ...matchIds]

  // The club page, and the page of the second match, which also has each player's first match.
  const read = async (viewer: AppClient, shownName: string, where: string) => {
    const club = await sendClubPage(viewer, of.clubId)
    expectStatus(club, 200, `club page, ${where}`)
    const page = await sendGamePage(viewer, matchIds[1])
    expectStatus(page, 200, `game page, ${where}`)
    const row = club.body.page.members.find((m) => m.name === shownName)
    const face = facesOf(page).find((f) => f.name === shownName)
    // Win chance has a test of its own: REG-141b.
    const { winChance: _, ...court } = page.body.match
    return { club: club.body, page: page.body, row, face, court }
  }

  // Public: a visitor reads the names, the level (club page and game page) and both games.
  await setVisibility(who, 'public')
  expectAll((await sendProfile(guest, who.playerId)).body, who.names, 'Public profile')
  const open = await read(guest, who.fullName, 'Public')
  expect(open.row?.level).toBe(WINNER_LEVEL.code)
  expect(open.face?.skillGroup).toBe(level)
  expectAll(open.club, [level], 'Public club page')
  expectAll(open.court, [level], 'Public game page')
  expectAll(open.face, [matchIds[0]], 'Public game page, own face')
  expectAll((await sendGames(guest, who.playerId)).body, games, 'Public games')

  // [identity, Profile visibility] Always private: "Nobody but the player sees their name, level and
  // games, signed in or not". B-54: "no playing level …, no game history".
  await setVisibility(who, 'always_private')
  for (const [viewer, name] of [
    [guest, 'a visitor'],
    [other.client, 'another Player'],
  ] as const) {
    const profile = await sendProfile(viewer, who.playerId)
    expectStatus(profile, 200, name)
    expect(profile.body.profile.fullName, name).toBe(who.masked)
    // This read has no level or games at any visibility; the ones below do.
    expectNone(profile.body, who.names, `profile, ${name}`)
    const { club: members, page, row, face, court } = await read(viewer, who.masked, name)
    expect(row, `club page, ${name}`).toMatchObject({ level: null })
    expectNone(members, [level, ...who.names], `club page, ${name}`)
    expect(face, `game page, ${name}`).toMatchObject({ skillGroup: null, earlierGames: [] })
    expectNone(court, [level], `game page, ${name}`)
    expectNone(page, who.names, `game page, ${name}`)
    // A visitor sees no earlier games of the three others either, who are Private; another Player does.
    expectNone(
      viewer === guest ? page : face,
      [matchIds[0]],
      `first match on the game page, ${name}`,
    )
    const history = await sendGames(viewer, who.playerId)
    expectStatus(history, 200, name)
    expect(history.body.games, `games, ${name}`).toEqual([])
    expectNone(history.body, games, `games, ${name}`)
  }

  // "The player themselves always sees everything about their own profile."
  expectAll((await sendGames(who.client, who.playerId)).body, games, 'own games')
  const page = await sendGamePage(who.client, matchIds[1])
  const face = facesOf(page).find((f) => f.playerId === who.playerId)
  expect(face).toMatchObject({ name: who.fullName, skillGroup: level })
})

test('REG-137 a signed-in Player sees a Private profile; an Always private one is masked for every other Player and full for its owner', async () => {
  const who = await newPerson('Benito', 'Salas')
  const other = await newPerson('Corazon', 'Tolentino')
  const full = { fullName: who.fullName, nickname: who.nickname }

  // [identity, Profile visibility] Private: "signed-in ROTRA players see the profile".
  await setVisibility(who, 'private')
  const open = await sendProfile(other.client, who.playerId)
  expectStatus(open, 200, 'Private')
  expect(open.body.profile).toMatchObject(full)
  expectAll(open.body, who.names, 'Private')

  // Always private: "Nobody but the player sees their name …, signed in or not".
  await setVisibility(who, 'always_private')
  const masked = await sendProfile(other.client, who.playerId)
  expectStatus(masked, 200, 'Always private')
  expect(masked.body.profile).toMatchObject({ fullName: who.masked, nickname: null })
  expectNone(masked.body, who.names, 'Always private')

  // "The player themselves always sees everything about their own profile."
  const own = await sendProfile(who.client, who.playerId)
  expectStatus(own, 200, 'Always private, own')
  expect(own.body.profile).toMatchObject(full)
  const { profile } = await who.client.get<{ profile: object }>('/api/me/profile')
  expect(profile).toMatchObject(full)
})

test('REG-138 the rank read refuses an Always private player to everyone but the player, and a Private one to a visitor', async () => {
  const who = await newPerson('Dionisio', 'Uy')
  const other = await newPerson('Estrella', 'Vega')
  const guest = await newVisitor()
  const viewers = { visitor: guest, Player: other.client, owner: who.client }

  // [identity, Game rows and the rank read] (owner, December 21, 2026; B-63 as amended): Always private
  // is refused "to everyone but the player, a visitor included (`403`)"; Private "still asks a visitor to
  // sign in (`401`)". The rank value itself is not checked: rank calculation is not real yet.
  const answers: Record<Visibility, Record<keyof typeof viewers, number>> = {
    public: { visitor: 200, Player: 200, owner: 200 },
    private: { visitor: 401, Player: 200, owner: 200 },
    always_private: { visitor: 403, Player: 403, owner: 200 },
  }
  for (const level of LEVELS) {
    await setVisibility(who, level)
    for (const viewer of ['visitor', 'Player', 'owner'] as const) {
      const where = `${level}, ${viewer}`
      const reply = await sendRank(viewers[viewer], who.playerId)
      expectStatus(reply, answers[level][viewer], where)
      if (reply.status === 200) {
        expect(reply.body.rank.fullName, where).toBe(who.fullName)
        expectAll(reply.body, who.names, where)
      } else expectNone(reply.body, who.names, where)
    }
  }
})

test('REG-139 RTR ID search finds a Public player for a visitor, and answers 404 for a Private or Always private one', async () => {
  const who = await newPerson('Fidel', 'Wenceslao')
  const other = await newPerson('Gloria', 'Yap')
  const guest = await newVisitor()
  const unknown = await sendRtrId(guest, 'RTR-PH-CEB-000000-0000')
  expectStatus(unknown, 404, 'an unknown RTR ID')

  await setVisibility(who, 'public')
  const found = await sendRtrId(guest, who.rtrId)
  expectStatus(found, 200, 'Public')
  expect(found.body).toEqual({ playerId: who.playerId })
  // The search answers an ID only; the same visitor reads the names it leads to on the profile.
  expectAll((await sendProfile(guest, who.playerId)).body, who.names, 'Public profile')

  // B-53: "A private or always-private RTR ID answers 404 to a caller who is not signed in, the same as
  // an unknown ID"; "Signed-in ROTRA players still reach a private profile".
  // B-63 (2): 404 too when "the player is always private and not the viewer".
  for (const [level, status] of [
    ['private', 200],
    ['always_private', 404],
  ] as const) {
    await setVisibility(who, level)
    const hidden = await sendRtrId(guest, who.rtrId)
    expectStatus(hidden, 404, `${level}, visitor`)
    expect(hidden.body, `${level}: the same answer as an unknown ID`).toEqual(unknown.body)
    expectNone(hidden.body, [who.playerId, ...who.names], `${level}, visitor`)
    expectStatus(await sendRtrId(other.client, who.rtrId), status, `${level}, another Player`)
    expect((await sendRtrId(who.client, who.rtrId)).body, `${level}, owner`).toEqual({
      playerId: who.playerId,
    })
  }
})

test("REG-140 a club's members list shows a visitor the name of a Public member, and only a masked name for a Private or Always private one", async () => {
  const { clubId, join } = await newClub('members')
  const people: Record<Visibility, Person> = {
    public: await join('Hernan', 'Abad'),
    private: await join('Imelda', 'Bautista'),
    always_private: await join('Jaime', 'Castro'),
  }
  const player = await newVisitor()
  const queue = using(await anonymous('queue'))
  const visible = (who: Person) => ({
    playerId: who.playerId,
    name: who.fullName,
    nickname: who.nickname,
    masked: false,
  })

  // Everyone Public first: the same visitor reads every value that is looked for below.
  for (const level of LEVELS) await setVisibility(people[level], 'public')
  const open = await sendClubPage(player, clubId)
  expectStatus(open, 200, 'all Public')
  expect(open.body.page.members).toHaveLength(3)
  for (const level of LEVELS)
    expect(open.body.page.members).toContainEqual(expect.objectContaining(visible(people[level])))

  // D-2026-12-15-01, "one rule on every Player surface (… club Members card, full members list)": "a
  // Private or Always private player shows a masked name and opens nothing"; "The server sends no player
  // ID, full name or nickname for them" [identity]. The Queue app shows the same club page to a visitor.
  for (const level of LEVELS) await setVisibility(people[level], level)
  for (const viewer of [player, queue]) {
    const where = `the ${viewer.app} app`
    const reply = await sendClubPage(viewer, clubId)
    expectStatus(reply, 200, where)
    const { members } = reply.body.page
    expect(members, where).toHaveLength(3)
    expect(members, where).toContainEqual(expect.objectContaining(visible(people.public)))
    for (const level of ['private', 'always_private'] as const) {
      const who = people[level]
      expect(members, `${where}, ${level}`).toContainEqual(
        expect.objectContaining({ playerId: null, name: who.masked, nickname: null, masked: true }),
      )
      expectNone(reply.body, [who.playerId, ...who.names], `${where}, ${level}`)
    }
  }
})

test("REG-140b a signed-in Player sees a Private member's name in a club's members list [known bug: masked as for a visitor]", async () => {
  const { clubId, join } = await newClub('signed in')
  const who = await join('Katrina', 'Domingo')
  const other = await newPerson('Leandro', 'Espino')
  await setVisibility(who, 'private')
  // The viewer is signed in, and may see this player's name: the profile read gives it.
  const profile = await sendProfile(other.client, who.playerId)
  expect(profile.body.profile.fullName).toBe(who.fullName)

  const reply = await sendClubPage(other.client, clubId)
  expectStatus(reply, 200, 'club page')
  expect(reply.body.page.members).toHaveLength(1)
  const name = reply.body.page.members[0]?.name
  // [club page, Who is listed] "Signed in: names"; "a private member is masked for visitors".
  // D-2026-12-15-01: "Signed in, nothing changes: Private players show".
  await knownDefect(
    {
      id: 'REG-140b',
      bug: 'the club page reads every caller as a visitor, so a signed-in Player sees a Private member masked',
      match: /^A signed-in Player sees the Private member as K\*\*\* D\*\*\*$/,
    },
    async () => {
      if (name !== who.fullName)
        throw new Error(`A signed-in Player sees the Private member as ${name}`)
    },
  )
})

test('REG-141 the game page shows a visitor the name of a Public player, and only a masked name for a Private or Always private one', async () => {
  const { people, matchIds } = await newNight('game page')
  const { winner, firstPartner, secondPartner, loser } = people
  const level: [Person, Visibility][] = [
    [winner, 'public'],
    [firstPartner, 'private'],
    [secondPartner, 'always_private'],
  ]
  const guest = await newVisitor()
  // The second match: its page also has each player's earlier game, with the same people on its court.
  const read = async (viewer: AppClient, where: string) => {
    const reply = await sendGamePage(viewer, matchIds[1])
    expectStatus(reply, 200, where)
    const faces = facesOf(reply)
    expect(faces, where).toHaveLength(4)
    return { reply, faces }
  }
  const named = (who: Person) =>
    expect.objectContaining({ playerId: who.playerId, name: who.fullName })

  // Everyone Public first: the same visitor reads the names and IDs that are looked for below. The page
  // has no nicknames; the profile read shows this visitor those.
  for (const [who] of level) await setVisibility(who, 'public')
  const open = await read(guest, 'all Public')
  for (const [who] of level) {
    expect(open.faces).toContainEqual(named(who))
    expect((await sendProfile(guest, who.playerId)).body.profile.nickname).toBe(who.nickname)
  }
  // So are the skill group and the earlier game of the player who is Always private below.
  const form = ['intermediate', matchIds[0]]
  const openFace = open.faces.find((f) => f.playerId === secondPartner.playerId)
  expectAll(openFace, form, 'all Public, one face')

  // [match page] "a masked Private or Always private player seen by a visitor: that face opens nothing";
  // D-2026-12-15-01 names the game page; "The server sends no player ID, full name or nickname" [identity].
  for (const [who, visibility] of level) await setVisibility(who, visibility)
  const { reply, faces } = await read(guest, 'visitor')
  expect(faces).toContainEqual(named(winner))
  for (const who of [firstPartner, secondPartner]) {
    expect(faces).toContainEqual(
      expect.objectContaining({ playerId: null, opensProfile: false, name: who.masked }),
    )
    expectNone(reply.body, [who.playerId, ...who.names], `visitor, ${who.masked}`)
  }
  // "Level, games and stats stay hidden" for an Always private player [identity].
  // The search is of their own face: the others show the same level and game. Win chance: REG-141b.
  const maskedFace = faces.find((f) => f.name === secondPartner.masked)
  expect(maskedFace).toMatchObject({ skillGroup: null, earlierGames: [] })
  expectNone(maskedFace, form, 'visitor, the Always private face')

  // "Signed in, nothing changes: Private players show, and Always private players stay masked for everyone
  // but themselves" [identity].
  const signedIn = await read(loser.client, 'another Player')
  expect(signedIn.faces).toContainEqual(named(firstPartner))
  const signedInFace = signedIn.faces.find((f) => f.name === secondPartner.masked)
  expect(signedInFace).toMatchObject({ skillGroup: null, earlierGames: [] })
  expectNone(signedInFace, form, 'another Player, the Always private face')
  expectNone(signedIn.reply.body, secondPartner.names, 'another Player')
  expect((await read(secondPartner.client, 'owner')).faces).toContainEqual(named(secondPartner))
})

/**
 * What an answer gives of Win chance, whatever the game and field: every percentage, Upset, row, rating
 * and average that is not null. The finished mark and the places of the faces tell nothing.
 */
const chancesIn = (answer: unknown) =>
  valuesIn(answer)
    .filter(
      ({ path, value }) =>
        value !== null &&
        /(^|\.)(winChance|upset)(\.|$)/.test(path) &&
        !/\.winChance\.(lasting|team[AB]\.players\.\d\.id)$/.test(path),
    )
    .map(({ path, value }) => `${path}=${value}`)

test("REG-141b in a game with an Always private player, the game page gives a visitor and another Player no Win chance percentage and no Upset, so the player's level cannot be worked out", async () => {
  const { people, matchIds } = await newNight('win chance')
  const { winner: who, loser: other, firstPartner } = people
  const guest = await newVisitor()
  // The second match. Its page also has each player's first match, with the same people on its court: a
  // visitor reads that one from a Public player.
  await setVisibility(firstPartner, 'public')
  const read = async (viewer: AppClient, where: string) => {
    const reply = await sendGamePage(viewer, matchIds[1])
    expectStatus(reply, 200, where)
    const earlier = facesOf(reply).flatMap((f) => f.earlierGames)
    expect(
      earlier.map((g) => g.id),
      `${where}: the first match`,
    ).toContain(matchIds[0])
    const { winChance } = reply.body.match
    if (!winChance) throw new Error(`${where}: no Win chance`)
    return { body: reply.body, winChance, earlier }
  }
  const viewers = [
    [guest, 'a visitor'],
    [other.client, 'another Player'],
  ] as const

  // Public: the same viewers get the percentage and Upset of both games, and the search finds them and
  // the level.
  await setVisibility(who, 'public')
  for (const [viewer, name] of viewers) {
    const { body, winChance, earlier } = await read(viewer, `Public, ${name}`)
    // 1 / (1 + 10^((4 - 6) / 2)) is 91% for the player's team (D-2026-11-27-02), which won.
    expect([winChance.chance?.a, winChance.chance?.b].sort(), name).toEqual([9, 91].sort())
    expect(winChance.upset, name).toBe(false)
    for (const game of earlier) {
      expect(game.winChance, name).toEqual(expect.objectContaining({ a: expect.any(Number) }))
      expect(game.upset, name).toEqual(expect.any(Boolean))
    }
    const found = chancesIn(body)
    for (const part of [
      /^match\.winChance\.chance\.a=/,
      /^match\.winChance\.upset=/,
      /^match\.team[AB]\.\d\.earlierGames\.0\.winChance\.a=/,
      /^match\.team[AB]\.\d\.earlierGames\.0\.upset=/,
      /\.rows\.0\.detail=Advanced High$/,
    ])
      expect(
        found.some((f) => part.test(f)),
        `Public, ${name}: ${part}`,
      ).toBe(true)
  }

  // [identity, Profile visibility] "Nobody but the player sees their name, level and games, signed in or
  // not". Ratings are the same in every game of a session, so with the others' ratings from other games
  // the percentage alone gives the level away: the owner hid it and the Upset mark (December 27, 2026).
  await setVisibility(who, 'always_private')
  for (const [viewer, name] of viewers) {
    const { body, winChance, earlier } = await read(viewer, name)
    expect(winChance, name).toMatchObject({ chance: null, upset: null, lasting: true })
    // Null, not left out: the screen reads "Hidden" there, and shows nothing for a game without one.
    for (const game of earlier) expect(game, name).toMatchObject({ winChance: null, upset: null })
    expect(chancesIn(body), name).toEqual([])
  }
})

test("REG-141c an Always private player gets all of the game page's Win chance in their own game, unless another Always private player is in it", async () => {
  const { people, matchIds } = await newNight('win chance own')
  const { winner: who, loser: other } = people
  const guest = await newVisitor()
  const read = async (viewer: AppClient, where: string) => {
    const reply = await sendGamePage(viewer, matchIds[1])
    expectStatus(reply, 200, where)
    const { winChance } = reply.body.match
    if (!winChance) throw new Error(`${where}: no Win chance`)
    return { body: reply.body, winChance }
  }
  const idsOf = ({ teamA, teamB }: WinChance) =>
    [teamA, teamB].map((team) => team?.players?.map(({ id }) => id))
  const expectHidden = async (viewer: AppClient, where: string) => {
    const { body, winChance } = await read(viewer, where)
    expect(chancesIn(body), where).toEqual([])
    // The finished mark and the four players' cards stay.
    expect(winChance.lasting, where).toBe(open.winChance.lasting)
    expect(idsOf(winChance), where).toEqual(idsOf(open.winChance))
  }

  // Public: everything is there, for a visitor as for the player.
  await setVisibility(who, 'public')
  const open = await read(guest, 'Public')
  const side = open.body.match.teamA.some((f) => f.name === who.fullName) ? 'teamA' : 'teamB'
  const rating = WINNER_LEVEL.value
  // The player's level and the partner's (4 each for the others) make this average.
  expect(open.winChance[side]?.average).toBe((rating + 4) / 2)
  expect(open.winChance[side]?.players?.map((p) => p.rating)).toContain(rating)
  expect(open.winChance.chance).toMatchObject(side === 'teamA' ? { a: 91, b: 9 } : { a: 9, b: 91 })
  expect(open.winChance.upset).toBe(false)
  const ownOpen = await read(who.client, 'Public, the player')
  expect(ownOpen.winChance).toEqual(open.winChance)

  // D-2026-12-26-01: "The player themself still sees all of it"; the earlier game on the page too.
  await setVisibility(who, 'always_private')
  const own = await read(who.client, 'the player')
  expect(own.winChance).toEqual(open.winChance)
  expect(chancesIn(own.body)).toEqual(chancesIn(ownOpen.body))
  await expectHidden(guest, 'a visitor')
  await expectHidden(other.client, 'another Player')

  // With a second Always private player, each of the two is kept from the other's level.
  await setVisibility(other, 'always_private')
  await expectHidden(who.client, 'the player, beside a second one')
  await expectHidden(other.client, 'the second Always private player')
  await expectHidden(guest, 'a visitor, two Always private players')
})

test("REG-157 a player's list of games gives a visitor and another Player no Win chance percentage and no Upset for a game with an Always private player, who still gets both", async () => {
  const { people, sessionId, matchIds } = await newNight('win chance in games')
  const { winner: who, loser: other, firstPartner: listed } = people
  const guest = await newVisitor()
  await setVisibility(listed, 'public')
  // The list of a Public player who was in both matches with the player, as the four people were.
  const read = async (viewer: AppClient, where: string, playerId = listed.playerId) => {
    const reply = await sendGames(viewer, playerId)
    expectStatus(reply, 200, where)
    const games = reply.body.games.find((s) => s.id === sessionId)?.games ?? []
    expect(games.map((g) => g.id).sort(), where).toEqual([...matchIds].sort())
    return { body: reply.body, games }
  }
  const expectHidden = async (viewer: AppClient, where: string, playerId?: string) => {
    const { body, games } = await read(viewer, where, playerId)
    // Null, not left out: the row reads "Hidden" there, and shows nothing for a game without one.
    for (const game of games) expect(game, where).toMatchObject({ winChance: null, upset: null })
    expect(chancesIn(body), where).toEqual([])
  }

  // No Always private player in the games: a visitor gets both. A Private player hides neither.
  await setVisibility(who, 'public')
  const open = await read(guest, 'Public')
  for (const { winChance, upset } of open.games) {
    expect((winChance?.a ?? 0) + (winChance?.b ?? 0)).toBe(100)
    expect(upset).toEqual(expect.any(Boolean))
  }
  const pills = ({ games }: typeof open) => games.map(({ winChance, upset }) => [winChance, upset])
  await setVisibility(who, 'private')
  expect(pills(await read(guest, 'Private'))).toEqual(pills(open))
  const ownOpen = await read(who.client, 'Private, own list', who.playerId)

  // D-2026-12-26-01 as the owner changed it on December 27, 2026.
  await setVisibility(who, 'always_private')
  await expectHidden(guest, 'a visitor')
  await expectHidden(other.client, 'another Player')
  await expectHidden(other.client, 'another Player, their own list', other.playerId)
  // "The player themself still sees all of it", on their own list and on another player's.
  expect(pills(await read(who.client, 'the player'))).toEqual(pills(open))
  expect(pills(await read(who.client, 'own list', who.playerId))).toEqual(pills(ownOpen))

  // Unless another Always private player is in the game.
  await setVisibility(other, 'always_private')
  await expectHidden(who.client, 'the player, beside a second one')
  await expectHidden(who.client, 'own list, beside a second one', who.playerId)
  await expectHidden(guest, 'a visitor, two Always private players')
})

test('REG-142 a club leaderboard shows a visitor the full name of a player at every visibility level', async () => {
  const { club: of, people } = await newNight('leaderboard')
  const { winner, firstPartner, secondPartner } = people
  await setVisibility(winner, 'public')
  await setVisibility(firstPartner, 'private')
  await setVisibility(secondPartner, 'always_private')
  const guest = await newVisitor()
  // The two are masked for this visitor elsewhere, so the settings are in force.
  const masked = (await sendClubPage(guest, of.clubId)).body.page.members.filter((m) => m.masked)
  const maskedNames = masked.map((m) => m.name)
  for (const who of [firstPartner, secondPartner]) expect(maskedNames).toContain(who.masked)

  // D-2026-11-25-04: "Every leaderboard (ROTRA, club and session) shows the player's full name … to
  // everyone, signed in or not, whatever their profile visibility (Private or Always private)". The club
  // list holds these players only; the ROTRA one is a top 50 the whole suite shares, so they may be cut.
  const queue = using(await anonymous('queue'))
  for (const viewer of [guest, queue]) {
    const boards = await readBoards(viewer, of.clubId)
    for (const period of PERIODS)
      for (const who of [winner, firstPartner, secondPartner]) {
        const row: Partial<BoardRow> = { fullName: who.fullName, nickname: who.nickname }
        expect(boards[period].rows, `the ${viewer.app} app, ${period}`).toContainEqual(
          expect.objectContaining(row),
        )
      }
  }
})

// ---------- Phone privacy ----------

test('REG-143 a hidden phone is in neither Saved players nor Player lookup, and both say it is hidden until the player shows it', async () => {
  type PhoneState = { phoneHidden: boolean }
  const { queue: saver, join } = await newClub('phone')
  const who = await join('Manolo', 'Ferrer')
  const { queue: finder } = await licensedClub(owner(), 'privacy looks up')
  using(finder)
  // Its last seven digits are in any way of writing the number; the player's own account read has it.
  const phone = await ownPhone(who.client)
  expect(phone).toMatch(/^\+63918\d{7}$/)
  const digits = phone.slice(-7)

  const read = async () => {
    const saved = (await savedPlayers(saver)).filter((card) => card.playerId === who.playerId)
    expect(saved).toHaveLength(1)
    const found = await lookup(finder, who.rtrId)
    expect(found.players).toHaveLength(1)
    expect(found.players[0]?.id).toBe(who.playerId)
    return {
      answers: { saved, found },
      states: [saved[0], found.players[0]].map(
        (answer) => (answer as unknown as PhoneState).phoneHidden,
      ),
    }
  }
  expect((await read()).states, 'before').toEqual([false, false])

  // [identity] "Registered players may hide their phone number from club operators … A hidden phone must
  // not leak through player search"; [experience] "Hidden player phones must not appear in operator
  // search results". [Q-IDENTIFY] "Hidden phone: display 'Phone hidden by player'": what both answers say.
  await save(who.client, 'phoneHidden', true)
  const hidden = await read()
  expect(hidden.states, 'hidden').toEqual([true, true])
  expectNone(hidden.answers, [digits], 'hidden')

  // Shown again: no longer marked hidden. Neither read has a phone number for a club at any time ([Saved
  // players] "No phone/email columns in the normal list"), so the number itself is not looked for here.
  await save(who.client, 'phoneHidden', false)
  expect((await read()).states, 'shown again').toEqual([false, false])
})

// ---------- Hide me from Player Information ----------

test("REG-144 with Hide me on, Player lookup does not find the player and the club page's members leave them out", async () => {
  const { clubId, join } = await newClub('hide me')
  const who = await join('Nenita', 'Galvez')
  const stays = await join('Oscar', 'Hilario')
  // A club that has not saved them: one that did gets their saved name instead of a result.
  const { queue } = await licensedClub(owner(), 'privacy finds')
  using(queue)
  const guest = await newVisitor()
  // New players are Private: the member list has the masked name that is looked for at the end.
  expectAll((await sendClubPage(guest, clubId)).body, [who.masked], 'Private')
  // Public, so that the member list names them and what hides them is Hide me alone.
  for (const member of [who, stays]) await setVisibility(member, 'public')
  const [first, last] = who.names as [string, string]
  // [identity, Player lookup]: "any part of their name or nickname", "a full RTR ID or email".
  const typed = [who.rtrId, who.email, who.fullName, first.slice(2), last, who.nickname]

  for (const text of typed) {
    const { players } = await lookup(queue, text)
    expect(players, `${text}, before`).toHaveLength(1)
    expect(players[0], `${text}, before`).toMatchObject({
      id: who.playerId,
      fullName: who.fullName,
      nickname: who.nickname,
    })
  }
  const before = await sendClubPage(guest, clubId)
  const ids = (reply: typeof before) => reply.body.page.members.map((m) => m.playerId).sort()
  expect(ids(before)).toEqual([who.playerId, stays.playerId].sort())
  expectAll(before.body, who.names, 'before')

  // [identity, Hide from Player Information] "clubs can't find the player in Queue's Add player › Player
  // Information lookup …, and the player is left out of the member list of a public club page".
  await save(who.client, 'hiddenFromDirectory', true)
  for (const text of typed) {
    const answer = await lookup(queue, text)
    expect(answer.players, `${text}, hidden`).toEqual([])
    expect(answer.savedName, `${text}, hidden`).toBeNull()
    expectNone(answer, [who.playerId, ...who.names], `${text}, hidden`)
  }
  const after = await sendClubPage(guest, clubId)
  expectStatus(after, 200, 'hidden')
  // [club page] "members who turned on Hide me from Player Information never; the count equals the members
  // listed": not even a masked row is left.
  expect(ids(after)).toEqual([stays.playerId])
  expectNone(after.body, [who.playerId, who.masked, ...who.names], 'hidden')
})

test('REG-144b with Hide me on, RTR ID search answers 404 to every caller', async () => {
  const who = await newPerson('Pacita', 'Ilagan')
  const other = await newPerson('Quirino', 'Javier')
  const guest = await newVisitor()
  await setVisibility(who, 'public')
  const viewers = { visitor: guest, 'another Player': other.client, owner: who.client }
  const read = async (status: number) => {
    for (const [name, viewer] of Object.entries(viewers)) {
      const reply = await sendRtrId(viewer, who.rtrId)
      expectStatus(reply, status, name)
      if (status === 200) expect(reply.body, name).toEqual({ playerId: who.playerId })
      else expectNone(reply.body, [who.playerId, ...who.names], name)
    }
  }
  await read(200)
  // The search answers an ID only; the names it must not have are on the profile the visitor may read.
  expectAll((await sendProfile(guest, who.playerId)).body, who.names, 'profile')
  // B-53: "`hidden_from_directory` also answers 404 on this route, for every caller". "Direct profile
  // reads are not affected."
  await save(who.client, 'hiddenFromDirectory', true)
  await read(404)
  expect((await sendProfile(guest, who.playerId)).body.profile.fullName).toBe(who.fullName)
})

test('REG-145 with Hide me on, a club that saved the player still has them, can still add them to a session, and the public session page shows them', async () => {
  const { queue, join } = await newClub('still saved')
  const who = await join('Rosario', 'Kalaw')
  const other = await newPerson('Simeon', 'Lacson')
  // On before the session exists, so no answer below can be from before (the page is cached for a while).
  await save(who.client, 'hiddenFromDirectory', true)

  // [identity, Hide from Player Information] "It does not hide them from a club's Saved players, … or from
  // the public session page, and a club that already saved the player can still add them from Saved players."
  const cards = await savedPlayers(queue)
  expect(cards).toHaveLength(1)
  expect(cards[0]).toMatchObject({
    playerId: who.playerId,
    fullName: who.fullName,
    nickname: who.nickname,
    rtrId: who.rtrId,
    identity: 'registered',
  })

  const { sessionId, slug } = await preparedSession(queue)
  cleanUps.push(() => queue.post(`/api/sessions/${sessionId}/cancel`, { reason: 'E2E' }))
  const added = await sendSavedToRoster(queue, sessionId, cards[0]?.id ?? '')
  expectStatus(added, 200, 'add from Saved players')
  expect(added.body.results[0]?.rosterEntry?.id, shown(added)).toBeTruthy()

  // A visitor sees every name on the session page masked; a signed-in Player sees them (D-2026-12-09-02).
  type Page = { participantCount: number; participants: { name: string }[] }
  const signedIn = await other.client.get<Page>(`/api/public-sessions/${slug}/access`)
  expect(signedIn.participants).toMatchObject([{ name: who.fullName }])
  expectAll(signedIn, who.names, 'another Player')
  const page = await (await newVisitor()).get<Page>(`/api/public-sessions/${slug}`)
  expect(page.participantCount).toBe(1)
  expect(page.participants).toMatchObject([{ name: who.masked }])
  expectNone(page, who.names, 'visitor')
})

// ---------- Player lookup of an Always private player ----------

test("REG-153 another club's Player lookup does not find an Always private player by name, nickname or part of the RTR ID", async () => {
  const { join } = await newClub('lookup by name')
  const who = await join('Ursula', 'Natividad')
  // A club that has not saved them: one that did never gets them in the results of a name search.
  const { queue } = await licensedClub(owner(), 'privacy finds by name')
  using(queue)
  const [first, last] = who.names as [string, string]
  const searches = {
    'full name': who.fullName,
    'part of the first name': first.slice(2),
    'last name': last,
    nickname: who.nickname,
    'part of the nickname': who.nickname.slice(2),
    'part of the RTR ID': who.rtrId.slice(1),
  }
  // What a result tells of them, whatever the field.
  const secrets = [who.playerId, who.rtrId, ...who.names]

  // [identity, Player lookup] "any part of their name or nickname" (D-2026-12-09-01, which also matches
  // the RTR ID): D-2026-12-26-02 leaves that as it is for a Public and a Private player.
  for (const level of ['public', 'private'] as const) {
    await setVisibility(who, level)
    for (const [by, typed] of Object.entries(searches)) {
      const answer = await lookup(queue, typed)
      expect(answer.players, `${by}, ${level}`).toHaveLength(1)
      expect(answer.players[0]?.id, `${by}, ${level}`).toBe(who.playerId)
      expectAll(answer, secrets, `${by}, ${level}`)
    }
  }

  // D-2026-12-26-02: lookup finds an Always private player only by "exactly their RTR ID or exactly their
  // email" (REG-153b). Only they match these searches, so any result would be them, even masked.
  await setVisibility(who, 'always_private')
  for (const [by, typed] of Object.entries(searches)) {
    const answer = await lookup(queue, typed)
    expect(answer.players, `${by}, always_private`).toHaveLength(0)
    expect(answer.savedName, `${by}, always_private`).toBeNull()
    expectNone(answer, secrets, `${by}, always_private`)
  }
})

test("REG-153b another club's Player lookup finds an Always private player by exact RTR ID and by exact email", async () => {
  const { join } = await newClub('lookup by key')
  const who = await join('Violeta', 'Ocampo')
  const { queue } = await licensedClub(owner(), 'privacy finds by key')
  using(queue)
  await setVisibility(who, 'always_private')
  // D-2026-12-26-02. It says that they are found, not which name the result shows, so no name is checked.
  for (const typed of [who.rtrId, who.email]) {
    const { players } = await lookup(queue, typed)
    expect(players, typed).toHaveLength(1)
    expect(players[0], typed).toMatchObject({
      id: who.playerId,
      rtrId: who.rtrId,
      identity: 'registered',
    })
  }
})

test("REG-155 with Hide me on, another club's Player lookup answers the exact email and exact RTR ID as if they belonged to nobody", async () => {
  const { join } = await newClub('lookup hidden')
  const who = await join('Wenceslao', 'Pascual')
  // A club that has not saved them: one that did gets their saved name.
  const { queue } = await licensedClub(owner(), 'privacy finds nobody')
  using(queue)
  // No player can hold this RTR ID: there is no month or day 00, and numbers start at 1.
  const nobody = { email: `e2e-nobody-${unique()}@rotra.test`, rtrId: 'RTR-PH-CEB-000000-0000' }
  for (const rtrId of [who.rtrId, nobody.rtrId])
    expect(rtrId).toMatch(/^RTR-[A-Z]{2}-[A-Z]{3}-\d{6}-\d{4,}$/)

  const askNobody = async (when: string) => {
    const replies = {
      email: await sendLookup(queue, nobody.email),
      rtrId: await sendLookup(queue, nobody.rtrId),
    }
    for (const [key, reply] of Object.entries(replies)) {
      expectStatus(reply, 200, `nobody's ${key}, ${when}`)
      expect(reply.body, `nobody's ${key}, ${when}`).toMatchObject({ savedName: null, players: [] })
    }
    return replies
  }
  for (const key of ['email', 'rtrId'] as const) {
    const found = await sendLookup(queue, who[key])
    expectStatus(found, 200, `${key}, before`)
    expect(found.body.players, `${key}, before`).toHaveLength(1)
    expect(found.body.players[0]?.id, `${key}, before`).toBe(who.playerId)
  }
  const before = await askNobody('before')

  // [identity, Hide from Player Information] "clubs can't find the player in Queue's Add player › Player
  // Information lookup": any difference from nobody's answer would tell the club that the account exists.
  await save(who.client, 'hiddenFromDirectory', true)
  const hidden = {
    email: await sendLookup(queue, who.email),
    rtrId: await sendLookup(queue, who.rtrId),
  }
  const after = await askNobody('after')
  await test.info().attach('lookup answers', {
    body: JSON.stringify({ hidden, before, after }, null, 2),
    contentType: 'application/json',
  })
  for (const key of ['email', 'rtrId'] as const)
    for (const [when, reply] of Object.entries({ before: before[key], after: after[key] })) {
      const where = `${key}: hidden ${shown(hidden[key])}, nobody ${when} ${shown(reply)}`
      expect.soft(hidden[key].status, where).toBe(reply.status)
      expect.soft(hidden[key].body, where).toEqual(reply.body)
    }
})

// ---------- The three together ----------

test('REG-145b changing profile visibility, phone privacy or Hide me leaves the other two as they were', async () => {
  const who = await newPerson('Teresita', 'Mabini')
  // [identity] "the default is Private"; Hide me is "off by default".
  const expected: Privacy = await readPrivacy(who.client)
  expect(expected).toMatchObject({ profileVisibility: 'private', hiddenFromDirectory: false })

  const change = async <K extends keyof Privacy>(key: K, value: Privacy[K]) => {
    expect(expected[key], `${key} is not ${value} yet`).not.toBe(value)
    await save(who.client, key, value)
    expected[key] = value
    expect(await readPrivacy(who.client), `after ${key} -> ${value}`).toEqual(expected)
  }
  // [identity] "Visibility changes nothing about phone privacy"; Hide me "is independent of profile
  // visibility and of phone privacy". Each one changes while the others are on, and while they are off.
  await change('phoneHidden', true)
  await change('hiddenFromDirectory', true)
  await change('profileVisibility', 'public')
  await change('profileVisibility', 'always_private')
  await change('phoneHidden', false)
  await change('phoneHidden', true)
  await change('hiddenFromDirectory', false)
  await change('phoneHidden', false)
  await change('profileVisibility', 'public')
  await change('hiddenFromDirectory', true)
  await change('profileVisibility', 'private')
})
