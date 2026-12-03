import type { Engine } from './engine.ts'

export type PlayerOutcome = {
  id: string
  name: string
  minutesPresent: number
  wholeSession: boolean
  target: number
  actual: number
  tally: number
  /** Games played that count for nobody: invalid matches, and substitutions credited elsewhere. */
  uncounted: number
  /** Minutes the player spent in those matches; the pass rule takes them off `minutesPresent`. */
  uncountedMinutes: number
  /** Matches played: every decided match they took part in, counted for them or not (the fairness check). */
  played: number
}

export type Outcome = {
  minimum: number
  players: PlayerOutcome[]
  failures: string[]
}

/**
 * The minimum-games OUTCOME of one run, from the app's own reads:
 * - counted games: the result snapshot's standings after Session done (the app's counting rule),
 *   cross-checked against this run's own tally of what it did;
 * - the minimum: the session's own `minimumGames` (never computed here).
 *
 * 1. PASS RULE (owner decisions, D-2026-12-03-01): everyone reaches
 *    floor(minimum × (minutesPresent − uncountedMinutes) ÷ sessionMinutes), where uncountedMinutes are
 *    the minutes the player spent in matches that counted for nobody for them (an invalid match, or a
 *    match they were in under a substitution that gave them no credit).
 * 2. Fairness (owner decision, D-2026-12-03-03): among players Present the whole session, matches
 *    played differ by at most 2. Matches played include those that gave the player no game (invalid,
 *    or a substitution not credited to them). A check of the simulation only.
 * 3. The done-review's below-minimum list is exactly the players with counted games < minimum.
 * 4. Invalid matches give nobody games; substitution credit follows the choice; no double credit
 *    (the tally counts exactly that, so any difference is a mismatch).
 */
export function evaluate(engine: Engine): Outcome {
  const failures: string[] = []
  const minimum = engine.session.session.minimumGames
  const app = new Map((engine.standings ?? []).map((r) => [r.sessionPlayerId, r.games]))
  const tally = engine.tally()
  const players = engine.roster.map((p): PlayerOutcome => {
    const minutesPresent = engine.minutesPresent(p.id)
    const lost = uncounted(engine, p.id)
    return {
      id: p.id,
      name: engine.name(p.id),
      minutesPresent,
      wholeSession: engine.presentWholeSession(p.id),
      target: Math.floor(
        (minimum * Math.max(0, minutesPresent - lost.minutes)) / engine.sessionMinutes,
      ),
      actual: app.get(p.id) ?? 0,
      tally: tally.get(p.id) ?? 0,
      uncounted: lost.matches,
      uncountedMinutes: lost.minutes,
      played: matchesPlayed(engine, p.id),
    }
  })

  const mismatched = players.filter((p) => p.actual !== p.tally)
  if (mismatched.length)
    failures.push(
      `counted games differ from the run's tally: ${mismatched
        .map((p) => `${p.name} app=${p.actual} tally=${p.tally}`)
        .join(', ')}`,
    )
  const totalApp = [...app.values()].reduce((a, b) => a + b, 0)
  const totalTally = [...tally.values()].reduce((a, b) => a + b, 0)
  if (totalApp !== totalTally)
    failures.push(`total counted games: app ${totalApp}, tally ${totalTally}`)

  const short = players.filter((p) => p.actual < p.target)
  if (short.length)
    failures.push(
      `PASS RULE: ${short.length} player(s) below floor(minimum × (minutesPresent − uncountedMinutes) ÷ ${engine.sessionMinutes}): ${short
        .map(
          (p) =>
            `${p.name} present=${p.minutesPresent}m target=${p.target} actual=${p.actual} uncounted=${p.uncounted} uncountedMinutes=${p.uncountedMinutes}m`,
        )
        .join('; ')}`,
    )

  const whole = players.filter((p) => p.wholeSession)
  if (whole.length > 1) {
    const played = whole.map((p) => p.played)
    const spread = Math.max(...played) - Math.min(...played)
    if (spread > 2)
      failures.push(
        `fairness: games of players present the whole session spread ${spread} (> 2), counting matches played (uncounted included): ${whole
          .map((p) => `${p.name}=${p.played}`)
          .join(' ')}`,
      )
  }

  const listed = new Set((engine.review?.belowMinimum ?? []).map((p) => p.sessionPlayerId))
  const below = new Set(players.filter((p) => p.actual < minimum).map((p) => p.id))
  const extra = [...listed].filter((id) => !below.has(id))
  const missing = [...below].filter((id) => !listed.has(id))
  if (extra.length || missing.length)
    failures.push(
      `done-review below-minimum list differs: listed but not below [${extra.map((id) => engine.name(id))}], ` +
        `below but not listed [${missing.map((id) => engine.name(id))}]`,
    )
  for (const row of engine.review?.belowMinimum ?? []) {
    const p = players.find((x) => x.id === row.sessionPlayerId)
    if (p && p.actual !== row.games)
      failures.push(`done-review says ${p.name} has ${row.games} games, standings say ${p.actual}`)
  }

  for (const d of engine.decided.filter((x) => x.kind === 'invalid')) {
    const subs = engine.subs.filter((s) => s.matchId === d.matchId)
    if (subs.some((s) => s.credit !== 'none'))
      engine.log(`#${d.matchNo} invalid with a credited substitution: credit must not count`)
  }
  return { minimum, players, failures }
}

