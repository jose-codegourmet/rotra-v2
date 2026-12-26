import { type AppClient, anonymous } from '../../src/api/client.ts'
import {
  addShuttles,
  type CostInput,
  editSession,
  estimate,
  pesos,
  readCost,
} from '../../src/api/costs-stock.ts'
import type { Discount, MoneySession, Person } from '../../src/api/discounts-refunds.ts'
import {
  addPlayer,
  addToWaitlist,
  type PaymentStatus,
  readRoster,
  type SharedSession,
  sendPaymentStatus,
  sharedSession,
} from '../../src/api/public-payment-status.ts'
import { e164, visitor } from '../../src/api/registration.ts'
import {
  licensedClub,
  newEmail,
  registerPlayer,
  savedDetails,
  sendFound,
  sendNew,
} from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * The payment status of a Queue Session as its public page reads it, with no sign-in.
 *
 * Sources, named at each test with their lines:
 * - [financials] docs/business_logic/product/queue/modules/financials/README.md
 * - [players] docs/business_logic/product/queue/modules/players/README.md
 * - D-2026-11-22-02 docs/mvp/decisions/2026-11-22.md (the share and its public read)
 * - D-2026-12-15-03 docs/mvp/decisions/2026-12-15.md (discounts)
 *
 * A value that must not be shown is first read back by someone who may see it, then looked for in the
 * whole answer. An amount is looked for in pesos: its digits are in the centavos too (₱376 is 37600). The
 * hidden amounts are chosen so that none of them is part of an amount the answer does show.
 */

const FEE = pesos(437)
const customFee = (fee: number) => estimate({ paymentMode: 'custom', customFeePerHead: fee })
const fixed = (amount: number): Discount => ({ type: 'fixed', value: pesos(amount) })
const percent = (value: number): Discount => ({ type: 'percent', value })

let admin: AppClient
/** A signed-out visitor on each app that has the public session page's reads. */
let visitors: AppClient[] = []
test.beforeAll(async () => {
  admin = await asAdmin()
  visitors = [await visitor(), await anonymous('queue')]
})
let clients: AppClient[] = []
let sessions: MoneySession[] = []
test.afterEach(async () => {
  try {
    // A test that failed between Start and the end leaves an Active session.
    for (const money of sessions)
      if ((await money.api.readSession(money.id)).session.state === 'active')
        await money.markInvalid()
    for (const client of clients) await client.dispose()
  } finally {
    clients = []
    sessions = []
    await resetClock()
  }
})
test.afterAll(async () => {
  for (const client of [admin, ...visitors]) await client?.dispose()
  await resetClock()
})

async function newClub(label: string) {
  const club = await licensedClub(admin, `payment status ${label}`)
  clients.push(club.queue)
  return club
}
async function prepare(queue: AppClient, courts: number, costEstimate: CostInput) {
  const session = await sharedSession(queue, 'Reg V night', courts, costEstimate)
  sessions.push(session.money)
  return session
}
/** A session of a new club with these guests on its roster. */
async function withGuests<const N extends string>(
  label: string,
  { courts = 1, fee = FEE }: { courts?: number; fee?: number },
  names: readonly N[],
) {
  const { queue } = await newClub(label)
  const session = await prepare(queue, courts, customFee(fee))
  const people = {} as Record<N, Person>
  for (const name of names) people[name] = await addPlayer(session.money, { name })
  return { session, money: session.money, people }
}

/** What a visitor reads now: the same on both apps. */
async function publicRead({ slug }: Pick<SharedSession, 'slug'>) {
  const bodies: { paymentStatus: PaymentStatus | null }[] = []
  for (const client of visitors) {
    const reply = await sendPaymentStatus(client, slug)
    expect(
      reply.status,
      `${client.app}: ${JSON.stringify(reply.body)} [request ${reply.requestId}]`,
    ).toBe(200)
    bodies.push(reply.body)
  }
  const [first, second] = bodies
  if (!first) throw new Error('[e2e] no visitor')
  expect(second, 'the Queue app answers what the Player app does').toEqual(first)
  return first
}
/** The payment status in an answer that has one. */
function statusIn({ paymentStatus }: { paymentStatus: PaymentStatus | null }) {
  if (!paymentStatus) throw new Error('[e2e] the public payment status is empty')
  return paymentStatus
}
const shownStatus = async (session: Pick<SharedSession, 'slug'>) =>
  statusIn(await publicRead(session))
