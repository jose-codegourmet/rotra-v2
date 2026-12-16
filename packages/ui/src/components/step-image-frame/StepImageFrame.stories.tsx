import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { StepImageFrame } from './StepImageFrame'

const meta = {
  title: 'Queue/Tutorials/StepImageFrame',
  component: StepImageFrame,
  decorators: [(Story) => <div className="max-w-[760px]">{Story()}</div>],
  args: {
    slug: 'add-saved-players',
    step: 2,
    alt: 'Tap Add player',
    onOpen: fn(),
  },
} satisfies Meta<typeof StepImageFrame>

export default meta
type Story = StoryObj<typeof meta>

/** A published picture, cropped to the region around the tapped control; the frame is a button (expand corner on hover). */
export const Loaded: Story = {}
/** Step 1 (Open Saved players): the nav column around the tapped row. */
export const NavRow: Story = { args: { step: 1, alt: 'Open Saved players' } }
/** No onOpen: the plain picture, not a button. */
export const Plain: Story = { args: { onOpen: undefined } }
/** A picture that does not exist: the frame keeps its box and shows the alt text with "Picture not available". */
export const Failed: Story = { args: { slug: 'missing-tutorial', step: 1 } }
export const LoadedLight: Story = { globals: { theme: 'light' } }
export const FailedLight: Story = { ...Failed, globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
/** The phone picture is 4:3: the header with the wide Add player button. */
export const PhoneNavRow: Story = { ...NavRow, globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
export const FailedPhone: Story = { ...Failed, globals: { viewport: { value: 'phone' } } }
export const FailedDesktop: Story = {
  ...Failed,
  globals: { viewport: { value: 'desktop' } },
}
