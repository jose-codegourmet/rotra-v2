import type { ComponentMeta } from '@rotra/ui/meta'

export const tutorialStepMeta = {
  name: 'TutorialStep',
  description:
    'One numbered tutorial step: accent number badge, title, Tap / Happens / Check lines and the step picture.',
  usage: [
    'Q-TUTORIAL: render each step as a list item inside an <ol> owned by the page.',
    'The picture is StepImageFrame for slug and number; the figcaption is the step title.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › tutorialStep (.tut-step, .tut-num, .tut-lines)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['default'],
  related: ['StepImageFrame', 'TutorialHeader', 'Card'],
} satisfies ComponentMeta
