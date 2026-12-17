import { asQueueMaster } from '../../src/api/sign-in.ts'
import { expect, test } from '../../src/fixtures.ts'
import { QueueMasterApi } from '../../src/sim/api.ts'
import { Engine } from '../../src/sim/engine.ts'
import { config } from '../../src/sim/run.ts'
import { SHAPES } from '../../src/sim/scenario.ts'

test.beforeEach(() => test.setTimeout(10 * 60_000))

/**
 * Defects the simulations found, kept as regression tests once fixed.
 *
 * REG-DEF-01 (fixed): Session done with a match left On court. `dropUnstarted` closed the court
 * usage of a placed, never started match with `released_at` only, which
 * `match_court_usage_release_check` refuses, so POST /finalization answered 500. It now names the
 * Session done command as the release operation. In Auto Queue a freed court is refilled On court
 * at once, so almost every Auto Queue session has such a match at Session done.
 */
test('REG-DEF-01 Session done with a match left On court (never started)', async () => {
  const client = await asQueueMaster()
  const engine = new Engine(
    config({ id: 'REG-DEF-01', scenario: 'Session done with On court', shape: SHAPES.small }),
    new QueueMasterApi(client),
  )
  try {
    await engine.setup()
    await engine.refresh()
    await engine.topUpQueue()
    await engine.refresh()
    const onCourt = engine.queue.matches.filter((m) => m.state === 'on_court')
    expect(onCourt.length, 'Auto Queue placed matches On court').toBeGreaterThan(0)
    const path = `/api/sessions/${engine.sessionId}/finalization`
    const reply = await client.send('POST', path, { commandId: crypto.randomUUID() })
    expect(reply.status, `POST ${path} ${JSON.stringify(reply.body)}`).toBeLessThan(300)
    await engine.refresh()
    expect(
      engine.queue.matches.filter((m) => m.state === 'on_court'),
      'no match is left On court after Session done',
    ).toHaveLength(0)
  } finally {
    await engine.abandon()
    await client.dispose()
  }
})