/** The failure report: run identity, every short player, then the compact match log. */
export function report(engine: Engine, outcome: Outcome, failures: string[]) {
  const { cfg } = engine
  const head = [
    `seed=${cfg.seed} scenario=${cfg.id} ${cfg.scenario} shape=${cfg.shape.name} strategy=${cfg.strategy}`,
    `minimum=${outcome.minimum} sessionMinutes=${engine.sessionMinutes} players=${engine.roster.length}`,
    ...failures.map((f) => `FAIL ${f}`),
    'player  present  target  actual  tally  uncounted  uncountedMin  played  whole',
    ...outcome.players
      .filter((p) => p.actual < p.target || p.actual !== p.tally || failures.length)
      .map(
        (p) =>
          `${p.name.padEnd(6)}  ${String(p.minutesPresent).padStart(6)}m  ${String(p.target).padStart(6)}  ${String(p.actual).padStart(6)}  ${String(p.tally).padStart(5)}  ${String(p.uncounted).padStart(9)}  ${String(p.uncountedMinutes).padStart(11)}m  ${String(p.played).padStart(6)}  ${p.wholeSession ? 'yes' : 'no'}`,
      ),
  ]
  return [...head, '--- match log ---', ...engine.lines].join('\n')
}

/**
 * Matches this player took part in that give them no game (invalid, or a substitution not credited to
 * them), and the minutes they spent in them: from the match's start or their substitution in, to its
 * end or their substitution out, inside the planned window.
 */
function uncounted(engine: Engine, id: string) {
  let matches = 0,
    minutes = 0
  for (const d of engine.decided) {
    const subs = engine.subs.filter((s) => s.matchId === d.matchId).sort((a, b) => a.t - b.t)
    const inLineup = d.lineup.includes(id) || subs.some((s) => s.outId === id)
    if (!inLineup) continue
    let lost = d.kind === 'invalid'
    if (!lost && subs.some((s) => s.inId === id || s.outId === id))
      lost = !subs.some(
        (s) =>
          (s.credit === 'incoming' && s.inId === id) || (s.credit === 'outgoing' && s.outId === id),
      )
    if (!lost) continue
    matches++
    minutes += minutesIn(engine, d, subs, id)
  }
  return { matches, minutes }
}

/** The player's minutes on court in one decided match, walking its substitutions in time order. */
function minutesIn(engine: Engine, d: Engine['decided'][number], subs: Engine['subs'], id: string) {
  const startedAt = engine.match(d.matchId)?.startedAt
  const start = startedAt == null ? d.t : Math.round(engine.minuteOf(startedAt))
  const first = subs.find((s) => s.inId === id || s.outId === id)
  let on = first ? first.outId === id : d.lineup.includes(id),
    from = start,
    total = 0
  const clip = (a: number, b: number) =>
    Math.max(0, Math.min(b, engine.sessionMinutes) - Math.max(a, 0))
  for (const s of subs) {
    if (s.outId === id && on) {
      total += clip(from, s.t)
      on = false
    } else if (s.inId === id && !on) {
      from = s.t
      on = true
    }
  }
  if (on) total += clip(from, d.t)
  return total
}

/** Matches played: decided matches (completed or invalid) the player was in at any point, credited or not. */
function matchesPlayed(engine: Engine, id: string) {
  return engine.decided.filter(
    (d) =>
      d.lineup.includes(id) ||
      engine.subs.some((s) => s.matchId === d.matchId && (s.outId === id || s.inId === id)),
  ).length
}
