import { courtWindowError, sessionWindowError } from '@rotra/schema/court-window'
import { dateField, timeField } from '@rotra/schema/date'
import { levelRestrictionField, levelSlotsError } from '@rotra/schema/level-restriction'
import { DEFAULT_SCORING } from '@rotra/schema/scoring'
import {
  CUSTOM_FEE_ERROR,
  sessionFinancialsSchema,
} from '@rotra/ui/forms/session-financials-fields/schema'
import { z } from 'zod'
import { sessionTimes } from './SessionSetupForm.helpers'

export const SESSION_TITLE_ERROR = 'Give the session a title.'
export const VENUE_ERROR = 'Choose where you are playing.'
export const EXPECTED_ERROR = 'Use a whole number, 1 or more, or leave it empty.'
export const MINIMUM_ERROR = 'Use a whole number, 0 or more.'
export const STEP_ERROR = 'Fix the highlighted fields to continue.'

/** Optional whole number typed as text: '' stays null */
const optionalWhole = (min: number, message: string) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === '') return null
      const n = Number(value)
      if (!Number.isInteger(n) || n < min) {
        ctx.addIssue({ code: 'custom', message })
        return z.NEVER
      }
      return n
    })

const whole = (min: number, message: string) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      const n = Number(value)
      if (value === '' || !Number.isInteger(n) || n < min) {
        ctx.addIssue({ code: 'custom', message })
        return z.NEVER
      }
      return n
    })

/** The six Request a match formats (`MatchFormat` values), in pill order */
export const REQUEST_FORMAT_VALUES = [
  'doubles',
  'singles',
  'fun_1v2',
  'fun_3v3',
  'fun_4v4',
  'fun_5v5',
] as const

export const RESERVED_SLOTS_ERROR = 'Use a whole number of reserved slots, 0 or more.'
/** "Reserve at most N slots." where N is what the confirmed roster leaves free. */
export const reservedSlotsMaxError = (max: number) =>
  `Reserve at most ${max} slot${max === 1 ? '' : 's'}.`

/**
 * The setup schema for a session whose confirmed roster holds `rosterCount` slots (0 for a new
 * session): the Reserved slots count may not exceed what that roster leaves free.
 */
