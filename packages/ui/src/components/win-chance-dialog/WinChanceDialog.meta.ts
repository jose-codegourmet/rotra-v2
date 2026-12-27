import type { ComponentMeta } from '@rotra/ui/meta'

export const winChanceDialogMeta = {
  name: 'WinChanceDialog',
  description:
    'Win chance explained: two team blocks (stacked on phones) with the pair’s percent, each player’s form rating and the rows it adds up from, the team average, and a footer on how the percent follows from the gap. An Upset chip beside the title when the Favored pair lost. For the Queue Master in the Queue, and for anyone on the game page in ROTRA Player (finished games). Hidden state, game page only: when the game has an Always private player other than the viewer, both teams’ percents read “Hidden”, every player reads “Hidden” in place of the form rating and rows, and both team averages read “Hidden”, with no Favored or Upset chip; names, pictures and the footer stay.',
  usage: [
    'Open it from any win chance chip or pill (their `onOpen`) with the WinChanceBreakdown from `winChanceBreakdown()` in `@rotra/data/match/win-chance`; never compute a rating or percent here.',
    'On the game page, pass the GameWinChanceBreakdown the page read carries: in the hidden state (`hideWinChanceFaces`) `chance` and `upset` are null, every player has `rows: null` and `rating: null`, and both teams `average: null`. The dialog does not decide when to hide.',
    'Pass `players` keyed by player id with name, shortName and photoUrl; a missing id reads "Player".',
    'It is a Sheet, so it stacks over an open sheet; Close and Escape call `onClose`.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-CONSOLE › Win chance dialog',
  },
  docs: [
    'docs/business_logic/product/queue/modules/queueing/README.md#win-chance',
    'docs/screens/product/modules/player-information/match-page.md',
    'docs/mockup-changes/2026-11-27-queue-win-chance.md',
    'docs/mockup-changes/2026-12-26-player-win-chance-percentage-only.md',
    'docs/mockup-changes/2026-12-27-player-win-chance-hidden-percentage.md',
  ],
  variants: ['live match', 'favored', 'even', 'finished upset', 'hidden'],
  related: ['WinChanceChip', 'Sheet', 'Avatar', 'Chip'],
} satisfies ComponentMeta
