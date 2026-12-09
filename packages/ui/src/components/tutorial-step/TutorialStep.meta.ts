import type { ComponentMeta } from '@rotra/ui/meta'

export const tutorialStepMeta = {
  name: 'TutorialStep',
  description:
    'One numbered tutorial step: an outlined number on a rail that runs to the next step, the title, the Tap sentence as the lead, Happens and Check as quiet notes, and the step picture that opens large on tap.',
  usage: [
    'Q-TUTORIAL: render each step as a list item inside an <ol> owned by the page (no gap: the rail joins the steps; the line is hidden on the last one).',
    'Not a card and not a button: nothing in the step looks tappable except the picture (owner, December 4 and 9, 2026).',
    'Happens and Check keep their labels for screen readers (sr-only) and show as a chevron and a check in accent.',
    'The picture is StepImageFrame for slug and number, the part of the screen around the tapped control; tapping it opens PhotoViewer (frame wide from 900 px, classic 4:3 under it) with the caption “N. TITLE”.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › tutorialStep (.tut-step, .tut-rail, .tut-num, .tut-tap, .tut-notes)',
  },
  docs: [
    'docs/screens/product/modules/queue/tutorials.md',
    'docs/mockup-changes/2026-12-04-queue-tutorial-steps-layout.md',
  ],
  variants: ['default', 'last (no rail line)'],
  related: ['StepImageFrame', 'PhotoViewer', 'TutorialHeader'],
} satisfies ComponentMeta
