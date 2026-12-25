import type { ApiReply, AppClient } from '../../src/api/client.ts'
import {
  COURTS,
  type CostEstimate,
  HOURS,
  newPaymentSession,
  type Payer,
  type PaymentSession,
  pesos,
} from '../../src/api/payments.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { sql } from '../../src/postgres.ts'

/**
 * A Queue Session's Payments checklist: paid ticks, amounts received, Mark all paid, totals, Free
 * players, and when it is read-only.
 *
 * Sources, named with their line at each test:
 * - [financials] docs/business_logic/product/queue/modules/financials/README.md
 * - [Q-PAYMENTS] docs/screens/product/modules/queue/financials-inventory.md
 * - D-… docs/mvp/decisions/
 *
 * The payments read names no status per player. A status is therefore checked by what the read does
 * carry: the amount received from that player, and the paid count, partial count, still due and to
 * reimburse that the players' statuses, written out in the test, add up to. REG-87 and REG-88 change
 * one player at a time, so there each status shows on its own.
 *
 * Every session has a club of its own, with new names, so repeats and other specs never meet it.
 */

const COURT_FEE = pesos(250)
const ENTRANCE_FEE = pesos(10)
/**
 * [financials:23,25,26] Court cost = fee × courts × hours; entrance fees = fee × player count; total
 * cost is their sum here (no shuttles).
 */
const totalCost = (players: number) => COURT_FEE * COURTS * HOURS + ENTRANCE_FEE * players
/** [financials:27,52] Total cost ÷ paying players, rounded up to a whole peso, at least 1 payer. */
const breakEvenShare = (players: number, paying = players) =>
  pesos(Math.ceil(totalCost(players) / Math.max(paying, 1) / 100))

const breakEven: CostEstimate = {
  courtFeePerCourtHour: COURT_FEE,
  entranceFeePerHead: ENTRANCE_FEE,
  paymentMode: 'break_even',
  customFeePerHead: null,
  shuttles: [],
}
const custom = (amount: number): CostEstimate => ({
  ...breakEven,
  paymentMode: 'custom',
  customFeePerHead: amount,
})

/** One player as the test expects them; amounts in centavos. */
type Expected = { player: Payer } & (
  | { status: 'Paid'; received: number }
  | { status: 'Partial'; received: number; left: number }
  | { status: 'Reimburse'; received: number; toReturn: number }
  | { status: 'Unpaid' }
  | { status: 'Free' }
)
const paid = (player: Payer, received: number): Expected => ({ player, status: 'Paid', received })
const partial = (player: Payer, received: number, left: number): Expected => ({
  player,
  status: 'Partial',
  received,
  left,
})
const reimburse = (player: Payer, received: number, toReturn: number): Expected => ({
  player,
  status: 'Reimburse',
  received,
  toReturn,
})
const unpaid = (player: Payer): Expected => ({ player, status: 'Unpaid' })
const free = (player: Payer): Expected => ({ player, status: 'Free' })

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0)

/**
 * The payments read holds exactly these players, at this amount due, with the totals of
 * [financials:50] worked out from them: paid = Paid + Reimburse; partial = Partial; collected = the
 * amounts received; still due = what is left per player; to reimburse = the overpayments; against
 * costs = collected − total cost. Free players are left out of the count and owe nothing [financials:52].
 */
