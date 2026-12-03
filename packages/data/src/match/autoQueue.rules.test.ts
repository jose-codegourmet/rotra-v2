import { describe, expect, it } from 'vitest'
import { createConsoleFixtures } from '../fixtures/consoleSessions'
import type { QueueSession } from '../queue-session/queueSession.types'
import { generateAutoQueueMatches } from './autoQueue.rules'
import savedStates from './autoQueue.savedStates.json'
import type { AutoQueueMode } from './autoQueue.types'
import { allPlayers } from './match.rules'
import type { MatchLineup } from './match.types'

const now = 1800000000000
function scenario() {
  const { session, ...ctx } = createConsoleFixtures(now)
  return { session, ctx, now, rng: () => 0.8 }
}
describe('Auto Queue generation', () => {
  it('excludes in-play players outside Plan Ahead and never mutates source records', () => {
    const input = scenario(),
      before = structuredClone(input.ctx)
    const playing = input.ctx.matches.filter((m) => m.state === 'active').flatMap(allPlayers)
    for (const mode of ['available', 'wait', 'fewest'] as const) {
      const result = generateAutoQueueMatches({ ...input, mode, limit: 6 })
      expect(result.error).toBeNull()
      expect(result.matches.flatMap(allPlayers).some((id) => playing.includes(id))).toBe(false)
    }
    expect(input.ctx).toEqual(before)
  })
  it('Plan Ahead uses available players first and includes dependencies when needed', () => {
    const input = scenario()
    input.ctx.roster = input.ctx.roster.map((p, i) => ({ ...p, present: i < 5 }))
    const available = generateAutoQueueMatches({ ...input, mode: 'available', limit: 2 })
    // D-2026-11-13-07: the present player already in a waiting match is left out and said so.
    expect(available.error).toBe(
      'Made 0 of 2: not enough free players for another match · 1 player is already in the Main Queue',
    )
    // Queued players stay out of Plan Ahead too; with an empty Main Queue it reaches the players in play.
    const ahead = generateAutoQueueMatches({
      ...input,
      ctx: { ...input.ctx, matches: input.ctx.matches.filter((m) => m.state !== 'waiting') },
      mode: 'ahead',
      limit: 2,
    })
    expect(ahead.error).toBeNull()
    expect(ahead.matches.flatMap(allPlayers)).toContain(input.ctx.roster[4]?.id)
  })
  it('reuses players in later matches and observes enabled formats', () => {
    const input = scenario()
    input.ctx.roster = input.ctx.roster.slice(4, 9).filter((p) => p.present)
    input.ctx.matches = []
    const result = generateAutoQueueMatches({ ...input, mode: 'available', limit: 6 })
    expect(result.matches).toHaveLength(6)
    expect(result.stopReason).toBe('Made 6 of 6 matches.')
    expect(new Set(result.matches.flatMap(allPlayers)).size).toBe(4)
    expect(result.matches.every((m) => m.format === 'doubles')).toBe(true)
  })
  it('distinguishes longest wait from fewest completed games with stable ties', () => {
    const input = scenario()
    const players = input.ctx.roster
      .slice(0, 4)
      .map((p) => ({ ...p, present: true, presentChangedAt: now - 3600000 }))
    input.ctx.roster = players
    const completed = input.ctx.matches.find((m) => m.state === 'completed')!
    input.ctx.matches = [
      {
        ...completed,
        format: 'singles',
        teamA: [players[0]!.id],
        teamB: [players[1]!.id],
        substitutions: [],
        endedAt: now - 1200000,
      },
    ]
    input.ctx.roster[2]!.presentChangedAt = now - 600000
    input.ctx.roster[3]!.presentChangedAt = now - 600000
    input.session.allowSingles = true
    input.session.allowDoubles = false
    const wait = generateAutoQueueMatches({ ...input, mode: 'wait', limit: 1 })
    const fewest = generateAutoQueueMatches({ ...input, mode: 'fewest', limit: 1 })
    // Fresh faces (D-2026-11-25-01): players 0 and 1 just played each other, so the longest-waiting
    // player gets the next most due player who isn't from their last game.
    expect(allPlayers(wait.matches[0]!)).toEqual([players[0]!.id, players[2]!.id])
    expect(wait.matches[0]?.reason).toBe('Longest wait · Avoided repeat opponents')
    expect(allPlayers(fewest.matches[0]!)).toEqual(players.slice(2).map((p) => p.id))
    expect(generateAutoQueueMatches({ ...input, mode: 'fewest', limit: 1 })).toEqual(fewest)
  })
  it('accounts for Main Queue and retained drafts without counting other tabs', () => {
    const input = scenario()
    input.ctx.roster = input.ctx.roster.slice(0, 6).map((p) => ({ ...p, present: true }))
    input.ctx.matches = []
    input.session.allowSingles = true
    input.session.allowDoubles = false
    const first = generateAutoQueueMatches({ ...input, mode: 'fewest', limit: 1 })
    const next = generateAutoQueueMatches({
      ...input,
      mode: 'fewest',
      limit: 1,
      retained: first.matches,
    })
    expect(allPlayers(next.matches[0]!)).not.toEqual(allPlayers(first.matches[0]!))
  })
  it('never counts players already in the Main Queue and says how many were left out (D-2026-11-13-07)', () => {
    const input = scenario()
    const players = input.ctx.roster.slice(0, 6).map((p) => ({ ...p, present: true }))
    input.ctx.roster = players
    const waiting = input.ctx.matches.find((m) => m.state === 'waiting')!
    input.ctx.matches = [
      {
        ...waiting,
        format: 'singles',
        teamA: [players[0]!.id],
        teamB: [players[1]!.id],
        substitutions: [],
      },
    ]
    for (const mode of ['available', 'ahead', 'wait', 'fewest'] as const) {
      const result = generateAutoQueueMatches({ ...input, mode, limit: 2 })
      const used = result.matches.flatMap(allPlayers)
      expect(used).not.toContain(players[0]!.id)
      expect(used).not.toContain(players[1]!.id)
    }
    input.session.allowSingles = false
    const short = generateAutoQueueMatches({ ...input, mode: 'available', limit: 2 })
    expect(short.matches).toHaveLength(2)
    expect(short.stopReason).toBe('Made 2 of 2 matches.')
    input.ctx.roster = players.slice(0, 5)
    const none = generateAutoQueueMatches({ ...input, mode: 'available', limit: 2 })
    expect(none.error).toBe(
      'Made 0 of 2: not enough free players for another match · 2 players are already in the Main Queue',
    )
  })
  it('fails clearly when both formats are disabled', () => {
    const input = scenario()
    input.session.allowSingles = input.session.allowDoubles = false
    expect(generateAutoQueueMatches({ ...input, mode: 'available', limit: 2 }).error).toContain(
      'both off',
    )
  })
})

