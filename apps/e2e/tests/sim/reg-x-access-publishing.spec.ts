import {
  clubReads,
  clubResults,
  count,
  EARLIER_GAMES,
  type FinishedNight,
  type MatchHistory,
  NIGHT,
  PageVisitor,
  PlayerWrites,
  type PublicPage,
  playNight,
  publishingClub,
  type Refused,
  records,
  removeFromRoster,
  savedMember,
  sendPublication,
  slugOf,
} from '../../src/api/access-publishing.ts'
import type { AwardClub } from '../../src/api/awards.ts'
import type { ApiReply, AppClient } from '../../src/api/client.ts'
import { MINUTE, said } from '../../src/api/licenses.ts'
import {
  type ValidityClub,
  type ValiditySession,
  validityClub,
} from '../../src/api/session-validity.ts'
import { asAdmin } from '../../src/api/sign-in.ts'
import { resetClock, setClock } from '../../src/clock.ts'
import { expect, test } from '../../src/fixtures.ts'

/**
 * Who may make a Player-side write in a Queue Session, and what a publication puts on its public page.
 *
 * Sources, named at each test:
 * - [players] docs/business_logic/product/queue/modules/players/README.md, "Self check-in, I'm leaving, I
 *   can't make it", and D-2026-11-09-03 (docs/mvp/decisions/2026-11-09.md), "Who may write"
 * - [results] docs/business_logic/product/queue/modules/results/README.md, "Publishing" and "Three-slide
 *   wrap-up", and D-2026-11-11-09 (docs/mvp/decisions/2026-11-11.md), no Unpublish
 * - [page] docs/screens/product/modules/queue/public-session.md, Q-PUBLIC-RESULTS
 *
 * Not checked: how a name shows in the published results (D-2026-11-25-04 and B-56 disagree), who is MVP,
 * slot transfers, and writes by a waitlisted Player or one with a pending join request.
 */

test.beforeEach(() => test.setTimeout(3 * MINUTE))

