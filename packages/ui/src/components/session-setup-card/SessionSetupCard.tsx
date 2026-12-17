import { SCORING } from '@rotra/schema/scoring'
import { Card } from '@rotra/ui/card'
import { recordGamesLabel } from '@rotra/ui/forms/session-setup-form/helpers'
import { KeyValueList } from '@rotra/ui/key-value-list'
import type { ReactNode } from 'react'

export type SessionSetupCardProps = {
  courtLabels: string[]
  /**
   * The Slots row (D-2026-12-03-01, #1216): "24 · 8 a court" and "· 4 reserved" while any slot is
   * reserved. Omitted: no Slots row (earlier screens).
   */
  slots?: { capacity: number; playersPerCourt: number; reservedSlots?: number }
  /** "Doubles", "Singles + Doubles" or "No standard format" */
  formatsLabel: string
  modeLabel: string
  modeDescription: string
  /** The Levels row (D-2026-11-19-12): "All levels" or "6 beginner · 5 intermediate · 5 advanced"; omitted reads as All levels */
  levelsLabel?: string
  /** The scoring mode's label ("16/31", "11/21 × 3", from SCORING in @rotra/schema/scoring); omitted reads as 16/31 (a session saved before the setting) */
  scoringLabel?: string
  /** The scoring mode's rule ("One game to 31. Change sides at 16. Deuce at 30–30."), shown after the label like the Mode row */
  scoringDescription?: string
  /** Record games; omitted reads as on (a session saved before the option existed) */
  recordGames?: boolean
  minimumGames: number
  minimum:
    | {
        kind: 'calculated'
        players: number
        usableCourts: number
        /** "3 h" */
        durationLabel: string
        low: number
        high: number
      }
    | { kind: 'set'; low: number; high: number }
  rosterCount: number
  presentCount: number
  /** Formatted labels for allowed match requests, in display order. */
  requestFormatLabels?: string[]
  /** Extra rows, e.g. the Costs row from Queue › Financials */
  extraRows?: { label: string; value: ReactNode }[]
  /** Active Q-PREPARE: stored values are fixed; never describe a recalculating minimum. */
  fixedAfterStart?: boolean
  /** Existing live controls, wired by the container. */
  actions?: ReactNode
  className?: string
}

/** Preparation › Overview › Setup: courts, formats, mode, minimum with its calculation, roster. */
export function SessionSetupCard({
  courtLabels,
  slots,
  formatsLabel,
  modeLabel,
  modeDescription,
  levelsLabel = 'All levels',
  scoringLabel = SCORING['31'].label,
  scoringDescription,
  recordGames = true,
  minimumGames,
  minimum,
  rosterCount,
  presentCount,
  requestFormatLabels,
  extraRows = [],
  fixedAfterStart = false,
  actions,
  className,
}: SessionSetupCardProps) {
  return (
    <Card asChild className={className}>
      <section aria-label="Setup" className="flex flex-col gap-3">
        <h2>Setup</h2>
        <KeyValueList
          items={[
            {
              label: 'Courts',
              value: fixedAfterStart ? (
                <span className="whitespace-pre-line">{courtLabels.join('\n')}</span>
              ) : (
                courtLabels.join(', ')
              ),
            },
            ...(slots
              ? [
                  {
                    label: 'Slots',
                    value: (
                      <>
                        <span className="tabular-nums">{slots.capacity}</span> ·{' '}
                        {slots.playersPerCourt} a court
                        {slots.reservedSlots ? ` · ${slots.reservedSlots} reserved` : ''}
                      </>
                    ),
                  },
                ]
              : []),
            {
              label: 'Formats',
              value: (
                <>
                  {formatsLabel}
                  {fixedAfterStart ? (
                    <span className="text-[13px] text-fg2"> · Fixed after start</span>
                  ) : null}
                </>
              ),
            },
            ...(requestFormatLabels
              ? [
                  {
                    label: 'Requests',
                    value: requestFormatLabels.length
                      ? `Players can request ${requestFormatLabels.join(', ')}`
                      : "Players can't request matches",
                  },
                ]
              : []),
            {
              label: 'Mode',
              value: (
                <>
                  {modeLabel} · <span className="text-fg2">{modeDescription}</span>
                  {fixedAfterStart ? (
                    <span className="text-[13px] text-fg2"> · Fixed after start</span>
                  ) : null}
                </>
              ),
            },
            { label: 'Levels', value: levelsLabel },
            {
              label: 'Scoring',
              value: (
                <>
                  {scoringLabel}
                  {scoringDescription ? (
                    <>
                      {' '}
                      · <span className="text-fg2">{scoringDescription}</span>
                    </>
                  ) : null}
                  {fixedAfterStart ? (
                    <span className="text-[13px] text-fg2"> · Fixed after start</span>
                  ) : null}
                </>
              ),
            },
            {
              label: 'Record games',
              value: (
                <>
                  {recordGamesLabel(recordGames)}
                  {fixedAfterStart ? (
                    <span className="text-[13px] text-fg2"> · Fixed after start</span>
                  ) : null}
                </>
              ),
            },
            {
              label: 'Minimum',
              value: (
                <>
                  {minimumGames} completed games per player
                  <br />
                  <span className="text-[13px] text-fg2">
                    {fixedAfterStart
                      ? `Fixed after start · ${minimum.kind === 'calculated' ? 'Calculated before start' : 'Set by you'}.`
                      : minimum.kind === 'calculated'
                        ? `Calculated: ${minimum.players} players on ${minimum.usableCourts} court${minimum.usableCourts > 1 ? 's' : ''} for ${minimum.durationLabel} gives about ${minimum.low}–${minimum.high} games each. Updates as the roster changes.`
                        : `Set by you. The estimate suggests ${minimum.low}–${minimum.high}.`}
                  </span>
                </>
              ),
            },
            { label: 'Roster', value: `${rosterCount} confirmed · ${presentCount} present` },
            ...extraRows,
          ]}
        />
        {actions ? (
          <div className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:[&>*]:w-full">
            {actions}
          </div>
        ) : null}
      </section>
    </Card>
  )
}
