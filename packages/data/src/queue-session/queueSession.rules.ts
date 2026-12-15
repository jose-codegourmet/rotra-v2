import { MAX_SESSION_MS, sessionWindowError } from '@rotra/schema/court-window'
import type { SessionPlayer, SessionWaitlistEntry } from '../session-roster/sessionRoster.types'
import type { QueueSession, QueueSessionInput, SessionCourt } from './queueSession.types'
/** The prototype's sessionLink(): the id stripped of non-alphanumerics, last 6 characters, lowercase. */
export function publicSlugFor(sessionId: string) {
  return sessionId
    .replace(/[^a-z0-9]/gi, '')
    .slice(-6)
    .toLowerCase()
}
export function sessionMinutes(start: number, end: number) {
  return ((end > start ? end : end + 86400000) - start) / 60000
}
export function slotCapacity(courts: number, playersPerCourt: number) {
  return courts * playersPerCourt
}
export function openSlots(capacity: number, rosterCount: number) {
  return Math.max(0, capacity - rosterCount)
}
/**
 * Ordinary open slots (D-2026-12-03-01, #1216): the slots a join request, a member join, Fill N open
 * slots, a host or a transfer may take: capacity − roster − the unassigned reserved slots, never
 * below 0. Reserved slots are the Queue Master's alone (Use a reserved slot, Give a reserved slot).
 */
export function ordinaryOpenSlots(capacity: number, rosterCount: number, reservedSlots: number) {
  return Math.max(0, capacity - rosterCount - reservedSlots)
}
/** Ranked sessions need at least this many counted players at Finish (D-2026-12-14-02). */
export const RANKED_MIN_PLAYERS = 16
/** Ranked sessions need at least this many courts at Finish (D-2026-12-14-02). */
export const RANKED_MIN_COURTS = 2
/**
 * Ranked at Finish (D-2026-12-14-02): a Record games session stays ranked only with at least 2 courts
 * (live, not removed) and at least 16 counted players (`presentPlayerCount`) when it finishes.
 * Otherwise Session done sets `recordGames = false` before the player records are written, so it
 * finishes Not ranked.
 */
export function rankedAtFinish({ courts, players }: { courts: number; players: number }) {
  return courts >= RANKED_MIN_COURTS && players >= RANKED_MIN_PLAYERS
}
/**
 * The players `rankedAtFinish` counts (D-2026-12-14-02): every roster entry of the session that is
 * marked present at Finish or took part in any match of the session (played, then left, still
 * counts). Each entry counts once.
 */
export function presentPlayerCount(
  entries: readonly { id: string; present: boolean }[],
  playedIds: ReadonlySet<string>,
) {
  return new Set(entries.filter((e) => e.present || playedIds.has(e.id)).map((e) => e.id)).size
}
/** The Session done toast's suffix when Finish ran a Record games session Not ranked (D-2026-12-14-02). */
export function notRankedAtFinishNote(downgraded: boolean) {
  return downgraded ? ` (fewer than ${RANKED_MIN_PLAYERS} players present)` : ''
}
/**
 * The reserved count a session may hold: never more than the slots the confirmed roster leaves
 * free (a shrinking budget clamps the reserved count first, D-2026-12-03-01), never below 0.
 */
export function clampReservedSlots(capacity: number, rosterCount: number, reservedSlots: number) {
  const wanted = Math.max(0, Math.trunc(reservedSlots) || 0)
  return Math.max(0, Math.min(wanted, capacity - rosterCount))
}
export function playersPerGame(singles: boolean, doubles: boolean) {
  return singles && doubles ? 10 / 3 : doubles ? 4 : 2
}
export function estimateMinimum(input: {
  courts: number
  minutes: number
  players: number
  allowSingles: boolean
  allowDoubles: boolean
}) {
  const n = Math.max(1, input.players),
    per = playersPerGame(input.allowSingles, input.allowDoubles),
    usable = Math.max(1, Math.min(input.courts, Math.floor(n / per)))
  return {
    low: Math.floor((usable * Math.floor(input.minutes / 20) * per) / n),
    high: Math.floor((usable * Math.floor(input.minutes / 15) * per) / n),
    usable,
  }
}
/**
 * “Expected games about LOW–HIGH each” for `players` on the roster (#735): the same estimate as the
 * calculated minimum, recomputed whenever the roster count changes (overfill, step down, waitlist
 * promotion, late add, removal). D-OVERFILL compares `low` for the count now and one more.
 */
