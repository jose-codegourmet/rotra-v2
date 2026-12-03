import type { ComponentMeta } from '@rotra/ui/meta'

export const sessionSetupCardMeta = {
  name: 'SessionSetupCard',
  description:
    'Preparation › Overview › Setup card: courts, formats, mode with its description, Record games (On, or Off · not ranked), the minimum with its calculation or "Set by you", the roster count, and optional extra rows (Costs).',
  usage: [
    'D-2026-11-19-12: pass levelsLabel ("All levels" or "6 beginner · 5 intermediate · 5 advanced") for the Levels row after Mode; omitted reads as All levels.',
    'scoringLabel is the Scoring row (SCORING[key].label from @rotra/schema/scoring); omitted reads as 16/31. scoringDescription (SCORING[key].text) follows it like the Mode row. With fixedAfterStart it adds “Fixed after start”.',
    'Reserved slots (D-2026-12-03-01, #1216): pass slots ({ capacity, playersPerCourt, reservedSlots }) for the Slots row after Courts: "24 · 8 a court", plus "· 4 reserved" while any slot is reserved.',
    'Pass requestFormatLabels to show the Requests row, including an empty array when no formats are allowed.',
    'recordGames defaults to on; pass false for a session that is not ranked (its games and results are recorded as usual). With fixedAfterStart the row adds "Fixed after start".',
    'Active Session settings passes fixedAfterStart and existing live actions; courtLabels include booking windows and the minimum describes the stored target.',
    "The container builds the minimum line from estimateMinimum() in @rotra/data and the session's minimumIsCalculated flag.",
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-PREPARE › prepOverview() Setup card',
  },
  docs: ['docs/screens/product/modules/queue/session-setup.md'],
  related: ['DeviceDownloadCard', 'StartSessionBar', 'KeyValueList'],
} satisfies ComponentMeta
