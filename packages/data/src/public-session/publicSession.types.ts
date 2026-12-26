import type { LevelRestriction } from '@rotra/schema/level-restriction'
import type { ScoringKey } from '@rotra/schema/scoring'
import type { MatchFormat } from '../match/match.types'
import type { PlayingLevel } from '../player/player.types'
import type { SessionMode } from '../queue-session/queueSession.types'
import type {
  JoinRequestPlacement,
  SessionJoinRequest,
} from '../session-roster/sessionRoster.types'
import type { MySlotTransfer } from '../slot-transfer/slotTransfer.types'

/**
 * The **Tonight ·** line on a profile card (#731): Playing · Court N, On court · getting ready ·
 * Court N, Queued · #N, Free or Away. `courtLabel` is "Court 1 + Court 2" on merged courts.
 */
export type ParticipantTonight =
  | { kind: 'playing'; courtLabel: string }
  | { kind: 'getting-ready'; courtLabel: string }
  | { kind: 'queued'; position: number }
  /** restMinutes: minutes since their last match or check-in (the queue tiles' rest time) */
  | { kind: 'free'; restMinutes?: number }
  | { kind: 'away' }

/**
 * Which card a tap opens on the session page (#731): `registered` the participant profile,
 * `private` the always-private card, `unclaimed` the public card of a player the club saved with
 * an email ("Saved by the club. Not registered with ROTRA yet.", D-2026-11-16-04), `guest` the Not
 * on ROTRA yet card (guests, and older records with no email).
 */
export type ParticipantProfileKind = 'registered' | 'private' | 'guest' | 'unclaimed'

/** Stats · YEAR (the current calendar year) on the profile cards; null is "No games yet this year". */
export type ParticipantStats = { games: number; wins: number; losses: number; winRate: number }

/**
 * What the stats reads (Queue Master's profile dialog, the session page's participant card) return:
 * the numbers, null for “No games yet this year”, or `{ hidden: true }` when the player turned off
 * Show my profile stats (2026-11-13-player-stats-visibility). Hidden is decided where the read is
 * answered and carries no numbers; only the player themself still gets the stats.
 */
export type ParticipantStatsRead = ParticipantStats | { hidden: true } | null

/** Public-safe participant or waitlist entry. */
export type PublicSessionParticipant = {
  /** Masked on the server (`maskPublicName`): "J*** A***". The full name never enters the page. */
  name: string
  /** Uploaded picture of a registered or unclaimed player; guests never have one */
  pictureUrl?: string | null
  /**
   * Signed-in version, registered and always-private players only (the banner is public, like the
   * picture): the resolved Profile banner their profile card draws. Missing for guests and
   * unclaimed profiles, who get the default gradient.
   */
  bannerKey?: string | null
  /** The resolved banner's uploaded 5:2 image; null for a banner drawn from theme tokens */
  bannerImageUrl?: string | null
  skillGroup: 'beginner' | 'intermediate' | 'advanced' | null
  /** Full playing level for the avatar hover label, or null when unrated. */
  levelLabel: string | null
  /**
   * Signed-in version only (D-2026-11-09-02). Registered players' second line; null or missing for
   * a guest, an unclaimed profile and every visitor view.
   */
  nickname?: string | null
  /**
   * True when `name` is masked (guest, unclaimed profile, or any visitor view). Missing reads as
   * masked, so the visitor wire shape stays as it was. Feed it to `PublicParticipantTile`'s `masked`.
   */
  masked?: boolean
  /**
   * Signed-in version only: a registered player's RTR ID (the Player app's `/find/<RTR>` profile
   * link) or an unclaimed player's. Never present for a guest, and never for a visitor.
   */
  rtrId?: string | null
  /** Signed-in version only: this row is the viewer's own (the You pill). */
  isViewer?: boolean
  /**
   * Signed-in version only (#731): which card the tile opens. Missing means the tile stays plain
   * (visitor views, and real-mode reads that do not say who the player is).
   */
  profile?: ParticipantProfileKind
  /**
   * Signed-in version only (#731), roster entries of a prepared or live session: the Tonight line.
   * Missing on the waitlist and when the player is not on tonight's roster.
   */
  tonight?: ParticipantTonight
}
/**
 * #474: aggregate counts of public participants in each skill group. Missing level → unrated.
 */
