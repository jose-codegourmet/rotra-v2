import { clubPictureState } from '../club-player/clubPlayerPicture.rules'
import { getConnectivity } from '../connectivity/connectivity'
import { PLAYER_FIXTURE_NOW } from '../fixtures/playerGames'
import portraits from '../fixtures/playerPortraits.json'
import {
  computeStandings,
  countedGames,
  courtFreeSince,
  courtNames,
  holdsCourt,
  sharePositions,
  waitMinutes,
} from '../match/match.rules'
import type { Match } from '../match/match.types'
import { matchLabel } from '../match/matchCategory.rules'
import { allowedRequestFormats } from '../match-request/matchRequest.rules'
import { requireOnline } from '../mock/bridge'
import { MockError, NotConnectedError } from '../mock/errors'
import { delay } from '../mock/latency'
import { type MockState, mockStore } from '../mock/store'
import { yearGameStats } from '../player/player.rules'
import { playerProjection } from '../player/projection'
import {
  isAlwaysPrivatePlayer,
  isStatsHiddenFrom,
  PROFILE_PRIVATE_MESSAGE,
} from '../player/visibility'
import { resolveMockProfileBanner } from '../profile-banner/fetchers'
import { ordinaryOpenSlots, slotCapacity } from '../queue-session/queueSession.rules'
import {
  type QueueSession,
  recordsGames,
  reservedSlotsOf,
  sessionLevelRestriction,
  sessionScoring,
} from '../queue-session/queueSession.types'
import { sessionRecordHistory } from '../queue-session/sessionRecord.rules'
import { RealRequestError } from '../real/client'
import { realGetMatchRequestOptions } from '../real/match-request'
import { isRealDataMode } from '../real/mode'
import {
  realGetMyJoinRequest,
  realGetMyNight,
  realGetPublicMatchHistory,
  realGetPublicPaymentStatus,
  realGetPublicSession,
  realSendJoinRequest,
} from '../real/public-session'
import { sessionCostIn } from '../session-cost/fetchers'
import { amountDuePerHead } from '../session-cost/sessionCost.rules'
import { shownSessionHostRows } from '../session-host/sessionHost.history'
import { amountlessShareRow, type PaymentShareRow } from '../session-payment/paymentShare.rules'
import { receivedAmount } from '../session-payment/sessionPayment.rules'
import { submitPublicJoinRequest } from '../session-roster/mutations'
import { slotPaymentsIn } from '../slot-transfer/slotPayments'
import { mySlotTransfer } from '../slot-transfer/slotTransferViews'
import { playerOrigin } from './context'
import {
  linkedClubPlayerIds,
  maskPublicName,
  memberClubPlayer,
  myMatchLabel,
  playerLevelBlock,
  playerSlot,
  publicFirstName,
  publicLevel,
  publicSkillMix,
  selfCheckInMark,
  tonightStatus,
} from './publicSession.rules'
import type {
  MatchRequestOptions,
  MyJoinRequest,
  MyNight,
  MyNightMatch,
  MyNightStage,
  ParticipantProfileKind,
  ParticipantStatsRead,
  ParticipantTonight,
  PlayerSessionAccess,
  PublicCourtNow,
  PublicMatchHistory,
  PublicMatchPlayer,
  PublicQueuedMatch,
  PublicSessionPage,
  PublicSessionParticipant,
  PublicSessionResults,
  SendJoinRequestInput,
  SessionPageAccount,
  SignedInPublicSession,
} from './publicSession.types'

/** Unknown or removed slug: the page reveals nothing about any club, roster or retained data. */
export class PublicSessionNotFoundError extends MockError {
  constructor() {
    super('permission', "This session page isn't available.")
  }
}

const pictures: Record<string, string> = portraits

/**
 * The server's view: the last store state with nothing waiting to sync. While the operator's
 * device holds pending changes (DevMenu offline), the public page keeps showing this snapshot.
 */
let synced = mockStore.getSnapshot()
mockStore.subscribe(() => {
  const next = mockStore.getSnapshot()
  if (next.sync.pendingCount === 0) synced = next
})

/** Visitor memory: this page visit's request id per slug (in memory, resets on reload). */
const myRequests = new Map<string, { generation: number; requestId: string }>()

function serverState(): { state: MockState; hasPendingChanges: boolean; lastSyncedAt: number } {
  const current = mockStore.getSnapshot()
  const hasPendingChanges = current.sync.pendingCount > 0
  return {
    state: (hasPendingChanges ? synced : current) as MockState,
    hasPendingChanges,
    lastSyncedAt: current.sync.lastSyncedAt,
  }
}

function sessionBySlug(state: MockState, slug: string) {
  const session = state.sessions.find((s) => s.publicSlug === slug)
  if (!session) throw new PublicSessionNotFoundError()
  return session
}

/** The signed-in viewer: the authenticated Player profile the version is built for. */
type Viewer = { playerId: string }

/**
 * Only the published slides; Off Day only when that publication explicitly included it. Award and
 * Off Day names and pictures follow the page's masking rule (2026-11-13-queue-awards-faces-share);
 * award lines carry the winner's standing tonight. The standings are a leaderboard: full names and
 * pictures for everyone (D-2026-11-25-04).
 */
