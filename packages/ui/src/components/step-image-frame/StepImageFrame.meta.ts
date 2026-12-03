import type { ComponentMeta } from '@rotra/ui/meta'

export const stepImageFrameMeta = {
  name: 'StepImageFrame',
  description:
    'The picture box of one tutorial step: reserves its aspect ratio, shows a dashed placeholder until the picture loads.',
  usage: [
    'Inside TutorialStep’s figure. Portrait 3:4 under 900 px with the -375 picture; 16:10 from 900 px with the -1280 picture.',
    'Pictures are served at /tutorials/<slug>/<nn>-<width>.webp and load lazily; alt text is the step title.',
    'The dashed border (border-strong) names the file in muted monospace; a loaded picture makes the border solid.',
    'A picture that fails to load (missing, or not cached offline) switches to the failed state: same box and dashed border, the alt text in muted text and “Picture not available” under it; onError still fires.',
    'The fade-in is wrapped with motion-reduce:transition-none.',
  ],
  prototype: {
    file: 'apps/mockup/queue-app/rotra-queue.html',
    screen: 'Q-TUTORIAL › tutorialStep (.tut-frame, .tut-ph)',
  },
  docs: ['docs/screens/product/modules/queue/tutorials.md'],
  variants: ['placeholder', 'loaded', 'failed'],
  related: ['TutorialStep'],
} satisfies ComponentMeta
