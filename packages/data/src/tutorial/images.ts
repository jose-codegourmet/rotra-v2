import type { Tutorial, TutorialContent } from './tutorial.types'

export type TutorialImageWidth = 375 | 1280

/**
 * The published picture of one step, as the Queue app serves it from apps/queue/public:
 * `/tutorials/<slug>/<nn>-<width>.webp` (docs/tutorials/README.md › Images). 375 is the portrait
 * phone picture, 1280 the desktop one.
 */
export function stepImagePath(slug: string, step: number, width: TutorialImageWidth) {
  return `/tutorials/${slug}/${String(step).padStart(2, '0')}-${width}.webp`
}

/** The tutorial that `slug`'s `next` points to (the Next tutorial card); null for the last one. */
export function nextTutorial(content: TutorialContent, slug: string): Tutorial | null {
  const current = content.tutorials.find((t) => t.slug === slug)
  if (!current?.next) return null
  return content.tutorials.find((t) => t.slug === current.next) ?? null
}
