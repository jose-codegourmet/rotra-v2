import { randomUUID } from 'node:crypto'
import type { AppClient } from '../../src/api/client.ts'
import {
  addGuests,
  addShuttles,
  changeUnitCost,
  createSession,
  editSession,
  estimate,
  inventory,
  itemOf,
  MINUTE,
  markSessionInvalid,
  type PlannedSession,
  pesos,
  readCost,
  readEstimate,
  removeItem,
  type SessionPlan,
  sendSessionDone,
  startWithFour,
  stepStock,
  stockOf,
} from '../../src/api/costs-stock.ts'
import { said, sessionDone, startOneMatch } from '../../src/api/licenses.ts'
import { licensedClub } from '../../src/api/saved-players.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'

/**
 * The session cost estimate, the inventory's stock steps and the tubes Session done takes off stock.
 *
 * Sources, named at each expectation:
 * - [financials:N] docs/business_logic/product/queue/modules/financials/README.md, line N
 * - D-… docs/mvp/decisions/
 *
 * The API speaks centavos and the documents pesos: `pesos(350)` is ₱350 in centavos. Every expected number
 * is worked out here from the test's own inputs. Every test has a club of its own, so its inventory and its
 * sessions are nobody else's.
 */
let clients: AppClient[] = []
const using = (client: AppClient) => {
  clients.push(client)
  return client
}

test.beforeEach(() => {
  test.setTimeout(3 * MINUTE)
})
// The clock goes back here, not in the tests: the hooks run after a timeout too.
test.afterEach(async () => {
  try {
    for (const client of clients) await client.dispose()
    clients = []
  } finally {
    await resetClock()
  }
})
test.afterAll(async () => {
  await resetClock()
})

/** A licensed club of the test's own: its Queue Master's session and calls. */
async function newQueueMaster(label: string) {
  const { queue } = await licensedClub(using(await asAdmin()), label)
  using(queue)
  return { queue, api: new QueueMasterApi(queue) }
}

/** Break-even in centavos: total ÷ players, rounded up to a whole peso [financials:27]. */
const shareRoundedUp = (total: number, players: number) => pesos(Math.ceil(total / players / 100))
/** The inputs only prove "rounded up" when rounding down and rounding to the nearest peso both differ. */
function expectOnlyRoundingUpFits(total: number, players: number) {
  const share = total / players / 100
  expect(share - Math.floor(share), 'the share in pesos has a fraction').toBeGreaterThan(0)
  expect(share - Math.floor(share), 'the nearest peso is the one below').toBeLessThan(0.5)
}

/** Start session, one finished match, Session done, followed to its last stage. */
async function playToSessionDone(api: QueueMasterApi, planned: PlannedSession) {
  await startWithFour(api, planned)
  await api.result(planned.sessionId, await startOneMatch(api, planned.sessionId), 'A')
  const status = await sessionDone(api, planned.sessionId)
  expect(status, 'Session done went through').toMatchObject({ state: 'done', accepted: true })
}

const oneCourt = (title: string, costEstimate: SessionPlan['costEstimate']): SessionPlan => ({
  title,
  courts: 1,
  minutes: 60,
  expectedPlayers: 4,
  costEstimate,
})

test('REG-79 court cost is the court fee times the courts times the hours, to the nearest centavo', async () => {
  const { queue } = await newQueueMaster('court cost')
  const fee = pesos(350)
  const courts = 2
  const minutes = 100
  const { sessionId } = await createSession(queue, {
    title: 'REG-79',
    courts,
    minutes,
    expectedPlayers: 8,
    costEstimate: estimate({ courtFeePerCourtHour: fee }),
  })
  // [financials:23] "court fee × number of courts × session length in hours, rounded to the nearest
  // centavo". 350 × 2 × 1 h 40 min is ₱1,166.666…, so ₱1,166.67.
  const expected = Math.round((fee * courts * minutes) / 60)
  expect(expected, 'worked out by hand, in centavos').toBe(116_667)
  const read = await readEstimate(queue, sessionId)
  expect(read.court, 'court cost in centavos').toBe(expected)
  // [financials:26] Nothing else was entered, so it is the whole cost.
  expect(read.total, 'total cost in centavos').toBe(expected)
})

test('REG-79b editing the session saves its estimate again, for the new courts and length', async () => {
  const { queue, api } = await newQueueMaster('edit cost')
  const plan = { title: 'REG-79b', expectedPlayers: 8 }
  const planned = await createSession(queue, {
    ...plan,
    courts: 1,
    minutes: 60,
    costEstimate: null,
  })
  // [financials:12] "A session can be created and run with no financial information."
  expect(await readCost(queue, planned.sessionId)).toMatchObject({ input: null, estimate: null })

  const fee = pesos(275)
  await editSession(api, planned, {
    ...plan,
    courts: 3,
    minutes: 150,
    costEstimate: estimate({ courtFeePerCourtHour: fee }),
  })
  // [financials:23] Three courts for two and a half hours.
  const read = await readEstimate(queue, planned.sessionId)
  expect(read.court, 'court cost in centavos').toBe(fee * 3 * 2.5)
})

