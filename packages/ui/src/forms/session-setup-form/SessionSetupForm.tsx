'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { formatPeso } from '@rotra/schema/money'
import { DEFAULT_SCORING } from '@rotra/schema/scoring'
import { Button } from '@rotra/ui/button'
import { Card } from '@rotra/ui/card'
import { cn } from '@rotra/ui/cn'
import {
  SessionFinancialsFields,
  type SessionFinancialsFieldsProps,
} from '@rotra/ui/forms/session-financials-fields'
import { sessionFinancialsSchema } from '@rotra/ui/forms/session-financials-fields/schema'
import { Notice } from '@rotra/ui/notice'
import type { RepeatOccurrence } from '@rotra/ui/repeat-schedule-panel'
import { type SetupStep, SetupStepBar } from '@rotra/ui/setup-step-bar'
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { sessionSetupDefaultValues } from './SessionSetupForm.defaultValues'
import {
  durationMinutes,
  isEnterSubmitTarget,
  recordGamesAllowed,
  type SetupCardArt,
  setupSubmitAction,
  slotBudget,
} from './SessionSetupForm.helpers'
import {
  PAGE_FIELDS,
  type SessionSetupInput,
  type SessionSetupValues,
  STEP_ERROR,
  sessionSetupSchemaFor,
} from './SessionSetupForm.schema'
import { SetupCourtsSection } from './setup-courts-section/SetupCourtsSection'
import { SetupDetailsSection } from './setup-details-section/SetupDetailsSection'
import { SetupFormatsSection } from './setup-formats-section/SetupFormatsSection'
import {
  SetupHostsSection,
  type SetupHostsSectionProps,
} from './setup-hosts-section/SetupHostsSection'
import { SetupMinimumSection } from './setup-minimum-section/SetupMinimumSection'
import { SetupNotesReviewSection } from './setup-notes-review-section/SetupNotesReviewSection'

export type SetupEstimate = { low: number; high: number; usable: number }

/** Lets the container set what its dialogs chose (date, venue) without owning the form state. */
export type SessionSetupFormHandle = {
  setDate: (ymd: string) => void
  setVenue: (venue: SessionSetupInput['venue']) => void
  getValues: () => SessionSetupInput
  getPage: () => number
}

export type SessionSetupFormProps = {
  mode: 'create' | 'edit'
  initialValues?: Partial<SessionSetupInput>
  /** The club's default players per court, used for new sessions */
  playersPerCourtDefault?: number
  clubName: string
  offline?: boolean
  isPending?: boolean
  /** Why the last save failed; a clash returns to page 1 */
  serverError?: string
  onSubmit: (values: SessionSetupValues) => void
  onCancel: () => void
  onOpenDatePicker: (current: string) => void
  onOpenVenuePicker: (currentVenueId: string) => void
  onViewClash: (sessionId: string) => void
  /** The rule from @rotra/data: the dates of the series (one when not repeating) with clashes */
  getOccurrences: (values: SessionSetupInput) => RepeatOccurrence[]
  /** The rule from @rotra/data: the minimum-games estimate for the current values */
  computeEstimate: (values: SessionSetupInput, players: number) => SetupEstimate
  /** Editing a prepared session: roster size (replaces expected players) and the waitlist */
  editContext?: { rosterCount: number; waitlistCount: number }
  /** Page 3 › Financials slot (Queue › Financials) */
  financialsSection?: ReactNode
  /** Adds a Costs row to the review (Queue › Financials) */
  costsReviewLine?: string
  initialPage?: number
  /** The session has started: Record games shows as a read-only On / Off chip */
  recordGamesLocked?: boolean
  /** The session has started: Scoring is read-only */
  scoringLocked?: boolean
  /** Illustration URLs for the Mode and Scoring cards (apps/queue/public/art/session-setup) */
  cardArt?: SetupCardArt
  /**
   * Page 1 › Courts › Hosts (#1004, D-2026-11-22-01): the saved players, the trusted-host action
   * and the placement rule. Omitted hides the Hosts field and its review row.
   */
  hosts?: Omit<SetupHostsSectionProps, 'editing' | 'rosterCount'>
  financials?: Omit<
    SessionFinancialsFieldsProps,
    'courts' | 'durationMinutes' | 'players' | 'venueRate'
  > & { venueRates: ({ id: string } & NonNullable<SessionFinancialsFieldsProps['venueRate']>)[] }
  ref?: Ref<SessionSetupFormHandle>
}

