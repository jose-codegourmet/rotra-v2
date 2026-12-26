import type { AppClient } from '../../src/api/client.ts'
import { addShuttles, estimate, pesos, readCost } from '../../src/api/costs-stock.ts'
import {
  type Face,
  PageClub,
  type Person,
  type SessionPage,
  type SignedInPerson,
  setVisibility,
  withoutTimes,
} from '../../src/api/session-page-privacy.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Who sees what on the public session page: a visitor, a signed-in Player, and what only the Queue
 * Master sees.
 *
 * Sources, named at each expectation:
 * - [players] docs/business_logic/product/queue/modules/players/README.md, with its section
 * - [queueing], [matches], [financials]: the README.md of those modules beside it
 * - D-… docs/mvp/decisions/. D-2026-11-25-05 (whole roster for every signed-in Player, the name rule on
 *   the waitlist) and D-2026-12-09-02 (a signed-in Player sees guests' names too) replace the older
 *   lines of [players] that say otherwise
 *
 * Every person has a token of their own in each word of their name and nickname, so one search of a
 * whole answer finds any part of either. The Queue Master's own reads give the names and values first.
 *
 * Not checked here: names in published standings and awards (nothing is published), pictures, banners.
 */

let admin: AppClient | undefined
let club: PageClub | undefined

test.beforeAll(async () => {
  // An earlier spec may have left the clock ahead.
  await resetClock()
  admin = await asAdmin()
})
test.afterEach(async () => {
  try {
    await club?.close()
  } finally {
    club = undefined
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
})

async function newClub(label: string) {
  if (!admin) throw new Error('[e2e] no Admin session')
  club = await PageClub.add(admin, label)
  return club
}

/** One of each: registered with every profile visibility, unclaimed, and two guests. */
async function oneOfEach(of: PageClub) {
  return {
    open: await of.registered('Ana Bautista', 'Annie', 'public'),
    closed: await of.registered('Carlo Dizon', 'Caloy', 'private'),
    hidden: await of.registered('Elena Flores', 'Ellie', 'always_private'),
    unclaimed: await of.added('Gina Hizon', { nickname: 'Gigi', email: true }),
    guest: await of.added('Ivan Jose Katigbak', { nickname: 'Ivy' }),
    oneWord: await of.added('Mika'),
  }
}

/** Compares lists of people whatever their order: a batch of adds has one time, so its order is not set. */
const byName = <T extends { name: string }>(people: T[]) =>
  [...people].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
const names = (people: { name: string }[]) => people.map(({ name }) => name).sort()
const maskedNames = (people: Person[]) => people.map(({ masked }) => masked).sort()

/** The Queue Master, who may see them, reads these full names on the roster. */
async function expectOnRoster(page: SessionPage, people: Person[]) {
  expect((await page.roster()).map((entry) => entry.nameSnapshot).sort()).toEqual(
    people.map(({ fullName }) => fullName).sort(),
  )
}

/** Nothing of these people's names, nicknames or player IDs anywhere in the answer. */
function expectNobodyNamed(answer: unknown, people: Person[]) {
  const text = JSON.stringify(answer).toLowerCase()
  for (const { token, fullName, playerId, rtrId } of people) {
    expect(text, fullName).not.toContain(token)
    if (playerId) expect(text, fullName).not.toContain(playerId)
    if (rtrId) expect(text, fullName).not.toContain(rtrId.toLowerCase())
  }
}

/** How a signed-in Player sees someone: in full, with the nickname under the name. */
const inFull = ({ fullName, nickname }: Person) => ({ name: fullName, nickname, masked: false })
/** How everyone but themself sees an Always private player. */
const maskedOnly = ({ masked }: Person) => ({
  name: masked,
  nickname: null,
  rtrId: null,
  masked: true,
})
type Shown = Partial<SignedInPerson> & { name: string }
function expectShown(shown: SignedInPerson[], expected: Shown[]) {
  expect(shown).toHaveLength(expected.length)
  expect(byName(shown)).toMatchObject(byName(expected))
}

test('REG-125 a visitor sees every participant as first letters only, with no name, nickname or player ID', async () => {
  const of = await newClub('visitor')
  const people = Object.values(await oneOfEach(of))
  const page = await of.prepare({ roster: people })
  await expectOnRoster(page, people)
  expect(people.map(({ identity }) => identity)).toEqual([
    ...['registered', 'registered', 'registered'],
    ...['unclaimed', 'guest', 'guest'],
  ])

  // [players, Public participant names] "Each whitespace-separated word becomes its first letter plus a
  // fixed `***`"; D-2026-12-09-02 "Visitors who are not signed in still see every name masked".
  const seen = await page.visitorPage()
  expect(seen.participantCount).toBe(people.length)
  expect(names(seen.participants)).toEqual(
    ['A*** B***', 'C*** D***', 'E*** F***', 'G*** H***', 'I*** J*** K***', 'M***'].sort(),
  )
  // [same section] "the full name never enters the public page payload".
  expectNobodyNamed(seen, people)
})

test("REG-125b a visitor's page stays masked after a signed-in Player opened it, while Active and after Session done", async () => {
  const of = await newClub('shared copy')
  const { open, closed, hidden, guest } = await oneOfEach(of)
  const people = [open, closed, hidden, guest]
  const page = await of.prepare({ roster: people })

  // The Player reads first, on the same route and on their own: the visitor may get a copy made for them.
  await page.pageAs(open.client)
  expect(JSON.stringify(await page.access(open.client))).toContain(guest.fullName)
  // [players, Public participant names] the same rule in every state of the session.
  const expectMasked = async (
    status: string,
    seen: Awaited<ReturnType<typeof page.sharedPage>>,
  ) => {
    // The state itself shows that this is not an older copy.
    expect(seen.status).toBe(status)
    expect(names(seen.participants)).toEqual(maskedNames(people))
    expectNobodyNamed(seen, people)
  }
  await expectMasked('prepared', await page.sharedPage())

  await page.start()
  await page.addMatch([open, closed, hidden, guest])
  const matchId = await page.playFirst()
  await expectMasked('active', await page.visitorPage())

  await page.matchDone(matchId)
  await page.sessionDone()
  await expectMasked('completed', await page.visitorPage())
})

test("REG-126 a signed-in Player with no slot sees every participant's name and nickname, guests included", async () => {
  const of = await newClub('signed in')
  const { hidden, ...others } = await oneOfEach(of)
  const outsider = await of.outsider()
  const page = await of.prepare({ roster: [hidden, ...Object.values(others)] })

  const access = await page.access(outsider)
  expect(access.inSession).toBe(false)
  // D-2026-12-09-02 "Every name for a signed-in Player": registered (Public and Private), unclaimed and
  // guest, with the nickname; "Always private is the one exception".
  expectShown(access.participants, [...Object.values(others).map(inFull), maskedOnly(hidden)])
})

test('REG-126b an Always private player is masked for every other signed-in Player and named for themself', async () => {
  const of = await newClub('always private')
  const subject = await of.registered('Elena Flores', 'Ellie')
  const other = await of.registered('Ana Bautista', 'Annie')
  const outsider = await of.outsider()
  const page = await of.prepare({ roster: [subject, other] })

  // While the profile is Private, both see them in full: these viewers can see a name here.
  for (const viewer of [outsider, other.client])
    expectShown((await page.access(viewer)).participants, [inFull(subject), inFull(other)])

  await setVisibility(subject.client, 'always_private')

  // D-2026-12-09-02 "An always-private player stays masked for everyone but themselves"; the signed-in
  // name rule is "full name, nickname and RTR ID" (D-2026-11-25-05).
  for (const viewer of [outsider, other.client]) {
    const reads = await page.signedIn(viewer)
    expectShown(reads.access.participants, [maskedOnly(subject), inFull(other)])
    const text = JSON.stringify(reads)
    expect(text).not.toContain(subject.token)
    expect(text).not.toContain(subject.rtrId)
  }
  expectShown((await page.access(subject.client)).participants, [
    { ...inFull(subject), rtrId: subject.rtrId, isViewer: true },
    inFull(other),
  ])
})

test('REG-126c the same names on Courts now, the Queue, My night, Request a match and Match history', async () => {
  const of = await newClub('live names')
  const viewer = await of.registered('Ana Bautista', 'Annie')
  const hidden = await of.registered('Elena Flores', 'Ellie', 'always_private')
  const unclaimed = await of.added('Gina Hizon', { nickname: 'Gigi', email: true })
  const guest = await of.added('Ivan Katigbak')
  const page = await of.prepare({ roster: [viewer, hidden, unclaimed, guest] })
  await page.start()
  await page.addMatch([viewer, hidden, unclaimed, guest])

  const first = ({ fullName }: Person) => fullName.split(' ')[0] as string
  const named = (person: Person) => ({ name: first(person), masked: false })
  // The order inside a team is not a rule: both sides of each comparison are sorted by name.
  const teamA = byName([named(viewer), { name: 'E***', masked: true }])
  const opponents = byName([named(unclaimed), named(guest)])
  const sorted = <T extends { teamA: Face[]; teamB: Face[] }>(matches: T[] = []) =>
    matches.map((match) => ({ ...match, teamA: byName(match.teamA), teamB: byName(match.teamB) }))
  const teamUp = <T extends { opponents: Face[] }>(mine: T | null) =>
    mine && { ...mine, opponents: byName(mine.opponents) }
  const around = { partners: [{ name: 'E***', masked: true }], opponents }

  // D-2026-12-09-02 names each of these places: "Courts now, the Queue, My night's queued match, Request
  // a match". Lineups carry first names.
  const waiting = await page.signedIn(viewer.client)
  expect(sorted(waiting.access.queue)).toMatchObject([{ teamA, teamB: opponents }])
  expect(teamUp(waiting.myNight.inQueue)).toMatchObject({ position: 1, ...around })
  expect(names(waiting.options?.players ?? [])).toEqual(
    [hidden.masked, unclaimed.fullName, guest.fullName].sort(),
  )

  const matchId = await page.playFirst()
  const playing = await page.signedIn(viewer.client)
  expect(sorted(playing.access.courtsNow)).toMatchObject([
    { status: 'playing', teamA, teamB: opponents },
  ])
  expect(teamUp(playing.myNight.onCourt)).toMatchObject({ started: true, ...around })

  await page.matchDone(matchId)
  await page.sessionDone()
  const finished = await page.signedIn(viewer.client)
  // docs/screens/product/modules/queue/public-session.md, Finished sessions (D-2026-11-13-05): Match
  // history shows "faces with first names"; the name rule is "Every name for a signed-in Player" again.
  expect(sorted(finished.matchHistory?.matches)).toMatchObject([{ teamA, teamB: opponents }])

  for (const reads of [waiting, playing, finished])
    expect(JSON.stringify(reads)).not.toContain(hidden.token)
  // The Always private player's own reads do name them.
  const own = await page.signedIn(hidden.client)
  expect(sorted(own.matchHistory?.matches)).toMatchObject([
    { teamA: byName([named(viewer), named(hidden)]) },
  ])
})

test('REG-127 a visitor gets 12 participant tiles and the total count; a signed-in Player with no slot gets the whole roster', async () => {
  const of = await newClub('tiles')
  // Fourteen first letters, so each masked name is one person's.
  const people: Person[] = []
  for (const name of [
    ...['Alon', 'Bing', 'Cora', 'Dino', 'Edna', 'Fely', 'Gil'],
    ...['Hugo', 'Ines', 'Jun', 'Kiko', 'Luz', 'Mika', 'Nilo'],
  ])
    people.push(await of.added(name))
  const outsider = await of.outsider()
  const page = await of.prepare({ roster: people })
  await expectOnRoster(page, people)

  // [players, Player access from the session link] "at most 12 participant tiles, plus the total count";
  // D-2026-11-25-05 "Visitors keep the 12-tile cap".
  const seen = await page.visitorPage()
  expect(seen.participantCount).toBe(14)
  expect(seen.participants).toHaveLength(12)
  expect(new Set(names(seen.participants)).size).toBe(12)
  expect(maskedNames(people)).toEqual(expect.arrayContaining(names(seen.participants)))
  // The two without a tile are not named either.
  expectNobodyNamed(seen, people)

  // D-2026-11-25-05 "A signed-in Player sees the whole roster, whether or not they hold a slot".
  const access = await page.access(outsider)
  expect(access.inSession).toBe(false)
  expectShown(access.participants, people.map(inFull))
})

test('REG-128 a visitor sees everyone on the waitlist as first letters only', async () => {
  const of = await newClub('waitlist visitor')
  const { oneWord, ...others } = await oneOfEach(of)
  const waiting = Object.values(others)
  const page = await of.prepare({ roster: [oneWord], waitlist: waiting })

  // [players, Public participant names] "This applies to confirmed participants and the waitlist".
  const seen = await page.visitorPage()
  expect(names(seen.participants)).toEqual(['M***'])
  expect(names(seen.waitlist)).toEqual(maskedNames(waiting))
  expectNobodyNamed(seen, [oneWord, ...waiting])
})

test('REG-128b a signed-in Player sees the names on the waitlist, except an Always private player who sees only their own', async () => {
  const of = await newClub('waitlist signed in')
  const { hidden, oneWord, ...others } = await oneOfEach(of)
  const outsider = await of.outsider()
  const waiting = Object.values(others)
  const page = await of.prepare({ roster: [oneWord], waitlist: [hidden, ...waiting] })

  // D-2026-11-25-05 "The signed-in name rule … also applies to the waitlist"; D-2026-12-09-02 names the
  // Waitlist and adds guests.
  for (const viewer of [outsider, others.open.client]) {
    const reads = await page.signedIn(viewer)
    expectShown(reads.access.waitlist, [...waiting.map(inFull), maskedOnly(hidden)])
    const text = JSON.stringify(reads)
    expect(text).not.toContain(hidden.token)
    expect(text).not.toContain(hidden.rtrId)
  }
  // "masked for everyone but themselves".
  expectShown((await page.access(hidden.client)).waitlist, [
    ...waiting.map(inFull),
    { ...inFull(hidden), rtrId: hidden.rtrId, isViewer: true },
  ])
})

/** Two Players and two guests, a Player with no slot, and a session with the four of them. */
async function fourPlaying(label: string, costEstimate?: ReturnType<typeof estimate>) {
  const of = await newClub(label)
  const four: [Person, Person, Person, Person] = [
    await of.registered('Ana Bautista', 'Annie'),
    await of.registered('Carlo Dizon', 'Caloy'),
    await of.added('Gina Hizon'),
    await of.added('Ivan Katigbak'),
  ]
  const [player, partner] = four as [
    Awaited<ReturnType<PageClub['registered']>>,
    Awaited<ReturnType<PageClub['registered']>>,
    Person,
    Person,
  ]
  const outsider = await of.outsider()
  const page = await of.prepare({ roster: four, costEstimate })
  /** The page for a visitor, and every read of two Players in the session and one who is not. */
  const everyRead = async () => ({
    visitor: await page.visitorPage(),
    player: await page.signedIn(player.client),
    partner: await page.signedIn(partner.client),
    outsider: await page.signedIn(outsider),
  })
  return { of, four, player, page, everyRead }
}

test('REG-129 a prepared match shows to no visitor and no Player until Start session', async () => {
  const { four, page, everyRead } = await fourPlaying('prepared')
  const before = await everyRead()

  const prepared = await page.addMatch(four)
  expect(await page.matches()).toMatchObject([{ id: prepared.id, state: 'waiting' }])

  // [queueing, Prepared matches] "Private until Start: prepared matches, and anything counted from them,
  // show only to the club account. The session page, My night and the match page show nothing of them."
  const after = await everyRead()
  // The visitor's copy was built after the match was added, and nothing else in any answer moved.
  expect(after.visitor.lastSyncedAt).toBeGreaterThan(before.visitor.lastSyncedAt)
  expect(withoutTimes(after)).toEqual(withoutTimes(before))
  for (const reads of [after.player, after.partner, after.outsider]) {
    expect(reads.access.queue).toEqual([])
    expect(reads.access.courtsNow).toEqual([])
    expect(reads.myNight).toMatchObject({ inQueue: null, onCourt: null })
  }
  expect(JSON.stringify(after)).not.toContain(prepared.id)

  // The same reads show it once the session has started.
  await page.start()
  const live = await everyRead()
  for (const reads of [live.player, live.partner, live.outsider])
    expect(reads.access.queue).toMatchObject([{ matchNo: prepared.matchNo }])
  expect(live.player.myNight.inQueue).toMatchObject({ position: 1 })
  expect(live.partner.myNight.inQueue).toMatchObject({ position: 1 })
})

test('REG-130 Handicap shows to no visitor and no Player, the marked player included', async () => {
  const { four, player, page, everyRead } = await fourPlaying('handicap')
  const spots = ['lower_back', 'left_knee']
  /** The marked spots as codes or as words. */
  const marked = /lower[\s_-]?back|left[\s_-]?knee/i

  // [players, Handicap tonight] "Never shown on the public page, in the Player app, in results".
  const expectHidden = async (before: Awaited<ReturnType<typeof everyRead>>) => {
    const after = await everyRead()
    expect(after.visitor.lastSyncedAt).toBeGreaterThan(before.visitor.lastSyncedAt)
    expect(JSON.stringify(after)).not.toMatch(marked)
    expect(withoutTimes(after)).toEqual(withoutTimes(before))
  }
  // Before Start (owner, November 27, 2026).
  const unmarked = await everyRead()
  expect(await page.setHandicap(player, spots)).toEqual(spots)
  await expectHidden(unmarked)

  // During play: cleared, then marked again with a match waiting.
  await page.start()
  await page.addMatch(four)
  expect(await page.setHandicap(player, [])).toEqual([])
  const cleared = await everyRead()
  expect(cleared.player.myNight.inQueue).toMatchObject({ position: 1 })
  expect(await page.setHandicap(player, spots)).toEqual(spots)
  await expectHidden(cleared)
  // Not checked after Session done: Go clears the spots then, so there is nothing left to hide.
})

test('REG-130b Almost done shows to no visitor and no Player, those on the court included', async () => {
  const { four, page, everyRead } = await fourPlaying('almost done')
  await page.start()
  await page.addMatch(four)
  const matchId = await page.playFirst()
  const before = await everyRead()

  const almostDoneAt = (await page.almostDone(matchId))?.almostDoneAt
  if (!almostDoneAt) throw new Error('[e2e] the Queue Master does not see Almost done')
  // [matches, Almost done] "It is a live aid for the Queue Master only; players, the public page and
  // results never show it."
  const after = await everyRead()
  expect(after.visitor.lastSyncedAt).toBeGreaterThan(before.visitor.lastSyncedAt)
  expect(after.player.access.courtsNow).toMatchObject([{ status: 'playing' }])
  expect(JSON.stringify(after)).not.toContain(almostDoneAt)
  expect(withoutTimes(after)).toEqual(withoutTimes(before))
  // Not checked after Match done: Go clears the time then, so there is nothing left to hide.
})

test('REG-131 the session page shows the payment per player and none of the cost lines or break-even', async () => {
  const of = await newClub('costs')
  const people = [
    await of.registered('Ana Bautista', 'Annie'),
    await of.registered('Carlo Dizon', 'Caloy'),
    await of.added('Gina Hizon'),
    await of.added('Ivan Katigbak'),
  ] as const
  const outsider = await of.outsider()
  const item = await addShuttles(of.queue, {
    name: 'Feather Tube Reg U',
    stock: 20,
    unitCostMinor: pesos(613),
  })
  // Whole pesos (Go refuses less), each an amount that nothing else on the page equals.
  const costEstimate = estimate({
    courtFeePerCourtHour: pesos(733),
    entranceFeePerHead: pesos(1047),
    paymentMode: 'custom',
    customFeePerHead: pesos(1301),
    shuttles: [{ inventoryItemId: item.id, tubes: 3 }],
  })
  const page = await of.prepare({ roster: [...people], costEstimate })

  const cost = await readCost(of.queue, page.id)
  if (!cost.estimate) throw new Error('[e2e] the Queue Master sees no estimate')
  const { perHead, court, shuttle, entrance, total, breakEven, collect, result } = cost.estimate
  expect(perHead).toBe(pesos(1301))
  expect(cost.input).toMatchObject(costEstimate)
  const hidden = {
    'court fee': pesos(733),
    'entrance fee': pesos(1047),
    'cost per tube': item.unitCostMinor,
    ...{ court, shuttle, entrance, total, breakEven, collect },
    'profit or loss': result.amount,
  }

  // [financials, Where it appears] "Cost lines, break-even math and payment states are not shown on the
  // public session page … The payment per player alone appears"; D-2026-11-25-05 "The cost lines and the
  // estimate are never sent".
  const expectPaymentOnly = async (status: string) => {
    const visitor = await page.visitorPage()
    expect(visitor).toMatchObject({ status, amountDuePerPlayer: perHead })
    const player = await page.signedIn(people[0].client)
    for (const reads of [visitor, player, await page.signedIn(outsider)]) {
      const text = JSON.stringify(reads)
      expect(text).not.toContain(item.id)
      expect(text).not.toContain(item.name)
      for (const [what, centavos] of Object.entries(hidden)) {
        expect(centavos, what).not.toBe(perHead)
        expect(text, `${what}, in centavos`).not.toMatch(alone(String(centavos)))
        expect(text, `${what}, in pesos`).not.toMatch(alone(String(centavos / 100)))
      }
    }
  }
  await expectPaymentOnly('prepared')
  await page.start()
  await page.addMatch([...people])
  await expectPaymentOnly('active')
  await page.matchDone(await page.playFirst())
  await page.sessionDone()
  await expectPaymentOnly('completed')
})

/** The number by itself (with or without a comma for thousands), not digits inside a time or an ID. */
const alone = (number: string) => {
  const digits = number.replace('.', '\\.').replace(/^(\d+)(\d{3})(?!\d)/, '$1,?$2')
  return new RegExp(`(?<![0-9a-f.-])${digits}(?![0-9a-f-])`)
}
