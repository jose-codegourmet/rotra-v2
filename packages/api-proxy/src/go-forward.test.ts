import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { forwardToGo, type GoApp, isMovedPath, sendToGo } from './go-forward.ts'

const NAMES = ['ROTRA_GO_API_URL', 'ROTRA_GO_MOVED_AREAS', 'ROTRA_PROXY_SECRET']
const before = NAMES.map((name) => [name, process.env[name]] as const)
const realFetch = globalThis.fetch
afterEach(() => {
  for (const [name, value] of before) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  globalThis.fetch = realFetch
})
const areas = (value: string) => {
  process.env.ROTRA_GO_MOVED_AREAS = value
}

test('a plain entry moves the whole-segment prefix', () => {
  areas('/api/auth, /api/claim/')
  assert.equal(isMovedPath('/api/auth'), true)
  assert.equal(isMovedPath('/api/auth/google/start'), true)
  assert.equal(isMovedPath('/api/claim/abc/google'), true)
  assert.equal(isMovedPath('/api/authors'), false)
  assert.equal(isMovedPath('/api/register'), false)
})

test('nothing moves with no entries', () => {
  areas('')
  assert.equal(isMovedPath('/api/auth'), false)
})

test('an = entry matches one exact path, with * for exactly one segment', () => {
  areas('=/api/register/*/google')
  assert.equal(isMovedPath('/api/register/club-1/google'), true)
  assert.equal(isMovedPath('/api/register/club-1/google/'), true)
  // The Admin-link routes stay where they are.
  assert.equal(isMovedPath('/api/register'), false)
  assert.equal(isMovedPath('/api/register/google'), false)
  // Same segment count but not the same literal; deeper; or an empty segment.
  assert.equal(isMovedPath('/api/register/club-1/facebook'), false)
  assert.equal(isMovedPath('/api/register/club-1/google/extra'), false)
  assert.equal(isMovedPath('/api/register//google'), false)
})

test('an = entry never acts as a prefix', () => {
  areas('=/api/auth/google/start')
  assert.equal(isMovedPath('/api/auth/google/start'), true)
  assert.equal(isMovedPath('/api/auth/google/start/more'), false)
  assert.equal(isMovedPath('/api/auth/google'), false)
})

test('plain and = entries can be mixed, and a malformed entry moves nothing', () => {
  areas('/api/auth,=/api/register/*/google,=,=no-slash,nonsense')
  assert.equal(isMovedPath('/api/auth/sign-in'), true)
  assert.equal(isMovedPath('/api/register/c/google'), true)
  assert.equal(isMovedPath('/api/other'), false)
})

type Sent = { url: string; init: RequestInit & { duplex?: string }; headers: Headers }

/** Go at go.test with these areas; every call to it is recorded and answered 200. */
function stubGo(moved: string): Sent[] {
  areas(moved)
  process.env.ROTRA_GO_API_URL = 'https://go.test/'
  process.env.ROTRA_PROXY_SECRET = 'the-secret'
  const sent: Sent[] = []
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), init, headers: new Headers(init.headers) })
    return new Response('{}', { headers: { 'X-From': 'go' } })
  }
  return sent
}

const requestOf = (method: string, pathname: string, headers: Record<string, string> = {}) => ({
  method,
  headers: new Headers(headers),
  body: null,
  nextUrl: { pathname, search: '?a=1' },
})

const PICTURE = '/api/club/players/x/picture'

test('a PATCH of a club player picture is left to the Route Handler', async () => {
  for (const moved of ['/api', '/api/club', '=/api/club/players/*/picture']) {
    const sent = stubGo(moved)
    assert.equal(await forwardToGo(requestOf('PATCH', PICTURE), 'club'), null, moved)
    assert.equal(sent.length, 0, moved)
    // The handler still sees that the path is Go's.
    assert.equal(isMovedPath(PICTURE), true, moved)
  }
})

test('no percent-encoded spelling of that PATCH reaches Go', async () => {
  for (const path of [
    '/api/club/players/x/%70icture',
    '/api/club/players/x/%70%69%63%74%75%72%65',
    '/api/club/%70layers/x/picture',
    '/api/cl%75b/players/x/pictur%65',
    '/api/club/players/%78/picture',
    // An id that holds an escaped slash or does not decode is still one segment.
    '/api/club/players/a%2Fb/picture',
    '/api/club/players/%ff/%70icture',
    '/api/club/players/%/picture',
  ]) {
    const sent = stubGo('/api')
    assert.equal(await forwardToGo(requestOf('PATCH', path), 'club'), null, path)
    assert.equal(sent.length, 0, path)
  }
})

test('an encoded path that is not the picture still goes to Go, as it was sent', async () => {
  for (const [method, path] of [
    ['DELETE', '/api/club/players/x/%70icture'],
    ['PATCH', '/api/club/players%2Fx/picture'],
    ['PATCH', '/api/club/players/x%2Fpicture'],
    // Decoded once, as Go does: this names %70icture.
    ['PATCH', '/api/club/players/x/%2570icture'],
  ] as const) {
    const sent = stubGo('/api')
    await forwardToGo(requestOf(method, path), 'club')
    assert.deepEqual(
      sent.map(({ url }) => url),
      [`https://go.test${path}?a=1`],
    )
  }
})

