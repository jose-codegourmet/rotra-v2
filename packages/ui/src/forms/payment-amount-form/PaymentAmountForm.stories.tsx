import { amountDueFor, statusForReceived } from '@rotra/data/session-payment/rules'
import type { PlayerDiscount } from '@rotra/schema/player-discount'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { playerDiscountInputFrom } from '../player-discount-form/PlayerDiscountForm.defaultValues'
import { PaymentAmountForm } from './PaymentAmountForm'
import { paymentAmountInputFrom } from './PaymentAmountForm.defaultValues'

const due = 70000

const meta = {
  title: 'Queue/PaymentAmountForm',
  component: PaymentAmountForm,
  args: {
    amountDue: due,
    defaultValues: paymentAmountInputFrom(null, due),
    previewStatus: (received: number) => statusForReceived(received, due),
    onSubmit: fn(),
    onCancel: fn(),
  },
  decorators: [
    (Story) => (
      <div className="max-w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PaymentAmountForm>
export default meta
type Story = StoryObj<typeof meta>

export const FullAmount: Story = {}
export const Partial: Story = { args: { defaultValues: paymentAmountInputFrom(50000, due) } }
/** The fee dropped to ₱550 after ₱700 was received: ₱150 to return outside ROTRA. */
export const Reimburse: Story = {
  args: {
    amountDue: 55000,
    defaultValues: paymentAmountInputFrom(70000, 55000),
    previewStatus: (received: number) => statusForReceived(received, 55000),
  },
}
export const NoFeeSet: Story = {
  args: {
    amountDue: null,
    defaultValues: paymentAmountInputFrom(null, null),
    previewStatus: (received: number) => statusForReceived(received, null),
  },
}
export const Pending: Story = { args: { isPending: true } }
export const ServerError: Story = {
  args: { serverError: 'Payments are not available for this session.' },
}
/** D-2026-11-27-01: the Plays free row; a paid player's row says it clears the amount. */
export const PlaysFree: Story = {
  args: {
    defaultValues: paymentAmountInputFrom(70000, due),
    free: { checked: false, hasCash: true, onChange: fn(), name: 'Bea Castillo' },
  },
}
export const PlaysFreeLight: Story = { ...PlaysFree, globals: { theme: 'light' } }
/** #1215: ₱50 off ₱700, so the amount due and the prefill are ₱650. */
export const WithDiscount: Story = {
  args: {
    amountDue: 65000,
    defaultValues: paymentAmountInputFrom(null, 65000),
    previewStatus: (received: number) => statusForReceived(received, 65000),
    free: { checked: false, hasCash: false, onChange: fn(), name: 'Bea Castillo' },
    discount: {
      feeMinor: due,
      defaultValues: playerDiscountInputFrom({ type: 'fixed', value: 5000 }),
      amountDueWith: (discount: PlayerDiscount) => amountDueFor(due, discount),
      onSubmit: fn(),
    },
  },
}
export const WithDiscountLight: Story = { ...WithDiscount, globals: { theme: 'light' } }
