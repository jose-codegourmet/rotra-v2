import { DEFAULT_SCORING } from '@rotra/schema/scoring'
import { sessionFinancialsDefaultValues } from '@rotra/ui/forms/session-financials-fields/default-values'
import { slotBudget } from './SessionSetupForm.helpers'
import type { SessionSetupInput } from './SessionSetupForm.schema'

const pad = (n: number) => String(n).padStart(2, '0')

/** Tomorrow as YYYY-MM-DD, in local time */
export function tomorrowYmd(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * New-session defaults from the prototype's draftFrom(): tomorrow 19:00–22:00, two courts, Doubles,
 * Fair. Expected players starts at the slot budget and follows it until the QM types a number.
 */
export function sessionSetupDefaultValues(playersPerCourt = 8): SessionSetupInput {
  const courtLabels = ['Court 1', 'Court 2']
  return {
    ...sessionFinancialsDefaultValues,
    title: '',
    date: tomorrowYmd(),
    startTime: '19:00',
    endTime: '22:00',
    venue: { venueId: '', name: '', address: '' },
    repeat: 'none',
    repeatCount: 4,
    courtLabels,
    courtStarts: ['', ''],
    courtEnds: ['', ''],
    playersPerCourt,
    reservedSlots: 0,
    hostClubPlayerIds: [],
    allowSingles: false,
    allowDoubles: true,
    // 2 v 2 on, 1 v 1 follows Singles (off), fun formats off: the data package's default.
    requestFormats: ['doubles'],
    levelRestriction: { kind: 'all' },
    sessionMode: 'fair',
    scoring: DEFAULT_SCORING,
    recordGames: true,
    minimumIsCalculated: true,
    minimumGames: '4',
    expectedPlayers: String(slotBudget({ courtLabels, playersPerCourt })),
    expectedIsAuto: true,
    notes: '',
  }
}
