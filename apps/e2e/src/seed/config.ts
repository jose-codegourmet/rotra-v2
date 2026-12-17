/**
 * Seed identities. Obviously fake, local-only values: `.test` is a reserved TLD and club logins use
 * the app's own `clubs.rotra.invalid` domain. The password below is a fixed test value for the
 * throwaway local Postgres only; it is never used anywhere else.
 */
export const TEST_PASSWORD = 'rotra-e2e-local-Passw0rd'

export const ADMIN = { email: 'e2e-admin@rotra.test', displayName: 'E2E Admin' }

export const CLUB = {
  name: 'E2E Shuttle Club',
  username: 'e2e-club',
  cityCode: 'PH-CEB',
  foundingAddress: '1 Test Street, Cebu City',
  monthlyMinor: 150_000,
  yearlyMinor: 1_500_000,
}

export const PLAYER_COUNT = 12

/**
 * Two more clubs, for the scenarios that run several clubs' sessions at once (REG-36, REG-37). Each
 * gets its own license and a few registered players; guests fill the rest of a roster.
 */
export const EXTRA_CLUBS = [
  { name: 'E2E Smash Club', username: 'e2e-club-2' },
  { name: 'E2E Rally Club', username: 'e2e-club-3' },
]
export const EXTRA_CLUB_PLAYER_COUNT = 4

const pad = (n: number) => String(n).padStart(2, '0')
export const playerEmail = (n: number) => `e2e-player-${pad(n)}@rotra.test`
/** Philippine mobile format the schema accepts; 0917 000 00NN is not a real subscriber here. */
export const playerPhone = (n: number) => `091700000${pad(n)}`
export const playerName = (n: number) => `E2E Player ${pad(n)}`

/** Player `n` of extra club `club` (1-based): their own emails, phones and names. */
export const extraPlayerEmail = (club: number, n: number) =>
  `e2e-club-${club + 1}-player-${pad(n)}@rotra.test`
export const extraPlayerPhone = (club: number, n: number) => `091700000${pad(club * 20 + n)}`
export const extraPlayerName = (club: number, n: number) => `E2E C${club + 1} Player ${pad(n)}`