async function expectChecklist(session: PaymentSession, due: number, expected: Expected[]) {
  const read = await session.payments()
  expect(read.amountDue, 'amount due per player, in centavos').toBe(due)
  const received = (e: Expected) => ('received' in e ? e.received : null)
  expect(
    Object.fromEntries(
      read.players.map((row) => [
        row.name,
        { free: row.free, received: row.paid ? row.paid.amount?.amountMinor : null },
      ]),
    ),
    'amount received per player, in centavos (null: nothing recorded)',
  ).toEqual(
    Object.fromEntries(
      expected.map((e) => [e.player.name, { free: e.status === 'Free', received: received(e) }]),
    ),
  )
  const count = (...statuses: Expected['status'][]) =>
    expected.filter((e) => statuses.includes(e.status)).length
  const collected = sum(expected.map((e) => received(e) ?? 0))
  const cost = totalCost(expected.length)
  const { totals } = read
  expect(
    {
      paid: totals.paid,
      partial: totals.partial,
      payingPlayers: totals.total,
      free: totals.free ?? 0,
      collected: totals.collected,
      stillDue: totals.stillDue,
      toReimburse: totals.toReimburse,
      cost: totals.cost,
      againstCosts: totals.againstCosts,
    },
    'totals: counts of players, and money in centavos',
  ).toEqual({
    paid: count('Paid', 'Reimburse'),
    partial: count('Partial'),
    payingPlayers: expected.length - count('Free'),
    free: count('Free'),
    collected,
    stillDue: sum(
      expected.map((e) => (e.status === 'Partial' ? e.left : e.status === 'Unpaid' ? due : 0)),
    ),
    toReimburse: sum(expected.map((e) => (e.status === 'Reimburse' ? e.toReturn : 0))),
    cost,
    againstCosts: collected - cost,
  })
}

/** When a player's payment was recorded; a payment recorded again gets another time. */
async function recordedAt(session: PaymentSession, player: Payer) {
  const row = (await session.payments()).players.find((p) => p.clubPlayerId === player.clubPlayerId)
  expect(row?.paid?.at, `${player.name} has a payment recorded`).toBeTruthy()
  return row?.paid?.at
}

const READ_ONLY = 'Payments are not available for this session.'
const shown = (reply: ApiReply) => `${JSON.stringify(reply.body)} [request ${reply.requestId}]`

/**
 * Sends each of the four payment writes. Every one asks for a real change in a body that is accepted
 * while payments are open, so only the session's state can refuse it: `none` has nothing recorded,
 * `some` has an amount recorded.
 */
async function expectWritesRefused(session: PaymentSession, none: Payer, some: Payer) {
  const writes: [string, () => Promise<ApiReply>][] = [
    ['tick', () => session.sendTicks([{ player: none, paid: true }])],
    ['untick', () => session.sendTicks([{ player: some, paid: false }])],
    ['amount received', () => session.sendAmount(some, pesos(77))],
    ['Mark all paid', () => session.sendMarkAll()],
    ['Plays free', () => session.sendFree(some, true)],
  ]
  for (const [what, send] of writes) {
    const reply = await send()
    expect(reply.status, `${what} is refused: ${shown(reply)}`).toBe(422)
    expect(shown(reply), `${what} says why`).toContain(READ_ONLY)
  }
}

let admin: AppClient
let sessions: PaymentSession[] = []
test.beforeAll(async () => {
  admin = await asAdmin()
})
test.afterEach(async () => {
  for (const session of sessions) await session.queue.dispose()
  sessions = []
})
test.afterAll(async () => {
  await admin?.dispose()
  // PaymentSession.start() moves the server clock ahead.
  await resetClock()
})

/** A prepared session with `N` guests on its roster, and those guests. */
async function newSession<N extends 2 | 3 | 4 | 5>(
  label: string,
  players: N,
  estimate: CostEstimate | null,
) {
  const session = await newPaymentSession(admin, label, players, estimate)
  sessions.push(session)
  type Roster = [Payer, Payer, Payer, Payer, Payer]
  return { session, roster: session.payers as unknown as Roster }
}

// [financials:43] "The operator ticks a player as paid …; unticking marks them not paid again. Each tick
// records the time and the amount due then, as the amount received." [financials:45] equal → Paid;
// nothing recorded → Unpaid.
test('REG-87 a paid tick records the amount due as received, and unticking leaves nothing received', async () => {
  const { session, roster } = await newSession('tick', 3, breakEven)
  const [ana, ben, cai] = roster
  // ₱1,030 ÷ 3 = ₱343.33…, rounded up.
  const due = breakEvenShare(3)
  expect(due, 'break-even share, in centavos').toBe(pesos(344))
  await expectChecklist(session, due, [unpaid(ana), unpaid(ben), unpaid(cai)])

  await session.tick(ana)
  await expectChecklist(session, due, [paid(ana, due), unpaid(ben), unpaid(cai)])
  expect(
    Date.parse((await recordedAt(session, ana)) ?? ''),
    'the tick records its time',
  ).not.toBeNaN()

  await session.untick(ana)
  await expectChecklist(session, due, [unpaid(ana), unpaid(ben), unpaid(cai)])

  // [financials:49] Switches save their "desired end states together": only the unticked player changes.
  await session.tick(ana, ben)
  await session.untick(ana)
  await expectChecklist(session, due, [unpaid(ana), paid(ben, due), unpaid(cai)])
})

