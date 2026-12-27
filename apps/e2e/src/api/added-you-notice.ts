import type { AppClient } from './client.ts'
import type { NewPersonInput } from './saved-players.ts'

/** The "added you" notice a registered player gets when a club saves them, for REG-160. */

export type Notification = {
  id: string
  kind: string
  title: string
  body: string
  target: string
  createdAt: string
  readAt: string | null
  pinned: boolean
}

/** The player's own Notifications page. */
export const notificationsOf = async (player: AppClient) =>
  (await player.get<{ notifications: Notification[] }>('/api/me/notifications')).notifications

/**
 * Saved players › Add player › New player, as the given operation: the same `operationId` again is a
 * retry. `sendNew` (saved-players.ts) makes a new operation each time. Any answer comes back.
 */
export const sendNewAs = (queue: AppClient, operationId: string, person: NewPersonInput) =>
  queue.send<{ clubPlayerId: string; name: string }>('POST', '/api/club/players', {
    operationId,
    ...person,
  })
