import { randomUUID } from 'node:crypto'
import type { ApiReply, AppClient } from '../../src/api/client.ts'
import {
  activate,
  addClub,
  DAY,
  daysBetween,
  errorOf,
  MINUTE,
  manilaDay,
  type OwnClub,
  type Price,
  prepareSession,
  readClub,
  readPayments,
  said,
  sendPrice,
  sessionDone,
  signInClub,
  startOneMatch,
  type Term,
  today,
} from '../../src/api/licenses.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { advanceClock, readClock, resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { knownDefect } from '../../src/known-defect.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { finishRunningSessions } from '../../src/sim/engine.ts'

/**
 * A club's license, from Admin to the club's Queue app. Every test adds its own club.
 *
 * Sources, named at each expectation:
 * - [clubs-licenses] docs/business_logic/product/admin/modules/clubs-licenses/README.md
 * - [license flow] clubs-licenses/flow/license-lifecycle.md
 * - [financials] docs/business_logic/product/queue/modules/financials/README.md
 * - [A-LICENSE] docs/screens/product/modules/admin/clubs-licenses.md
 * - [A-SALES] docs/screens/product/modules/admin/sales.md
 * - [results] docs/business_logic/product/queue/modules/results/README.md
 * - [state matrix] docs/screens/product/state-matrix.md, Club entitlement
 * - [access-home] docs/screens/product/modules/queue/access-home.md: Q-ACCESS, Q-VENUES, Q-CLUB
 * - [product-terms] docs/product-terms.md
 *
 * A month's jump outlives every sign-in (30 days for a club, 12 hours for Admin), so each test signs in
 * again after one. Refunds, the CSV and the public pages after expiry are not covered.
 */
const PRICE = { pricing: 'paid', monthly: 150_000, yearly: 1_500_000 } as const satisfies Price
const NEW_PRICE = { pricing: 'paid', monthly: 200_000, yearly: 2_100_000 } as const satisfies Price

let clients: AppClient[] = []
/** A club whose session runs in this test, so that it can be finished after a failure. */
let playing: OwnClub | undefined
let ended = false
const using = async (client: Promise<AppClient>) => {
  const signedIn = await client
  clients.push(signedIn)
  // A test that timed out keeps running for a moment: it gets no client to go on with.
  if (ended) await signedIn.dispose()
  return signedIn
}
const admin = () => using(asAdmin())
const queueOf = (club: OwnClub) => using(signInClub(club))

test.beforeEach(() => {
  test.setTimeout(5 * MINUTE)
  ended = false
  playing = undefined
})

