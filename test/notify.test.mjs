import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { startServer, startFakeNtfy } from './helpers.mjs'
import { notifySignup } from '../server/notify.mjs'

const FAILED = 'Could not send the sign-up notification'
const SAM = { displayName: 'Sam K', username: 'sam', method: 'password' }
const TOKEN = 'tk_secret-token-value'
// The settings notifySignup reads.
const configFor = (url, token = '') => ({ publicUrl: 'https://tidal.example', ntfy: { url, token } })

// Keeps what console prints for as long as the test runs, and gives the lines, one for each call.
function capture(mock) {
  const lines = []
  for (const name of ['log', 'error', 'warn']) mock.method(console, name, (...args) => lines.push(args.join(' ')))
  return lines
}

/* ---------- notifySignup on its own ---------- */

describe('notifySignup', () => {
  let ntfy
  beforeEach(async () => { ntfy = await startFakeNtfy() })
  afterEach(() => ntfy.close())

  test('a sign-up from an app names it: "with Google from GetFlashed"', async () => {
    await notifySignup(configFor(ntfy.url), { displayName: 'Sam K', username: 'sam', method: 'google', from: 'GetFlashed' })
    assert.equal((await ntfy.next()).body, 'Sam K (sam) signed up with Google from GetFlashed and is waiting for approval.')
    // Without an app, the words are what they were.
    await notifySignup(configFor(ntfy.url), { displayName: 'Sam K', username: 'sam', method: 'google', from: null })
    assert.equal((await ntfy.next()).body, 'Sam K (sam) signed up with Google and is waiting for approval.')
    await notifySignup(configFor(ntfy.url), SAM)
    assert.equal((await ntfy.next()).body, 'Sam K (sam) signed up with a password and is waiting for approval.')
  })

  test('with no ntfy settings it does nothing and prints nothing', async ({ mock }) => {
    const lines = capture(mock)
    assert.equal(await notifySignup({ publicUrl: 'https://tidal.example', ntfy: null }, SAM), undefined)
    assert.deepEqual(lines, [])
  })

  test('an error from ntfy, or a redirect, is logged with its status, and a redirect is not followed', async ({ mock }) => {
    const lines = capture(mock)
    for (const [status, headers] of [[500, {}], [403, {}], [301, { Location: `${ntfy.url}/moved` }]]) {
      ntfy.answer(status, headers)
      lines.length = 0
      assert.equal(await notifySignup(configFor(ntfy.url, TOKEN), SAM), undefined, String(status))
      assert.deepEqual(lines, [`${FAILED}: HTTP ${status}`], String(status))
    }
    assert.equal(ntfy.requests.length, 3, 'one request for each answer: the redirect was not followed')
  })

  test('a send that fails any other way is logged with its error code and nothing from the settings or the sign-up', async ({ mock }) => {
    const gone = await startFakeNtfy()
    await gone.close()   // an address that nothing answers on now
    const lines = capture(mock)
    // The whole line is pinned: fetch's own messages for these quote the address (the topic) and the token.
    for (const [what, config, reason] of [
      ['nothing listening', configFor(gone.url, TOKEN), 'ECONNREFUSED'],
      ['not an address', configFor(`not-an-address/${gone.topic}`, TOKEN), 'ERR_INVALID_URL'],
      ['a token that cannot go in a header', configFor(ntfy.url, 'tk_bad\ntoken'), 'the request failed'],
    ]) {
      lines.length = 0
      assert.equal(await notifySignup(config, SAM), undefined, what)
      assert.deepEqual(lines, [`${FAILED}: ${reason}`], what)
    }
    assert.equal(ntfy.requests.length, 0)
  })

  test('ntfy that never answers is given up on after 5 seconds', { timeout: 20_000 }, async ({ mock }) => {
    ntfy.hold()
    const lines = capture(mock)
    const started = performance.now()
    await notifySignup(configFor(ntfy.url), SAM)
    const took = performance.now() - started
    assert.ok(took >= 4900 && took < 8000, `gave up after ${Math.round(took)} ms`)
    assert.deepEqual(lines, [`${FAILED}: no answer in 5 seconds`])
  })
})

