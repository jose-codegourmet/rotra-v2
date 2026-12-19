import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  type Request,
} from '@playwright/test'
import { clubAccount, readAccounts } from '../accounts.ts'
import { type AppName, appUrl } from '../stack.ts'

/**
 * One browser context per role, so each keeps its own app cookies. Its clock is installed at real
 * time (it keeps ticking); `jumpTo` in ./time.ts moves it with the server clocks.
 */
export async function rolePage(browser: Browser) {
  // Reduced motion: with the installed clock, sheet close animations never finish, so a closed
  // sheet stays on screen (the same reason watch mode sets it).
  const context = await browser.newContext({
    baseURL: appUrl('queue'),
    timezoneId: 'Asia/Manila',
    reducedMotion: 'reduce',
  })
  await context.clock.install()
  trackApiCalls(context)
  return context.newPage()
}

/** Each role context's `/api` calls that have not answered yet (live-update streams left out). */
const apiCallsInFlight = new WeakMap<BrowserContext, Set<Request>>()

function trackApiCalls(context: BrowserContext) {
  const calls = new Set<Request>()
  apiCallsInFlight.set(context, calls)
  context.on('request', (request) => {
    if (request.resourceType() === 'eventsource') return
    if (new URL(request.url()).pathname.startsWith('/api/')) calls.add(request)
  })
  context.on('requestfinished', (request) => calls.delete(request))
  context.on('requestfailed', (request) => calls.delete(request))
}

/**
 * Waits until the page's `/api` calls have answered, a refresh among them, so a page load that
 * follows cannot cut one off. Gives up quietly after `timeoutMs` (a call that hangs is the test's
 * own failure to report, not this wait's).
 */
export async function apiCallsSettled(page: Page, timeoutMs = 5_000) {
  const calls = apiCallsInFlight.get(page.context())
  if (!calls) return
  const deadline = Date.now() + timeoutMs
  while (calls.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

async function fill(
  page: Page,
  app: AppName,
  idLabel: string,
  identifier: string,
  password: string,
) {
  await page.goto(`${appUrl(app)}/login`)
  await page.getByLabel(idLabel, { exact: true }).fill(identifier)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 60_000 })
}

/** Admin: the seeded platform owner signs in on the admin app's login screen. */
export async function signInAdmin(page: Page) {
  const { admin } = readAccounts()
  await fill(page, 'admin', 'Email', admin.email, admin.password)
}

/** Queue: a seeded club account (the Queue Master; 0 is the first club) signs in with the club username. */
export async function signInQueueMaster(page: Page, club = 0) {
  const { username, password } = clubAccount(club)
  await fill(page, 'queue', 'Username', username, password)
}

/** Player Information: seeded player `n` signs in with their email. */
export async function signInPlayer(page: Page, n: number) {
  const player = readAccounts().players.find((entry) => entry.n === n)
  if (!player) throw new Error(`[e2e] No seeded player ${n}.`)
  await fill(page, 'player', 'Email', player.email, player.password)
}
