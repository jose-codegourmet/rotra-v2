import type { ApiReply, AppClient } from '../../src/api/client.ts'
import type { Refusal } from '../../src/api/clubs.ts'
import {
  type Discount,
  HOURS,
  type MoneySession,
  moneySession,
  type Payments,
  type Person,
} from '../../src/api/discounts-refunds.ts'
import { sessionDone } from '../../src/api/licenses.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * A Queue Master's discount for one player in one session, and manual full refunds on a cancelled session.
 * ROTRA moves no money: a refund is only a record.
 *
 * Sources, named at each test with their lines:
 * - [financials] docs/business_logic/product/queue/modules/financials/README.md
 * - [Q-MONEY] docs/screens/product/modules/queue/financials-inventory.md
 * - D-2026-12-15-03 docs/mvp/decisions/2026-12-15.md (discounts)
 * - D-2026-11-22-06 docs/mvp/decisions/2026-11-22.md (refunds); it replaces the older "no refund records"
 *   rows of the open-decisions files.
 *
 * The documents speak in pesos and the API in centavos: `pesos()` turns one into the other. The Payments
 * read gives no amount due or status per player, so a player's amount due is read as what a tick records,
 * or as the part of "still due" that is theirs while everyone else owes the whole fee; a status is read from
 * the paid, partial and to-reimburse totals, with the other players' part worked out from what the test did.
 */
const pesos = (amount: number) => Math.round(amount * 100)
const fixed = (amount: number): Discount => ({ type: 'fixed', value: pesos(amount) })
const percent = (value: number): Discount => ({ type: 'percent', value })
/** For a message: the discount with its unit. */
const named = (discount: Discount | null) =>
  !discount
    ? 'no discount'
    : discount.type === 'fixed'
      ? `${discount.value} centavos off`
      : `${discount.value}% off`
const SAVED = 'the saved discount, a fixed value in centavos or a percentage'

/** [financials:54] fee × (100 − p) ÷ 100, rounded up to a whole peso, never above the fee. */
const percentDue = (fee: number, p: number) =>
  Math.min(Math.ceil((fee * (100 - p)) / 10_000) * 100, fee)

const COURT_FEE = pesos(500)
/** [financials:23] Court cost: the court fee × one court × the session's hours; nothing else is planned. */
const COST = COURT_FEE * HOURS

/** One Admin sign-in for the whole file: Go limits sign-ins per address, and the suite shares one. */
let admin: AppClient
test.beforeAll(async () => {
  admin = await asAdmin()
})
let clients: AppClient[] = []
test.afterEach(async () => {
  try {
    for (const client of clients) await client.dispose()
  } finally {
    clients = []
    await resetClock()
  }
})
test.afterAll(async () => {
  await admin?.dispose()
  await resetClock()
})

async function newSession(
  ...args: Parameters<typeof moneySession> extends [unknown, ...infer R] ? R : never
) {
  const session = await moneySession(admin, ...args)
  clients.push(session.queue)
  return session
}
const customFee = (fee: number) => ({ courtFee: COURT_FEE, fee })

function personAt(session: MoneySession, index: number) {
  const person = session.people[index]
  if (!person) throw new Error(`[e2e] no player ${index + 1}`)
  return person
}
function playerOf(read: Payments, person: Person) {
  const player = read.players.find((p) => p.clubPlayerId === person.clubPlayerId)
  if (!player) throw new Error(`[e2e] ${person.name} is not in the Payments read`)
  return player
}
const receivedFrom = (read: Payments, person: Person) =>
  playerOf(read, person).paid?.amount?.amountMinor