function publishedResults(
  state: MockState,
  sessionId: string,
  viewer: Viewer | null,
  viewerClubPlayerIds?: ReadonlySet<string>,
): PublicSessionResults | null {
  const publication = state.publications[sessionId],
    saved = state.resultSnapshots[sessionId],
    // Shown with shared positions without gaps (owner, November 20, 2026); the saved rows never change.
    snapshot = saved && { ...saved, standings: sharePositions(saved.standings) }
  if (!publication || !snapshot) return null
  const roster = state.roster
    .filter((r) => r.sessionId === sessionId)
    .sort((a, b) => a.confirmedAt - b.confirmedAt)
  const face = (sessionPlayerId: string, clubPlayerId: string, fallbackName: string) => {
    const index = roster.findIndex((r) => r.id === sessionPlayerId)
    const entry = roster[index]
    const person = publicPerson(
      state,
      clubPlayerId,
      {
        fullName: entry?.nameSnapshot ?? fallbackName,
        nickname: entry?.nicknameSnapshot ?? null,
      },
      viewer,
    )
    return {
      name: person.name,
      pictureUrl: person.pictureUrl,
      masked: person.masked,
      ...(viewer && index >= 0 ? { participant: index } : {}),
      ...(viewer ? { isViewer: person.isViewer } : {}),
    }
  }
  const standingOf = (sessionPlayerId: string) => {
    const row = snapshot.standings.find((r) => r.sessionPlayerId === sessionPlayerId)
    return row
      ? {
          position: row.position,
          of: snapshot.standings.length,
          wins: row.wins,
          losses: row.losses,
        }
      : null
  }
  const winner = (row: { sessionPlayerId: string; clubPlayerId: string; name: string }) => ({
    ...face(row.sessionPlayerId, row.clubPlayerId, row.name),
    standing: standingOf(row.sessionPlayerId),
  })
  const results: PublicSessionResults = {}
  // The Leaderboard tab shows full names to everyone, guests and always-private players too
  // (D-2026-11-25-04); awards and Off Day keep the page's masking rule.
  const fullName = (sessionPlayerId: string, fallbackName: string) =>
    roster.find((r) => r.id === sessionPlayerId)?.nameSnapshot ?? fallbackName
  if (publication.publishedSlides.includes('standings'))
    results.standings = snapshot.standings.map((r) => {
      const { isViewer: _viewer, ...person } = face(r.sessionPlayerId, r.clubPlayerId, r.name)
      return {
        ...person,
        name: fullName(r.sessionPlayerId, r.name),
        masked: false,
        position: r.position,
        wins: r.wins,
        losses: r.losses,
        games: r.games,
        ...(viewerClubPlayerIds ? { isViewer: viewerClubPlayerIds.has(r.clubPlayerId) } : {}),
      }
    })
  if (publication.publishedSlides.includes('awards'))
    results.awards = {
      mvp: snapshot.awards.mvp ? winner(snapshot.awards.mvp) : null,
      mostImproved: snapshot.awards.mostImproved
        ? {
            ...winner(snapshot.awards.mostImproved),
            priorSessions: snapshot.awards.mostImproved.priorSessions,
          }
        : null,
    }
  if (publication.includeOffDay)
    results.offDay = snapshot.awards.offDay.map((x) => ({
      ...winner(x),
      priorSessions: x.priorSessions,
    }))
  return results
}

/**
 * One person as the page shows them. Visitor: every name masked. Signed-in (D-2026-11-09-02):
 * registered players' full name + nickname and their RTR ID for the profile link. An unclaimed
 * player (saved with an email, so they have an RTR ID) is public and shows like a registered player
 * who chose Public, with the club's own name, nickname and picture for them (D-2026-11-16-04).
 * Guests, and older records with no email, show their roster name too (D-2026-12-09-02) but never
 * carry an RTR ID; only an always-private player stays masked. `isViewer` only on the signed-in side.
 */
function publicPerson(
  state: MockState,
  clubPlayerId: string,
  names: { fullName: string; nickname: string | null },
  viewer: Viewer | null,
) {
  const p = state.clubPlayers.find((x) => x.id === clubPlayerId)
  const registered = p?.identity === 'registered' && !!p.playerId
  const unclaimed = p?.identity === 'unclaimed' && !!p.playerId
  const isViewer = !!viewer && !!p?.playerId && p.playerId === viewer.playerId
  // D-2026-11-12-01 for #731: always private is masked for everyone but the player themselves (the
  // Queue Master sees the roster name on their own screens); their picture stays public.
  const alwaysPrivate =
    registered &&
    !!p?.playerId &&
    state.playerProfiles.find((x) => x.playerId === p.playerId)?.profileVisibility ===
      'always_private'
  // D-2026-12-09-02: a signed-in Player sees every name, guests and older unclaimed records
  // included; only an always-private player stays masked (for everyone but themselves).
  const showFull = !!viewer && (!alwaysPrivate || isViewer)
  // Guests and unclaimed profiles draw the default banner Admin picks (2026-11-13-queue-profile-stats-banner).
  const banner = resolveMockProfileBanner(
    registered && p?.playerId
      ? state.playerProfiles.find((x) => x.playerId === p.playerId)?.bannerId
      : null,
  )
  // A photo only: the page draws picture URLs, and a chosen character is not one.
  const clubPicture = unclaimed && p ? clubPictureState(p, null) : null
  // Which card the tile opens: the name rule above, the card rule unchanged (a guest's full name
  // still opens the Not on ROTRA yet card).
  const profile: ParticipantProfileKind = registered
    ? alwaysPrivate && !isViewer
      ? 'private'
      : 'registered'
    : unclaimed
      ? 'unclaimed'
      : 'guest'
  return {
    name: showFull ? names.fullName : maskPublicName(names.fullName),
    masked: !showFull,
    nickname: showFull ? names.nickname : null,
    rtrId:
      showFull && (registered || unclaimed)
        ? (state.players.find((x) => x.id === p?.playerId)?.rtrId ?? null)
        : null,
    // A registered player's own picture; an unclaimed player's is the one this club set, if any.
    pictureUrl:
      registered && p?.playerId
        ? (pictures[p.playerId] ?? null)
        : clubPicture?.kind === 'photo'
          ? clubPicture.reference
          : null,
    isViewer,
    profile,
    bannerKey: banner.bannerKey,
    bannerImageUrl: banner.bannerImageUrl,
  }
}

