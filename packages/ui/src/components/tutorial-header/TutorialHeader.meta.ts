import type { ComponentMeta } from '@rotra/ui/meta'

export const tutorialHeaderMeta = {
  name: 'TutorialHeader',
  description:
    'The top of one Queue tutorial: Back to Tutorials, the title, a meta line and the summary.',
  usage: [
    'Q-TUTORIAL: first element of the page, above the steps.',
    'The meta line reads “For the Queue Master · N steps · GROUP TITLE”; “1 step” for a single step.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › viewTutorial (.crumb, h1, meta line)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['default'],
  related: ['TutorialStep', 'NextTutorialLink', 'Button'],
} satisfies ComponentMeta
