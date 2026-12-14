import type { ComponentMeta } from '@rotra/ui/meta'

export const teamLineupMeta = {
  name: 'TeamLineup',
  description:
    'Team A VS Team B on a match dialog: two labelled groups of MatchPlayerCards with the VS mark between them. In swap mode players can be switched to the other team.',
  usage: [
    "Pass winChance (and onOpenWinChance to open WinChanceDialog) to draw a win chance chip beside each team's label; the Suggested, Playing and Getting ready sheets pass it through.",
    'Use on the Suggested match, Start match, Active match and Invalid match sheets.',
    'Pass onSwap where sides can be switched (Suggested match, Start match): the cards become SwappablePlayers inside a SwapSidesArea (drag onto the other team, or ← / →), and the owner applies the reported swap to its lineup.',
    'A null player is an empty spot: the lineup editor\'s dashed "+ Choose player" slot, which calls onPickEmpty(team, index) so the owner opens PlayerPickerSheet. Only Suggested match passes empty spots (after Clear); with onPickEmpty and onSwap a player can also be dropped onto an empty spot on the other team (an empty spot is never dragged).',
    'Do not use on queue cards (MatchCard draws its own faces) or for picking players (Q-MANUAL slots).',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-SUGGEST › .qteams with faceTeam() (.sg-team, .vs)',
  },
  docs: [
    'docs/screens/product/modules/queue/match-queue.md',
    'docs/screens/product/modules/queue/match-control.md',
  ],
  related: [
    'MatchPlayerCard',
    'SwapSidesArea',
    'SwappablePlayer',
    'SuggestedMatchSheet',
    'MatchCard',
  ],
} satisfies ComponentMeta