/**
 * The status pill for one roster entry (#731, 2026-11-13-profile-card-name-layout): live sessions
 * only, so no pill on a prepared session or after Session done.
 */
function tonightOf(
  state: MockState,
  session: MockState['sessions'][number],
  entry: MockState['roster'][number],
): ParticipantTonight | undefined {
  if (session.state !== 'active') return undefined
  return tonightStatus(
    entry,
    state.matches.filter((m) => m.sessionId === session.id),
    state.courts.filter((c) => c.sessionId === session.id),
    session.startedAt,
  )
}

function participantOf(
  person: ReturnType<typeof publicPerson>,
  level: Parameters<typeof publicLevel>[0],
  signedIn: boolean,
  tonight?: ParticipantTonight,
): PublicSessionParticipant {
  const base = { name: person.name, pictureUrl: person.pictureUrl, ...publicLevel(level) }
  return signedIn
    ? {
        ...base,
        masked: person.masked,
        nickname: person.nickname,
        rtrId: person.rtrId,
        isViewer: person.isViewer,
        profile: person.profile,
        bannerKey: person.bannerKey,
        bannerImageUrl: person.bannerImageUrl,
        // Always-private and guest cards show no status; only the full profile card does.
        ...(tonight && (person.profile === 'registered' || person.profile === 'unclaimed')
          ? { tonight }
          : {}),
      }
    : base
}

/** A face on a court tile or queue row: first name per the name rule, picture, level. */
function matchPlayerOf(
  state: MockState,
  rosterId: string,
  viewer: Viewer | null,
): PublicMatchPlayer {
  const r = state.roster.find((x) => x.id === rosterId)
  const person = publicPerson(
    state,
    r?.clubPlayerId ?? '',
    { fullName: r?.nameSnapshot ?? '', nickname: r?.nicknameSnapshot ?? null },
    viewer,
  )
  // The signed-in read lists the roster in confirmation order; the face points at its entry.
  const participant = r
    ? state.roster
        .filter((x) => x.sessionId === r.sessionId)
        .sort((a, b) => a.confirmedAt - b.confirmedAt)
        .findIndex((x) => x.id === r.id)
    : -1
  return {
    name: publicFirstName(person.name),
    level: r?.level ?? null,
    pictureUrl: person.pictureUrl,
    masked: person.masked,
    ...(viewer ? { isViewer: person.isViewer } : {}),
    ...(viewer && participant >= 0 ? { participant } : {}),
  }
}

/**
 * The Main Queue a Player or visitor may know about: none before Start. Prepared matches are the
 * Queue Master's only until then (#1218, D-2026-12-15-04), so every public read goes through here.
 */
const waitingMatches = (state: MockState, session: Pick<QueueSession, 'id' | 'state'>) =>
  session.state === 'active' || session.state === 'finalizing'
    ? state.matches
        .filter((m) => m.sessionId === session.id && m.state === 'waiting')
        .sort((a, b) => a.queuePosition - b.queuePosition)
    : []

/** Courts now: one entry per court, or per match on merged courts; no score, no running time. */
function projectCourtsNow(
  state: MockState,
  session: MockState['sessions'][number],
  viewer: Viewer,
): PublicCourtNow[] {
  if (session.state !== 'active' && session.state !== 'finalizing') return []
  const courts = state.courts.filter((c) => c.sessionId === session.id && !c.removedAt)
  const held = state.matches.filter((m) => m.sessionId === session.id && holdsCourt(m))
  const seen = new Set<string>()
  const entries: PublicCourtNow[] = []
  for (const court of courts) {
    if (seen.has(court.id)) continue
    const match = held.find((m) => m.courtIds.includes(court.id))
    if (!match) {
      entries.push({
        id: court.id,
        label: court.label,
        courtLabels: [court.label],
        merged: false,
        status: 'free',
        teamA: [],
        teamB: [],
        startedAt: null,
        freeSince:
          courtFreeSince(
            court.id,
            state.matches.filter((m) => m.sessionId === session.id),
          ) ?? session.startedAt,
      })
      continue
    }
    for (const id of match.courtIds) seen.add(id)
    const inMatch = courts.filter((c) => match.courtIds.includes(c.id))
    entries.push({
      id: court.id,
      label: courtNames(match, courts),
      courtLabels: inMatch.map((c) => c.label),
      merged: match.courtIds.length > 1,
      status: match.state === 'active' ? 'playing' : 'getting-ready',
      teamA: match.teamA.map((id) => matchPlayerOf(state, id, viewer)),
      teamB: match.teamB.map((id) => matchPlayerOf(state, id, viewer)),
      startedAt: match.state === 'active' ? match.startedAt : null,
      freeSince: null,
    })
  }
  return entries
}

function projectQueue(
  state: MockState,
  session: MockState['sessions'][number],
  viewer: Viewer,
): PublicQueuedMatch[] {
  // The match's name ("Mixed Doubles") reads each player's gender from their saved record.
  const genders = state.roster
    .filter((r) => r.sessionId === session.id)
    .map((r) => ({
      id: r.id,
      gender: state.clubPlayers.find((c) => c.id === r.clubPlayerId)?.gender ?? null,
    }))
  return waitingMatches(state, session).map((m, i) => ({
    matchNo: m.matchNo,
    position: i + 1,
    format: m.format,
    teamA: m.teamA.map((id) => matchPlayerOf(state, id, viewer)),
    teamB: m.teamB.map((id) => matchPlayerOf(state, id, viewer)),
    label: matchLabel(m, genders),
  }))
}