export type PublicSkillMix = {
  beginner: number
  intermediate: number
  advanced: number
  unrated: number
}
/**
 * A published standings row: position and counts only, no internal ids. A leaderboard: the full name
 * and picture for every viewer, never masked (D-2026-11-25-04); positions shared without gaps.
 */
export type PublicStandingRow = PublicResultFace & {
  position: number
  wins: number
  losses: number
  games: number
  /**
   * The masked name for the Share leaderboard image, on the rows of Private and Always private
   * players and guests (D-2026-11-25-04: share images keep the masking rule). Missing (a Public or
   * unclaimed player): the image shows `name`.
   */
  shareName?: string
  /** Signed-in version only: the viewer's own standing row (accent-subtle highlight). */
  isViewer?: boolean
}
/**
 * A face on the finished page's results (2026-11-13 finished session and awards logs): the picture
 * and the name follow the page's masking rule; `participant` points at the signed-in read's
 * `participants`, so the face opens the profile card. Older wire shapes carry only `name`.
 */
export type PublicResultFace = {
  /** Per the page's name rule: full for a registered player to a signed-in viewer, else masked */
  name: string
  pictureUrl?: string | null
  /** True when `name` is masked */
  masked?: boolean
  /** Signed-in version only: index in the same read's `participants` */
  participant?: number
}
/** The player's standing in this session (“#N of M · W won · L lost”). */
export type PublicStanding = { position: number; of: number; wins: number; losses: number }
/** An award winner (MVP, Most Improved or an Off Day line) with their standing tonight. */
export type PublicAwardWinner = PublicResultFace & {
  /** Null or missing without a counted game */
  standing?: PublicStanding | null
  /** Signed-in version only: the viewer themselves */
  isViewer?: boolean
}
/** One Off Day name, present only when the publication explicitly included Off Day. */
export type PublicOffDayRow = PublicAwardWinner & { priorSessions: number }
/** Only the published slides; each key is absent when that slide was not published. */
export type PublicSessionResults = {
  standings?: PublicStandingRow[]
  awards?: {
    mvp: PublicAwardWinner | null
    mostImproved: (PublicAwardWinner & { priorSessions: number }) | null
  }
  offDay?: PublicOffDayRow[]
}
/**
 * Q-PUBLIC-*: the public-safe projection of a session by its slug, built from the last synced
 * state. Private data (Off Day unless included, costs, phones, presence) never enters it.
 */
