// Crop the tutorial step pictures to the region around the tapped control (December 4 and 9, 2026).
//
//   node apps/e2e/src/scripts/tutorials-focus.ts [--only <slug>] [--sheet <dir>] [--debug] [--check] [--force]
//
// Reads apps/queue/public/tutorials/<slug>/<nn>-<width>.webp. In each picture it finds the device
// frame (every pixel that is neither the poster's near-black nor one of its green shapes) and the
// mint highlight the capture script drew around the tapped control (the mint connected component
// inside the frame with the strongest glow around it); a picture with no detectable highlight uses
// the box already in focus.json, which can be set by hand. It then crops the picture to the region
// around the control, inside the device frame, at 16:10 for desktop (1120×700) and 4:3 for phones
// (720×540): the control takes about a fifth of the crop width on desktop and most of it on phones,
// and a crop never goes below 30% (desktop) or 60% (phone) of the frame width, so a small control
// still shows its surroundings. It rewrites the WebP (quality 86 stepping down by 8 until under
// 200 KB) and writes the control's box, normalised to the cropped picture, into
// apps/queue/public/tutorials/focus.json: `{ "<slug>/<nn>": { "375": [x, y, w, h] | null, "1280":
// [x, y, w, h] | null } }`. A picture that is already exactly the output size is finished and left
// as it is (a fresh capture never is), so the script is safe to run twice; `--force` crops those
// again from their current pixels. `--sheet <dir>` also writes contact sheets with the detected
// boxes drawn, to glance at. `--check` only reports pictures that still need the crop (exit 1).
// No new dependency: the pixel work runs on a canvas in Playwright's Chromium.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { REPO_ROOT } from '@rotra/data/tutorial/files'

const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test') as typeof import('@playwright/test')

const ROOT = path.join(REPO_ROOT, 'apps/queue/public/tutorials')
const FOCUS_FILE = path.join(ROOT, 'focus.json')
const MAX_BYTES = 200 * 1024
/** Output sizes by picture width: desktop 16:10, phone 4:3. */
const OUT = { 1280: [1120, 700], 375: [720, 540] } as const
/** How much of the crop width the control takes, and the least crop width as a share of the frame. */
const REGION = { 1280: { frac: 0.2, minW: 0.36 }, 375: { frac: 0.82, minW: 0.72 } } as const

type Box = [number, number, number, number]
type Analysis = {
  width: number
  height: number
  frame: Box | null
  highlight: Box | null
  /** The mint components considered, for the contact sheet and --debug */
  candidates: { box: Box; glow: number; edges: number; fill: number }[]
}
type FocusEntry = { 375: Box | null; 1280: Box | null }

function parseArgs(argv: string[]) {
  const opt = {
    only: null as string | null,
    sheet: null as string | null,
    check: false,
    debug: false,
    force: false,
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') opt.only = argv[++i] ?? null
    else if (argv[i] === '--sheet') opt.sheet = path.resolve(argv[++i] ?? '.')
    else if (argv[i] === '--check') opt.check = true
    else if (argv[i] === '--force') opt.force = true
    else if (argv[i] === '--debug') opt.debug = true
    else {
      console.error(`unknown argument ${argv[i]}`)
      process.exit(2)
    }
  }
  return opt
}

/**
 * Runs in the page: classifies the pixels of the drawn picture. `loose` widens what counts as mint
 * for a thin outline the generation blended darker; the caller tries strict first.
 */
