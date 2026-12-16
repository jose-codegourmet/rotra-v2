import type { ComponentMeta } from '@rotra/ui/meta'

export const faqItemMeta = {
  name: 'FaqItem',
  description:
    'One FAQ entry: bold question, answer paragraph and a “See: TITLE” link to its tutorial.',
  usage: [
    'Q-FAQ: stack the entries of one group inside a Card titled with the group title.',
    'Entries after the first get a top rule from the neighbouring entry.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-FAQ › viewFaq (.faq-item, .faq-see)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['default'],
  related: ['TutorialGroupCard', 'NextTutorialLink', 'Button'],
} satisfies ComponentMeta