export type PublicSessionPage = {
  /**
   * Which version this is (D-2026-11-09-09): `visitor` is everything masked and capped with no
   * courts or queue; `signed-in` is the registered players' names, no cap and the viewer flagged.
   * Missing reads as `visitor`.
   */
  audience?: 'visitor' | 'signed-in'
  slug: string
  status: 'prepared' | 'active' | 'completed' | 'invalid' | 'cancelled'
  /** The cancel reason shown on a cancelled page; null or missing when none was given. */
  cancelReason?: string | null
  title: string
  start: number
  end: number
  /** `id` is the club's ID for its public registration link (Register with ROTRA, #689) */
  club: { id?: string; name: string; initials: string; logoUrl?: string | null }
  venue: { name: string; address?: string | null }
  /** Court labels in order */
  courts: string[]
  formats: { singles: boolean; doubles: boolean }
  mode: SessionMode
  /**
   * The session's scoring mode (Q22). Missing reads as 16/31 (`scoringOf`): sessions saved before
   * the setting, and real mode, which does not store it yet.
   */
  scoring?: ScoringKey
  /**
   * **Restrictions** (D-2026-11-19-12): which levels may take a slot, for the Levels row in
   * Details. Missing reads as All levels (`levelRestrictionOf`): older wire shapes.
   */
  levelRestriction?: LevelRestriction
  minimum: number
  notes?: string | null
  /** Total before the anonymous 12-tile server cap. */
  participantCount?: number
  participants: PublicSessionParticipant[]
  /** Aggregate skill-group counts over the full confirmed roster (never the waitlist), #474 */
  skillMix: PublicSkillMix
  /**
   * The session's current **Hosts** (epic #1002, D-2026-11-22-01), oldest first, with the same name,
   * picture and level treatment as `participants` (masked for visitors, full for a registered player
   * to a signed-in viewer). A host who plays is in `participants` too, and counts once in
   * `participantCount`, `openSlots` and `slotBudget`, which read the roster only. Missing or empty:
   * the page hides the Hosts section. Never the club's nickname (D-2026-11-18-03).
   */
  hosts?: PublicSessionParticipant[]
  /** Public-safe waitlisted players in waitlist order. */
  waitlist: PublicSessionParticipant[]
  /**
   * The **ordinary** open slots (D-2026-12-03-01): slot budget − roster − reserved slots, never
   * below 0. 0 with reserved slots left reads "All open slots taken · R reserved".
   */
  openSlots: number
  slotBudget: number
  /**
   * Reserved slots (D-2026-12-03-01, #1216): the slots the Queue Master still holds back, shown as
   * Reserved tiles and in the slot status. Missing reads 0 (older wire shapes).
   */
  reservedSlots?: number
  acceptJoinRequests: boolean
  /**
   * **Always require a request** (D-2026-11-12-02): true when club members must send a join request
   * too. Missing reads as false (members join upcoming sessions right away).
   */
  alwaysRequireRequest?: boolean
  /**
   * Payment per player in centavos (Details › Payment): the custom amount or the break-even share;
   * 0 reads “Free”; null (or missing) means no estimate is saved, so the row is omitted.
   */
  amountDuePerPlayer?: number | null
  lastSyncedAt: number
  /** The operator's device has changes that have not synced yet */
  hasPendingChanges: boolean
  /**
   * **Record games** (D-2026-11-20-02): false when the session is not ranked, so Details shows the
   * Rankings tile "Not ranked". Games and results are kept as usual. Missing reads as true (older
   * wire shapes).
   */
  recordGames?: boolean
  /**
   * null until results are published (always null for prepared, active and invalid sessions)
   */
  results: PublicSessionResults | null
  /**
   * Finished session only: false reads “Results for this session have not been shared.” Missing on
   * other states and on older wire shapes. Unpublished results never enter this projection.
   */
  resultsPublished?: boolean
}

/** A face on a Courts now tile or in a queued match: first name per the public name rule. */
export type PublicMatchPlayer = {
  /** First word only: “Maya” for a registered player, “Y***” for a masked guest */
  name: string
  /** Full playing level, same shape the existing queue component reads */
  level: PlayingLevel | null
  pictureUrl?: string | null
  /** True when the name is masked (guest or unclaimed profile) */
  masked: boolean
  /** The viewer's own face */
  isViewer?: boolean
  /**
   * Signed-in version only (2026-11-13-queue-public-faces-profile): this player's index in the same
   * read's `participants`, so the face opens their profile card. Missing when they aren't listed.
   */
  participant?: number
}

/** One entry of **Courts now**; a match on merged courts is one entry (“Court 1 + Court 2”). */
export type PublicCourtNow = {
  /** The first court's id, stable per entry */
  id: string
  /** “Court 2”, or “Court 1 + Court 2” when merged */
  label: string
  courtLabels: string[]
  merged: boolean
  /** `playing` (Playing), `getting-ready` (On court, not started), `free` (no players, no start) */
  status: 'playing' | 'getting-ready' | 'free'
  teamA: PublicMatchPlayer[]
  teamB: PublicMatchPlayer[]
  /** “Started 9:16 PM”; null while getting ready (“Waiting to start”) and when free. No score. */
  startedAt: number | null
  /**
   * Free only: when it became free (the last match on it ended, or the session started), for
   * “Free · N min”; null otherwise.
   */
  freeSince: number | null
}

