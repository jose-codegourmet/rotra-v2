'use client'
import { useQuery } from '@tanstack/react-query'
import { getTutorial } from './fetchers'
import { tutorialKeys } from './queryKeys'

/** One tutorial (Q-TUTORIAL); `data` is null for an unknown slug. Static content. */
export function useTutorial(slug: string) {
  return useQuery({
    queryKey: tutorialKeys.detail(slug),
    queryFn: () => getTutorial(slug),
    staleTime: Infinity,
  })
}