test('REG-80 the break-even share is the total cost over the expected players, rounded up to a whole peso', async () => {
  const { queue } = await newQueueMaster('break-even')
  const first = await addShuttles(queue, {
    name: 'First brand',
    stock: 10,
    unitCostMinor: pesos(475),
  })
  const second = await addShuttles(queue, {
    name: 'Second brand',
    stock: 10,
    unitCostMinor: pesos(520),
  })
  const players = 7
  const { sessionId } = await createSession(queue, {
    title: 'REG-80',
    courts: 2,
    minutes: 90,
    expectedPlayers: players,
    costEstimate: estimate({
      courtFeePerCourtHour: pesos(360),
      entranceFeePerHead: pesos(20),
      shuttles: [
        { inventoryItemId: first.id, tubes: 3 },
        { inventoryItemId: second.id, tubes: 1 },
      ],
    }),
  })
  // [financials:23, 24, 25, 26] Courts, planned tubes × cost per unit, entrance fee × player count; the
  // total is their sum. [financials:27] Nobody is on the roster yet, so the expected players count.
  const court = pesos(360) * 2 * 1.5
  const shuttle = 3 * pesos(475) + 1 * pesos(520)
  const entrance = pesos(20) * players
  const total = court + shuttle + entrance
  const read = await readEstimate(queue, sessionId)
  expect(read.court, 'court cost in centavos').toBe(court)
  expect(read.shuttle, 'shuttle cost in centavos').toBe(shuttle)
  expect(read.entrance, 'entrance fees in centavos').toBe(entrance)
  expect(read.total, 'total cost in centavos').toBe(total)

  // [financials:27] "total cost ÷ player count, rounded up to a whole amount".
  expectOnlyRoundingUpFits(total, players)
  const share = shareRoundedUp(total, players)
  expect(read.breakEven, 'break-even share in centavos').toBe(share)
  // [financials:28] "Players pay = the break-even share, or the custom amount."
  expect(read.perHead, 'what each player pays, in centavos').toBe(share)
})

test('REG-80b once players are on the roster, the share is over the roster size, not the expected players', async () => {
  const { queue, api } = await newQueueMaster('roster share')
  const { sessionId } = await createSession(queue, {
    title: 'REG-80b',
    courts: 2,
    minutes: 90,
    expectedPlayers: 7,
    costEstimate: estimate({
      courtFeePerCourtHour: pesos(355),
      entranceFeePerHead: pesos(20),
    }),
  })
  const roster = 4
  await addGuests(api, sessionId, roster)
  // [financials:27] "Player count is the roster size, or the expected-player count before anyone is on
  // the roster". [financials:25] The entrance fees follow the same count.
  const total = pesos(355) * 2 * 1.5 + pesos(20) * roster
  expectOnlyRoundingUpFits(total, roster)
  const read = await readEstimate(queue, sessionId)
  expect(read.total, 'total cost in centavos').toBe(total)
  expect(read.breakEven, 'break-even share in centavos').toBe(shareRoundedUp(total, roster))
})

test('REG-81 with a custom amount players pay that amount, and the result is a profit or a loss against the costs', async () => {
  const { queue, api } = await newQueueMaster('custom amount')
  const item = await addShuttles(queue, { name: 'Brand', stock: 10, unitCostMinor: pesos(475) })
  const players = 7
  const planWith = (custom: number): SessionPlan => ({
    title: 'REG-81',
    courts: 2,
    minutes: 90,
    expectedPlayers: players,
    costEstimate: estimate({
      courtFeePerCourtHour: pesos(360),
      entranceFeePerHead: pesos(20),
      paymentMode: 'custom',
      customFeePerHead: custom,
      shuttles: [{ inventoryItemId: item.id, tubes: 3 }],
    }),
  })
  // [financials:23-26] The costs do not depend on what players pay.
  const total = pesos(360) * 2 * 1.5 + 3 * pesos(475) + pesos(20) * players
  const share = shareRoundedUp(total, players)

  const expectCustom = async (sessionId: string, custom: number, kind: 'profit' | 'loss') => {
    expect(custom, 'the custom amount is not the break-even share').not.toBe(share)
    // [financials:29, 30] Collected is what players pay × player count; the result is collected − total.
    const result = custom * players - total
    expect(Math.sign(result), `the inputs make a ${kind}`).toBe(kind === 'profit' ? 1 : -1)
    const read = await readEstimate(queue, sessionId)
    expect(read.total, 'total cost in centavos').toBe(total)
    // [financials:28] "Players pay = the break-even share, or the custom amount."
    expect(read.perHead, 'what each player pays, in centavos').toBe(custom)
    expect(read.collect, "You'd collect, in centavos").toBe(custom * players)
    expect(read.result, `${kind} in centavos`).toEqual({ kind, amount: Math.abs(result) })
  }

  const high = pesos(500)
  const planned = await createSession(queue, planWith(high))
  await expectCustom(planned.sessionId, high, 'profit')
  const low = pesos(300)
  await editSession(api, planned, planWith(low))
  await expectCustom(planned.sessionId, low, 'loss')
})

