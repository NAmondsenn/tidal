// The hand-over in the browser: GET /connect and the tidal_connect cookie, /api/connect, approve and cancel, the Origin check,
// and the sign-up push naming the app. The one-time codes themselves are tested in connect-store.test.mjs.
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, startFakeNtfy, NOTES_URL, FLASHCARDS_URL, BLANK_URL, PASSWORD } from './helpers.mjs'
import { signFlow } from '../server/google.mjs'

const sha256hex = (text) => crypto.createHash('sha256').update(text).digest('hex')
const NO_SIGN_IN = { error: 'No sign-in to continue.' }

// Rows from tidal.db, read straight from the file, as plain objects.
function readDb(t, sql) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
  try {
    return db.prepare(sql).all().map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}
const codeRows = (t) => readDb(t, 'SELECT code_hash, app, user_id, challenge, created_at, expires_at FROM connect_codes ORDER BY rowid')
const cookieSecret = (t) => readDb(t, "SELECT value FROM config WHERE key = 'cookie_secret'")[0].value

/** A call to /api with the cookies in `cookies` (joined) and any `headers`; returns { status, body, setCookie } (all the Set-Cookie lines). */
async function call(t, method, route, { cookies = [], body, headers = {} } = {}) {
  const res = await fetch(`${t.base}/api${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookies.length ? { Cookie: cookies.join('; ') } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: await res.json(), setCookie: res.headers.getSetCookie() }
}

describe('the hand-over', () => {
  let t
  before(async () => { t = await startServer() })
  after(() => t.stop())

  test('GET /connect for a configured app sets tidal_connect for ten minutes and sends the page to /?connect=1', async () => {
    const res = await fetch(`${t.base}/connect?${new URLSearchParams({ app: 'notes', state: 'a'.repeat(43), code_challenge: 'b'.repeat(43), via: 'google' })}`, { redirect: 'manual' })
    assert.equal(res.status, 302); assert.equal(res.headers.get('location'), '/?connect=1')
    const [line, ...more] = res.headers.getSetCookie()
    assert.deepEqual(more, [])
    assert.match(line, /^tidal_connect=[\w-]+\.[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/)
    assert.ok(!line.includes('Secure'))
    const secure = await fetch(`${t.base}/connect?${new URLSearchParams({ app: 'flashcards', state: 'a'.repeat(43), code_challenge: 'b'.repeat(43), via: 'signup' })}`, { redirect: 'manual', headers: { 'x-forwarded-proto': 'https' } })
    assert.match(secure.headers.getSetCookie()[0], /; Max-Age=600; Secure$/)
  })

  test('anything wrong goes to /?connect=invalid and sets no cookie', async () => {
    const good = { app: 'notes', state: 'a'.repeat(43), code_challenge: 'b'.repeat(43), via: 'password' }
    const cases = {
      'the app is Tidal': { ...good, app: 'tidal' },
      'the app is made up': { ...good, app: 'constructor' },
      'a state of 42': { ...good, state: 'a'.repeat(42) },
      'a state of 44': { ...good, state: 'a'.repeat(44) },
      'a state with a plus': { ...good, state: `${'a'.repeat(42)}+` },
      'a challenge of 44': { ...good, code_challenge: 'b'.repeat(44) },
      'a challenge with a slash': { ...good, code_challenge: `${'b'.repeat(42)}/` },
      'a via that is not one': { ...good, via: 'magic' },
    }
    for (const missing of Object.keys(good)) cases[`${missing} missing`] = Object.fromEntries(Object.entries(good).filter(([name]) => name !== missing))
    for (const [what, params] of Object.entries(cases)) {
      const sent = await t.startConnect({ query: new URLSearchParams(params).toString() })
      assert.equal(sent.status, 302, what); assert.equal(sent.location, '/?connect=invalid', what); assert.equal(sent.connectCookie, null, what)
    }
    const twice = await t.startConnect({ query: `${new URLSearchParams(good)}&state=${'c'.repeat(43)}` })
    assert.equal(twice.location, '/?connect=invalid', 'a parameter given twice'); assert.equal(twice.connectCookie, null)
    const none = await t.startConnect({ query: '' })
    assert.equal(none.location, '/?connect=invalid')
  })

  test('an app with no address or no key cannot sign in', async () => {
    const bare = await startServer({ env: { TIDAL_FLASHCARDS_URL: '', TIDAL_NOTES_KEY: '' } })
    try {
      for (const app of ['flashcards', 'notes']) {
        const sent = await bare.startConnect({ app })
        assert.equal(sent.location, '/?connect=invalid', app); assert.equal(sent.connectCookie, null, app)
      }
    } finally {
      await bare.stop()
    }
  })

  test('GET /connect for Blank sets tidal_connect for ten minutes and sends the page to /?connect=1, for every via', async () => {
    for (const via of ['password', 'google', 'signup']) {
      const res = await fetch(`${t.base}/connect?${new URLSearchParams({ app: 'blank', state: 'a'.repeat(43), code_challenge: 'b'.repeat(43), via })}`, { redirect: 'manual' })
      assert.equal(res.status, 302, via); assert.equal(res.headers.get('location'), '/?connect=1', via)
      const [line, ...more] = res.headers.getSetCookie()
      assert.deepEqual(more, [], via)
      assert.match(line, /^tidal_connect=[\w-]+\.[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/, via)
    }
    const sent = await t.startConnect({ app: 'blank', via: 'signup' })
    assert.deepEqual((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })).body, { app: { id: 'blank', name: 'Blank' }, via: 'signup', auto: false })
  })

  test('Blank without an address or without a key cannot sign in: /?connect=invalid and no cookie', async () => {
    const bare = await startServer()
    try {
      assert.equal((await bare.startConnect({ app: 'blank' })).location, '/?connect=1', 'with both set it can')
      await bare.restart({ TIDAL_BLANK_URL: '' })
      const noAddress = await bare.startConnect({ app: 'blank' })
      assert.equal(noAddress.location, '/?connect=invalid'); assert.equal(noAddress.connectCookie, null)
      // The others are not touched by it.
      assert.equal((await bare.startConnect({ app: 'notes' })).location, '/?connect=1')
      await bare.restart({ TIDAL_BLANK_KEY: '' })
      const noKey = await bare.startConnect({ app: 'blank' })
      assert.equal(noKey.location, '/?connect=invalid'); assert.equal(noKey.connectCookie, null)
      assert.equal((await bare.startConnect({ app: 'flashcards' })).location, '/?connect=1')
    } finally {
      await bare.stop()
    }
  })

  test('POST /connect is not allowed', async () => {
    const res = await fetch(`${t.base}/connect`, { method: 'POST', redirect: 'manual' })
    assert.equal(res.status, 405); assert.equal(res.headers.get('allow'), 'GET'); assert.deepEqual(res.headers.getSetCookie(), [])
  })

  test('GET /api/connect gives the app and via, signed in or not, and 404 without a cookie or with a changed one', async () => {
    const sent = await t.startConnect({ app: 'notes', via: 'signup' })
    assert.deepEqual((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })).body, { app: { id: 'notes', name: 'Notes' }, via: 'signup', auto: false })
    assert.deepEqual((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie, t.cookie] })).body, { app: { id: 'notes', name: 'Notes' }, via: 'signup', auto: false })
    const other = await t.startConnect({ app: 'flashcards', via: 'google' })
    assert.deepEqual((await call(t, 'GET', '/connect', { cookies: [other.connectCookie] })).body, { app: { id: 'flashcards', name: 'GetFlashed' }, via: 'google', auto: false })

    assert.deepEqual(await call(t, 'GET', '/connect').then(({ status, body }) => ({ status, body })), { status: 404, body: NO_SIGN_IN })
    // One character changed, in the payload and in the signature.
    for (const at of [20, sent.connectCookie.length - 3]) {
      const changed = sent.connectCookie.slice(0, at) + (sent.connectCookie[at] === 'A' ? 'B' : 'A') + sent.connectCookie.slice(at + 1)
      const res = await call(t, 'GET', '/connect', { cookies: [changed] })
      assert.equal(res.status, 404, `changed at ${at}`); assert.deepEqual(res.body, NO_SIGN_IN)
    }
    assert.equal((await call(t, 'POST', '/connect', { cookies: [sent.connectCookie], body: {} })).status, 405, 'only a GET reads it')
  })

  test('an expired connect cookie is not honoured', async () => {
    const sent = await t.startConnect()
    const forged = (exp) => `tidal_connect=${signFlow(cookieSecret(t), { kind: 'connect', app: 'notes', state: sent.state, challenge: sent.challenge, via: 'password', exp })}`
    assert.equal((await call(t, 'GET', '/connect', { cookies: [forged(Date.now() + 60_000)] })).status, 200, 'the forgery is good while it has time')
    const expired = await call(t, 'GET', '/connect', { cookies: [forged(Date.now() - 1)] })
    assert.equal(expired.status, 404); assert.deepEqual(expired.body, NO_SIGN_IN)
    const approve = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie, forged(Date.now() - 1)], body: {} })
    assert.equal(approve.status, 404)
  })

  test('a signed cookie holding something wrong is not honoured either', async () => {
    const sign = (payload) => `tidal_connect=${signFlow(cookieSecret(t), { exp: Date.now() + 60_000, ...payload })}`
    const ok = { kind: 'connect', app: 'notes', state: 'a'.repeat(43), challenge: 'b'.repeat(43), via: 'password' }
    assert.equal((await call(t, 'GET', '/connect', { cookies: [sign(ok)] })).status, 200, 'the forgery is good as it stands')
    for (const [what, change] of Object.entries({
      'no kind': { kind: undefined }, 'a Google flow': { kind: 'google' }, 'another app': { app: 'tidal' }, 'an inherited name for an app': { app: 'constructor' }, 'no app': { app: undefined },
      'a short state': { state: 'a' }, 'a state that is a list': { state: ['a'.repeat(43)] }, 'a bad challenge': { challenge: 'b'.repeat(44) }, 'another via': { via: 'magic' },
    })) {
      assert.equal((await call(t, 'GET', '/connect', { cookies: [sign({ ...ok, ...change })] })).status, 404, what)
    }
  })

  test('only a sign-in made while the request is held lets the page hand over without a tap', async () => {
    const payloadOf = (cookie) => JSON.parse(Buffer.from(cookie.split('=')[1].split('.')[0], 'base64url').toString('utf8'))
    const sent = await t.startConnect()
    const original = payloadOf(sent.connectCookie)
    assert.equal(original.kind, 'connect'); assert.equal(original.auto, undefined, 'a cookie from GET /connect carries no mark'); assert.equal(original.autoUntil, undefined)
    // Signed in already, which is what a page sent to /?connect=resume by another site finds: no tap-free hand-over.
    const already = await call(t, 'GET', '/connect', { cookies: [t.cookie, sent.connectCookie] })
    assert.equal(already.body.auto, false); assert.deepEqual(Object.keys(already.body), ['app', 'via', 'auto'])
    assert.equal((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })).body.auto, false, 'signed out')

    // A password sign-in made with the request held re-signs the cookie for that session.
    const login = await call(t, 'POST', '/login', { cookies: [sent.connectCookie], body: { username: 'nathaniel', password: PASSWORD } })
    assert.equal(login.status, 200)
    const session = login.setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('tidal='))
    const resigned = login.setCookie.find((c) => c.startsWith('tidal_connect='))
    assert.match(resigned, /^tidal_connect=[\w-]+\.[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/)
    const marked = payloadOf(resigned)
    assert.equal(marked.exp, original.exp, 'the expiry is the original one'); assert.equal(marked.state, original.state); assert.equal(marked.challenge, original.challenge)
    assert.equal(marked.auto, sha256hex(session.slice('tidal='.length)))
    assert.ok(marked.autoUntil > Date.now() + 110_000 && marked.autoUntil <= Date.now() + 120_000, 'two minutes')
    assert.ok(Number(resigned.match(/Max-Age=(\d+)/)[1]) <= 600)
    const resignedCookie = resigned.split(';')[0]
    assert.equal((await call(t, 'GET', '/connect', { cookies: [session, resignedCookie] })).body.auto, true, 'that session')
    assert.equal((await call(t, 'GET', '/connect', { cookies: [t.cookie, resignedCookie] })).body.auto, false, 'another session of the same account')
    assert.equal((await call(t, 'GET', '/connect', { cookies: [session, sent.connectCookie] })).body.auto, false, 'the cookie from /connect')
    assert.equal((await call(t, 'GET', '/connect', { cookies: [resignedCookie] })).body.auto, false, 'no session')
    assert.equal((await call(t, 'POST', '/connect/approve', { cookies: [session, resignedCookie], body: {} })).status, 200, 'and it can then be approved')

    // Without a request held, or with a bad one, a sign-in sets no connect cookie.
    for (const cookies of [[], [`${sent.connectCookie.slice(0, -2)}xx`]]) {
      const plain = await call(t, 'POST', '/login', { cookies, body: { username: 'nathaniel', password: PASSWORD } })
      assert.deepEqual(plain.setCookie.filter((c) => c.startsWith('tidal_connect=')), [])
    }
    const wrong = await call(t, 'POST', '/login', { cookies: [sent.connectCookie], body: { username: 'nathaniel', password: 'Wrong-password-1' } })
    assert.equal(wrong.status, 401); assert.deepEqual(wrong.setCookie, [])
  })

  test('the mark is good for two minutes, and for the session it names', async () => {
    const sent = await t.startConnect()
    const original = JSON.parse(Buffer.from(sent.connectCookie.split('=')[1].split('.')[0], 'base64url').toString('utf8'))
    const token = t.cookie.slice('tidal='.length)
    // The server has no clock to move, so cookies are made with the times they would hold at the edges.
    const marked = (auto, autoUntil) => `tidal_connect=${signFlow(cookieSecret(t), { ...original, auto, autoUntil })}`
    const autoOf = async (cookie) => (await call(t, 'GET', '/connect', { cookies: [t.cookie, cookie] })).body.auto
    assert.equal(await autoOf(marked(sha256hex(token), Date.now() + 60_000)), true, 'while it has time')
    assert.equal(await autoOf(marked(sha256hex(token), Date.now() - 1)), false, 'after the two minutes')
    assert.equal(await autoOf(marked(sha256hex(token), undefined)), false, 'no time')
    assert.equal(await autoOf(marked(sha256hex('another'), Date.now() + 60_000)), false, 'another session')
    assert.equal(await autoOf(marked(token, Date.now() + 60_000)), false, 'the token itself is not the mark')
    assert.equal(await autoOf(marked(5, Date.now() + 60_000)), false, 'a mark that is not text')
  })

  test('a sign-up made while the request is held is marked too', async () => {
    const sent = await t.startConnect({ via: 'signup' })
    const res = await call(t, 'POST', '/signup', { cookies: [sent.connectCookie], body: { username: 'pat', password: 'Pat-password-1' } })
    assert.equal(res.status, 200)
    const session = res.setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('tidal='))
    const resigned = res.setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('tidal_connect='))
    assert.equal((await call(t, 'GET', '/connect', { cookies: [session, resigned] })).body.auto, true)
    assert.equal((await call(t, 'GET', '/connect', { cookies: [session, sent.connectCookie] })).body.auto, false)
  })

  test('approve gives the signed-in account a code for the app, bound to it, and clears the cookie', async () => {
    const sent = await t.startConnect({ app: 'notes' })
    const res = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie, sent.connectCookie], body: {} })
    assert.equal(res.status, 200)
    assert.match(res.body.redirect, new RegExp(`^https://notes\\.example/auth/callback\\?code=[A-Za-z0-9_-]{43}&state=${sent.state}$`))
    assert.deepEqual(Object.keys(res.body), ['redirect'])
    assert.ok(res.setCookie.some((c) => c.startsWith('tidal_connect=;') && c.includes('Max-Age=0')), 'the connect cookie is cleared')
    const code = new URL(res.body.redirect).searchParams.get('code')
    const adminId = (await t.api('GET', '/me')).body.user.id
    const [row, ...rest] = codeRows(t).filter((r) => r.code_hash === sha256hex(code))
    assert.deepEqual(rest, [])
    assert.equal(row.app, 'notes'); assert.equal(row.user_id, adminId); assert.equal(row.challenge, sent.challenge)
    assert.equal(row.expires_at - row.created_at, 60000)

    const other = await t.startConnect({ app: 'flashcards' })
    const second = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie, other.connectCookie], body: {} })
    assert.match(second.body.redirect, new RegExp(`^${FLASHCARDS_URL.replace('.', '\\.')}/auth/callback\\?code=[A-Za-z0-9_-]{43}&state=${other.state}$`))
  })

  test("approve gives Blank a code bound to it, sent to <Blank's address>/auth/callback, and cancel goes back to Blank", async () => {
    const sent = await t.startConnect({ app: 'blank' })
    const res = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie, sent.connectCookie], body: {} })
    assert.equal(res.status, 200)
    assert.match(res.body.redirect, new RegExp(`^${BLANK_URL.replace('.', '\\.')}/auth/callback\\?code=[A-Za-z0-9_-]{43}&state=${sent.state}$`))
    assert.deepEqual(Object.keys(res.body), ['redirect'])
    assert.ok(res.setCookie.some((c) => c.startsWith('tidal_connect=;') && c.includes('Max-Age=0')), 'the connect cookie is cleared')
    const code = new URL(res.body.redirect).searchParams.get('code')
    const adminId = (await t.api('GET', '/me')).body.user.id
    const [row, ...rest] = codeRows(t).filter((r) => r.code_hash === sha256hex(code))
    assert.deepEqual(rest, [])
    assert.equal(row.app, 'blank'); assert.equal(row.user_id, adminId); assert.equal(row.challenge, sent.challenge)
    assert.equal(row.expires_at - row.created_at, 60000)

    const cancelled = await t.startConnect({ app: 'blank' })
    for (const cookies of [[cancelled.connectCookie], [t.cookie, cancelled.connectCookie]]) {
      const back = await call(t, 'POST', '/connect/cancel', { cookies, body: {} })
      assert.equal(back.status, 200); assert.deepEqual(back.body, { redirect: `${BLANK_URL}/?signin=cancelled` })
      assert.ok(back.setCookie.some((c) => c.startsWith('tidal_connect=;') && c.includes('Max-Age=0')))
    }
  })

  test('a waiting account gets a code; a declined one gets 403 "This account was not approved." and none', async () => {
    const waiting = await t.signup('wendy', 'Wendy-password-1')
    const sent = await t.startConnect()
    const before = codeRows(t).length
    const got = await call(t, 'POST', '/connect/approve', { cookies: [waiting.cookie, sent.connectCookie], body: {} })
    assert.equal(got.status, 200); assert.match(got.body.redirect, /^https:\/\/notes\.example\/auth\/callback\?code=/)
    assert.equal(codeRows(t).length, before + 1)

    const dee = await t.approved('dee')
    await t.api('POST', `/admin/accounts/${dee.id}/decline`, {})
    const again = await t.startConnect()
    const refused = await call(t, 'POST', '/connect/approve', { cookies: [dee.cookie, again.connectCookie], body: {} })
    assert.equal(refused.status, 403); assert.equal(refused.body.error, 'This account was not approved.'); assert.equal(refused.body.status, 'declined')
    assert.equal(codeRows(t).length, before + 1, 'no code for a declined account')
    assert.ok(!refused.setCookie.some((c) => c.startsWith('tidal_connect=;')), 'the request is left for the page to cancel')
  })

  test('approve needs a sign-in (401) and a connect request (404)', async () => {
    const sent = await t.startConnect()
    const before = codeRows(t).length
    const signedOut = await call(t, 'POST', '/connect/approve', { cookies: [sent.connectCookie], body: {} })
    assert.equal(signedOut.status, 401); assert.deepEqual(signedOut.body, { error: 'Sign in first.' })
    const noRequest = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie], body: {} })
    assert.equal(noRequest.status, 404); assert.deepEqual(noRequest.body, NO_SIGN_IN)
    assert.equal(codeRows(t).length, before)
    assert.equal((await call(t, 'GET', '/connect/approve', { cookies: [t.cookie, sent.connectCookie] })).status, 404, 'only a POST approves')
  })

  test('cancel clears the cookie and sends the browser back with ?signin=cancelled, signed in or not', async () => {
    const sent = await t.startConnect({ app: 'notes' })
    for (const cookies of [[sent.connectCookie], [t.cookie, sent.connectCookie]]) {
      const res = await call(t, 'POST', '/connect/cancel', { cookies, body: {} })
      assert.equal(res.status, 200); assert.deepEqual(res.body, { redirect: 'https://notes.example/?signin=cancelled' })
      assert.ok(res.setCookie.some((c) => c.startsWith('tidal_connect=;') && c.includes('Max-Age=0')))
    }
    const flash = await t.startConnect({ app: 'flashcards' })
    assert.deepEqual((await call(t, 'POST', '/connect/cancel', { cookies: [flash.connectCookie], body: {} })).body, { redirect: `${FLASHCARDS_URL}/?signin=cancelled` })
    const none = await call(t, 'POST', '/connect/cancel', { body: {} })
    assert.equal(none.status, 404); assert.deepEqual(none.body, NO_SIGN_IN)
  })
})

