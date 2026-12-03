import type { ComponentMeta } from '@rotra/ui/meta'

export const nextTutorialLinkMeta = {
  name: 'NextTutorialLink',
  description:
    'A card button at the bottom of a tutorial that opens the next tutorial in index order.',
  usage: [
    'Q-TUTORIAL: above the Back to Tutorials button. Omit it on the last tutorial (Managing inventory).',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › viewTutorial (.tut-next)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['default'],
  related: ['TutorialHeader', 'Card'],
} satisfies ComponentMeta