/**
 * The Hosts section (#1006, D-2026-11-22-01): the session's current host rows through the same
 * person rule as Players (`publicPerson`). The roster or waitlist entry's snapshot and level win; a
 * host who is not placed uses the saved player's name and level. Never counted in capacity. A
 * finished session (#1008) shows the rows frozen when it ended, by their snapshot name, even when
 * the saved player was deleted, moved into another record or taken off the trusted-host list.
 */
function projectHosts(
  state: MockState,
  sessionId: string,
  viewer: Viewer | null,
): PublicSessionParticipant[] {
  const s = state.sessions.find((x) => x.id === sessionId)
  const ended = s?.state === 'completed' || s?.state === 'invalid'
  // #1008: a finished session shows the hosts frozen at its end, by the name each had then.
  return shownSessionHostRows(state, sessionId).flatMap((h) => {
    const p = state.clubPlayers.find((x) => x.id === h.clubPlayerId)
    if (!p) return []
    const placed =
      state.roster.find((r) => r.sessionId === sessionId && r.clubPlayerId === p.id) ??
      state.waitlist.find((w) => w.sessionId === sessionId && w.clubPlayerId === p.id)
    const names = ended
      ? {
          fullName: h.nameSnapshot,
          nickname: placed && 'nameSnapshot' in placed ? placed.nicknameSnapshot : p.nickname,
        }
      : placed && 'nameSnapshot' in placed
        ? { fullName: placed.nameSnapshot, nickname: placed.nicknameSnapshot }
        : { fullName: p.fullName, nickname: p.nickname }
    return [
      participantOf(
        publicPerson(state, p.id, names, viewer),
        placed?.level ?? p.playingLevel,
        viewer !== null,
      ),
    ]
  })
}

function project(
  state: MockState,
  slug: string,
  sync: { hasPendingChanges: boolean; lastSyncedAt: number },
  options: { fullRoster?: boolean; viewer?: Viewer | null } = {},
): PublicSessionPage {
  const viewer = options.viewer ?? null
  const signedIn = viewer !== null
  const fullRoster = options.fullRoster ?? false
  const s = sessionBySlug(state, slug)
  const club = state.clubs.find((c) => c.id === s.clubId)
  if (!club) throw new PublicSessionNotFoundError()
  const courts = state.courts.filter((c) => c.sessionId === s.id && !c.removedAt)
  const roster = state.roster
    .filter((r) => r.sessionId === s.id)
    .sort((a, b) => a.confirmedAt - b.confirmedAt)
  const capacity = slotCapacity(courts.length, s.playersPerCourt)
  const status = s.state === 'finalizing' ? 'active' : s.state
  const viewerIds = viewer ? linkedClubPlayerIds(state, s.clubId, viewer.playerId) : undefined
  return {
    audience: signedIn ? 'signed-in' : 'visitor',
    slug: s.publicSlug,
    status,
    title: s.title,
    start: s.scheduledStartAt,
    end: s.scheduledEndAt,
    club: { id: club.id, name: club.name, initials: club.initials, logoUrl: club.logoUrl },
    venue: { name: s.venueName, address: s.venueAddress || null },
    courts: courts.map((c) => c.label),
    formats: { singles: s.allowSingles, doubles: s.allowDoubles },
    mode: s.sessionMode,
    scoring: sessionScoring(s),
    levelRestriction: sessionLevelRestriction(s),
    minimum: s.minimumGames,
    notes: s.notes || null,
    participantCount: roster.length,
    participants: (signedIn || fullRoster ? roster : roster.slice(0, 12)).map((r) =>
      participantOf(
        publicPerson(
          state,
          r.clubPlayerId,
          { fullName: r.nameSnapshot, nickname: r.nicknameSnapshot },
          viewer,
        ),
        r.level,
        signedIn,
        signedIn ? tonightOf(state, s, r) : undefined,
      ),
    ),
    skillMix: publicSkillMix(roster.map((r) => r.level)),
    hosts: projectHosts(state, s.id, viewer),
    waitlist: state.waitlist
      .filter((w) => w.sessionId === s.id)
      .sort((a, b) => a.addedAt - b.addedAt)
      .map((w) => {
        const p = state.clubPlayers.find((x) => x.id === w.clubPlayerId)
        return participantOf(
          publicPerson(
            state,
            w.clubPlayerId,
            { fullName: p?.fullName ?? '', nickname: p?.nickname ?? null },
            viewer,
          ),
          w.level,
          signedIn,
        )
      }),
    openSlots: ordinaryOpenSlots(capacity, roster.length, reservedSlotsOf(s)),
    slotBudget: capacity,
    reservedSlots: reservedSlotsOf(s),
    acceptJoinRequests: s.acceptJoinRequests,
    alwaysRequireRequest: s.alwaysRequireRequest,
    amountDuePerPlayer: sessionCostIn(state, s.id)?.estimate.perHead ?? null,
    lastSyncedAt: sync.lastSyncedAt,
    hasPendingChanges: sync.hasPendingChanges,
    recordGames: recordsGames(s),
    results: status === 'completed' ? publishedResults(state, s.id, viewer, viewerIds) : null,
    ...(status === 'completed' ? { resultsPublished: state.publications[s.id] !== undefined } : {}),
  }
}

/**
 * Q-PUBLIC-DETAILS / PARTICIPANTS / RESULTS: the projection from the LAST SYNCED state, so a
 * disconnected operator's local edits never show. `visitor` reads as the guest's own browser:
 * offline (DevMenu) the request fails and the page keeps any cached copy.
 */
