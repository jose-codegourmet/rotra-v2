import type { ApiReply, AppClient } from './client.ts'

/** Admin › Players › Archive, and what a Player lookup answer is compared by, for REG-156. */

export type ArchiveResult = { id: string; name: string; success: boolean; error?: string }

/** Archives one person: a player's id, or an unclaimed person's id as Player lookup gives it. */
export const sendArchive = (admin: AppClient, id: string) =>
  admin.send<{ results: ArchiveResult[] }>('PATCH', '/api/players/archive', {
    ids: [id],
    action: 'archive',
    reason: 'e2e: archived for Player lookup',
  })

/** All that a club can tell two answers apart by; the request id is always its own. */
export const answerOf = ({ status, body }: ApiReply<object>) => ({
  status,
  keys: Object.keys(body).sort(),
  body,
})
