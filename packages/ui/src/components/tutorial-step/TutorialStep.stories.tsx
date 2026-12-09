import type { Meta, StoryObj } from '@storybook/react-vite'
import { TutorialStep } from './TutorialStep'

const meta = {
  title: 'Queue/Tutorials/TutorialStep',
  component: TutorialStep,
  decorators: [(Story) => <ol className="m-0 max-w-[760px] list-none p-0">{Story()}</ol>],
  args: {
    number: 1,
    title: 'Open the Players page',
    tap: 'Players in the left menu.',
    happens: 'The list of your club’s saved players opens.',
    check: 'Your club name shows at the top of the page.',
    slug: 'add-saved-players',
  },
} satisfies Meta<typeof TutorialStep>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
/** Two steps: the rail line joins them and stops at the last one. */
export const TwoSteps: Story = {
  render: (args) => (
    <>
      <TutorialStep {...args} />
      <TutorialStep
        {...args}
        number={2}
        title="Tap Add player"
        tap="Tap Add player in the page header."
        happens="The Add player sheet opens."
        check="The sheet has two tabs, Player Information and New player."
      />
    </>
  ),
}
/** No picture published for this step: the failed state with the step title and "Picture not available". */
export const FailedPicture: Story = { args: { slug: 'missing-tutorial' } }
export const Light: Story = { globals: { theme: 'light' } }
export const Phone: Story = { globals: { viewport: { value: 'phone' } } }
export const Desktop: Story = { globals: { viewport: { value: 'desktop' } } }
