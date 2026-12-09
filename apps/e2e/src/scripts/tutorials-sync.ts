// Regenerate the Queue mockup's Tutorials data block from docs/tutorials (#1226).
//
//   node apps/e2e/src/scripts/tutorials-sync.ts [--check]
//
// Rewrites everything between `/* tutorials:begin */` and `/* tutorials:end */` in
// apps/mockup/queue-app/rotra-queue.html: TUTORIAL_GROUPS from the README's group table,
// TUTORIALS in the README's index order with each step's title / tap / happens / check (Markdown
// bold stripped, words unchanged), `faq: true` when faq.md links to the slug, and FAQ from faq.md.
// The block stays a plain literal; the inline script is re-parsed with vm.Script afterwards.
// `--check` only reports whether the block is up to date (exit 1 when it is not).
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Script } from 'node:vm'
import { REPO_ROOT, readTutorials } from '@rotra/data/tutorial/files'
import { stripBold, type Tutorial } from '@rotra/data/tutorial/parse'

const README = path.join(REPO_ROOT, 'docs/tutorials/README.md')
const FAQ_FILE = path.join(REPO_ROOT, 'docs/tutorials/queue/faq.md')
const MOCKUP = path.join(REPO_ROOT, 'apps/mockup/queue-app/rotra-queue.html')
const BEGIN = '/* tutorials:begin */'
const END = '/* tutorials:end */'

type Group = { id: string; title: string; description: string; slugs: string[] }
type FaqEntry = { group: string; question: string; answer: string; tutorial: string }

/** The README's "Groups and index order" table: `| id | Title | Description | slug · slug … |`. */
function readGroups(): Group[] {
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

function readFaq(groups: Group[]): FaqEntry[] {
  const byTitle = new Map(groups.map((g) => [g.title, g.id]))
  const entries: FaqEntry[] = []
  let group: string | null = null
  let current: { question: string; answer: string[] } | null = null
  const flush = (tutorial: string) => {
    if (!current || !group) throw new Error(`${FAQ_FILE}: See: line outside an entry`)
    entries.push({
      group,
      question: current.question,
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

/** A JS single-quoted string literal. */
function js(value: string | null) {
  if (value === null) return 'null'
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

export function renderBlock(groups: Group[], tutorials: Tutorial[], faq: FaqEntry[]) {
  const bySlug = new Map(tutorials.map((t) => [t.slug, t]))
  const faqSlugs = new Set(faq.map((f) => f.tutorial))
  const ordered: Tutorial[] = []
  for (const group of groups) {
    for (const slug of group.slugs) {
      const tutorial = bySlug.get(slug)
      if (!tutorial)
        throw new Error(`README lists ${slug} but docs/tutorials/queue has no such file`)
      if (tutorial.group !== group.id)
        throw new Error(
          `${tutorial.file}: Group ${tutorial.group} but the README lists it under ${group.id}`,
        )
      ordered.push(tutorial)
    }
  }
  const missing = tutorials.filter((t) => !ordered.includes(t)).map((t) => t.slug)
  if (missing.length) throw new Error(`not in the README index: ${missing.join(', ')}`)
  for (const f of faq)
    if (!bySlug.has(f.tutorial))
      throw new Error(`faq.md links to ${f.tutorial}, which is not a tutorial`)

  const lines: string[] = [BEGIN]
  lines.push('const TUTORIAL_GROUPS = [')
  for (const g of groups)
    lines.push(`  { id: ${js(g.id)}, title: ${js(g.title)}, description: ${js(g.description)} },`)
  lines.push('];')
  lines.push('const TUTORIALS = [')
  for (const t of ordered) {
    lines.push(
      `  { slug: ${js(t.slug)}, group: ${js(t.group)}, title: ${js(stripBold(t.title))}, summary: ${js(stripBold(t.summary))}, status: ${js(t.status)}, next: ${js(t.next)}, faq: ${faqSlugs.has(t.slug)}, steps: [`,
    )
    for (const s of t.steps) {
      lines.push(
        `    { title: ${js(stripBold(s.title))}, tap: ${js(stripBold(s.tap))}, happens: ${js(stripBold(s.happens))}, check: ${js(stripBold(s.check))} },`,
      )
    }
    lines.push('  ] },')
  }
  lines.push('];')
  lines.push('const FAQ = [')
  for (const f of faq)
    lines.push(
      `  { group: ${js(f.group)}, question: ${js(stripBold(f.question))}, answer: ${js(f.answer)}, tutorial: ${js(f.tutorial)} },`,
    )
  lines.push('];')
  lines.push(END)
  return lines.join('\n')
}

function main() {
  const check = process.argv.includes('--check')
  const html = readFileSync(MOCKUP, 'utf8')
  const start = html.indexOf(BEGIN)
  const end = html.indexOf(END)
  if (start < 0 || end < 0 || end < start) throw new Error(`${MOCKUP}: no ${BEGIN} … ${END} block`)
  const groups = readGroups()
  const tutorials = readTutorials()
  const block = renderBlock(groups, tutorials, readFaq(groups))
  const next = html.slice(0, start) + block + html.slice(end + END.length)
  // The mockup's inline programs must still parse (the build does the same check).
  for (const match of next.matchAll(/<script>([\s\S]*?)<\/script>/g))
    new Script(match[1] as string, { filename: 'rotra-queue.html' })
  if (next === html) {
    console.log('Tutorials block is up to date.')
    return
  }
  if (check) {
    console.error('Tutorials block is stale: run node apps/e2e/src/scripts/tutorials-sync.ts')
    process.exit(1)
  }
  writeFileSync(MOCKUP, next)
  console.log(
    `Wrote the Tutorials block: ${groups.length} groups, ${tutorials.length} tutorials, ${tutorials.reduce((n, t) => n + t.steps.length, 0)} steps.`,
  )
}

main()
