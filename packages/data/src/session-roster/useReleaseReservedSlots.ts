'use client'
import { useMockMutation } from '../mock/query'
import { releaseReservedSlots } from './mutations'
/** Release one / Release all reserved slots (D-2026-12-03-01, D-RELEASE-RESERVED). */
export function useReleaseReservedSlots() {
  return useMockMutation(releaseReservedSlots)
}
