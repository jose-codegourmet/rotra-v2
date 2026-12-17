// Capture one picture per tutorial step from the MOCK-mode Queue app (#1226; owner, December 10, 2026:
// plain Playwright captures at 3×, cropped to the region around the tapped control, no art pass).
//
//   node apps/e2e/src/scripts/tutorials-capture.ts [--base http://localhost:9100] [--only <slug>] [--out <dir>]
//
// Reads every tutorial under docs/tutorials/queue/*/ (see docs/tutorials/README.md for the file
// format), signs in to mock mode with the club cookie, and for each tutorial opens one fresh
// browser context per width (375 and 1280, dark theme). The mock store lives in the page's memory,
// so a fresh context is a clean slate and every step after the first navigates client-side
// (window.nd.router, the App Router's dev handle) to keep the state the earlier steps built.
// Per step it runs the `setup=` actions, re-navigates when the step's Route differs from the
// current path, waits for the network to go idle, draws a mint outline around the `highlight=`
// control and saves `<out>/<slug>/<nn>-<width>.png`: the part of the viewport around that control,
// at 16:10 on desktop (the control about a fifth of the crop width) and 4:3 on phones (most of it),
// never narrower than 36% / 72% of the viewport, at 3× device pixels (tutorials-webp.ts scales it
// to the published size). A step without a highlight gets the top of the viewport at that aspect. A `Before: <slug>[#<step>]` header runs that
// tutorial's setup actions (through that step) first, without capturing. Math.random is seeded in
// every context so generated drafts come out the same on every run. A failing selector never aborts the run:
// the step is captured without its highlight, logged, and listed at the end (exit code 1).
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { REPO_ROOT, readTutorials } from '@rotra/data/tutorial/files'
import { parseCapture, type Tutorial, type TutorialStep } from '@rotra/data/tutorial/parse'

const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test') as typeof import('@playwright/test')

const DEFAULT_OUT = path.join(REPO_ROOT, 'apps/e2e/.tutorials/raw')

// packages/data/src/fixtures/clubs.ts DEMO_CLUB_ID and packages/data/src/auth/cookie.ts
const DEMO_CLUB_ID = '6cd364d4-0e3a-5c3d-9e75-2116cc845714'
const MOCK_COOKIE = {
  name: 'rotra-mock-club',
  value: encodeURIComponent(
    JSON.stringify({ account: { id: DEMO_CLUB_ID, name: 'Lahug Smash Club', audience: 'club' } }),
  ),
}
const WIDTHS = [
  { width: 375, height: 812, deviceScaleFactor: 3, aspect: 4 / 3, frac: 0.82, minW: 0.72 },
  { width: 1280, height: 800, deviceScaleFactor: 3, aspect: 16 / 10, frac: 0.2, minW: 0.36 },
] as const
const ACTION_TIMEOUT = 8000
const SETTLE_MS = 450
/** Capture overlay only (never app UI): the mint accent of the landing page art. */
const HIGHLIGHT_COLOR = '#00FF88'

type Options = { base: string; only: string | null; out: string }

function parseArgs(argv: string[]): Options {
  const opt: Options = { base: 'http://localhost:9100', only: null, out: DEFAULT_OUT }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--base') opt.base = argv[++i] ?? opt.base
    else if (a === '--only') opt.only = argv[++i] ?? null
    else if (a === '--out') opt.out = path.resolve(argv[++i] ?? opt.out)
    else {
      console.error(`unknown argument ${a}`)
      process.exit(2)
    }
  }
  opt.base = opt.base.replace(/\/$/, '')
  return opt
}

type Page = import('@playwright/test').Page
type Failure = { slug: string; step: number; width: number; message: string }

/** `label=Text` is not a public Playwright engine; everything else is passed through as written. */
function toLocator(page: Page, selector: string) {
  const label = selector.match(/^label=(.+)$/)
  if (label) return page.getByLabel(label[1] as string, { exact: true })
  return page.locator(selector)
}

function currentRoute(page: Page) {
  const url = new URL(page.url())
  return `${url.pathname}${url.search}`
}

/**
 * Network idle, a beat for the next render to start (the mock latency is 400 ms, so skeletons
 * appear after the first paint), then no `Skeleton` (its pulse class) or aria-busy region left.
 */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: ACTION_TIMEOUT }).catch(() => {})
  await page.waitForTimeout(SETTLE_MS)
  await hideDevChrome(page)
  await page
    .waitForFunction(
      () =>
        document.querySelectorAll('[class*="animate-[pulse"], [aria-busy="true"], [aria-busy=""]')
          .length === 0,
      null,
      { timeout: ACTION_TIMEOUT },
    )
    .catch(() => {})
  await page.waitForTimeout(SETTLE_MS)
}

