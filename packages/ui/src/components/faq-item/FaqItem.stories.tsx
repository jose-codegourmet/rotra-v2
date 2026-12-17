import type { Meta, StoryObj } from '@storybook/react-vite'
import { FaqItem } from './FaqItem'

const meta = {
  title: 'Queue/Tutorials/FaqItem',
  component: FaqItem,
  decorators: [(Story) => <div className="max-w-[760px]">{Story()}</div>],
  args: {
    question: 'Main Queue or Generate matches: which one do I use?',
    answer: 'Answer coming.',
    tutorialTitle: 'Main Queue vs Generate matches',
    onOpenTutorial: () => undefined,
  },
} satisfies Meta<typeof FaqItem>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const LongQuestion: Story = {
  args: {
    question: 'Why does ROTRA keep unclaimed players and set up accounts for them?',
    tutorialTitle: 'Inviting players to claim their ROTRA profile',
  },
}
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