describe('Catch Up', () => {
  function catchUp() {
    const input = scenario()
    input.ctx.roster = input.ctx.roster.slice(0, 4).map((p) => ({ ...p, present: true }))
    const template = input.ctx.matches.find((m) => m.state === 'completed')!
    const ids = input.ctx.roster.map((p) => p.id)
    input.ctx.matches = [
      {
        ...template,
        id: 'catch-1',
        format: 'doubles',
        teamA: ids.slice(0, 2),
        teamB: ids.slice(2),
        substitutions: [],
      },
      {
        ...template,
        id: 'catch-2',
        format: 'singles',
        teamA: [ids[2]!],
        teamB: [ids[3]!],
        substitutions: [],
      },
    ]
    return { ...input, mode: 'catchup' as const, catchUpTarget: 2, limit: 6 }
  }
  it('prioritizes lagging players and allows above-target fillers without changing played games', () => {
    const input = catchUp(),
      before = structuredClone(input.ctx.matches)
    const result = generateAutoQueueMatches(input)
    expect(result.matches).toHaveLength(1)
    expect(result.remainingShortfall).toBe(0)
    expect(result.stopReason).toBe(
      `Everyone available reaches ${input.catchUpTarget} game${input.catchUpTarget === 1 ? '' : 's'} with these matches.`,
    )
    expect(input.ctx.matches).toEqual(before)
  })
  it('stops without a match when everyone is already at the target', () => {
    const input = catchUp()
    input.catchUpTarget = 1
    expect(generateAutoQueueMatches(input).matches).toHaveLength(0)
    expect(generateAutoQueueMatches(input).stopReason).toBe(
      `Everyone available reaches ${input.catchUpTarget} game${input.catchUpTarget === 1 ? '' : 's'} with these matches.`,
    )
  })
  it('takes current queued assignments into account and updates after deletion', () => {
    const input = catchUp()
    const queued = {
      ...input.ctx.matches[0]!,
      id: 'waiting',
      state: 'waiting' as const,
      decision: null,
    }
    input.ctx.matches.push(queued)
    expect(generateAutoQueueMatches(input).matches).toHaveLength(0)
    input.ctx.matches.pop()
    expect(generateAutoQueueMatches(input).matches).toHaveLength(1)
  })
  it('reuses players who are further behind and stops at the explicit cap', () => {
    const input = catchUp()
    input.catchUpTarget = 10
    input.limit = 2
    const result = generateAutoQueueMatches(input)
    expect(result.matches).toHaveLength(2)
    expect(result.stopReason).toBe(
      'Made 2 of 2 matches. 26 more games are still needed to reach 10.',
    )
    expect(result.remainingShortfall).toBeGreaterThan(0)
  })
  it('explains inability to progress and never uses in-play fillers', () => {
    const input = catchUp()
    input.ctx.roster = input.ctx.roster.slice(0, 3)
    const result = generateAutoQueueMatches(input)
    expect(result.matches).toHaveLength(0)
    expect(result.stopReason).toBe(
      'Made 0 of 6: not enough free players for another match. 2 more games are still needed to reach 2.',
    )
  })
  it('requires an explicit positive whole-number target', () => {
    for (const target of [undefined, 0, 1.5, NaN]) {
      expect(generateAutoQueueMatches({ ...catchUp(), catchUpTarget: target }).error).toContain(
        'Enter a whole number of games, 1 or more.',
      )
    }
  })
})

