import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ACCOUNTS_FILE, STATE_DIR } from './stack.ts'

/** What the seed created; written to the gitignored `.e2e/accounts.json`. */
export type SeededAccounts = {
  admin: { email: string; password: string; adminId: string }
  club: { clubId: string; name: string; username: string; password: string; inviteCode: string }
  players: SeededPlayer[]
  /** The clubs after the first, each with its own registered players (REG-36, REG-37). */
  extraClubs: (SeededAccounts['club'] & { players: SeededPlayer[] })[]
}

export type SeededPlayer = {
  n: number
  email: string
  password: string
  phone: string
  fullName: string
  playerId: string
}

export const hasAccounts = () => existsSync(ACCOUNTS_FILE)

export function writeAccounts(accounts: SeededAccounts) {
  mkdirSync(STATE_DIR, { recursive: true })
  writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), { mode: 0o600 })
}

export function readAccounts(): SeededAccounts {
  if (!hasAccounts()) throw new Error(`[e2e] ${ACCOUNTS_FILE} is missing; the seed has not run.`)
  return JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf8')) as SeededAccounts
}

/** Club `index`'s account: 0 is the first club, 1 and up are the extra clubs. */
export function clubAccount(index = 0) {
  const accounts = readAccounts()
  const club = index === 0 ? accounts.club : accounts.extraClubs?.[index - 1]
  if (!club)
    throw new Error(
      `[e2e] No seeded club ${index + 1}; run \`make e2e\` so the database is reseeded.`,
    )
  return club
}

/** Every seeded player's id, across all clubs. */
export function seededPlayerIds() {
  const accounts = readAccounts()
  return new Set(
    [...accounts.players, ...(accounts.extraClubs ?? []).flatMap((club) => club.players)].map(
      (player) => player.playerId,
    ),
  )
}
