import type { ComponentMeta } from '@rotra/ui/meta'

export const tutorialGroupCardMeta = {
  name: 'TutorialGroupCard',
  description:
    'A Queue Tutorials index card: the group title and description, then one button row per tutorial.',
  usage: [
    'Q-TUTORIALS: one card per group in content order; two columns from 900 px, one column below.',
    'A row shows the title, a FAQ chip when the topic has an FAQ entry, and the step count on the right.',
    'stepCount 0 reads “Steps coming”; status stub reads “Coming soon” and the row is disabled.',
    'No rows reads one muted line “No tutorials yet.” in place of the list; the index still renders the group.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIALS › viewTutorials (.tut-group, .tut-row)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['default', 'steps-coming', 'coming-soon', 'all-stubs', 'empty'],
  related: ['TutorialHeader', 'FaqItem', 'Card', 'Chip'],
} satisfies ComponentMeta
