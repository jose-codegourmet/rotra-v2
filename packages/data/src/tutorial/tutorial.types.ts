/**
 * The Queue Tutorials section (#1220, screen doc docs/screens/product/modules/queue/tutorials.md).
 * Static content written in docs/tutorials and generated into `generated.ts` by generate.ts; it is
 * the same in mock and real mode (owner, 2026-12-03: no table, no Route Handler). Audience: the
 * Queue Master. Tap / Happens / Check text is plain (Markdown bold stripped, words unchanged).
 */

/** One of the five topic groups, in index order. */
export type TutorialGroup = {
  id: string
  title: string
  description: string
}

/** One step of a tutorial; its picture is `/tutorials/<slug>/<nn>-<width>.webp` (see images.ts). */
export type TutorialStep = {
  /** 1-based, without gaps */
  number: number
  title: string
  tap: string
  happens: string
  check: string
}

export type TutorialStatus = 'published' | 'stub'

export type Tutorial = {
  slug: string
  /** A `TutorialGroup.id` */
  group: string
  title: string
  summary: string
  status: TutorialStatus
  /** The slug that follows in index order; null for the last tutorial only */
  next: string | null
  /** faq.md has an entry that links to this tutorial */
  hasFaq: boolean
  steps: TutorialStep[]
}

export type FaqEntry = {
  /** A `TutorialGroup.id` */
  group: string
  question: string
  answer: string
  /** The slug of the tutorial that shows it */
  tutorial: string
}

export type TutorialContent = {
  groups: TutorialGroup[]
  /** In index order (group order, then the README's slug order) */
  tutorials: Tutorial[]
  /** In faq.md order */
  faq: FaqEntry[]
}
