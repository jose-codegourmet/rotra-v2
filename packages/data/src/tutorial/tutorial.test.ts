// Shape of the generated tutorial content (#1228); run by `tutorials:check` (make check), not by the
// decided-math list, since this is content, not owner-decided math.
import { describe, expect, it } from 'vitest'
import { TUTORIAL_CONTENT } from './generated'
import { nextTutorial, stepImagePath } from './images'

const { groups, tutorials, faq } = TUTORIAL_CONTENT
const slugs = new Set(tutorials.map((t) => t.slug))

describe('generated tutorial content', () => {
  it('has the agreed counts', () => {
    expect(groups).toHaveLength(5)
    expect(tutorials).toHaveLength(20)
    expect(tutorials.reduce((n, t) => n + t.steps.length, 0)).toBe(111)
    expect(faq).toHaveLength(7)
  })

  it('chains every tutorial to an existing next, with exactly one last tutorial', () => {
    const last = tutorials.filter((t) => t.next === null)
    expect(last).toHaveLength(1)
    for (const t of tutorials) if (t.next !== null) expect(slugs.has(t.next)).toBe(true)
    expect(nextTutorial(TUTORIAL_CONTENT, last[0]?.slug ?? '')).toBeNull()
    const first = tutorials[0]
    expect(nextTutorial(TUTORIAL_CONTENT, first?.slug ?? '')?.slug).toBe(first?.next)
  })

  it('links every FAQ entry to a tutorial of a known group, and flags those tutorials', () => {
    const groupIds = new Set(groups.map((g) => g.id))
    for (const f of faq) {
      expect(slugs.has(f.tutorial)).toBe(true)
      expect(groupIds.has(f.group)).toBe(true)
    }
    const linked = new Set(faq.map((f) => f.tutorial))
    for (const t of tutorials) expect(t.hasFaq).toBe(linked.has(t.slug))
  })

  it('numbers steps from 1 without gaps and keeps the text plain', () => {
    for (const t of tutorials) {
      t.steps.forEach((s, i) => {
        expect(s.number).toBe(i + 1)
      })
      for (const s of t.steps)
        expect(`${s.title}${s.tap}${s.happens}${s.check}`).not.toContain('**')
    }
  })

  it('names step pictures as the Queue app serves them', () => {
    expect(stepImagePath('add-saved-players', 1, 375)).toBe(
      '/tutorials/add-saved-players/01-375.webp',
    )
  })
})
