// Generate packages/data/src/tutorial/generated.ts from docs/tutorials (#1228).
//
//   node src/tutorial/generate.ts [--check]
//   pnpm --filter @rotra/data tutorials:generate | tutorials:check
//
// Groups come from the README's "Groups and index order" table, tutorials follow that index order
// with each step's title / tap / happens / check (Markdown bold stripped, words unchanged), `hasFaq`
// is true when faq.md links to the slug, and the FAQ entries come from faq.md. The readGroups /
// readFaq logic mirrors apps/e2e/src/scripts/tutorials-sync.ts, which writes the same content into
// the mockup. `--check` exits 1 when generated.ts is stale or when a published tutorial's step
// picture is missing in apps/queue/public/tutorials/<slug>/<nn>-375.webp or <nn>-1280.webp.
// Plain Node runs this file (type stripping): `.ts` extensions on relative imports, no TS-only syntax.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO_ROOT, readTutorials } from './files.ts'
import { type Tutorial as ParsedTutorial, stripBold } from './parse.ts'
import type { FaqEntry, Tutorial, TutorialContent, TutorialGroup } from './tutorial.types.ts'

const README = path.join(REPO_ROOT, 'docs/tutorials/README.md')
const FAQ_FILE = path.join(REPO_ROOT, 'docs/tutorials/queue/faq.md')
const PICTURES_DIR = path.join(REPO_ROOT, 'apps/queue/public/tutorials')
const OUTPUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'generated.ts')
const WIDTHS = [375, 1280]
const STATUSES = ['published', 'stub']

type Group = TutorialGroup & { slugs: string[] }

/** The README's "Groups and index order" table: `| id | Title | Description | slug · slug … |`. */
export function readGroups(): Group[] {
  const text = readFileSync(README, 'utf8')
  const groups: Group[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/^\| (\w+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/)
    if (!m || m[1] === 'Group') continue
    groups.push({
      id: m[1] as string,
      title: (m[2] as string).trim(),
      description: (m[3] as string).trim(),
      slugs: (m[4] as string)
        .split('·')
        .map((s) => s.trim())
        .filter(Boolean),
    })
  }
  if (groups.length === 0) throw new Error(`${README}: no group table found`)
  return groups
}

export function readFaq(groups: Group[]): FaqEntry[] {
  const byTitle = new Map(groups.map((g) => [g.title, g.id]))
  const entries: FaqEntry[] = []
  let group: string | null = null
  let current: { question: string; answer: string[] } | null = null
  const flush = (tutorial: string) => {
    if (!current || !group) throw new Error(`${FAQ_FILE}: See: line outside an entry`)
    entries.push({
      group,
      question: stripBold(current.question),
      answer: stripBold(current.answer.join(' ').trim()),
      tutorial,
    })
    current = null
  }
  for (const raw of readFileSync(FAQ_FILE, 'utf8').split('\n')) {
    const line = raw.trimEnd()
    if (line.startsWith('## ')) {
      const id = byTitle.get(line.slice(3).trim())
      if (!id) throw new Error(`${FAQ_FILE}: unknown group "${line.slice(3).trim()}"`)
      group = id
      continue
    }
    if (line.startsWith('### ')) {
      current = { question: line.slice(4).trim(), answer: [] }
      continue
    }
    const see = line.match(/^See: \[[^\]]+\]\(\w+\/([\w-]+)\.md\)$/)
    if (see) {
      flush(see[1] as string)
      continue
    }
    if (current && line.trim()) current.answer.push(line.trim())
  }
  return entries
}

