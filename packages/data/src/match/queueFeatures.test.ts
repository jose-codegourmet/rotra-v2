import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createConsoleFixtures } from '../fixtures/consoleSessions'
import { setMockLatencyEnabled } from '../mock/latency'
import { mockStore, readMockState } from '../mock/store'
import { startSession } from '../queue-session/mutations'
import { queueCardStatus } from './beforeStart.rules'
import { startMatch } from './control'
import { allPlayers, matchStatus, waitingMatches } from './match.rules'
import type { MatchFormat } from './match.types'
import {
  clearQueue,
  makeMatch,
  matchContext,
  moveMatch,
  regenerateQueue,
  removeWaitingMatch,
} from './queue.mutations'
import { arrangeToBalance, balanceTeams, generateMatches, previewMakeMatch } from './queue.rules'
import { matchesPlayerText, queueSearchHitCount } from './queueSearch.rules'

const fixture = createConsoleFixtures()
let restoreLatency: () => void
beforeEach(() => {
  restoreLatency = setMockLatencyEnabled(false)
  mockStore.reset()
  mockStore.update((s) => {
    s.sessions = [structuredClone(fixture.session)]
    s.roster = structuredClone(fixture.roster)
    s.courts = structuredClone(fixture.courts)
    s.matches = structuredClone(fixture.matches)
  })
})
afterEach(() => restoreLatency())

