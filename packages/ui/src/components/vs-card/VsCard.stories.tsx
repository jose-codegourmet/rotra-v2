import {
  GAB_PLAYER_ID,
  JOSE_PLAYER_ID,
  players,
  storyIdentityPlayers,
} from '@rotra/data/fixtures/players'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useId, useState } from 'react'
import { VsCard, type VsCardProps } from './VsCard'

const jose = players.find((player) => player.id === JOSE_PLAYER_ID)
if (!jose) throw new Error('Missing the signed-in player fixture.')
const guestId = storyIdentityPlayers.guest.id
const maskedPlayerId = 'jasper'
const left: VsCardProps['left'] = [
  {
    id: JOSE_PLAYER_ID,
    name: jose.fullName,
    picture: null,
    skillGroup: 'intermediate',
    guest: false,
  },
  { id: guestId, name: 'A***', picture: null, skillGroup: null, guest: true },
]
const right: VsCardProps['right'] = [
  { id: GAB_PLAYER_ID, name: 'Gab Torres', picture: null, skillGroup: 'advanced', guest: false },
  {
    id: maskedPlayerId,
    name: 'J*** R***',
    picture: null,
    skillGroup: null,
    guest: false,
  },
]

function InteractiveVsCard(args: VsCardProps) {
  const id = useId()
  const [picked, setPicked] = useState(() => args.picked.map((key) => `${id}-${key}`))
  const withId = (player: VsCardProps['left'][number]) => ({
    ...player,
    id: `${id}-${player.id}`,
  })
  return (
    <div className="mx-auto max-w-[365px]">
      <VsCard
        {...args}
        left={args.left.map(withId)}
        right={args.right.map(withId)}
        picked={picked}
        onPickPlayer={(playerId) =>
          setPicked((current) =>
            current.includes(playerId) ? current.filter((key) => key !== playerId) : [playerId],
          )
        }
        onPickTeam={(team) =>
          setPicked((current) => (team.every((key) => current.includes(key)) ? [] : team))
        }
      />
    </div>
  )
}

const meta = {
  title: 'Player/VsCard',
  component: VsCard,
  render: (args) => <InteractiveVsCard {...args} />,
  args: {
    format: 'doubles',
    score: '18–21',
    left,
    right,
    winner: 'right',
    picked: [],
    onPickPlayer: () => {},
    onPickTeam: () => {},
  },
} satisfies Meta<typeof VsCard>

export default meta
type Story = StoryObj<typeof meta>

export const NothingPicked: Story = { globals: { theme: 'dark' } }
export const NothingPickedLight: Story = { globals: { theme: 'light' } }
export const PlayerPicked: Story = { args: { picked: [JOSE_PLAYER_ID] } }
export const TeamPicked: Story = { args: { picked: right.map((player) => player.id) } }
export const GuestPicked: Story = { args: { picked: [guestId] } }
export const MaskedPlayerPicked: Story = { args: { picked: [maskedPlayerId] } }
export const You: Story = {
  args: {
    left: left.map((player) =>
      player.id === JOSE_PLAYER_ID ? { ...player, name: 'You' } : player,
    ),
    picked: [JOSE_PLAYER_ID],
  },
}
export const NotCountedWithNoScore: Story = { args: { score: null, winner: null } }
export const ThreePlayerTeam: Story = {
  args: {
    format: 'fun_3v3',
    left: [
      ...left,
      { id: 'dalton', name: 'Dalton', picture: null, skillGroup: 'beginner', guest: false },
    ],
    right: [
      ...right,
      { id: 'visitor', name: 'M*** T***', picture: null, skillGroup: null, guest: true },
    ],
  },
}

export const PlayerPickedLight: Story = { ...PlayerPicked, globals: { theme: 'light' } }
export const TeamPickedLight: Story = { ...TeamPicked, globals: { theme: 'light' } }
export const GuestPickedLight: Story = { ...GuestPicked, globals: { theme: 'light' } }
export const MaskedPlayerPickedLight: Story = { ...MaskedPlayerPicked, globals: { theme: 'light' } }
export const YouLight: Story = { ...You, globals: { theme: 'light' } }

/**
 * Win chance (D-2026-11-27-03): each team's percent beside Won / Lost; the Favored team (65% or
 * more) takes the accent. The chips open the Win chance dialog.
 */
export const WinChance: Story = {
  args: {
    winChance: { chance: { a: 27, b: 73, favored: 'B', strong: true }, onOpen: () => {} },
  },
  globals: { theme: 'dark' },
}
export const WinChanceLight: Story = { ...WinChance, globals: { theme: 'light' } }
export const WinChanceEven: Story = {
  args: {
    winChance: { chance: { a: 48, b: 52, favored: null, strong: false }, onOpen: () => {} },
  },
  globals: { theme: 'dark' },
}
export const WinChanceSingles: Story = {
  args: {
    format: 'singles',
    left: left.slice(0, 1),
    right: right.slice(0, 1),
    winChance: { chance: { a: 39, b: 61, favored: 'B', strong: false }, onOpen: () => {} },
  },
  globals: { theme: 'dark' },
}
export const WinChanceSinglesLight: Story = { ...WinChanceSingles, globals: { theme: 'light' } }

/** An Always private player other than the viewer is in the game: "Hidden" on both teams. */
export const WinChanceHidden: Story = {
  args: { winChance: { chance: null, onOpen: () => {} } },
  globals: { theme: 'dark' },
}
export const WinChanceHiddenLight: Story = { ...WinChanceHidden, globals: { theme: 'light' } }
export const WinChanceHiddenPhone: Story = {
  ...WinChanceHidden,
  globals: { theme: 'dark', viewport: { value: 'phone' } },
}