/** Each row's amount received, by name; "nothing recorded or 0" [financials:45] is 0. */
const receivedByName = (read: PaymentStatus) =>
  read.rows
    .map((row): [string, number] => [row.name, row.receivedMinor ?? 0])
    .sort(([a], [b]) => (a < b ? -1 : 1))
function rowOf(read: PaymentStatus, name: string) {
  const rows = read.rows.filter((row) => row.name === name)
  if (rows.length !== 1 || !rows[0])
    throw new Error(`[e2e] ${rows.length} rows are named ${name}: ${JSON.stringify(read)}`)
  return rows[0]
}

/** `answer` is the whole response body. `hidden` is what each value is, then the value as it would be written. */
function expectAbsent(answer: unknown, hidden: Record<string, string>) {
  const text = JSON.stringify(answer).toLowerCase()
  for (const [what, value] of Object.entries(hidden)) {
    expect(value.length, `${what} has a value to look for`).toBeGreaterThan(1)
    expect(text, `${what} (${value})`).not.toContain(value.toLowerCase())
  }
}
/** Amounts in centavos, as their pesos. */
const inPesos = (amounts: Record<string, number>) =>
  Object.fromEntries(Object.entries(amounts).map(([what, minor]) => [what, String(minor / 100)]))
/** Every word of these names. */
const wordsOf = (names: string[]) =>
  Object.fromEntries(
    names.flatMap((name) => name.split(' ').map((word) => [`"${word}" of ${name}`, word])),
  )

async function setDiscount(money: MoneySession, person: Person, discount: Discount | null) {
  const reply = await money.sendDiscount(person, discount)
  expect(reply.status, `${JSON.stringify(reply.body)} [request ${reply.requestId}]`).toBe(200)
}
/** The Queue Master's own read of one player's money. */
async function clubRow(money: MoneySession, person: Person) {
  const row = (await money.payments()).players.find((p) => p.clubPlayerId === person.clubPlayerId)
  if (!row) throw new Error(`[e2e] ${person.name} is not in the Payments read`)
  return row
}
const receivedFrom = async (money: MoneySession, person: Person) =>
  (await clubRow(money, person)).paid?.amount?.amountMinor

// B1. [financials:91] "a visitor-safe read returns the confirmed roster's names masked on the server, the
// amount due per player (the session fee) and the amount received per person"; D-2026-11-22-02, the same.
// The mask is [players:151-153] "Jose Adrian" → "J*** A***", "Mika" → "M***".
test('REG-132 a visitor reads the roster with masked names, the session fee and the amount received per person', async () => {
  const { session, money, people } = await withGuests('amounts', {}, [
    'Jose Adrian',
    'Mika',
    'Rosalinda Quiambao Velasco',
    'Bea-Lou Santos',
  ])
  // Paid, Partial, Reimburse, and one Unpaid [financials:45].
  await money.tick(people['Jose Adrian'])
  await money.receive(people.Mika, pesos(129))
  await money.receive(people['Rosalinda Quiambao Velasco'], pesos(500))

  const answer = await publicRead(session)
  const read = statusIn(answer)
  expect(read.amountDue, 'the session fee, in centavos').toBe(FEE)
  expect(receivedByName(read), 'received, in centavos').toEqual([
    ['B*** S***', 0],
    ['J*** A***', FEE],
    ['M***', pesos(129)],
    ['R*** Q*** V***', pesos(500)],
  ])

  // [players:156] "the full name never enters the public page payload". The Queue Master reads them in full.
  const names = (await money.payments()).players.map((p) => p.name)
  expect([...names].sort()).toEqual(Object.keys(people).sort())
  expectAbsent(answer, wordsOf(names))
})