const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`
const inCentavos = (what: string) => `${what}, in centavos`

function expectMoney(what: string, actual: number | null | undefined, expected: number) {
  expect(actual, inCentavos(what)).toBe(expected)
}
/** The amounts are in centavos; `paid` and `partial` are players. */
function expectTotals(what: string, read: Payments, totals: Partial<Payments['totals']>) {
  expect(read.totals, `${what}: totals, amounts in centavos`).toMatchObject(totals)
}
/** The whole Payments read is as it was: every player's payment, discount and refund, and the totals. */
async function expectUnchanged(session: MoneySession, before: Payments) {
  expect(await session.payments(), inCentavos('the Payments read, unchanged')).toEqual(before)
}
function expectRefused(what: string, reply: ApiReply, status: number, code: string, field: string) {
  expect(reply.status, `${what}: ${shown(reply)}`).toBe(status)
  const { error } = reply.body as Refusal
  expect(error.code, what).toBe(code)
  expect(Object.keys(error.fields ?? {}), `${what}: ${shown(reply)}`).toEqual([field])
}
async function setDiscount(session: MoneySession, person: Person, discount: Discount | null) {
  const reply = await session.sendDiscount(person, discount)
  expect(reply.status, shown(reply)).toBe(200)
}
async function recordRefund(session: MoneySession, person: Person, amount: number) {
  const reply = await session.sendRefund(person, amount)
  expect(reply.status, shown(reply)).toBe(200)
}
/** Nobody has paid, so what is still due beyond the others' whole fees is this one player's amount due. */
async function amountDueOfOne(session: MoneySession, fee: number) {
  const read = await session.payments()
  expectTotals('nobody has paid', read, { paid: 0, partial: 0, collected: 0 })
  expectMoney('the session fee', read.amountDue, fee)
  return (read.totals.stillDue ?? Number.NaN) - (session.people.length - 1) * fee
}

// D1. [financials:54] "Amount due for that player = fee − discount, never below ₱0 (also when the fee later
// drops under a fixed discount)"; D-2026-12-15-03, Rounding.
test('REG-96 a fixed discount lowers the amount due by whole pesos, and never below ₱0 when the fee drops', async () => {
  const fee = pesos(500)
  const session = await newSession('fixed', customFee(fee))
  const player = personAt(session, 0)
  expectMoney('due with no discount', await amountDueOfOne(session, fee), fee)

  await setDiscount(session, player, fixed(50))
  expectMoney('due with ₱50 off ₱500', await amountDueOfOne(session, fee), fee - pesos(50))
  await setDiscount(session, player, fixed(500))
  expectMoney('due with the whole fee off', await amountDueOfOne(session, fee), 0)
  await setDiscount(session, player, fixed(300))
  expectMoney('due with ₱300 off ₱500', await amountDueOfOne(session, fee), fee - pesos(300))

  // The fee drops below the saved ₱300: ₱200 − ₱300 reads ₱0.
  const lower = pesos(200)
  await session.reprice(customFee(lower))
  expect(playerOf(await session.payments(), player).discount, SAVED).toEqual(fixed(300))
  expectMoney('due with ₱300 off ₱200', await amountDueOfOne(session, lower), 0)
  // [financials:53] "up to the current fee": ₱300 is now above it.
  expectRefused(
    '₱300 off ₱200',
    await session.sendDiscount(player, fixed(300)),
    422,
    'invalid',
    'discount',
  )

  const higher = pesos(600)
  await session.reprice(customFee(higher))
  expectMoney('due with ₱300 off ₱600', await amountDueOfOne(session, higher), higher - pesos(300))
})

// D1. [financials:53] "whole pesos (more than 0, up to the current fee)".
test('REG-96b a fixed discount of 0 or less, above the fee or not in whole pesos is refused', async () => {
  const fee = pesos(500)
  const session = await newSession('fixed limits', customFee(fee))
  const saved = personAt(session, 0)
  const none = personAt(session, 1)
  await setDiscount(session, saved, fixed(50))
  const before = await session.payments()
  for (const amount of [0, -1, -50, 500.5, 501, 50.5])
    for (const person of [saved, none])
      expectRefused(
        `₱${amount} off ₱500`,
        await session.sendDiscount(person, fixed(amount)),
        422,
        'invalid',
        'discount',
      )
  await expectUnchanged(session, before)
  expect(playerOf(before, saved).discount, SAVED).toEqual(fixed(50))
  expect(playerOf(before, none).discount, SAVED).toBeNull()
  expectTotals('one ₱50 discount', before, { stillDue: 4 * fee - pesos(50) })
})

// D2. [financials:54] "fee × (100 − p) ÷ 100, rounded up to a whole peso and never above the fee (15% off
// ₱333 leaves ₱284)"; D-2026-12-15-03, Rounding; [financials:53] "0 removes it".
test('REG-97 a percentage discount rounds the amount due up to a whole peso; 100% leaves ₱0 and 0% removes it', async () => {
  const fee = pesos(333)
  const session = await newSession('percent', customFee(fee))
  const player = personAt(session, 0)

  await setDiscount(session, player, percent(15))
  expectMoney('due with 15% off ₱333', await amountDueOfOne(session, fee), pesos(284))
  // 1%: 329.67 → 330. 50%: 166.50 → 167. 99%: 3.33 → 4.
  for (const p of [1, 50, 99]) {
    await setDiscount(session, player, percent(p))
    expectMoney(`due with ${p}% off ₱333`, await amountDueOfOne(session, fee), percentDue(fee, p))
  }
  await setDiscount(session, player, percent(100))
  expectMoney('due with 100% off', await amountDueOfOne(session, fee), 0)
  await setDiscount(session, player, percent(0))
  expect(playerOf(await session.payments(), player).discount, SAVED).toBeNull()
  expectMoney('due after 0%', await amountDueOfOne(session, fee), fee)

  // An exact result gains no peso: 20% off ₱500 is ₱400.
  await setDiscount(session, player, percent(20))
  await session.reprice(customFee(pesos(500)))
  expectMoney('due with 20% off ₱500', await amountDueOfOne(session, pesos(500)), pesos(400))
  // 1% off ₱10.50 is 10.395, up to ₱11: above the fee, so the fee stays the most the player owes.
  const small = pesos(10.5)
  await session.reprice(customFee(small))
  await setDiscount(session, player, percent(1))
  expectMoney('due with 1% off ₱10.50', await amountDueOfOne(session, small), small)
})

// D2. [financials:53] "a whole percentage (1 to 100; 0 removes it)"; D-2026-12-15-03 "from 0 to 100".
test('REG-97b a percentage above 100, below 0 or not whole is refused', async () => {
  const fee = pesos(333)
  const session = await newSession('percent limits', customFee(fee))
  const saved = personAt(session, 0)
  const none = personAt(session, 1)
  await setDiscount(session, saved, percent(15))
  const before = await session.payments()
  for (const p of [101, -1, 12.5, 0.5])
    for (const person of [saved, none])
      expectRefused(
        `${p}%`,
        await session.sendDiscount(person, percent(p)),
        422,
        'invalid',
        'discount',
      )
  await expectUnchanged(session, before)
  expect(playerOf(before, saved).discount, SAVED).toEqual(percent(15))
  expect(playerOf(before, none).discount, SAVED).toBeNull()
  expectTotals('one 15% discount', before, { stillDue: 3 * fee + pesos(284) })
})

// D3. [financials:55] status, still due, to reimburse, "the quick tick and Mark all paid (they record the
// discounted amount)"; the statuses are [financials:45]; paid counts Paid and Reimburse [financials:50].
test('REG-98 a tick and Mark all paid record the discounted amount, and the whole fee then reads Reimburse', async () => {
  const fee = pesos(333)
  const session = await newSession('compare', customFee(fee))
  const ticked = personAt(session, 0)
  const swept = personAt(session, 1)
  const others = session.people.slice(2)
  const tickedDue = percentDue(fee, 15)
  const sweptDue = fee - pesos(50)
  await setDiscount(session, ticked, percent(15))
  await setDiscount(session, swept, fixed(50))

  await session.tick(ticked)
  let read = await session.payments()
  expectMoney('recorded by the tick', receivedFrom(read, ticked), tickedDue)
  expectTotals('one ticked, so one Paid', read, {
    paid: 1,
    partial: 0,
    collected: tickedDue,
    toReimburse: 0,
    stillDue: sweptDue + 2 * fee,
  })

  await session.markAllPaid()
  read = await session.payments()
  expectMoney('the tick after Mark all paid', receivedFrom(read, ticked), tickedDue)
  expectMoney('recorded by Mark all paid', receivedFrom(read, swept), sweptDue)
  for (const other of others) expectMoney('recorded for the others', receivedFrom(read, other), fee)
  const collected = tickedDue + sweptDue + 2 * fee
  expectTotals('everyone Paid', read, {
    paid: 4,
    partial: 0,
    collected,
    toReimburse: 0,
    stillDue: 0,
    againstCosts: collected - COST,
  })

  // The whole fee from a discounted player is too much, by the discount.
  await session.receive(ticked, fee)
  read = await session.payments()
  expectTotals('one Reimburse', read, {
    paid: 4,
    partial: 0,
    stillDue: 0,
    toReimburse: fee - tickedDue,
  })
  await session.receive(swept, fee)
  read = await session.payments()
  expectTotals('two Reimburse', read, {
    paid: 4,
    partial: 0,
    stillDue: 0,
    toReimburse: fee - tickedDue + (fee - sweptDue),
    collected: 4 * fee,
  })
})

// D4. [financials:56] "The club absorbs it. The session fee, the break-even share and the head count never
// change, for anyone. You'd collect, profit or loss and against costs count the discounts"; [financials:29];
// D-2026-12-15-03 "The club absorbs it".
test("REG-99 the club absorbs a discount: the fee, the share and the other players' amounts stay", async () => {
  const session = await newSession('absorbed', { courtFee: COURT_FEE }, 3)
  const [player, ...others] = session.people as [Person, ...Person[]]
  // [financials:27] ₱1,000 ÷ 3 = 333.33, rounded up to ₱334.
  const share = Math.ceil(COST / 3 / 100) * 100
  expect(share, inCentavos('the share')).toBe(pesos(334))
  const estimate = { players: 3, payers: 3, total: COST, breakEven: share, perHead: share }

  const steps: { discount: Discount | null; off: number }[] = [
    { discount: null, off: 0 },
    // 15% off ₱334 is 283.90, up to ₱284: the discount is ₱50.
    { discount: percent(15), off: share - percentDue(share, 15) },
    { discount: fixed(120), off: pesos(120) },
    { discount: null, off: 0 },
    { discount: fixed(70), off: pesos(70) },
  ]
  for (const { discount, off } of steps) {
    await setDiscount(session, player, discount)
    const what = `with ${named(discount)}`
    const collect = 3 * share - off
    expect(await session.cost(), inCentavos(`the estimate ${what}`)).toMatchObject({
      ...estimate,
      collect,
      result: { kind: collect < COST ? 'loss' : 'breaks_even', amount: Math.abs(collect - COST) },
    })
    expectMoney(
      `the discounted player's due ${what}`,
      await amountDueOfOne(session, share),
      share - off,
    )
  }

  await session.markAllPaid()
  const read = await session.payments()
  expectMoney('the discounted player', receivedFrom(read, player), share - pesos(70))
  for (const other of others) expectMoney('another player', receivedFrom(read, other), share)
  expectTotals('all paid', read, {
    paid: 3,
    total: 3,
    collected: 3 * share - pesos(70),
    againstCosts: 3 * share - pesos(70) - COST,
  })
})

