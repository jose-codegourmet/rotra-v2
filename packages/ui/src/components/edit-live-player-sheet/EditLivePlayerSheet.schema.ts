import { PLAYING_LEVELS } from '@rotra/data/player/types'
import { HANDICAP_SPOTS, type HandicapSpot } from '@rotra/data/session-roster/handicap'
import { clubNicknameSchema } from '@rotra/ui/forms/club-nickname-form/schema'
import { z } from 'zod'

export const EDIT_LIVE_GAMES_MIN = 0
export const EDIT_LIVE_GAMES_MAX = 99

/**
 * Edit player during a session (D-EDIT-LIVE-PLAYER; mockup change 2026-11-27: the Queue Master
 * edits only these): the club nickname (the same rule as Saved players › Club nickname; every
 * player has it), the games played shown for tonight (0–99), whether the player is present and the
 * handicap spots. During play it also changes the player's level (D-2026-12-14-01). In the
 * preparing mode the sheet shows only the nickname and the handicap; the level, games and presence
 * keep their current values.
 */
export const editLivePlayerSchema = z.object({
  /** Tonight's level (live only, D-2026-12-14-01); null only when the player has none yet */
  level: z.enum(PLAYING_LEVELS).nullable(),
  nickname: clubNicknameSchema.shape.nickname,
  games: z
    .number()
    .int()
    .min(EDIT_LIVE_GAMES_MIN, 'Games played cannot be below 0.')
    .max(EDIT_LIVE_GAMES_MAX, `Games played cannot be above ${EDIT_LIVE_GAMES_MAX}.`),
  present: z.boolean(),
  /** Handicap · tonight (D-2026-11-25-03): every marked spot; empty is No handicap */
  spots: z.array(z.enum(HANDICAP_SPOTS.map((s) => s.code) as [HandicapSpot, ...HandicapSpot[]])),
})

export type EditLivePlayerFormInput = z.input<typeof editLivePlayerSchema>
/** What onSave receives: the level, the trimmed nickname ('' removes it), the games to show, presence and the handicap spots. */
export type EditLivePlayerFormValues = z.output<typeof editLivePlayerSchema>
