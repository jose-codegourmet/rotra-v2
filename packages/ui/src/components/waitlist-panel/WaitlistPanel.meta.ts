import type { ComponentMeta } from '@rotra/ui/meta'

export const waitlistPanelMeta = {
  name: 'WaitlistPanel',
  description:
    'Prepared first-come waitlisting and active admission of any chosen waiter: slots used against the budget, Fill N open slots, and one row per waiting player with Give slot (or Give slot anyway over budget), Admit player during play, and remove.',
  usage: [
    'Use for the Waitlist tab in preparation (Q-PREPARE) and in the live Players view when someone waits or the slots are full.',
    'Rows keep the order players joined; the panel never reorders them.',
    'Reserved slots (D-2026-12-03-01, #1216): pass reservedSlots. The header reads "Slots: 20 of 24 used (3 courts × 8 players) · 4 reserved · 0 open. First come, first served.", Fill N open slots counts ordinary open slots only (budget − roster − reserved), and with no ordinary slot open while reserved slots are left the row button is the primary Give a reserved slot, calling onGiveSlot(id, { useReservedSlot: true }) with no D-OVERFILL question (toast "NAME got a reserved slot · 3 reserved left"). With both at 0 it stays Give slot anyway. Ignored while live.',
    'Mutations stay in the container: the panel only reports Fill, Give slot, Remove and profile taps.',
    'Pass loading while the roster query runs: the panel shows Skeleton rows in place of the list.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-PREPARE › Waitlist tab (waitlistPanel())',
  },
  docs: [
    'docs/screens/product/modules/queue/session-setup.md',
    'docs/screens/product/modules/queue/players-roster.md',
    'docs/business_logic/product/queue/modules/players/README.md',
  ],
  // Active sessions admit directly; the planning budget stays advisory.
  variants: ['prepared', 'active', 'full', 'reserved', 'over-plan', 'pending', 'error'],
  related: ['RosterPanel', 'SlotMeter', 'Avatar', 'IconButton'],
} satisfies ComponentMeta
