import { PageVisitor, slugOf } from '../../src/api/access-publishing.ts'
import type { AwardClub } from '../../src/api/awards.ts'
import type { AppClient } from '../../src/api/client.ts'
import { namesClub, playShareNight } from '../../src/api/published-standings-names.ts'
import { maskedName } from '../../src/api/session-page-privacy.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'
import { appUrl } from '../../src/stack.ts'
import { rolePage } from '../../src/ui/sign-in.ts'
import { advance, MINUTE } from '../../src/ui/time.ts'

test.use({ actionTimeout: 15_000 })

let club: AwardClub | undefined
let visitor: PageVisitor | undefined
const opened: AppClient[] = []

test.afterEach(async () => {
  try {
    await club?.closeOpen()
  } finally {
    for (const client of opened.splice(0)) await client.dispose()
    await visitor?.dispose()
    await club?.dispose()
    club = undefined
    visitor = undefined
    await resetClock()
  }
})

/**
 * UI-18: a visitor opens Share leaderboard on a finished session's public page. Every full name is in the
 * Standings, but on the image Private and Always private players and guests are masked
 * (docs/business_logic/product/player-information/modules/ranking/README.md, "What a player may share").
 * Public players are named in full, and so are unclaimed ones, who are public until they register
 * (docs/business_logic/product/player-information/modules/identity/README.md, "Profile visibility").
 * The night is made through the API; the browser only reads the page.
 */
test('UI-18 Share leaderboard masks Private and Always private players and guests; the Standings name everyone', async ({
  browser,
}) => {
  test.setTimeout(5 * MINUTE)
  // An earlier spec may have left the clock ahead.
  await resetClock()
  const admin = await asAdmin()
  try {
    ;({ club } = await namesClub(admin))
  } finally {
    await admin.dispose()
  }
  const { sessionId, inFull, masked } = await playShareNight(club, opened)
  visitor = await PageVisitor.open()
  const slug = await slugOf(club.client, sessionId)
  await visitor.afterPublishing(club.client, sessionId, slug, { slides: ['standings'] })

  const page = await rolePage(browser)
  try {
    // The browser's clock joins the night's.
    await advance(MINUTE, [page])
    await page.goto(`${appUrl('player')}/s/${slug}?tab=leaderboard`)

    const standings = page.getByRole('region', { name: 'Leaderboard', exact: true })
    const table = standings.getByRole('table')
    for (const { name } of [...inFull, ...masked]) await expect(table).toContainText(name)

    await standings.getByRole('button', { name: 'Share leaderboard', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Share leaderboard' })
    const imageRows = dialog.locator('[data-share-image] li')
    await expect(imageRows).toHaveCount(5)
    for (const { name } of inFull)
      await expect(imageRows.filter({ hasText: name }), name).toHaveCount(1)
    for (const { name } of masked)
      await expect(imageRows.filter({ hasText: maskedName(name) }), name).toHaveCount(1)
    // The token is in every word of the name, so no part of it is anywhere in the dialog, seen or not.
    const markup = (await dialog.innerHTML()).toLowerCase()
    for (const { name } of inFull)
      expect(markup, 'the search finds a name that is there').toContain(name.toLowerCase())
    for (const { name, token } of masked) expect(markup, name).not.toContain(token)
  } finally {
    await page.context().close()
  }
})
