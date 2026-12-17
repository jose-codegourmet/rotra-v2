// Where the tutorials live and how to read them all (#1226). Node-only (fs): never imported by an app.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTutorialFile, type Tutorial } from './parse.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(here, '../../../..')
export const TUTORIALS_DIR = path.join(REPO_ROOT, 'docs/tutorials/queue')
export const PICTURES_DIR = path.join(REPO_ROOT, 'apps/queue/public/tutorials')
/** Every `docs/tutorials/queue/<group>/<slug>.md`, in directory order (faq.md is not a tutorial). */
export function readTutorials(dir = TUTORIALS_DIR): Tutorial[] {
  const out: Tutorial[] = []
  for (const group of readdirSync(dir, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    for (const file of readdirSync(path.join(dir, group.name))) {
      if (!file.endsWith('.md')) continue
      const full = path.join(dir, group.name, file)
      out.push(parseTutorialFile(readFileSync(full, 'utf8'), path.relative(REPO_ROOT, full)))
    }
  }
  return out
}
