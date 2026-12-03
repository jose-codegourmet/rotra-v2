import { clubs } from '@rotra/data/fixtures/clubs'
import { courtWindowFixture } from '@rotra/data/fixtures/consoleSessions'
import { inventoryItems } from '@rotra/data/fixtures/inventory'
import { queueSessionFixtures } from '@rotra/data/fixtures/queueSessions'
import { venues } from '@rotra/data/fixtures/venues'
import { estimateSessionCost } from '@rotra/data/session-cost/rules'
import { toTimeInput } from '@rotra/ui/forms/add-court-form/default-values'
import type { RepeatOccurrence } from '@rotra/ui/repeat-schedule-panel'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor } from 'storybook/test'
import { SessionSetupForm, type SessionSetupFormProps } from './SessionSetupForm'
import { durationMinutes, playersPerGame, sessionTimes } from './SessionSetupForm.helpers'
import type { SessionSetupInput } from './SessionSetupForm.schema'

const club = clubs[0]
const venue = venues[0]
const tonight = queueSessionFixtures.sessions[0]
if (!club || !venue || !tonight) throw new Error('Fixtures missing')

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// A story-local copy of the prototype rules, so stories do not import @rotra/data at runtime.
const occurrencesOf =
  (clashWith?: {
    title: string
    venueName: string
    venueId: string
    startsAt: number
    endsAt: number
  }) =>
  (values: SessionSetupInput): RepeatOccurrence[] => {
    const { start, end } = sessionTimes(values)
    const n = values.repeat === 'none' ? 1 : values.repeatCount
    const step = values.repeat === 'biweekly' ? 14 : values.repeat === 'monthly' ? 30 : 7
    return Array.from({ length: n }, (_, i) => {
      const startsAt = start + i * step * 864e5
      const endsAt = end + i * step * 864e5
      const clashes = clashWith && i === 0
      return clashes
        ? {
            startsAt,
            endsAt,
            clash: {
              sessionId: 's-tonight',
              text:
                clashWith.venueId === values.venue.venueId
                  ? `Venue clash: ${clashWith.venueName} is already booked for ${clashWith.title}, ${time(clashWith.startsAt)}–${time(clashWith.endsAt)}`
                  : `Time clash: ${clashWith.title} runs ${time(clashWith.startsAt)}–${time(clashWith.endsAt)} at ${clashWith.venueName}`,
            },
          }
        : { startsAt, endsAt }
    })
  }

const estimate: SessionSetupFormProps['computeEstimate'] = (values, players) => {
  const n = Math.max(1, players)
  const per = playersPerGame(values)
  const usable = Math.max(1, Math.min(values.courtLabels.length, Math.floor(n / per)))
  const minutes = durationMinutes(values)
  const at = (len: number) => Math.floor((usable * Math.floor(minutes / len) * per) / n)
  return { low: at(20), high: at(15), usable }
}

const withVenue: Partial<SessionSetupInput> = {
  title: 'Thursday Open Play',
  venue: { venueId: venue.id, name: venue.name, address: venue.address },
}

const meta = {
  title: 'Queue/SessionSetupForm',
  component: SessionSetupForm,
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-[860px]">
        <Story />
      </div>
    ),
  ],
  args: {
    mode: 'create',
    cardArt: {
      chill: '/art/session-setup/chill.webp',
      fair: '/art/session-setup/fair.webp',
      hard: '/art/session-setup/hard.webp',
      p31: '/art/session-setup/p31.webp',
      p21: '/art/session-setup/p21.webp',
      p21x3: '/art/session-setup/p21x3.webp',
    },
    clubName: club.name,
    onSubmit: fn(),
    onCancel: fn(),
    onOpenDatePicker: fn(),
    onOpenVenuePicker: fn(),
    onViewClash: fn(),
    getOccurrences: occurrencesOf(),
    computeEstimate: estimate,
  },
} satisfies Meta<typeof SessionSetupForm>