describe('make match preview', () => {
  it.each([
    [2, 'singles'],
    [3, 'fun_1v2'],
    [4, 'doubles'],
    [6, 'fun_3v3'],
    [8, 'fun_4v4'],
    [10, 'fun_5v5'],
  ] as [
    number,
    MatchFormat,
  ][])('keeps pick order and reuses balancing for %s players', (count, format) => {
    const selected = fixture.roster.slice(0, count)
    const preview = previewMakeMatch(selected, format)
    expect([...preview.lineup.teamA, ...preview.lineup.teamB]).toEqual(selected.map((p) => p.id))
    expect(arrangeToBalance(selected, format).lineup).toEqual(balanceTeams(selected, format))
    expect(preview.difference).toBe(Math.abs(preview.levelA - preview.levelB))
  })
  it('adds the confirmed lineup to the end of the waiting queue', async () => {
    const selected = fixture.roster.slice(4, 8)
    const lineup = previewMakeMatch(selected, 'doubles').lineup
    const result = await makeMatch({
      sessionId: fixture.session.id,
      selection: selected.map((p) => p.id),
      lineup,
    })
    expect(result.data).toMatchObject({ ...lineup, state: 'waiting', manualProtected: true })
    expect(result.data.queuePosition).toBeGreaterThan(
      Math.max(...fixture.matches.filter((m) => m.state === 'waiting').map((m) => m.queuePosition)),
    )
  })
})
describe('prepared matches (#1218)', () => {
  const sessionId = fixture.session.id
  const ids = fixture.roster.map((p) => p.id)
  const add = (from: number) => makeMatch({ sessionId, selection: ids.slice(from, from + 4) })
  const queue = () =>
    waitingMatches(matchContext(readMockState(), sessionId).matches).sort(
      (a, b) => a.queuePosition - b.queuePosition,
    )
  beforeEach(() => {
    const now = Date.now()
    mockStore.update((s) => {
      const session = s.sessions[0]!
      session.state = 'prepared'
      session.startedAt = null
      session.scheduledStartAt = now
      session.scheduledEndAt = now + 3 * 3600000
      // Auto Queue is on and every court is free: still nothing may be placed before Start.
      session.courtFillMode = 'auto'
      s.matches = []
      for (const p of s.roster) p.present = false
      for (const c of s.courts) {
        c.startsAt = undefined
        c.openUntil = null
      }
    })
  })

  it('adds, reorders, removes and clears before Start, with nobody present and nothing placed', async () => {
    const a = (await add(0)).data
    // By hand a player may be in more than one prepared match.
    const b = (await add(2)).data
    expect(readMockState().matches.map((m) => [m.state, m.courtIds])).toEqual([
      ['waiting', []],
      ['waiting', []],
    ])
    await moveMatch({ sessionId, matchId: b.id, toIndex: 0 })
    expect(queue().map((m) => m.id)).toEqual([b.id, a.id])
    await removeWaitingMatch({ sessionId, matchId: b.id })
    expect(queue().map((m) => m.id)).toEqual([a.id])
    expect((await clearQueue(sessionId)).data).toBe(1)
    expect(readMockState().matches).toEqual([])
  })

  it('keeps courts, Start match and Regenerate closed before Start', async () => {
    const match = (await add(0)).data
    await expect(
      startMatch({
        matchId: match.id,
        courtIds: [fixture.courts[0]!.id],
        operationId: 'before-start',
      }),
    ).rejects.toThrow()
    await expect(regenerateQueue(sessionId)).rejects.toThrow('Start the session first.')
    expect(queue()).toEqual([match])
  })

  it('carries them into the Main Queue once, in order, and flags who is not present', async () => {
    const first = (await add(0)).data
    const second = (await add(4)).data
    await moveMatch({ sessionId, matchId: second.id, toIndex: 0 })
    mockStore.update((s) => {
      for (const p of s.roster) p.present = p.id !== first.teamA[0]
    })
    const prepared = queue()
    await startSession(sessionId)
    expect(queue()).toEqual(prepared)
    expect(queue().map((m) => m.id)).toEqual([second.id, first.id])
    const ctx = matchContext(readMockState(), sessionId)
    expect(matchStatus(second, ctx).kind).not.toBe('needs-attention')
    expect(matchStatus(first, ctx).kind).toBe('needs-attention')
    // A second Start is refused and adds nothing.
    await expect(startSession(sessionId)).rejects.toThrow()
    expect(queue()).toEqual(prepared)
  })

  it('generates from the confirmed roster, present or not, without anyone already prepared or without a level', async () => {
    const taken = allPlayers((await add(0)).data)
    mockStore.update((s) => {
      s.roster.find((p) => p.id === ids[4])!.level = null
    })
    const { roster, matches } = matchContext(readMockState(), sessionId)
    const session = readMockState().sessions[0]!
    const generate = (from: typeof roster) => generateMatches(session, from, matches, 1, () => 0.5)
    const picked = generate(roster).matches.flatMap(allPlayers)
    expect(picked).toHaveLength(4)
    for (const id of [...taken, ids[4]!]) expect(picked).not.toContain(id)
    const few = roster.filter((p) => taken.includes(p.id))
    expect(generate(few).error).toBe('Not enough free players.')
  })

  it('shows no status before Start unless someone left the roster', async () => {
    const match = (await add(0)).data
    const session = readMockState().sessions[0]!
    const ctx = matchContext(readMockState(), sessionId)
    expect(queueCardStatus(match, session, ctx)).toEqual({ kind: 'blocked', reason: '' })
    const without = { ...ctx, roster: ctx.roster.filter((p) => p.id !== match.teamA[0]) }
    expect(queueCardStatus(match, session, without).kind).toBe('needs-attention')
    expect(queueCardStatus(match, { state: 'active' }, ctx)).toEqual(matchStatus(match, ctx))
  })
})
describe('clear and search', () => {
  it('removes waiting matches only and returns the count, then does nothing', async () => {
    const before = readMockState().matches
    const expected = before.filter((m) => m.state === 'waiting').length
    const keep = before.filter((m) => m.state !== 'waiting')
    expect((await clearQueue(fixture.session.id)).data).toBe(expected)
    expect(readMockState().matches).toEqual(keep)
    const snapshot = structuredClone(readMockState())
    expect((await clearQueue(fixture.session.id)).data).toBe(0)
    expect(readMockState()).toEqual(snapshot)
  })
  it('matches full name and nickname without modifying the queue', () => {
    const match = fixture.matches.find((m) => m.state === 'waiting')!
    const roster = structuredClone(fixture.roster)
    const player = roster.find((p) => p.id === match.teamA[0])!
    player.nicknameSnapshot = 'Quick Bird'
    const before = structuredClone(match)
    expect(matchesPlayerText(match, roster, ' QUICK bird ')).toBe(true)
    expect(matchesPlayerText(match, roster, player.nameSnapshot.toUpperCase())).toBe(true)
    expect(queueSearchHitCount([match], roster, 'unknown')).toBe(0)
    expect(match).toEqual(before)
  })
})
