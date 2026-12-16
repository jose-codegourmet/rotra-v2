import { randomUUID } from 'node:crypto'
import { expect, type Page, type Response } from '@playwright/test'
import { busyWindows, ensureVenue, overlaps } from '../api/schedule.ts'
import { asQueueMaster } from '../api/sign-in.ts'
import { QueueMasterApi } from '../sim/api.ts'
import { finishRunningSessions } from '../sim/engine.ts'
import { appUrl } from '../stack.ts'
import { jumpTo, MINUTE } from './time.ts'

const exact = { exact: true } as const

/** A venue for the session form's picker (venues are not under test here); reused on re-runs. */
export async function seedVenue(name: string) {
  const api = await asQueueMaster()
  await ensureVenue(api, name)
  await api.dispose()
}

const DAY = 24 * 60 * MINUTE
const MANILA = 8 * 60 * MINUTE

/** The session form's default date (tomorrow, Asia/Manila) at START:00 to END:00 PM, seen at `nowMs`. */
function tomorrowSlot(nowMs: number, slot: { startHour: number; endHour: number }) {
  const local = new Date(nowMs + MANILA)
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1)
  return {
    startMs: day + (12 + slot.startHour) * 60 * MINUTE - MANILA,
    endMs: day + (12 + slot.endHour) * 60 * MINUTE - MANILA,
  }
}

/**
 * Re-runs never reseed the database, and a finished session keeps its time (it still clashes).
 * Before Create session: moves the server clocks and `pages`' browser clocks whole days ahead
 * until the form's tomorrow at `slot` clashes with no earlier session. No move when it is free.
 */
export async function moveToFreeDay(slot: { startHour: number; endHour: number }, pages: Page[]) {
  const api = await asQueueMaster()
  const busy = await busyWindows(api)
  await api.dispose()
  const now = Date.now()
  for (let days = 0; days < 366; days++) {
    const at = now + days * DAY
    if (overlaps(busy, tomorrowSlot(at, slot))) continue
    if (days) await jumpTo(at, pages)
    return
  }
  throw new Error('[e2e] No free day for the session in the next year.')
}

/** Picks HOUR:00 PM in the session form's Starts or Ends time dialog. */
async function pickTime(page: Page, field: 'Starts' | 'Ends', hour: number) {
  await page.getByRole('button', { name: new RegExp(`^${field}: `) }).click()
  const dialog = page.getByRole('dialog', { name: field })
  await dialog.getByRole('radio', { name: 'PM', ...exact }).check()
  await dialog.getByRole('button', { name: String(hour), ...exact }).click()
  await dialog.getByRole('button', { name: ':00', ...exact }).click()
  await dialog.getByRole('button', { name: 'Done', ...exact }).click()
  await expect(
    page.getByRole('button', { name: `${field}: ${hour}:00 PM. Change time` }),
  ).toBeVisible()
}

/**
 * Q-SESSION-SETUP: Create session with the form's defaults (tomorrow, 2 courts, doubles, Fair)
 * from START:00 to END:00 PM. Every session of the club clashes with any other at the same time,
 * so each journey takes its own slot. Returns the new session's id from the Preparation URL.
 */
export async function createSession(
  page: Page,
  title: string,
  venue: string,
  slot: { startHour: number; endHour: number },
) {
  await page.goto(`${appUrl('queue')}/sessions/new`)
  await page.getByLabel('Session title').fill(title)
  await page.getByRole('button', { name: /^Venue: none chosen/ }).click()
  await page.getByRole('button', { name: new RegExp(`^${venue}\\b`) }).click()
  await pickTime(page, 'Starts', slot.startHour)
  await pickTime(page, 'Ends', slot.endHour)
  await page.getByRole('button', { name: 'Next', ...exact }).click()
  await expect(page.getByRole('switch', { name: 'Doubles' })).toBeChecked()
  await page.getByRole('button', { name: 'Next', ...exact }).click()
  await page.getByRole('button', { name: 'Create session', ...exact }).click()
  await page.waitForURL(/\/sessions\/[^/]+\/preparation/, { timeout: 30_000 })
  const id = /\/sessions\/([^/]+)\/preparation/.exec(page.url())?.[1]
  if (!id) throw new Error(`[e2e] No session id in ${page.url()}`)
  created.push(id)
  return id
}

