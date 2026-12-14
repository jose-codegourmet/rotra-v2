import type { ComponentMeta } from '@rotra/ui/meta'

export const sessionSetupFormMeta = {
  name: 'SessionSetupForm',
  description:
    'Q-SETUP: the three-page Create session / Edit preparation wizard with the step bar, page validation, footer actions and the Details, Courts, Formats and mode, Minimum games, optional Financials and Notes and review sections.',
  usage: [
    'The container owns useCreateQueueSession / useUpdateQueueSession, the date and venue dialogs (set through the ref handle), the clash View it dialog and the toasts.',
    'getOccurrences and computeEstimate are the rules from @rotra/data passed in, so the form stays free of runtime data imports.',
    'Only page 1 is required; Next validates the current page, saving validates every page and opens the first with an error.',
    'Record games (page 2, Formats and mode) is on by default and for a session saved before the option existed; pass recordGamesLocked once the session has started to show a read-only On / Off chip. The review lists it. With fewer than 2 courts it shows Off and disabled, and onSubmit receives recordGames false (D-2026-12-14-02).',
    'Scoring (page 2) stores one of the five scoring keys, default 16/31 (a session saved before the field reads as 16/31); pass scoringLocked once the session has started. cardArt takes the image URLs for the Mode and Scoring cards.',
    'Reserved slots (D-2026-12-03-01, #1216): page 1 › Courts has a third stepper, saved as reservedSlots (0 by default, at most slots − editContext.rosterCount; the schema is built per roster count with sessionSetupSchemaFor). With Slots per level the bands add up to the budget minus the reserved slots.',
    'Page 1 opens Edit Court N itself (a Sheet inside the form); the container wires nothing for it.',
    'hosts (#1004) adds the optional Hosts field under page 1 › Courts (SetupHostsSection with HostPickerSheet) and a Hosts review row; the form saves hostClubPlayerIds. The container passes the saved players (trusted flag, registration), useAddTrustedHost as onTrust and hostPlacement from @rotra/data.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-SETUP › viewSetup()',
  },
  docs: ['docs/screens/product/modules/queue/session-setup.md'],
  // Individual booking starts control dispatch; ends remain advisory.
  related: [
    'SessionFinancialsFields',
    'SetupStepBar',
    'RepeatSchedulePanel',
    'ClashNotice',
    'VenuePickerSheet',
    'ChooseDateSheet',
    'SetupHostsSection',
    'HostPickerSheet',
    'SetupCourtPicture',
    'DateTimePicker',
  ],
} satisfies ComponentMeta