/** The content in index order, checked against the README index and faq.md links. */
export function buildContent(
  groups: Group[],
  parsed: ParsedTutorial[],
  faq: FaqEntry[],
): TutorialContent {
  const bySlug = new Map(parsed.map((t) => [t.slug, t]))
  const faqSlugs = new Set(faq.map((f) => f.tutorial))
  const tutorials: Tutorial[] = []
  for (const group of groups) {
    for (const slug of group.slugs) {
      const t = bySlug.get(slug)
      if (!t) throw new Error(`README lists ${slug} but docs/tutorials/queue has no such file`)
      if (t.group !== group.id)
        throw new Error(`${t.file}: Group ${t.group} but the README lists it under ${group.id}`)
      if (!STATUSES.includes(t.status))
        throw new Error(`${t.file}: Status must be published or stub, got "${t.status}"`)
      tutorials.push({
        slug: t.slug,
        group: t.group,
        title: stripBold(t.title),
        summary: stripBold(t.summary),
        status: t.status as Tutorial['status'],
        next: t.next,
        hasFaq: faqSlugs.has(t.slug),
        steps: t.steps.map((s) => ({
          number: s.number,
          title: stripBold(s.title),
          tap: stripBold(s.tap),
          happens: stripBold(s.happens),
          check: stripBold(s.check),
        })),
      })
    }
  }
  const missing = parsed.filter((t) => !tutorials.some((o) => o.slug === t.slug))
  if (missing.length)
    throw new Error(`not in the README index: ${missing.map((t) => t.slug).join(', ')}`)
  for (const f of faq)
    if (!bySlug.has(f.tutorial))
      throw new Error(`faq.md links to ${f.tutorial}, which is not a tutorial`)
  for (const t of tutorials)
    if (t.next !== null && !bySlug.has(t.next))
      throw new Error(`${t.slug}: Next: ${t.next} is not a tutorial`)
  return {
    groups: groups.map(({ id, title, description }) => ({ id, title, description })),
    tutorials,
    faq,
  }
}

/** The module text: a typed literal; the formatter skips it (the generator owns its layout). */
export function render(content: TutorialContent) {
  const literal = JSON.stringify(content, null, 2)
  return [
    '// Generated from docs/tutorials by tutorial/generate.ts; do not edit.',
    '// Regenerate: pnpm --filter @rotra/data tutorials:generate (make check runs tutorials:check).',
    "import type { TutorialContent } from './tutorial.types'",
    '',
    '// biome-ignore format: generated literal, laid out by generate.ts',
    `export const TUTORIAL_CONTENT: TutorialContent = ${literal}`,
    '',
  ].join('\n')
}

/** Every published step's two pictures, relative to the repo root, that do not exist. */
export function missingPictures(content: TutorialContent) {
  const missing: string[] = []
  for (const t of content.tutorials) {
    if (t.status !== 'published') continue
    for (const s of t.steps) {
      for (const width of WIDTHS) {
        const name = `${String(s.number).padStart(2, '0')}-${width}.webp`
        const file = path.join(PICTURES_DIR, t.slug, name)
        if (!existsSync(file)) missing.push(path.relative(REPO_ROOT, file))
      }
    }
  }
  return missing
}

function main() {
  const check = process.argv.includes('--check')
  const groups = readGroups()
  const content = buildContent(groups, readTutorials(), readFaq(groups))
  const next = render(content)
  const steps = content.tutorials.reduce((n, t) => n + t.steps.length, 0)
  const { groups: g, tutorials: t, faq: f } = content
  const summary = `${g.length} groups, ${t.length} tutorials, ${steps} steps, ${f.length} FAQ entries`
  if (!check) {
    writeFileSync(OUTPUT, next)
    console.log(`Wrote ${path.relative(REPO_ROOT, OUTPUT)}: ${summary}.`)
    return
  }
  let failed = false
  const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : null
  if (current !== next) {
    failed = true
    const file = path.relative(REPO_ROOT, OUTPUT)
    console.error(
      `${file} is stale: run \`pnpm --filter @rotra/data tutorials:generate\` and commit it.`,
    )
  }
  const missing = missingPictures(content)
  if (missing.length) {
    failed = true
    console.error(`${missing.length} step picture(s) missing (docs/tutorials/README.md › Images):`)
    for (const file of missing) console.error(`- ${file}`)
  }
  if (failed) process.exit(1)
  console.log(
    `Tutorial content is up to date (${summary}); every published step has both pictures.`,
  )
}

main()