test.describe('Player-side writes', () => {
  let admin: AppClient | undefined
  let club: ValidityClub | undefined
  const opened: { dispose(): Promise<unknown> }[] = []

  test.beforeAll(async () => {
    await resetClock()
    admin = await asAdmin()
  })
  test.afterEach(async () => {
    try {
      for (const client of opened.splice(0)) await client.dispose()
      await club?.close()
    } finally {
      club = undefined
      await resetClock()
    }
  })
  test.afterAll(async () => {
    await admin?.dispose()
  })

  /** A prepared session of a new club with four registered players on the roster. */
  async function preparedSession(label: string) {
    if (!admin) throw new Error('[e2e] no Admin session')
    club = await validityClub(admin, label)
    const session = await club.prepare()
    return { club, session, slug: await slugOf(club.queue, session.id) }
  }
  async function writesOf(player: AppClient, slug: string) {
    const writes = await PlayerWrites.as(player, slug)
    opened.push(writes)
    return writes
  }

  /** The write is refused for want of a roster slot, and the club's roster and Requests read as before it. */
  async function expectRefused(
    of: ValidityClub,
    session: ValiditySession,
    write: () => Promise<ApiReply<Refused>>,
  ) {
    const before = await clubReads(of.queue, session.id)
    const reply = await write()
    expect(reply.status, said(reply)).toBe(422)
    expect(reply.body.error?.fields, said(reply)).toEqual({
      player: 'Only confirmed players in this session can do this.',
    })
    expect(await clubReads(of.queue, session.id)).toEqual(before)
  }

  /** Each live write: made by `rostered`, which the club's reads show, then refused for `outsider`. */
  async function expectLiveWritesRefused(
    of: ValidityClub,
    session: ValiditySession,
    outsider: PlayerWrites,
    rostered: PlayerWrites,
    rosterId: string,
  ) {
    const entry = async () =>
      (await clubReads(of.queue, session.id)).roster.roster.find((r) => r.id === rosterId)

    const sent = await rostered.requestMatch()
    expect(sent.status, said(sent)).toBe(201)
    expect((await clubReads(of.queue, session.id)).requests.match).toMatchObject([
      { id: sent.body.matchRequestId, requester: { rosterId } },
    ])
    await expectRefused(of, session, () => outsider.requestMatch())

    expect(await entry()).toMatchObject({ present: true, leftAt: null })
    const left = await rostered.leave()
    expect(left.status, said(left)).toBe(200)
    expect(await entry()).toMatchObject({ present: false, leftAt: expect.any(String) })
    await expectRefused(of, session, () => outsider.leave())

    const back = await rostered.checkIn()
    expect(back.status, said(back)).toBe(200)
    expect(await entry()).toMatchObject({ present: true, selfCheckedInAt: expect.any(String) })
    await expectRefused(of, session, () => outsider.checkIn())
  }

  test('REG-146 a signed-in Player with no roster slot is refused every Player-side write', async () => {
    // [players; D-2026-11-09-03] "The server checks every Player-side write (check-in, I'm leaving, match
    // request, drop-out notice …): the signed-in Player must be linked to an unreleased roster slot in
    // that session." This Player is registered and saved in the club, and still has no slot.
    const { club, session, slug } = await preparedSession('no slot')
    const member = await savedMember(club.queue, 'No Slot')
    opened.push(member.client)
    const { roster } = (await clubReads(club.queue, session.id)).roster
    expect(roster.map((r) => r.clubPlayerId)).not.toContain(member.clubPlayerId)
    const winner = roster.find((r) => r.clubPlayerId === club.members.winner.clubPlayerId)
    if (!winner) throw new Error('[e2e] the winner is not on the roster')
    const outsider = await writesOf(member.client, slug)
    const rostered = await writesOf(club.members.winner.client, slug)

    // I can't make it is for before Start; the other three are for a live session.
    const notice = await rostered.dropOut()
    expect(notice.status, said(notice)).toBe(200)
    expect((await clubReads(club.queue, session.id)).requests.dropOuts).toMatchObject([
      { id: notice.body.noticeId, pid: winner.id },
    ])
    await expectRefused(club, session, () => outsider.dropOut())

    await session.start()
    await expectLiveWritesRefused(club, session, outsider, rostered, winner.id)
  })

  test('REG-147 a Player removed from the roster is refused every Player-side write', async () => {
    // [players; D-2026-11-09-03] The same sentence, "an unreleased roster slot": Remove from roster "frees
    // the slot". Removing is possible only before Start.
    const { club, session, slug } = await preparedSession('removed')
    const { winner, loser } = club.members
    const { roster } = (await clubReads(club.queue, session.id)).roster
    const entryOf = (clubPlayerId: string) => {
      const entry = roster.find((r) => r.clubPlayerId === clubPlayerId)
      if (!entry) throw new Error('[e2e] a member is not on the roster')
      return entry
    }
    const removed = await writesOf(loser.client, slug)
    const rostered = await writesOf(winner.client, slug)

    // The same write by the same Player while they hold the slot.
    const notice = await removed.dropOut()
    expect(notice.status, said(notice)).toBe(200)
    expect((await clubReads(club.queue, session.id)).requests.dropOuts).toMatchObject([
      { id: notice.body.noticeId, pid: entryOf(loser.clubPlayerId).id },
    ])
    await removeFromRoster(club.queue, session.id, entryOf(loser.clubPlayerId).id)
    const left = (await clubReads(club.queue, session.id)).roster.roster
    expect(left.map((r) => r.clubPlayerId)).not.toContain(loser.clubPlayerId)

    await expectRefused(club, session, () => removed.dropOut())
    await session.start()
    await expectLiveWritesRefused(club, session, removed, rostered, entryOf(winner.clubPlayerId).id)
  })
})