// [financials:45] "Status always compares the amount received with the current amount due: equal →
// Paid; above 0 but below → Partial, '₱X left'; above → Reimburse, '₱X to return'; nothing recorded or
// 0 → Unpaid." [financials:44] "Entering 0 marks the player not paid."
test('REG-88 an amount received reads Partial below the amount due, Reimburse above it, Unpaid at 0', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('amounts', 2, custom(due))
  const [ana, ben] = roster
  const steps: [number, Expected][] = [
    [pesos(1), partial(ana, pesos(1), pesos(299))],
    [pesos(120), partial(ana, pesos(120), pesos(180))],
    [pesos(299), partial(ana, pesos(299), pesos(1))],
    [pesos(300), paid(ana, pesos(300))],
    [pesos(301), reimburse(ana, pesos(301), pesos(1))],
    [pesos(450), reimburse(ana, pesos(450), pesos(150))],
    [0, unpaid(ana)],
  ]
  for (const [amount, expected] of steps)
    await test.step(`${amount} centavos of ${due} due reads ${expected.status}`, async () => {
      await session.receive(ana, amount)
      await expectChecklist(session, due, [expected, unpaid(ben)])
    })
})

// [financials:46] "Changing the session's pricing never rewrites amounts received; statuses and totals
// refresh against the new amount due."
test('REG-89 changing the price keeps every amount received, and the statuses follow the new amount due', async () => {
  const { session, roster } = await newSession('price change', 5, custom(pesos(300)))
  const [ana, ben, cai, dan, eve] = roster
  await session.tick(ana)
  await session.receive(ben, pesos(200))
  await session.receive(cai, pesos(100))
  await session.receive(dan, pesos(450))
  await expectChecklist(session, pesos(300), [
    paid(ana, pesos(300)),
    partial(ben, pesos(200), pesos(100)),
    partial(cai, pesos(100), pesos(200)),
    reimburse(dan, pesos(450), pesos(150)),
    unpaid(eve),
  ])
  const times = async () => {
    const at: (string | undefined)[] = []
    for (const player of [ana, ben, cai, dan]) at.push(await recordedAt(session, player))
    return at
  }
  const before = await times()

  await test.step('₱300 to ₱200: Ana and Ben change status', async () => {
    await session.changeEstimate(custom(pesos(200)))
    await expectChecklist(session, pesos(200), [
      reimburse(ana, pesos(300), pesos(100)),
      paid(ben, pesos(200)),
      partial(cai, pesos(100), pesos(100)),
      reimburse(dan, pesos(450), pesos(250)),
      unpaid(eve),
    ])
  })
  await test.step('₱200 to ₱450: Ana, Ben and Dan change status', async () => {
    await session.changeEstimate(custom(pesos(450)))
    await expectChecklist(session, pesos(450), [
      partial(ana, pesos(300), pesos(150)),
      partial(ben, pesos(200), pesos(250)),
      partial(cai, pesos(100), pesos(350)),
      paid(dan, pesos(450)),
      unpaid(eve),
    ])
  })
  expect(await times(), 'no payment was recorded again').toEqual(before)
})

// [financials:43] "uses Mark all paid …. Each tick records the time and the amount due then";
// [Q-PAYMENTS:38] "Mark all paid while anyone has no payment recorded"; [financials:46] a new price
// "never rewrites amounts received".
test('REG-90 Mark all paid records the current amount due for players with nothing recorded, and keeps earlier payments', async () => {
  const { session, roster } = await newSession('mark all', 4, custom(pesos(300)))
  const [ana, ben, cai, dan] = roster
  await session.tick(ana)
  await session.changeEstimate(custom(pesos(350)))
  await session.tick(ben)
  await expectChecklist(session, pesos(350), [
    partial(ana, pesos(300), pesos(50)),
    paid(ben, pesos(350)),
    unpaid(cai),
    unpaid(dan),
  ])
  const before = [await recordedAt(session, ana), await recordedAt(session, ben)]

  await session.markAllPaid()
  await expectChecklist(session, pesos(350), [
    // Paid when the price was ₱300: kept, so ₱50 is left at today's.
    partial(ana, pesos(300), pesos(50)),
    paid(ben, pesos(350)),
    paid(cai, pesos(350)),
    paid(dan, pesos(350)),
  ])
  expect(
    [await recordedAt(session, ana), await recordedAt(session, ben)],
    'the earlier payments were not recorded again',
  ).toEqual(before)
})

