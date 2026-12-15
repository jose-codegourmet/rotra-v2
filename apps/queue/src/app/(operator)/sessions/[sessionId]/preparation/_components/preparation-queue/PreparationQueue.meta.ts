import type { ComponentMeta } from '@rotra/ui/meta'

export const preparationQueueMeta = {
  name: 'PreparationQueue',
  description:
    'Q-PREPARE › Main Queue container (#1218): prepared matches before Start. The live QueueView, MatchLineup, SuggestMatch, AutoQueue, PlayerGames and PlayerProfile, wired without courts.',
  usage: [
    'Rendered by SessionPreparation in the Main Queue tab (?tab=queue), only while the session is prepared. The live containers read session.state and pass beforeStart to their components, so nothing here repeats a rule.',
    'Generate Queue swaps the tab to the draft workspace with a "Main Queue" back button; Add to Main Queue returns to the queue.',
    'There is no Put on court, no court fill switch and no Plan Ahead. Start session keeps the matches; the checks on presence begin then.',
  ],
  docs: [
    'docs/screens/product/modules/queue/session-setup.md',
    'docs/business_logic/product/queue/modules/queueing/README.md#prepared-matches',
  ],
  related: ['SessionPreparation', 'QueueView', 'MatchLineup', 'SuggestMatch', 'AutoQueue'],
} satisfies ComponentMeta
