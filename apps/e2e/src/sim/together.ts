import { type TestInfo, test } from '@playwright/test'
import { ApiError } from '../api/client.ts'
import { firstFreeStart } from '../api/schedule.ts'
import { asQueueMaster } from '../api/sign-in.ts'
import { readClock } from '../clock.ts'
import { sql } from '../postgres.ts'
import { QueueMasterApi } from './api.ts'
import { Engine, finishRunningSessions, SimClock } from './engine.ts'
import { conclude } from './run.ts'
import type { SimConfig } from './scenario.ts'

const MINUTE = 60_000

/**
 * Several clubs' Queue Sessions live at once (a club runs one session at a time, so each config
 * goes to its own seeded club: the first config to club 1, the second to club 2, and so on).
 *
 * Every server has one clock, so the sessions share it: they all start at the same planned minute,
 * every live session takes its Queue Master step at the same time, and the clock then moves to the
 * earliest minute any of them needs. A session that reaches its end gets Session done there, while
 * the others keep playing.
 *
 * On top of each session's own pass rules (src/sim/outcome.ts), it checks that the clubs stay apart:
 * - a Queue Master cannot read or change another club's session, and never sees it in the list;
 * - Session done in one club leaves the other sessions Active;
 * - a finished session keeps no player holds.
 *
 * No watch mode here (E2E_WATCH is ignored): three Queue Master browsers open at once flooded the
 * Go API with GET /api/sync until it stopped answering. See docs/regression.md.
 */
export async function simulateTogether(cfgs: SimConfig[], testInfo: TestInfo = test.info()) {
  const started = Date.now()
  const clock = new SimClock()
  const clients = []
  const engines: Engine[] = []
  try {
    for (const [club] of cfgs.entries()) clients.push(await asQueueMaster(club))
    const apis = clients.map((client) => new QueueMasterApi(client))

    // One planned start for all, clear of every session these clubs already have.
    for (const api of apis) await finishRunningSessions(api)
    const busy = (await Promise.all(apis.map((api) => api.busyWindows()))).flat()
    const longest = Math.max(...cfgs.map((cfg) => cfg.shape.hours)) * 60 * MINUTE
    const base = (await readClock('queue')).nowMs
    const startAt = firstFreeStart(busy, base + 5 * MINUTE, longest + MINUTE)

    for (const [club, cfg] of cfgs.entries()) {
      engines.push(new Engine({ ...cfg, startAt }, apis[club] as QueueMasterApi, clock))
      console.log(
        `[sim] ${cfg.id} ${cfg.scenario} · club ${club + 1} · seed=${cfg.seed} shape=${cfg.shape.name} strategy=${cfg.strategy}`,
      )
    }

    await all(engines.map((engine) => engine.prepare()))
    for (const engine of engines) await engine.start()
    await checkClubsApart(engines, 'after Start session')

    const live = new Set(engines)
    for (let guard = 0; guard < 20_000 && live.size; guard++) {
      const stepped = [...live]
      const nexts = await all(stepped.map((engine) => engine.tick()))
      for (const [i, engine] of stepped.entries()) {
        if (nexts[i] !== null) continue
        await engine.finish()
        live.delete(engine)
        await checkSessionDoneAlone(engine, [...live])
        await checkClubsApart(engines, `after Session done of ${engine.cfg.id}`)
      }
      const due = nexts.filter((next): next is number => next !== null)
      if (!live.size || !due.length) break
      // The clock moves once; each engine then only takes the new minute.
      for (const engine of live) await engine.advanceTo(Math.min(...due))
    }
    if (live.size) throw new Error(`[sim] ${live.size} session(s) never reached their end`)
  } catch (error) {
    const text = `ERROR ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
    for (const engine of engines) {
      engine.lines.push(text)
      await testInfo.attach(`${engine.cfg.id}-seed-${engine.cfg.seed}.log`, {
        body: [`seed=${engine.cfg.seed} scenario=${engine.cfg.id}`, ...engine.lines].join('\n'),
        contentType: 'text/plain',
      })
    }
    throw error
  } finally {
    for (const engine of engines) await engine.abandon()
    for (const client of clients) await client.dispose()
  }

  const results: Awaited<ReturnType<typeof conclude>>[] = []
  for (const engine of engines) results.push(await conclude(engine, testInfo, started))
  const failed = results.filter((result) => result.failures.length)
  if (failed.length)
    throw new Error(failed.map((result) => result.text.split('--- match log ---')[0]).join('\n'))
  return engines.map((engine, i) => ({ engine, outcome: results[i]?.outcome }))
}

/** Like Promise.all, but waits for every one to settle before the first error is thrown. */
async function all<T>(tasks: Promise<T>[]) {
  const settled = await Promise.allSettled(tasks)
  const failed = settled.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
  return settled.map((result) => (result as PromiseFulfilledResult<T>).value)
}

/** Every Queue Master against every other club's session: no read, no write, not in the list. */
async function checkClubsApart(engines: Engine[], when: string) {
  for (const mine of engines)
    for (const theirs of engines) {
      if (mine === theirs) continue
      const other = theirs.cfg.id
      const id = theirs.sessionId
      const refused = async (what: string, call: () => Promise<unknown>) => {
        try {
          await call()
          mine.fail(`${when}: this club's Queue Master could ${what} of ${other}`)
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
          mine.check(
            error.status === 403 || error.status === 404,
            `${when}: ${what} of ${other} answered ${error.status}, not 403 or 404`,
          )
        }
      }
      await refused('read the session', () => mine.api.readSession(id))
      await refused('read the roster', () => mine.api.readRoster(id))
      await refused('read the queue', () => mine.api.readQueue(id))
      // Auto Queue is already on there, so a wrongly accepted call changes nothing.
      await refused('set the court fill mode', () => mine.api.setCourtFillMode(id, 'auto'))
      const listed = (await mine.api.listSessions()).some((session) => session.id === id)
      mine.check(!listed, `${when}: the session of ${other} is in this club's session list`)
    }
  for (const engine of engines) engine.log(`clubs apart · ${when}`)
}

/** Session done in one club: its holds are gone, and every other live session is still Active. */
async function checkSessionDoneAlone(done: Engine, live: Engine[]) {
  const holds = sql(
    `SELECT count(*) FROM active_player_holds WHERE session_id = :'session'::uuid`,
    'app',
    { session: done.sessionId },
  )
  done.check(holds === '0', `${holds} player hold(s) left after Session done`)
  for (const engine of live) {
    await engine.refresh()
    engine.check(
      engine.session.session.state === 'active',
      `Session done of ${done.cfg.id} left this session ${engine.session.session.state}`,
    )
  }
}