// [financials:50] The totals. The numbers are also written out here, so the rule is not only in the helper.
test('REG-91 totals of a roster with Paid, Partial, Reimburse and Unpaid players', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('totals', 5, custom(due))
  const [ana, ben, cai, dan, eve] = roster
  await session.tick(ana, ben)
  await session.receive(cai, pesos(120))
  await session.receive(dan, pesos(450))
  await expectChecklist(session, due, [
    paid(ana, pesos(300)),
    paid(ben, pesos(300)),
    partial(cai, pesos(120), pesos(180)),
    reimburse(dan, pesos(450), pesos(150)),
    unpaid(eve),
  ])
  const { totals } = await session.payments()
  expect(totals.paid, 'paid count: 2 Paid + 1 Reimburse player').toBe(3)
  expect(totals.partial, 'partial count: 1 Partial player').toBe(1)
  expect(totals.collected, 'collected, in centavos: ₱300 + ₱300 + ₱120 + ₱450').toBe(pesos(1170))
  // Dan's ₱150 too much never lowers what the others owe.
  expect(totals.stillDue, 'still due, in centavos: ₱180 + ₱300').toBe(pesos(480))
  expect(totals.toReimburse, 'to reimburse, in centavos: ₱450 − ₱300').toBe(pesos(150))
  // Cost: ₱250 × 2 courts × 2 hours + ₱10 × 5 players = ₱1,050.
  expect(totals.againstCosts, 'against costs, in centavos: ₱1,170 − ₱1,050').toBe(pesos(120))
})

// D-2026-11-11-06, "Payments after Session done. The Queue Master can tick paid / not paid after Session
// done; payments are bookkeeping and never reopen or change results"; [financials:61].
test('REG-92 after Session done a tick and an untick are accepted and read back', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('session done', 3, custom(due))
  const [ana, ben, cai] = roster
  await session.tick(ana)
  await session.start()
  await session.done()
  expect(await session.state(), 'the session is done').toBe('completed')
  await expectChecklist(session, due, [paid(ana, due), unpaid(ben), unpaid(cai)])

  await session.tick(ben)
  await expectChecklist(session, due, [paid(ana, due), paid(ben, due), unpaid(cai)])
  await session.untick(ana)
  await expectChecklist(session, due, [unpaid(ana), paid(ben, due), unpaid(cai)])
  expect(await session.state(), 'payments never reopen the session').toBe('completed')
})

// [financials:64] "Cancelled session …: payment marks are kept on the read-only record and can no longer
// change ('Payments are not available for this session.', as for an invalid session)."
test('REG-93 on a cancelled session every payment write is refused and the marks stay', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('cancelled', 4, custom(due))
  const [ana, ben, cai, dan] = roster
  await session.tick(ana)
  await session.receive(ben, pesos(120))
  await session.setFree(cai, true)
  await session.cancel()
  expect(await session.state(), 'the session is cancelled').toBe('cancelled')
  const kept = [paid(ana, due), partial(ben, pesos(120), pesos(180)), free(cai), unpaid(dan)]
  await expectChecklist(session, due, kept)
  const before = await session.payments()

  await expectWritesRefused(session, dan, ben)
  await expectChecklist(session, due, kept)
  expect(await session.payments(), 'the whole checklist is as it was').toEqual(before)
})