/** First page: a full load. Later routes: the App Router's client navigation keeps the mock store. */
async function navigate(page: Page, base: string, route: string, first: boolean) {
  if (first) {
    await page.goto(`${base}${route}`, { waitUntil: 'networkidle' })
    await settle(page)
    return
  }
  if (currentRoute(page) === route) return
  const clientSide = await page.evaluate((r) => {
    const nd = (window as unknown as { nd?: { router?: { push?: (href: string) => void } } }).nd
    if (!nd?.router?.push) return false
    nd.router.push(r)
    return true
  }, route)
  if (!clientSide) {
    await page.goto(`${base}${route}`, { waitUntil: 'networkidle' })
    await settle(page)
    return
  }
  await page
    .waitForURL((url) => `${url.pathname}${url.search}` === route, { timeout: ACTION_TIMEOUT })
    .catch(() => {})
  await settle(page)
}

async function runSetup(page: Page, action: string) {
  const fill = action.match(/^fill:(.+)$/)
  if (fill) {
    const body = fill[1] as string
    const eq = body.lastIndexOf('=')
    if (eq < 0) throw new Error(`fill without a value: ${action}`)
    const locator = toLocator(page, body.slice(0, eq)).first()
    await locator.fill(body.slice(eq + 1), { timeout: ACTION_TIMEOUT })
    return
  }
  const sleep = action.match(/^sleep:(\d+)$/)
  if (sleep) {
    await page.waitForTimeout(Number(sleep[1] as string))
    return
  }
  const wait = action.match(/^wait:(.+)$/)
  if (wait) {
    await toLocator(page, wait[1] as string)
      .first()
      .waitFor({ state: 'visible', timeout: ACTION_TIMEOUT })
    return
  }
  await toLocator(page, action).first().click({ timeout: ACTION_TIMEOUT })
  await settle(page)
}

const OVERLAY_ID = 'rotra-tutorial-highlight'

/**
 * Dev-only chrome that is not part of the app: Next's dev overlay badge and the TanStack devtools
 * button. Added after hydration (React owns <html> and drops a style injected before it).
 */
async function hideDevChrome(page: Page) {
  await page
    .evaluate(() => {
      if (document.getElementById('rotra-tutorial-hide-dev')) return
      const style = document.createElement('style')
      style.id = 'rotra-tutorial-hide-dev'
      style.textContent = 'nextjs-portal, .tsqd-parent-container { display: none !important; }'
      document.head.appendChild(style)
    })
    .catch(() => {})
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * The crop around the control, in viewport CSS pixels: the control takes `frac` of the crop width
 * (at least `minW` of the viewport), at `aspect`, centred on the control and kept inside the viewport.
 * Without a control: the top of the viewport at that aspect.
 */
function cropBox(control: Box | null, size: (typeof WIDTHS)[number]): Box {
  let width: number = size.width
  if (control)
    width = Math.min(size.width, Math.max(control.width / size.frac, size.width * size.minW))
  let height = width / size.aspect
  if (height > size.height) {
    height = size.height
    width = height * size.aspect
  }
  const cx = control ? control.x + control.width / 2 : size.width / 2
  const cy = control ? control.y + control.height / 2 : height / 2
  const x = Math.max(0, Math.min(size.width - width, cx - width / 2))
  const y = Math.max(0, Math.min(size.height - height, cy - height / 2))
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

async function drawHighlight(page: Page, selector: string): Promise<Box> {
  const locator = toLocator(page, selector).first()
  await locator.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT })
  // Centre the control: a minimal scroll can leave it under the sticky footer bar or the dock.
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
  await page.waitForTimeout(250)
  const box = await locator.boundingBox()
  if (!box) throw new Error(`no bounding box for ${selector}`)
  await page.evaluate(
    ({ box, id, color }) => {
      document.getElementById(id)?.remove()
      const el = document.createElement('div')
      el.id = id
      const pad = 4
      Object.assign(el.style, {
        position: 'fixed',
        left: `${box.x - pad}px`,
        top: `${box.y - pad}px`,
        width: `${box.width + pad * 2}px`,
        height: `${box.height + pad * 2}px`,
        border: `2px solid ${color}`,
        borderRadius: '10px',
        boxShadow: `0 0 0 3px ${color}33, 0 0 18px 4px ${color}66`,
        pointerEvents: 'none',
        zIndex: '2147483647',
        boxSizing: 'border-box',
      })
      document.body.appendChild(el)
    },
    { box, id: OVERLAY_ID, color: HIGHLIGHT_COLOR },
  )
  return box
}

async function clearHighlight(page: Page) {
  await page.evaluate((id) => document.getElementById(id)?.remove(), OVERLAY_ID)
}

/** Runs a step's navigation and setup actions; returns the error message of the first failure. */
async function reachStep(
  page: Page,
  base: string,
  step: TutorialStep,
  width: number,
  first: boolean,
) {
  const capture = parseCapture(step.capture, width)
  if (!capture.navAfter || first) await navigate(page, base, step.route, first)
  for (const action of capture.setup) {
    try {
      await runSetup(page, action)
    } catch (error) {
      return `setup \`${action}\`: ${describe(error)}`
    }
  }
  if (capture.navAfter && !first) await navigate(page, base, step.route, false)
  return null
}