export async function getPublicSession(
  slug: string,
  options?: { visitor?: boolean },
): Promise<PublicSessionPage> {
  if (isRealDataMode())
    return realGetPublicSession(slug).catch((error: unknown) => {
      if (error instanceof RealRequestError && error.status === 404)
        throw new PublicSessionNotFoundError()
      throw error
    })
  await delay()
  if (options?.visitor) requireOnline()
  const { state, ...sync } = serverState()
  return project(state, slug, sync)
}

/** The account bar's Player (#693): profile name, nickname, RTR ID and picture. */
function sessionPageAccountOf(state: MockState, playerId: string): SessionPageAccount {
  const player = state.players.find((p) => p.id === playerId)
  return {
    playerId,
    name: player?.fullName ?? '',
    nickname: player?.nickname ?? null,
    rtrId: player?.rtrId ?? null,
    pictureUrl: pictures[playerId] ?? null,
  }
}

/**
 * The signed-in Player for the session page's account bar (#693). Mock only: real mode reads the
 * same fields from the Player app's access read (`usePlayerSessionAccess`), so this is never
 * called there and says so instead of reading the mock store.
 */
export async function getSessionPageAccount(playerId: string): Promise<SessionPageAccount> {
  if (isRealDataMode()) throw new NotConnectedError()
  await delay()
  const { state } = serverState()
  requireSignedInPlayer(state, playerId)
  return sessionPageAccountOf(state, playerId)
}

function requireSignedInPlayer(state: MockState, playerId: string) {
  if (!state.players.some((p) => p.id === playerId))
    throw new MockError('permission', 'Sign in with ROTRA Player to see this.')
}

/**
 * The signed-in version of the shared snapshot (D-2026-11-09-09): registered players' full name,
 * nickname and RTR ID, guests masked, no cap, the viewer's rows flagged `isViewer`, plus Courts
 * now and the Queue. Built from the last synced state like the visitor version. Mock only, on
 * purpose: the Queue app holds no Player session in real mode, so the signed-in view there is the
 * Player app's own credentialed reads (`usePlayerSessionAccess` for names, the roster, Hosts,
 * Courts now and the Queue; `useMyNight`; `usePublicMatchHistory`) laid over the visitor page.
 * Real mode refuses with NotConnectedError instead of reading the mock store.
 * Works offline (owner, 2026-11-10): it shows the last-loaded data, like the operator's reads.
 */
export async function getSignedInSession(
  slug: string,
  playerId: string,
): Promise<SignedInPublicSession> {
  if (isRealDataMode()) throw new NotConnectedError()
  await delay()
  const { state, ...sync } = serverState()
  requireSignedInPlayer(state, playerId)
  const viewer = { playerId }
  const session = sessionBySlug(state, slug)
  return {
    ...project(state, slug, sync, { viewer }),
    audience: 'signed-in',
    courtsNow: projectCourtsNow(state, session, viewer),
    queue: projectQueue(state, session, viewer),
    history: session.state === 'completed' ? projectHistory(state, session, viewer) : null,
  }
}

/**
 * A finished session's Match history (2026-11-13 finished session and match history courts logs):
 * every finished or invalid match, newest first, with the replay bounds. Until the club shares the
 * results, only the viewer's own matches (the same rule as their own standing only). A session with
 * Record games off has its match history as usual.
 */
function projectHistory(
  state: MockState,
  session: MockState['sessions'][number],
  viewer: Viewer,
): PublicMatchHistory {
  const matches = state.matches.filter((m) => m.sessionId === session.id)
  const record = sessionRecordHistory({
    fallbackStart: session.startedAt ?? session.scheduledStartAt,
    courts: state.courts.filter((c) => c.sessionId === session.id),
    roster: state.roster.filter((r) => r.sessionId === session.id),
    matches,
  })
  const shared = state.publications[session.id] !== undefined
  const all = record.matches
    .map((m) => ({
      id: m.id,
      number: m.number,
      format: matches.find((x) => x.id === m.id)?.format ?? 'doubles',
      courtLabels: m.courtLabels,
      startedAt: m.startedAt,
      endedAt: m.endedAt,
      replayEndAt: m.replayEndAt,
      teamA: m.teamA.map((p) => matchPlayerOf(state, p.id, viewer)),
      teamB: m.teamB.map((p) => matchPlayerOf(state, p.id, viewer)),
      winningTeam: m.winningTeam,
      teamAScore: m.teamAScore,
      teamBScore: m.teamBScore,
      games: m.games,
      invalid: m.invalid,
    }))
    .sort((a, b) => b.number - a.number)
  return {
    shared,
    total: all.length,
    matches: shared
      ? all
      : all.filter((m) => [...m.teamA, ...m.teamB].some((p) => p.isViewer === true)),
    courtLabels: shared ? record.courtLabels : [],
    from: record.from,
    to: record.to,
  }
}

function myMatchOf(state: MockState, match: Match, rosterId: string, viewer: Viewer): MyNightMatch {
  const mineA = match.teamA.includes(rosterId)
  const mates = (mineA ? match.teamA : match.teamB).filter((id) => id !== rosterId)
  const others = mineA ? match.teamB : match.teamA
  const partners = mates.map((id) => matchPlayerOf(state, id, viewer))
  const opponents = others.map((id) => matchPlayerOf(state, id, viewer))
  return {
    partners,
    opponents,
    matchLabel: myMatchLabel(
      partners.map((p) => p.name),
      opponents.map((p) => p.name),
    ),
  }
}

/**
 * A finished session's **Match history** for the signed-in Player (2026-11-13 finished session log):
 * every finished or invalid match once the club shares the results, only their own until then;
 * `null` before the finish. Real mode: the Player app's own read (its sign-in says who); `playerId`
 * only keys the cache.
 */
