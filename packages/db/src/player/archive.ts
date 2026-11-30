import 'server-only'
import type { Prisma } from '../generated/prisma/client'

/**
 * Admin Archive (player management): a `club_players` row whose identity is not archived. The
 * identity is the registered or allocated player when the row is linked, else the open shared
 * entry, else the club-only record itself. Club pickers and Saved players use it; history reads
 * don't (archive keeps history).
 */
export const clubPlayerNotArchived = {
  archivedAt: null,
  OR: [
    { playerId: { not: null }, player: { archivedAt: null } },
    { playerId: null, sharedEntryId: null },
    { playerId: null, sharedEntry: { archivedAt: null } },
  ],
} satisfies Prisma.ClubPlayerWhereInput

/** The words a club sees when it tries to add or find an archived identity (as in mock mode). */
export const PLAYER_NOT_AVAILABLE = 'Player not available.'