/** One waiting match of the read-only Queue: faces and first names, up to five per side. */
export type PublicQueuedMatch = {
  matchNo: number
  /** 1-based place in the waiting queue; #1 is pinned with the Next chip */
  position: number
  /** Not shown (the faces tell the format); kept so the existing queue component's type fits */
  format: MatchFormat
  teamA: PublicMatchPlayer[]
  teamB: PublicMatchPlayer[]
  /**
   * The match's name for the View match dialog's title ("Mixed Doubles", D-2026-11-19-07). Missing
   * reads as the format's own label ("Doubles").
   */
  label?: string
}

/**
 * The signed-in version of the shared snapshot: names per the signed-in rule, the full roster and
 * waitlist, the viewer's rows flagged, plus **Courts now** and the **Queue**. Identical for every
 * signed-in viewer except the `isViewer` flags, so the real server can cache it (D-2026-11-09-09).
 */
export type SignedInPublicSession = PublicSessionPage & {
  audience: 'signed-in'
  /** Live sessions only; empty before the start and after the finish */
  courtsNow: PublicCourtNow[]
  /** Waiting matches in queue order; empty reads “No matches queued yet.” */
  queue: PublicQueuedMatch[]
  /**
   * Finished sessions only: the Match history; null or missing on every other state. Mock only:
   * real mode has no signed-in read and gets the same shape from the Player app's `match-history`
   * read (`usePublicMatchHistory`).
   */
  history?: PublicMatchHistory | null
}

/**
 * One match of a finished session's **Match history** (2026-11-13 finished session and match
 * history courts logs): faces per the page's name rule, the result, and the replay's times.
 */
export type PublicHistoryMatch = {
  id: string
  /** “#N” */
  number: number
  format: MatchFormat
  /** Every court the match used (two for a 5v5), for the replay */
  courtLabels: string[]
  startedAt: number
  endedAt: number
  /** The end the replay uses (the prototype's mEnd) */
  replayEndAt: number
  teamA: PublicMatchPlayer[]
  teamB: PublicMatchPlayer[]
  winningTeam: 'A' | 'B' | null
  /** One game: the points. Best of 3 with `games`: the games each team won. */
  teamAScore: number | null
  teamBScore: number | null
  /** Best of 3 (Q22): every game score, Team A first; null when none were entered. */
  games?: { a: number; b: number }[] | null
  invalid: boolean
}
/**
 * A finished session's match history for a signed-in viewer. Until the club shares the results
 * (`shared` false) only the viewer's own matches are listed; `total` still counts every match.
 * Mock mode builds it in the signed-in read; real mode reads it from the Player app's
 * `match-history` read (`usePublicMatchHistory`).
 */
export type PublicMatchHistory = {
  shared: boolean
  /** Every finished or invalid match of the session */
  total: number
  /** Newest first; only the viewer's own until `shared` */
  matches: PublicHistoryMatch[]
  /** For the replay (meaningful when shared): every court, the first start and the last end */
  courtLabels: string[]
  from: number
  to: number
}

/** The stage the My night card shows; same values as `MyNightCard`'s `stage` prop. */
export type MyNightStage =
  | 'waitlisted'
  | 'before-start'
  | 'live-not-present'
  | 'live-present'
  | 'finished'

/** “with A, B vs C, D” as data: the other faces in the viewer's match. */
export type MyNightMatch = {
  partners: PublicMatchPlayer[]
  opponents: PublicMatchPlayer[]
  /** Ready for `MyNightCard.matchLabel`: “with A vs B, C”, or “vs B, C” when playing alone */
  matchLabel: string
}

/**
 * The small personal part of the signed-in read (D-2026-11-09-09): only about this Player in this
 * session. Never carries another player's results or positions. Props map straight onto `MyNightCard`.
 */
