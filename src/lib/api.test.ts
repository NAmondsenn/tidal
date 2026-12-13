import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, OfflineError, SignedOutError, api } from './api'

const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))

const fetchMock = vi.fn()
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { vi.unstubAllGlobals() })

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try { await promise } catch (err) { return err }
  throw new Error('expected a rejection')
}

test('a GET goes to /api with the cookie and no body', async () => {
  fetchMock.mockReturnValue(reply(200, { rev: 3 }))
  expect(await api<{ rev: number }>('GET', '/state?rev=2')).toEqual({ rev: 3 })
  const [url, init] = fetchMock.mock.calls[0]
  expect(url).toBe('/api/state?rev=2')
  expect(init.method).toBe('GET')
  expect(init.credentials).toBe('same-origin')
  expect(init.body).toBeUndefined()
})

test('a non-GET sends the body as JSON, or {} when it has none', async () => {
  fetchMock.mockReturnValue(reply(200, { ok: true }))
  await api('POST', '/timer', { action: 'start', subjectId: 's1' })
  const first = fetchMock.mock.calls[0][1]
  expect(first.method).toBe('POST')
  expect(first.body).toBe('{"action":"start","subjectId":"s1"}')
  expect(first.headers['Content-Type']).toBe('application/json')
  fetchMock.mockReturnValue(reply(200, {}))
  await api('DELETE', '/exams/e1')
  expect(fetchMock.mock.calls[1][1].body).toBe('{}')
})

test('401 on /state is a SignedOutError (and an ApiError)', async () => {
  fetchMock.mockReturnValue(reply(401, { error: 'Sign in first.' }))
  const err = await caught(api('GET', '/state'))
  expect(err).toBeInstanceOf(SignedOutError)
  expect(err).toBeInstanceOf(ApiError)
  expect((err as ApiError).status).toBe(401)
  expect((err as ApiError).message).toBe('Sign in first.')
})

test('401 on /login is a plain ApiError with the server message', async () => {
  fetchMock.mockReturnValue(reply(401, { error: 'Wrong username or password.' }))
  const err = await caught(api('POST', '/login', { username: 'a', password: 'b' }))
  expect(err).toBeInstanceOf(ApiError)
  expect(err).not.toBeInstanceOf(SignedOutError)
  expect((err as ApiError).message).toBe('Wrong username or password.')
  expect((err as ApiError).status).toBe(401)
})

test('401 on /signup is a plain ApiError too', async () => {
  fetchMock.mockReturnValue(reply(401, { error: 'No.' }))
  expect(await caught(api('POST', '/signup', {}))).not.toBeInstanceOf(SignedOutError)
})

test('403 with status pending or declined sets accountStatus', async () => {
  fetchMock.mockReturnValue(reply(403, { error: 'Waiting for approval.', status: 'pending' }))
  const pending = (await caught(api('GET', '/state'))) as ApiError
  expect(pending).toBeInstanceOf(ApiError)
  expect(pending).not.toBeInstanceOf(SignedOutError)
  expect(pending.status).toBe(403)
  expect(pending.accountStatus).toBe('pending')
  expect(pending.message).toBe('Waiting for approval.')
  fetchMock.mockReturnValue(reply(403, { error: 'This account was not approved.', status: 'declined' }))
  expect(((await caught(api('GET', '/state'))) as ApiError).accountStatus).toBe('declined')
})

test('another error leaves accountStatus unset, and a reply with no message gets a default', async () => {
  fetchMock.mockReturnValue(reply(400, { error: 'Pick a subject first.' }))
  const err = (await caught(api('POST', '/timer', {}))) as ApiError
  expect(err.accountStatus).toBeUndefined()
  expect(err.message).toBe('Pick a subject first.')
  fetchMock.mockReturnValue(reply(404, 'not json'))
  expect(((await caught(api('GET', '/state'))) as ApiError).message).toBe('Something went wrong.')
})

test('a reply that is not JSON is {} when it succeeds', async () => {
  fetchMock.mockReturnValue(reply(200, ''))
  expect(await api('GET', '/state')).toEqual({})
})

test('a proxy or tunnel page for a server that is down is an OfflineError, not an ApiError', async () => {
  fetchMock.mockReturnValue(reply(502, '<html><body>Bad gateway</body></html>'))
  const bad = await caught(api('GET', '/state'))
  expect(bad).toBeInstanceOf(OfflineError)
  expect(bad).not.toBeInstanceOf(ApiError)
  expect((bad as Error).message).toBe('Can’t reach Tidal right now.')
  fetchMock.mockReturnValue(reply(530, '<html>error code: 1033</html>'))
  expect(await caught(api('POST', '/timer', { action: 'stop' }))).toBeInstanceOf(OfflineError)
  fetchMock.mockReturnValue(reply(503, { error: 'Syncing is not set up on this server.' }))
  expect(await caught(api('GET', '/state'))).toBeInstanceOf(OfflineError)
  fetchMock.mockReturnValue(reply(504, ''))
  expect(await caught(api('GET', '/state'))).toBeInstanceOf(OfflineError)
})

test('a 500 from the server itself, in JSON, stays an ApiError with its words', async () => {
  fetchMock.mockReturnValue(reply(500, { error: 'Something went wrong on the server.' }))
  const err = await caught(api('GET', '/state'))
  expect(err).toBeInstanceOf(ApiError)
  expect((err as ApiError).message).toBe('Something went wrong on the server.')
})

test('a rejected fetch is an OfflineError', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
  const err = await caught(api('GET', '/state'))
  expect(err).toBeInstanceOf(OfflineError)
  expect(err).not.toBeInstanceOf(ApiError)
  expect((err as Error).message).toBe('Can’t reach Tidal right now.')
})

/** A fetch that never answers, but gives up as a real one does when its signal is aborted. */
const hangs = (_url: string, init: RequestInit) =>
  new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError'))))

test('a request with no answer after 15 seconds gives up as an OfflineError, so polling carries on', async () => {
  vi.useFakeTimers()
  try {
    fetchMock.mockImplementation(hangs)
    let settled: unknown = 'waiting'
    const pending = api('GET', '/state?rev=1').then(() => 'answered', (err) => err)
    void pending.then((v) => (settled = v))
    await vi.advanceTimersByTimeAsync(14_999)
    expect(settled).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBeInstanceOf(OfflineError)
    expect((settled as Error).message).toBe('Can’t reach Tidal right now.')
  } finally {
    vi.useRealTimers()
  }
})

test('a reply whose body never finishes gives up after 15 seconds too, rather than counting as empty', async () => {
  vi.useFakeTimers()
  try {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => ({
      ok: true, status: 200, json: () => hangs('', init),
    }))
    const pending = api('GET', '/me').then(() => 'answered', (err) => err)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await pending).toBeInstanceOf(OfflineError)
  } finally {
    vi.useRealTimers()
  }
})

test('a request that answers in time leaves no timer behind', async () => {
  vi.useFakeTimers()
  try {
    fetchMock.mockReturnValue(reply(200, { rev: 3 }))
    await api('GET', '/state?rev=2')
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
