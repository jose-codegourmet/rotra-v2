import type { Meta, StoryObj } from '@storybook/react-vite'
import { TutorialHeader } from './TutorialHeader'

const meta = {
  title: 'Queue/Tutorials/TutorialHeader',
  component: TutorialHeader,
  decorators: [(Story) => <div className="max-w-[760px]">{Story()}</div>],
  args: {
    title: 'Adding players to your club',
    stepCount: 5,
    groupTitle: 'Players and your club',
    summary: 'Save the people who play with your club so you can add them to any session.',
    onBack: () => undefined,
  },
} satisfies Meta<typeof TutorialHeader>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const OneStep: Story = { args: { stepCount: 1 } }
export const NoSummary: Story = { args: { summary: undefined } }
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
