import { leaderboardEntries } from '@rotra/data/fixtures/leaderboard-players'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { PodiumShareCard, type PodiumSharePlayer } from './PodiumShareCard'

const RECORDS = [
  { position: 1, wins: 5, losses: 1 },
  { position: 2, wins: 4, losses: 2 },
  { position: 3, wins: 3, losses: 2 },
  { position: 4, wins: 2, losses: 3 },
]
const players: PodiumSharePlayer[] = leaderboardEntries.slice(0, 4).map((entry, i) => {
  const record = RECORDS[i] ?? { position: 4, wins: 0, losses: 1 }
  return {
    ...record,
    name: entry.fullName,
    pictureUrl: entry.pictureUrl,
    games: record.wins + record.losses,
  }
})

const meta = {
  title: 'Player/PodiumShareCard',
  component: PodiumShareCard,
  args: {
    players,
    sessionTitle: 'Sunday Night Queue',
    dateLabel: 'Sun, Nov 8',
    clubName: 'Lahug Smash Club',
    link: 'https://players.rotra.example/s/sunday-night?tab=leaderboard',
    webShare: false,
    onCopy: () => {},
  },
  globals: { theme: 'dark' },
} satisfies Meta<typeof PodiumShareCard>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { theme: 'dark', viewport: { value: 'phone' } } }

const shared = players.map((player) => ({ ...player, position: 1, wins: 4, losses: 1, games: 5 }))
/** Four players hold 1st, so the player row shows and nobody holds 2nd or 3rd. */
export const SharedPlace: Story = { args: { players: shared } }
export const SharedPlaceLight: Story = {
  args: { players: shared },
  globals: { theme: 'light' },
}

export const EmptyPlaces: Story = { args: { players: players.slice(0, 1) } }

export const NoPhoto: Story = {
  args: { players: players.map((player) => ({ ...player, pictureUrl: null })) },
}

export const LongNames: Story = {
  args: {
    players: shared.map((player) => ({
      ...player,
      name: `${player.name} de los Santos Villanueva`,
      nickname: 'The Wall',
    })),
    sessionTitle: 'A long Sunday night badminton session title at the club',
  },
}
