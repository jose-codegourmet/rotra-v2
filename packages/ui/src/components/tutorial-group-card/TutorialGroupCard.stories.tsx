import type { Meta, StoryObj } from '@storybook/react-vite'
import { TutorialGroupCard } from './TutorialGroupCard'

const meta = {
  title: 'Queue/Tutorials/TutorialGroupCard',
  component: TutorialGroupCard,
  decorators: [(Story) => <div className="max-w-[520px]">{Story()}</div>],
  args: {
    title: 'Players and your club',
    description: 'Saved players, guests, unclaimed and registered players, profiles.',
    rows: [
      {
        slug: 'add-saved-players',
        title: 'Adding players to your club',
        stepCount: 5,
        hasFaq: false,
        status: 'published',
      },
      {
        slug: 'player-kinds',
        title: 'Guest, unclaimed and registered: the difference',
        stepCount: 4,
        hasFaq: true,
        status: 'published',
      },
    ],
    onOpen: () => undefined,
  },
} satisfies Meta<typeof TutorialGroupCard>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const WithFaqChip: Story = {
  args: {
    rows: [
      {
        slug: 'player-kinds',
        title: 'Guest, unclaimed and registered: the difference',
        stepCount: 4,
        hasFaq: true,
        status: 'published',
      },
    ],
  },
}
export const OneStep: Story = {
  args: {
    rows: [
      {
        slug: 'one',
        title: 'A one-step tutorial',
        stepCount: 1,
        hasFaq: false,
        status: 'published',
      },
    ],
  },
}
export const StepsComing: Story = {
  args: {
    rows: [
      {
        slug: 'a',
        title: 'Setting up a session',
        stepCount: 0,
        hasFaq: false,
        status: 'published',
      },
      { slug: 'b', title: 'Managing the roster', stepCount: 0, hasFaq: false, status: 'published' },
    ],
  },
}
export const ComingSoon: Story = {
  args: {
    rows: [
      { slug: 'a', title: 'Reserving slots', stepCount: 0, hasFaq: false, status: 'stub' },
      { slug: 'b', title: 'Running a session', stepCount: 3, hasFaq: true, status: 'published' },
    ],
  },
}
/** A group with no tutorials: one muted line in place of the list. */
export const Empty: Story = { args: { rows: [] } }
/** Every row is a stub: each reads "Coming soon" and is disabled. */
export const AllStubs: Story = {
  args: {
    rows: [
      { slug: 'a', title: 'Reserving slots', stepCount: 0, hasFaq: false, status: 'stub' },
      { slug: 'b', title: 'Running a session', stepCount: 0, hasFaq: false, status: 'stub' },
    ],
  },
}
export const EmptyLight: Story = { ...Empty, globals: { theme: 'light' } }
export const AllStubsLight: Story = { ...AllStubs, globals: { theme: 'light' } }
export const EmptyPhone: Story = { ...Empty, globals: { viewport: { value: 'phone' } } }
export const EmptyDesktop: Story = { ...Empty, globals: { viewport: { value: 'desktop' } } }
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
