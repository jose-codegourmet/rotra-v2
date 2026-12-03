import type { Meta, StoryObj } from '@storybook/react-vite'
import { StepImageFrame } from './StepImageFrame'

const meta = {
  title: 'Queue/Tutorials/StepImageFrame',
  component: StepImageFrame,
  decorators: [(Story) => <div className="max-w-[760px]">{Story()}</div>],
  args: { slug: 'add-saved-players', step: 1, alt: 'The Players page with Add player highlighted' },
} satisfies Meta<typeof StepImageFrame>

export default meta
type Story = StoryObj<typeof meta>

/** A published picture: it fills the frame and the border turns solid. */
export const Loaded: Story = {}
/** A picture that does not exist: the dashed placeholder names the file. */
export const Placeholder: Story = { args: { slug: 'missing-tutorial', step: 1 } }
export const LoadedLight: Story = { globals: { theme: 'light' } }
export const PlaceholderLight: Story = { ...Placeholder, globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
export const PlaceholderPhone: Story = { ...Placeholder, globals: { viewport: { value: 'phone' } } }
export const PlaceholderDesktop: Story = {
  ...Placeholder,
  globals: { viewport: { value: 'desktop' } },
}