// D5. [financials:57] "Setting, changing or removing a discount never touches an amount received";
// D-2026-12-15-03 "Amounts already recorded are never changed. Status, balance and totals compare them with
// the discounted amount due."
test('REG-100 setting, changing and removing a discount leave an amount received as recorded', async () => {
  const fee = pesos(500)
  const session = await newSession('received', customFee(fee))
  const player = personAt(session, 0)
  const received = pesos(450)
  await session.receive(player, received)
  const recorded = playerOf(await session.payments(), player).paid
  expectMoney('received', recorded?.amount?.amountMinor, received)

  const steps: { discount: Discount | null; due: number }[] = [
    { discount: null, due: fee }, // Partial, ₱50 left
    { discount: fixed(50), due: fee - pesos(50) }, // Paid
    { discount: percent(20), due: pesos(400) }, // Reimburse, ₱50 to return
    { discount: null, due: fee }, // Partial again
  ]
  for (const { discount, due } of steps) {
    await setDiscount(session, player, discount)
    const read = await session.payments()
    const what = `with ${named(discount)}`
    expect(playerOf(read, player).discount, `${SAVED}, ${what}`).toEqual(discount)
    // The amount and the time it was recorded.
    expect(playerOf(read, player).paid, inCentavos(`received ${what}`)).toEqual(recorded)
    expectTotals(what, read, {
      collected: received,
      paid: received >= due ? 1 : 0,
      partial: received < due ? 1 : 0,
      toReimburse: Math.max(received - due, 0),
      stillDue: 3 * fee + Math.max(due - received, 0),
    })
  }
})

