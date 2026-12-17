import type { Meta, StoryObj } from '@storybook/react-vite'
import { NextTutorialLink } from './NextTutorialLink'

const meta = {
  title: 'Queue/Tutorials/NextTutorialLink',
  component: NextTutorialLink,
  decorators: [(Story) => <div className="max-w-[760px]">{Story()}</div>],
  args: { title: 'Guest, unclaimed and registered: the difference', onOpen: () => undefined },
} satisfies Meta<typeof NextTutorialLink>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