test('REG-82 a new cost per unit in the inventory leaves a saved estimate as it was [known bug: it is priced again]', async () => {
  const { queue } = await newQueueMaster('snapshot')
  const oldCost = pesos(450)
  const newCost = pesos(610)
  const tubes = 3
  const item = await addShuttles(queue, { name: 'Brand', stock: 10, unitCostMinor: oldCost })
  const { sessionId } = await createSession(
    queue,
    oneCourt('REG-82', estimate({ shuttles: [{ inventoryItemId: item.id, tubes }] })),
  )
  // [financials:24] Planned tubes × that item's cost per unit.
  const saved = tubes * oldCost
  expect((await readEstimate(queue, sessionId)).shuttle, 'shuttle cost in centavos').toBe(saved)

  await changeUnitCost(queue, item, newCost)
  expect((await itemOf(queue, item.id)).unitCostMinor, 'new cost per unit in centavos').toBe(
    newCost,
  )
  const after = (await readEstimate(queue, sessionId)).shuttle
  await knownDefect(
    {
      id: 'REG-82',
      bug: "a saved estimate's shuttle cost follows the item's current cost per unit (D-2026-11-11-06 says it is snapshotted)",
      // Only the live price is the known bug; any other amount is an ordinary failure.
      match: new RegExp(`shuttle cost is ${tubes * newCost} centavos, not the saved ${saved}`),
    },
    async () => {
      // [D-2026-11-11-06; financials:24] "Shuttle price is snapshotted when the shuttle plan line is
      // saved"; "a later inventory price change does not rewrite a saved estimate".
      if (after !== saved)
        throw new Error(`shuttle cost is ${after} centavos, not the saved ${saved}`)
    },
  )
})

test('REG-83 + and − change the stock by exactly one, and − at zero is refused', async () => {
  const { queue } = await newQueueMaster('stock steps')
  const item = await addShuttles(queue, { name: 'Brand', stock: 1, unitCostMinor: pesos(450) })
  const other = await addShuttles(queue, { name: 'Other', stock: 5, unitCostMinor: pesos(450) })
  // [financials:107] "step stock up or down by one".
  let expected = 1
  for (const delta of [1, -1, -1] as const) {
    const reply = await stepStock(queue, item.id, delta)
    expect(reply.status, `step ${delta}: ${said(reply)}`).toBe(200)
    expected += delta
    expect(await stockOf(queue, item.id), `tubes in stock after ${delta}`).toBe(expected)
  }
  expect(expected, 'the steps end at zero').toBe(0)

  // [financials:108] "Stock never goes below zero."
  const refused = await stepStock(queue, item.id, -1)
  expect(refused.status, `− at zero: ${said(refused)}`).toBe(422)
  expect(await stockOf(queue, item.id), 'tubes in stock after − at zero').toBe(0)
  expect(await stockOf(queue, other.id), 'tubes of the other item').toBe(5)
})

test('REG-84 Session done takes the planned tubes off stock once, however often it is sent', async () => {
  const { queue, api } = await newQueueMaster('deduct once')
  const cost = pesos(450)
  const twice = await addShuttles(queue, { name: 'On two lines', stock: 12, unitCostMinor: cost })
  const single = await addShuttles(queue, { name: 'On one line', stock: 9, unitCostMinor: cost })
  const unplanned = await addShuttles(queue, { name: 'Not planned', stock: 6, unitCostMinor: cost })
  const stocks = async () => ({
    twice: await stockOf(queue, twice.id),
    single: await stockOf(queue, single.id),
    unplanned: await stockOf(queue, unplanned.id),
  })
  const planned = await createSession(
    queue,
    oneCourt(
      'REG-84',
      estimate({
        shuttles: [
          { inventoryItemId: twice.id, tubes: 2 },
          { inventoryItemId: single.id, tubes: 4 },
          { inventoryItemId: twice.id, tubes: 3 },
        ],
      }),
    ),
  )
  const { sessionId } = planned
  await startWithFour(api, planned)
  await api.result(sessionId, await startOneMatch(api, sessionId), 'A')
  // [financials:112] The tubes come off when the Session is done, not before.
  expect(await stocks(), 'tubes in stock before Session done').toEqual({
    twice: 12,
    single: 9,
    unplanned: 6,
  })

  const commandId = randomUUID()
  const first = await sendSessionDone(queue, sessionId, commandId)
  expect(first.status, `Session done: ${said(first)}`).toBe(200)
  // [D-2026-11-26-01, Amount; financials:112] Each line's planned tubes come off its item; "Two lines for
  // the same item both count".
  const left = { twice: 12 - (2 + 3), single: 9 - 4, unplanned: 6 }
  expect(await stocks(), 'tubes in stock after Session done').toEqual(left)

  // [D-2026-11-26-01, Once] "a retry or a second device never deducts twice": the same command again,
  // then a new one, whatever they answer.
  await sendSessionDone(queue, sessionId, commandId)
  expect(await stocks(), 'tubes in stock after a retry').toEqual(left)
  await sendSessionDone(queue, sessionId, randomUUID())
  expect(await stocks(), 'tubes in stock after a second Session done').toEqual(left)
  expect((await api.readSession(sessionId)).session.state).toBe('completed')
})

