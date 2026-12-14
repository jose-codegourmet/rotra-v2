import type { MatchLineupFixture } from '@rotra/data/fixtures/match-lineups'
import { matchLineupFixtures } from '@rotra/data/fixtures/match-lineups'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import { SuggestedMatchSheet, type SuggestedMatchSheetProps } from './SuggestedMatchSheet'

const propsFor = (l: MatchLineupFixture): SuggestedMatchSheetProps => ({
  open: true,
  onOpenChange: fn(),
  lineup: { format: l.format, teamA: l.teamA, teamB: l.teamB },
  sessionMode: l.sessionMode,
  minimumGames: l.minimumGames,
  onSelectPlayer: fn(),
  onSwap: fn(),
  onGenerateAgain: fn(),
  onClear: fn(),
  onPickEmpty: fn(),
  onReplace: fn(),
  onBack: fn(),
  onAdd: fn(),
})

const meta = {
  title: 'Queue/SuggestedMatchSheet',
  component: SuggestedMatchSheet,
  args: propsFor(matchLineupFixtures.belowMinimum),
} satisfies Meta<typeof SuggestedMatchSheet>

export default meta
type Story = StoryObj<typeof meta>

export const AllBelowMinimum: Story = {}
export const SomeBelowMinimum: Story = { args: propsFor(matchLineupFixtures.someBelow) }
export const EveryoneMetMinimum: Story = { args: propsFor(matchLineupFixtures.everyoneMet) }
export const Singles: Story = { args: propsFor(matchLineupFixtures.singles) }
export const LongNames: Story = { args: propsFor(matchLineupFixtures.longNames) }
export const NoLineup: Story = {
  args: { lineup: null, reason: matchLineupFixtures.noLineupReason },
}
export const BothFormatsOff: Story = {
  args: { lineup: null, reason: matchLineupFixtures.bothFormatsOff },
}
function GenerateAgainDemo(args: SuggestedMatchSheetProps) {
  const [key, setKey] = useState(0)
  const { lineup } = args
  return (
    <SuggestedMatchSheet
      {...args}
      dealKey={key}
      lineup={key % 2 && lineup ? { ...lineup, teamA: [...lineup.teamA].reverse() } : lineup}
      onGenerateAgain={() => setKey((k) => k + 1)}
    />
  )
}

/** After Generate again: a new dealKey deals the faces back in (press Generate again to see it). */
export const AfterGenerateAgain: Story = {
  args: propsFor(matchLineupFixtures.everyoneMet),
  render: (args) => <GenerateAgainDemo {...args} />,
}

// Clear keeps the format and empties every spot: "+ Choose player", no win chance chips, no Why this
// lineup card, Add to queue disabled.
const cleared = (l: MatchLineupFixture): SuggestedMatchSheetProps => ({
  ...propsFor(l),
  lineup: { format: l.format, teamA: l.teamA.map(() => null), teamB: l.teamB.map(() => null) },
  winChance: { a: 39, b: 61, favored: 'B', strong: false } as const,
})

/** After Clear: every spot is empty, Clear is disabled and Add to queue waits for a full lineup. */
export const Cleared: Story = { args: cleared(matchLineupFixtures.someBelow) }
export const ClearedSingles: Story = { args: cleared(matchLineupFixtures.singles) }
export const ClearedLight: Story = {
  args: cleared(matchLineupFixtures.someBelow),
  globals: { theme: 'light' },
}

/** Some spots chosen again after Clear: the rest still read "+ Choose player". */
export const PartlyFilled: Story = {
  args: {
    ...cleared(matchLineupFixtures.someBelow),
    lineup: {
      format: matchLineupFixtures.someBelow.format,
      teamA: [matchLineupFixtures.someBelow.teamA[0] ?? null, null],
      teamB: [null, matchLineupFixtures.someBelow.teamB[1] ?? null],
    },
  },
}
export const PartlyFilledPhone: Story = {
  args: PartlyFilled.args,
  globals: { viewport: { value: 'phone' } },
}
export const Pending: Story = { args: { isPending: true } }
export const Phone: Story = {
  args: propsFor(matchLineupFixtures.someBelow),
  globals: { viewport: { value: 'phone' } },
}
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
export const PhoneLight: Story = {
  args: propsFor(matchLineupFixtures.someBelow),
  globals: { viewport: { value: 'phone' }, theme: 'light' },
}
export const DesktopLight: Story = { globals: { viewport: { value: 'desktop' }, theme: 'light' } }

// Name stacks on the player cards (D-2026-11-26-09): club nickname, nickname, full name, then "N/M games".
const withStacks = (): SuggestedMatchSheetProps => {
  const fixture = matchLineupFixtures.someBelow
  const base = propsFor(fixture)
  const stack = (p: MatchLineupFixture['teamA'][number], i: number) =>
    i % 3 === 0
      ? { ...p, name: 'Miguel Santos', nickname: 'Migs', clubNickname: 'Kuya Migs' }
      : i % 3 === 1
        ? { ...p, name: 'Paulo Garcia', nickname: 'Pau', clubNickname: null }
        : { ...p, name: 'Ysa Fernandez', nickname: null, clubNickname: null }
  return {
    ...base,
    lineup: {
      format: fixture.format,
      teamA: fixture.teamA.map(stack),
      teamB: fixture.teamB.map(stack),
    },
  }
}
export const NameStacks: Story = { args: withStacks() }
export const NameStacksLight: Story = { args: withStacks(), globals: { theme: 'light' } }

/** A chip beside each team label; tapping it opens WinChanceDialog. */
export const WithWinChance: Story = {
  args: {
    winChance: { a: 39, b: 61, favored: 'B', strong: false } as const,
    onOpenWinChance: fn(),
  },
}
