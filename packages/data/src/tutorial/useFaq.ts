'use client'
import { useQuery } from '@tanstack/react-query'
import { getFaq } from './fetchers'
import { tutorialKeys } from './queryKeys'

/** The FAQ (Q-FAQ), in faq.md order. Static content. */
export function useFaq() {
  return useQuery({ queryKey: tutorialKeys.faq(), queryFn: getFaq, staleTime: Infinity })
}