// B1. [financials:45-46] status compares the amount received with "the current amount due"; "Changing the
// session's pricing never rewrites amounts received". The visitor's read has both as they are now.
test('REG-132b a new payment and a new session fee are in the next read', async () => {
  const { session, money, people } = await withGuests('changes', {}, ['Jose Adrian', 'Mika'])
  await money.receive(people.Mika, pesos(129))
  const rows = (jose: number, mika: number) => [
    ['J*** A***', jose],
    ['M***', mika],
  ]
  expect(receivedByName(await shownStatus(session))).toEqual(rows(0, pesos(129)))

  await money.tick(people['Jose Adrian'])
  await money.receive(people.Mika, pesos(208))
  expect(receivedByName(await shownStatus(session))).toEqual(rows(FEE, pesos(208)))

  const fee = pesos(520)
  await editSession(
    money.api,
    { sessionId: money.id, startAt: money.startAt, venueId: session.venueId },
    { ...session.plan, costEstimate: customFee(fee) },
  )
  const read = await shownStatus(session)
  expect(read.amountDue, 'the new session fee, in centavos').toBe(fee)
  expect(receivedByName(read)).toEqual(rows(FEE, pesos(208)))
})

// B1. [financials:84] "every confirmed roster person …. Waitlisted people are never in it."
test('REG-132c a waitlisted player is not in the read', async () => {
  const { session, money, people } = await withGuests('waitlist', {}, ['Jose Adrian', 'Mika'])
  await addToWaitlist(money, 'Wilfredo Zamora')
  const { roster, waitlist } = await readRoster(money)
  expect(roster.map((r) => r.id).sort()).toEqual(
    [people['Jose Adrian'].sessionPlayerId, people.Mika.sessionPlayerId].sort(),
  )
  expect(waitlist, 'the Queue Master sees who waits').toHaveLength(1)
  const waiting = await savedDetails(money.queue, waitlist[0]?.clubPlayerId ?? '')
  expect(waiting.fullName).toBe('Wilfredo Zamora')

  const answer = await publicRead(session)
  const read = statusIn(answer)
  expect(read.rows.map((row) => row.name).sort()).toEqual(['J*** A***', 'M***'])
  expectAbsent(answer, { ...wordsOf([waiting.fullName]), 'the masked name': 'W*** Z***' })
})