export default meta
type Story = StoryObj<typeof meta>

export const NewSession: Story = {}
/** Press Next with the title and venue empty. */
export const PageOneErrors: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
  },
}
/** Next → Next lands on Costs and review without saving; only page 3's Create session saves. */
export const NextReachesReviewWithoutSaving: Story = {
  args: { initialValues: withVenue },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Next' }))
    await expect(
      await canvas.findByRole('heading', { name: 'Costs and review' }),
    ).toBeInTheDocument()
    await expect(args.onSubmit).not.toHaveBeenCalled()
    await userEvent.click(canvas.getByRole('button', { name: 'Create session' }))
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1))
  },
}
/** Enter acts as Next on pages 1–2 and saves once on page 3. */
export const EnterActsAsNext: Story = {
  args: { initialValues: withVenue },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText('Session title'), '{Enter}')
    await expect(
      await canvas.findByRole('heading', { name: 'Formats, mode and minimum' }),
    ).toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: 'Create session' })).toBeNull()
    await userEvent.type(canvas.getByLabelText('Expected players'), '{Enter}')
    await expect(
      await canvas.findByRole('heading', { name: 'Costs and review' }),
    ).toBeInTheDocument()
    await expect(args.onSubmit).not.toHaveBeenCalled()
    canvas.getByRole('button', { name: 'Create session' }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1))
  },
}
/** 1 court × 10: Expected players is 10 and follows court changes while untouched. */
export const ExpectedFollowsSlots: Story = {
  args: { initialValues: { ...withVenue, courtLabels: ['Court 1'], playersPerCourt: 10 } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(await canvas.findByLabelText('Expected players')).toHaveValue('10')
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }))
    await userEvent.click(await canvas.findByRole('button', { name: 'Add a court' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(await canvas.findByLabelText('Expected players')).toHaveValue('20')
  },
}
/** A saved number is the QM's own: court changes keep it. */
export const ExpectedSetByYou: Story = {
  args: {
    initialValues: {
      ...withVenue,
      courtLabels: ['Court 1'],
      playersPerCourt: 10,
      expectedPlayers: '12',
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Add a court' }))
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(await canvas.findByLabelText('Expected players')).toHaveValue('12')
  },
}
export const SingleClash: Story = {
  args: {
    initialValues: withVenue,
    getOccurrences: occurrencesOf({
      title: tonight.title,
      venueName: tonight.venueName,
      venueId: tonight.venueId,
      startsAt: tonight.scheduledStartAt,
      endsAt: tonight.scheduledEndAt,
    }),
  },
}
export const RepeatingWithSkippedDate: Story = {
  args: {
    initialValues: { ...withVenue, repeat: 'weekly', repeatCount: 4 },
    getOccurrences: occurrencesOf({
      title: tonight.title,
      venueName: 'Mactan Poona Zone',
      venueId: 'other',
      startsAt: tonight.scheduledStartAt,
      endsAt: tonight.scheduledEndAt,
    }),
  },
}
export const EditBudgetReduction: Story = {
  args: {
    mode: 'edit',
    initialValues: { ...withVenue, courtLabels: ['Court 1'], playersPerCourt: 8 },
    editContext: { rosterCount: 14, waitlistCount: 2 },
  },
}
/**
 * D-2026-12-03-01 (#1216): the Reserved slots stepper on page 1 (three courts × 8, 14 confirmed, 4
 * reserved: + stops at 10, the helper line counts the 24 slots) and the band hint "plus 4 reserved".
 */
export const ReservedSlots: Story = {
  args: {
    mode: 'edit',
    initialValues: {
      ...withVenue,
      courtLabels: ['Court 1', 'Court 2', 'Court 3'],
      courtStarts: ['', '', ''],
      courtEnds: ['', '', ''],
      playersPerCourt: 8,
      reservedSlots: 4,
    },
    editContext: { rosterCount: 14, waitlistCount: 2 },
  },
}
export const ReservedSlotsLight: Story = { ...ReservedSlots, globals: { theme: 'light' } }
/** A new session: the whole budget may be reserved; here every slot is (+ disabled). */
export const ReservedSlotsAtMaximum: Story = {
  args: { initialValues: { ...withVenue, reservedSlots: 16 } },
}
export const Offline: Story = { args: { initialValues: withVenue, offline: true } }
export const Pending: Story = { args: { initialValues: withVenue, isPending: true } }
export const Phone: Story = {
  args: { initialValues: withVenue },
  globals: { viewport: { value: 'phone' } },
}
export const BothFormatsOff: Story = {
  args: { initialValues: { ...withVenue, allowSingles: false, allowDoubles: false } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 2/ }))
  },
}
export const RecordGamesOff: Story = {
  args: { initialValues: { ...withVenue, recordGames: false } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 2/ }))
  },
}
/** After Start: Record games is a read-only On / Off chip */
export const RecordGamesLocked: Story = {
  args: {
    mode: 'edit',
    initialValues: { ...withVenue, recordGames: false },
    recordGamesLocked: true,
    scoringLocked: true,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 2/ }))
  },
}
export const ReviewRecordGamesOff: Story = {
  args: { initialValues: { ...withVenue, recordGames: false } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 3/ }))
  },
}
export const RecordGamesOffLight: Story = { ...RecordGamesOff, globals: { theme: 'light' } }
export const SetByYou: Story = {
  args: { initialValues: { ...withVenue, minimumIsCalculated: false, minimumGames: '5' } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 2/ }))
  },
}
export const ReviewRepeating: Story = {
  args: RepeatingWithSkippedDate.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 3/ }))
  },
}
export const ReviewEdit: Story = {
  args: EditBudgetReduction.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 3/ }))
  },
}