function analyzeInPage(args: { dataUrl: string; loose: boolean }): Promise<Analysis> {
  const { dataUrl, loose } = args
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('decode failed'))
    img.onload = () => {
      const w = img.naturalWidth
      const h = img.naturalHeight
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return reject(new Error('no canvas'))
      ctx.drawImage(img, 0, 0)
      const d = ctx.getImageData(0, 0, w, h).data
      // The poster background: near-black, or any green-dominant pixel (the flat shapes, their teal
      // edges and the arrow's soft edge). The device frame, its bezel and the UI inside are everything else.
      const isPoster = (i: number) => {
        const r = d[i] as number
        const g = d[i + 1] as number
        const b = d[i + 2] as number
        return (r <= 18 && g <= 18 && b <= 18) || (g >= r + 8 && g >= b - 2)
      }
      const isMint = (i: number) => {
        const r = d[i] as number
        const g = d[i + 1] as number
        const b = d[i + 2] as number
        return loose
          ? g >= 130 && r <= 150 && g - r >= 60 && g - b >= 30
          : g >= 170 && r <= 150 && g - r >= 70 && g - b >= 40
      }
      // A soft mint glow over a dark surface.
      const isGlow = (i: number) => {
        const r = d[i] as number
        const g = d[i + 1] as number
        const b = d[i + 2] as number
        return g >= 70 && g < 200 && r <= 40 && g - r >= 60 && b <= g * 0.7
      }
      const cols = new Int32Array(w)
      const rows = new Int32Array(h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4
          if (!isPoster(i)) {
            cols[x] = (cols[x] as number) + 1
            rows[y] = (rows[y] as number) + 1
          }
        }
      }
      const minCol = Math.ceil(h * 0.03)
      const minRow = Math.ceil(w * 0.03)
      let x0 = -1
      let x1 = -1
      let y0 = -1
      let y1 = -1
      for (let x = 0; x < w; x++)
        if ((cols[x] as number) >= minCol) {
          if (x0 < 0) x0 = x
          x1 = x
        }
      for (let y = 0; y < h; y++)
        if ((rows[y] as number) >= minRow) {
          if (y0 < 0) y0 = y
          y1 = y
        }
      const frame: Box | null = x0 < 0 || y0 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]

      // Mint components inside the frame (inset 1%, so the arrow head touching the bezel is out).
      const candidates: { box: Box; glow: number; edges: number; fill: number }[] = []
      let highlight: Box | null = null
      if (frame) {
        const ix0 = frame[0] + Math.round(frame[2] * 0.01)
        const iy0 = frame[1] + Math.round(frame[3] * 0.01)
        const ix1 = frame[0] + frame[2] - Math.round(frame[2] * 0.01)
        const iy1 = frame[1] + frame[3] - Math.round(frame[3] * 0.01)
        const seen = new Uint8Array(w * h)
        const stack: number[] = []
        for (let y = iy0; y < iy1; y++) {
          for (let x = ix0; x < ix1; x++) {
            const p = y * w + x
            if (seen[p] || !isMint(p * 4)) continue
            let bx0 = x
            let bx1 = x
            let by0 = y
            let by1 = y
            let count = 0
            seen[p] = 1
            stack.push(p)
            while (stack.length) {
              const q = stack.pop() as number
              const qx = q % w
              const qy = (q - qx) / w
              count++
              if (qx < bx0) bx0 = qx
              if (qx > bx1) bx1 = qx
              if (qy < by0) by0 = qy
              if (qy > by1) by1 = qy
              const nb = [q - 1, q + 1, q - w, q + w, q - w - 1, q - w + 1, q + w - 1, q + w + 1]
              for (const n of nb) {
                const nx = n % w
                const ny = (n - nx) / w
                if (nx < ix0 || nx >= ix1 || ny < iy0 || ny >= iy1 || seen[n]) continue
                if (!isMint(n * 4)) continue
                seen[n] = 1
                stack.push(n)
              }
            }
            const bw = bx1 - bx0 + 1
            const bh = by1 - by0 + 1
            if (bw < 18 || bh < 12 || count < 40) continue
            // An outline (or a filled control) has mint along all four sides of its box; an arrow
            // head or a stray glyph does not. edges = the weakest side's coverage.
            const side = (vertical: boolean, at: number) => {
              let hit = 0
              const len = vertical ? bh : bw
              for (let k = 0; k < len; k++) {
                let found = false
                for (let t = -2; t <= 2 && !found; t++) {
                  const xx = vertical ? at + t : bx0 + k
                  const yy = vertical ? by0 + k : at + t
                  if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
                  found = isMint((yy * w + xx) * 4)
                }
                if (found) hit++
              }
              return hit / len
            }
            const edges = Math.min(
              side(false, by0),
              side(false, by1),
              side(true, bx0),
              side(true, bx1),
            )
            // Glow density in the ring 2–10 px outside the box.
            let glow = 0
            let ring = 0
            for (let yy = by0 - 10; yy <= by1 + 10; yy++) {
              for (let xx = bx0 - 10; xx <= bx1 + 10; xx++) {
                if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
                const inside = xx >= bx0 - 2 && xx <= bx1 + 2 && yy >= by0 - 2 && yy <= by1 + 2
                if (inside) continue
                ring++
                if (isGlow((yy * w + xx) * 4)) glow++
              }
            }
            candidates.push({
              box: [bx0, by0, bw, bh],
              glow: ring ? glow / ring : 0,
              edges,
              fill: count / (bw * bh),
            })
          }
        }
        candidates.sort((a, b) => b.glow - a.glow)
        // A hollow rectangle (the drawn outline) wins over a filled mint control; a filled one is
        // the highlight only when it glows (the outline hugs a mint button).
        // Last resort: a clean hollow rectangle at least 40 px wide, even without a visible glow.
        const best =
          candidates.find((c) => c.edges >= 0.6 && c.fill <= 0.45 && c.glow >= 0.015) ??
          candidates.find((c) => c.edges >= 0.6 && c.glow >= 0.03) ??
          candidates.find((c) => c.edges >= 0.7 && c.fill <= 0.3 && c.box[2] >= 40)
        if (best) highlight = best.box
      }
      resolve({ width: w, height: h, frame, highlight, candidates: candidates.slice(0, 6) })
    }
    img.src = dataUrl
  })
}