export async function getPublicMatchHistory(
  slug: string,
  playerId: string,
): Promise<PublicMatchHistory | null> {
  if (isRealDataMode()) return realGetPublicMatchHistory(slug)
  await delay()
  const { state } = serverState()
  requireSignedInPlayer(state, playerId)
  const session = sessionBySlug(state, slug)
  return session.state === 'completed' ? projectHistory(state, session, { playerId }) : null
}

/**
 * The small personal part (D-2026-11-09-09): this Player's own night. Matches, queue and standing
 * come from the last synced state; the Player's own writes (check-in marks, notices, requests, invite
 * code) are server-side facts, so they read straight from the store. Only the viewer's own
 * standing: never another player's results or positions. Real mode reads the Player app's My night.
 * Works offline (owner, 2026-11-10): `offline` is true, so a check-in shows the sync line.
 */
export async function getMyNight(slug: string, playerId: string): Promise<MyNight> {
  // Real mode: the Player app's own read (its sign-in says who); `playerId` only keys the cache.
  if (isRealDataMode()) return realGetMyNight(slug)
  await delay()
  const { state } = serverState()
  requireSignedInPlayer(state, playerId)
  const live = mockStore.getSnapshot() as MockState
  const viewer = { playerId }
  const session = sessionBySlug(state, slug)
  const slot = playerSlot(state, session, playerId)
  const row = slot.roster
    ? (live.roster.find((r) => r.id === slot.roster?.id) ?? slot.roster)
    : null
  const waitlist = state.waitlist
    .filter((w) => w.sessionId === session.id)
    .sort((a, b) => a.addedAt - b.addedAt)
  const waitIndex = slot.waitlist ? waitlist.findIndex((w) => w.id === slot.waitlist?.id) : -1
  const takesPart =
    session.state === 'prepared' || session.state === 'active' || session.state === 'finalizing'
  const isLive = session.state === 'active' || session.state === 'finalizing'
  const status: MyNight['status'] = row ? 'confirmed' : slot.waitlist ? 'waitlisted' : 'none'
  let stage: MyNightStage | null = null
  if (status === 'waitlisted') stage = takesPart ? 'waitlisted' : null
  else if (row) {
    if (session.state === 'prepared') stage = 'before-start'
    else if (isLive) stage = row.present ? 'live-present' : 'live-not-present'
    else if (session.state === 'completed') stage = 'finished'
  }
  const mark = row ? selfCheckInMark(row) : null
  const matches = state.matches.filter((m) => m.sessionId === session.id)
  const standing = row
    ? computeStandings(
        state.roster.filter((r) => r.sessionId === session.id),
        matches,
      ).find((r) => r.playerId === row.id)
    : undefined
  const queued = row ? waitingMatches(state, session) : []
  const queueIndex = row ? queued.findIndex((m) => [...m.teamA, ...m.teamB].includes(row.id)) : -1
  const queuedMatch = queued[queueIndex]
  const sessionCourts = state.courts.filter((c) => c.sessionId === session.id && !c.removedAt)
  const heldMatch =
    row && isLive
      ? matches.find((m) => holdsCourt(m) && [...m.teamA, ...m.teamB].includes(row.id))
      : undefined
  const request = live.joinRequests
    .filter((r) => r.sessionId === session.id && r.playerId === playerId)
    .sort((a, b) => b.requestedAt - a.requestedAt)[0]
  const openMatchRequest = row
    ? live.matchRequests.find(
        (m) => m.sessionId === session.id && m.pid === row.id && m.status === 'open',
      )
    : undefined
  return {
    playerId,
    status,
    stage,
    waitlistPosition: waitIndex >= 0 ? waitIndex + 1 : null,
    startsAt: session.scheduledStartAt,
    present: row?.present ?? false,
    checkedIn: mark?.kind === 'checked-in',
    hasLeft: mark?.kind === 'left',
    cantMakeItSent: row
      ? live.dropOutNotices.some(
          (d) => d.sessionId === session.id && d.pid === row.id && d.status === 'open',
        )
      : false,
    canTransfer: !!row && session.state === 'prepared',
    slotTransfer: row ? mySlotTransfer(live, session.id, row.id) : null,
    offline: getConnectivity() === 'offline',
    games: standing?.games ?? 0,
    won: standing?.wins ?? 0,
    lost: standing?.losses ?? 0,
    minimum: session.minimumGames,
    inQueue:
      row && queuedMatch
        ? { position: queueIndex + 1, ...myMatchOf(state, queuedMatch, row.id, viewer) }
        : null,
    onCourt:
      row && heldMatch
        ? {
            courtLabel: courtNames(heldMatch, sessionCourts),
            started: heldMatch.state === 'active',
            ...myMatchOf(state, heldMatch, row.id, viewer),
          }
        : null,
    joinRequest: request
      ? {
          requestId: request.id,
          name: request.name,
          status: request.status,
          waitlistPosition: request.status === 'confirmed' && waitIndex >= 0 ? waitIndex + 1 : null,
          placement: request.placement,
        }
      : null,
    matchRequest: openMatchRequest
      ? {
          id: openMatchRequest.id,
          format: openMatchRequest.format,
          at: openMatchRequest.at,
          partners: openMatchRequest.partners.map((id) =>
            id ? matchPlayerOf(state, id, viewer) : null,
          ),
          opponents: openMatchRequest.opponents.map((id) =>
            id ? matchPlayerOf(state, id, viewer) : null,
          ),
        }
      : null,
    isClubMember: !!memberClubPlayer(state, session.clubId, playerId),
    // D-2026-11-19-12: Not open to your level, while they hold no slot or waitlist place.
    levelBlock:
      slot.roster || slot.waitlist || session.state !== 'prepared'
        ? null
        : playerLevelBlock(state, session, playerId),
    canInvite:
      session.state === 'prepared' && session.acceptJoinRequests && (!!row || !!slot.waitlist),
    inviteCode:
      live.sessionInviteCodes.find((c) => c.sessionId === session.id && c.playerId === playerId)
        ?.code ?? null,
  }
}

