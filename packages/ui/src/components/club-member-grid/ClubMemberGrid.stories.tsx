import { clubPlayers } from '@rotra/data/fixtures/players'
import { levelLabel } from '@rotra/ui/level-pill'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { type ClubMemberCell, ClubMemberGrid } from './ClubMemberGrid'

const mask = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0]}***`)
    .join(' ')
const named: ClubMemberCell[] = clubPlayers.slice(0, 12).map((p, i) => ({
  key: p.id,
  name: i === 3 ? mask(p.fullName) : p.fullName,
  caption: i === 0 ? 'You' : levelLabel(p.playingLevel),
  openable: i !== 3,
}))
/** A visitor: every third member is Private, so masked without a button; the rest are Public. */
const visitor: ClubMemberCell[] = named.map((m, i) => ({
  ...m,
  name: i % 3 === 0 ? mask(clubPlayers[i]?.fullName ?? '') : (clubPlayers[i]?.fullName ?? ''),
  caption: levelLabel(clubPlayers[i]?.playingLevel ?? null),
  openable: i % 3 !== 0,
}))

const meta = {
  title: 'Player/ClubMemberGrid',
  component: ClubMemberGrid,
  args: {
    members: named,
    totalCount: 23,
    showMaskedHint: false,
    onShowMore: fn(),
    seeAllHref: '#',
    onOpen: fn(),
  },
} satisfies Meta<typeof ClubMemberGrid>
export default meta
type Story = StoryObj<typeof meta>
/** Signed in: names, You on the own cell; the fourth member is always-private (masked, no button). */
export const SignedIn: Story = {}
export const SignedOut: Story = { args: { members: visitor, showMaskedHint: true } }
/** Signed out with only Public members: no hint. */
export const SignedOutAllPublic: Story = {
  args: { members: visitor.filter((m) => m.openable) },
}
export const AllShown: Story = { args: { members: named.slice(0, 5), totalCount: 5 } }
export const Empty: Story = { args: { members: [], totalCount: 0 } }
export const SignedInLight: Story = { globals: { theme: 'light' } }
export const SignedOutLight: Story = { ...SignedOut, globals: { theme: 'light' } }
export const EmptyLight: Story = { ...Empty, globals: { theme: 'light' } }
