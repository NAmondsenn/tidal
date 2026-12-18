// POST /internal/ai: an app asks Anthropic something for an account, and Tidal adds that account's own key.
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { startServer, startFakeAnthropic, APP_KEYS } from './helpers.mjs'

const DATA_KEY = 'ab'.repeat(32)
const OTHER_DATA_KEY = 'cd'.repeat(32)
const GOOD = 'sk-ant-good-SECRET0123456789'
const ASK = { tier: 'fast', maxTokens: 500, content: [{ type: 'text', text: 'Hi' }] }
const lastMessage = (fake) => fake.seen.filter((r) => r.path === '/v1/messages').at(-1)
const messagesSeen = (fake) => fake.seen.filter((r) => r.path === '/v1/messages').length
const textBlock = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop })

describe('POST /internal/ai', () => {
  let t, fake, sam, grants
  const answers = []   // every answer, to search for the key at the end
  let earlierLogs = ''   // what the server printed before each restart, which t.logs() forgets
  const restart = async (more) => { await t.halt(); earlierLogs += t.logs() + '\n'; await t.restart(more) }
  const ask = async (body, { app = 'notes', ...own } = {}) => {
    const grant = 'grant' in own ? own.grant : grants[app]
    const res = await t.internalCall('POST', '/ai', { key: APP_KEYS[app], grant, body })
    answers.push(JSON.stringify(res.body))
    return res
  }

  before(async () => {
    fake = await startFakeAnthropic()
    t = await startServer({ env: { TIDAL_DATA_KEY: DATA_KEY, TIDAL_ANTHROPIC_API_URL: fake.url } })
    sam = await t.approved('sam')
    grants = {
      notes: (await t.signInApp(sam.cookie, 'notes')).grant,
      flashcards: (await t.signInApp(sam.cookie, 'flashcards')).grant,
      blank: (await t.signInApp(sam.cookie, 'blank')).grant,
    }
  })
  after(async () => { await t.stop(); await fake.close() })

  test('no key saved is 409 no_key and nothing goes to Anthropic', async () => {
    const res = await ask(ASK)
    assert.deepEqual([res.status, res.body], [409, { error: 'no_key' }])
    assert.equal(messagesSeen(fake), 0)
    const saved = await fetch(`${t.base}/api/me/ai-key`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: sam.cookie }, body: JSON.stringify({ key: GOOD }) })
    assert.equal(saved.status, 204)
  })

  test("a good call returns the provider's text, with the account's key, fast model, effort low and no fallbacks", async () => {
    fake.handler.reply = { body: textBlock('Hello there') }
    const res = await ask({ ...ASK, content: [{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }] }, { app: 'flashcards' })
    assert.deepEqual([res.status, res.body], [200, { text: 'Hello there' }])
    const seen = lastMessage(fake), sent = JSON.parse(seen.body)
    assert.equal(seen.headers['x-api-key'], GOOD)
    assert.equal(seen.headers['anthropic-version'], '2026-10-21')
    assert.equal(seen.headers['anthropic-beta'], undefined)
    assert.equal(sent.model, 'claude-haiku-5-5')
    assert.equal(sent.max_tokens, 500)
    assert.deepEqual(sent.output_config, { effort: 'low' })
    assert.equal('fallbacks' in sent, false)
    assert.deepEqual(sent.messages, [{ role: 'user', content: [{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }] }])
  })

  test('the text blocks of the answer are joined', async () => {
    fake.handler.reply = { body: { content: [{ type: 'text', text: 'a' }, { type: 'thinking', thinking: 'x' }, { type: 'text', text: 'b' }], stop_reason: 'end_turn' } }
    assert.deepEqual((await ask(ASK)).body, { text: 'ab' })
  })

  test('strong uses claude-sonnet-5-5, sends fallbacks "default" and the beta header', async () => {
    fake.handler.reply = { body: textBlock('Strong') }
    const res = await ask({ ...ASK, tier: 'strong' })
    assert.deepEqual([res.status, res.body], [200, { text: 'Strong' }])
    const seen = lastMessage(fake), sent = JSON.parse(seen.body)
    assert.equal(sent.model, 'claude-sonnet-5-5')
    assert.equal(sent.fallbacks, 'default')
    assert.deepEqual(sent.output_config, { effort: 'low' })
    assert.equal(seen.headers['anthropic-beta'], 'server-side-fallback-2026-07-01')
  })

  test('images arrive as base64 image blocks in order between the text parts', async () => {
    fake.handler.reply = { body: textBlock('ok') }
    const content = [
      { type: 'text', text: 'before' },
      { type: 'image', mediaType: 'image/jpeg', data: 'AAAA' },
      { type: 'text', text: 'middle' },
      { type: 'image', mediaType: 'image/png', data: 'BBBB' },
    ]
    assert.equal((await ask({ ...ASK, content })).status, 200)
    assert.deepEqual(JSON.parse(lastMessage(fake).body).messages[0].content, [
      { type: 'text', text: 'before' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
      { type: 'text', text: 'middle' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BBBB' } },
    ])
  })

  test('a 9.5 MB body with 20 images is accepted; 21 images, a gif and other bad requests are 400; 13 MB is 413', async () => {
    fake.handler.reply = { body: textBlock('ok') }
    const image = (data) => ({ type: 'image', mediaType: 'image/jpeg', data })
    const big = 'A'.repeat(Math.floor(9_500_000 / 20))
    assert.equal((await ask({ ...ASK, content: Array.from({ length: 20 }, () => image(big)) })).status, 200)

    const before = messagesSeen(fake)
    const small = image('AAAA')
    const bad = async (body) => {
      const res = await ask(body)
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80))
      assert.equal(res.body.error, 'bad_request')
      assert.equal(typeof res.body.message, 'string')
    }
    await bad({ ...ASK, content: Array.from({ length: 21 }, () => small) })
    await bad({ ...ASK, content: [{ type: 'image', mediaType: 'image/gif', data: 'AAAA' }] })
    await bad({ ...ASK, content: [{ type: 'image', mediaType: 'image/png', data: '' }] })
    await bad({ ...ASK, content: [{ type: 'text' }] })
    await bad({ ...ASK, content: [{ type: 'text', text: '' }] })
    await bad({ ...ASK, content: [{ type: 'video' }] })
    await bad({ ...ASK, content: [] })
    await bad({ ...ASK, content: 'hi' })
    await bad({ ...ASK, tier: 'medium' })
    await bad({ ...ASK, maxTokens: 0 })
    await bad({ ...ASK, maxTokens: 16001 })
    await bad({ ...ASK, maxTokens: 1.5 })
    await bad({ ...ASK, maxTokens: '500' })
    await bad([])
    assert.equal(messagesSeen(fake), before, 'bad requests never reach Anthropic')

    const huge = await ask({ ...ASK, content: [{ type: 'text', text: 'x'.repeat(13_000_000) }] })
    assert.deepEqual([huge.status, huge.body], [413, { error: 'too_large' }])
    assert.equal(messagesSeen(fake), before)
  })

  test('a chunked upload with no Content-Length that passes 12 MB is 413 too_large', async () => {
    const before = messagesSeen(fake)
    const answer = await new Promise((resolve, reject) => {
      const url = new URL(`${t.base}/internal/ai`)
      const req = http.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${APP_KEYS.notes}`, 'X-Tidal-Grant': grants.notes } }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }))
      })
      req.on('error', reject)
      const piece = Buffer.alloc(1_000_000, 'a')
      req.write('{"tier":"fast","maxTokens":5,"content":[{"type":"text","text":"')
      for (let i = 0; i < 14; i++) req.write(piece)
      req.end('"}]}')
    })
    assert.equal(answer.status, 413)
    assert.deepEqual(answer.body, { error: 'too_large' })
    assert.equal(messagesSeen(fake), before)
  })

  test('pending, revoked, declined and unknown grants are refused and the fake sees nothing', async () => {
    const before = messagesSeen(fake)
    const waiting = await t.signup('wendy', 'Wendy-password-1')
    const pending = (await t.signInApp(waiting.cookie, 'notes')).grant
    const res = await ask(ASK, { grant: pending })
    assert.deepEqual([res.status, res.body], [403, { error: 'grant_ended', reason: 'pending' }])

    const unknown = await ask(ASK, { grant: 'not-a-grant' })
    assert.deepEqual([unknown.status, unknown.body], [401, { error: 'unknown_grant' }])

    const noGrant = await ask(ASK, { grant: undefined })
    assert.deepEqual([noGrant.status, noGrant.body], [401, { error: 'unknown_grant' }])

    const wrongApp = await t.internalCall('POST', '/ai', { key: APP_KEYS.flashcards, grant: grants.notes, body: ASK })
    assert.deepEqual([wrongApp.status, wrongApp.body], [401, { error: 'unknown_grant' }])

    const wrongKey = await t.internalCall('POST', '/ai', { key: 'x'.repeat(40), grant: grants.notes, body: ASK })
    assert.equal(wrongKey.status, 401)

    const tom = await t.approved('tom')
    const tomGrant = (await t.signInApp(tom.cookie, 'notes')).grant
    await t.api('POST', `/admin/accounts/${tom.id}/decline`, {})
    assert.deepEqual((await ask(ASK, { grant: tomGrant })).body, { error: 'grant_ended', reason: 'declined' })

    const ann = await t.approved('ann')
    const annGrant = (await t.signInApp(ann.cookie, 'notes')).grant
    await t.apiAs(ann.cookie, 'PATCH', '/me', { currentPassword: 'Sam-password-1', newPassword: 'Brand-new-password-2' })
    assert.deepEqual((await ask(ASK, { grant: annGrant })).body, { error: 'grant_ended', reason: 'revoked' })

    assert.equal(messagesSeen(fake), before)
  })

  test('refusal is 422 refused, max_tokens is 422 too_long', async () => {
    fake.handler.reply = { body: textBlock('', 'refusal') }
    const refused = await ask(ASK)
    assert.deepEqual([refused.status, refused.body], [422, { error: 'refused' }])
    fake.handler.reply = { body: textBlock('cut off', 'max_tokens') }
    const res = await ask(ASK)
    assert.deepEqual([res.status, res.body], [422, { error: 'too_long' }])
  })

  test('provider failures are 502 with the exact copy, and nothing of what Anthropic said', async () => {
    const provider = (message) => ({ error: 'provider', message })
    for (const [status, message] of [
      [401, 'Anthropic refused your AI key. Check it in Tidal.'],
      [403, 'Anthropic refused your AI key. Check it in Tidal.'],
      [429, 'Anthropic is busy. Try again in a minute.'],
      [529, 'Anthropic is busy. Try again in a minute.'],
      [500, "Anthropic didn't answer properly."],
    ]) {
      fake.handler.reply = { status, body: { error: { message: `leak ${GOOD}` } } }
      const res = await ask(ASK)
      assert.deepEqual([res.status, res.body], [502, provider(message)], `provider ${status}`)
    }
    fake.handler.reply = { body: 'not json at all' }
    assert.deepEqual((await ask(ASK)).body, provider("Anthropic didn't answer properly."))
    fake.handler.reply = { body: { content: [], stop_reason: 'end_turn' } }
    assert.deepEqual((await ask(ASK)).body, provider("Anthropic didn't answer properly."))
  })

  test('a provider that does not answer in time is 504 timeout', async () => {
    await restart({ TIDAL_AI_TIMEOUT_MS: '1000' })
    fake.handler.reply = { body: textBlock('late'), delayMs: 2500 }
    const res = await ask(ASK)
    assert.deepEqual([res.status, res.body], [504, { error: 'timeout' }])
    fake.handler.reply = { body: textBlock('ok') }
    assert.equal((await ask(ASK)).status, 200, 'and it still answers afterwards')
  })

  test('a key that no longer decrypts is 409 no_key', async () => {
    const before = messagesSeen(fake)
    await restart({ TIDAL_DATA_KEY: OTHER_DATA_KEY })
    const res = await ask(ASK)
    assert.deepEqual([res.status, res.body], [409, { error: 'no_key' }])
    assert.equal(messagesSeen(fake), before)
    await restart({ TIDAL_DATA_KEY: DATA_KEY })
  })

  test('an app that hangs up stops the call to Anthropic, which is logged once without the key and is not a timeout', async () => {
    await restart()
    const timeoutsBefore = t.logs().split('AI call: timeout').length - 1
    const unhandled = []
    const onUnhandled = (e) => unhandled.push(e)
    process.on('unhandledRejection', onUnhandled)
    fake.handler.reply = { body: textBlock('late'), delayMs: 5000 }
    const seenBefore = messagesSeen(fake)
    const controller = new AbortController()
    const call = fetch(`${t.base}/internal/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${APP_KEYS.notes}`, 'X-Tidal-Grant': grants.notes },
      body: JSON.stringify(ASK),
      signal: controller.signal,
    }).catch((e) => e)
    const start = Date.now()
    while (messagesSeen(fake) <= seenBefore && Date.now() - start < 3000) await new Promise((r) => setTimeout(r, 25))
    const droppedBefore = fake.dropped.messages
    controller.abort()
    assert.equal((await call).name, 'AbortError')
    while (fake.dropped.messages === droppedBefore && Date.now() - start < 4500) await new Promise((r) => setTimeout(r, 25))
    assert.equal(fake.dropped.messages, droppedBefore + 1, 'Anthropic saw its request closed')
    const logs = t.logs()
    assert.equal(logs.split('AI call: caller hung up').length - 1, 1)
    assert.equal(logs.split('AI call: timeout').length - 1, timeoutsBefore, 'a hang-up is not a timeout')
    assert.ok(!logs.includes('sk-ant'))
    fake.handler.reply = { body: textBlock('ok') }
    assert.equal((await ask(ASK)).status, 200, 'and it still answers afterwards')
    process.off('unhandledRejection', onUnhandled)
    assert.deepEqual(unhandled, [])
  })

  test('the 61st call in an hour is 429 busy, across the apps, and it is not sent on', async () => {
    await restart()   // a fresh count
    fake.handler.reply = { body: textBlock('ok') }
    const apps = ['notes', 'flashcards', 'blank']
    for (let i = 0; i < 60; i++) assert.equal((await ask(ASK, { app: apps[i % 3] })).status, 200, `call ${i + 1}`)
    const before = messagesSeen(fake)
    const res = await ask(ASK)
    assert.deepEqual([res.status, res.body], [429, { error: 'busy' }])
    assert.equal(messagesSeen(fake), before)
  })

  test('no answer or log line contains the key', () => {
    const logs = earlierLogs + t.logs()
    assert.ok(logs.includes('AI call: status 401') && logs.includes('AI call: timeout'), 'the failure lines were searched')
    const everything = answers.join('\n') + '\n' + logs
    assert.ok(!everything.includes('sk-ant'), 'a key leaked')
    assert.ok(!everything.includes('SECRET0123456789'), 'a key leaked')
  })
})

test('without TIDAL_DATA_KEY the route is 503 not_set_up', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const sam = await t.approved('sam')
  const grant = (await t.signInApp(sam.cookie, 'notes')).grant
  const res = await t.internalCall('POST', '/ai', { grant, body: ASK })
  assert.deepEqual([res.status, res.body.error, res.body.message], [503, 'not_set_up', "AI isn't set up on this server."])
})
