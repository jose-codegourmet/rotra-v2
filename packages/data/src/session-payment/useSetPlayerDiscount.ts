'use client'
import { useMockMutation } from '../mock/query'
import { setPlayerDiscount } from './fetchers'

/** #1215 · one player's discount for this session; flush the switch batch before calling it. */
export function useSetPlayerDiscount() {
  return useMockMutation(setPlayerDiscount)
}