// D6. [financials:58] "Free wins: a free player owes ₱0 with no status; their discount is kept with no effect
// until they pay again."
test('REG-101 a discounted player set to Free owes nothing, and the discount applies again after', async () => {
  const fee = pesos(500)
  for (const [discount, due] of [
    [fixed(50), fee - pesos(50)],
    [percent(20), pesos(400)],
  ] as const) {
    const session = await newSession(`free ${discount.type}`, customFee(fee))
    const player = personAt(session, 0)
    await setDiscount(session, player, discount)
    expectMoney('due before Free', await amountDueOfOne(session, fee), due)

    await session.playsFree(player, true)
    let read = await session.payments()
    expect(playerOf(read, player), SAVED).toMatchObject({ free: true, paid: null, discount })
    // Only the three others owe, and the discount takes nothing off what they pay.
    expectTotals('one Free', read, { free: 1, total: 3, paid: 0, partial: 0, stillDue: 3 * fee })
    expectMoney("You'd collect with one Free", (await session.cost()).collect, 3 * fee)

    await session.playsFree(player, false)
    read = await session.payments()
    expect(playerOf(read, player), SAVED).toMatchObject({ free: false, paid: null, discount })
    expectMoney('due after Free', await amountDueOfOne(session, fee), due)
    expectMoney("You'd collect after Free", (await session.cost()).collect, 3 * fee + due)
    await session.tick(player)
    expectMoney('recorded by a tick', receivedFrom(await session.payments(), player), due)
  }
})