// [financials:44] "Cancelled and invalid sessions stay read-only." [Q-PAYMENTS:44] "Invalid sessions show
// no checklist": the payments read answers none, so it cannot show the marks. That the refused writes
// changed nothing is read from the throwaway database instead.
test('REG-93b on an invalid session every payment write is refused, there is no checklist, and the marks stay', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('invalid', 3, custom(due))
  const [ana, ben, cai] = roster
  await session.tick(ana)
  await session.receive(ben, pesos(120))
  await session.start()
  await session.markInvalid()
  expect(await session.state(), 'the session is invalid').toBe('invalid')

  await expectWritesRefused(session, cai, ben)
  expect(await session.readPayments(), 'an invalid session shows no checklist').toBeNull()
  const stored = sql(
    `SELECT json_build_object(
       'marks', (SELECT json_object_agg(session_player_id, amount_minor)
                 FROM session_payment_marks WHERE session_id = :'session'),
       'free', (SELECT count(*) FROM session_players WHERE session_id = :'session' AND is_free))`,
    'app',
    { session: session.sessionId },
  )
  expect(JSON.parse(stored), 'stored amounts received, in centavos, and free players').toEqual({
    marks: { [ana.sessionPlayerId]: due, [ben.sessionPlayerId]: pesos(120) },
    free: 0,
  })
})

// D-2026-11-27-01, "Break-even share. A free player owes ₱0 and leaves the head count: total cost ÷
// paying players, rounded up, at least 1 payer. … costs (entrance fee included) stay the same."
test('REG-94 a free player owes nothing and the break-even share is split over the paying players', async () => {
  const { session, roster } = await newSession('free break-even', 4, breakEven)
  const [ana, ben, cai, dan] = roster
  // ₱1,000 for the courts and ₱10 × 4 players; each share is worked out by hand here.
  const expectShare = async (share: number, expected: Expected[]) => {
    const paying = expected.filter((e) => e.status !== 'Free').length
    expect(breakEvenShare(4, paying), `₱1,040 ÷ ${paying} payers, in centavos`).toBe(share)
    await expectChecklist(session, share, expected)
    const { estimate } = await session.cost()
    expect(estimate, 'the cost read: players, and money in centavos').toMatchObject({
      players: 4,
      payers: Math.max(paying, 1),
      total: pesos(1040),
      perHead: share,
    })
  }
  await expectShare(pesos(260), [unpaid(ana), unpaid(ben), unpaid(cai), unpaid(dan)])

  await session.setFree(dan, true)
  // ₱1,040 ÷ 3 = ₱346.67, rounded up.
  await expectShare(pesos(347), [unpaid(ana), unpaid(ben), unpaid(cai), free(dan)])

  await session.setFree(cai, true)
  await expectShare(pesos(520), [unpaid(ana), unpaid(ben), free(cai), free(dan)])

  // "switch it off again"
  await session.setFree(cai, false)
  await session.setFree(dan, false)
  await expectShare(pesos(260), [unpaid(ana), unpaid(ben), unpaid(cai), unpaid(dan)])
})

// D-2026-11-27-01, "Break-even share. … at least 1 payer."
test('REG-94b with everyone free the break-even share is still worked out for 1 payer, and nobody owes it', async () => {
  const { session, roster } = await newSession('all free', 2, breakEven)
  const [ana, ben] = roster
  await session.setFree(ana, true)
  await session.setFree(ben, true)
  // ₱1,000 for the courts + ₱10 × 2 players, ÷ 1.
  await expectChecklist(session, pesos(1020), [free(ana), free(ben)])
})

// D-2026-11-27-01, "A custom amount per player is unchanged".
test('REG-94c on a custom amount a free player owes nothing and the amount per player stays', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('free custom', 3, custom(due))
  const [ana, ben, cai] = roster
  await expectChecklist(session, due, [unpaid(ana), unpaid(ben), unpaid(cai)])
  await session.setFree(cai, true)
  await expectChecklist(session, due, [unpaid(ana), unpaid(ben), free(cai)])
})

// D-2026-11-27-01, "Paid players can be set free. … turning on Plays free for a player with cash recorded
// clears their amount received. Nothing goes to 'to reimburse'."
test('REG-94d setting a player with cash recorded to free clears the amount and adds nothing to reimburse', async () => {
  const due = pesos(300)
  const { session, roster } = await newSession('free after cash', 3, custom(due))
  const [ana, ben, cai] = roster
  await session.tick(ana)
  await session.receive(ben, pesos(350))
  await expectChecklist(session, due, [
    paid(ana, due),
    reimburse(ben, pesos(350), pesos(50)),
    unpaid(cai),
  ])
  await session.setFree(ana, true)
  // Only Ben's ₱50 is to reimburse, as before.
  await expectChecklist(session, due, [
    free(ana),
    reimburse(ben, pesos(350), pesos(50)),
    unpaid(cai),
  ])
  // Paying again: the cleared amount does not come back.
  await session.setFree(ana, false)
  await expectChecklist(session, due, [
    unpaid(ana),
    reimburse(ben, pesos(350), pesos(50)),
    unpaid(cai),
  ])
})

