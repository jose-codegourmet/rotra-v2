// Tutorials and FAQ are static content shipped with the app (generated.ts, from docs/tutorials), the
// same in mock and real mode (owner, 2026-12-03: no table, no Route Handler). So, unlike the other
// fetchers, there is no `isRealDataMode` branch here; the reads are synchronous and wrapped in async
// functions to keep the hook contract the same as every other domain's.
import { TUTORIAL_CONTENT } from './generated'
import type { FaqEntry, Tutorial, TutorialContent } from './tutorial.types'

/** The whole section: groups, tutorials in index order, FAQ (Q-TUTORIALS). */
export async function getTutorials(): Promise<TutorialContent> {
  return TUTORIAL_CONTENT
}

/** One tutorial by slug (Q-TUTORIAL); null for an unknown slug. */
export async function getTutorial(slug: string): Promise<Tutorial | null> {
  return TUTORIAL_CONTENT.tutorials.find((t) => t.slug === slug) ?? null
}

/** The FAQ entries in faq.md order (Q-FAQ). */
export async function getFaq(): Promise<FaqEntry[]> {
  return TUTORIAL_CONTENT.faq
}
