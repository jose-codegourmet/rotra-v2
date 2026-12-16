import type { ComponentMeta } from '@rotra/ui/meta'

export const stepImageFrameMeta = {
  name: 'StepImageFrame',
  description:
    'The picture box of one tutorial step: reserves its aspect ratio, pulses as a skeleton until the picture loads, shows the part of the screen around the tapped control and opens the picture large on tap.',
  usage: [
    'Inside TutorialStep’s figure. 4:3 under 900 px with the -375 picture; 16:10 from 900 px with the -1280 picture. Both are plain Playwright captures cropped to the region around the tapped control by apps/e2e/src/scripts/tutorials-capture.ts (the control takes about a fifth of the width on desktop, most of it on phones), so the frame draws nothing over the picture: no arrow, no inset.',
    'Pictures are served at /tutorials/<slug>/<nn>-<width>.webp and are requested only once the frame comes within 300 px of the viewport (IntersectionObserver); until the picture loads the box pulses (bg-border, the Skeleton animation). Alt text is the step title.',
    'onOpen makes the frame a button (“TITLE. Open the picture larger”, cursor zoom-in, an expand corner on hover, focus or touch) that the parent answers by opening PhotoViewer with frame="wide" or "classic".',
    'A picture that fails to load (missing, or not cached offline) switches to the failed state: same box, the alt text in muted text and “Picture not available” under it, no button; onError still fires.',
    'The fade-in and the skeleton pulse are wrapped with motion-reduce.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › tutorialStep (.tut-frame, setupTutorialArt)',
  },
  docs: [
    'docs/screens/product/modules/queue/tutorials.md',
    'docs/mockup-changes/2026-12-04-queue-tutorial-steps-layout.md',
  ],
  variants: ['skeleton', 'loaded', 'failed'],
  related: ['TutorialStep', 'PhotoViewer', 'Skeleton'],
} satisfies ComponentMeta
