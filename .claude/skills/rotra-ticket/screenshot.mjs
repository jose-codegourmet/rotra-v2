#!/usr/bin/env node
/**
 * Playwright screenshots for /rotra-ticket. Headless Chromium, compressed JPEGs, no browser pane:
 * cheap in tokens. Reuses apps/e2e's @playwright/test install, nothing new to add.
 *
 *   node .claude/skills/rotra-ticket/screenshot.mjs \
 *     --url http://localhost:9100/sessions/abc --out screenshots/tickets/Q31 --name q31.2-roster \
 *     [--viewports 375,1280] [--themes dark,light] [--wait "text=Roster"] [--click "button:has-text('Requests')"]... \
 *     [--full] [--quality 60] [--delay 400] [--cookie name=value]... [--theme-key rotra-queue-theme]
 *
 * --cookie sets a cookie on the page's origin before load (mock sign-in: rotra-mock-club=<urlencoded JSON>).
 * --theme-key writes the theme into that localStorage key before load, which is how the real apps
 * remember light/dark (queue: rotra-queue-theme); without it an app page shoots dark in both themes.
 *
 * Output: <out>/<name>-<viewport>-<theme>.jpg (matches the screenshots/tickets/<key>/ convention).
 * Theme is set through <html data-theme> (dark is the default) before load, so the app's ThemeProvider
 * reads it; nothing is written to localStorage.
 * Repeat --click for several steps; each one waits for the element, clicks, then waits --delay ms.
 */
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../../..')
const requireFromE2e = createRequire(path.join(repo, 'apps/e2e/package.json'))
const { chromium } = requireFromE2e('@playwright/test')

const args = process.argv.slice(2)
const opt = { viewports: '375,1280', themes: 'dark,light', quality: '60', delay: '400', click: [], cookie: [], full: false }
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--full') opt.full = true
  else if (a === '--click') opt.click.push(args[++i])
  else if (a === '--cookie') opt.cookie.push(args[++i])
  else if (a.startsWith('--')) opt[a.slice(2)] = args[++i]
}
if (!opt.url || !opt.out || !opt.name) {
  console.error('usage: screenshot.mjs --url <url> --out <dir> --name <base> [--viewports 375,1280] [--themes dark,light] [--wait <selector>] [--click <selector>]... [--full] [--quality 60] [--delay 400]')
  process.exit(2)
}

const outDir = path.resolve(repo, opt.out)
mkdirSync(outDir, { recursive: true })
const viewports = opt.viewports.split(',').map((v) => Number(v.trim()))
const themes = opt.themes.split(',').map((t) => t.trim())
const heights = { 375: 812, 768: 1024, 1280: 800 }

const browser = await chromium.launch()
const written = []
try {
  for (const theme of themes) {
    for (const width of viewports) {
      const context = await browser.newContext({
        viewport: { width, height: heights[width] ?? 900 },
        deviceScaleFactor: 1,
        colorScheme: theme === 'light' ? 'light' : 'dark',
        reducedMotion: 'reduce',
      })
      await context.addInitScript(
        ({ t, key }) => {
          // The apps remember the choice in localStorage (--theme-key, e.g. rotra-queue-theme) and
          // their theme script applies it before first paint; the attribute covers the prototypes.
          if (key) {
            try {
              localStorage.setItem(key, t)
            } catch {}
          }
          const apply = () => document.documentElement.setAttribute('data-theme', t)
          apply()
          new MutationObserver(() => {
            if (document.documentElement.getAttribute('data-theme') !== t) apply()
          }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
        },
        { t: theme, key: opt['theme-key'] ?? '' },
      )
      if (opt.cookie.length)
        await context.addCookies(opt.cookie.map((c) => {
          const eq = c.indexOf('=')
          return { name: c.slice(0, eq), value: c.slice(eq + 1), url: new URL(opt.url).origin }
        }))
      const page = await context.newPage()
      await page.goto(opt.url, { waitUntil: 'networkidle' })
      if (opt.wait) await page.waitForSelector(opt.wait, { timeout: 15000 })
      for (const selector of opt.click) {
        await page.locator(selector).first().click({ timeout: 15000 })
        await page.waitForTimeout(Number(opt.delay))
      }
      await page.waitForTimeout(Number(opt.delay))
      const file = path.join(outDir, `${opt.name}-${width}-${theme}.jpg`)
      await page.screenshot({ path: file, type: 'jpeg', quality: Number(opt.quality), fullPage: opt.full })
      written.push(path.relative(repo, file))
      await context.close()
    }
  }
} finally {
  await browser.close()
}
for (const f of written) console.log(f)