/** The first line of a Playwright error plus the line that says why (e.g. what intercepted the click). */
function describe(error: unknown) {
  const lines = (error as Error).message.split('\n').map((l) => l.trim())
  const why = lines.find((l) => /intercepts pointer events|not visible|hidden|resolved to/.test(l))
  return why && why !== lines[0] ? `${lines[0]} (${why})` : lines[0]
}

async function captureTutorial(
  browser: import('@playwright/test').Browser,
  opt: Options,
  tutorial: Tutorial,
  bySlug: Map<string, Tutorial>,
  failures: Failure[],
) {
  const outDir = path.join(opt.out, tutorial.slug)
  mkdirSync(outDir, { recursive: true })
  for (const size of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.deviceScaleFactor,
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      locale: 'en-PH',
      timezoneId: 'Asia/Manila',
    })
    await context.addInitScript(() => {
      // Deterministic drafts: a small seeded generator in place of Math.random (mulberry32).
      let seed = 0x1226
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
      const apply = () => document.documentElement.setAttribute('data-theme', 'dark')
      apply()
      new MutationObserver(() => {
        if (document.documentElement.getAttribute('data-theme') !== 'dark') apply()
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    })
    await context.addCookies([{ ...MOCK_COOKIE, url: opt.base }])
    const page = await context.newPage()
    page.setDefaultTimeout(ACTION_TIMEOUT)
    try {
      let first = true
      // `Before:` chain, nearest first, each run only once and never capturing.
      const chain: { tutorial: Tutorial; through: number | null }[] = []
      const seen = new Set<string>([tutorial.slug])
      let cursor: Tutorial | undefined = tutorial
      while (cursor?.before) {
        if (seen.has(cursor.before.slug)) throw new Error(`Before: cycle at ${cursor.before.slug}`)
        const prior = bySlug.get(cursor.before.slug)
        if (!prior)
          throw new Error(`${tutorial.slug}: Before: ${cursor.before.slug} is not a tutorial`)
        seen.add(prior.slug)
        chain.unshift({ tutorial: prior, through: cursor.before.through })
        cursor = prior
      }
      for (const { tutorial: prior, through } of chain) {
        for (const step of prior.steps) {
          if (through !== null && step.number > through) break
          const problem = await reachStep(page, opt.base, step, size.width, first)
          first = false
          if (problem)
            failures.push({
              slug: tutorial.slug,
              step: step.number,
              width: size.width,
              message: `before ${prior.slug} step ${step.number}: ${problem}`,
            })
        }
      }
      for (const step of tutorial.steps) {
        let problem = await reachStep(page, opt.base, step, size.width, first)
        first = false
        const highlight = parseCapture(step.capture, size.width).highlight
        let control: Box | null = null
        if (!problem && highlight) {
          try {
            control = await drawHighlight(page, highlight)
          } catch (error) {
            problem = `highlight \`${highlight}\`: ${describe(error)}`
          }
        }
        const file = path.join(outDir, `${String(step.number).padStart(2, '0')}-${size.width}.png`)
        await page.screenshot({ path: file, type: 'png', clip: cropBox(control, size) })
        await clearHighlight(page).catch(() => {})
        const tag = `${tutorial.slug} ${String(step.number).padStart(2, '0')} @${size.width}`
        if (problem) {
          failures.push({
            slug: tutorial.slug,
            step: step.number,
            width: size.width,
            message: problem,
          })
          console.log(`  FAIL ${tag}: ${problem}`)
        } else console.log(`  ok   ${tag}`)
      }
    } finally {
      await context.close()
    }
  }
}

async function main() {
  const opt = parseArgs(process.argv.slice(2))
  const tutorials = readTutorials()
  const bySlug = new Map(tutorials.map((t) => [t.slug, t]))
  const selected = opt.only ? tutorials.filter((t) => t.slug === opt.only) : tutorials
  if (selected.length === 0) {
    console.error(opt.only ? `no tutorial with slug ${opt.only}` : 'no tutorials found')
    process.exit(2)
  }
  mkdirSync(opt.out, { recursive: true })
  const failures: Failure[] = []
  const browser = await chromium.launch()
  try {
    for (const tutorial of selected) {
      console.log(`${tutorial.slug} (${tutorial.steps.length} steps)`)
      await captureTutorial(browser, opt, tutorial, bySlug, failures)
    }
  } finally {
    await browser.close()
  }
  console.log(`\nWrote ${path.relative(REPO_ROOT, opt.out)}/<slug>/<nn>-<width>.png`)
  if (failures.length) {
    console.log(`\n${failures.length} step capture(s) without a highlight:`)
    for (const f of failures) console.log(`- ${f.slug} step ${f.step} @${f.width}: ${f.message}`)
    process.exit(1)
  }
  console.log('All steps captured with their highlight.')
}

await main()
