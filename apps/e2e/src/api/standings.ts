import type { AppClient } from './client.ts'
import { firstFreeStart, type Window } from './schedule.ts'

/**
 * Reads of the session standings and the period leaderboards for REG-50 to REG-55, and the documented
 * leaderboard order as a check. "Ranking module" is
 * docs/business_logic/product/player-information/modules/ranking/README.md.
 */

/** Top annual, Top quarterly, Top monthly and Top weekly (ranking module, Overall leaderboard). */
export const PERIODS = ['year', 'quarter', 'month', 'week'] as const
export type Period = (typeof PERIODS)[number]
export type WinLoss = { wins: number; losses: number }

export type BoardRow = WinLoss & {
  id: string
  position: number
  fullName: string
  nickname: string | null
}
export type Board = { periodStart: string; rows: BoardRow[] }
export type Boards = Record<Period, Board>
export type OwnStanding = WinLoss & { position: number | null }
export type OwnStandings = Record<Period, OwnStanding>

/** A row of the private result snapshot (GET /api/sessions/{sessionId}/results). */
export type SessionStanding = WinLoss & {
  position: number
  sessionPlayerId: string
  name: string
  games: number
}
export type SessionResults = {
  snapshot: { standings: SessionStanding[] } | null
  publication: { state: string; publishedSlides: string[]; includeOffDay: boolean } | null
}

const PAGE = 50

/** The whole list, page by page (it can run a little over 50 when the 50th place is shared). */
async function readBoard(client: AppClient, path: string, period: Period): Promise<Board> {
  const rows: BoardRow[] = []
  for (;;) {
    const page = await client.get<{ entries: BoardRow[]; total: number; periodStart: string }>(
      `${path}?period=${period}&offset=${rows.length}&limit=${PAGE}`,
    )
    rows.push(...page.entries)
    if (!page.entries.length || rows.length >= page.total)
      return { periodStart: page.periodStart, rows }
  }
}

async function perPeriod<T>(read: (period: Period) => Promise<T>) {
  const [year, quarter, month, week] = await Promise.all([
    read('year'),
    read('quarter'),
    read('month'),
    read('week'),
  ])
  return { year, quarter, month, week }
}

/** The ROTRA leaderboard, or a club's leaderboard, in its four periods. */
export function readBoards(client: AppClient, clubId?: string): Promise<Boards> {
  const path = clubId ? `/api/clubs/${clubId}/leaderboard` : '/api/leaderboard'
  return perPeriod((period) => readBoard(client, path, period))
}

/** The signed-in player's own place, wins and losses; it does not depend on the top 50. */
export function readOwnStandings(client: AppClient): Promise<OwnStandings> {
  return perPeriod(async (period) => {
    const { standing } = await client.get<{ standing: OwnStanding }>(
      `/api/leaderboard/me?period=${period}`,
    )
    return { position: standing.position, wins: standing.wins, losses: standing.losses }
  })
}

export const added = (before: WinLoss, delta: WinLoss): WinLoss => ({
  wins: before.wins + delta.wins,
  losses: before.losses + delta.losses,
})

/** What a list says about each player: place, full name, wins and losses, in list order. */
export const summary = (board: Board) =>
  board.rows.map(({ position, fullName, wins, losses }) => ({ position, fullName, wins, losses }))

/** Each listed player's wins and losses by full name (a visitor gets no player ID of a Private player). */
export function recordsByName(board: Board) {
  const records = new Map<string, WinLoss>()
  for (const { fullName, wins, losses } of board.rows) {
    if (records.has(fullName)) throw new Error(`[e2e] two leaderboard rows are named ${fullName}`)
    records.set(fullName, { wins, losses })
  }
  return records
}

const byName = new Intl.Collator('en-PH', { sensitivity: 'base' })
const shownName = (row: BoardRow) => row.nickname?.trim() || row.fullName
/** Above 0 when `b` has the higher win rate; fractions are compared exactly. */
const winRateGap = (a: WinLoss, b: WinLoss) =>
  b.wins * (a.wins + a.losses) - a.wins * (b.wins + b.losses)

/**
 * The list in the documented order: most wins, then higher win rate; the same wins and win rate share
 * a place, places run without gaps, and the nickname (full name when there is none) orders the rows
 * inside a place (ranking module, Overall leaderboard, "Shared places"; D-2026-11-25-04).
 */
export function inDocumentedOrder(board: Board): Board {
  const rows = [...board.rows].sort(
    (a, b) =>
      b.wins - a.wins || winRateGap(a, b) || byName.compare(shownName(a), shownName(b)) || 0,
  )
  let position = 0
  let last: BoardRow | undefined
  return {
    ...board,
    rows: rows.map((row) => {
      if (!last || last.wins !== row.wins || winRateGap(last, row) !== 0) position += 1
      last = row
      return { ...row, position }
    }),
  }
}

const HOUR = 3_600_000
const MANILA = 8 * HOUR
const DAY = 24 * HOUR

/** The leaderboard period that begins inside the window (Monday, or the 1st, 00:00 Asia/Manila). */
function periodBoundaryIn({ startMs, endMs }: Window) {
  for (
    let midnight = (Math.floor((startMs + MANILA) / DAY) + 1) * DAY - MANILA;
    midnight <= endMs;
    midnight += DAY
  ) {
    const local = new Date(midnight + MANILA)
    if (local.getUTCDay() === 1 || local.getUTCDate() === 1) return midnight
  }
  return null
}

/**
 * The first free planned start whose whole window stays in one week, month, quarter and year, so a
 * read before the matches and one after them are of the same periods.
 */
export function startInsideOnePeriod(busy: Window[], fromMs: number, durationMs: number) {
  let startMs = firstFreeStart(busy, fromMs, durationMs)
  for (;;) {
    const boundary = periodBoundaryIn({ startMs, endMs: startMs + durationMs })
    if (boundary === null) return startMs
    startMs = firstFreeStart(busy, boundary, durationMs)
  }
}
