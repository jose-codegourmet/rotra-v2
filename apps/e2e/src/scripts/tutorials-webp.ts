// Publish the Higgsfield results as the tutorial step pictures (#1226).
//
//   node apps/e2e/src/scripts/tutorials-webp.ts [--only <slug>] [--in <dir>]
//
// Reads `<in>/<slug>/<nn>-<width>.png` (default apps/e2e/.tutorials/gen) and writes
// apps/queue/public/tutorials/<slug>/<nn>-<width>.webp at the published sizes: 1280×800 for
// desktop (16:10) and 750×1000 for phone (3:4). Playwright renders the PNG at that size and
// screenshots it as WebP, quality 82 stepping down by 8 until the file is under 200 KB.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { REPO_ROOT } from '@rotra/data/tutorial/files'

const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test') as typeof import('@playwright/test')

const OUT_ROOT = path.join(REPO_ROOT, 'apps/queue/public/tutorials')
const MAX_BYTES = 200 * 1024

function parseArgs(argv: string[]) {
  const opt = { only: null as string | null, in: path.join(REPO_ROOT, 'apps/e2e/.tutorials/gen') }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') opt.only = argv[++i] ?? null
    else if (argv[i] === '--in') opt.in = path.resolve(argv[++i] ?? opt.in)
    else {
      console.error(`unknown argument ${argv[i]}`)
      process.exit(2)
    }
  }
  return opt
}

async function main() {
  const opt = parseArgs(process.argv.slice(2))
  const browser = await chromium.launch()
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  let written = 0
  const over: string[] = []
  try {
    for (const slug of readdirSync(opt.in).sort()) {
      if (opt.only && slug !== opt.only) continue
      const files = readdirSync(path.join(opt.in, slug)).filter((f) =>
        /^\d\d-(375|1280)\.png$/.test(f),
      )
      if (files.length === 0) continue
      mkdirSync(path.join(OUT_ROOT, slug), { recursive: true })
      for (const file of files.sort()) {
        const [width, height] = file.endsWith('-1280.png') ? [1280, 800] : [750, 1000]
        await page.setViewportSize({ width, height })
        const src = readFileSync(path.join(opt.in, slug, file)).toString('base64')
        await page.setContent(
          `<body style="margin:0;background:#0B0B0C"><img src="data:image/png;base64,${src}" style="width:${width}px;height:${height}px;display:block;object-fit:cover"></body>`,
        )
        await page.waitForTimeout(100)
        let quality = 82
        let buffer = await page.screenshot({ type: 'webp', quality })
        while (buffer.length > MAX_BYTES && quality > 50) {
          quality -= 8
          buffer = await page.screenshot({ type: 'webp', quality })
        }
        const out = path.join(OUT_ROOT, slug, file.replace('.png', '.webp'))
        writeFileSync(out, buffer)
        if (buffer.length > MAX_BYTES)
          over.push(`${slug}/${file} (${Math.round(buffer.length / 1024)} KB)`)
        written++
      }
    }
  } finally {
    await browser.close()
  }
  console.log(`Wrote ${written} WebP file(s) to ${path.relative(REPO_ROOT, OUT_ROOT)}`)
  if (over.length) {
    console.log(`Still over 200 KB: ${over.join(', ')}`)
    process.exit(1)
  }
}

await main()