test('a connect cookie for an app that has since been unset gives nothing', async () => {
  const t = await startServer()
  try {
    const sent = await t.startConnect({ app: 'notes' })
    assert.equal((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })).status, 200)
    await t.restart({ TIDAL_NOTES_URL: '' })
    const read = await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })
    assert.equal(read.status, 404); assert.deepEqual(read.body, NO_SIGN_IN)
    const approve = await call(t, 'POST', '/connect/approve', { cookies: [t.cookie, sent.connectCookie], body: {} })
    assert.equal(approve.status, 404); assert.deepEqual(approve.body, NO_SIGN_IN)
    const cancel = await call(t, 'POST', '/connect/cancel', { cookies: [sent.connectCookie], body: {} })
    assert.equal(cancel.status, 404)
    assert.equal(codeRows(t).length, 0, 'nothing was issued')
    // The key unset instead of the address.
    await t.restart({ TIDAL_NOTES_URL: NOTES_URL, TIDAL_NOTES_KEY: '' })
    assert.equal((await call(t, 'GET', '/connect', { cookies: [sent.connectCookie] })).status, 404)
  } finally {
    await t.stop()
  }
})

describe('the Origin check', () => {
  test('a POST from another site is refused; the same origin, the public address or no Origin go through', async () => {
    const t = await startServer({ env: { TIDAL_PUBLIC_URL: 'https://tidal.example' } })
    try {
      const sent = await t.startConnect()
      const approve = (origin) => call(t, 'POST', '/connect/approve', { cookies: [t.cookie, sent.connectCookie], body: {}, headers: origin === undefined ? {} : { Origin: origin } })
      const evil = await approve('https://evil.example')
      assert.equal(evil.status, 403); assert.deepEqual(evil.body, { error: 'Cross-site request refused.' })
      assert.equal(codeRows(t).length, 0, 'nothing was issued')
      // Checked before the content type, and for every method that changes something.
      const noJson = await fetch(`${t.base}/api/connect/approve`, { method: 'POST', headers: { Cookie: t.cookie, Origin: 'https://evil.example' }, body: '{}' })
      assert.equal(noJson.status, 403)
      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        assert.equal((await call(t, method, '/me', { cookies: [t.cookie], body: {}, headers: { Origin: 'null' } })).status, 403, method)
      }
      assert.equal((await call(t, 'POST', '/login', { body: { username: 'nathaniel', password: 'x' }, headers: { Origin: 'https://evil.example' } })).status, 403, 'a sign-in too')
      // A read is not a change, whatever sent it.
      assert.equal((await call(t, 'GET', '/me', { cookies: [t.cookie], headers: { Origin: 'https://evil.example' } })).status, 200)

      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { Origin: t.base } })).status, 200, 'the same origin')
      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {} })).status, 200, 'no Origin')
      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { Origin: 'https://tidal.example' } })).status, 200, 'the public address')
      assert.equal((await approve('https://tidal.example')).status, 200)
      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { Origin: 'https://tidal.example.evil.example' } })).status, 403, 'a longer address is another one')
      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { Origin: 'http://tidal.example' } })).status, 403, 'http is not the public address')
      assert.equal((await call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { Origin: 'https://127.0.0.1', 'x-forwarded-proto': 'https' } })).status, 403, 'another port is another origin')
    } finally {
      await t.stop()
    }
  })

  test('behind the proxy, the origin the browser sees is the one that goes through', async () => {
    const t = await startServer()
    try {
      const host = new URL(t.base).host
      const over = (proto, origin) => call(t, 'POST', '/journey/seen', { cookies: [t.cookie], body: {}, headers: { 'x-forwarded-proto': proto, Origin: origin } })
      assert.equal((await over('https', `https://${host}`)).status, 200)
      assert.equal((await over('https', `http://${host}`)).status, 403)
    } finally {
      await t.stop()
    }
  })
})

