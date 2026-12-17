import { resolveAccountId } from '../device/deviceIndex'
import type { SyncChange } from '../sync/sync.types'
import type { StoredCommand } from './outbox.types'
import { readOutbox } from './outboxStore'

/**
 * In-memory view of the outbox for this tab: the commands as last read from IndexedDB, whether a
 * replay is running, and what the last replay reported. Storage stays the truth; every change goes
 * there first and refreshes this view afterwards. Subscribers (the sync queries) are told on change.
 */

let commands: StoredCommand[] = []
let loadedFor: string | null = null
let loading: Promise<void> | null = null
let replaying = false
let problem: 'retry' | undefined
/** Commands this tab replayed successfully, newest first (Q-SYNC's Synced from this device). */
const synced: SyncChange[] = []
let lastReplayAt: number | null = null
const listeners = new Set<() => void>()

export function subscribeOutbox(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const notify = () => {
  for (const listener of listeners) listener()
}

const viewOf = () => JSON.stringify([loadedFor, commands])

/**
 * Re-reads the account's outbox; unreadable storage keeps the last view rather than inventing one.
 * Subscribers are told only when the view changed: they invalidate the sync queries, which read the
 * outbox again, so an unconditional notify was a refetch loop whenever no account resolved (it hit
 * the pooler's connection limit with hundreds of /sync requests a second, December 13, 2026).
 */
export async function refreshOutbox(): Promise<StoredCommand[]> {
  const before = viewOf()
  const accountId = await resolveAccountId()
  if (!accountId) {
    commands = []
    loadedFor = null
  } else
    try {
      commands = await readOutbox(accountId)
      loadedFor = accountId
    } catch (error) {
      console.warn('[rotra] outbox not read', error)
    }
  if (viewOf() !== before) notify()
  return commands
}

/**
 * Loads the outbox once per account. With no account known the cached promise is dropped, so a later
 * read picks the account up (a GET /api/auth/session); that read stays silent, so it cannot loop.
 */
export function ensureOutboxLoaded() {
  if (!loading)
    loading = refreshOutbox()
      .then(() => undefined)
      .finally(() => {
        if (loadedFor === null) loading = null
      })
  return loading
}

/** The account whose outbox this view holds, or null when none is loaded. */
export const outboxLoadedFor = () => loadedFor

/** Sign-in or sign-out: the view forgets the previous account. Tells subscribers only on a change. */
export function resetOutbox() {
  const changed = commands.length > 0 || loadedFor !== null
  commands = []
  loadedFor = null
  loading = null
  if (changed) notify()
}

/** Forces a fresh read for the account now known (after sign-in). */
export function reloadOutbox() {
  loading = null
  return ensureOutboxLoaded()
}

export const outboxCommands = () => commands
export const pendingCount = () => commands.length
export const pendingFor = (sessionId: string) => commands.filter((c) => c.sessionId === sessionId)
export const hasPending = (sessionId: string) => commands.some((c) => c.sessionId === sessionId)
export const conflicts = () => commands.filter((c) => c.conflict)
export const isReplaying = () => replaying
export const replayProblem = () => problem
export const syncedChanges = () => synced
export const lastReplayedAt = () => lastReplayAt

export function setReplaying(on: boolean) {
  replaying = on
  notify()
}
export function setProblem(next: 'retry' | undefined) {
  problem = next
  notify()
}
export function noteSynced(change: SyncChange) {
  synced.unshift(change)
  synced.splice(50)
  lastReplayAt = change.syncedAt
}

/** Whether a GET of this path should keep answering from the device copy: its session has unsent changes. */
export async function pathHasPendingWork(sessionId: string | null) {
  await ensureOutboxLoaded()
  if (!commands.length) return false
  return sessionId === null ? true : hasPending(sessionId)
}