test.describe('Publishing', () => {
  let club: AwardClub | undefined
  let visitor: PageVisitor | undefined
  let finished: FinishedNight | undefined
  /** What the page and the Player's own reads answered before anything was published. */
  let before: { page: PublicPage; history: MatchHistory; myNight: object }
  let clockAt = 0

  const night = () => {
    if (!finished || !visitor) throw new Error('[e2e] the session was not set up')
    return { ...finished, visitor, queue: finished.club.client }
  }
  const playerRead = <T>(rest: string) =>
    night().player.get<T>(`/api/public-sessions/${night().slug}/${rest}`)

  test.beforeAll(async () => {
    test.setTimeout(5 * MINUTE)
    await resetClock()
    const admin = await asAdmin()
    let dayZero: number
    try {
      ;({ club, dayZero } = await publishingClub(admin))
    } finally {
      await admin.dispose()
    }
    visitor = await PageVisitor.open()
    finished = await playNight(club, dayZero)
    clockAt = finished.endedAt
    await setClock(clockAt)
    expect((await clubResults(club.client, finished.sessionId)).publication).toBeNull()
    before = {
      page: await visitor.readFresh(finished.slug),
      history: await playerRead('match-history'),
      myNight: await playerRead('my-night'),
    }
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
      await finished?.player.dispose()
      await visitor?.dispose()
      await club?.dispose()
      await resetClock()
    }
  })

  /** The club's own results: the numbers the page must hide are there to be hidden. */
  async function privateResults() {
    const { snapshot } = await clubResults(night().queue, night().sessionId)
    expect(count(snapshot.standings, NIGHT.tenOf), 'players with 10 wins or 10 losses').toBe(4)
    expect(count(snapshot.standings, NIGHT.games), 'players with 11 games').toBe(4)
    expect(snapshot.awards.mvp).not.toBeNull()
    expect(snapshot.awards.mostImproved).toMatchObject({ priorSessions: NIGHT.priorSessions })
    expect(snapshot.offDay.map((row) => row.priorSessions)).toEqual([
      NIGHT.priorSessions,
      NIGHT.priorSessions,
    ])
    return snapshot
  }
  /**
   * How often the page carries each part's own number, wherever it stands: the four 10s and four 11s of
   * the standings, and the 9 earlier sessions of Most Improved (one) and of each Off Day row (two).
   */
  const carried = (answer: unknown) => ({
    tens: count(answer, NIGHT.tenOf),
    games: count(answer, NIGHT.games),
    priorSessions: count(answer, NIGHT.priorSessions),
  })
  const NOTHING = { tens: 0, games: 0, priorSessions: 0 }
  const STANDINGS = { tens: 4, games: 4 }

  test('REG-148 before publication the public page carries no standings, awards or Off Day', async () => {
    // [results] "Before publication the page says 'Results for this session have not been shared.'"; [page]
    // "Before publication, private result data must not be in hidden panels or preloaded payloads."
    const { queue, sessionId, slug } = night()
    const results = await privateResults()
    expect(before.page.status, 'the page already knows the session is finished').toBe('completed')
    expect(before.page.results).toBeNull()
    expect(carried(before.page)).toEqual(NOTHING)

    // The same read once everything is published.
    const page = await night().visitor.afterPublishing(queue, sessionId, slug, {
      slides: ['standings', 'awards'],
      includeOffDay: true,
    })
    expect(carried(page)).toEqual({ ...STANDINGS, priorSessions: 3 })
    expect(records(page.results?.standings)).toEqual(records(results.standings))
  })

  test("REG-149 before publication a signed-in Player's match history holds only their own matches", async () => {
    // [results] "Until publication a signed-in player sees only their own record and matches."
    const { own, others, queue, sessionId, slug } = night()
    expect([own.length, others.length], 'matches of the night').toEqual([2, NIGHT.games])
    expect(before.history.matches.map((m) => m.id).sort()).toEqual([...own].sort())
    const text = JSON.stringify(before.history)
    expect(others.filter((id) => text.includes(id))).toEqual([])
    // Their own record, from the page's My night read.
    expect(before.myNight).toMatchObject({ games: 2, won: 2, lost: 0 })

    await night().visitor.afterPublishing(queue, sessionId, slug, { slides: ['standings'] })
    const after = await playerRead<MatchHistory>('match-history')
    expect(after.matches.map((m) => m.id).sort()).toEqual([...own, ...others].sort())
  })

  test('REG-150 publishing with no selection is refused and publishes nothing', async () => {
    // [results] "Publishing needs at least one selection."
    const { queue, earlierId, visitor } = night()
    const slug = await slugOf(queue, earlierId)
    // The club's own results hold what the page must not: 17 games for four, 17 wins for two of them and
    // 17 losses for the other two.
    const { standings } = (await clubResults(queue, earlierId)).snapshot
    expect(count(standings, EARLIER_GAMES), '17s in the club results').toBe(8)
    for (const selection of [{ slides: [], includeOffDay: false }, { includeOffDay: false }]) {
      const reply = await sendPublication(queue, earlierId, selection)
      expect(reply.status, said(reply)).toBe(422)
      expect(Object.keys(reply.body.error?.fields ?? {}), said(reply)).toEqual(['slides'])
      expect((await clubResults(queue, earlierId)).publication).toBeNull()
      const hidden = await visitor.readFresh(slug)
      expect(hidden.status, 'the page knows the session is finished').toBe('completed')
      expect(count(hidden, EARLIER_GAMES), '17s anywhere on the page').toBe(0)
      expect(hidden.results).toBeNull()
    }
    // The same call with one selection publishes, on the same two reads.
    const page = await visitor.afterPublishing(queue, earlierId, slug, {
      slides: ['standings'],
      includeOffDay: false,
    })
    expect(count(page, EARLIER_GAMES), '17s on the published page').toBe(8)
    expect(records(page.results?.standings)).toEqual(records(standings))
    expect((await clubResults(queue, earlierId)).publication).toMatchObject({
      state: 'published',
      publishedSlides: ['standings'],
      includeOffDay: false,
    })
  })

  test('REG-151 Standings only shows no awards, and publishing again with Awards only replaces it', async () => {
    // [results] "The operator can publish again later to change the selection"; [results; D-2026-11-11-09]
    // "republishing with a new selection is the only change after publication".
    const { queue, sessionId, slug, visitor } = night()
    const results = await privateResults()
    const publish = (slides: string[]) =>
      visitor.afterPublishing(queue, sessionId, slug, { slides, includeOffDay: false })

    const first = await publish(['standings'])
    expect(records(first.results?.standings)).toEqual(records(results.standings))
    expect(carried(first)).toEqual({ ...STANDINGS, priorSessions: 0 })

    const second = await publish(['awards'])
    expect(second.results?.awards?.mvp).toEqual(expect.any(Object))
    expect(second.results?.awards?.mostImproved).toMatchObject({
      priorSessions: NIGHT.priorSessions,
    })
    expect(carried(second)).toEqual({ ...NOTHING, priorSessions: 1 })
    expect((await clubResults(queue, sessionId)).publication).toMatchObject({
      publishedSlides: ['awards'],
      includeOffDay: false,
    })
  })

  test('REG-152 Off Day is on the page only while the latest publication includes it', async () => {
    // [results] Three-slide wrap-up: Off Day is "private by default"; Publishing: "Include Off Day, always
    // off each time the review opens, even if Off Day was shared before"; [page] "Off Day only if
    // explicitly included".
    const { queue, sessionId, slug, visitor } = night()
    await privateResults()
    const publish = (includeOffDay: boolean) =>
      visitor.afterPublishing(queue, sessionId, slug, {
        slides: ['standings', 'awards'],
        includeOffDay,
      })

    // One 9 is Most Improved's; each Off Day row brings another.
    expect(carried(await publish(false))).toEqual({ ...STANDINGS, priorSessions: 1 })
    const included = await publish(true)
    expect(included.results?.offDay).toHaveLength(2)
    expect(carried(included)).toEqual({ ...STANDINGS, priorSessions: 3 })
    expect(carried(await publish(false))).toEqual({ ...STANDINGS, priorSessions: 1 })
    expect((await clubResults(queue, sessionId)).publication).toMatchObject({
      includeOffDay: false,
    })
  })
})
