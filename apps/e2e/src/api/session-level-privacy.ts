import { advanceClock } from '../clock.ts'
import { slugOf } from './access-publishing.ts'
import { type AppClient, anonymous } from './client.ts'
import type { Person, SessionPage } from './session-page-privacy.ts'

/** The levels the public session page's reads give, for REG-171 to REG-175. */

/** A person as the lists give them: the level's group for the ring, its label for the words. */
type Listed = { name: string; skillGroup: string | null; levelLabel: string | null }
/** A person on a court, in the Queue or in Match history. */
type Faced = { name: string; level: string | null }
type Teams = { teamA: Faced[]; teamB: Faced[] }
type SkillMix = { beginner: number; intermediate: number; advanced: number; unrated: number }

/** GET /api/public-sessions/{slug}, the visitor's page. */
type VisitorLevels = {
  participants: Listed[]
  waitlist: Listed[]
  hosts: Listed[]
  skillMix: SkillMix
}
/** GET …/access, the page of a signed-in Player. */
type AccessLevels = {
  participants: Listed[]
  waitlist: Listed[]
  hosts: Listed[]
  courtsNow: Teams[]
  queue: Teams[]
}
type HistoryLevels = { matches: Teams[] } | null

/** What one place of the page shows, by the first letter of each name (masked names keep it). */
export type Levels = Record<string, string>

const NONE = 'no level'

function byLetter<T extends { name: string }>(people: T[], level: (person: T) => string): Levels {
  const levels: Levels = {}
  for (const person of people) {
    const letter = person.name[0] ?? ''
    // Two people with one letter show both levels, so neither passes for the other.
    levels[letter] = letter in levels ? `${levels[letter]} + ${level(person)}` : level(person)
  }
  return levels
}
/** Group and label together: one without the other still tells something. */
const listed = (people: Listed[]) =>
  byLetter(people, ({ skillGroup, levelLabel }) =>
    skillGroup === null && levelLabel === null ? NONE : `${skillGroup}: ${levelLabel}`,
  )
const faced = (matches: Teams[]) =>
  matches.map(({ teamA, teamB }) => byLetter([...teamA, ...teamB], ({ level }) => level ?? NONE))

/** A session page by its address, as PageClub's sessions and any other club's have it. */
export type PageAddress = { slug: string }

export async function addressOf(queue: AppClient, sessionId: string): Promise<PageAddress> {
  return { slug: await slugOf(queue, sessionId) }
}

const read = <T>(client: AppClient, { slug }: PageAddress, rest = '') =>
  client.get<T>(`/api/public-sessions/${slug}${rest}`)

/** The visitor's page, built after everything written so far: Go shares one copy for 10 seconds. */
export async function visitorLevels(address: PageAddress) {
  await advanceClock(11_000)
  const visitor = await anonymous('queue')
  try {
    const page = await read<VisitorLevels>(visitor, address)
    return {
      players: listed(page.participants),
      waitlist: listed(page.waitlist),
      hosts: listed(page.hosts),
      skillMix: page.skillMix,
    }
  } finally {
    await visitor.dispose()
  }
}

export async function accessLevels(player: AppClient, address: PageAddress) {
  const access = await read<AccessLevels>(player, address, '/access')
  return {
    players: listed(access.participants),
    waitlist: listed(access.waitlist),
    hosts: listed(access.hosts),
    courts: faced(access.courtsNow.filter(({ teamA }) => teamA.length > 0)),
    queue: faced(access.queue),
  }
}

/** Each match of Match history this Player may see. */
export async function historyLevels(player: AppClient, address: PageAddress) {
  const history = await read<HistoryLevels>(player, address, '/match-history')
  if (!history) throw new Error('[e2e] the session has no Match history yet')
  return faced(history.matches)
}

/** Makes someone already on the roster or the waitlist a host of the session. */
export async function makeHost(queue: AppClient, { id }: SessionPage, { clubPlayerId }: Person) {
  await queue.post('/api/club/trusted-hosts', { clubPlayerId })
  await queue.post(`/api/sessions/${id}/hosts`, { clubPlayerId })
}