/** Setting, changing and removing a discount are all refused. */
async function expectDiscountsClosed(session: MoneySession, saved: Person, none: Person) {
  const tries: [Person, Discount | null][] = [
    [saved, fixed(100)],
    [saved, percent(20)],
    [saved, null],
    [none, fixed(100)],
    [none, percent(20)],
  ]
  for (const [person, discount] of tries) {
    const reply = await session.sendDiscount(person, discount)
    expectRefused(named(discount), reply, 422, 'invalid', 'state')
    // The documented words: [financials:64].
    expect(shown(reply)).toContain('Payments are not available for this session.')
  }
}

// D7. [financials:58] "Read-only where payments are read-only"; [financials:64] a cancelled session's payment
// marks "can no longer change".
test('REG-102 a discount is refused on a cancelled session', async () => {
  const fee = pesos(500)
  const session = await newSession('cancelled', customFee(fee))
  const saved = personAt(session, 0)
  await setDiscount(session, saved, fixed(50))
  await session.tick(saved)
  await session.cancel()

  const before = await session.payments()
  expect(playerOf(before, saved).discount, SAVED).toEqual(fixed(50))
  expectTotals('one Paid', before, { paid: 1, collected: fee - pesos(50), stillDue: 3 * fee })
  await expectDiscountsClosed(session, saved, personAt(session, 1))
  await expectUnchanged(session, before)
})

// D7. [financials:58] and [financials:64] "as for an invalid session"; [financials:44] "Cancelled and invalid
// sessions stay read-only".
test('REG-102b a discount is refused on an invalid session', async () => {
  const fee = pesos(500)
  const session = await newSession('invalid', customFee(fee))
  const saved = personAt(session, 0)
  await setDiscount(session, saved, fixed(50))
  await setClock(session.startAt)
  await session.api.startSession(session.id)
  await session.markInvalid()
  expect((await session.api.readSession(session.id)).session.state).toBe('invalid')

  // "Invalid sessions show no checklist" [Q-MONEY:44], so the Payments read is empty before and after. The
  // estimate still shows the discounts, in what the club would collect.
  const collect = 4 * fee - pesos(50)
  const before = await session.cost()
  expectMoney("You'd collect before", before.collect, collect)
  expect(await session.anyPayments()).toBeNull()
  await expectDiscountsClosed(session, saved, personAt(session, 1))
  expect(await session.anyPayments()).toBeNull()
  expect(await session.cost(), inCentavos('the estimate after')).toEqual(before)
})