export const FinancialsValidation: Story = {
  args: {
    initialPage: 2,
    initialValues: {
      ...withVenue,
      courtFeePerCourtHour: '-1',
      paymentMode: 'custom',
      customFeePerHead: '',
    },
    financials: {
      shuttleItems: inventoryItems.filter((i) => i.category === 'shuttlecocks'),
      venueRates: [],
      computeEstimate: estimateSessionCost,
      onManageInventory: fn(),
    },
  },
  play: async ({ canvasElement }) => {
    canvasElement.querySelector('form')?.requestSubmit()
  },
}
export const FinancialsOffline: Story = {
  args: {
    ...FinancialsValidation.args,
    initialValues: { ...withVenue, courtFeePerCourtHour: '350' },
    offline: true,
  },
}

export const FiveCourtBookingWindows: Story = {
  args: {
    initialValues: {
      ...withVenue,
      startTime: toTimeInput(courtWindowFixture.session.scheduledStartAt),
      endTime: toTimeInput(courtWindowFixture.session.scheduledEndAt),
      courtLabels: courtWindowFixture.courts.map((c) => c.label),
      courtStarts: courtWindowFixture.courts.map((c) => toTimeInput(c.startsAt)),
      courtEnds: courtWindowFixture.courts.map((c) =>
        c.openUntil === null ? '' : toTimeInput(c.openUntil),
      ),
    },
  },
}

/** An end earlier than the start: Ends shows "next day"; Total duration reads "2 HR 30 MIN". */
export const OvernightSession: Story = {
  args: {
    initialValues: {
      ...withVenue,
      startTime: '22:00',
      endTime: '00:30',
      courtLabels: ['Court 1', 'Court 2'],
      courtStarts: ['', '23:30'],
      courtEnds: ['', '00:15'],
    },
  },
}

/** The same overnight session at phone width: court pictures with their planned times. */
export const OvernightCourtWindows: Story = {
  args: OvernightSession.args,
  globals: { viewport: { value: 'phone' } },
}

