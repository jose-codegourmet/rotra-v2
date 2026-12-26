import type { PlayingLevel } from '../sim/rules.ts'
import { AwardClub, type ClubPlayer, firstDay, type Game } from './awards.ts'
import type { AppClient } from './client.ts'
import { ownClub, unique } from './clubs.ts'
import { DAY, MINUTE } from './licenses.ts'
import { clubLink } from './registration.ts'
import { type OwnProfile, registerPlayer, savedPlayers } from './saved-players.ts'
import { type ProfileVisibility, setVisibility } from './session-page-privacy.ts'
import type { SessionStanding } from './standings.ts'

/**
 * A finished session whose MVP, Most Improved and Off Day are all registered players without a Public
 * profile, and the public page that publishes it, for REG-154 and REG-154b.
 */

const LEVEL: PlayingLevel = 'intermediate_mid'
/** The history that Most Improved and Off Day need ([results], Most Improved and Off Day). */
const EARLIER_SESSIONS = 5
/** Three hours between two planned starts of the club, each session two hours long. */
const STEP = 1 / 8

/**
 * A registered saved player of the club. `token` is in every word of their name and nickname and in
 * nothing else, so one search finds any part of either.
 */
export type Member = ClubPlayer & {
  client: AppClient
  token: string
  visibility: ProfileVisibility
}

type FaceRow = { name: string; pictureUrl: string | null; participant?: number }
/** GET /api/public-sessions/{slug} with Standings, Awards and Off Day published. */
export type PublishedPage = {
  status: string
  participants: { name: string; pictureUrl: string | null }[]
  results: {
    /** `shareName`: what the Share leaderboard image shows instead of `name` */
    standings: (FaceRow & SessionStanding & { shareName?: string })[]
    awards: { mvp: FaceRow | null; mostImproved: FaceRow | null }
    offDay: FaceRow[]
  }
}

/** Finished and not published yet; every name's first letters are one person's only. */
export type NamesNight = {
  sessionId: string
  open: Member
  /** Private, then Always private: they won tonight and lost every earlier session. */
  risers: [Member, Member]
  /** Private, then Always private: they lost tonight and won every earlier session. */
  fallers: [Member, Member]
  /** A signed-in Player with no saved record in the club, so none of the people above. */
  viewer: AppClient
  /** After everything the night did. */
  endedAt: number
}

const words = (name: string, token: string) =>
  name
    .split(' ')
    .map((word) => `${word}${token}`)
    .join(' ')

export async function namesClub(admin: AppClient) {
  const dayZero = firstDay()
  return { club: await AwardClub.add(admin, 'published names', dayZero), dayZero }
}

/** The full name as the player reads it on their own profile. */
export const ownName = async ({ client }: Member) =>
  (await client.get<{ profile: OwnProfile }>('/api/me/profile')).profile.fullName

/** `opened` gets every signed-in Player, also when this fails halfway. */
export async function playNamesNight(
  club: AwardClub,
  dayZero: number,
  opened: AppClient[],
): Promise<NamesNight> {
  const { account } = await club.client.get<{ account: { id: string } }>('/api/auth/session')
  const invite = clubLink(account.id, (await ownClub(club.client)).inviteCode)
  const member = async (name: string, nickname: string, visibility: ProfileVisibility) => {
    const token = unique()
    const fullName = words(name, token)
    const { client, profile } = await registerPlayer(
      { fullName, nickname: words(nickname, token) },
      invite,
    )
    opened.push(client)
    await setVisibility(client, visibility)
    const saved = (await savedPlayers(club.client)).find((p) => p.playerId === profile.playerId)
    if (!saved) throw new Error(`[e2e] ${fullName} is not a saved player of the club`)
    return { client, token, visibility, clubPlayerId: saved.id, name: fullName, level: LEVEL }
  }
  // Everyone registers before the first session: Go refuses a sign-in from a later time.
  const open: Member = await member('Ana Bautista', 'Annie', 'public')
  const risers: [Member, Member] = [
    await member('Carlo Dizon', 'Caloy', 'private'),
    await member('Elena Flores', 'Ellie', 'always_private'),
  ]
  const fallers: [Member, Member] = [
    await member('Hugo Ilagan', 'Hughie', 'private'),
    await member('Jose Katigbak', 'Joey', 'always_private'),
  ]
  const { client: viewer } = await registerPlayer({ fullName: `Viewer ${unique()}`, nickname: '' })
  opened.push(viewer)
  const [g1, g2, g3] = await club.saveFour('Guest', LEVEL)
  const tonight = [open, ...risers, ...fallers, g1, g2, g3]
  // Eight more Present keep the earlier sessions ranked (16 players, D-2026-12-14-02).
  const extras = [
    ...(await club.saveFour('Extra', LEVEL)),
    ...(await club.saveFour('Extra', LEVEL)),
  ]
  for (let n = 0; n < EARLIER_SESSIONS; n++) {
    const id = await club.play(
      n * STEP,
      [...tonight, ...extras],
      [{ winners: fallers, losers: risers }],
    )
    if (!(await club.ranked(id))) throw new Error('[e2e] an earlier session is not ranked')
  }
  // Tonight the four turn it around. One counted game each for the Public player and the guests is too
  // few for any award ([results], MVP: "at least two counted games"), and they have no earlier games.
  // Eight on the roster, because a visitor gets at most 12 participant tiles in an order that is not set.
  const turned: Game = { winners: risers, losers: fallers }
  const day = EARLIER_SESSIONS * STEP
  const sessionId = await club.play(day, tonight, [
    turned,
    turned,
    turned,
    { winners: [open, g1], losers: [g2, g3] },
  ])
  const endedAt = dayZero + day * DAY + 10 * MINUTE
  return { sessionId, open, risers, fallers, viewer, endedAt }
}
