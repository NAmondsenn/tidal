import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, startFakeAnthropic } from './helpers.mjs'

const DATA_KEY = 'ab'.repeat(32)
const GOOD = 'sk-ant-good-0123456789'
const NOT_A_KEY = "That doesn't look like an Anthropic key (they start with sk-ant-)."

// A call that may answer 204, which has no body to read.
async function call(t, cookie, method, route, body, headers = {}) {
  const res = await fetch(`${t.base}/api${route}`, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, text, body: text ? JSON.parse(text) : null }
}

describe('the AI key on your account', () => {
  let t, fake
  before(async () => {
    fake = await startFakeAnthropic()
    t = await startServer({ env: { TIDAL_DATA_KEY: DATA_KEY, TIDAL_ANTHROPIC_API_URL: fake.url } })
  })
  after(async () => { await t.stop(); await fake.close() })

  test('PUT saves a good key; GET /api/me says aiKey true and its body has no sk-ant', async () => {
    const sam = await t.approved('sam')
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
    const put = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: `  ${GOOD}  ` })
    assert.equal(put.status, 204); assert.equal(put.text, '')
    const checked = fake.seen.at(-1)
    assert.equal(checked.path, '/v1/models'); assert.equal(checked.headers['x-api-key'], GOOD); assert.equal(checked.headers['anthropic-version'], '2026-10-21')
    const me = await call(t, sam.cookie, 'GET', '/me')
    assert.equal(me.body.user.aiKey, true)
    assert.ok(!me.text.includes('sk-ant'))
    const renamed = await call(t, sam.cookie, 'PATCH', '/me', { displayName: 'Sam K' })
    assert.equal(renamed.body.user.aiKey, true, 'a profile change keeps it')
  })

  test('PUT refuses a key without sk-ant- (400, exact copy) and never calls the fake', async () => {
    const sam = await t.approved('sam2')
    const before = fake.seen.length
    for (const body of [{ key: 'sk-other-good' }, { key: '' }, { key: 5 }, {}]) {
      const res = await call(t, sam.cookie, 'PUT', '/me/ai-key', body)
      assert.equal(res.status, 400, JSON.stringify(body)); assert.deepEqual(res.body, { error: NOT_A_KEY })
    }
    assert.equal(fake.seen.length, before)
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
  })

  test('PUT reports Anthropic refusing (400) and unreachable (502), and saves nothing', async () => {
    const sam = await t.approved('sam3')
    const refused = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: 'sk-ant-bad-0123' })
    assert.equal(refused.status, 400); assert.deepEqual(refused.body, { error: 'Anthropic refused that key.' })
    fake.handler.status = 500
    try {
      const down = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
      assert.equal(down.status, 502); assert.deepEqual(down.body, { error: "Couldn't reach Anthropic to check the key. Try again." })
    } finally { fake.handler.status = null }
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
  })

  test('DELETE removes it', async () => {
    const sam = await t.approved('sam4')
    await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, true)
    assert.equal((await call(t, sam.cookie, 'DELETE', '/me/ai-key')).status, 204)
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
  })

  test('PUT without a session is 401, and from another origin is refused', async () => {
    const sam = await t.approved('sam5')
    const none = await fetch(`${t.base}/api/me/ai-key`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: GOOD }) })
    assert.equal(none.status, 401)
    const before = fake.seen.length
    const other = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD }, { Origin: 'https://evil.example' })
    assert.equal(other.status, 403)
    assert.equal(fake.seen.length, before)
    assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
  })
})

describe('more about the AI key', () => {
  test('the 11th check in an hour is 429 and never reaches Anthropic', async () => {
    const fake = await startFakeAnthropic()
    const t = await startServer({ env: { TIDAL_DATA_KEY: DATA_KEY, TIDAL_ANTHROPIC_API_URL: fake.url } })
    try {
      const sam = await t.approved('sam')
      for (let i = 0; i < 10; i++) assert.equal((await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })).status, 204)
      const seen = fake.seen.length
      const res = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
      assert.equal(res.status, 429); assert.deepEqual(res.body, { error: 'Too many tries. Try again later.' })
      assert.equal(fake.seen.length, seen)
    } finally { await t.stop(); await fake.close() }
  })

  test('DELETE without a session is 401', async () => {
    const fake = await startFakeAnthropic()
    const t = await startServer({ env: { TIDAL_DATA_KEY: DATA_KEY, TIDAL_ANTHROPIC_API_URL: fake.url } })
    try {
      const res = await fetch(`${t.base}/api/me/ai-key`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      assert.equal(res.status, 401)
    } finally { await t.stop(); await fake.close() }
  })

  test('after a restart with a different TIDAL_DATA_KEY, aiKey is false and the failed check logs no key', async () => {
    const fake = await startFakeAnthropic()
    const t = await startServer({ env: { TIDAL_DATA_KEY: DATA_KEY, TIDAL_ANTHROPIC_API_URL: fake.url } })
    try {
      const sam = await t.approved('sam')
      await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
      assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, true)
      await t.restart({ TIDAL_DATA_KEY: 'cd'.repeat(32) })
      assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
      fake.handler.status = 500
      await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
      assert.match(t.logs(), /AI key check: status 500/)
      assert.ok(!t.logs().includes('sk-ant'))
    } finally { await t.stop(); await fake.close() }
  })
})

describe('the AI key without TIDAL_DATA_KEY', () => {
  test("PUT answers 503 \"AI isn't set up on this server.\" and aiKey is false", async () => {
    const fake = await startFakeAnthropic()
    const t = await startServer({ env: { TIDAL_DATA_KEY: '', TIDAL_ANTHROPIC_API_URL: fake.url } })
    try {
      const sam = await t.approved('sam')
      const res = await call(t, sam.cookie, 'PUT', '/me/ai-key', { key: GOOD })
      assert.equal(res.status, 503); assert.deepEqual(res.body, { error: "AI isn't set up on this server." })
      assert.equal(fake.seen.length, 0)
      assert.equal((await call(t, sam.cookie, 'GET', '/me')).body.user.aiKey, false)
    } finally { await t.stop(); await fake.close() }
  })
})
