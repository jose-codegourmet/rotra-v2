import { PageVisitor, records, slugOf } from '../../src/api/access-publishing.ts'
import type { AwardClub } from '../../src/api/awards.ts'
import type { AppClient } from '../../src/api/client.ts'
import { MINUTE } from '../../src/api/licenses.ts'
import {
  type Member,
  type NamesNight,
  namesClub,
  ownName,
  type PublishedPage,
  playNamesNight,
} from '../../src/api/published-standings-names.ts'
import { maskedName } from '../../src/api/session-page-privacy.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Names on the public session page once the club published Standings, Awards and Off Day.
 *
 * Sources, named at each test:
 * - [names] D-2026-11-25-04 (docs/mvp/decisions/2026-11-25.md), "Full names and pictures", and
 *   docs/screens/product/modules/queue/public-session.md, "Leaderboard tab podium and names"
 * - [masked] B-56 (docs/backend/open-decisions.md), which [names] narrows to the awards and Off Day, and
 *   docs/business_logic/product/queue/modules/players/README.md, "Public participant names"
 * - [share] docs/business_logic/product/player-information/modules/ranking/README.md, "What a player may share"
 * - [results] docs/business_logic/product/queue/modules/results/README.md
 *
 * Every registered player has a token of their own in each word of their name and nickname. The expected
 * names are read from the players' own profiles and the Queue Master's results, never assumed.
 *
 * Not checked: who is MVP (the formula is open; it is only checked to be one of the players without a
 * Public profile), pictures that are set (nobody here has one), and the browser (UI-18 opens the share
 * dialog).
 */

test.beforeEach(() => test.setTimeout(3 * MINUTE))

let club: AwardClub | undefined
let visitor: PageVisitor | undefined
let finished: NamesNight | undefined
const opened: AppClient[] = []
let clockAt = 0

test.beforeAll(async () => {
  test.setTimeout(5 * MINUTE)
  // An earlier spec may have left the clock ahead.
  await resetClock()
  const admin = await asAdmin()
  let dayZero: number
  try {
    ;({ club, dayZero } = await namesClub(admin))
  } finally {
    await admin.dispose()
  }
  visitor = await PageVisitor.open()
  finished = await playNamesNight(club, dayZero, opened)
  clockAt = finished.endedAt
})
// Always later than the test before: Go refuses a sign-in from a later time.
test.beforeEach(async () => {
  clockAt += 5 * MINUTE
  await setClock(clockAt)
})
test.afterEach(async () => {
  await resetClock()
})
test.afterAll(async () => {
  try {
    await club?.closeOpen()
  } finally {
    for (const client of opened.splice(0)) await client.dispose()
    await visitor?.dispose()
    await club?.dispose()
    await resetClock()
  }
})

/**
 * Publishes everything and answers the page as a visitor and as the signed-in Player get it, with the
 * Queue Master's own results and the full names, which the players' own profiles and those results agree on.
 */
async function published() {
  if (!club || !visitor || !finished) throw new Error('[e2e] the session was not set up')
  const { sessionId, open, risers, fallers, guests, viewer } = finished
  const members: Member[] = [open, ...risers, ...fallers]
  const results = await club.awards(sessionId)
  const names = new Map<string, string>()
  for (const member of members) {
    const name = await ownName(member)
    const row = results.standings.find((r) => r.clubPlayerId === member.clubPlayerId)
    expect(row?.name, "the Queue Master's Standings and the player's own profile").toBe(name)
    // Each word carries the token, so a search for the token finds any part of the name.
    for (const word of name.split(' ')) expect(word).toContain(member.token)
    names.set(member.clubPlayerId, name)
  }
  const nameOf = ({ clubPlayerId }: { clubPlayerId: string }) => {
    const name = names.get(clubPlayerId)
    if (!name) throw new Error('[e2e] not one of the registered players')
    return name
  }

  const slug = await slugOf(club.client, sessionId)
  await visitor.afterPublishing(club.client, sessionId, slug, {
    slides: ['standings', 'awards'],
    includeOffDay: true,
  })
  const pages = {
    'a visitor': (await visitor.readFresh(slug)) as PublishedPage,
    'a signed-in Player': await viewer.get<PublishedPage>(`/api/public-sessions/${slug}`),
  }
  return { members, open, risers, fallers, guests, results, nameOf, pages: Object.entries(pages) }
}