/** Runs in the page: draws the crop at the output size and encodes it as WebP. */
function cropInPage(args: {
  dataUrl: string
  crop: Box
  out: [number, number]
  quality: number
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('decode failed'))
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = args.out[0]
      canvas.height = args.out[1]
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('no canvas'))
      ctx.imageSmoothingQuality = 'high'
      const [x, y, w, h] = args.crop
      ctx.drawImage(img, x, y, w, h, 0, 0, args.out[0], args.out[1])
      resolve(canvas.toDataURL('image/webp', args.quality))
    }
    img.src = args.dataUrl
  })
}

/** Runs in the page: a contact sheet of pictures with their boxes drawn (frame blue, highlight magenta, other candidates grey). */
function sheetInPage(args: {
  items: { dataUrl: string; label: string; a: Analysis }[]
  cell: [number, number]
}): Promise<string> {
  return new Promise((resolve) => {
    const { items, cell } = args
    const cols = 4
    const rows = Math.ceil(items.length / cols)
    const canvas = document.createElement('canvas')
    canvas.width = cols * cell[0]
    canvas.height = rows * (cell[1] + 18)
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#222'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    let pending = items.length
    items.forEach((it, i) => {
      const img = new Image()
      const done = () => {
        if (--pending === 0) resolve(canvas.toDataURL('image/png'))
      }
      img.onerror = done
      img.onload = () => {
        const ox = (i % cols) * cell[0]
        const oy = Math.floor(i / cols) * (cell[1] + 18)
        const s = Math.min(cell[0] / it.a.width, cell[1] / it.a.height)
        ctx.drawImage(img, ox, oy, it.a.width * s, it.a.height * s)
        const draw = (b: Box, color: string, lw: number) => {
          ctx.strokeStyle = color
          ctx.lineWidth = lw
          ctx.strokeRect(ox + b[0] * s, oy + b[1] * s, b[2] * s, b[3] * s)
        }
        for (const c of it.a.candidates) draw(c.box, '#999', 1)
        if (it.a.frame) draw(it.a.frame, '#3b82f6', 2)
        if (it.a.highlight) draw(it.a.highlight, '#ff00ff', 3)
        ctx.fillStyle = '#fff'
        ctx.font = '12px sans-serif'
        ctx.fillText(it.label, ox + 4, oy + cell[1] + 13)
        done()
      }
      img.src = it.dataUrl
    })
  })
}

/**
 * The crop box around the control: the control takes `frac` of the crop width (at least `minW` of
 * the frame's width), at the output aspect, centred on the control and kept inside the frame. With
 * no control (nothing detected, nothing in focus.json) the crop is the frame's top at that aspect.
 */
function cropBox(
  frame: Box,
  control: Box | null,
  out: [number, number],
  region: { frac: number; minW: number },
): Box {
  const aspect = out[0] / out[1]
  let w = frame[2]
  if (control) w = Math.min(frame[2], Math.max(control[2] / region.frac, frame[2] * region.minW))
  let h = w / aspect
  if (h > frame[3]) {
    h = frame[3]
    w = h * aspect
  }
  const cx = control ? control[0] + control[2] / 2 : frame[0] + frame[2] / 2
  const cy = control ? control[1] + control[3] / 2 : frame[1] + h / 2
  const x = Math.max(frame[0], Math.min(frame[0] + frame[2] - w, cx - w / 2))
  const y = Math.max(frame[1], Math.min(frame[1] + frame[3] - h, cy - h / 2))
  return [Math.round(x), Math.round(y), Math.round(w), Math.round(h)]
}

const round = (n: number) => Math.round(n * 10000) / 10000

