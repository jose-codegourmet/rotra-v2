import type { ComponentMeta } from '@rotra/ui/meta'

export const setupCourtsSectionMeta = {
  name: 'SetupCourtsSection',
  description:
    'SessionSetupForm page 1 › Courts: Courts booked, Players per court and Reserved slots (D-2026-12-03-01: 0 to slots − confirmed roster, with the helper line "Reserved slots are held back for players you expect…") stepper cards side by side, one SetupCourtPicture per booked court in SetupCourtPictureGrid, the slot budget notice, the edit-time waitlist warnings and any court error ("… Press a court to fix it."). Pressing a picture opens the Edit Court N sheet: Court label, Planned start and Planned end date-and-time pickers ("Session start" / "Session end" when empty; a start is never before the session start) and Done; closing returns focus to the picture.',
  usage: [
    "Rendered inside SessionSetupForm's FormProvider only.",
    'Reserved slots (D-2026-12-03-01, #1216): reads and writes reservedSlots; editContext.rosterCount sets its ceiling (a new session: the whole budget). A budget that shrinks below the count clamps it first; the "When you save, the first N on the waitlist…" notice counts ordinary open slots (budget − roster − reserved).',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-SETUP › viewSetup() part 1 (Courts)',
  },
  docs: ['docs/screens/product/modules/queue/session-setup.md'],
  // Individual booking starts control dispatch; ends remain advisory.
  related: [
    'SessionSetupForm',
    'SetupDetailsSection',
    'CountStepper',
    'SetupCourtPicture',
    'Sheet',
    'DateTimePicker',
  ],
} satisfies ComponentMeta