/** Sessions this worker created, for `abandonCreatedSessions` after each journey. */
const created: string[] = []

/** Preparation › Roster and levels › Add player › Saved players, each at `level`. */
export async function addSavedPlayers(page: Page, names: string[], level = 'Intermediate Mid') {
  await page.getByRole('tab', { name: /^Roster and levels/ }).click()
  await page.getByRole('button', { name: 'Add player', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Add player' })
  for (const name of names) {
    const pick = sheet.getByRole('button', { name: new RegExp(`^${name} `) })
    await pick.click()
    // Only a player with no level yet opens the level step; one the club has placed before is
    // added straight away at that level.
    const levelStep = sheet.getByRole('combobox', { name: /^Level for this club/ })
    const search = sheet.getByRole('searchbox', { name: 'Search saved players' })
    // Either the level step replaces the list, or the list comes back without the player.
    await expect
      .poll(
        async () =>
          (await levelStep.isVisible()) ||
          ((await search.isVisible()) && (await pick.count()) === 0),
      )
      .toBe(true)
    if (await levelStep.isVisible()) {
      await levelStep.click()
      await page.getByRole('option', { name: level, ...exact }).click()
      await sheet.getByRole('button', { name: 'Confirm player slot', ...exact }).click()
      await expect(search).toBeVisible()
    }
    await expect(pick).toHaveCount(0)
  }
  await sheet.getByRole('button', { name: 'Done', ...exact }).click()
  await expect(sheet).toBeHidden()
  // Roster adds save in one batch about 800 ms after the last tap. Leaving the page before then
  // (Start session navigates) drops them, so let the batch go out first, as setPresent does.
  await page.waitForTimeout(2_500)
}

export type SessionTimes = { startMs: number; endMs: number; state: string }

/** The session's planned window from the Queue Master's own read (GET /api/sessions/:id). */
export async function sessionTimes(sessionId: string): Promise<SessionTimes> {
  const api = await asQueueMaster()
  const { session } = await api.get<{
    session: { scheduledStartAt: string; scheduledEndAt: string; state: string }
  }>(`/api/sessions/${sessionId}`)
  await api.dispose()
  return {
    startMs: Date.parse(session.scheduledStartAt),
    endMs: Date.parse(session.scheduledEndAt),
    state: session.state,
  }
}

/**
 * One session at a time: Start session is refused while another Queue Session of the club is
 * running ("… is already running. One session at a time."). A session an earlier test left live
 * (in a full run, the sim project's smoke session) is finished first, the way the Queue Master
 * would: Session done through the API, as the sims' `finishRunningSessions` does.
 */
export async function finishEarlierSessions(sessionId: string) {
  const api = new QueueMasterApi(await asQueueMaster())
  try {
    await finishRunningSessions(api)
    // Session done finalizes in the background: wait until no other session is still finalizing.
    await expect
      .poll(
        async () =>
          (await api.listSessions())
            .filter((s) => s.id !== sessionId && (s.state === 'active' || s.state === 'finalizing'))
            .map((s) => `${s.title} (${s.state})`),
        { timeout: 30_000 },
      )
      .toEqual([])
  } finally {
    await api.client.dispose()
  }
}

/**
 * Preparation › Start session › the dialog's Start session; lands on the live console. Any session
 * an earlier test left running is finished first (`finishEarlierSessions`).
 */
export async function startSession(page: Page, sessionId: string) {
  await finishEarlierSessions(sessionId)
  await page.goto(`${appUrl('queue')}/sessions/${sessionId}/preparation`)
  await page.getByRole('button', { name: 'Start session', ...exact }).click()
  await page
    .getByRole('dialog', { name: 'Start session?' })
    .getByRole('button', { name: 'Start session', ...exact })
    .click()
  await page.waitForURL(new RegExp(`/sessions/${sessionId}$`), { timeout: 30_000 })
  // The console's own label (the app nav can also show a Live session link).
  await expect(page.getByRole('main').getByText('Live session', exact)).toBeVisible()
}

/** The live console's tabs (Courts, Main Queue, Generate Queue, Players, Leaderboard, …). */
export const consoleTab = (
  page: Page,
  name: 'Courts' | 'Main Queue' | 'Generate Queue' | 'Players' | 'Leaderboard',
) =>
  page
    .getByRole('tablist', { name: 'Console views' })
    .getByRole('tab', { name: new RegExp(`^${name}`) })

/**
 * Players › Everyone › the `NAME present` switch, set to `present`. The switches save in a shared
 * presence batch (about 800 ms later), so this reloads and checks the saved state before the next
 * step reads presence on the server (Generate matches does).
 */
export async function setPresent(page: Page, names: string[], present = true) {
  const toggles = async () => {
    await consoleTab(page, 'Players').click()
    await page.getByRole('radio', { name: /^Everyone/ }).click()
    return (name: string) => page.getByRole('switch', { name: `${name} present`, ...exact })
  }
  let toggle = await toggles()
  for (const name of names)
    if ((await toggle(name).isChecked()) !== present) await toggle(name).click()
  // Let the presence batch go out (it waits about 800 ms), then read the saved state back.
  await page.waitForTimeout(2_500)
  await page.reload()
  toggle = await toggles()
  for (const name of names)
    if (present) await expect(toggle(name)).toBeChecked()
    else await expect(toggle(name)).not.toBeChecked()
}

/** Courts › Auto Queue. */
export async function turnOnAutoQueue(page: Page) {
  await consoleTab(page, 'Courts').click()
  const auto = page.getByRole('switch', { name: 'Auto Queue', ...exact })
  await auto.click()
  await expect(auto).toBeChecked()
}

/**
 * Generate Queue › Available Players › How many matches? COUNT (2, 3, 4 or 6) ›
 * Generate › Add all › Add to Main Queue. Returns how many drafts were added (fewer when not
 * enough players are free).
 */
export async function generateAndAddAll(page: Page, count: 2 | 3 | 4 | 6) {
  await consoleTab(page, 'Generate Queue').click()
  await page
    .getByRole('tablist', { name: 'Generation strategy' })
    .getByRole('tab', { name: /^Available Players/ })
    .click()
  await page
    .getByRole('group', { name: 'How many matches?' })
    .getByRole('button', { name: String(count), ...exact })
    .click()
  await page.getByRole('button', { name: /^Generate (\d+ )?matches$/ }).click()
  const addAll = page.getByRole('button', { name: /^Add all \d+$/ })
  await expect(addAll).toBeVisible({ timeout: 30_000 })
  const added = Number((await addAll.textContent())?.replace(/\D+/g, ''))
  await addAll.click()
  const review = page.getByRole('dialog', { name: 'Add selected to Main Queue?' })
  // Keep what the add sends, so a failure says what the server answered (known defects match it).
  const refused: string[] = []
  const saved: string[] = []
  const onResponse = async (response: Response) => {
    const request = response.request()
    if (request.method() !== 'POST' || !/\/api\/sessions\/[^/]+\/matches$/.test(response.url()))
      return
    const line = `POST ${new URL(response.url()).pathname} -> ${response.status()}`
    if (response.status() < 400) saved.push(line)
    else refused.push(`${line} ${await response.text().catch(() => '')}`)
  }
  page.on('response', onResponse)
  try {
    await review.getByRole('button', { name: 'Add to Main Queue', ...exact }).click()
    await expect(review).toBeHidden({ timeout: 30_000 })
  } catch (error) {
    const sheet = (await review.innerText().catch(() => '')).replace(/\s+/g, ' ')
    if (refused.length)
      throw new Error(`Add to Main Queue refused: ${refused.join('; ')}; the sheet says: ${sheet}`)
    if (saved.length && sheet.includes('Adding reviewed drafts'))
      throw new Error(
        `Add to Main Queue: ${saved.join('; ')} but the sheet stays on "Adding reviewed drafts… Please wait." (${sheet})`,
      )
    throw error
  } finally {
    page.off('response', onResponse)
  }
  return added
}

export const court = (page: Page, label: string) =>
  page.getByRole('article', { name: label, ...exact })

/**
 * The court picture is the card's Open match button ("Open match: Team A … versus Team B …"); the
 * card has no separate Open match button since the owner's November 26, 2026 change.
 */
export const openMatchOn = (card: ReturnType<typeof court>) =>
  card.getByRole('button', { name: /^Open match: / })

/** Courts › COURT › Start match (the match Auto Queue put on court). */
export async function startMatchOn(page: Page, label: string) {
  await consoleTab(page, 'Courts').click()
  const card = court(page, label)
  await card.getByRole('button', { name: 'Start match', ...exact }).click()
  await expect(card.getByText('Playing', exact)).toBeVisible({ timeout: 30_000 })
}

/** Courts › COURT › Open match (the court picture) › Match done › Pick the winner › Review result › Confirm. */
export async function matchDoneOn(page: Page, label: string, winner: 'A' | 'B' = 'A') {
  await consoleTab(page, 'Courts').click()
  const card = court(page, label)
  await openMatchOn(card).click()
  await page.getByRole('button', { name: 'Match done', ...exact }).click()
  const result = page.getByRole('dialog', { name: /^Match \d+ result$/ })
  await result.getByRole('radio', { name: new RegExp(`^Team ${winner}`) }).click()
  await result.getByRole('button', { name: 'Review result', ...exact }).click()
  const confirm = page.getByRole('dialog', { name: 'Confirm match result' })
  await confirm.getByRole('button', { name: `Confirm Team ${winner} wins`, ...exact }).click()
  await expect(confirm).toBeHidden({ timeout: 30_000 })
  // The court is free once its match is gone. Q-NEXT-MATCH may then offer "Next on COURT" over the console;
  // Skip for now (Close when no match is ready) places nothing and leaves the court to Auto Queue.
  await expect(openMatchOn(card)).toBeHidden({
    timeout: 30_000,
  })
  const next = page.getByRole('dialog', { name: /^Next on / })
  if (await next.isVisible()) {
    await next
      .getByRole('button', { name: /^(Skip for now|Close)$/ })
      .last()
      .click()
    await expect(next).toBeHidden()
  }
}

/** Session done › Continue (or Review shortfalls › Continue to finish session) › Confirm Session done. */
export async function sessionDone(page: Page) {
  await page.getByRole('button', { name: 'Session done', ...exact }).click()
  const sheet = page.getByRole('dialog', { name: 'Session done' })
  await expect(sheet).toBeVisible()
  const next = sheet.getByRole('button', { name: /^(Continue|Review shortfalls)$/ })
  const label = await next.textContent()
  await next.click()
  const below: string[] = []
  if (label === 'Review shortfalls') {
    const minimum = page.getByRole('dialog', { name: 'Some players are below the minimum' })
    for (const row of await minimum.getByRole('listitem').all())
      below.push((await row.innerText()).trim())
    await minimum.getByRole('button', { name: 'Continue to finish session', ...exact }).click()
  }
  const confirm = page.getByRole('dialog', { name: 'Finish this session?' })
  await confirm.getByRole('button', { name: 'Confirm Session done', ...exact }).click()
  await expect(confirm).toBeHidden({ timeout: 30_000 })
  return below
}

/** Players › Everyone: the `N games played` count on NAME's card. */
export async function gamesPlayed(page: Page, name: string) {
  await consoleTab(page, 'Players').click()
  await page.getByRole('radio', { name: /^Everyone/ }).click()
  const card = page.getByRole('button', { name: new RegExp(`^${name}, .*, (\\d+) games? played`) })
  const label = (await card.getAttribute('aria-label')) ?? ''
  return Number(/(\d+) games? played/.exec(label)?.[1] ?? Number.NaN)
}

/** Preparation › Overview › Session link: the public session page URL (Player app, /s/<slug>; D-2026-11-28-01). */
export async function sessionLink(page: Page, sessionId: string) {
  await page.goto(`${appUrl('queue')}/sessions/${sessionId}/preparation`)
  const link = page.getByRole('textbox', { name: 'Session link', ...exact })
  await expect(link).toHaveValue(/\/s\/[A-Za-z0-9_-]+$/)
  return link.inputValue()
}

/**
 * Courts › COURT (Playing) › Open match (the court picture) › tap the player at `outIndex` in the
 * lineup (Team A then Team B, as the court card lists them) › Change NAME? › Substitute: the tapped
 * player comes off,
 * the only free present player comes in (Suggestion), Who gets this game? = Nobody, Review
 * substitution › Confirm substitution.
 */
export async function substituteNobody(page: Page, label: string, outIndex: number) {
  await consoleTab(page, 'Courts').click()
  await openMatchOn(court(page, label)).click()
  const match = page.getByRole('dialog', { name: /^Match \d+ · / })
  await match
    // "NAME, LEVEL, N of M games. Substitute or replace. Left or right arrow switches sides"
    .getByRole('button', { name: /\. Substitute or replace(\.|$)/ })
    .nth(outIndex)
    .click()
  await page
    .getByRole('dialog', { name: /^Change .+\?$/ })
    .getByRole('button', { name: /^Substitute:/ })
    .click()
  const sheet = page.getByRole('dialog', { name: /^Substitute in match \d+$/ })
  const free = sheet
    .getByRole('region', { name: 'Suggestion' })
    .getByRole('button')
    .filter({ hasNotText: 'Other' })
  await expect(free).toHaveCount(1)
  await free.click()
  await sheet.getByRole('radio', { name: /^Nobody/ }).click()
  await sheet.getByRole('button', { name: 'Review substitution', ...exact }).click()
  const confirm = page.getByRole('dialog', { name: 'Confirm substitution' })
  await expect(confirm.getByText('Nobody', exact)).toBeVisible()
  await confirm.getByRole('button', { name: 'Confirm substitution', ...exact }).click()
  await expect(confirm).toBeHidden({ timeout: 30_000 })
  // Close the match sheet with its ×: an Escape pressed while Confirm substitution is still closing
  // can be taken by that sheet and leave this one open.
  await match.getByRole('button', { name: 'Close', ...exact }).click()
  await expect(match).toBeHidden()
}

/**
 * Who is on COURT: full names from the lineup buttons ("NAME, Team A, N games played…", or
 * "NAME, Team A, N of M games…" when the card shows the minimum).
 */
export async function playersOn(page: Page, label: string) {
  await consoleTab(page, 'Courts').click()
  const buttons = court(page, label).getByRole('button', {
    name: /, Team [AB], \d+ (of \d+ games?|games? played)/,
  })
  const labels = await buttons.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('aria-label') ?? node.textContent ?? ''),
  )
  return labels.map((text) => text.split(', Team ')[0] as string)
}