export type MyNight = {
  playerId: string
  /** `none`: not confirmed and not waitlisted (the join card shows instead) */
  status: 'none' | 'confirmed' | 'waitlisted'
  /** Null when status is `none`, and for a cancelled or invalid session */
  stage: MyNightStage | null
  /** Waitlisted: 1 = next */
  waitlistPosition: number | null
  /** The session's start, for “Confirmed · starts DATE, TIME” */
  startsAt: number
  present: boolean
  /** The Player checked in themselves and the Queue Master has not changed it since */
  checkedIn: boolean
  /** The Player tapped I'm leaving and the Queue Master has not changed it since */
  hasLeft: boolean
  /** An open I can't make it notice (“Told the QM you can't make it”) */
  cantMakeItSent: boolean
  /**
   * Transfer my slot (#1011): true while the Player is confirmed and the session is Prepared, so
   * the card offers the button. Missing on a server from before transfers reads false.
   */
  canTransfer?: boolean
  /** The Player's own pending slot transfer (“Transfer to NAME requested · the QM decides”), or null */
  slotTransfer?: MySlotTransfer | null
  /** The club device is offline: “Checked in · the QM will see it when their device syncs” */
  offline: boolean
  /** Counted games, wins and losses tonight; the viewer's own standing only */
  games: number
  won: number
  lost: number
  /** The session's minimum games; 0 when it has none */
  minimum: number
  /** First waiting match with the viewer in it, or null (“Not in a queued match”) */
  inQueue: ({ position: number } & MyNightMatch) | null
  /** The match holding a court with the viewer in it (On court or Playing), or null */
  onCourt: ({ courtLabel: string; started: boolean } & MyNightMatch) | null
  /** Their latest join request on this session, for the Want to play? card; null when none */
  joinRequest: MyJoinRequest | null
  /** An open Request a match waiting for the Queue Master, or null */
  matchRequest: {
    id: string
    format: MatchFormat
    at: number
    partners: (PublicMatchPlayer | null)[]
    opponents: (PublicMatchPlayer | null)[]
  } | null
  /** Same as `PlayerSessionAccess.isClubMember` (D-2026-11-12-02), for the mock-mode join card */
  isClubMember: boolean
  /** Same as `PlayerSessionAccess.levelBlock` (D-2026-11-19-12), for the mock-mode join card */
  levelBlock?: PlayerLevelBlock | null
  /** Invite shows only while Prepared, requests are on, and the Player has a slot or waitlist place */
  canInvite: boolean
  /** The Player's Session invite code if one was made already; read-only here, `useSessionInviteCode` makes it */
  inviteCode: string | null
}
/** What a guest types in Request to join: a name, a nickname and a level. No phone (D-2026-11-16-04). */
export type SendJoinRequestInput = {
  name: string
  nickname?: string | null
  statedBand: SessionJoinRequest['statedBand']
  /** Join a slot (default) or Be waitlisted (D-2026-11-11-02); a slot is refused while every slot is taken */
  placement?: Extract<JoinRequestPlacement, 'slot' | 'waitlist'>
  /** Generated once per open sheet; real mode sends it so a retry saves one request */
  requestId?: string
}
/** This visitor's own request on a session page, remembered for the page visit. */
export type MyJoinRequest = {
  requestId: string
  name: string
  status: SessionJoinRequest['status']
  /** 1-based waitlist position once confirmed onto the waitlist; null otherwise */
  waitlistPosition: number | null
  /** The player's choice (D-2026-11-11-02); missing on older replies reads `slot` */
  placement?: JoinRequestPlacement
}

/** Why a signed-in Player can't request a slot, and their level at the club ("Your level here is …"). */
export type PlayerLevelBlock = { reason: string; level: PlayingLevel }

/** A face in a queued match on the read-only Queue: first name, level ring band, picture. */
export type PublicQueueFace = {
  name: string
  level: PlayingLevel | null
  pictureUrl?: string | null
  /** True when the name is masked (guest or unclaimed profile) */
  masked?: boolean
  participant?: number
}