// B2. [financials:91] "for a discounted player only the status, with null amounts"; [financials:88] "listed
// under Paid, Partial or Unpaid by name only, with no amounts"; [financials:85] a Reimburse player is listed
// under Paid; [financials:60] type, value: "no public or Player read returns them"; D-2026-12-15-03.
test('REG-133 a discounted player shows a status and no amounts, and the discount is nowhere in the read', async () => {
  const { session, money, people } = await withGuests('discounts', { courts: 2 }, [
    'Alma Paredes',
    'Benito Marquez',
    'Carlo Umali',
    'Dalisay Ocampo',
    'Ernesto Tolentino',
    'Felisa Navarro',
  ])
  const paid = people['Alma Paredes']
  const partial = people['Benito Marquez']
  const unpaid = people['Carlo Umali']
  const over = people['Dalisay Ocampo']
  await setDiscount(money, paid, fixed(61))
  await setDiscount(money, partial, percent(15))
  await setDiscount(money, unpaid, fixed(61))
  await setDiscount(money, over, percent(15))

  // The discounted amounts due, read back as what a tick records [financials:55]: 437 − 61 = 376, and 85% of
  // 437 is 371.45, up to 372.
  await money.tick(paid)
  await money.tick(partial)
  const fixedDue = await receivedFrom(money, paid)
  const percentDue = await receivedFrom(money, partial)
  expect([fixedDue, percentDue], 'in centavos').toEqual([pesos(376), pesos(372)])
  await money.receive(partial, pesos(129))
  // Above their own amount due and below the session fee: Paid only against their own.
  await money.receive(over, pesos(405))
  await money.tick(people['Ernesto Tolentino'])
  await money.receive(people['Felisa Navarro'], pesos(208))

  const club = await money.payments()
  const discounts = await Promise.all(
    [paid, partial, unpaid, over].map(async (person) => (await clubRow(money, person)).discount),
  )
  expect(discounts).toEqual([fixed(61), percent(15), fixed(61), percent(15)])
  expect(await receivedFrom(money, partial)).toBe(pesos(129))
  expect(await receivedFrom(money, over)).toBe(pesos(405))
  expect(club.totals, 'in centavos').toMatchObject({
    collected: pesos(376 + 129 + 405 + 437 + 208),
    stillDue: pesos(372 - 129 + 376 + 437 - 208),
  })

  const answer = await publicRead(session)
  const read = statusIn(answer)
  expect(read.rows).toHaveLength(6)
  for (const [name, status] of [
    ['A*** P***', 'paid'],
    ['B*** M***', 'partial'],
    ['C*** U***', 'unpaid'],
    ['D*** O***', 'paid'],
  ] as const) {
    const { name: _, status: shownAs, ...rest } = rowOf(read, name)
    expect(shownAs, name).toBe(status)
    expect(rest.receivedMinor, `${name}: the amount received`).toBeNull()
    // Nothing else about their money either.
    expect(
      Object.entries(rest).filter(([, value]) => value !== null),
      name,
    ).toEqual([])
  }
  // The others keep their amounts.
  expect(rowOf(read, 'E*** T***').receivedMinor).toBe(FEE)
  expect(rowOf(read, 'F*** N***').receivedMinor).toBe(pesos(208))

  expect(read.amountDue, 'the session fee, in centavos').toBe(FEE)
  expectAbsent(answer, {
    'the percentage': '15',
    ...inPesos({
      'the fixed discount': pesos(61),
      'what 15% takes off': FEE - pesos(372),
      'the amount due after ₱61 off': pesos(376),
      'the amount due after 15% off': pesos(372),
      'what the Partial player paid': pesos(129),
      'what the overpaid player paid': pesos(405),
      // A total would give a discounted player's part away.
      collected: club.totals.collected,
      'still due': club.totals.stillDue ?? Number.NaN,
    }),
  })
})

// B2. The same rules: a read that says the status alone is the same for every discount with that status.
test('REG-133b another discount with the same status leaves the read as it was, and removing it brings the amounts back', async () => {
  const { session, money, people } = await withGuests('other discounts', {}, [
    'Alma Paredes',
    'Benito Marquez',
    'Carlo Umali',
  ])
  const discounted = Object.values(people)
  await money.receive(people['Alma Paredes'], pesos(400))
  await money.receive(people['Benito Marquez'], pesos(129))
  const statuses = async () => {
    const read = await shownStatus(session)
    return ['A*** P***', 'B*** M***', 'C*** U***'].map((name) => rowOf(read, name).status)
  }

  // ₱376, ₱284 and ₱350 due: ₱400 covers each, ₱129 none.
  let first: PaymentStatus | undefined
  for (const discount of [fixed(61), fixed(153), percent(20)]) {
    for (const person of discounted) {
      await setDiscount(money, person, discount)
      expect((await clubRow(money, person)).discount).toEqual(discount)
    }
    const read = await shownStatus(session)
    first ??= read
    expect(read, `with ${JSON.stringify(discount)}`).toEqual(first)
  }
  expect(await statuses()).toEqual(['paid', 'partial', 'unpaid'])

  // ₱10 off leaves ₱427, which ₱400 does not cover: the read does follow the discount's status.
  await setDiscount(money, people['Alma Paredes'], fixed(10))
  expect(await statuses()).toEqual(['partial', 'partial', 'unpaid'])

  for (const person of discounted) await setDiscount(money, person, null)
  expect(receivedByName(await shownStatus(session)), 'in centavos').toEqual([
    ['A*** P***', pesos(400)],
    ['B*** M***', pesos(129)],
    ['C*** U***', 0],
  ])
})

