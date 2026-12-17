import { amountDueFor } from '@rotra/data/session-payment/rules'
import type { PlayerDiscount } from '@rotra/schema/player-discount'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { PlayerDiscountForm } from './PlayerDiscountForm'
import { playerDiscountInputFrom } from './PlayerDiscountForm.defaultValues'

const fee = 50000

const meta = {
  title: 'Queue/PlayerDiscountForm',
  component: PlayerDiscountForm,
  args: {
    feeMinor: fee,
    amountDueWith: (discount: PlayerDiscount) => amountDueFor(fee, discount),
    onSubmit: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PlayerDiscountForm>
export default meta
type Story = StoryObj<typeof meta>

export const NoDiscount: Story = {}
export const Amount: Story = {
  args: { defaultValues: playerDiscountInputFrom({ type: 'fixed', value: 5000 }) },
}
export const AmountLight: Story = { ...Amount, globals: { theme: 'light' } }
export const Percent: Story = {
  args: { defaultValues: playerDiscountInputFrom({ type: 'percent', value: 20 }) },
}
export const PercentLight: Story = { ...Percent, globals: { theme: 'light' } }
/** More than the fee: the message says the limit and Apply discount is off. */
export const Invalid: Story = { args: { defaultValues: { type: 'fixed', value: '600' } } }
export const NoFeeSet: Story = { args: { feeMinor: null } }
/** The fee was taken away after the discount was given: it can only be removed. */
export const NoFeeWithSavedDiscount: Story = { args: { ...Percent.args, feeMinor: null } }
export const PlaysFree: Story = { args: { ...Amount.args, playsFree: true } }
export const Pending: Story = { args: { ...Amount.args, isPending: true } }
