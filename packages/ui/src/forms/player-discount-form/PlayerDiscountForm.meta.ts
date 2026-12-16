import type { ComponentMeta } from '@rotra/ui/meta'

export const playerDiscountFormMeta = {
  name: 'PlayerDiscountForm',
  description:
    'Q-PAYMENTS (#1215): give one player a discount for this session, as whole pesos or a percentage, with a live "₱500 − ₱50 = ₱450 to pay" line. Queue Master only.',
  usage: [
    'PaymentAmountForm renders it under Plays free when its `discount` prop is given; leave that out for a slot that came by transfer.',
    'Pass amountDueWith from amountDueFor (@rotra/data/session-payment/rules); the form does no payment math.',
    'It saves apart from the amount received: None removes a saved discount at once, Amount and Percent save with Apply discount. The container owns the mutation and the toast.',
    'With no fee set there is nothing to discount: the choices are disabled with a short reason, and only a saved discount can still be removed.',
    'Never render it, or the discount, on a public or Player screen.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'SHEETS.payAmount › discountRow',
  },
  docs: [
    'docs/screens/product/modules/queue/financials-inventory.md#q-payments--payments-checklist',
    'docs/business_logic/product/queue/modules/financials/README.md#payments-checklist',
  ],
  variants: ['none', 'amount', 'percent', 'invalid', 'no fee', 'plays free', 'pending'],
  related: ['PaymentAmountForm', 'PaymentCard', 'SegmentedControl'],
} satisfies ComponentMeta
