import type { BrowserContext, Page } from '@playwright/test'
import { readClock, setClock } from '../clock.ts'
import { apiCallsSettled } from './sign-in.ts'

export const MINUTE = 60_000

/**
 * Virtual time for a UI journey: every app server's clock (setClock) and each role's browser clock
 * (Playwright's `clock`, installed by `rolePage`) jump to `nowMs` together and then keep ticking
 * in real time. Never earlier than real time (the database keeps real time).
 *
 * A jump also runs out each page's access pass and the refresh grace window (both follow the server
 * clock), so every page's pass is renewed here before the journey goes on (`renewPass`).
 */
export async function jumpTo(nowMs: number, pages: Page[]) {
  await Promise.all(pages.map((page) => apiCallsSettled(page)))
  await setClock(nowMs)
  await Promise.all(contextsOf(pages).map((context) => context.clock.setSystemTime(nowMs)))
  for (const page of pages) await renewPass(page)
}

/**
 * Renews the page's access pass outside the page, so no page load can cut the call off, then waits
 * for the page's own calls to answer. Without it the page renews on its next call, a page load that
 * lands on that renewal loses the new refresh pass, and the next jump ends the session as a reused
 * pass (backend open decision B-64). A page that is not signed in gets a refusal, which is ignored.
 */
async function renewPass(page: Page) {
  let origin: string
  try {
    origin = new URL(page.url()).origin
  } catch {
    return
  }
  if (!origin.startsWith('http')) return
  await page.context().request.post(`${origin}/api/auth/refresh`, {
    data: {},
    failOnStatusCode: false,
  })
  await apiCallsSettled(page)
}

/** Moves server and browser clocks `ms` past the Queue app's current virtual now. */
export async function advance(ms: number, pages: Page[]) {
  const { nowMs } = await readClock('queue')
  await jumpTo(nowMs + ms, pages)
  return nowMs + ms
}

export async function virtualNow() {
  return (await readClock('queue')).nowMs
}

function contextsOf(pages: Page[]): BrowserContext[] {
  return [...new Set(pages.map((page) => page.context()))]
}