// D7. [financials:58] "With no fee set there is nothing to discount."
test('REG-102c a discount is refused on a session with no fee set', async () => {
  const session = await newSession('no fee', null)
  const before = await session.payments()
  expect(before.amountDue, inCentavos('no fee set')).toBeNull()
  for (const discount of [fixed(50), percent(20), percent(100)])
    expectRefused(
      named(discount),
      await session.sendDiscount(personAt(session, 0), discount),
      422,
      'invalid',
      'discount',
    )
  const after = await session.payments()
  expect(after, inCentavos('the Payments read, unchanged')).toEqual(before)
  expect(
    after.players.map((p) => p.discount),
    SAVED,
  ).toEqual([null, null, null, null])
})

// R1. D-2026-11-22-06, Append-only audit: a refund belongs to a rejected transfer "or to a cancelled session";
// [financials:73-75] the two places a refund is recorded.
test('REG-103 a refund is refused on a prepared session, and the same refund is recorded once it is cancelled', async () => {
  const fee = pesos(500)
  const session = await newSession('not cancelled', customFee(fee))
  const player = personAt(session, 0)
  await session.tick(player)
  const before = await session.payments()
  expectTotals('one Paid', before, { paid: 1, collected: fee, refunded: 0 })
  expectRefused('prepared', await session.sendRefund(player, fee), 409, 'conflict', 'refund')
  await expectUnchanged(session, before)

  // The session's state was all that stood in the way.
  await session.cancel()
  await recordRefund(session, player, fee)
  expectTotals('refunded', await session.payments(), { collected: 0, refunded: fee })
})

// R1. After Session done. D-2026-11-22-06, Append-only audit: a refund belongs to a rejected transfer "or to a
// cancelled session"; [financials:73-75] the two places a refund is recorded.
test('REG-103b a refund is refused on a completed session', async () => {
  const fee = pesos(500)
  const session = await newSession('completed', customFee(fee))
  const player = personAt(session, 0)
  await session.tick(player)
  await setClock(session.startAt)
  await session.api.startSession(session.id)
  expect(await sessionDone(session.api, session.id)).toMatchObject({ state: 'done' })
  expect((await session.api.readSession(session.id)).session.state).toBe('completed')

  const before = await session.payments()
  expectTotals('one Paid', before, { paid: 1, collected: fee, refunded: 0 })
  expectRefused('completed', await session.sendRefund(player, fee), 409, 'conflict', 'refund')
  await expectUnchanged(session, before)
})

/** A cancelled ₱500 session: one player Paid, one Partial, one Reimburse and one who paid nothing. */
async function cancelledWithCash(label: string) {
  const fee = pesos(500)
  const session = await newSession(label, customFee(fee))
  const [paid, partial, over, unpaid] = session.people as [Person, Person, Person, Person]
  const cash = { paid: fee, partial: pesos(200), over: pesos(650) }
  await session.receive(paid, cash.paid)
  await session.receive(partial, cash.partial)
  await session.receive(over, cash.over)
  await session.cancel()
  const collected = cash.paid + cash.partial + cash.over
  const before = await session.payments()
  // [financials:45] the statuses; [financials:50] the totals. Reimburse counts as paid.
  expectTotals('before any refund', before, {
    paid: 2,
    partial: 1,
    collected,
    refunded: 0,
    toReimburse: cash.over - fee,
    stillDue: fee - cash.partial + fee,
    againstCosts: collected - COST,
  })
  return { session, fee, paid, partial, over, unpaid, cash, collected, before }
}