/**
 * What Request a match needs (Q17.14): the session's allowed request formats, the minimum, and the
 * present players other than the viewer with games, level, court and waiting time, for the sheet
 * and its picker. Present players only; the viewer's own roster id is `viewerRosterId`. Names follow
 * the signed-in rule. Presence is a server fact (live store); matches come from the last synced
 * state like the rest of the projection. Real mode reads it from the Player app (the signed-in
 * Player's own cookie; roster players only).
 */
export async function getMatchRequestOptions(
  slug: string,
  playerId: string,
): Promise<MatchRequestOptions> {
  if (isRealDataMode()) return realGetMatchRequestOptions(slug)
  await delay()
  requireOnline()
  const { state } = serverState()
  requireSignedInPlayer(state, playerId)
  const live = mockStore.getSnapshot() as MockState
  const viewer = { playerId }
  const session = sessionBySlug(state, slug)
  const own = playerSlot(state, session, playerId).roster
  const matches = state.matches.filter((m) => m.sessionId === session.id)
  const courts = state.courts.filter((c) => c.sessionId === session.id && !c.removedAt)
  const players = live.roster
    .filter((r) => r.sessionId === session.id && r.present && r.id !== own?.id)
    .map((r) => {
      const person = publicPerson(
        state,
        r.clubPlayerId,
        { fullName: r.nameSnapshot, nickname: r.nicknameSnapshot ?? null },
        viewer,
      )
      const busy = matches.find((m) => holdsCourt(m) && [...m.teamA, ...m.teamB].includes(r.id))
      return {
        id: r.id,
        name: person.name,
        shortName: person.nickname || publicFirstName(person.name),
        pictureUrl: person.pictureUrl,
        level: r.level ?? null,
        games: countedGames(r.id, matches),
        playingOn: busy ? courtNames(busy, courts) : null,
        restMinutes: waitMinutes(r, matches, session.startedAt),
      }
    })
  return {
    viewerRosterId: own?.id ?? null,
    viewerPictureUrl: own
      ? publicPerson(
          state,
          own.clubPlayerId,
          { fullName: own.nameSnapshot, nickname: own.nicknameSnapshot ?? null },
          viewer,
        ).pictureUrl
      : null,
    minimum: session.minimumGames,
    allowedFormats: allowedRequestFormats(session),
    players,
  }
}

/**
 * Q-PUBLIC-JOIN: a pending SessionJoinRequest in the Q03 join-request domain. Rejected when
 * requests are off, the session is finished or invalid, or the guest is offline (sending needs
 * internet). The mock remembers the request id for this page visit; real mode keeps the
 * visitor's receipt in an httpOnly cookie, so a reload keeps it.
 */
export async function sendJoinRequest(slug: string, input: SendJoinRequestInput) {
  if (isRealDataMode()) return realSendJoinRequest(slug, input)
  const session = sessionBySlug(mockStore.getSnapshot() as MockState, slug)
  const outcome = await submitPublicJoinRequest({
    sessionId: session.id,
    name: input.name,
    nickname: input.nickname ?? undefined,
    statedBand: input.statedBand,
    placement: input.placement,
  })
  myRequests.set(slug, {
    generation: mockStore.getGeneration(),
    requestId: outcome.data.requestId,
  })
  return outcome
}

/** This visitor's request status: pending, confirmed (slot or waitlist #N) or declined. */
export async function getMyJoinRequest(slug: string): Promise<MyJoinRequest | null> {
  if (isRealDataMode()) return realGetMyJoinRequest(slug)
  await delay()
  const mine = myRequests.get(slug)
  if (!mine || mine.generation !== mockStore.getGeneration()) return null
  const { state } = serverState()
  const r = state.joinRequests.find((x) => x.id === mine.requestId)
  if (!r) return null
  const waitlist = state.waitlist
    .filter((w) => w.sessionId === r.sessionId)
    .sort((a, b) => a.addedAt - b.addedAt)
  const index =
    r.status === 'confirmed' && r.clubPlayerId
      ? waitlist.findIndex((w) => w.clubPlayerId === r.clubPlayerId)
      : -1
  return {
    requestId: r.id,
    name: r.name,
    status: r.status,
    waitlistPosition: index >= 0 ? index + 1 : null,
    placement: r.placement,
  }
}

/**
 * Stats · YEAR (the calendar year) for the participant profile card (#731), by the RTR ID the signed-in read
 * gave: games, wins, losses and win rate over the rank window, null ("No games yet") or `{ hidden: true }`
 * when the player turned off Show my profile stats (not for the player themself). Signed-in
 * Players only. An always-private player's stats are refused to everyone but themselves. Real mode
 * reads the Player app's `/api/rtr-ids/<RTR>/stats` with the Player cookie (same-site, #687).
 */