export function expectedGames(
  session: Pick<
    QueueSession,
    'scheduledStartAt' | 'scheduledEndAt' | 'allowSingles' | 'allowDoubles'
  >,
  courts: number,
  players: number,
) {
  return estimateMinimum({
    courts,
    minutes: sessionMinutes(session.scheduledStartAt, session.scheduledEndAt),
    players,
    allowSingles: session.allowSingles,
    allowDoubles: session.allowDoubles,
  })
}
/** Invalid and cancelled sessions never take part in venue or time clashes. */
export function countsForClash(session: Pick<QueueSession, 'state'>) {
  return session.state !== 'invalid' && session.state !== 'cancelled'
}
/** Cancel session's optional reason: trimmed, empty means none, at most this many characters. */
export const CANCEL_REASON_MAX = 120
export function cancelReasonOf(reason: string | null | undefined) {
  return reason?.trim() || null
}
export function cancelReasonError(reason: string | null | undefined) {
  return (cancelReasonOf(reason)?.length ?? 0) > CANCEL_REASON_MAX
    ? `Keep the reason to ${CANCEL_REASON_MAX} characters.`
    : null
}
/**
 * Cancel session runs only on a prepared session (before Start session). An already-cancelled
 * session is not a blocker: a retried cancel returns it unchanged.
 */
export function cancelBlocker(session: Pick<QueueSession, 'state'>) {
  return session.state === 'prepared' || session.state === 'cancelled'
    ? null
    : 'Only a session that has not started can be cancelled.'
}
export const timeLabel = (at: number) =>
  new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
/** Planned times intersect. Touching ends don't: one session may start as another ends. */
export function plannedTimesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
) {
  return a.start < b.end && b.start < a.end
}
export function sessionOccurrences(
  draft: Pick<
    QueueSessionInput,
    'scheduledStartAt' | 'scheduledEndAt' | 'venueId' | 'repeat' | 'occurrences'
  > & { id?: string },
  others: QueueSession[],
) {
  const n =
    draft.repeat && draft.repeat !== 'none' ? Math.max(2, Math.min(12, draft.occurrences || 4)) : 1
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(draft.scheduledStartAt)
    if (draft.repeat === 'weekly' || draft.repeat === 'biweekly')
      date.setDate(date.getDate() + i * (draft.repeat === 'weekly' ? 7 : 14))
    if (draft.repeat === 'monthly') {
      const day = date.getDate()
      date.setDate(1)
      date.setMonth(date.getMonth() + i)
      date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
    }
    const start = date.getTime(),
      end = start + sessionMinutes(draft.scheduledStartAt, draft.scheduledEndAt) * 60000
    const other = others
      .filter(
        (s) =>
          s.id !== draft.id &&
          countsForClash(s) &&
          plannedTimesOverlap({ start: s.scheduledStartAt, end: s.scheduledEndAt }, { start, end }),
      )
      .sort((a, b) => Number(b.venueId === draft.venueId) - Number(a.venueId === draft.venueId))[0]
    const venue = other?.venueId === draft.venueId
    return {
      start,
      end,
      clash: other
        ? {
            kind: venue ? ('venue' as const) : ('time' as const),
            sessionId: other.id,
            text: venue
              ? `Venue clash: ${other.venueName} is already booked for ${other.title}, ${timeLabel(other.scheduledStartAt)}–${timeLabel(other.scheduledEndAt)}`
              : `Time clash: ${other.title} runs ${timeLabel(other.scheduledStartAt)}–${timeLabel(other.scheduledEndAt)} at ${other.venueName}`,
          }
        : null,
    }
  })
}
// ---------- Times and days: Set end time (T2) and a late or other-day start (T3) ----------

