import type { AppClient } from './client.ts'
import type { Edit } from './saved-player-edits.ts'
import { sendEdit } from './saved-player-edits.ts'
import { sendNew } from './saved-players.ts'

/** Edit details of a saved player who has a name only, for REG-162. */

/** Add player › New player with a name and nothing else: a guest. */
export async function addNameOnly(queue: AppClient, name: string) {
  const reply = await sendNew(queue, { name })
  if (reply.status !== 201)
    throw new Error(
      `[e2e] ${name} was not saved: ${reply.status} ${JSON.stringify(reply.body)} [request ${reply.requestId}]`,
    )
  return reply.body.clubPlayerId
}

/** Edit details › Save changes: the name as it is, and the email typed. Any answer comes back. */
export const sendEmail = (
  queue: AppClient,
  clubPlayerId: string,
  fullName: string,
  email: string,
) =>
  sendEdit(queue, clubPlayerId, {
    fullName,
    nickname: '',
    level: 'intermediate_mid',
    email,
  } satisfies Edit)
