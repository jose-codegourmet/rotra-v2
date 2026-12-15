import {
  allPaymentPlayers,
  discountedPaymentPlayers,
  mixedPaymentPlayers,
  mixedPaymentTotalsFixture,
  paymentPlayers,
  paymentTotalsFixture,
  transferredPaymentPlayer,
  unpaidPaymentPlayers,
} from '@rotra/data/fixtures/financials'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { fn } from 'storybook/test'
import {
  type PaymentFilter,
  PaymentsChecklist,
  type PaymentsChecklistProps,
} from './PaymentsChecklist'

function Interactive(args: PaymentsChecklistProps) {
  const [filter, setFilter] = useState<PaymentFilter>(args.filter)
  return <PaymentsChecklist {...args} filter={filter} onFilterChange={setFilter} />
}
const meta = {
  title: 'Queue/PaymentsChecklist',
  component: PaymentsChecklist,
  render: (args) => <Interactive {...args} />,
  args: {
    amountDue: 70000,
    dueBasis: 'custom',
    entranceFeeIncluded: 6000,
    totals: paymentTotalsFixture,
    filter: 'all',
    players: paymentPlayers,
    onFilterChange: fn(),
    onTogglePaid: fn(),
    onMarkAllPaid: fn(),
    onSelectPlayer: fn(),
    onEditAmount: fn(),
    onOpenSlotHistory: fn(),
    onShareStatus: fn(),
  },
} satisfies Meta<typeof PaymentsChecklist>
export default meta
type Story = StoryObj<typeof meta>
export const ThursdayOpenPlay15Of18: Story = {}
export const AllPaid: Story = {
  args: {
    players: allPaymentPlayers,
    totals: {
      ...paymentTotalsFixture,
      paid: 18,
      collected: 1260000,
      stillDue: 0,
      againstCosts: 27000,
    },
  },
}
export const NonePaid: Story = {
  args: {
    players: unpaidPaymentPlayers,
    totals: {
      ...paymentTotalsFixture,
      paid: 0,
      collected: 0,
      stillDue: 1260000,
      againstCosts: -1233000,
    },
  },
}
export const NoFeeSet: Story = {
  args: {
    amountDue: null,
    entranceFeeIncluded: undefined,
    players: unpaidPaymentPlayers,
    totals: {
      paid: 0,
      partial: 0,
      total: 18,
      collected: 0,
      stillDue: null,
      toReimburse: 0,
      againstCosts: null,
      cost: null,
    },
  },
}
export const FilterUnpaidEmpty: Story = { args: { ...AllPaid.args, filter: 'unpaid' } }
export const NoPlayers: Story = {
  args: {
    players: [],
    totals: {
      paid: 0,
      partial: 0,
      total: 0,
      collected: 0,
      stillDue: null,
      toReimburse: 0,
      againstCosts: null,
      cost: null,
    },
  },
}
/** #479: one partial (₱200 left) and one overpayment (₱100 to reimburse). */
export const PartialAndReimburse: Story = {
  args: { players: mixedPaymentPlayers, totals: mixedPaymentTotalsFixture },
}
export const AsSheet: Story = { args: { asSheet: true } }
export const SaveFailure: Story = { args: { saveError: 'Changes could not be saved' } }
export const Saving: Story = { args: { disabled: true } }
/** #1013: the first card's slot came by transfer: locked switch, ₱200 waived, opens Slot history */
export const TransferredSlot: Story = {
  args: {
    players: [transferredPaymentPlayer, ...paymentPlayers.slice(1)],
    totals: { ...paymentTotalsFixture, collected: 1030000, waived: 20000 },
  },
}
export const TransferredSlotLight: Story = { ...TransferredSlot, globals: { theme: 'light' } }
/** #1014: a manual full refund was recorded: Collected is the cash kept, the refund shows apart */
export const WithRefund: Story = {
  args: { totals: { ...paymentTotalsFixture, collected: 1030000, refunded: 70000 } },
}
export const WithRefundLight: Story = { ...WithRefund, globals: { theme: 'light' } }
/** D-2026-11-27-01: two players free, left out of Paid X/Y and the split. */
export const FreePlayers: Story = {
  args: {
    players: unpaidPaymentPlayers.map((p, index) => (index < 2 ? { ...p, free: true } : p)),
    totals: {
      ...paymentTotalsFixture,
      paid: 0,
      partial: 0,
      collected: 0,
      total: unpaidPaymentPlayers.length - 2,
      free: 2,
    },
  },
}
export const FreePlayersLight: Story = { ...FreePlayers, globals: { theme: 'light' } }
/** #1215: ₱50 off and 20% off ₱700; still due is ₱190 less, the fee per player stays. */
export const Discounts: Story = {
  args: {
    players: discountedPaymentPlayers,
    totals: {
      ...paymentTotalsFixture,
      paid: 0,
      collected: 0,
      stillDue: 1241000,
      againstCosts: -887000,
    },
  },
}
export const DiscountsLight: Story = { ...Discounts, globals: { theme: 'light' } }
