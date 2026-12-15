import type { MockState } from '../mock/store'
import type { QueueSession } from '../queue-session/queueSession.types'

/**
 * Another club's session at the same time as tonight's (D-2026-11-29-02): IT Park Badminton Club,
 * half an hour earlier, with Nina Ocampo on its roster under that club's own record of her. Adding
 * her to tonight's session then warns that she is already in another club's session. Queue screens
 * read their own club's sessions only, so this one shows nowhere in Queue.
 */
const IT_PARK_CLUB_ID = '3f8ad2ed-5978-5a6a-b3ba-10efdf750f53'
const NINA_AT_IT_PARK = 'club-player-nina-ocampo-it-park'
const SESSION_ID = 's-it-park-tonight'

export function seedOtherClubSession(state: MockState, now: number) {
  const tonight = state.sessions.find((s) => s.id === 's-tonight')
  const nina = state.clubPlayers.find((p) => p.id === NINA_AT_IT_PARK)
  if (!tonight || !nina) throw new Error('Missing tonight or Nina Ocampo for the other club.')
  const startAt = tonight.scheduledStartAt - 30 * 60_000
  const session: QueueSession = {
    ...structuredClone(tonight),
    id: SESSION_ID,
    clubId: IT_PARK_CLUB_ID,
    title: 'IT Park Open Play',
    notes: '',
    scheduledStartAt: startAt,
    scheduledEndAt: tonight.scheduledEndAt - 30 * 60_000,
    venueId: '',
    venueName: 'IT Park Courts',
    venueAddress: 'Cebu IT Park, Cebu City',
    state: 'prepared',
    publicSlug: 'itpark',
  }
  state.sessions.push(session)
  for (const n of [1, 2])
    state.courts.push({
      id: `${SESSION_ID}-court-${n}`,
      sessionId: SESSION_ID,
      label: `Court ${n}`,
      position: n,
      startsAt: startAt,
      openUntil: null,
      removedAt: null,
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
}