/** Narrow Player-hosted projection; never a club session or operator data. */
export type PlayerSessionAccess = {
  playerId: string
  /** The signed-in Player's profile name, for **Request to join as NAME** (#687) */
  name: string
  /** The account bar (#693): nickname for the pill, RTR ID for the menu, profile picture */
  nickname?: string | null
  rtrId?: string | null
  pictureUrl?: string | null
  /** Holds a slot or a waitlist place in this session */
  inSession: boolean
  /** 1-based place on the waitlist while waitlisted (Join from waitlist, D-2026-11-11-02); null otherwise */
  waitlistPosition?: number | null
  /**
   * A club member (D-2026-11-12-02): linked to one of the session club's current saved player
   * records, with a playing level on it. Members join an upcoming session right away unless the
   * session always requires a request. A record without a level reads false here (the Player
   * sends a request and the Queue Master sets the level).
   */
  isClubMember: boolean
  /**
   * **Not open to your level** (D-2026-11-19-12): set while the Player holds no slot or waitlist
   * place and their level at the club is outside the session's restriction, or their band's slots
   * are full; the page then offers no request. Null or missing when they may request (a Player
   * with no level at the club always may).
   */
  levelBlock?: PlayerLevelBlock | null
  /** The Player's latest request for this session (any status), or null */
  joinRequest: MyJoinRequest | null
  /** Real mode: always true, a signed-in Player gets the whole roster (D-2026-11-25-05) */
  fullRoster: boolean
  participants: PublicSessionParticipant[]
  /**
   * Real mode: the waitlist by the same signed-in name rule as `participants`, in the public
   * page's order (D-2026-11-25-05). Missing in mock mode and on a server from before it was sent;
   * the page then keeps the public page's masked waitlist.
   */
  waitlist?: PublicSessionParticipant[]
  /** Real mode: the Hosts section by the same signed-in name rule as `participants` (#1006) */
  hosts?: PublicSessionParticipant[]
  /**
   * Real mode: **Courts now** for the signed-in Player (live sessions; empty otherwise). Missing in
   * mock mode, where the signed-in read carries it, and on a server from before it was connected.
   */
  courtsNow?: PublicCourtNow[]
  queue: {
    matchNo: number
    format: MatchFormat
    /** The View match dialog's match name ("Mixed Doubles"); missing reads as the format's label */
    label?: string
    /**
     * participant: index in the signed-in read's participants (the face opens their card).
     * level: the ring's band (grey when null); pictureUrl: the face's picture; masked: the name is masked.
     */
    teamA: PublicQueueFace[]
    teamB: PublicQueueFace[]
  }[]
}

/**
 * A signed-in ROTRA Player acting on a session page (Q17.2). `playerId` is the authenticated
 * Player profile; the server checks it is linked to an unreleased slot where the write needs one.
 */
export type PlayerSessionInput = { playerId: string }
/** The signed-in Player in the session page's account bar (#693): profile name, nickname, RTR ID, picture. */
export type SessionPageAccount = {
  playerId: string
  name: string
  nickname: string | null
  rtrId: string | null
  pictureUrl: string | null
}
/** **Request to join as NAME**; `inviteCode` is the link's `?invite=` code, when it had one. */
export type JoinAsPlayerInput = PlayerSessionInput & {
  inviteCode?: string | null
  /**
   * Join a slot (default), Be waitlisted, or, for a waitlisted Player, Join from waitlist
   * (`from_waitlist`; D-2026-11-11-02). A slot is refused while every slot is taken.
   */
  placement?: JoinRequestPlacement
}

/** One present player the Request a match sheet and its picker can name (the viewer is left out). */
export type MatchRequestOptionPlayer = {
  /** The roster row id: what a request's partners and opponents hold */
  id: string
  /** Per the signed-in name rule (full for a registered player, masked for a guest) */
  name: string
  /** Nickname or first name, for the court face */
  shortName: string
  pictureUrl?: string | null
  level: PlayingLevel | null
  /** Counted games so far */
  games: number
  /** The court label while playing; null when off court */
  playingOn: string | null
  /** Minutes since their last game ended (or since arriving) */
  restMinutes: number
}

/** The read behind Request a match (`useMatchRequestOptions`). */
export type MatchRequestOptions = {
  /** The viewer's own roster row id, null when not on the roster */
  viewerRosterId: string | null
  /** The viewer's own picture for the "You" face, or null */
  viewerPictureUrl: string | null
  /** The session's minimum games; 0 when it has none */
  minimum: number
  /** Formats the session allows, in pill order; empty means it takes no match requests */
  allowedFormats: MatchFormat[]
  players: MatchRequestOptionPlayer[]
}