/* ---------- Through the server ---------- */

// These start a server of their own, so they sit outside the shared one below.

test('a broken ntfy server does not stop the sign-up', async () => {
  const down = await startServer({ env: { TIDAL_NTFY_URL: 'http://127.0.0.1:9/none' } })
  try {
    assert.equal((await down.signup('sam', 'Sam-password-1')).status, 200)
  } finally {
    await down.stop()
  }
})

test('the token goes as a bearer token and the public address makes the link to the admin panel', async () => {
  const ntfy = await startFakeNtfy()
  const t = await startServer({ env: { TIDAL_NTFY_URL: ntfy.url, TIDAL_NTFY_TOKEN: TOKEN, TIDAL_PUBLIC_URL: 'https://tidal.example' } })
  try {
    assert.equal((await t.signup('sam', 'Sam-password-1')).status, 200)
    const { headers } = await ntfy.next()
    assert.equal(headers.authorization, `Bearer ${TOKEN}`); assert.equal(headers.click, 'https://tidal.example/#admin')
  } finally {
    await t.stop()
    await ntfy.close()
  }
})

describe('sign-up notifications through the server', () => {
  let ntfy, t
  beforeEach(async () => {
    ntfy = await startFakeNtfy()
    t = await startServer({ env: { TIDAL_NTFY_URL: ntfy.url } })
  })
  afterEach(async () => {
    await t.stop()
    await ntfy.close()
  })

  test('a sign-up sends one notification naming the person', async () => {
    await t.signup('sam', 'Sam-password-1', { displayName: 'Sam K' })
    const got = await ntfy.next()
    assert.equal(got.headers.title, 'New Tidal sign-up')
    assert.equal(got.body, 'Sam K (sam) signed up with a password and is waiting for approval.')
    assert.equal(got.method, 'POST'); assert.equal(got.path, `/${ntfy.topic}`); assert.equal(got.headers.tags, 'wave')
    // One, not two: the next to arrive is for the next person.
    await t.signup('lee', 'Lee-password-1')
    assert.match((await ntfy.next()).body, /^lee \(lee\) signed up with a password/)
  })

  test('with no token and no public address, the notification carries no Authorization and no Click header', async () => {
    await t.signup('sam', 'Sam-password-1')
    const { headers } = await ntfy.next()
    assert.equal(headers.authorization, undefined); assert.equal(headers.click, undefined)
  })

  test('a refused sign-up sends nothing', async () => {
    assert.equal((await t.signup('sam', 'Sam-password-1')).status, 200)
    await ntfy.next()
    await t.api('PATCH', '/admin/config', { accountLimit: 2 })   // the admin and Sam fill it
    for (const [what, username, password, status] of [
      ['a taken username', 'SAM', 'Other-password-1', 409],
      ['a password that is too short', 'kim', 'short', 400],
      ['sign-ups closed', 'kim', 'Kim-password-1', 403],
    ]) assert.equal((await t.signup(username, password)).status, status, what)
    await t.api('PATCH', '/admin/config', { accountLimit: 100 })
    assert.equal((await t.signup('lee', 'Lee-password-1')).status, 200)
    assert.match((await ntfy.next()).body, /^lee \(lee\) signed up/, 'the first to arrive is for the one that was accepted')
  })

  test('the sign-up reply does not wait for ntfy to answer', async () => {
    const release = ntfy.hold()   // the notification reaches ntfy, which keeps its answer back
    try {
      const reply = await Promise.race([t.signup('sam', 'Sam-password-1'), sleep(3000, null, { ref: false })])
      assert.equal(reply?.status, 200, 'the reply came back while ntfy had not answered')
      assert.match((await ntfy.next()).body, /^sam \(sam\) signed up/, 'and the notification did reach ntfy')
    } finally {
      release()
    }
  })
})