test('REG-154 published Standings show every full name to a visitor and a signed-in Player, whatever the profile visibility', async () => {
  // [names] "Every leaderboard (ROTRA, club and session) shows the player's full name and picture to
  // everyone, signed in or not, whatever their profile visibility (Private or Always private)."
  const { members, results, nameOf, pages } = await published()
  expect(members.map((m) => m.visibility)).toEqual([
    'public',
    ...['private', 'always_private'],
    ...['private', 'always_private'],
  ])
  expect(results.standings).toHaveLength(8)

  for (const [who, page] of pages) {
    const { standings } = page.results
    expect(
      standings.map((row) => row.name),
      who,
    ).toEqual(results.standings.map((row) => row.name))
    // The same people in the same places, with the same records.
    expect(records(standings), who).toEqual(records(results.standings))
    for (const member of members) {
      const name = nameOf(member)
      const rows = standings.filter((row) => row.name === name)
      expect(rows, `${who}: ${member.visibility} ${name}`).toHaveLength(1)
      const [row] = rows
      // The row still points to its own participant, who stays masked ([masked]).
      const participant = page.participants[row?.participant ?? -1]
      expect(participant?.name, `${who}: the participant of ${name}`).toBe(maskedName(name))
      expect(row?.pictureUrl).toBe(participant?.pictureUrl)
    }
  }
})

test('REG-154b beside the published Standings, the share image name, awards, Off Day and participants keep players without a Public profile masked', async () => {
  // [names] "This overrides the masking rule for leaderboards only"; "The rest of the page keeps its
  // masking rules." [masked] A Private or Always private player "stays masked in the results rows exactly
  // as in the participant list (same masked form, no full name)".
  const { members, risers, fallers, guests, results, nameOf, pages } = await published()

  // Everyone the awards and Off Day name has no Public profile, so each of those rows has a name to hide.
  const ids = (people: { clubPlayerId: string }[]) => people.map((p) => p.clubPlayerId).sort()
  const { mvp, mostImproved, offDay } = results
  if (!mvp || !mostImproved) throw new Error('[e2e] the night has no MVP or no Most Improved')
  expect(ids(risers)).toContain(mvp.clubPlayerId)
  expect(ids(risers)).toContain(mostImproved.clubPlayerId)
  // Off Day alone covers a Private and an Always private player.
  expect(ids(offDay)).toEqual(ids(fallers))
  expect(fallers.map((m) => m.visibility)).toEqual(['private', 'always_private'])

  for (const [who, page] of pages) {
    const { standings, ...others } = page.results
    // This viewer's own answer has the names, in the Standings, and this search finds them there.
    const inStandings = JSON.stringify(standings).toLowerCase()
    for (const member of members) {
      expect(inStandings, who).toContain(nameOf(member).toLowerCase())
      expect(inStandings, who).toContain(member.token)
    }

    // [share] "Other players' names on images are shown as a visitor would see them: Private and Always
    // private players and guests masked, public registered players in full." The Share leaderboard image
    // shows a row's `shareName`, and its `name` when there is none.
    for (const member of members) {
      const name = nameOf(member)
      const row = standings.find((r) => r.name === name)
      expect(row, `${who}: ${name}`).toBeDefined()
      expect(row?.shareName, `${who}: ${member.visibility} ${name} on the share image`).toBe(
        member.visibility === 'public' ? undefined : maskedName(name),
      )
    }
    // The guests too, whose row still has the full name.
    expect(guests).toHaveLength(3)
    for (const guest of guests) {
      const rows = standings.filter((r) => r.name === guest.name)
      expect(rows, `${who}: guest ${guest.name}`).toHaveLength(1)
      expect(rows[0]?.shareName, `${who}: guest ${guest.name} on the share image`).toBe(
        maskedName(guest.name),
      )
    }

    expect(others.awards.mvp?.name, `${who}: MVP`).toBe(maskedName(nameOf(mvp)))
    expect(others.awards.mostImproved?.name, `${who}: Most Improved`).toBe(
      maskedName(nameOf(mostImproved)),
    )
    expect(
      others.offDay.map((row) => row.name),
      `${who}: Off Day`,
    ).toEqual(offDay.map((row) => maskedName(nameOf(row))))
    expect(page.participants.map((p) => p.name).sort(), `${who}: participants`).toEqual(
      results.standings.map((row) => maskedName(row.name)).sort(),
    )

    // No part of a name or nickname anywhere else in the answer.
    const rest = JSON.stringify({ ...page, results: others }).toLowerCase()
    for (const member of members) {
      const name = nameOf(member).toLowerCase()
      for (const part of [name, ...name.split(' '), member.token])
        expect(rest, `${who}: ${part}`).not.toContain(part)
    }
  }
})
