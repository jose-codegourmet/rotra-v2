// Captures what GET /api/players/{playerId}/compare puts on the wire when people other than the two compared players are on court, by
// running the real Player Route Handler and the real @rotra/db services (Prisma) against a throwaway local Postgres:
//
//   docker run -d --rm --name rotra-capture-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55439:5432 postgres:16-alpine
//   source ~/.nvm/nvm.sh && nvm use
//   ROTRA_CAPTURE_DB_URL=postgres://postgres:test@127.0.0.1:55439/postgres \
//     node node_modules/.pnpm/vitest@*/node_modules/vitest/vitest.mjs run --config apps/api/testdata/tools/capture-compare.config.mjs
//
// Refuses any host but 127.0.0.1/localhost. It creates its own database (rotra_capture_<n>) and drops it.
// Output: apps/api/internal/publicreads/testdata/compare.golden.json (commit it).
// With ROTRA_CAPTURE_CHECK=1 it writes nothing and compares the answers with that file: the TypeScript side's test.
//
// Only the Supabase session check is replaced: verifySubject answers the case's player (a case with no player is a visitor). The clock is
// fixed (cases.now, Date only); the Go test passes the same instant.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

vi.mock('../../../../packages/db/src/auth/supabase.ts', async (importOriginal) => ({
  ...(await importOriginal()),
  verifySubject: async () =>
    globalThis.__rotraSubject ? { provider: 'supabase', subject: globalThis.__rotraSubject } : null,
}))

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../../..')
const pkgDb = resolve(root, 'packages/db')
const testdata = resolve(here, '../../internal/publicreads/testdata')
const require = createRequire(`${pkgDb}/package.json`)
const { Client } = require('pg')

const adminUrl = process.env.ROTRA_CAPTURE_DB_URL
if (!adminUrl) throw new Error('Set ROTRA_CAPTURE_DB_URL (a local throwaway Postgres).')
const host = new URL(adminUrl).hostname
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host))
  throw new Error(`Refusing non-local host ${host}`)

const cases = JSON.parse(readFileSync(`${testdata}/compare.cases.json`, 'utf8'))
const dbName = `rotra_capture_${Date.now()}`
const dbUrl = (() => {
  const u = new URL(adminUrl)
  u.pathname = `/${dbName}`
  return u.toString()
})()

let admin
let db
let compare

beforeAll(async () => {
  admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  await admin.query(`CREATE DATABASE ${dbName}`)
  db = new Client({ connectionString: dbUrl })
  await db.connect()
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await admin.query(
      `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`,
    )
  }
  const dir = `${pkgDb}/prisma/migrations`
  for (const name of readdirSync(dir)
    .filter((n) => /^\d/.test(n))
    .sort()) {
    await db.query(readFileSync(`${dir}/${name}/migration.sql`, 'utf8'))
  }
  await db.query(readFileSync(`${testdata}/compare.seed.sql`, 'utf8'))
  process.env.DATABASE_URL = dbUrl
  process.env.ROTRA_DATA_MODE = 'real'
  const api = '../../../../apps/player/src/app/api'
  compare = (await import(`${api}/players/[playerId]/compare/route.ts`)).GET
})

afterAll(async () => {
  vi.useRealTimers()
  const { prisma } = await import('../../../../packages/db/src/client/prisma.ts')
  await prisma.$disconnect()
  await db?.end()
  await admin?.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`)
  await admin?.end()
})

// What Next does for a dynamic segment: the raw path segment, percent-decoded.
function dispatch(path) {
  const url = new URL(path, 'http://localhost:9001')
  const playerId = decodeURIComponent(url.pathname.split('/')[3])
  return compare(new Request(url), { params: Promise.resolve({ playerId }) })
}

const check = process.env.ROTRA_CAPTURE_CHECK === '1'

test(check ? 'check' : 'capture', async () => {
  expect(new Set(cases.cases.map((c) => c.name)).size).toBe(cases.cases.length)
  const golden = {}
  for (const c of cases.cases) {
    await db.query('SET session_replication_role = replica')
    for (const stmt of cases.reset) await db.query(stmt)
    for (const stmt of cases.scenarios[c.scenario]) await db.query(stmt)
    await db.query('SET session_replication_role = DEFAULT')
    // Date only: Prisma and the pg driver keep their timers.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(cases.now) })
    globalThis.__rotraSubject = c.player
    const res = await dispatch(c.path)
    vi.useRealTimers()
    const text = await res.text()
    let body
    try {
      body = JSON.parse(text)
    } catch {
      body = { __raw: text }
    }
    expect(res.status, c.name).not.toBe(500)
    golden[c.name] = {
      status: res.status,
      headers: Object.fromEntries([...res.headers.entries()].sort()),
      body,
    }
  }
  const file = `${testdata}/compare.golden.json`
  if (check) expect(golden).toEqual(JSON.parse(readFileSync(file, 'utf8')))
  else writeFileSync(file, `${JSON.stringify(golden, null, 2)}\n`)
})