export const sessionSetupSchemaFor = ({ rosterCount = 0 }: { rosterCount?: number } = {}) =>
  z
    .object({
      title: z.string().trim().min(1, SESSION_TITLE_ERROR),
      /** YYYY-MM-DD */
      date: dateField,
      startTime: timeField,
      endTime: timeField,
      venue: z
        .object({ venueId: z.string(), name: z.string(), address: z.string() })
        .refine((v) => v.venueId !== '', { message: VENUE_ERROR }),
      repeat: z.enum(['none', 'weekly', 'biweekly', 'monthly']),
      repeatCount: z.number().int().min(2).max(12),
      courtLabels: z.array(z.string().trim().min(1, 'Give the court a label.')).min(1),
      courtStarts: z.array(z.string()).default([]),
      courtEnds: z.array(z.string()).default([]),
      playersPerCourt: z.number().int().min(2).max(20),
      /**
       * Reserved slots (D-2026-12-03-01, #1216): slots the Queue Master holds back for players they
       * expect; 0 by default, at most slots − confirmed roster (checked below with the roster count).
       */
      reservedSlots: z
        .number({ error: RESERVED_SLOTS_ERROR })
        .int(RESERVED_SLOTS_ERROR)
        .min(0, RESERVED_SLOTS_ERROR)
        .default(0),
      /**
       * Hosts (#1004, D-2026-11-22-01): the saved players (club player ids) hosting the session, in
       * the order picked. Optional; every one is a trusted host by the time it is added here.
       */
      hostClubPlayerIds: z.array(z.string()).default([]),
      allowSingles: z.boolean(),
      allowDoubles: z.boolean(),
      /** Players can request: the formats a signed-in Player may ask for with Request a match */
      requestFormats: z.array(z.enum(REQUEST_FORMAT_VALUES)),
      sessionMode: z.enum(['chill', 'fair', 'hard']),
      /**
       * Restrictions (D-2026-11-19-12): which levels can take a slot. Slots per level must add up to
       * the session's slots (courts × players per court) before saving. A session saved before this
       * setting reads as All levels.
       */
      levelRestriction: levelRestrictionField.default({ kind: 'all' }),
      /** How games are scored (one of the five keys). A session saved before this field reads as 16/31. */
      scoring: z.enum(['31', '31nd', '21', '21x3', '21x3nd']).default(DEFAULT_SCORING),
      /** Record games: off records games as usual but the session is not ranked. A session saved before this field reads as on. */
      recordGames: z.boolean().default(true),
      minimumIsCalculated: z.boolean(),
      /** Only read when minimumIsCalculated is false */
      minimumGames: z.string(),
      expectedPlayers: optionalWhole(1, EXPECTED_ERROR),
      /** True until the QM types a number: Expected players follows the slot budget and saves as null */
      expectedIsAuto: z.boolean(),
      notes: z.string(),
    })
    .extend(sessionFinancialsSchema.shape)
    .superRefine((values, ctx) => {
      const { start, end, courts } = sessionTimes(values)
      const isTime = (value: string | undefined) => timeField.safeParse(value).success
      // Only once the date and both times parse: their own fields carry those errors.
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const sessionError = sessionWindowError(start, end)
        if (sessionError) ctx.addIssue({ code: 'custom', message: sessionError, path: ['endTime'] })
      }
      values.courtLabels.forEach((_, i) => {
        const from = values.courtStarts[i]
        const until = values.courtEnds[i]
        if ((from && !isTime(from)) || (until && !isTime(until))) {
          ctx.addIssue({
            code: 'custom',
            message: 'Enter a valid booking time.',
            path: [from && !isTime(from) ? 'courtStarts' : 'courtEnds', i],
          })
          return
        }
        const court = courts[i]
        if (!court || !Number.isFinite(start) || !Number.isFinite(end)) return
        const error = courtWindowError(court.startsAt, court.openUntil, start, end)
        if (error)
          ctx.addIssue({
            code: 'custom',
            message: error,
            path: [court.startsAt >= end ? 'courtStarts' : 'courtEnds', i],
          })
      })
      // D-2026-12-03-01: never more reserved slots than the confirmed roster leaves free.
      const freeSlots = Math.max(
        0,
        values.courtLabels.length * values.playersPerCourt - rosterCount,
      )
      if (values.reservedSlots > freeSlots)
        ctx.addIssue({
          code: 'custom',
          message: reservedSlotsMaxError(freeSlots),
          path: ['reservedSlots'],
        })
      // The band counts add up to the budget minus the reserved slots (D-2026-12-03-01).
      const slotsError = levelSlotsError(
        values.levelRestriction,
        values.courtLabels.length,
        values.playersPerCourt,
        values.reservedSlots,
      )
      if (slotsError)
        ctx.addIssue({ code: 'custom', message: slotsError, path: ['levelRestriction'] })
      if (values.paymentMode === 'custom' && values.customFeePerHead === null)
        ctx.addIssue({ code: 'custom', message: CUSTOM_FEE_ERROR, path: ['customFeePerHead'] })
      if (!values.minimumIsCalculated) {
        const result = whole(0, MINIMUM_ERROR).safeParse(values.minimumGames)
        if (!result.success)
          ctx.addIssue({ code: 'custom', message: MINIMUM_ERROR, path: ['minimumGames'] })
      }
    })

/** The setup schema with no confirmed roster (a new session, and every static parse). */
export const sessionSetupSchema = sessionSetupSchemaFor()

/** What the fields hold while typing */
export type SessionSetupInput = z.input<typeof sessionSetupSchema>
/** What onSubmit receives (whole numbers parsed; minimumGames still text, see minimumGamesOf) */
export type SessionSetupValues = z.output<typeof sessionSetupSchema>

/** The wizard's three pages and the fields each one validates */
export const PAGE_FIELDS: (keyof SessionSetupInput)[][] = [
  [
    'title',
    'date',
    'startTime',
    'endTime',
    'venue',
    'courtLabels',
    'courtStarts',
    'courtEnds',
    'playersPerCourt',
    'reservedSlots',
    'hostClubPlayerIds',
  ],
  [
    'allowSingles',
    'allowDoubles',
    'requestFormats',
    'levelRestriction',
    'sessionMode',
    'scoring',
    'recordGames',
    'minimumIsCalculated',
    'minimumGames',
    'expectedPlayers',
    'expectedIsAuto',
  ],
  [
    'courtFeePerCourtHour',
    'entranceFeePerHead',
    'shuttles',
    'paymentMode',
    'customFeePerHead',
    'notes',
  ],
]