test('REG-85 planning more tubes than are in stock does not block Session done, and stock stops at zero', async () => {
  const { queue, api } = await newQueueMaster('never below zero')
  const item = await addShuttles(queue, { name: 'Brand', stock: 2, unitCostMinor: pesos(450) })
  const planned = await createSession(
    queue,
    oneCourt('REG-85', estimate({ shuttles: [{ inventoryItemId: item.id, tubes: 5 }] })),
  )
  expect(await stockOf(queue, item.id), 'tubes in stock before').toBe(2)
  // [D-2026-11-26-01, Never below zero; financials:112] "planning more than is in stock never blocks
  // Session done"; "Stock stops at 0".
  await playToSessionDone(api, planned)
  expect(await stockOf(queue, item.id), 'tubes in stock after Session done').toBe(0)
})

test('REG-86 a planned item removed from the inventory is skipped and does not block Session done', async () => {
  const { queue, api } = await newQueueMaster('removed item')
  const cost = pesos(450)
  const removed = await addShuttles(queue, { name: 'Removed', stock: 8, unitCostMinor: cost })
  const kept = await addShuttles(queue, { name: 'Kept', stock: 7, unitCostMinor: cost })
  const planned = await createSession(
    queue,
    oneCourt(
      'REG-86',
      estimate({
        shuttles: [
          { inventoryItemId: removed.id, tubes: 3 },
          { inventoryItemId: kept.id, tubes: 2 },
        ],
      }),
    ),
  )
  await removeItem(queue, removed.id)
  expect((await inventory(queue)).map((i) => i.id)).toEqual([kept.id])

  await playToSessionDone(api, planned)
  // [D-2026-11-26-01, Skipped; financials:112] "A removed item is skipped"; the other line still counts.
  expect(await stockOf(queue, kept.id), 'tubes of the kept item').toBe(7 - 2)
  // The inventory no longer lists the removed item; removing it again answers it as stored.
  expect((await removeItem(queue, removed.id)).stock, 'tubes of the removed item').toBe(8)
})

test('REG-86b a session with no estimate leaves all stock as it was at Session done', async () => {
  const { queue, api } = await newQueueMaster('no estimate')
  const item = await addShuttles(queue, { name: 'Brand', stock: 5, unitCostMinor: pesos(450) })
  const planned = await createSession(queue, oneCourt('REG-86b', null))
  expect((await readCost(queue, planned.sessionId)).estimate).toBeNull()

  await playToSessionDone(api, planned)
  // [D-2026-11-26-01, Skipped; financials:112] "A session with no estimate … deducts nothing."
  const after = await inventory(queue)
  expect(
    after.map((i) => [i.id, i.stock]),
    'tubes in stock',
  ).toEqual([[item.id, 5]])
})

test('REG-86c a session marked invalid leaves its planned items stock as it was', async () => {
  const { queue, api } = await newQueueMaster('invalid session')
  const item = await addShuttles(queue, { name: 'Brand', stock: 5, unitCostMinor: pesos(450) })
  const planned = await createSession(
    queue,
    oneCourt('REG-86c', estimate({ shuttles: [{ inventoryItemId: item.id, tubes: 2 }] })),
  )
  const { sessionId } = planned
  // The plan is saved, so there is something to deduct.
  expect((await readCost(queue, sessionId)).input?.shuttles).toEqual([
    { inventoryItemId: item.id, tubes: 2 },
  ])
  await startWithFour(api, planned)
  await api.result(sessionId, await startOneMatch(api, sessionId), 'A')
  await markSessionInvalid(queue, sessionId, 'REG-86c')
  expect((await api.readSession(sessionId)).session.state).toBe('invalid')
  // [D-2026-11-26-01, Skipped; financials:112] "an invalid session, deducts nothing".
  expect(await stockOf(queue, item.id), 'tubes in stock').toBe(5)
})