// B3. [financials:91] "carries no contacts, ids, times or costs"; D-2026-11-22-02, the same.
test('REG-134 the read has no contacts, ids, times or costs', async () => {
  const { clubId, queue } = await newClub('private')
  const tubes = 2
  const item = await addShuttles(queue, {
    name: 'Feather tube',
    stock: 9,
    unitCostMinor: pesos(271),
  })
  const session = await prepare(queue, 1, {
    courtFeePerCourtHour: pesos(613),
    entranceFeePerHead: pesos(89),
    paymentMode: 'custom',
    customFeePerHead: FEE,
    shuttles: [{ inventoryItemId: item.id, tubes }],
  })
  const { money, slug } = session

  // A registered player and an unclaimed one, who have contacts, and two guests.
  const registered = await registerPlayer({ fullName: 'Gregorio Halili', nickname: 'Goryo' })
  clients.push(registered.client)
  // The nickname and the ids are from the registered player's own profile read.
  const { playerId, rtrId, nickname } = registered.profile
  expect(nickname).toBe('Goryo')
  const found = await sendFound(queue, playerId)
  expect(found.status, JSON.stringify(found.body)).toBe(201)
  const email = newEmail()
  const added = await sendNew(queue, { name: 'Imelda Jacinto', nickname: 'Meldy', email })
  expect(added.status, JSON.stringify(added.body)).toBe(201)
  const people = [
    await addPlayer(money, { clubPlayerId: found.body.clubPlayerId }),
    await addPlayer(money, { clubPlayerId: added.body.clubPlayerId }),
    await addPlayer(money, { name: 'Katrina Lagman' }),
    await addPlayer(money, { name: 'Noel Ybarra' }),
  ] as const
  await money.tick(people[0])
  await money.receive(people[1], pesos(129))

  // Contacts: the club reads the unclaimed player's email. It never reads a phone number, only that there
  // is one, so the registered player reads their own.
  const details = await savedDetails(queue, added.body.clubPlayerId)
  expect(details.profile?.email).toBe(email)
  const { account } = await registered.client.get<{ account: { email: string; phone: string } }>(
    '/api/me/account',
  )
  expect(account).toMatchObject({
    email: registered.typed.email,
    phone: e164(registered.typed.phone),
  })

  // Costs: court 613 × 1 court × 2 hours, entrance 89 × 4, shuttles 271 × 2, and the share of the total.
  const cost = await readCost(queue, money.id)
  expect(cost.input).toMatchObject({
    courtFeePerCourtHour: pesos(613),
    entranceFeePerHead: pesos(89),
  })
  expect(cost.estimate, 'in centavos').toMatchObject({
    court: pesos(1226),
    entrance: pesos(356),
    shuttle: pesos(542),
    total: pesos(2124),
    breakEven: pesos(531),
    result: { kind: 'loss', amount: pesos(376) },
  })

  // Times: when each payment was recorded and each slot was given, and the planned start.
  const club = await money.payments()
  const paidAt = club.players.flatMap((p) => (p.paid ? [p.paid.at] : []))
  expect(paidAt).toHaveLength(2)
  const { roster } = await readRoster(money)
  expect(roster).toHaveLength(4)
  const planned = (await money.api.readSession(money.id)).session
  const times = Object.fromEntries(
    [
      ...paidAt.map((at) => ['a payment time', at] as const),
      ...roster.map((r) => ['a slot time', r.confirmedAt] as const),
      ['the planned start', new Date(planned.scheduledStartAt).toISOString()] as const,
    ].flatMap(([what, at], i) => {
      const ms = Date.parse(at)
      expect(ms, `${what}: ${at}`).toBeGreaterThan(0)
      return [
        [`${what} ${i}, its date`, at.slice(0, 10)],
        [`${what} ${i}, its hour and minute`, at.slice(11, 16)],
        [`${what} ${i}, in seconds`, String(Math.floor(ms / 1000))],
      ]
    }),
  )

  const answer = await publicRead({ slug })
  const read = statusIn(answer)
  expect(read.amountDue, 'the session fee, in centavos').toBe(FEE)
  expect(receivedByName(read), 'in centavos').toEqual([
    ['G*** H***', FEE],
    ['I*** J***', pesos(129)],
    ['K*** L***', 0],
    ['N*** Y***', 0],
  ])
  expectAbsent(answer, {
    ...wordsOf(club.players.map((p) => p.name)),
    'the registered nickname': nickname ?? '',
    "the unclaimed player's nickname": details.nickname ?? '',
    "the unclaimed player's email": email,
    "the registered player's email": account.email,
    // Without +63, so the 09… form is found too.
    "the registered player's phone": account.phone.slice(3),
    'the RTR ID': rtrId,
    'the ROTRA player id': playerId,
    'the session id': planned.id,
    'the club id': clubId,
    'the venue id': session.venueId,
    'the inventory item id': item.id,
    ...Object.fromEntries(
      club.players.flatMap((p) => [
        [`${p.name}'s saved player id`, p.clubPlayerId],
        [`${p.name}'s roster id`, p.sessionPlayerId],
      ]),
    ),
    ...times,
    ...inPesos({
      'the court fee': cost.input?.courtFeePerCourtHour ?? 0,
      'the entrance fee': cost.input?.entranceFeePerHead ?? 0,
      'the cost of a tube': item.unitCostMinor,
      'the court cost': cost.estimate?.court ?? 0,
      'the entrance cost': cost.estimate?.entrance ?? 0,
      'the shuttle cost': cost.estimate?.shuttle ?? 0,
      'the total cost': cost.estimate?.total ?? 0,
      'the break-even share': cost.estimate?.breakEven ?? 0,
      'the loss': cost.estimate?.result.amount ?? 0,
    }),
  })
})