// D-2026-11-27-01, "Recording cash for a free player makes them a payer again."
test('REG-94e recording cash for a free player makes them a payer again', async () => {
  const { session, roster } = await newSession('free pays', 4, breakEven)
  const [ana, ben, cai, dan] = roster
  await session.setFree(dan, true)
  await expectChecklist(session, pesos(347), [unpaid(ana), unpaid(ben), unpaid(cai), free(dan)])

  await session.receive(dan, pesos(100))
  // Back in the head count: ₱1,040 ÷ 4.
  await expectChecklist(session, pesos(260), [
    unpaid(ana),
    unpaid(ben),
    unpaid(cai),
    partial(dan, pesos(100), pesos(160)),
  ])
})

// D-2026-11-27-01, "Still due, to reimburse and Mark all paid skip free players".
test('REG-94f Mark all paid records nothing for a free player', async () => {
  const { session, roster } = await newSession('free mark all', 4, breakEven)
  const [ana, ben, cai, dan] = roster
  await session.setFree(dan, true)
  await session.markAllPaid()
  const share = pesos(347)
  await expectChecklist(session, share, [
    paid(ana, share),
    paid(ben, share),
    paid(cai, share),
    free(dan),
  ])
})

// [financials:42] "With no estimate saved, there is no amount ('No fee set')." [financials:45] "With no fee
// set, any recorded payment is Paid."
test('REG-95 with no fee set there is no amount due, and an amount received reads Paid', async () => {
  const { session, roster } = await newSession('no fee', 2, null)
  const [ana, ben] = roster
  expect((await session.cost()).estimate, 'no estimate is saved').toBeNull()
  expect((await session.payments()).amountDue, 'no amount due').toBeNull()

  await session.receive(ana, pesos(150))
  const { players, amountDue, totals } = await session.payments()
  expect(amountDue, 'still no amount due').toBeNull()
  expect(
    Object.fromEntries(players.map((row) => [row.name, row.paid?.amount?.amountMinor ?? null])),
    'amount received per player, in centavos',
  ).toEqual({ [ana.name]: pesos(150), [ben.name]: null })
  expect(totals.paid, 'paid count: the one player with a payment recorded').toBe(1)
  expect(totals.partial, 'partial count').toBe(0)
  expect(totals.collected, 'collected, in centavos').toBe(pesos(150))
  expect(totals.toReimburse, 'to reimburse, in centavos').toBe(0)
})

// Undecided, so no known defect: [financials:45] says "With no fee set, any recorded payment is Paid", and
// Go refuses the tick under the open ticket #245. Either answer passes, as long as it is not a server
// error and no amount is invented.
test('REG-95b a paid tick with no fee set never fails on the server and invents no amount', async () => {
  const { session, roster } = await newSession('no fee tick', 2, null)
  const [ana, ben] = roster
  const reply = await session.sendTicks([{ player: ana, paid: true }])
  expect(reply.status, `not a server error: ${shown(reply)}`).toBeLessThan(500)

  const recorded = reply.status < 300
  const { players, amountDue, totals } = await session.payments()
  expect(amountDue, 'no amount due').toBeNull()
  expect(
    Object.fromEntries(players.map((row) => [row.name, row.paid !== null])),
    'who has a payment recorded: Ana only if the tick was accepted',
  ).toEqual({ [ana.name]: recorded, [ben.name]: false })
  for (const row of players)
    expect(row.paid?.amount?.amountMinor ?? 0, `${row.name}: no amount, in centavos`).toBe(0)
  expect(totals.paid, 'paid count').toBe(recorded ? 1 : 0)
  expect(totals.collected, 'collected, in centavos').toBe(0)
})