// R2. [financials:71] "Full refunds only. The amount is the whole cash collected for the slot"; [financials:75]
// "every roster player who paid cash (Paid, Reimburse or Partial)"; D-2026-11-22-06 "refused when the amount
// changed".
test("REG-104 a refund on a cancelled session is a Paid, Partial or Reimburse player's whole cash and no other amount", async () => {
  const { session, fee, paid, partial, over, cash, before } = await cancelledWithCash('whole cash')
  const cases = [
    { person: paid, whole: cash.paid, wrong: [pesos(1), fee / 2] },
    // Not the whole fee, nor what was left to pay.
    { person: partial, whole: cash.partial, wrong: [fee, fee - cash.partial] },
    // Not the fee, nor only the overpayment.
    { person: over, whole: cash.over, wrong: [fee, cash.over - fee] },
  ]
  for (const { person, whole, wrong } of cases)
    for (const amount of [...wrong, whole - 1, whole + 1, 0])
      expectRefused(
        `${person.name}: ${amount} centavos of ${whole}`,
        await session.sendRefund(person, amount),
        409,
        'conflict',
        'refund',
      )
  await expectUnchanged(session, before)

  let refunded = 0
  for (const { person, whole } of cases) {
    await recordRefund(session, person, whole)
    refunded += whole
    const read = await session.payments()
    expectMoney(`${person.name}'s refund`, playerOf(read, person).refund?.amount.amountMinor, whole)
    expectTotals(`after ${person.name}'s refund`, read, { refunded })
  }
})

// R3. [financials:75] "recording twice changes nothing"; D-2026-11-22-06 "idempotent per player (a retry
// returns the refund already recorded)"; [financials:72] "one per player per session".
test('REG-104b recording the same refund twice changes nothing', async () => {
  const { session, partial, cash, collected } = await cancelledWithCash('twice')
  await recordRefund(session, partial, cash.partial)
  const first = await session.payments()
  expectTotals('after the first', first, {
    refunded: cash.partial,
    collected: collected - cash.partial,
  })
  await recordRefund(session, partial, cash.partial)
  const second = await session.payments()
  expect(second, inCentavos('the Payments read, unchanged')).toEqual(first)
  expect(second.players.filter((p) => p.refund).map((p) => p.name)).toEqual([partial.name])
})

// R4. [financials:76] "net kept = cash received − cash refunded": Collected is net kept, "₱X refunded" apart;
// Against costs uses net kept; status and Still due follow it, "a refunded player reads Unpaid";
// D-2026-11-22-06, Which figure each reader shows.
test('REG-104c after a refund, collected is the cash kept, the refund is shown apart and the player is not paid', async () => {
  const { session, fee, paid, partial, over, cash, collected } = await cancelledWithCash('net kept')

  await recordRefund(session, paid, cash.paid)
  let read = await session.payments()
  let kept = collected - cash.paid
  expectMoney('cash kept from the refunded player', receivedFrom(read, paid) ?? 0, 0)
  expectMoney('cash kept from the Partial player', receivedFrom(read, partial), cash.partial)
  expectMoney('cash kept from the Reimburse player', receivedFrom(read, over), cash.over)
  expectTotals('the Paid player refunded', read, {
    paid: 1,
    partial: 1,
    collected: kept,
    refunded: cash.paid,
    toReimburse: cash.over - fee,
    stillDue: fee + (fee - cash.partial) + fee,
    againstCosts: kept - COST,
  })

  await recordRefund(session, over, cash.over)
  read = await session.payments()
  kept -= cash.over
  expectTotals('the Reimburse player refunded too', read, {
    paid: 0,
    partial: 1,
    collected: kept,
    refunded: cash.paid + cash.over,
    toReimburse: 0,
    stillDue: 4 * fee - cash.partial,
    againstCosts: kept - COST,
  })

  await recordRefund(session, partial, cash.partial)
  expectTotals('everyone refunded', await session.payments(), {
    paid: 0,
    partial: 0,
    collected: 0,
    refunded: collected,
    toReimburse: 0,
    stillDue: 4 * fee,
    againstCosts: -COST,
  })
})

// R5. [financials:75] the list is "every roster player who paid cash"; [financials:71] the amount is the cash
// collected, so with none there is nothing to refund; D-2026-11-22-06, the same.
test('REG-104d a roster player with no cash recorded has nothing to refund', async () => {
  const { session, fee, unpaid, before } = await cancelledWithCash('nothing paid')
  for (const amount of [fee, 0])
    expectRefused(
      `${amount} centavos`,
      await session.sendRefund(unpaid, amount),
      409,
      'conflict',
      'refund',
    )
  const after = await session.payments()
  expect(after, inCentavos('the Payments read, unchanged')).toEqual(before)
  expect(playerOf(after, unpaid)).toMatchObject({ paid: null, refund: null })
})