/**
 * The clock goes back here, not in the tests: Playwright runs the hooks after a timeout too, but leaves a
 * test's own `finally` behind. A stack left a month ahead would read every seeded license as expired.
 */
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
async function finishWithin(ms: number, club: OwnClub) {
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

/** Admin activates or renews a paid club at its current price for the plan, paid today. */
async function pay(owner: AppClient, clubId: string, plan: 'Monthly' | 'Yearly' = 'Monthly') {
  const club = await readClub(owner, clubId)
  const price = plan === 'Monthly' ? club.licenseMonthly : club.licenseYearly
  return activate(owner, clubId, { plan, amountMinor: price?.amountMinor, paidOn: await today() })
}

/** The club's license is what refuses the call, not anything else about it. */
function expectNoLicense(what: string, reply: ApiReply) {
  expect(reply.status, `${what}: ${said(reply)}`).toBe(403)
  expect(errorOf(reply)?.code, what).toBe('entitlement_required')
}

/**
 * The ordinary Queue call that shows whether the club has access: it adds a venue. (Go answers the reads
 * in UNGATED, below, without a license, so they show nothing.)
 */
const addVenue = (client: AppClient, name: string) =>
  client.send('POST', '/api/venues', { id: randomUUID(), name, address: '1 Test Street' })
async function expectAccess(client: AppClient, venue: string) {
  const reply = await addVenue(client, venue)
  expect(reply.status, `Add venue: ${said(reply)}`).toBeLessThan(300)
}
const REFUSED = 'E2E Refused Hall'
const venueNames = async (client: AppClient) =>
  (await client.get<{ venues: { name: string }[] }>('/api/venues')).venues.map((v) => v.name).sort()

test('REG-61 activating a license records a payment in the club license history, once', async () => {
  const owner = await admin()
  const club = await addClub(owner, PRICE)
  const queue = await queueOf(club)
  expect(await readPayments(queue)).toEqual([])

  const paidOn = manilaDay((await readClock('go')).nowMs - DAY)
  const sourceCommandId = randomUUID()
  // [clubs-licenses, Commercial model] The amount can be changed for that payment.
  const payment = {
    plan: 'Monthly',
    amountMinor: 140_000,
    paidOn,
    reference: `GCash ${club.username}`,
    sourceCommandId,
  } as const
  const term = await activate(owner, club.clubId, payment)

  // [clubs-licenses, License payment history; D-2026-11-11-06] Date paid, plan, the period it covers,
  // amount, the generated LIC-#### number and the owner-typed text, kept as a note.
  const payments = await readPayments(queue)
  expect(payments).toMatchObject([
    {
      id: term.id,
      clubId: club.clubId,
      plan: 'monthly',
      paidOn,
      amount: { amountMinor: 140_000, currency: 'PHP' },
      notes: payment.reference,
    },
  ])
  const [recorded] = payments as [Term]
  expect(recorded.paymentReference).toMatch(/^LIC-\d{4,}$/)
  // [A-LICENSE, Covers] One month.
  const covered = daysBetween(
    manilaDay(Date.parse(recorded.startsAt)),
    manilaDay(Date.parse(recorded.endsAt)),
  )
  expect(covered).toBeGreaterThanOrEqual(28)
  expect(covered).toBeLessThanOrEqual(31)

  // [product-terms, License term: idempotent on sourceCommandId; A-LICENSE, Prevent duplicates]
  // After a timeout the operation read finds the term, and sending it again records nothing new.
  const { operation } = await owner.get<{ operation: { term: Term } | null }>(
    `/api/license-operations/${sourceCommandId}`,
  )
  expect(operation?.term).toMatchObject(recorded)
  expect((await activate(owner, club.clubId, payment)).id).toBe(term.id)
  expect(await readPayments(queue)).toEqual(payments)

  // [clubs-licenses, License payment history] Each activation records a payment with its own number; a
  // yearly renewal leaves the first as it was. [A-LICENSE, Covers] It covers one year.
  const yearly = await pay(owner, club.clubId, 'Yearly')
  const after = await readPayments(queue)
  expect(after).toHaveLength(2)
  expect(after.find((p) => p.id === term.id)).toEqual(recorded)
  const second = after.find((p) => p.id === yearly.id)
  expect(second).toMatchObject({ plan: 'yearly', amount: { amountMinor: PRICE.yearly } })
  expect(second?.paymentReference).toMatch(/^LIC-\d{4,}$/)
  expect(second?.paymentReference).not.toBe(recorded.paymentReference)
  const year = daysBetween(
    manilaDay(Date.parse(yearly.startsAt)),
    manilaDay(Date.parse(yearly.endsAt)),
  )
  expect(year).toBeGreaterThanOrEqual(365)
  expect(year).toBeLessThanOrEqual(366)
})

type SalesPayment = {
  termId: string
  clubId: string
  clubName: string
  plan: string
  paidOn: string
  amount: { amountMinor: number }
}
type Sales = { report: { today: string; recentPayments: SalesPayment[] } }
type ClubSales = {
  report: {
    months: { month: string; paid: { amountMinor: number } }[]
    totals: { paid: { amountMinor: number } }
  }
}

test('REG-61b a recorded payment is in Admin sales, in the month it was paid, with its amount', async () => {
  // Recent payments lists only the newest few, so go to a day on which nothing is recorded as paid
  // (this run's other payments, or an earlier run's, are on other days).
  let owner = await admin()
  let sales = await owner.get<Sales>('/api/sales?period=7d')
  while (sales.report.recentPayments.some((p) => p.paidOn === sales.report.today)) {
    await advanceClock(DAY)
    owner = await admin()
    sales = await owner.get<Sales>('/api/sales?period=7d')
  }
  const club = await addClub(owner, PRICE)
  const clubSales = async () =>
    (await owner.get<ClubSales>(`/api/sales/clubs/${club.clubId}`)).report
  const before = await clubSales()
  expect(before.months.map((m) => m.paid.amountMinor)).toEqual([0, 0, 0, 0, 0, 0])

  const paidOn = sales.report.today
  const lastMonth = before.months.at(-2)?.month
  const thisMonth = before.months.at(-1)?.month
  expect(thisMonth).toBe(paidOn.slice(0, 7))
  const term = await activate(owner, club.clubId, {
    plan: 'Monthly',
    amountMinor: 123_400,
    paidOn,
  })
  await activate(owner, club.clubId, {
    plan: 'Yearly',
    amountMinor: 1_111_100,
    paidOn: `${lastMonth}-15`,
  })
  // [clubs-licenses, Commercial model] Recorded payments keep their amount after a price change.
  expect((await sendPrice(owner, club.clubId, NEW_PRICE)).status).toBe(200)

  // [D-2026-11-08-01] Revenue counts each recorded license payment in the month it was paid.
  const after = await clubSales()
  expect(after.months.map((m) => [m.month, m.paid.amountMinor])).toEqual(
    before.months.map(({ month }) => [
      month,
      month === thisMonth ? 123_400 : month === lastMonth ? 1_111_100 : 0,
    ]),
  )
  // [A-LICENSE's page, A-CLUB-SALES] Paid to ROTRA: the recorded payments in the six months.
  expect(after.totals.paid.amountMinor).toBe(123_400 + 1_111_100)

  // [A-SALES, Recent payments] The latest six in the period: the club, plan, paid date and amount.
  const { report } = await owner.get<Sales>('/api/sales?period=7d')
  expect(report.recentPayments.find((p) => p.termId === term.id)).toMatchObject({
    clubId: club.clubId,
    clubName: club.name,
    plan: 'Monthly',
    paidOn,
    amount: { amountMinor: 123_400 },
  })
})

/** [D-2026-11-11-06] License terms stack. What Go does differently is in REG-62b, 62c and 62d. */
test('REG-62 terms stack: a first term starts today, an early renewal after the current term', async () => {
  const owner = await admin()
  const club = await addClub(owner, PRICE)

  // A club with no current term starts today.
  const days = [await today()]
  const current = await pay(owner, club.clubId)
  days.push(await today())
  expect(days).toContain(manilaDay(Date.parse(current.startsAt)))

  // There is no start-date field: a sent one is refused and records nothing.
  const before = await readClub(owner, club.clubId)
  const dated = await owner.send('POST', `/api/clubs/${club.clubId}/licenses`, {
    sourceCommandId: randomUUID(),
    plan: 'Monthly',
    amountMinor: PRICE.monthly,
    paidOn: days[0],
    startsOn: days[0],
  })
  expect(dated.status, said(dated)).toBe(422)
  expect(await readClub(owner, club.clubId)).toEqual(before)

  // An early renewal never shortens or overlaps the current term, and leaves no day out.
  const renewal = await pay(owner, club.clubId, 'Yearly')
  const { terms } = await readClub(owner, club.clubId)
  expect(terms).toHaveLength(2)
  expect(terms.find((t) => t.id === current.id)).toEqual(before.terms[0])
  const gap = Date.parse(renewal.startsAt) - Date.parse(current.endsAt)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(DAY)
})

test('REG-62b an early renewal starts the day after the current term ends [known bug: it starts on the same day]', async () => {
  const owner = await admin()
  const club = await addClub(owner, PRICE)
  const current = await pay(owner, club.clubId)
  const renewal = await pay(owner, club.clubId)
  // `endsAt` is the instant access ends, so the term's last day is the day of the moment before it.
  const lastDay = manilaDay(Date.parse(current.endsAt) - 1)
  const firstDay = manilaDay(Date.parse(renewal.startsAt))
  await knownDefect(
    {
      id: 'REG-62b',
      bug: "an early renewal starts on the current term's last day",
      match: /the renewal starts 0 days after the current term's last day/,
    },
    async () => {
      // [clubs-licenses, Terms stack; D-2026-11-11-06] It starts the day after the current term ends.
      const days = daysBetween(lastDay, firstDay)
      if (days !== 1)
        throw new Error(`the renewal starts ${days} days after the current term's last day`)
    },
  )
})

test('REG-62c an early renewal keeps the club in after the current term ends [known bug: the club is locked out]', async () => {
  let owner = await admin()
  const club = await addClub(owner, PRICE)
  const current = await pay(owner, club.clubId)
  const renewal = await pay(owner, club.clubId)
  await expectAccess(await queueOf(club), 'E2E First Term Hall')

  const { nowMs } = (await setClock(Date.parse(renewal.startsAt) + DAY))[0] ?? { nowMs: 0 }
  expect(nowMs).toBeGreaterThan(Date.parse(current.endsAt))
  expect(nowMs).toBeLessThan(Date.parse(renewal.endsAt))
  owner = await admin()
  expect((await readClub(owner, club.clubId)).terms.map((t) => t.id)).toContain(renewal.id)
  const queue = await queueOf(club)
  await knownDefect(
    {
      id: 'REG-62c',
      bug: 'access ends with the first term although an early renewal covers today',
      match: /refused inside the renewal's term: 403 .*entitlement_required/,
    },
    async () => {
      // [clubs-licenses, Commercial model] The renewal gives access for the period it covers.
      const reply = await addVenue(queue, 'E2E Renewal Hall')
      if (reply.status >= 300) throw new Error(`refused inside the renewal's term: ${said(reply)}`)
    },
  )
})

test('REG-62d a second early renewal starts after the first one [known bug: the two overlap]', async () => {
  const owner = await admin()
  const club = await addClub(owner, PRICE)
  await pay(owner, club.clubId)
  const first = await pay(owner, club.clubId)
  const second = await pay(owner, club.clubId)
  await knownDefect(
    {
      id: 'REG-62d',
      bug: 'a second early renewal covers the same period as the first',
      match: /the second renewal covers the same period as the first/,
    },
    async () => {
      // [clubs-licenses, Terms stack; D-2026-11-11-06] Terms stack; none overlaps.
      if (second.startsAt === first.startsAt && second.endsAt === first.endsAt)
        throw new Error('the second renewal covers the same period as the first')
      expect(Date.parse(second.startsAt)).toBeGreaterThanOrEqual(Date.parse(first.endsAt))
    },
  )
})

test('REG-63 prices: a refused price changes nothing, a new price is for later payments only', async () => {
  const owner = await admin()
  const club = await addClub(owner, PRICE)
  const queue = await queueOf(club)
  const first = await pay(owner, club.clubId)
  const before = await readClub(owner, club.clubId)

  // [clubs-licenses, Commercial model] Whole amounts above zero; yearly less than twelve times monthly.
  const refused: [string, number, number][] = [
    ['yearly is twelve times monthly', 150_000, 1_800_000],
    ['yearly is over twelve times monthly', 150_000, 1_900_000],
    ['monthly is zero', 0, 1_500_000],
    ['yearly is zero', 150_000, 0],
    ['both are zero', 0, 0],
    ['monthly is negative', -150_000, 1_500_000],
    ['yearly is negative', 150_000, -1_500_000],
    ['monthly is a fraction of a centavo', 150_000.5, 1_500_000],
    ['yearly is a fraction of a centavo', 150_000, 1_500_000.5],
  ]
  for (const [why, monthly, yearly] of refused) {
    const reply = await sendPrice(owner, club.clubId, { pricing: 'paid', monthly, yearly })
    expect(reply.status, `${why}: ${said(reply)}`).toBe(422)
    expect(errorOf(reply)?.fields?.price, why).toBeTruthy()
    expect(await readClub(owner, club.clubId), why).toEqual(before)
  }

  // One peso under twelve times monthly is a price.
  const lowest = { pricing: 'paid', monthly: 200_000, yearly: 2_399_900 } as const
  expect((await sendPrice(owner, club.clubId, lowest)).status).toBe(200)
  expect((await sendPrice(owner, club.clubId, NEW_PRICE)).status).toBe(200)
  expect(await readClub(owner, club.clubId)).toMatchObject({
    licensePricing: 'paid',
    licenseMonthly: { amountMinor: NEW_PRICE.monthly },
    licenseYearly: { amountMinor: NEW_PRICE.yearly },
  })

  // [clubs-licenses, Commercial model] The recorded payment keeps its amount; the next has the new one.
  const recorded = before.terms.map((t) => [t.id, t.amount.amountMinor])
  expect(recorded).toEqual([[first.id, PRICE.monthly]])
  expect((await readPayments(queue)).map((p) => [p.id, p.amount.amountMinor])).toEqual(recorded)
  const second = await pay(owner, club.clubId)
  const amounts = new Map((await readPayments(queue)).map((p) => [p.id, p.amount.amountMinor]))
  expect(amounts).toEqual(
    new Map([
      [first.id, PRICE.monthly],
      [second.id, NEW_PRICE.monthly],
    ]),
  )
})

/** [clubs-licenses, Commercial model] The monthly and the yearly price are each whole pesos. */
const CENTAVOS = [
  { id: 'REG-63b', plan: 'monthly', price: { ...PRICE, monthly: 150_050 }, shown: '₱1,500.50' },
  { id: 'REG-63c', plan: 'yearly', price: { ...PRICE, yearly: 1_500_050 }, shown: '₱15,000.50' },
] as const
for (const { id, plan, price, shown } of CENTAVOS)
  test(`${id} a ${plan} price with centavos is refused [known bug: Go takes it]`, async () => {
    const owner = await admin()
    const club = await addClub(owner, PRICE)
    const before = await readClub(owner, club.clubId)
    await knownDefect(
      {
        id,
        bug: `a ${plan} price that is not whole pesos is saved`,
        match: new RegExp(`a ${plan} price of ${shown.replace('.', '\\.')} was saved`),
      },
      async () => {
        const reply = await sendPrice(owner, club.clubId, price)
        const after = await readClub(owner, club.clubId)
        const saved = plan === 'monthly' ? after.licenseMonthly : after.licenseYearly
        if (reply.status === 200 && saved?.amountMinor === price[plan])
          throw new Error(`a ${plan} price of ${shown} was saved`)
        expect(reply.status, said(reply)).toBe(422)
        expect(errorOf(reply)?.fields?.price).toBeTruthy()
        expect(after).toEqual(before)
      },
    )
  })

test('REG-64 a Free club: terms at ₱0 give access and expire; back to paid keeps the last paid price', async () => {
  let owner = await admin()
  const club = await addClub(owner, PRICE)
  let queue = await queueOf(club)
  // [clubs-licenses, Adding a club] No Queue app before the platform owner activates a license.
  expectNoLicense('Add venue, never licensed', await addVenue(queue, REFUSED))

  // [clubs-licenses, Commercial model, Free clubs] The last paid price stays as the starting value.
  const lastPaid = {
    licenseMonthly: { amountMinor: PRICE.monthly },
    licenseYearly: { amountMinor: PRICE.yearly },
  }
  expect((await sendPrice(owner, club.clubId, { pricing: 'free' })).status).toBe(200)
  expect(await readClub(owner, club.clubId)).toMatchObject({
    licensePricing: 'free',
    ...lastPaid,
  })

  // [same section] Recorded at ₱0 and shown as Free. [product-terms, License term] No date paid.
  const free = await activate(owner, club.clubId, { plan: 'Monthly' })
  expect(await readPayments(queue)).toMatchObject([
    {
      id: free.id,
      plan: 'monthly',
      pricingAtActivation: 'free',
      paidOn: null,
      amount: { amountMinor: 0 },
    },
  ])
  // [same section] Access and expiry work exactly as for a paying club.
  await expectAccess(queue, 'E2E Free Hall')
  await setClock(Date.parse(free.endsAt) + DAY)
  owner = await admin()
  queue = await queueOf(club)
  expectNoLicense('Add venue, Free term over', await addVenue(queue, REFUSED))

  // [same section] Back to paid, from the last paid price; the ₱0 term keeps its amount.
  const { licenseMonthly, licenseYearly } = await readClub(owner, club.clubId)
  const paidAgain = await sendPrice(owner, club.clubId, {
    pricing: 'paid',
    monthly: licenseMonthly?.amountMinor ?? 0,
    yearly: licenseYearly?.amountMinor ?? 0,
  })
  expect(paidAgain.status, said(paidAgain)).toBe(200)
  expect(await readClub(owner, club.clubId)).toMatchObject({
    licensePricing: 'paid',
    ...lastPaid,
  })
  const paid = await pay(owner, club.clubId)
  const amounts = (await readPayments(queue)).map((p): [string, number] => [
    p.id,
    p.amount.amountMinor,
  ])
  expect(new Map(amounts)).toEqual(
    new Map([
      [free.id, 0],
      [paid.id, PRICE.monthly],
    ]),
  )
  await expectAccess(queue, 'E2E Paid Hall')
  // The refused calls added nothing.
  expect(await venueNames(queue)).toEqual(['E2E Free Hall', 'E2E Paid Hall'])
})

/**
 * Reads the docs put behind the license gate, which Go answers without checking the license. REG-65 reads
 * them again after the renewal. The club settings are every read the Club settings sections have of their own.
 *
 * Not here: GET /api/license and GET /api/sessions. The license gate itself reads them to draw the gate
 * (`realGetClubAccess` in packages/data/src/real/queue.ts: has the license ended, and which session may
 * still be finished), so whether they should be refused is the owner's decision.
 */
const UNGATED = [
  // [clubs-licenses, Expiry] No Queue app, including its saved players.
  { id: 'REG-65b', what: 'saved players', path: '/api/club/players' },
  // [financials] Inventory is behind the license gate: an expired club cannot open it.
  { id: 'REG-65c', what: 'inventory', path: '/api/inventory' },
  // [access-home, Q-VENUES] License-gated.
  { id: 'REG-65d', what: 'venues', path: '/api/venues' },
  // [state matrix; access-home, Q-ACCESS] Expired license: no club settings.
  { id: 'REG-65e', what: 'club settings', path: '/api/club' },
  { id: 'REG-65f', what: 'club invite link', path: '/api/club/invite' },
  { id: 'REG-65g', what: 'trusted hosts', path: '/api/club/trusted-hosts' },
]

test('REG-65 after expiry the club cannot use Queue; a renewal starts today and restores access', async () => {
  let owner = await admin()
  const club = await addClub(owner, PRICE)
  playing = club
  const term = await pay(owner, club.clubId)
  let queue = await queueOf(club)
  // A finished session, for the historical reports.
  const { nowMs } = await readClock('go')
  const api = new QueueMasterApi(queue)
  const startAt = nowMs + 10 * MINUTE
  const sessionId = await prepareSession(api, 'REG-65', startAt, startAt + 60 * MINUTE)
  await setClock(startAt)
  await api.startSession(sessionId)
  await api.result(sessionId, await startOneMatch(api, sessionId), 'A')
  expect(await sessionDone(api, sessionId)).toMatchObject({ state: 'done' })

  const saved = (await api.clubPlayers())[0]
  // Something to read back in the inventory and the trusted hosts too.
  await queue.post('/api/inventory', {
    id: randomUUID(),
    name: 'E2E Shuttles',
    category: 'shuttlecocks',
    unit: 'tube',
    stock: 3,
    unitCostMinor: 90_000,
  })
  await queue.post('/api/club/trusted-hosts', { clubPlayerId: saved?.id })
  const gated = [
    `/api/club/players/${saved?.id}`,
    `/api/sessions/${sessionId}`,
    `/api/sessions/${sessionId}/roster`,
    `/api/sessions/${sessionId}/matches`,
    `/api/sessions/${sessionId}/results`,
  ]
  const reads = [...gated, ...UNGATED.map(({ path }) => path)]
  const licensed: unknown[] = []
  for (const path of reads) licensed.push(await queue.get(path))

  // Five days after the term ended.
  await setClock(Date.parse(term.endsAt) + 5 * DAY)
  owner = await admin()
  queue = await queueOf(club)
  // [clubs-licenses, Expiry] No Queue app, including saved players and historical reports.
  // (The reads Go still answers: REG-65b to REG-65g.)
  for (const path of gated) expectNoLicense(path, await queue.send('GET', path))
  expectNoLicense('Add venue', await addVenue(queue, REFUSED))
  // [clubs-licenses, Expiry] Starting a new session requires renewal: none can be made either.
  const now = (await readClock('go')).nowMs
  await expect(
    new QueueMasterApi(queue).createSession({
      title: 'REG-65 refused',
      venueId: randomUUID(),
      startAt: now + 10 * MINUTE,
      endAt: now + 70 * MINUTE,
      allowSingles: false,
      allowDoubles: true,
      minimumGames: 0,
      minimumIsCalculated: false,
      expectedPlayers: 4,
      playersPerCourt: 4,
      courts: [{ label: 'Court 1' }],
    }),
  ).rejects.toMatchObject({ status: 403, body: { error: { code: 'entitlement_required' } } })

  // [clubs-licenses, Terms stack; D-2026-11-11-06] No current term: the renewal starts today.
  const days = [await today()]
  const renewal = await pay(owner, club.clubId)
  days.push(await today())
  expect(days).toContain(manilaDay(Date.parse(renewal.startsAt)))

  // [license flow, 3 and 5] Access is back, with everything as it was: the refused calls added
  // no venue and no session.
  const restored: unknown[] = []
  for (const path of reads) restored.push(await queue.get(path))
  expect(restored).toEqual(licensed)
  expect((await new QueueMasterApi(queue).listSessions()).map((s) => s.id)).toEqual([sessionId])
})

for (const { id, what, path } of UNGATED)
  test(`${id} an expired club cannot read its ${what} [known bug: Go still answers]`, async () => {
    const owner = await admin()
    const club = await addClub(owner, PRICE)
    const term = await pay(owner, club.clubId)
    await setClock(Date.parse(term.endsAt) + DAY)
    const queue = await queueOf(club)
    expectNoLicense('Add venue', await addVenue(queue, REFUSED))
    await knownDefect(
      {
        id,
        bug: `the ${what} read does not check the license`,
        match: new RegExp(`an expired club read its ${what} \\(200\\)`),
      },
      async () => {
        const reply = await queue.send('GET', path)
        if (reply.status === 200) throw new Error(`an expired club read its ${what} (200)`)
        expectNoLicense(path, reply)
      },
    )
  })

test('REG-66 a session active at expiry finishes with Session done; starting another is refused', async () => {
  let owner = await admin()
  const club = await addClub(owner, PRICE)
  playing = club
  const term = await pay(owner, club.clubId)
  const end = Date.parse(term.endsAt)

  // Two sessions prepared half an hour before the term ends; the first is live when it does.
  await setClock(end - 40 * MINUTE)
  const queue = await queueOf(club)
  const api = new QueueMasterApi(queue)
  const live = await prepareSession(api, 'REG-66 live', end - 30 * MINUTE, end + 60 * MINUTE)
  const nextStart = end + 90 * MINUTE
  const next = await prepareSession(api, 'REG-66 next', nextStart, nextStart + 60 * MINUTE)
  const { session: prepared } = await api.readSession(next)
  await setClock(end - 30 * MINUTE)
  await api.startSession(live)
  const matchId = await startOneMatch(api, live)

  await setClock(end + 10 * MINUTE)
  // [state matrix] The license has ended for everything but that session.
  expectNoLicense('Add venue', await addVenue(queue, REFUSED))
  expectNoLicense('the other session', await queue.send('GET', `/api/sessions/${next}`))
  // [clubs-licenses, Expiry, Exception] It may finish: Match done, then Session done.
  expect((await api.readSession(live)).session.state).toBe('active')
  await api.result(live, matchId, 'A')
  expect(await sessionDone(api, live)).toMatchObject({ state: 'done', accepted: true })

  // [clubs-licenses, Expiry] Starting a new session requires renewal. It is its planned start, and no
  // other session runs, so only the license stands in the way.
  await setClock(nextStart)
  const start = { expectedRevision: prepared.revision, newEndAt: null }
  const startNext = () =>
    queue.send<{ state: string }>('POST', `/api/sessions/${next}/start`, start)
  expectNoLicense('Start session', await startNext())

  owner = await admin()
  await pay(owner, club.clubId)
  // The refused calls changed nothing: the session is still prepared and no venue was added.
  expect((await api.readSession(next)).session).toEqual(prepared)
  expect(await venueNames(queue)).toEqual(['E2E License Hall'])
  expect((await api.readSession(live)).session.state).toBe('completed')
  // [results] The match finished after expiry is a counted game for all four players.
  expect((await api.standings(live))?.map((row) => row.games)).toEqual([1, 1, 1, 1])
  const started = await startNext()
  expect(started.status, said(started)).toBe(200)
  expect(started.body.state).toBe('active')
  expect(await sessionDone(api, next)).toMatchObject({ state: 'done' })
})
