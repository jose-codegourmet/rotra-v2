/**
 * Player Information name search (owner, December 9, 2026): Add player › Player Information finds
 * registered and unclaimed players by any part of their name or nickname as it is typed, search-engine
 * style, instead of the exact RTR ID or email alone. Pure ranking shared by the mock store and the
 * real services, which each fetch their own candidates (the database narrows with `contains`, this
 * orders the rest).
 *
 * Every typed word must match the person somewhere (name, nickname or RTR ID); accents and case are
 * ignored. The best-matching people come first: a whole name or nickname typed exactly, then a word
 * that starts a name word, then a word found anywhere, then a match on the RTR ID only. Ties keep
 * the name order.
 */

export type SearchablePerson = {
  fullName: string
  nickname: string | null
  rtrId: string
}

/** Lowercases and strips accents, so "José" matches "jose". */
export const foldSearchText = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** The typed query as the words every candidate must match; empty for a blank query. */
export const playerSearchTerms = (query: string) =>
  foldSearchText(query).split(/\s+/).filter(Boolean)

const EXACT = 100
const WORD_START = 10
const ANYWHERE = 3
const RTR_ID = 1

/** The relevance of one person for the query's words, or null when a word matches nothing. */
export function playerSearchScore(person: SearchablePerson, terms: string[]): number | null {
  if (!terms.length) return null
  const name = foldSearchText(person.fullName)
  const nickname = foldSearchText(person.nickname ?? '')
  const rtrId = foldSearchText(person.rtrId)
  const words = [...name.split(/\s+/), ...nickname.split(/\s+/)].filter(Boolean)
  const whole = terms.join(' ')
  let score = 0
  for (const term of terms) {
    if (words.some((w) => w.startsWith(term))) score += WORD_START
    else if (name.includes(term) || nickname.includes(term)) score += ANYWHERE
    else if (rtrId.includes(term)) score += RTR_ID
    else return null
  }
  if (whole === name || (nickname !== '' && whole === nickname)) score += EXACT
  else if (name.startsWith(whole) || nickname?.startsWith(whole)) score += WORD_START
  return score
}

/**
 * The candidates that match the query, best first, at most `limit`. `person` reads the searchable
 * name, nickname and RTR ID off each candidate.
 */
export function rankPlayerSearch<T>(
  candidates: readonly T[],
  query: string,
  person: (candidate: T) => SearchablePerson,
  limit = 20,
): T[] {
  const terms = playerSearchTerms(query)
  if (!terms.length) return []
  return candidates
    .map((candidate) => ({ candidate, score: playerSearchScore(person(candidate), terms) }))
    .filter((entry): entry is { candidate: T; score: number } => entry.score != null)
    .sort(
      (a, b) =>
        b.score - a.score ||
        foldSearchText(person(a.candidate).fullName).localeCompare(
          foldSearchText(person(b.candidate).fullName),
        ),
    )
    .slice(0, limit)
    .map((entry) => entry.candidate)
}