export async function getParticipantStats(
  rtrId: string,
  viewerPlayerId: string | null,
  signal?: AbortSignal,
): Promise<ParticipantStatsRead> {
  if (isRealDataMode()) {
    const origin = playerOrigin(location.origin)
    if (!origin) throw new MockError('retryable', "Couldn't load these stats. Try again.")
    const response = await fetch(`${origin}/api/rtr-ids/${encodeURIComponent(rtrId)}/stats`, {
      credentials: 'include',
      cache: 'no-store',
      signal,
    })
    if (response.status === 404) return null
    if (response.status === 401 || response.status === 403)
      throw new MockError('permission', 'Sign in with ROTRA Player to see this.')
    if (!response.ok) throw new MockError('retryable', "Couldn't load these stats. Try again.")
    return ((await response.json()) as { stats: ParticipantStatsRead }).stats
  }
  await delay()
  const { state } = serverState()
  if (!viewerPlayerId) throw new MockError('permission', 'Sign in with ROTRA Player to see this.')
  requireSignedInPlayer(state, viewerPlayerId)
  const player = state.players.find((p) => p.rtrId === rtrId.trim().toUpperCase())
  if (!player) return null
  if (player.id !== viewerPlayerId && isAlwaysPrivatePlayer(player.id))
    throw new MockError('permission', PROFILE_PRIVATE_MESSAGE)
  // Mock histories are dated from the fixture clock, like rank.
  // Show my profile stats off: hidden from everyone but the player (the Queue Master included).
  if (isStatsHiddenFrom(player.id, viewerPlayerId)) return { hidden: true }
  return yearGameStats(playerProjection().games[player.id] ?? [], PLAYER_FIXTURE_NOW)
}

/** Mock server projection, identity supplied only by the Player-hosted mock session route. */
export function mockPlayerSessionAccess(slug: string, playerId: string): PlayerSessionAccess {
  const { state, ...sync } = serverState()
  const session = sessionBySlug(state, slug)
  const roster = state.roster.filter((entry) => entry.sessionId === session.id)
  const linked = new Set(
    state.clubPlayers.filter((entry) => entry.playerId === playerId).map((entry) => entry.id),
  )
  const fullRoster = roster.some((entry) => linked.has(entry.clubPlayerId))
  const page = project(state, slug, sync, { fullRoster })
  const byId = new Map(roster.map((entry) => [entry.id, entry]))
  // D-2026-12-09-02: the signed-in Player's own queued match names its people, as the roster does.
  const team = (ids: string[]) =>
    ids.map((id) => {
      const entry = byId.get(id)
      const name = entry
        ? publicPerson(
            state,
            entry.clubPlayerId,
            { fullName: entry.nameSnapshot, nickname: entry.nicknameSnapshot ?? null },
            { playerId },
          ).name
        : maskPublicName('')
      return { name, level: entry?.level ?? null }
    })
  const slot = playerSlot(state, session, playerId)
  const waitlist = state.waitlist
    .filter((w) => w.sessionId === session.id)
    .sort((a, b) => a.addedAt - b.addedAt)
  const latest = state.joinRequests
    .filter((r) => r.sessionId === session.id && r.playerId === playerId)
    .sort((a, b) => b.requestedAt - a.requestedAt)[0]
  // As on the server: a confirmed request whose place was removed is history, not a status.
  const request =
    latest?.status === 'confirmed' && !slot.roster && !slot.waitlist ? undefined : latest
  const waitIndex =
    request?.status === 'confirmed' && request.clubPlayerId
      ? waitlist.findIndex((w) => w.clubPlayerId === request.clubPlayerId)
      : -1
  return {
    ...sessionPageAccountOf(state, playerId),
    inSession: !!slot.roster || !!slot.waitlist,
    isClubMember: !!memberClubPlayer(state, session.clubId, playerId),
    // D-2026-11-19-12: Not open to your level, while they hold no slot or waitlist place.
    levelBlock:
      slot.roster || slot.waitlist || session.state !== 'prepared'
        ? null
        : playerLevelBlock(state, session, playerId),
    waitlistPosition: slot.waitlist
      ? waitlist.findIndex((w) => w.id === slot.waitlist?.id) + 1 || null
      : null,
    joinRequest: request
      ? {
          requestId: request.id,
          name: request.name,
          status: request.status,
          waitlistPosition: waitIndex >= 0 ? waitIndex + 1 : null,
          placement: request.placement,
        }
      : null,
    fullRoster,
    participants: page.participants,
    queue: waitingMatches(state, session).map((match) => ({
      matchNo: match.matchNo,
      format: match.format,
      teamA: team(match.teamA),
      teamB: team(match.teamB),
    })),
  }
}

/**
 * Payment status share on the public page (#1010; owner decision 2026-11-22, #1015): the confirmed
 * roster's payments as share rows, names masked like every other public name. Read from the last
 * synced state; real mode reads the visitor-safe `payment-status` Route Handler. A cancelled or invalid session returns null.
 */
export async function getPublicPaymentStatus(slug: string): Promise<{
  amountDue: number | null
  rows: PaymentShareRow[]
} | null> {
  if (isRealDataMode()) return realGetPublicPaymentStatus(slug)
  await delay()
  const { state } = serverState()
  const session = sessionBySlug(state, slug)
  if (session.state === 'invalid' || session.state === 'cancelled') return null
  const amountDue = amountDuePerHead(sessionCostIn(state, session.id)?.estimate ?? null)
  // #1013: the cash an approved slot transfer carried and its waivers count for the holder, once.
  const ledger = slotPaymentsIn(state, session.id, amountDue)
  const rows = state.roster
    .filter((p) => p.sessionId === session.id)
    .map((p) => ({ p, payment: ledger.paymentOf(p.id) }))
    // D-2026-11-27-01: free players owe nothing, so the share leaves them out.
    .filter(({ p, payment }) => !(p.isFree && !payment.mark))
    .map(({ p, payment }): PaymentShareRow => {
      const due = ledger.dueOf(p.id)
      const row = {
        name: maskPublicName(p.nameSnapshot),
        receivedMinor: payment.mark ? receivedAmount(payment.mark, due) : null,
        waivedMinor: payment.mark?.waivedMinor ?? 0,
        viaTransfer: payment.chain.length > 0,
      }
      // #1215: a discounted player's row is the status only, so no amount leaves this read.
      return p.discount ? amountlessShareRow(row, due) : row
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  return { amountDue, rows }
}