test('everything next to that PATCH still goes to Go', async () => {
  const cases: [method: string, path: string, app: GoApp][] = [
    ['DELETE', PICTURE, 'club'],
    ['POST', PICTURE, 'club'],
    ['PATCH', '/api/club/players/x', 'club'],
    ['PATCH', `${PICTURE}/more`, 'club'],
    ['PATCH', PICTURE, 'player'],
    ['PATCH', PICTURE, 'admin'],
  ]
  for (const [method, path, app] of cases) {
    const sent = stubGo('/api')
    const response = await forwardToGo(requestOf(method, path), app)
    assert.equal(response?.headers.get('x-from'), 'go', `${method} ${path} ${app}`)
    assert.deepEqual(
      sent.map(({ url, init }) => [url, init.method]),
      [[`https://go.test${path}?a=1`, method]],
    )
  }
})

const PROFILE = '/api/me/profile'

test("a PATCH of the player's profile is left to the Route Handler, whatever it says it holds", async () => {
  for (const moved of ['/api', '/api/me', '=/api/me/profile']) {
    for (const type of [
      'multipart/form-data; boundary=x',
      'Multipart/Form-Data',
      'application/json',
    ]) {
      const sent = stubGo(moved)
      const request = requestOf('PATCH', PROFILE, { 'content-type': type })
      assert.equal(await forwardToGo(request, 'player'), null, `${moved} ${type}`)
      assert.equal(sent.length, 0, `${moved} ${type}`)
    }
    assert.equal(isMovedPath(PROFILE), true, moved)
  }
})

test('no other spelling of that PATCH that Go would serve reaches Go', async () => {
  for (const path of [
    '/api/me/%70rofile',
    '/api/me/%70%72%6F%66%69%6c%65',
    '/api/%6De/profile',
    '/api/%6d%65/profil%65',
    '/%61pi/me/profile',
    '/api/me/profile/',
  ]) {
    // Under /api/me an encoded `me` has not moved; under /api it has.
    for (const moved of ['/api', '/api/me']) {
      const sent = stubGo(moved)
      assert.equal(await forwardToGo(requestOf('PATCH', path), 'player'), null, path)
      assert.equal(sent.length, 0, path)
    }
  }
})

test('everything next to that PATCH still goes to Go, as it was sent', async () => {
  const cases: [method: string, path: string, app: GoApp][] = [
    ['GET', PROFILE, 'player'],
    ['POST', PROFILE, 'player'],
    ['DELETE', '/api/me/%70rofile', 'player'],
    ['PATCH', PROFILE, 'club'],
    ['PATCH', PROFILE, 'admin'],
    ['PATCH', '/api/me', 'player'],
    ['PATCH', '/api/me/profile/x', 'player'],
    ['PATCH', '/api/me/notifications', 'player'],
    ['POST', '/api/me/profile-banner', 'player'],
    ['PATCH', '/api/club/players/x/picture', 'player'],
    // Go has no route of these names (TestPictureUnderAnotherSpelling): 404.
    ['PATCH', '/api/me/%2570rofile', 'player'],
    ['PATCH', '/api/%256De/profile', 'player'],
    ['PATCH', '/api/me/Profile', 'player'],
    ['PATCH', '/api/ME/profile', 'player'],
    ['PATCH', '/api/me%2Fprofile', 'player'],
  ]
  for (const [method, path, app] of cases) {
    const sent = stubGo('/api')
    const response = await forwardToGo(requestOf(method, path), app)
    assert.equal(response?.headers.get('x-from'), 'go', `${method} ${path} ${app}`)
    assert.deepEqual(
      sent.map(({ url, init }) => [url, init.method]),
      [[`https://go.test${path}?a=1`, method]],
    )
  }
})

test('a path that has not moved, or no Go API, is not forwarded', async () => {
  const sent = stubGo('/api/auth')
  assert.equal(await forwardToGo(requestOf('DELETE', PICTURE), 'club'), null)
  areas('/api')
  delete process.env.ROTRA_GO_API_URL
  assert.equal(await forwardToGo(requestOf('DELETE', PICTURE), 'club'), null)
  assert.equal(sent.length, 0)
})

test('sendToGo keeps the browser headers and sets its own', async () => {
  const sent = stubGo('')
  const body = new TextEncoder().encode('bytes')
  const request = requestOf('PATCH', PICTURE, {
    cookie: 'pass=1',
    origin: 'https://queue.test',
    'content-type': 'text/plain',
    'content-length': '99',
    host: 'queue.test',
    'x-real-ip': '203.0.113.7',
    'x-forwarded-for': '198.51.100.1, 10.0.0.1',
    'x-rotra-proxy-secret': 'guess',
    'x-rotra-app': 'admin',
  })
  await sendToGo({ ...request, body }, 'club')
  assert.equal(sent.length, 1)
  assert.equal(sent[0]?.init.body, body)
  assert.deepEqual(Object.fromEntries(sent[0]?.headers ?? []), {
    cookie: 'pass=1',
    origin: 'https://queue.test',
    'content-type': 'text/plain',
    'x-real-ip': '203.0.113.7',
    'x-forwarded-for': '203.0.113.7',
    'x-rotra-proxy-secret': 'the-secret',
    'x-rotra-app': 'club',
  })
})

test('sendToGo streams a stream', async () => {
  const sent = stubGo('')
  const body = new Blob(['bytes']).stream()
  await sendToGo({ ...requestOf('POST', PICTURE), body }, 'club')
  assert.equal(sent[0]?.init.body, body)
  assert.equal(sent[0]?.init.duplex, 'half')
})

test('sendToGo answers 503 when Go cannot be reached', async () => {
  stubGo('')
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed')
  }
  const response = await sendToGo(requestOf('PATCH', PICTURE), 'club')
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(await response.json(), {
    error: { code: 'unavailable', message: 'The server is unreachable right now. Try again.' },
  })
})