const STEPS = ['Date, venue and courts', 'Formats, mode and minimum', 'Costs and review']
const PARTS = [
  ['Details', 'Courts'],
  ['Formats and mode', 'Minimum games'],
  ['Financials', 'Notes and review'],
]

/**
 * Q-SETUP: the three-page session setup wizard. Only page 1 is required and the rest uses defaults;
 * only page 3 saves, and Enter on pages 1–2 acts as Next. Pickers and clash summaries are the
 * container's dialogs.
 */
export function SessionSetupForm({
  mode,
  initialValues,
  playersPerCourtDefault = 8,
  clubName,
  offline,
  isPending,
  serverError,
  onSubmit,
  onCancel,
  onOpenDatePicker,
  onOpenVenuePicker,
  onViewClash,
  getOccurrences,
  computeEstimate,
  editContext,
  financialsSection,
  costsReviewLine,
  initialPage = 0,
  recordGamesLocked = false,
  scoringLocked = false,
  cardArt,
  financials,
  hosts,
  ref,
}: SessionSetupFormProps) {
  // D-2026-12-03-01: the Reserved slots ceiling is what the confirmed roster leaves free.
  const schema = useMemo(
    () => sessionSetupSchemaFor({ rosterCount: editContext?.rosterCount ?? 0 }),
    [editContext?.rosterCount],
  )
  const form = useForm<SessionSetupInput, unknown, SessionSetupValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      ...sessionSetupDefaultValues(playersPerCourtDefault),
      ...initialValues,
      // A session saved before Record games existed has no value and reads as on.
      recordGames: initialValues?.recordGames ?? true,
      // A session saved before Restrictions existed has no value and reads as All levels.
      levelRestriction: initialValues?.levelRestriction ?? { kind: 'all' },
      // A session saved before Scoring existed has no value and reads as 16/31.
      scoring: initialValues?.scoring ?? DEFAULT_SCORING,
      // A stored or restored number is the QM's own; empty follows the slot budget.
      expectedIsAuto: initialValues?.expectedIsAuto ?? !initialValues?.expectedPlayers?.trim(),
    },
    mode: 'onSubmit',
  })
  const [page, setPage] = useState(Math.max(0, Math.min(2, initialPage)))
  const [visited, setVisited] = useState<Set<number>>(
    () => new Set(mode === 'edit' ? [0, 1, 2] : [0]),
  )
  const [stepError, setStepError] = useState(false)

  useImperativeHandle(ref, () => ({
    setDate: (ymd) => form.setValue('date', ymd, { shouldDirty: true, shouldValidate: true }),
    setVenue: (venue) => {
      form.setValue('venue', venue, { shouldDirty: true, shouldValidate: true })
      const rate = financials?.venueRates.find((v) => v.id === venue.venueId)
      form.setValue(
        'courtFeePerCourtHour',
        rate?.courtFee == null ? '' : String(rate.courtFee / 100),
        { shouldDirty: true },
      )
      const entrance = rate?.entranceFee ?? financials?.clubDefaultEntranceFee
      form.setValue('entranceFeePerHead', entrance == null ? '' : String(entrance / 100), {
        shouldDirty: true,
      })
    },
    getValues: () => form.getValues(),
    getPage: () => page,
  }))

  const values = form.watch()
  const slots = slotBudget(values)
  // Untouched Expected players follows courts × players per court, on every page.
  useEffect(() => {
    if (values.expectedIsAuto && form.getValues('expectedPlayers') !== String(slots))
      form.setValue('expectedPlayers', String(slots))
  }, [form, slots, values.expectedIsAuto])
  const expected = Number(values.expectedPlayers)
  const players =
    editContext?.rosterCount || (Number.isInteger(expected) && expected > 0 ? expected : slots)
  const financialPlayers = Math.max(1, players)
  const financeParsed = sessionFinancialsSchema.safeParse(values)
  const hasCosts =
    values.courtFeePerCourtHour !== '' ||
    values.entranceFeePerHead !== '' ||
    values.paymentMode === 'custom' ||
    values.shuttles.some((line) => line.inventoryItemId && Number(line.tubes) > 0)
  const financeEstimate =
    financials && hasCosts && financeParsed.success
      ? financials.computeEstimate(financeParsed.data, {
          courts: values.courtLabels.length,
          durationMinutes: durationMinutes(values),
          players: financialPlayers,
          inventory: financials.shuttleItems,
        })
      : null
  const costsLine = financeEstimate
    ? `${formatPeso(financeEstimate.total)} total · players pay ${formatPeso(financeEstimate.perHead)} (${financeEstimate.isCustom ? 'custom' : 'break-even'}) · ${financeEstimate.result.kind === 'profit' || financeEstimate.result.kind === 'loss' ? `${formatPeso(financeEstimate.result.amount)} ${financeEstimate.result.kind}` : financeEstimate.result.kind === 'no_costs' ? 'No costs entered' : `Breaks even${financeEstimate.result.amount ? ` · ${formatPeso(financeEstimate.result.amount)} extra from rounding up` : ''}`}`
    : costsReviewLine
  const occurrences = getOccurrences(values)
  const repeating = mode === 'create' && values.repeat !== 'none'
  const clashBlocks = repeating ? occurrences.every((o) => o.clash) : Boolean(occurrences[0]?.clash)

  // Which pages the schema finds invalid right now, so the step bar can show "needs details".
  const parsed = schema.safeParse(values)
  const invalidPages = new Set<number>()
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]) as keyof SessionSetupInput
      const index = PAGE_FIELDS.findIndex((fields) => fields.includes(key))
      if (index >= 0) invalidPages.add(index)
    }
  }
  if (clashBlocks) invalidPages.add(0)

  const steps: SetupStep[] = STEPS.map((label, index) => ({
    label,
    state:
      index === page
        ? 'current'
        : !visited.has(index)
          ? 'todo'
          : invalidPages.has(index)
            ? 'warn'
            : 'done',
  }))

  const goTo = (next: number) => {
    setVisited((v) => new Set(v).add(page).add(next))
    setStepError(false)
    setPage(next)
  }
  const validatePage = async (index: number) => {
    const ok = await form.trigger(PAGE_FIELDS[index] ?? [], { shouldFocus: true })
    const blocked = index === 0 && clashBlocks
    setStepError(!ok || blocked)
    return ok && !blocked
  }
  const next = async () => {
    if (await validatePage(page)) goTo(page + 1)
  }
  const submit = form.handleSubmit(
    (parsedValues) => {
      if (clashBlocks) {
        setStepError(true)
        goTo(0)
        return
      }
      if (!isPending && !offline)
        onSubmit({
          ...parsedValues,
          // D-2026-12-14-02: fewer than 2 courts can't be ranked, so Record games saves off.
          recordGames: recordGamesLocked
            ? parsedValues.recordGames
            : parsedValues.recordGames && recordGamesAllowed(parsedValues.courtLabels.length),
          // Still following the slots: save null so the session keeps following them.
          expectedPlayers: parsedValues.expectedIsAuto ? null : parsedValues.expectedPlayers,
          minimumGames: parsedValues.minimumIsCalculated
            ? String(estimatedMinimum)
            : parsedValues.minimumGames,
        })
    },
    (errors) => {
      const first = PAGE_FIELDS.findIndex((fields) => fields.some((f) => f in errors))
      setStepError(true)
      if (first >= 0) goTo(first)
    },
  )

  const estimatedMinimum = computeEstimate(values, players).low
  const last = STEPS.length - 1
  // Only page 3 saves. Before it, a submit (Enter in a field) acts as Next and never saves.
  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (setupSubmitAction(page, last) === 'save') {
      void submit(event)
      return
    }
    event.preventDefault()
    void next()
  }
  // Pages 1–2 have no submit button, so browsers skip implicit submission: Enter calls Next itself.
  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (setupSubmitAction(page, last) === 'save') return
    if (!isEnterSubmitTarget(event.target as HTMLInputElement)) return
    event.preventDefault()
    void next()
  }
  const saveLabel = mode === 'edit' ? 'Save changes' : 'Create session'
  const sections: ReactNode[] = [
    <SetupDetailsSection
      key="details"
      mode={mode}
      occurrences={occurrences}
      onOpenDatePicker={() => onOpenDatePicker(values.date)}
      onOpenVenuePicker={() => onOpenVenuePicker(values.venue.venueId)}
      onViewClash={onViewClash}
    />,
    <div key="courts" className="flex flex-col gap-3.5">
      <SetupCourtsSection editContext={editContext} />
      {hosts ? (
        <SetupHostsSection
          {...hosts}
          editing={mode === 'edit'}
          rosterCount={editContext?.rosterCount ?? 0}
        />
      ) : null}
    </div>,
    <SetupFormatsSection
      key="formats"
      recordGamesLocked={recordGamesLocked}
      scoringLocked={scoringLocked}
      cardArt={cardArt}
      allowedRequestFormats={values.requestFormats}
      onRequestFormatsChange={(formats) =>
        form.setValue('requestFormats', formats, { shouldDirty: true })
      }
    />,
    <SetupMinimumSection
      key="minimum"
      computeEstimate={computeEstimate}
      rosterCount={editContext?.rosterCount}
    />,
    financials ? (
      <SessionFinancialsFields
        key="financials"
        {...financials}
        disabled={isPending}
        courts={values.courtLabels.length}
        durationMinutes={durationMinutes(values)}
        players={financialPlayers}
        venueRate={financials.venueRates.find((v) => v.id === values.venue.venueId)}
      />
    ) : (
      (financialsSection ?? null)
    ),
    <SetupNotesReviewSection
      key="review"
      mode={mode}
      occurrences={occurrences}
      estimatedMinimum={estimatedMinimum}
      onEditPage={goTo}
      costsReviewLine={costsLine}
      recordGamesLocked={recordGamesLocked}
      hostNames={
        hosts
          ? (values.hostClubPlayerIds ?? []).map(
              (h) => hosts.people.find((p) => p.clubPlayerId === h)?.name ?? 'Saved player',
            )
          : undefined
      }
    />,
  ]

  return (
    <FormProvider {...form}>
      <form
        noValidate
        onSubmit={onFormSubmit}
        onKeyDown={onFormKeyDown}
        className="flex flex-col gap-5"
      >
        <div className="flex flex-col gap-1.5">
          <h1>{mode === 'edit' ? 'Edit preparation' : 'Create session'}</h1>
          <p className="m-0 text-[13px] text-fg2">
            For {clubName}. Saving needs an internet connection.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <SetupStepBar steps={steps} onSelect={goTo} />
          <p className="m-0 text-xs text-fg2">
            {mode === 'edit'
              ? 'Tap any step to jump to it.'
              : 'Only page 1 is required; the rest uses sensible defaults you can change later. Create session is on page 3.'}{' '}
            Finished steps glow green.
          </p>
        </div>
        {offline ? (
          <Notice tone="warn">
            You're offline. You can fill this in, but it isn't saved until you reconnect. A draft
            can't be run offline.
          </Notice>
        ) : null}
        {stepError ? <Notice tone="error">{STEP_ERROR}</Notice> : null}
        {serverError ? <Notice tone="error">{serverError}</Notice> : null}
        <Card asChild>
          <section aria-labelledby="setup-page-title" className="flex flex-col gap-3">
            <div>
              <span className="text-xs font-semibold tracking-[0.5px] text-fg2 uppercase">
                Step {page + 1} of {STEPS.length}
              </span>
              <h2 id="setup-page-title">{STEPS[page]}</h2>
            </div>
            {[page * 2, page * 2 + 1].map((k, n) => {
              const content = sections[k]
              if (content === null && k === 4) return null
              return (
                <div
                  key={k}
                  className={cn(
                    'flex flex-col gap-3.5',
                    n === 1 && sections[k - 1] !== null && 'mt-1 border-t border-border pt-[18px]',
                  )}
                >
                  <h3 className="text-[13px] tracking-[0.06em] text-fg2 uppercase">
                    {PARTS[page]?.[n]}
                  </h3>
                  {content}
                </div>
              )
            })}
          </section>
        </Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button onClick={page === 0 ? onCancel : () => goTo(page - 1)}>
            {page === 0 ? 'Cancel' : 'Back'}
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {/* Distinct keys: React must never morph Next into the submit button mid-click. */}
            {page === last ? (
              <Button
                key="save"
                type="submit"
                variant="primary"
                disabled={offline || isPending}
                loading={isPending}
              >
                {saveLabel}
              </Button>
            ) : (
              <Button key="next" variant="primary" onClick={next}>
                Next
              </Button>
            )}
          </div>
        </div>
      </form>
    </FormProvider>
  )
}
