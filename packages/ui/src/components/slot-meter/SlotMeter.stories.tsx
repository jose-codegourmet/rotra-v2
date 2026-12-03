import { admissionCapacityFixture as admission } from '@rotra/data/fixtures/session-waitlist'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { SlotMeter } from './SlotMeter'

const meta = {
  title: 'Queue/SlotMeter',
  component: SlotMeter,
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
  args: { rosterCount: 14, capacity: 24 },
} satisfies Meta<typeof SlotMeter>

export default meta
type Story = StoryObj<typeof meta>

export const Ok: Story = {}
export const Near: Story = { args: { rosterCount: 22 } }
export const Full: Story = { args: { rosterCount: 8, capacity: 8 } }
export const Over: Story = { args: { rosterCount: 10, capacity: 8, waitlistCount: 1 } }
export const WithWaitlist: Story = { args: { waitlistCount: 3 } }

export const ActiveFull: Story = {
  args: { live: true, rosterCount: admission.full, capacity: admission.capacity },
}
export const ActiveOverPlan: Story = {
  args: { live: true, rosterCount: admission.over, capacity: admission.capacity },
}

const mix = { beginner: 4, intermediate: 6, advanced: 3, unrated: 1 }

export const WithSkillMix: Story = { args: { skillCounts: mix } }
export const SkillMixFull: Story = {
  args: {
    rosterCount: 24,
    capacity: 24,
    skillCounts: { beginner: 8, intermediate: 9, advanced: 6, unrated: 1 },
  },
}
export const SkillMixOverBudget: Story = {
  args: {
    rosterCount: 10,
    capacity: 8,
    waitlistCount: 1,
    skillCounts: { beginner: 3, intermediate: 4, advanced: 3 },
  },
}
export const SkillMixLevelActive: Story = {
  args: { skillCounts: mix, activeLevel: 'intermediate', onLevelPress: () => {} },
}
export const SkillMixOneOpenSlot: Story = {
  args: {
    rosterCount: 23,
    capacity: 24,
    skillCounts: { beginner: 8, intermediate: 9, advanced: 6 },
  },
}

// #735: the roster summary at 23/24, 24/24 and 25/24 with expected games (both themes).
const summaryMix = { beginner: 8, intermediate: 9, advanced: 6 }
export const SummaryOneOpen: Story = {
  args: {
    rosterCount: 23,
    capacity: 24,
    skillCounts: summaryMix,
    expectedGames: { low: 4, high: 5 },
  },
}
export const SummaryFull: Story = {
  args: {
    rosterCount: 24,
    capacity: 24,
    skillCounts: { ...summaryMix, unrated: 1 },
    expectedGames: { low: 4, high: 5 },
  },
}
export const SummaryOverCapacity: Story = {
  args: {
    rosterCount: 25,
    capacity: 24,
    waitlistCount: 2,
    skillCounts: { ...summaryMix, unrated: 2 },
    expectedGames: { low: 3, high: 5 },
  },
}
export const SummaryOverCapacityLive: Story = {
  args: { ...SummaryOverCapacity.args, live: true },
}
// D-2026-12-03-01 (#1216): reserved slots in the summary. 14/24 with 4 reserved: "6 left before
// the waitlist", the grey remainder reads "6 open slots · 4 reserved"; 20/24 with 4 reserved reads
// "0 left before the waitlist", never Full.
export const SummaryReserved: Story = {
  args: {
    rosterCount: 14,
    capacity: 24,
    reservedSlots: 4,
    skillCounts: { beginner: 6, intermediate: 5, advanced: 3 },
    expectedGames: { low: 5, high: 7 },
  },
}
export const SummaryReservedOrdinaryFull: Story = {
  args: {
    rosterCount: 20,
    capacity: 24,
    reservedSlots: 4,
    waitlistCount: 2,
    skillCounts: { beginner: 7, intermediate: 8, advanced: 5 },
    expectedGames: { low: 4, high: 6 },
  },
}
export const SummaryReservedLight: Story = { ...SummaryReserved, globals: { theme: 'light' } }
export const SummaryReservedOrdinaryFullLight: Story = {
  ...SummaryReservedOrdinaryFull,
  globals: { theme: 'light' },
}
export const SummaryOneOpenLight: Story = { ...SummaryOneOpen, globals: { theme: 'light' } }
export const SummaryFullLight: Story = { ...SummaryFull, globals: { theme: 'light' } }
export const SummaryOverCapacityLight: Story = {
  ...SummaryOverCapacity,
  globals: { theme: 'light' },
}