/** Step 1 with one court: one court picture, "8 slots". */
export const StepOneOneCourt: Story = {
  args: {
    initialValues: { ...withVenue, courtLabels: ['Court 1'], courtStarts: [''], courtEnds: [''] },
  },
}
export const StepOneOneCourtLight: Story = { ...StepOneOneCourt, globals: { theme: 'light' } }

/** Step 1 with three courts, one with its own planned start. */
export const StepOneThreeCourts: Story = {
  args: {
    initialValues: {
      ...withVenue,
      courtLabels: ['Court 1', 'Court 2', 'Court 3'],
      courtStarts: ['', '20:00', ''],
      courtEnds: ['', '', ''],
    },
  },
}
export const StepOneThreeCourtsLight: Story = {
  ...StepOneThreeCourts,
  globals: { theme: 'light' },
}
export const StepOneThreeCourtsPhone: Story = {
  ...StepOneThreeCourts,
  globals: { viewport: { value: 'phone' } },
}

/** 9:00 PM to 1:00 AM: Ends shows "next day" and Total duration reads "4 HR". */
export const NextDayEnd: Story = {
  args: { initialValues: { ...withVenue, startTime: '21:00', endTime: '01:00' } },
}
export const NextDayEndLight: Story = { ...NextDayEnd, globals: { theme: 'light' } }

/** An end that doesn't parse: Next shows the Ends error and Total duration reads "—". */
export const InvalidEnd: Story = {
  args: { initialValues: { ...withVenue, endTime: '' } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
  },
}
export const InvalidEndLight: Story = { ...InvalidEnd, globals: { theme: 'light' } }

/** Court 2 open until after the session end: its picture and the line under the pictures show it. */
export const CourtError: Story = {
  args: {
    initialValues: {
      ...withVenue,
      courtLabels: ['Court 1', 'Court 2'],
      courtStarts: ['', ''],
      courtEnds: ['', '23:00'],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await expect(await canvas.findByText(/Press a court to fix it\./)).toBeInTheDocument()
  },
}
export const CourtErrorLight: Story = { ...CourtError, globals: { theme: 'light' } }

/** Pressing a court picture opens Edit Court 1: label, planned start, planned end, Done. */
export const EditCourtDialog: Story = {
  args: StepOneThreeCourts.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /^Court 1: .*Edit this court$/ }))
  },
}
export const EditCourtDialogLight: Story = { ...EditCourtDialog, globals: { theme: 'light' } }

/** The court error inside Edit Court 2; Done returns focus to its picture. */
export const EditCourtDialogError: Story = {
  args: CourtError.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }))
    await userEvent.click(
      await canvas.findByRole('button', { name: /^Court 2: .*Edit this court$/ }),
    )
  },
}
export const EditCourtDialogErrorLight: Story = {
  ...EditCourtDialogError,
  globals: { theme: 'light' },
}

// Q-SETUP › Hosts (#1004): Miguel and Gab Torres are trusted hosts; the rule is inlined for the story.
const hosts: NonNullable<SessionSetupFormProps['hosts']> = {
  people: [
    { clubPlayerId: 'p1', name: 'Miguel Santos', identity: 'registered', trusted: true },
    { clubPlayerId: 'p17', name: 'Gab Torres', identity: 'unclaimed', trusted: true },
    { clubPlayerId: 'p2', name: 'Bea Castillo', identity: 'registered', trusted: false },
  ],
  onTrust: async () => {},
  placement: ({ capacity, rosterCount, needingPlace }) => {
    const slots = Math.min(needingPlace, Math.max(0, capacity - rosterCount))
    return { slots, waitlisted: needingPlace - slots }
  },
}
export const WithHosts: Story = {
  args: { initialValues: { ...withVenue, hostClubPlayerIds: ['p1', 'p17'] }, hosts },
}
export const WithHostsLight: Story = { ...WithHosts, globals: { theme: 'light' } }
export const ReviewWithHosts: Story = {
  args: WithHosts.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Step 3/ }))
  },
}
