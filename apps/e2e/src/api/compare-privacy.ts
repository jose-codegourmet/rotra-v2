import type { ApiReply, AppClient } from './client.ts'
import { type GamePage, type Person, sendGamePage, sendProfile } from './player-privacy.ts'
import { said } from './saved-player-edits.ts'

/**
 * Compare lists the games two players share, with everyone who was on court in them. What it shows of
 * the people who are not being compared, for REG-170 to REG-170c.
 */

type SharedFace = {
  id: string
  playerId: string | null
  name: string
  pictureName: string
  pictureUrl: string | null
  level: string | null
}
export type Compare = {
  compare: {
    counts: Record<'all' | 'h2h' | 'together', number>
    stats: unknown
    games: { id: string; mine: SharedFace[]; theirs: SharedFace[] }[]
  }
}

/** Any answer comes back. */
export const sendCompare = (viewer: AppClient, otherId: string) =>
  viewer.send<Compare>('GET', `/api/players/${otherId}/compare`)

/** Both games a night's four people played; throws unless the answer is 200 and has the two. */
export async function readCompare(viewer: AppClient, otherId: string, matchIds: string[]) {
  const reply = await sendCompare(viewer, otherId)
  if (reply.status !== 200) throw new Error(`[e2e] Compare -> ${said(reply)}`)
  const { counts, stats, games } = reply.body.compare
  if (
    [...matchIds].sort().join() !==
    games
      .map(({ id }) => id)
      .sort()
      .join()
  )
    throw new Error(`[e2e] Compare does not have the two games: ${said(reply)}`)
  return { totals: { counts, stats }, games }
}
export type SharedGames = Awaited<ReturnType<typeof readCompare>>['games']

/** Every name a person can have in an answer. */
export type Names = Pick<Person, 'fullName' | 'masked'> & { nickname?: string }
const isCalled =
  ({ fullName, masked, nickname }: Names) =>
  ({ name }: { name: string }) =>
    [fullName, masked, nickname].includes(name)

function only<T>(found: T[], where: string) {
  const [one, ...more] = found
  if (!one || more.length) throw new Error(`[e2e] ${found.length} faces of the person ${where}`)
  return one
}

/** What each shared game shows of one person, in the order of `games`. */
export const shownInCompare = (games: SharedGames, person: Names) =>
  games.map(({ id, mine, theirs }) => {
    const face = only([...mine, ...theirs].filter(isCalled(person)), `in the shared game ${id}`)
    const { playerId, name, pictureName, pictureUrl, level } = face
    return { playerId, name, pictureName, pictureUrl, level }
  })

/** The same person on the game's own page, by the fields both answers have. */
export async function shownOnPage(viewer: AppClient, matchId: string, person: Names) {
  const reply: ApiReply<GamePage> = await sendGamePage(viewer, matchId)
  if (reply.status !== 200) throw new Error(`[e2e] the game's page -> ${said(reply)}`)
  const { teamA, teamB } = reply.body.match
  const face = only([...teamA, ...teamB].filter(isCalled(person)), "on the game's page")
  const { playerId, name, picture } = face as typeof face & { picture: string | null }
  return { playerId, name, pictureUrl: picture }
}

/** A player's own picture, which an Always private profile still shows. */
export async function pictureOf(viewer: AppClient, playerId: string) {
  const reply = await sendProfile(viewer, playerId)
  if (reply.status !== 200) throw new Error(`[e2e] the profile -> ${said(reply)}`)
  return (reply.body.profile as { picture?: string | null }).picture ?? null
}