async function main() {
  const opt = parseArgs(process.argv.slice(2))
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.setContent('<body></body>')
  let focus: Record<string, FocusEntry> = {}
  try {
    focus = JSON.parse(readFileSync(FOCUS_FILE, 'utf8'))
  } catch {
    focus = {}
  }
  const stale: string[] = []
  const noHighlight: string[] = []
  const noFrame: string[] = []
  const over: string[] = []
  let cropped = 0
  let kept = 0
  const sheetItems: { dataUrl: string; label: string; a: Analysis }[] = []
  let sheetNo = 0
  const flushSheet = async (force: boolean) => {
    if (!opt.sheet || sheetItems.length === 0 || (!force && sheetItems.length < 24)) return
    mkdirSync(opt.sheet, { recursive: true })
    const items = sheetItems.splice(0, 24)
    const png = await page.evaluate(sheetInPage, { items, cell: [320, 230] as [number, number] })
    writeFileSync(
      path.join(opt.sheet, `sheet-${String(++sheetNo).padStart(2, '0')}.png`),
      Buffer.from(png.split(',')[1] as string, 'base64'),
    )
  }
  try {
    for (const slug of readdirSync(ROOT, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()) {
      if (opt.only && slug !== opt.only) continue
      const files = readdirSync(path.join(ROOT, slug))
        .filter((f) => /^\d\d-(375|1280)\.webp$/.test(f))
        .sort()
      for (const file of files) {
        const m = file.match(/^(\d\d)-(375|1280)\.webp$/) as RegExpMatchArray
        const nn = m[1] as string
        const width = Number(m[2]) as 375 | 1280
        const key = `${slug}/${nn}`
        const label = `${key}-${width}`
        const filePath = path.join(ROOT, slug, file)
        const dataUrl = `data:image/webp;base64,${readFileSync(filePath).toString('base64')}`
        let a = await page.evaluate(analyzeInPage, { dataUrl, loose: false })
        if (a.frame && !a.highlight)
          a = await page.evaluate(analyzeInPage, { dataUrl, loose: true })
        if (!a.frame) {
          noFrame.push(label)
          continue
        }
        const out = OUT[width] as unknown as [number, number]
        const already = !opt.force && a.width === out[0] && a.height === out[1]
        const stored = focus[key]?.[width] ?? null
        const control: Box | null =
          a.highlight ??
          (stored
            ? [stored[0] * a.width, stored[1] * a.height, stored[2] * a.width, stored[3] * a.height]
            : null)
        const crop: Box = already
          ? [0, 0, a.width, a.height]
          : cropBox(a.frame, control, out, REGION[width])
        if (opt.debug)
          console.log(
            label,
            'frame',
            a.frame.join('x'),
            a.candidates
              .map(
                (c) =>
                  `[${c.box.join(',')} glow ${c.glow.toFixed(3)} edges ${c.edges.toFixed(2)} fill ${c.fill.toFixed(2)}]`,
              )
              .join(' '),
          )
        if (opt.check) {
          if (!already) stale.push(label)
          continue
        }
        if (already) kept++
        else {
          let quality = 0.86
          let buffer = Buffer.from(
            (await page.evaluate(cropInPage, { dataUrl, crop, out, quality })).split(
              ',',
            )[1] as string,
            'base64',
          )
          while (buffer.length > MAX_BYTES && quality > 0.5) {
            quality -= 0.08
            buffer = Buffer.from(
              (await page.evaluate(cropInPage, { dataUrl, crop, out, quality })).split(
                ',',
              )[1] as string,
              'base64',
            )
          }
          if (buffer.length > MAX_BYTES)
            over.push(`${label} (${Math.round(buffer.length / 1024)} KB)`)
          writeFileSync(filePath, buffer)
          cropped++
        }
        focus[key] ??= { 375: null, 1280: null }
        const entry = focus[key]
        if (control) {
          const [hx, hy, hw, hh] = control
          entry[width] = [
            round((hx - crop[0]) / crop[2]),
            round((hy - crop[1]) / crop[3]),
            round(hw / crop[2]),
            round(hh / crop[3]),
          ]
        } else {
          entry[width] = null
        }
        if (!a.highlight) noHighlight.push(`${label}${stored ? ' (box from focus.json)' : ''}`)
        if (opt.sheet) {
          sheetItems.push({ dataUrl, label, a })
          await flushSheet(false)
        }
      }
    }
    await flushSheet(true)
  } finally {
    await browser.close()
  }
  if (opt.check) {
    if (noFrame.length) console.log(`No device frame found: ${noFrame.join(', ')}`)
    if (stale.length) {
      console.log(`Not cropped yet: ${stale.join(', ')}`)
      process.exit(1)
    }
    console.log('Every tutorial picture is cropped to its control.')
    return
  }
  // Biome's JSON layout: one line per box, so `make check` (which lints apps/queue/public) stays green.
  const box = (b: Box | null) => (b ? `[${b.join(', ')}]` : 'null')
  const entries = Object.entries(focus)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([k, v]) =>
        `  ${JSON.stringify(k)}: {\n    "375": ${box(v[375])},\n    "1280": ${box(v[1280])}\n  }`,
    )
  writeFileSync(FOCUS_FILE, `{\n${entries.join(',\n')}\n}\n`)
  console.log(
    `Cropped ${cropped} picture(s), kept ${kept}; wrote ${path.relative(REPO_ROOT, FOCUS_FILE)}`,
  )
  if (noFrame.length) console.log(`No device frame found: ${noFrame.join(', ')}`)
  if (noHighlight.length) console.log(`No highlight found: ${noHighlight.join(', ')}`)
  if (over.length) {
    console.log(`Still over 200 KB: ${over.join(', ')}`)
    process.exit(1)
  }
}

await main()