test('a sign-up made with a connect cookie names the app in the push', async () => {
  const ntfy = await startFakeNtfy()
  const t = await startServer({ env: { TIDAL_NTFY_URL: ntfy.url } })
  try {
    const sent = await t.startConnect({ app: 'notes', via: 'signup' })
    const res = await call(t, 'POST', '/signup', { cookies: [sent.connectCookie], body: { username: 'sam', password: 'Sam-password-1', displayName: 'Sam K' } })
    assert.equal(res.status, 200)
    assert.equal((await ntfy.next()).body, 'Sam K (sam) signed up with a password from Notes and is waiting for approval.')
    const flash = await t.startConnect({ app: 'flashcards', via: 'signup' })
    await call(t, 'POST', '/signup', { cookies: [flash.connectCookie], body: { username: 'lee', password: 'Lee-password-1', displayName: 'Lee' } })
    assert.equal((await ntfy.next()).body, 'Lee (lee) signed up with a password from GetFlashed and is waiting for approval.')
    const blank = await t.startConnect({ app: 'blank', via: 'signup' })
    await call(t, 'POST', '/signup', { cookies: [blank.connectCookie], body: { username: 'bob', password: 'Bob-password-1', displayName: 'Bob' } })
    assert.equal((await ntfy.next()).body, 'Bob (bob) signed up with a password from Blank and is waiting for approval.')
    // A changed cookie is no request, and a sign-up with none says nothing of an app.
    const changed = `${sent.connectCookie.slice(0, -2)}xx`
    await call(t, 'POST', '/signup', { cookies: [changed], body: { username: 'kim', password: 'Kim-password-1', displayName: 'Kim' } })
    assert.equal((await ntfy.next()).body, 'Kim (kim) signed up with a password and is waiting for approval.')
    await call(t, 'POST', '/signup', { body: { username: 'ona', password: 'Ona-password-1' } })
    assert.equal((await ntfy.next()).body, 'ona (ona) signed up with a password and is waiting for approval.')
  } finally {
    await t.stop()
    await ntfy.close()
  }
})
