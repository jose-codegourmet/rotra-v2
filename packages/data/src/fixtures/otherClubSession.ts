import type { MockState } from '../mock/store'
import type { QueueSession } from '../queue-session/queueSession.types'
import { JOSE_PLAYER_ID } from './players'

/**
 * Other clubs' sessions at the same time as one of the demo club's, or as each other
 * (D-2026-11-29-02). Queue screens read their own club's sessions only, so these show nowhere in
 * Queue.
 *
 * - `/s/itpark`, half an hour before tonight's, has Nina Ocampo on its roster under IT Park's own
 *   record of her: adding her to tonight's session warns the Queue Master (#1222). Anyone on
 *   tonight's roster, like Jose, is declined there as already in a session (#1223).
 * - `/s/itparkdoubles` overlaps Doubles with Visitors in five days, where Jasper and Emji are
 *   waitlisted: they are declined as on the waitlist.
 * - `/s/itparksocial` overlaps Talamban's `/s/talambanopen` in two days, which Jose already asked to
 *   join: he is declined as having asked, and can join once he cancels that request.
 */
const IT_PARK_CLUB_ID = '3f8ad2ed-5978-5a6a-b3ba-10efdf750f53'
const TALAMBAN_CLUB_ID = '7b6d347f-8a84-5163-91e0-b727edb9c555'
const NINA_AT_IT_PARK = 'club-player-nina-ocampo-it-park'
const SESSION_ID = 's-it-park-tonight'

const HALF_HOUR = 30 * 60_000

export function seedOtherClubSession(state: MockState, now: number) {
  const sessionOf = (id: string) => {
    const session = state.sessions.find((s) => s.id === id)
    if (!session) throw new Error(`Missing ${id} for the other clubs' sessions.`)
    return session
  }
  const tonight = sessionOf('s-tonight')
  const visitors = sessionOf('s-next-reserved')
  const nina = state.clubPlayers.find((p) => p.id === NINA_AT_IT_PARK)
  const jose = state.players.find((p) => p.id === JOSE_PLAYER_ID)
  if (!nina || !jose) throw new Error('Missing Nina Ocampo or Jose for the other clubs.')

  const itPark = {
    clubId: IT_PARK_CLUB_ID,
    venueName: 'IT Park Courts',
    venueAddress: 'Cebu IT Park, Cebu City',
  }
  const talamban = {
    clubId: TALAMBAN_CLUB_ID,
    venueName: 'Talamban Courts',
    venueAddress: 'Talamban, Cebu City',
  }
  const inTwoDays = new Date(tonight.scheduledStartAt)
  inTwoDays.setDate(inTwoDays.getDate() + 2)
  const socialStart = inTwoDays.getTime()
  const length = tonight.scheduledEndAt - tonight.scheduledStartAt
  const add = (
    spec: Pick<
      QueueSession,
      | 'id'
      | 'publicSlug'
      | 'title'
      | 'clubId'
      | 'venueName'
      | 'venueAddress'
      | 'scheduledStartAt'
      | 'scheduledEndAt'
    >,
  ) => {
    state.sessions.push({
      ...structuredClone(tonight),
      notes: '',
      venueId: '',
      state: 'prepared',
      ...spec,
    })
    for (const n of [1, 2])
      state.courts.push({
        id: `${spec.id}-court-${n}`,
        sessionId: spec.id,
        label: `Court ${n}`,
        position: n,
        startsAt: spec.scheduledStartAt,
        openUntil: null,
        removedAt: null,
      })
  }
  add({
    ...itPark,
    id: SESSION_ID,
    publicSlug: 'itpark',
    title: 'IT Park Open Play',
    scheduledStartAt: tonight.scheduledStartAt - HALF_HOUR,
    scheduledEndAt: tonight.scheduledEndAt - HALF_HOUR,
  })
  add({
    ...itPark,
    id: 's-it-park-doubles',
    publicSlug: 'itparkdoubles',
    title: 'IT Park Doubles Night',
    scheduledStartAt: visitors.scheduledStartAt + HALF_HOUR,
    scheduledEndAt: visitors.scheduledEndAt + HALF_HOUR,
  })
  add({
    ...itPark,
    id: 's-it-park-social',
    publicSlug: 'itparksocial',
    title: 'IT Park Social',
    scheduledStartAt: socialStart,
    scheduledEndAt: socialStart + length,
  })
  add({
    ...talamban,
    id: 's-talamban-open',
    publicSlug: 'talambanopen',
    title: 'Talamban Open Play',
    scheduledStartAt: socialStart - HALF_HOUR,
    scheduledEndAt: socialStart + length - HALF_HOUR,
  })

  state.roster.push({
    id: `${SESSION_ID}-player-1`,
    sessionId: SESSION_ID,
    clubPlayerId: nina.id,
    nameSnapshot: nina.fullName,
    nicknameSnapshot: nina.nickname,
    gender: nina.gender ?? null,
    present: false,
    presentChangedAt: null,
    level: nina.playingLevel,
    levelLockedAt: null,
    confirmedAt: now - 2 * 86_400_000,
  })
  state.joinRequests.push({
    id: 'jr-jose-talamban',
    sessionId: 's-talamban-open',
    name: jose.fullName,
    nickname: jose.nickname,
    statedBand: 'intermediate',
    placement: 'slot',
    status: 'pending',
    requestedAt: now - 3 * 3_600_000,
    decidedAt: null,
    clubPlayerId: null,
    playerId: jose.id,
    inviteCodeId: null,
  })
}