/** A session with one Paid, one discounted and one Unpaid player, which a visitor reads. */
async function sharedAndRead(label: string) {
  const { session, money, people } = await withGuests(label, {}, [
    'Jose Adrian',
    'Mika',
    'Rosalinda Velasco',
  ])
  await money.tick(people['Jose Adrian'])
  await setDiscount(money, people.Mika, fixed(61))
  const read = await shownStatus(session)
  expect(read.rows.map((row) => row.name).sort()).toEqual(['J*** A***', 'M***', 'R*** V***'])
  expect(rowOf(read, 'J*** A***').receivedMinor, 'in centavos').toBe(FEE)
  return { session, money, people, read }
}

// B4. [financials:91] "It returns nothing for a cancelled or invalid session"; [financials:84] "Cancelled and
// invalid sessions have no share".
test('REG-135 the read returns nothing once the session is cancelled', async () => {
  const { session, money, people } = await sharedAndRead('cancelled')
  await money.cancel()
  // Straight after the cancel: the answer of a moment ago is not served again.
  expect(await publicRead(session)).toEqual({ paymentStatus: null })

  expect((await money.api.readSession(money.id)).session.state).toBe('cancelled')
  // [financials:64] the marks stay on the club's record, so there was something to leave out.
  expect(await receivedFrom(money, people['Jose Adrian']), 'in centavos').toBe(FEE)
})

// B4. The same rules, for a session marked invalid while it runs.
test('REG-135b the read returns nothing once the session is marked invalid', async () => {
  const { session, money, read } = await sharedAndRead('invalid')
  await setClock(money.startAt)
  await money.api.startSession(money.id)
  expect((await money.api.readSession(money.id)).session.state).toBe('active')
  // Starting changes nothing here, so only the invalid state empties the read.
  expect(await shownStatus(session)).toEqual(read)

  await money.markInvalid()
  expect(await publicRead(session)).toEqual({ paymentStatus: null })
  expect((await money.api.readSession(money.id)).session.state).toBe('invalid')
})