// Saved states rebuilt from regression session logs (the unit-2 replay): the state just before one
// Generate matches call. D-2026-12-03-01: an exhausted player below fair share (minimum × time
// Present ÷ session length, not floored) ranks as rested; at or above it, after rested players.
// Go has no turn order, so these first-draft checks run against the TypeScript generator only; the
// rested-for-turn test itself is a shared rule (`match/restedForTurn` cases, both languages).
describe('Whose turn on saved regression states (D-2026-12-03-01)', () => {
  type Saved = (typeof savedStates)[keyof typeof savedStates]
  const run = (s: Saved) => {
    const session = {
      id: 's',
      allowSingles: false,
      allowDoubles: true,
      sessionMode: 'casual',
      minimumGames: s.minimumGames,
      startedAt: 0,
      scheduledStartAt: 0,
      scheduledEndAt: s.sessionMinutes * 60_000,
      scoring: null,
    } as unknown as QueueSession
    const ctx = {
      roster: s.roster,
      matches: s.matches,
      courts: [],
      now: s.now,
    } as unknown as Parameters<typeof generateAutoQueueMatches>[0]['ctx']
    const out = generateAutoQueueMatches({
      session,
      ctx,
      mode: s.mode as AutoQueueMode,
      limit: 2,
      now: s.now,
      rng: () => 0.5,
    })
    expect(out.error).toBeNull()
    return out.matches.map((d) => allPlayers(d).sort().join(','))
  }
  it('B t=111 (Small): P12, exhausted only by the uncredited sub-in, is below 3.7 and goes in the first draft', () => {
    expect(run(savedStates['B t=111'])).toEqual(['P06,P10,P11,P12', 'P03,P04,P07,P09'])
  })
  it('A t=87 (REG-09 random mix #2): P07 and P08 are exhausted at 4 games ≥ 3.87; the logged draft stands', () => {
    expect(run(savedStates['A t=87'])[0]).toBe('P01,P04,P05,P16')
  })
  it('A t=34 (REG-09 random mix #2): exhausted players at 2 games ≥ 1.51; the logged draft stands', () => {
    expect(run(savedStates['A t=34'])[0]).toBe('P05,P06,P17,P18')
  })
})

// Plan Ahead's pool has players still on a court. Their game in progress counts toward games in a
// row, so it counts as a game in the fair-share test too (D-2026-12-03-01): casual, 120 min, minimum
// 4, minute 60. Zoe, Amy, Ben and Dan played 30–45 and are Playing since 46 (2 in a row, 1 counted
// + 1 in progress = 2, at their share of 4 × 60 ÷ 120 = 2): exhausted. R1–R4 played twice early and
// rested since: they go first, though their load (2) is above the players on court (1).
describe('Whose turn in Plan Ahead: a game in progress counts toward fair share', () => {
  it('ranks an exhausted player in their second game in a row after rested players', () => {
    const M = 60_000
    const done = (no: number, ids: string[], from: number, to: number) => ({
      id: `m${no}`,
      sessionId: 's',
      matchNo: no,
      state: 'completed',
      format: 'doubles',
      queuePosition: no,
      origin: 'auto',
      manualProtected: false,
      teamA: ids.slice(0, 2),
      teamB: ids.slice(2),
      courtIds: ['c1'],
      placedAt: from * M,
      startedAt: from * M,
      endedAt: to * M,
      substitutions: [],
      decision: {
        kind: 'completed',
        winningTeam: 'A',
        teamAScore: null,
        teamBScore: null,
        confirmedAt: to * M,
      },
    })
    const court = ['Zoe', 'Amy', 'Ben', 'Dan'],
      rested = ['R1', 'R2', 'R3', 'R4']
    const matches = [
      done(1, rested, 0, 14),
      done(2, rested, 15, 29),
      done(3, court, 30, 45),
      { ...done(4, court, 46, 0), state: 'active', endedAt: null, decision: null },
    ]
    const roster = [...court, ...rested].map((id, i) => ({
      id,
      sessionId: 's',
      present: true,
      presentChangedAt: null,
      level: 'intermediate_mid',
      confirmedAt: i,
    }))
    const session = {
      id: 's',
      allowSingles: false,
      allowDoubles: true,
      sessionMode: 'casual',
      minimumGames: 4,
      startedAt: 0,
      scheduledStartAt: 0,
      scheduledEndAt: 120 * M,
      scoring: '21',
    } as unknown as QueueSession
    const out = generateAutoQueueMatches({
      session,
      ctx: { roster, matches, courts: [], now: 60 * M } as unknown as Parameters<
        typeof generateAutoQueueMatches
      >[0]['ctx'],
      mode: 'ahead',
      limit: 1,
      now: 60 * M,
      rng: () => 0.5,
    })
    expect(out.error).toBeNull()
    expect(allPlayers(out.matches[0] as MatchLineup).sort()).toEqual(rested)
  })
})