/** The live console header's `Min N games`. */
export async function minimumGames(page: Page) {
  const text = await page
    .getByText(/Min \d+ games?/)
    .first()
    .innerText()
  return Number(/Min (\d+)/.exec(text)?.[1])
}

/**
 * Best-effort cleanup after a journey (pass or fail): the club runs one session at a time, so a
 * session left live would block the next journey. Invalidates its Playing matches, then marks the
 * session invalid (a session not started yet is cancelled). Never part of what a test asserts.
 */
export async function abandonCreatedSessions() {
  for (const sessionId of created.splice(0)) await abandonSession(sessionId)
}

async function abandonSession(sessionId: string) {
  const api = await asQueueMaster()
  try {
    const { session } = await api.get<{ session: { state: string } }>(`/api/sessions/${sessionId}`)
    if (session.state === 'prepared') {
      await api.send('POST', `/api/sessions/${sessionId}/cancel`, { reason: 'E2E cleanup' })
      return
    }
    if (session.state !== 'active') return
    // Manual Queue first, so nothing refills a court. An On court match must go back to the queue:
    // marking the session invalid keeps its players' active holds, and the next session that puts
    // them in a match then gets 409 "This changed since you loaded it" (unique
    // active_player_holds_player_id_key). The sims' finishSession does the same.
    await api.send('PATCH', `/api/sessions/${sessionId}/court-fill`, { mode: 'manual' })
    const { matches } = await api.get<{ matches: { id: string; state: string }[] }>(
      `/api/sessions/${sessionId}/matches`,
    )
    for (const match of matches.filter((m) => m.state === 'on_court'))
      await api.call('POST', `/api/sessions/${sessionId}/matches/${match.id}/send-back`, {
        operationId: randomUUID(),
      })
    for (const match of matches.filter((m) => m.state === 'active'))
      await api.send('POST', `/api/sessions/${sessionId}/matches/${match.id}/invalid`, {
        operationId: randomUUID(),
      })
    await api.send('POST', `/api/sessions/${sessionId}/invalid`, { reason: 'E2E cleanup' })
  } catch (error) {
    // Best effort only, but say so: a session left half cleaned up breaks the next journeys.
    console.warn(`[e2e] cleanup of session ${sessionId} failed: ${String(error)}`)
  } finally {
    await api.dispose()
  }
}
