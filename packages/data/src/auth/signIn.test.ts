import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const checkedAt = '2026-11-02T10:15:00.000Z'
const credentials = { identifier: 'club@example.com', password: 'secret' }
const sessionOf = (id: string) => ({ account: { id, name: 'X', audience: 'club' } })

/** Fresh module state per test: the device index and the outbox view are per-tab module state. */
async function load() {
  vi.resetModules()
  const auth = await import('./fetchers')
  const outbox = await import('../outbox/state')
  const device = await import('../device/deviceIndex')
  const sync = await import('../sync/fetchers')
  return { ...auth, ...outbox, ...device, ...sync }
}

describe('Real sign-in › outbox and account', () => {
  const fetchMock = vi.fn()
  const reply = (status: number, body: unknown) =>
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ROTRA_DATA_MODE', 'real')
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('navigator', { onLine: true })
    fetchMock.mockReset()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('learns the account at sign-in, forgets it at sign-out, and learns the next one', async () => {
    const m = await load()
    reply(200, sessionOf('club-1'))
    await m.signIn('club', credentials)
    expect(m.outboxLoadedFor()).toBe('club-1')
    await expect(m.resolveAccountId()).resolves.toBe('club-1')

    reply(200, null)
    await m.signOut('club')
    expect(m.outboxLoadedFor()).toBeNull()

    reply(200, sessionOf('club-2'))
    await m.signIn('club', credentials)
    expect(m.outboxLoadedFor()).toBe('club-2')
    await expect(m.resolveAccountId()).resolves.toBe('club-2')
  })

  it('a Player sign-out forgets the account too', async () => {
    const m = await load()
    reply(200, { account: { id: 'player-1', name: 'P', audience: 'player' } })
    await m.signIn('player', credentials)
    expect(m.outboxLoadedFor()).toBe('player-1')
    reply(200, null)
    await m.signOut('player')
    expect(m.outboxLoadedFor()).toBeNull()
  })

  it('with no account known, reads never notify (no sync request loop)', async () => {
    const m = await load()
    const listener = vi.fn()
    m.subscribeOutbox(listener)
    for (let i = 0; i < 20; i++) await m.ensureOutboxLoaded()
    for (let i = 0; i < 20; i++) await m.pathHasPendingWork(null)
    expect(listener).toHaveBeenCalledTimes(0)
    expect(m.outboxLoadedFor()).toBeNull()
  })

  it('after sign-in, sync reads do not notify again', async () => {
    const m = await load()
    const listener = vi.fn()
    m.subscribeOutbox(listener)
    reply(200, sessionOf('club-1'))
    await m.signIn('club', credentials)
    const afterSignIn = listener.mock.calls.length
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ incompleteSessionIds: [], checkedAt }), { status: 200 }),
    )
    for (let i = 0; i < 10; i++) await m.getSyncStatus()
    expect(listener).toHaveBeenCalledTimes(afterSignIn)
    expect(m.outboxLoadedFor()).toBe('club-1')
  })
})
