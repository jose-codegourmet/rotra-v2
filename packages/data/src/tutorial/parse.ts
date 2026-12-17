// Parser for docs/tutorials/queue/<group>/<slug>.md (format: docs/tutorials/README.md), shared by the
// e2e capture and sync scripts (#1226) and the content generator (generate.ts, #1228). Plain Node runs
// it with type stripping, so no TypeScript-only runtime syntax and `.ts` extensions on relative imports.

export type TutorialStep = {
  number: number
  title: string
  screen: string
  route: string
  capture: string
  note: string | null
  tap: string
  happens: string
  check: string
}

export type Tutorial = {
  file: string
  title: string
  group: string
  slug: string
  summary: string
  next: string | null
  status: string
  /**
   * Optional `Before: <slug>[#<step>]`: that tutorial's setup actions (through that step, or all of
   * them) run first, without capturing.
   */
  before: { slug: string; through: number | null } | null
  steps: TutorialStep[]
}

const HEADER_KEYS = ['Group', 'Slug', 'Audience', 'Summary', 'Next', 'Status', 'Sources', 'Before']
const STEP_KEYS = ['Screen', 'Route', 'Capture', 'Note']
const BULLET_KEYS = ['Tap', 'Happens', 'Check'] as const

function fieldLine(line: string, keys: readonly string[]): [string, string] | null {
  const m = line.match(/^([A-Z][a-z]+):\s*(.*)$/)
  const key = m?.[1]
  if (!m || key === undefined || !keys.includes(key)) return null
  return [key, (m[2] ?? '').trim()]
}

export function parseTutorialFile(markdown: string, file: string): Tutorial {
  const lines = markdown.split(/\r?\n/)
  const header: Record<string, string> = {}
  const steps: TutorialStep[] = []
  let title = ''
  let step: Partial<TutorialStep> | null = null

  const finish = () => {
    if (!step) return
    for (const key of ['title', 'screen', 'route', 'capture', 'tap', 'happens', 'check'] as const) {
      if (step[key] === undefined) throw new Error(`${file}: step ${step.number} has no ${key}`)
    }
    steps.push({ note: null, ...step } as TutorialStep)
    step = null
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const heading = line.match(/^## (\d+)\. (.+)$/)
    if (heading) {
      finish()
      step = { number: Number(heading[1]), title: (heading[2] ?? '').trim() }
      continue
    }
    if (!step) {
      if (!title && line.startsWith('# ')) title = line.slice(2).trim()
      const field = fieldLine(line, HEADER_KEYS)
      if (field) header[field[0]] = field[1]
      continue
    }
    const field = fieldLine(line, STEP_KEYS)
    if (field) {
      const key = field[0].toLowerCase() as 'screen' | 'route' | 'capture' | 'note'
      step[key] = field[1]
      continue
    }
    const bullet = line.match(/^- \*\*(Tap|Happens|Check):\*\*\s*(.*)$/)
    if (bullet && BULLET_KEYS.includes(bullet[1] as (typeof BULLET_KEYS)[number])) {
      step[(bullet[1] ?? '').toLowerCase() as 'tap' | 'happens' | 'check'] = (
        bullet[2] ?? ''
      ).trim()
    }
  }
  finish()

  for (const key of ['Group', 'Slug', 'Summary', 'Next', 'Status']) {
    if (!header[key]) throw new Error(`${file}: header has no ${key}`)
  }
  if (!title) throw new Error(`${file}: no title`)
  steps.forEach((s, i) => {
    if (s.number !== i + 1) throw new Error(`${file}: steps are not numbered 1.. without gaps`)
  })
  return {
    file,
    title,
    group: header.Group as string,
    slug: header.Slug as string,
    summary: header.Summary as string,
    next: header.Next === 'none' ? null : (header.Next as string),
    status: header.Status as string,
    before: parseBefore(header.Before, file),
    steps,
  }
}

function parseBefore(value: string | undefined, file: string) {
  if (!value) return null
  const m = value.match(/^([\w-]+)(?:#(\d+))?$/)
  if (!m) throw new Error(`${file}: Before must be <slug> or <slug>#<step>, got "${value}"`)
  return { slug: m[1] as string, through: m[2] ? Number(m[2]) : null }
}

export type CaptureSpec = {
  setup: string[]
  highlight: string | null
  /** `nav=after`: the step's Route is reached by its setup actions (the app moves there itself). */
  navAfter: boolean
}

/**
 * `setup=\`…\`; setup=\`fill:…=…\`; highlight=\`…\`` split on `;` outside backticks. A part may be
 * qualified with a width (`setup@375=\`…\``, `highlight@1280=\`…\``): it applies to that width only, and a
 * qualified highlight replaces the unqualified one at its width. `nav=after` makes the capture run the
 * setup actions before checking the Route (the app itself moves there, e.g. Start session).
 */
export function parseCapture(capture: string, width?: number): CaptureSpec {
  const spec: CaptureSpec = { setup: [], highlight: null, navAfter: false }
  const parts: string[] = []
  let current = ''
  let inTick = false
  for (const ch of capture) {
    if (ch === '`') inTick = !inTick
    if (ch === ';' && !inTick) {
      parts.push(current)
      current = ''
    } else current += ch
  }
  parts.push(current)
  let highlightForWidth: string | null = null
  for (const part of parts) {
    if (part.trim() === 'nav=after') {
      spec.navAfter = true
      continue
    }
    const m = part.trim().match(/^(setup|highlight)(?:@(\d+))?=`([^`]*)`$/)
    if (!m) {
      if (part.trim()) throw new Error(`bad Capture part: ${part.trim()}`)
      continue
    }
    const forWidth = m[2] ? Number(m[2]) : null
    if (forWidth !== null && width !== undefined && forWidth !== width) continue
    if (m[1] === 'setup') spec.setup.push(m[3] as string)
    else if (forWidth !== null) highlightForWidth = m[3] as string
    else spec.highlight = m[3] as string
  }
  if (highlightForWidth !== null) spec.highlight = highlightForWidth
  return spec
}

/** `**bold**` → plain text; nothing else changes. */
export function stripBold(text: string) {
  return text.replace(/\*\*([^*]+)\*\*/g, '$1')
}
