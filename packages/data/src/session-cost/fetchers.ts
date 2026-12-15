import { delay } from '../mock/latency'
import type { MockState } from '../mock/store'
import { readMockState } from '../mock/store'
import { sessionIn } from '../mock/transaction'
import { slotCapacity } from '../queue-session/queueSession.rules'
import { realGetSessionCostEstimate } from '../real/financials'
import { isRealDataMode } from '../real/mode'
import { estimateSessionCost } from './sessionCost.rules'

/** Any club's session: public pages read it too. The Queue reads check the session is theirs first. */
export function sessionCostIn(state: MockState, id: string) {
  const session = state.sessions.find((s) => s.id === id),
    saved = state.costEstimates[id]
  if (!session || !saved) return null
  const courts = state.courts.filter((c) => c.sessionId === id && !c.removedAt).length
  const estimate = estimateSessionCost(saved, {
    courts,
    durationMinutes: Math.round((session.scheduledEndAt - session.scheduledStartAt) / 60000),
    // Before anyone joins: the expected count, else the slots (the form's "follows your slots").
    players:
      state.roster.filter((p) => p.sessionId === id).length ||
      session.expectedPlayers ||
      slotCapacity(courts, session.playersPerCourt),
    // D-2026-11-27-01: free roster players leave the break-even head count.
    freePlayers: state.roster.filter((p) => p.sessionId === id && p.isFree).length,
    // #1215: the club absorbs the paying players' discounts.
    discounts: state.roster.flatMap((p) =>
      p.sessionId === id && !p.isFree && p.discount ? [p.discount] : [],
    ),
    inventory: state.inventory.filter((i) => i.clubId === session.clubId),
  })
  const shuttleLines = saved.shuttles.map((line, index) => ({
    ...line,
    id: `${id}-${index}`,
    name: state.inventory.find((i) => i.id === line.inventoryItemId)?.name ?? '',
  }))
  return {
    saved,
    estimate,
    courts,
    durationMinutes: Math.round((session.scheduledEndAt - session.scheduledStartAt) / 60000),
    shuttleLines,
  }
}
export async function getSessionCostEstimate(id: string) {
  if (isRealDataMode()) return realGetSessionCostEstimate(id)
  await delay()
  const state = readMockState()
  sessionIn(state, id)
  return sessionCostIn(state, id)
}
