import type { Page, Response } from '@playwright/test'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { appUrl } from '../../src/stack.ts'
import { liveSession } from '../../src/ui/journeys.ts'
import { abandonCreatedSessions, consoleTab } from '../../src/ui/queue.ts'
import { rolePage, signInPlayer } from '../../src/ui/sign-in.ts'

test.use({ actionTimeout: 15_000 })

/**
 * Evidence only (an unexplained one-off "My night" never showed, 2026-12-03): the Player page's
 * /api responses, attached when the journey fails. Path without the query, status, and for an error
 * only the envelope's code and message; never headers, cookies or any other body.
 */
const playerApi: string[] = []
function recordPlayerApi(page: Page) {
  const start = Date.now()
  page.on('response', async (response: Response) => {
    const url = new URL(response.url())
    if (!url.pathname.startsWith('/api/')) return
    let error = ''
    if (response.status() >= 400) {
      const body = await response.json().catch(() => null)
      const { code, message } = body?.error ?? {}
      error = ` ${String(code ?? '')} ${String(message ?? '')}`.trimEnd()
    }
    const line = `+${Date.now() - start}ms ${response.request().method()} ${url.host}${url.pathname} -> ${response.status()}${error}`
    playerApi.push(line)
  })
  page.on('requestfailed', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/'))
      playerApi.push(
        `+${Date.now() - start}ms ${request.method()} ${url.host}${url.pathname} failed ${request.failure()?.errorText ?? ''}`,
      )
  })
}

// Clean up on the journey's own virtual time first (court actions follow the server clock).
test.afterEach(async () => {
  const testInfo = test.info()
  if (testInfo.status !== testInfo.expectedStatus && playerApi.length)
    await testInfo.attach('player-api-responses', {
      body: playerApi.join('\n'),
      contentType: 'text/plain',
    })
  playerApi.length = 0
  await abandonCreatedSessions()
  await resetClock()
})

const myNight = (page: Page) => page.getByRole('region', { name: 'My night' })

/** The signed-in Player's Request a match: doubles, every spot Anyone, Send request. */
async function requestAMatch(player: Page) {
  await myNight(player).getByRole('button', { name: 'Request a match', exact: true }).click()
  const sheet = player.getByRole('dialog', { name: 'Request a match' })
  // The sheet's options (allowed formats, present players) load after it opens.
  await expect(
    sheet.getByRole('radiogroup', { name: 'Format' }).getByRole('radio', { checked: true }),
  ).toBeVisible()
  await sheet.getByRole('button', { name: /^Partner: Anyone/ }).waitFor()
  await sheet.getByRole('button', { name: 'Send request', exact: true }).click()
  await expect(sheet).toBeHidden({ timeout: 30_000 })
  await expect(myNight(player).getByText('Match request sent · the QM decides')).toBeVisible()
}

/** The live console's Match requests · N (the Requests sheet). */
async function openRequests(qm: Page, count: number) {
  await qm.reload()
  const button = qm.getByRole('button', { name: `Match requests · ${count} waiting`, exact: true })
  await expect(button).toBeVisible({ timeout: 30_000 })
  await button.click()
  return qm.getByRole('dialog', { name: 'Requests' })
}

/**
 * UI-17: a registered Player on the session page sends Request a match (doubles, Anyone); the
 * Queue Master adds it to the queue; a second request is Declined and the Player sees it closed.
 */
test('UI-17 Request a match: added to the queue, then a second one declined', async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const player = await rolePage(browser)
  recordPlayerApi(player)
  await signInPlayer(player, 1)
  // Everyone present, the requester included (the Queue Master marks presence; see UI-17 I'm here).
  const { qm, link, roster } = await liveSession(browser, {
    title: 'UI-17 Requests',
    rosterSize: 8,
    slot: { startHour: 1, endHour: 2 },
    others: [player],
  })
  const me = roster[0]
  if (!me) throw new Error('[e2e] No seeded player 1.')

  // The clocks jumped to the session, so the Player's access pass has expired in Go's virtual time. The Queue
  // page reads Player access across origins and cannot refresh it; the Player app does, when it loads.
  await player.goto(appUrl('player'))
  await expect(player.getByRole('link', { name: 'My profile', exact: true })).toBeVisible()
  await player.reload()
  await expect(player.getByRole('link', { name: 'My profile', exact: true })).toBeVisible()

  // The Player's own night on the Queue session page (the Player app's sign-in, real mode).
  await player.goto(link)
  await expect(myNight(player)).toBeVisible({ timeout: 30_000 })
  await expect(myNight(player).getByText('Not in a queued match')).toBeVisible()

  // First request: the Queue Master adds it to the queue.
  await requestAMatch(player)
  let requests = await openRequests(qm, 1)
  await expect(requests.getByText(/asks for a .* match/)).toBeVisible()
  await requests.getByRole('button', { name: 'Add to queue', exact: true }).click()
  await expect(qm.getByText('Match added to the queue')).toBeVisible({ timeout: 30_000 })
  // The Requests sheet is modal (it hides the console tabs) and stays open after Add to queue.
  await requests.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(requests).toBeHidden()
  await expect(consoleTab(qm, 'Main Queue')).toHaveAccessibleName(/^Main Queue 1 waiting/)

  await player.reload()
  await expect(myNight(player).getByText(/^In queue #1 · /)).toBeVisible({ timeout: 30_000 })
  await expect(myNight(player).getByText('Match request sent · the QM decides')).toHaveCount(0)

  // Second request: Declined; the Player's request is closed.
  await requestAMatch(player)
  requests = await openRequests(qm, 1)
  await requests.getByRole('button', { name: 'Decline', exact: true }).click()
  await expect(qm.getByText(/'s match request declined$/)).toBeVisible({ timeout: 30_000 })

  await player.reload()
  await expect(myNight(player)).toBeVisible({ timeout: 30_000 })
  await expect(myNight(player).getByText('Match request sent · the QM decides')).toHaveCount(0)
  await expect(
    myNight(player).getByRole('button', { name: 'Request a match', exact: true }),
  ).toBeVisible()
})

// The route exists since Q24.2 (POST /api/public-sessions/[slug]/check-in; REG-31 covers it over HTTP).
// The browser journey (My night > I'm here) is not written yet; UI-17 above has the Queue Master
// mark the requester present instead.
test.fixme("UI-17 I'm here: the signed-in Player checks themselves in from My night", () => {})
