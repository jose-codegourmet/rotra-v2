'use client'
import { useQuery } from '@tanstack/react-query'
import { getTutorials } from './fetchers'
import { tutorialKeys } from './queryKeys'

/** Tutorials index (Q-TUTORIALS): groups, tutorials in index order and the FAQ count. Static content. */
export function useTutorials() {
  return useQuery({ queryKey: tutorialKeys.list(), queryFn: getTutorials, staleTime: Infinity })
}
