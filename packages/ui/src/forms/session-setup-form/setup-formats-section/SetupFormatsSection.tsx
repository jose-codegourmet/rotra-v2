'use client'

import type { MatchFormat } from '@rotra/data/match/types'
import { SCORING, scoringOf } from '@rotra/schema/scoring'
import { Chip } from '@rotra/ui/chip'
import { ChoiceGroup } from '@rotra/ui/choice-group'
import { Icon } from '@rotra/ui/icon'
import { Notice } from '@rotra/ui/notice'
import { Switch } from '@rotra/ui/switch'
import { TickTile } from '@rotra/ui/tick-tile'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import {
  deuceHint,
  MODE_OPTIONS,
  pointsOf,
  recordGamesAllowed,
  recordGamesHint,
  SCORING_HINT,
  SCORING_LOCKED_HINT,
  SCORING_POINTS,
  type SetupCardArt,
  scoringKeyFor,
} from '../SessionSetupForm.helpers'
import type { SessionSetupInput } from '../SessionSetupForm.schema'
import { SetupRestrictionsField } from '../setup-restrictions-field/SetupRestrictionsField'

const FORMATS = [
  ['allowSingles', 'Singles', 'Include standard singles when generating matches.'],
  ['allowDoubles', 'Doubles', 'Include standard doubles when generating matches.'],
] as const

const REQUEST_FORMATS: { value: MatchFormat; label: string }[] = [
  { value: 'doubles', label: '2 v 2' },
  { value: 'singles', label: '1 v 1' },
  { value: 'fun_1v2', label: '1 v 2' },
  { value: 'fun_3v3', label: '3 v 3' },
  { value: 'fun_4v4', label: '4 v 4' },
  { value: 'fun_5v5', label: '5 v 5' },
]
export type SetupFormatsSectionProps = {
  /** The session has started: Record games is a read-only On / Off chip, not a switch (with fewer than 2 courts before Start it is Off and disabled) */
  recordGamesLocked?: boolean
  /** The session has started: Scoring is read-only with "Scoring can't change after Start." */
  scoringLocked?: boolean
  /** Illustration URLs for the Mode and Scoring cards (the app serves them); a card without one shows no art */
  cardArt?: SetupCardArt
  allowedRequestFormats?: MatchFormat[]
  onRequestFormatsChange?: (formats: MatchFormat[]) => void
}

/**
 * Scoring: pick the game points first (31 points, 21 points, 21 × 3), then Deuce on or off, with a
 * summary line. The picks map to the five scoring keys the form stores. Read-only once started.
 */
function ScoringField({ locked, cardArt }: { locked: boolean; cardArt?: SetupCardArt }) {
  const form = useFormContext<SessionSetupInput>()
  const key = scoringOf(useWatch({ control: form.control, name: 'scoring' }))
  const points = pointsOf(key)
  const mode = SCORING[key]
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-fg2">Scoring</span>
      {locked ? (
        <div className="flex flex-col gap-1 rounded-lg border border-border-strong bg-bg px-3.5 py-3">
          <b className="font-bold">{mode.label}</b>
          <span className="text-[13px] text-fg2">{mode.text}</span>
        </div>
      ) : (
        <>
          <ChoiceGroup
            type="single"
            aria-label="Game points"
            value={points.k}
            onChange={(value) => {
              const next = SCORING_POINTS.find((p) => p.k === value)
              // Deuce stays as it is when the new card has both modes.
              if (next)
                form.setValue('scoring', scoringKeyFor(next, mode.deuce), { shouldDirty: true })
            }}
            choices={SCORING_POINTS.map((p) => ({
              value: p.k,
              title: p.label,
              description: p.text,
              art: cardArt?.[p.k],
            }))}
          />
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border-strong bg-bg px-3.5 py-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <b className="font-bold">Deuce</b>
              <span className="text-[13px] text-fg2">{deuceHint(key)}</span>
            </div>
            <Switch
              checked={mode.deuce}
              disabled={!points.off}
              aria-label="Deuce"
              onChange={(on) =>
                form.setValue('scoring', scoringKeyFor(points, on), { shouldDirty: true })
              }
            />
          </div>
          <div className="flex items-start gap-2 text-[13px] text-fg2">
            <Icon name="check" size={16} className="mt-px flex-none text-accent" />
            <span>
              <b>{mode.label}</b> · {mode.text}
            </span>
          </div>
        </>
      )}
      <span className="text-xs text-fg2">{locked ? SCORING_LOCKED_HINT : SCORING_HINT}</span>
    </div>
  )
}

