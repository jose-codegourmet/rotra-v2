import type { ComponentMeta } from '@rotra/ui/meta'
export const paymentsChecklistMeta = {
  name: 'PaymentsChecklist',
  description: 'Manual paid marks for session roster players, with no contact details.',
  usage: [
    'Use in preparation, console Payments and the session record Financials tab.',
    "Totals and player statuses come from rosterPaymentTotals / paymentStatus (@rotra/data/session-payment/rules): amount received against the player's amount due today, with any discount (#479, #1215).",
    'Slots that came by transfer (#1013) count their carried cash once and their waivers apart: Collected never includes a waiver ("₱X waived (not cash)" hint); their cards open the Slot history.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'paymentsPanel › .pay-grid / .pay-card',
  },
  docs: ['docs/screens/product/modules/queue/financials-inventory.md'],
  variants: [
    'default',
    'partial-and-reimburse',
    'all-paid',
    'none-paid',
    'no-fee',
    'transferred-slot',
    'empty',
    'as-sheet',
    'free-players',
    'discounts',
  ],
} satisfies ComponentMeta