/** Club display and entry zone for v1 (T6); `@rotra/ui`'s now-card helpers use the same zone. */
const CLUB_TIME_ZONE = 'Asia/Manila'
const CLUB_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: CLUB_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const CLUB_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: CLUB_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
const CLUB_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: CLUB_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const part = (parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
  parts.find((entry) => entry.type === type)?.value ?? ''
const clubDayUtc = (at: number) => Date.parse(`${CLUB_DAY.format(new Date(at))}T00:00:00Z`)

/** Whole club-zone days from `from` to `to` (yesterday −1, today 0, tomorrow 1). */
export function clubDayDiff(from: number, to: number) {
  return Math.round((clubDayUtc(to) - clubDayUtc(from)) / 864e5)
}
/** "9:30 PM" in the club zone. */
export function clubTimeLabel(at: number) {
  const parts = CLUB_TIME.formatToParts(new Date(at))
  return `${part(parts, 'hour')}:${part(parts, 'minute')} ${part(parts, 'dayPeriod')}`
}
/** Mid-sentence time with its day (T4): "9:30 PM", "tomorrow 1:00 AM", "Sat, Nov 1 · 9:00 PM". */
export function whenLabel(at: number, now: number) {
  const days = clubDayDiff(now, at)
  if (days === 0) return clubTimeLabel(at)
  if (days === 1 || days === -1)
    return `${days < 0 ? 'yesterday' : 'tomorrow'} ${clubTimeLabel(at)}`
  const parts = CLUB_DATE.formatToParts(new Date(at))
  return `${part(parts, 'weekday')}, ${part(parts, 'month')} ${part(parts, 'day')} · ${clubTimeLabel(at)}`
}
/** The prototype's atWhen(): "at 9:30 PM" today, otherwise `whenLabel`. */
export function atWhenLabel(at: number, now: number) {
  return clubDayDiff(now, at) === 0 ? `at ${clubTimeLabel(at)}` : whenLabel(at, now)
}

/**
 * The Start toast's suffix when Start released unassigned reserved slots (D-2026-12-03-01):
 * "· N reserved slots released, M filled from the waitlist" (no second part when nobody was filled).
 */
export function reservedReleasedNote(released: number, filled: number) {
  return released > 0
    ? ` · ${released} reserved slot${released === 1 ? '' : 's'} released${filled ? `, ${filled} filled from the waitlist` : ''}`
    : ''
}

/** The Start toast's suffix when Start closed pending join requests (D-2026-11-11-11). */
export function joinRequestsClosedNote(closed: number) {
  return closed > 0 ? ` · ${closed} join request${closed === 1 ? '' : 's'} closed` : ''
}

export const END_AFTER_NOW_ERROR = 'Choose an end time after now.'
export const END_WITHIN_DAY_ERROR = 'Choose an end at most 24 hours after play began.'
export const START_NEEDS_NEW_END = 'Set a new end time after now to start.'

/**
 * Back to preparation (owner, November 25, 2026): why the ⋯ menu item is disabled, or null. Only
 * before any game starts (no match Playing, done or invalid) and only online.
 */
export function backToPreparationBlocker(
  matches: readonly { state: 'waiting' | 'on_court' | 'active' | 'completed' | 'invalid' }[],
  online: boolean,
) {
  if (matches.some((m) => m.state === 'active' || m.state === 'completed' || m.state === 'invalid'))
    return 'Not available once a game has started.'
  if (!online) return 'Needs an internet connection.'
  return null
}

/** The Back to preparation toast: "Back to preparation · levels unlocked · 2 matches removed". */
export function backToPreparationToast(matchesRemoved: number) {
  const removed =
    matchesRemoved > 0
      ? ` · ${matchesRemoved} match${matchesRemoved === 1 ? '' : 'es'} removed`
      : ''
  return `Back to preparation · levels unlocked${removed}`
}

/**
 * T3: starting after the planned end, or on another club day than the planned start, needs a new
 * end first (the prototype's startNeedsEnd(); the same rule as StartSessionSheet's startNeedsNewEnd).
 */
export function startNeedsNewEnd(plannedStartAt: number, plannedEndAt: number, now: number) {
  return now > plannedEndAt || clubDayDiff(plannedStartAt, now) !== 0
}

type EndCourt = Pick<SessionCourt, 'label' | 'startsAt' | 'openUntil' | 'removedAt'>

/**
 * Courts that follow the session end (`openUntil` null) move with it. A court that opens at or
 * after the new end, or has its own booking past it, blocks the change until that court is edited.
 * `courtBase` is the start courts without their own planned start count from.
 */
export function sessionEndCourtConflict(
  courts: EndCourt[],
  endAt: number,
  courtBase: number,
  now: number,
) {
  const live = courts.filter((c) => !c.removedAt)
  const opens = live.find((c) => (c.startsAt ?? courtBase) >= endAt)
  if (opens)
    return `${opens.label} opens ${atWhenLabel(opens.startsAt ?? courtBase, now)}. Pick a later end, or edit that court first.`
  const booked = live.find((c) => c.openUntil != null && c.openUntil > endAt)
  if (booked?.openUntil != null)
    return `${booked.label} is booked until ${whenLabel(booked.openUntil, now)}. Pick a later end, or edit that court first.`
  return null
}

/**
 * Set end time (T2). Live: any time after now, later or earlier, at most 24 hours after the actual
 * start (which never moves). Prepared: the setup window (after the start, at most 24 hours later).
 * Then the court conflicts. Extend 30 / 60 run the same rule on end + minutes.
 */
export function sessionEndError(input: {
  startedAt: number | null
  scheduledStartAt: number
  endAt: number
  now: number
  courts: EndCourt[]
}) {
  const { startedAt, scheduledStartAt, endAt, now } = input
  if (!Number.isFinite(endAt)) return 'Enter a date and time.'
  if (startedAt != null) {
    if (endAt <= now) return END_AFTER_NOW_ERROR
    if (endAt - startedAt > MAX_SESSION_MS) return END_WITHIN_DAY_ERROR
  } else {
    const error = sessionWindowError(scheduledStartAt, endAt)
    if (error) return error
  }
  return sessionEndCourtConflict(input.courts, endAt, startedAt ?? scheduledStartAt, now)
}

/**
 * Start session's new end (T3): required when `startNeedsNewEnd`, then after now and at most 24
 * hours later (play begins now). Null when no new end is needed or the given one is valid.
 */
export function startNewEndError(input: {
  scheduledStartAt: number
  scheduledEndAt: number
  newEndAt: number | null | undefined
  now: number
}) {
  const { newEndAt, now } = input
  if (!startNeedsNewEnd(input.scheduledStartAt, input.scheduledEndAt, now)) return null
  if (newEndAt == null || !Number.isFinite(newEndAt)) return START_NEEDS_NEW_END
  if (newEndAt <= now) return END_AFTER_NOW_ERROR
  if (newEndAt - now > MAX_SESSION_MS) return END_WITHIN_DAY_ERROR
  return null
}

/**
 * Why Start session is refused, or null. With `now` (the command, not the Start bar) it also
 * requires a valid new end for a late or other-day start (T3); the bar leaves it out because
 * Start session's sheet asks for that end.
 */
export function startBlocker(
  session: QueueSession,
  ctx: {
    sessions: QueueSession[]
    roster: SessionPlayer[]
    licenseExpired: boolean
    offline: boolean
    downloaded: boolean
    now?: number
    newEndAt?: number | null
  },
) {
  const active = ctx.sessions.find(
    (s) => s.clubId === session.clubId && s.id !== session.id && s.state === 'active',
  )
  if (active) return `${active.title} is already running. One session at a time.`
  if (ctx.licenseExpired) return 'Your license has ended, so new sessions can’t start.'
  if (ctx.offline) return 'Starting needs an internet connection.'
  const missing = ctx.roster.filter((p) => !p.level).length
  if (missing)
    return `${missing} player${missing === 1 ? ' needs' : 's need'} a level before you can start.`
  return ctx.now === undefined
    ? null
    : startNewEndError({
        scheduledStartAt: session.scheduledStartAt,
        scheduledEndAt: session.scheduledEndAt,
        newEndAt: ctx.newEndAt,
        now: ctx.now,
      })
}
/**
 * Returns the FCFS partition; callers materialize promoted roster snapshots. With reserved slots
 * (D-2026-12-03-01) the reserved count is clamped first to what the kept roster leaves free, then
 * the waitlist fills the ordinary open slots only; the clamped count comes back as `reservedSlots`.
 */
export function rebalanceSlots(
  roster: SessionPlayer[],
  waitlist: SessionWaitlistEntry[],
  capacity: number,
  reservedSlots = 0,
) {
  const ordered = [...roster].sort((a, b) => a.confirmedAt - b.confirmedAt),
    kept = ordered.slice(0, capacity),
    movedOut = ordered.slice(capacity)
  const reserved = clampReservedSlots(capacity, kept.length, reservedSlots)
  const waiting = [...waitlist].sort((a, b) => a.addedAt - b.addedAt),
    movedIn = waiting.slice(0, ordinaryOpenSlots(capacity, kept.length, reserved))
  return {
    kept,
    movedOut,
    movedIn,
    waiting: waiting.slice(movedIn.length),
    reservedSlots: reserved,
  }
}