/**
 * Page 2 › Formats and mode: the Singles / Doubles switches, the Chill / Fair / Hard cards, the Scoring
 * picker and the Record games switch (a read-only On / Off chip once the session has started).
 */
export function SetupFormatsSection({
  recordGamesLocked = false,
  scoringLocked = false,
  cardArt,
  allowedRequestFormats,
  onRequestFormatsChange,
}: SetupFormatsSectionProps = {}) {
  const form = useFormContext<SessionSetupInput>()
  const singles = useWatch({ control: form.control, name: 'allowSingles' })
  const doubles = useWatch({ control: form.control, name: 'allowDoubles' })
  // A value that is missing (a session saved before Record games) reads as on.
  const recordGames = useWatch({ control: form.control, name: 'recordGames' }) !== false
  // D-2026-12-14-02: fewer than 2 courts can't be ranked, so the switch shows Off and is disabled
  // (the field keeps its value; the save maps it to false).
  const courtCount = useWatch({ control: form.control, name: 'courtLabels' })?.length ?? 0
  const enoughCourts = recordGamesAllowed(courtCount)
  return (
    <>
      {FORMATS.map(([name, label, text]) => (
        <div key={name} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h3>{label}</h3>
            <p className="m-0 text-[13px] text-fg2">{text}</p>
          </div>
          <Controller
            control={form.control}
            name={name}
            render={({ field }) => (
              <Switch checked={field.value} onChange={field.onChange} aria-label={label} />
            )}
          />
        </div>
      ))}
      {!singles && !doubles ? (
        <Notice tone="warn">
          With both formats off, Generate matches has nothing to make. Only manual fun games would
          be possible.
        </Notice>
      ) : null}
      {allowedRequestFormats ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-fg2">
            Players can request{' '}
            <span className="font-normal">
              · {allowedRequestFormats.length} of {REQUEST_FORMATS.length} on
            </span>
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: a group div; a fieldset would change the drawn layout */}
          <div
            role="group"
            aria-label="Formats players can request"
            className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2"
          >
            {REQUEST_FORMATS.map(({ value, label }) => (
              <TickTile
                key={value}
                label={label}
                checked={allowedRequestFormats.includes(value)}
                onChange={(on) =>
                  onRequestFormatsChange?.(
                    on
                      ? [...allowedRequestFormats, value]
                      : allowedRequestFormats.filter((format) => format !== value),
                  )
                }
              />
            ))}
          </div>
          <span className="text-xs text-fg2">
            Tick each kind of game a signed-in player can ask for with Request a match. Unticked
            ones show greyed out on their side.
            {allowedRequestFormats.length === 0
              ? " With none on, players can't send match requests."
              : ''}
          </span>
        </div>
      ) : null}
      <SetupRestrictionsField />
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-fg2">Mode</span>
        <Controller
          control={form.control}
          name="sessionMode"
          render={({ field }) => (
            <ChoiceGroup
              type="single"
              aria-label="Session mode"
              value={field.value}
              onChange={(value) => field.onChange(value as SessionSetupInput['sessionMode'])}
              choices={MODE_OPTIONS.map((m) => ({
                value: m.value,
                title: m.label,
                description: m.text,
                art: cardArt?.[m.value],
              }))}
            />
          )}
        />
        <span className="text-xs text-fg2">
          An easy game means that player's team is favored to win. Modes are flexible pairing
          presets. You can always change a match yourself.
        </span>
      </div>
      <ScoringField locked={scoringLocked} cardArt={cardArt} />
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-semibold text-fg2">Record games</span>
          {recordGamesLocked ? (
            <Chip>{recordGames ? 'On' : 'Off'}</Chip>
          ) : (
            <Controller
              control={form.control}
              name="recordGames"
              render={({ field }) => (
                <Switch
                  checked={enoughCourts && field.value !== false}
                  disabled={!enoughCourts}
                  onChange={field.onChange}
                  aria-label="Record games"
                />
              )}
            />
          )}
        </div>
        <span className="text-xs text-fg2">
          {recordGamesHint(recordGames, recordGamesLocked, enoughCourts)}
        </span>
      </div>
    </>
  )
}
