import type { ClubPlayer, SavedPlayerStats } from './clubPlayer.types'

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000

/** Monday 00:00 Asia/Manila as an instant, independent of the runtime's timezone. */
export function savedPlayerWeekStart(now: number): number {
  // Asia/Manila is UTC+08:00 with no daylight-saving changes in the supported modern dates.
  const local = new Date(now + MANILA_OFFSET_MS)
  const daysSinceMonday = (local.getUTCDay() + 6) % 7
  return (
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysSinceMonday) -
    MANILA_OFFSET_MS
  )
}

/** Added this week (Monday 00:00 Asia/Manila up to now): the New players this week count and the Added "This week" filter. */
export function addedThisWeek(addedAt: number | undefined, now: number): boolean {
  return (
    addedAt !== undefined &&
    Number.isFinite(addedAt) &&
    addedAt >= savedPlayerWeekStart(now) &&
    addedAt <= now
  )
}

/** Count saved records, not names or session appearances. Filters never enter this calculation. */
export function deriveSavedPlayerStats(
  players: readonly Omit<ClubPlayer, 'picture'>[],
  clubId: string,
  now: number,
): SavedPlayerStats {
  const stats: SavedPlayerStats = {
    totalPlayers: 0,
    totalRegistered: 0,
    totalBeginners: 0,
    totalIntermediates: 0,
    totalAdvanced: 0,
    newPlayersThisWeek: 0,
  }
  for (const player of players) {
    if (player.clubId !== clubId) continue
    stats.totalPlayers++
    if (player.identity === 'registered') stats.totalRegistered++
    if (player.playingLevel?.startsWith('beginner_')) stats.totalBeginners++
    if (player.playingLevel?.startsWith('intermediate_')) stats.totalIntermediates++
    if (player.playingLevel?.startsWith('advanced_')) stats.totalAdvanced++
    if (addedThisWeek(player.addedAt, now)) stats.newPlayersThisWeek++
  }
  return stats
}
