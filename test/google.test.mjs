import { test, describe, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, startFakeNtfy, PASSWORD } from './helpers.mjs'
import { newPkce, startUrl, verifyIdToken, signFlow, readFlow } from '../server/google.mjs'

const CLIENT_ID = 'tidal-test.apps.googleusercontent.com'
const CLIENT_SECRET = 'tidal-test-client-secret'
const PUBLIC_URL = 'https://tidal.example'
const REDIRECT_URI = `${PUBLIC_URL}/auth/google/callback`

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('base64url')
const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// The cookie called `name` that a reply sets, as `name=value`, or null when it sets none.
const cookieNamed = (res, name) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`)) ?? null

/* ---------- A stand-in for Google ---------- */

/**
 * The two addresses of Google's that Tidal's server calls, on a port of their own. /certs publishes the public keys: k1,
 * and e1, an elliptic-curve key that Tidal must not take; k2 only once publish('k2') is called. /token swaps a code for an
 * ID token, once the code has been registered with expect(), and only for this client, its secret, the redirect address
 * and the verifier that hashes to the code's PKCE challenge. The real Google is never contacted.
 */
async function startFakeGoogle() {
  const rsa = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const keys = new Map([
    ['k1', { ...rsa(), published: true }],
    ['k2', { ...rsa(), published: false }],
    ['e1', { ...crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), published: true }],
    ['stray', { ...rsa(), published: false }],   // never published: what a forger would sign with
  ])
  const codes = new Map()   // code → { challenge, idToken, hold, asked, wasAsked }

  const fake = {
    base: '',
    certFetches: 0,
    maxAge: 3600,
    publish(kid) {
      keys.get(kid).published = true
    },
    /** A JWT over `claims` whose header names `alg` and `kid`, signed with the private key `key` (by default the one `kid` names). */
    sign(claims, { kid = 'k1', alg = 'RS256', key = kid } = {}) {
      const input = `${base64url({ alg, kid, typ: 'JWT' })}.${base64url(claims)}`
      const { privateKey } = keys.get(key)
      const signer = privateKey.asymmetricKeyType === 'ec' ? { key: privateKey, dsaEncoding: 'ieee-p1363' } : privateKey
      return `${input}.${crypto.sign('sha256', Buffer.from(input), signer).toString('base64url')}`
    },
    /** Registers a code. `hold`, a promise, keeps the first answer for it back until it settles. */
    expect(code, { challenge, idToken, hold = null }) {
      let wasAsked
      const asked = new Promise((resolve) => { wasAsked = resolve })
      codes.set(code, { challenge, idToken, hold, asked, wasAsked })
    },
    /** Settles once Tidal has asked for the token for `code`. */
    asked: (code) => codes.get(code).asked,
  }

  const server = http.createServer(async (req, res) => {
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
      res.end(JSON.stringify(body))
    }
    if (req.method === 'GET' && req.url.startsWith('/certs')) {
      fake.certFetches++
      const published = [...keys].filter(([, k]) => k.published)
        .map(([kid, k]) => ({ ...k.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: k.publicKey.asymmetricKeyType === 'rsa' ? 'RS256' : 'ES256' }))
      return reply(200, { keys: published }, { 'Cache-Control': `public, max-age=${fake.maxAge}, must-revalidate, no-transform` })
    }
    if (req.method === 'POST' && req.url === '/token') {
      let text = ''
      for await (const chunk of req) text += chunk
      const form = new URLSearchParams(text)
      const entry = codes.get(form.get('code'))
      entry?.wasAsked()
      const right = entry && form.get('grant_type') === 'authorization_code' && form.get('client_id') === CLIENT_ID
        && form.get('client_secret') === CLIENT_SECRET && form.get('redirect_uri') === REDIRECT_URI
        && sha256(form.get('code_verifier') ?? '') === entry.challenge
      if (!right) return reply(400, { error: 'invalid_grant', error_description: 'Bad Request' })
      const { hold } = entry
      entry.hold = null
      await hold
      return reply(200, { access_token: 'not-used', expires_in: 3599, token_type: 'Bearer', scope: 'openid email profile', id_token: entry.idToken })
    }
    reply(404, { error: 'not_found' })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  fake.base = `http://127.0.0.1:${server.address().port}`
  fake.close = () => new Promise((resolve) => {
    server.closeAllConnections()
    server.close(resolve)
  })
  return fake
}

let fake
before(async () => { fake = await startFakeGoogle() })
after(() => fake.close())

// The settings that turn Google sign-in on, pointed at the fake Google.
const googleEnv = () => ({
  TIDAL_GOOGLE_CLIENT_ID: CLIENT_ID, TIDAL_GOOGLE_CLIENT_SECRET: CLIENT_SECRET, TIDAL_PUBLIC_URL: PUBLIC_URL,
  TIDAL_GOOGLE_AUTH_URL: `${fake.base}/auth`, TIDAL_GOOGLE_TOKEN_URL: `${fake.base}/token`, TIDAL_GOOGLE_CERTS_URL: `${fake.base}/certs`,
})

// Rows from tidal.db, read straight from the file, as plain objects.
function readDb(t, sql) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
  try {
    return db.prepare(sql).all().map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}
// Makes the sign-in that `cookie` (as `tidal=...`) stands for older, as though it had begun `ms` earlier, straight in the file.
function backdateSignIn(t, cookie, ms) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    const tokenHash = crypto.createHash('sha256').update(cookie.slice('tidal='.length)).digest('hex')
    assert.equal(db.prepare('UPDATE login_sessions SET created_at = created_at - ? WHERE token_hash = ?').run(ms, tokenHash).changes, 1, 'the sign-in was found')
  } finally {
    db.close()
  }
}
// The Google links that tidal.db holds, oldest first.
const identities = (t) => readDb(t, "SELECT subject, user_id AS userId, email FROM identities WHERE provider = 'google' ORDER BY rowid")
const cookieSecret = (t) => readDb(t, "SELECT value FROM config WHERE key = 'cookie_secret'")[0].value

/* ---------- The pieces in google.mjs ---------- */

test('a PKCE pair is a new 43-character verifier and its S256 challenge', () => {
  const a = newPkce(), b = newPkce()
  assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/); assert.equal(a.challenge, sha256(a.verifier))
  assert.notEqual(a.verifier, b.verifier)
})

test("the start address is Google's page, asking for a code for openid, email and profile, with PKCE and the account chooser", () => {
  const google = { clientId: CLIENT_ID, authUrl: 'https://accounts.example/o/oauth2/v2/auth' }
  const url = new URL(startUrl(google, { redirectUri: REDIRECT_URI, state: 'the-state', challenge: 'the-challenge', nonce: 'the-nonce' }))
  assert.equal(`${url.origin}${url.pathname}`, google.authUrl)
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: 'code', scope: 'openid email profile', state: 'the-state',
    nonce: 'the-nonce', code_challenge: 'the-challenge', code_challenge_method: 'S256', prompt: 'select_account',
  })
})

test('a flow cookie reads back only with the secret it was signed with, unchanged, and before its exp', () => {
  const now = 1_000_000
  const payload = { state: 's', verifier: 'v', nonce: 'n', link: null, exp: now + 600_000 }
  const value = signFlow('secret-1', payload)
  assert.match(value, /^[\w-]+\.[\w-]+$/)
  assert.deepEqual(readFlow('secret-1', value, now), payload)
  assert.equal(readFlow('secret-1', value, now + 599_999).state, 's')
  assert.equal(readFlow('secret-1', value, now + 600_000), null, 'the instant it ends is too late')
  assert.equal(readFlow('secret-2', value, now), null, 'another secret')
  const [body, mac] = value.split('.')
  assert.equal(readFlow('secret-1', `${base64url({ ...payload, link: 'someone' })}.${mac}`, now), null, 'a changed payload')
  for (const junk of [undefined, '', 'abc', `${body}.`, `.${mac}`, `${body}.${mac}.x`, `${body}.${mac}x`, `${body}.${mac.slice(1)}`]) {
    assert.equal(readFlow('secret-1', junk, now), null, String(junk))
  }
  assert.equal(readFlow('secret-1', signFlow('secret-1', { state: 's' }), now), null, 'one with no exp never reads')
})

test("an ID token passes only when Google signed it with RS256 for this client and this sign-in, and it hasn't expired", async () => {
  const now = Date.now(), nonce = 'the-nonce', secs = Math.floor(now / 1000)
  const google = { clientId: CLIENT_ID, certsUrl: `${fake.base}/certs/checks` }
  const good = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-1', email: 'sam@example.com', email_verified: true, name: 'Sam', nonce, iat: secs, exp: secs + 3600 }
  assert.deepEqual(await verifyIdToken(google, fake.sign(good), { nonce, now }), { sub: 'g-1', email: 'sam@example.com', emailVerified: true, name: 'Sam' })
  const bare = { ...good, iss: 'accounts.google.com', email: undefined, email_verified: 'true', name: undefined }
  assert.deepEqual(await verifyIdToken(google, fake.sign(bare), { nonce, now }), { sub: 'g-1', email: null, emailVerified: false, name: null },
    "Google's issuer without https, and only a real true counts as checked")
  const [header, , signature] = fake.sign(good).split('.')
  for (const [what, token, reason] of [
    ['for another client', fake.sign({ ...good, aud: 'someone-else' }), /client/],
    ['from another issuer', fake.sign({ ...good, iss: 'https://accounts.example.com' }), /issuer/],
    ['expired', fake.sign({ ...good, exp: secs }), /expired/],
    ['with no expiry', fake.sign({ ...good, exp: undefined }), /expired/],
    ['for another sign-in', fake.sign({ ...good, nonce: 'another-nonce' }), /nonce/],
    ['with no nonce', fake.sign({ ...good, nonce: undefined }), /nonce/],
    ['with no subject', fake.sign({ ...good, sub: undefined }), /subject/],
    ['signed with a key Google never published', fake.sign(good, { key: 'stray' }), /signature/],
    ['changed after it was signed', `${header}.${base64url({ ...good, sub: 'g-2' })}.${signature}`, /signature/],
    ['saying HS256', fake.sign(good, { alg: 'HS256' }), /RS256/],
    ['saying none', fake.sign(good, { alg: 'none' }), /RS256/],
    ['naming an elliptic-curve key', fake.sign(good, { kid: 'e1' }), /RSA/],
    ['naming a key Google does not have', fake.sign(good, { kid: 'k9', key: 'k1' }), /key/],
    ['not a JWT', 'not-a-jwt', /JWT/],
    ['not JSON inside', `${Buffer.from('not json').toString('base64url')}.${base64url(good)}.${signature}`, /readable/],
  ]) await assert.rejects(verifyIdToken(google, token, { nonce, now }), { name: 'GoogleError', message: reason }, what)
})

test("Google's keys are kept for their max-age, and fetched again at once, and only once, for a key they don't have", async () => {
  const google = { clientId: CLIENT_ID, certsUrl: `${fake.base}/certs/cache` }
  const start = Date.now(), nonce = 'the-nonce'
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-1', nonce, exp: Math.floor(start / 1000) + 7200 }
  const check = (kid, key, now) => verifyIdToken(google, fake.sign(claims, { kid, key }), { nonce, now })
  const before = fake.certFetches
  await check('k1', 'k1', start)
  await check('k1', 'k1', start + 3_599_999)
  assert.equal(fake.certFetches - before, 1, 'kept for the hour the reply allows')
  await check('k1', 'k1', start + 3_600_000)
  assert.equal(fake.certFetches - before, 2, 'fetched again once the hour is up')
  fake.publish('k2')
  await check('k2', 'k2', start + 3_600_001)
  assert.equal(fake.certFetches - before, 3, 'a key Google has just added is fetched straight away')
  await assert.rejects(check('k9', 'k1', start + 3_600_002), { name: 'GoogleError', message: /key/ })
  assert.equal(fake.certFetches - before, 4, 'a key that is nowhere costs one fetch, not more')
})

/* ---------- Without Google ---------- */

test('without the Google settings, both Google addresses are not found', async () => {
  const plain = await startServer()
  try {
    for (const route of ['/auth/google/start', '/auth/google/callback?code=c&state=s']) {
      const res = await fetch(`${plain.base}${route}`, { redirect: 'manual' })
      assert.equal(res.status, 404, route); assert.equal((await res.json()).error, 'Not found.', route)
    }
  } finally {
    await plain.stop()
  }
})

test('without the Google settings, the page is told Google sign-in is off', async () => {
  const plain = await startServer()
  try {
    const res = await fetch(`${plain.base}/api/auth-options`)   // no sign-in cookie
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await res.json(), { google: false })
  } finally {
    await plain.stop()
  }
})

/* ---------- Signing in with Google ---------- */

describe('signing in with Google', () => {
  // The server sends its sign-up notifications to a fake ntfy, which the tests of them read.
  let t, ntfy
  beforeEach(async () => {
    ntfy = await startFakeNtfy()
    t = await startServer({ env: { ...googleEnv(), TIDAL_NTFY_URL: ntfy.url } })
  })
  afterEach(async () => {
    await t.stop()
    await ntfy.close()
  })

  const accountCount = async () => (await t.api('GET', '/admin/accounts')).body.accounts.length

  // The start of a sign-in with Google, as a browser makes it: GET /auth/google/start on `tidal` (with ?link=1 and the
  // browser's sign-in cookie `signedIn`, to link), followed as far as Google. The fake Google is then told what the ID
  // token for the code it hands back holds: a good one (Google's, for this client, carrying the start's nonce, with an
  // hour to run) with `claims` over it, signed with k1; or spoilt by `aud` or `badSignature`. `hold` keeps Google's first
  // answer for the code back until it settles. Returns the flow cookie, and the state and the code the browser comes back with.
  async function beginFlow(tidal, claims, { signedIn = null, aud = CLIENT_ID, badSignature = false, hold } = {}) {
    const res = await fetch(`${tidal.base}/auth/google/start${signedIn ? '?link=1' : ''}`, { redirect: 'manual', headers: signedIn ? { Cookie: signedIn } : {} })
    assert.equal(res.status, 302)
    const sent = new URL(res.headers.get('location')).searchParams
    const iat = Math.floor(Date.now() / 1000)
    const idToken = fake.sign({ iss: 'https://accounts.google.com', aud, azp: CLIENT_ID, email_verified: true, nonce: sent.get('nonce'), iat, exp: iat + 3600, ...claims },
      { key: badSignature ? 'stray' : 'k1' })
    const code = `code-${crypto.randomUUID()}`
    fake.expect(code, { challenge: sent.get('code_challenge'), idToken, hold })
    return { cookie: cookieNamed(res, 'tidal_g'), state: sent.get('state'), code }
  }

  // Google sending the browser back to the callback with `code` and `state` (either left out when null), carrying `cookie`.
  // The redirect is not followed. The flow cookie is cleared every time. Returns where the browser is sent, and the
  // sign-in cookie set (null for none).
  async function callback(tidal, { code = null, state = null, cookie = null }) {
    const query = new URLSearchParams(Object.entries({ code, state }).filter(([, value]) => value !== null))
    const res = await fetch(`${tidal.base}/auth/google/callback?${query}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} })
    assert.equal(res.status, 302)
    assert.equal(res.headers.getSetCookie().find((c) => c.startsWith('tidal_g=')), 'tidal_g=; Path=/auth/google/; HttpOnly; SameSite=Lax; Max-Age=0', 'the flow cookie is cleared')
    return { location: res.headers.get('location'), cookie: cookieNamed(res, 'tidal'), connectCookie: cookieNamed(res, 'tidal_connect') }
  }

  // A whole sign-in with Google, `claims` and `token` as for beginFlow. `tamper` spoils it: 'wrong-state', 'no-cookie',
  // 'reuse' (the callback a second time, once the first has signed in) or 'expired' (on a second server whose flows last
  // 1 ms). With `linkWith`, the browser is signed in with that cookie from start to end, and the flow is a link.
  async function googleFlow(claims, { tamper, linkWith = null, ...token } = {}) {
    const expired = tamper === 'expired'
    const tidal = expired ? await startServer({ env: { ...googleEnv(), TIDAL_GOOGLE_FLOW_MS: '1' } }) : t
    try {
      const flow = await beginFlow(tidal, claims, { signedIn: linkWith, ...token })
      if (expired) await pause(10)
      const back = {
        code: flow.code,
        state: tamper === 'wrong-state' ? 'not-the-state' : flow.state,
        cookie: [tamper === 'no-cookie' ? null : flow.cookie, linkWith].filter(Boolean).join('; '),
      }
      if (tamper === 'reuse') assert.equal((await callback(tidal, back)).location, '/', 'the first time signs in')
      return await callback(tidal, back)
    } finally {
      if (expired) await tidal.stop()
    }
  }

  /* ---------- The plan's tests ---------- */

  test('a new Google account is created waiting and signed in', async () => {
    const done = await googleFlow({ sub: 'g-1', email: 'sam.k@example.com', name: 'Sam K' })
    assert.equal(done.location, '/'); const me = (await t.apiAs(done.cookie, 'GET', '/me')).body.user
    assert.equal(me.status, 'pending'); assert.equal(me.hasGoogle, true); assert.equal(me.displayName, 'Sam K'); assert.match(me.username, /^sam\.k/)
  })

  test('a known Google account signs straight back in', async () => {
    const a = await googleFlow({ sub: 'g-1' }), b = await googleFlow({ sub: 'g-1' })
    assert.equal((await t.apiAs(a.cookie, 'GET', '/me')).body.user.id, (await t.apiAs(b.cookie, 'GET', '/me')).body.user.id)
  })

  test('a wrong, missing, reused or expired state signs nobody in', async () => {
    for (const tamper of ['wrong-state', 'no-cookie', 'reuse', 'expired']) {
      const done = await googleFlow({ sub: 'g-2' }, { tamper })
      assert.equal(done.location, '/?signin=failed', tamper); assert.equal(done.cookie, null, tamper)
    }
  })

  test('a token for another client or with a bad signature is refused', async () => {
    assert.equal((await googleFlow({ sub: 'g-3' }, { aud: 'someone-else' })).location, '/?signin=failed')
    assert.equal((await googleFlow({ sub: 'g-3' }, { badSignature: true })).location, '/?signin=failed')
  })

  test('Google can be linked to a password account', async () => {
    const done = await googleFlow({ sub: 'g-4' }, { linkWith: t.cookie })
    assert.equal(done.location, '/?google=linked'); assert.equal((await t.api('GET', '/me')).body.user.hasGoogle, true)
  })

  /* ---------- From Notes or GetFlashed ---------- */

  // The browser has been sent to Tidal by `app` (GET /connect), and so carries the connect cookie through the whole flow.
  async function connectFlow(claims, { app = 'notes', tamper, ...token } = {}) {
    const sent = await t.startConnect({ app, via: 'google' })
    const flow = await beginFlow(t, claims, token)
    const state = tamper === 'wrong-state' ? 'not-the-state' : flow.state
    return { sent, ...(await callback(t, { code: flow.code, state, cookie: [flow.cookie, sent.connectCookie].join('; ') })) }
  }

  test('a Google sign-in begun from a connect request comes back to /?connect=resume, and a new account\'s push names the app', async () => {
    const done = await connectFlow({ sub: 'g-c1', email: 'sam.k@example.com', name: 'Sam K' }, { app: 'flashcards' })
    assert.equal(done.location, '/?connect=resume'); assert.ok(done.cookie, 'signed in')
    assert.equal((await ntfy.next()).body, `Sam K (${(await t.apiAs(done.cookie, 'GET', '/me')).body.user.username}) signed up with Google from GetFlashed and is waiting for approval.`)
    // A known account comes back the same way, and says nothing to the phone.
    const again = await connectFlow({ sub: 'g-c1' })
    assert.equal(again.location, '/?connect=resume')
    assert.equal(ntfy.requests.length, 1)
    // Without a connect request it is as it always was.
    assert.equal((await googleFlow({ sub: 'g-c1' })).location, '/')
    const plain = await googleFlow({ sub: 'g-c2', email: 'lee@example.com', name: 'Lee' })
    assert.equal(plain.location, '/')
    assert.match((await ntfy.next()).body, /^Lee \(lee\) signed up with Google and is waiting/)
  })

  test('a Google sign-in made during a connect request marks it for that session, and no other', async () => {
    const connectApi = async (...cookies) => (await fetch(`${t.base}/api/connect`, { headers: { Cookie: cookies.join('; ') } })).json()
    const done = await connectFlow({ sub: 'g-m1', email: 'mo@example.com', name: 'Mo' })
    assert.equal(done.location, '/?connect=resume'); assert.ok(done.connectCookie, 'the connect cookie is sent back')
    assert.equal((await connectApi(done.cookie, done.connectCookie)).auto, true)
    assert.equal((await connectApi(t.cookie, done.connectCookie)).auto, false, 'another session')
    assert.equal((await connectApi(done.cookie, done.sent.connectCookie)).auto, false, 'the cookie from /connect')
    // A sign-in made with none held sets no connect cookie.
    assert.equal((await googleFlow({ sub: 'g-m1' })).connectCookie, null)
    // Failures leave the request as it was.
    assert.equal((await connectFlow({ sub: 'g-m2' }, { tamper: 'wrong-state' })).connectCookie, null)
  })

  test('a connect cookie, or a flow with no kind, is not a Google flow', async () => {
    const flow = await beginFlow(t, { sub: 'g-k1' })
    const real = readFlow(cookieSecret(t), flow.cookie.slice('tidal_g='.length), Date.now())
    assert.equal(real.kind, 'google')
    for (const [what, kind] of [['a connect payload', 'connect'], ['no kind', undefined]]) {
      const second = await beginFlow(t, { sub: 'g-k1' })
      const forged = `tidal_g=${signFlow(cookieSecret(t), { ...readFlow(cookieSecret(t), second.cookie.slice('tidal_g='.length), Date.now()), kind })}`
      const done = await callback(t, { code: second.code, state: second.state, cookie: forged })
      assert.equal(done.location, '/?signin=failed', what); assert.equal(done.cookie, null, what)
    }
    // And the reverse: a Google flow cookie in the connect cookie's place is no request.
    const asConnect = `tidal_connect=${flow.cookie.slice('tidal_g='.length)}`
    assert.equal((await fetch(`${t.base}/api/connect`, { headers: { Cookie: asConnect } })).status, 404)
  })

  test('a Google sign-in that fails during a connect request comes back to /?signin=failed&connect=1', async () => {
    const wrong = await connectFlow({ sub: 'g-c3' }, { tamper: 'wrong-state' })
    assert.equal(wrong.location, '/?signin=failed&connect=1'); assert.equal(wrong.cookie, null)
    const badToken = await connectFlow({ sub: 'g-c3' }, { aud: 'someone-else' })
    assert.equal(badToken.location, '/?signin=failed&connect=1')
    // No flow cookie at all, from a browser that holds the connect request.
    const sent = await t.startConnect()
    const lost = await callback(t, { code: 'x', state: 'y', cookie: sent.connectCookie })
    assert.equal(lost.location, '/?signin=failed&connect=1')

    const first = await googleFlow({ sub: 'g-c4', email: 'dee@example.com' })
    await t.api('PATCH', '/admin/config', { accountLimit: 2 })   // the admin and dee: full
    const closed = await connectFlow({ sub: 'g-c5', email: 'new@example.com' })
    assert.equal(closed.location, '/?signin=closed&connect=1'); assert.equal(closed.cookie, null)
    assert.equal((await googleFlow({ sub: 'g-c5' })).location, '/?signin=closed', 'without a request, as it was')
    await t.api('POST', `/admin/accounts/${(await t.apiAs(first.cookie, 'GET', '/me')).body.user.id}/decline`, {})
    assert.equal((await connectFlow({ sub: 'g-c4' })).location, '/?signin=declined&connect=1')
    assert.equal((await googleFlow({ sub: 'g-c4' })).location, '/?signin=declined', 'without a request, as it was')
  })

  test('linking Google during a connect request still comes back to /?google=linked', async () => {
    const sent = await t.startConnect()
    const flow = await beginFlow(t, { sub: 'g-c6' }, { signedIn: t.cookie })
    const done = await callback(t, { code: flow.code, state: flow.state, cookie: [flow.cookie, t.cookie, sent.connectCookie].join('; ') })
    assert.equal(done.location, '/?google=linked'); assert.equal(done.cookie, null)
    const failed = await beginFlow(t, { sub: 'g-c7' }, { signedIn: t.cookie })
    const back = await callback(t, { code: failed.code, state: 'not-the-state', cookie: [failed.cookie, t.cookie, sent.connectCookie].join('; ') })
    assert.equal(back.location, '/?google=failed', 'a failed link is as it was')
  })

  /* ---------- Starting ---------- */

  test('the start sends the browser to Google with PKCE, and keeps the flow in a signed cookie for ten minutes', async () => {
    const res = await fetch(`${t.base}/auth/google/start`, { redirect: 'manual' })
    assert.equal(res.status, 302)
    const to = new URL(res.headers.get('location'))
    assert.equal(`${to.origin}${to.pathname}`, `${fake.base}/auth`)
    const sent = Object.fromEntries(to.searchParams)
    assert.equal(sent.client_id, CLIENT_ID); assert.equal(sent.redirect_uri, REDIRECT_URI); assert.equal(sent.code_challenge_method, 'S256')
    const [flowCookie] = res.headers.getSetCookie()
    assert.match(flowCookie, /^tidal_g=[\w-]+\.[\w-]+; Path=\/auth\/google\/; HttpOnly; SameSite=Lax; Max-Age=600$/)
    const flow = readFlow(cookieSecret(t), flowCookie.split(';')[0].slice('tidal_g='.length), Date.now())
    assert.equal(flow.state, sent.state); assert.equal(flow.nonce, sent.nonce); assert.equal(sha256(flow.verifier), sent.code_challenge)
    assert.equal(flow.link, null); assert.ok(flow.exp > Date.now() + 590_000 && flow.exp <= Date.now() + 600_000, 'ten minutes from now')
    const again = new URL((await fetch(`${t.base}/auth/google/start`, { redirect: 'manual' })).headers.get('location')).searchParams
    for (const name of ['state', 'nonce', 'code_challenge']) assert.notEqual(again.get(name), sent[name], `a new ${name} each time`)

    // ?link=1 names the account signed in on this browser; without a sign-in it is a plain sign-in.
    const linkFlow = async (headers) => {
      const started = await fetch(`${t.base}/auth/google/start?link=1`, { redirect: 'manual', headers })
      return readFlow(cookieSecret(t), cookieNamed(started, 'tidal_g').slice('tidal_g='.length), Date.now())
    }
    assert.equal((await linkFlow({ Cookie: t.cookie })).link, (await t.api('GET', '/me')).body.user.id)
    assert.equal((await linkFlow({})).link, null)
    assert.equal((await linkFlow({ Cookie: 'tidal=not-a-session' })).link, null)

    const https = await fetch(`${t.base}/auth/google/start`, { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'https' } })
    assert.match(https.headers.getSetCookie()[0], /; Secure$/)
    const post = await fetch(`${t.base}/auth/google/start`, { method: 'POST', redirect: 'manual' })
    assert.equal(post.status, 405); assert.equal(post.headers.getSetCookie().length, 0)
  })

  test('one address, or one /64 for IPv6, can start 30 sign-ins with Google in 15 minutes; the next goes back with no flow', async () => {
    const startFrom = (address) => fetch(`${t.base}/auth/google/start`, { redirect: 'manual', headers: { 'CF-Connecting-IP': address } })
    const toGoogle = (res) => res.status === 302 && res.headers.get('location').startsWith(`${fake.base}/auth?`)
    for (let i = 0; i < 30; i++) assert.ok(toGoogle(await startFrom(`2001:db8:5:6::${i + 1}`)), `start ${i + 1}`)
    const refused = await startFrom('2001:db8:5:6:abcd::1')
    assert.equal(refused.status, 302); assert.equal(refused.headers.get('location'), '/?signin=failed')
    assert.deepEqual(refused.headers.getSetCookie(), [], 'no flow cookie')
    assert.match(t.logs(), /^Too many Google sign-in starts from 2001:db8:5:6:abcd::1$/m)
    // With an app's sign-in waiting in the browser the person stays in it; a link never counts as one.
    const sent = await t.startConnect()
    const withRequest = (path) => fetch(`${t.base}${path}`, { redirect: 'manual', headers: { 'CF-Connecting-IP': '2001:db8:5:6:abcd::1', Cookie: sent.connectCookie } })
    assert.equal((await withRequest('/auth/google/start')).headers.get('location'), '/?signin=failed&connect=1')
    assert.equal((await withRequest('/auth/google/start?link=1')).headers.get('location'), '/?signin=failed')
    assert.ok(toGoogle(await startFrom('2001:db8:5:7::1')), 'another /64 still starts')
  })

  /* ---------- Coming back ---------- */

  test('a flow is used up as it comes back, before Google is asked, so a copy sent meanwhile is refused', async () => {
    let release
    const flow = await beginFlow(t, { sub: 'g-r', email: 'rory@example.com' }, { hold: new Promise((resolve) => { release = resolve }) })
    const back = { code: flow.code, state: flow.state, cookie: flow.cookie }
    const first = callback(t, back)
    await fake.asked(flow.code)
    const copy = await callback(t, back)
    assert.equal(copy.location, '/?signin=failed'); assert.equal(copy.cookie, null)
    release()
    const signedIn = await first
    assert.equal(signedIn.location, '/'); assert.ok(signedIn.cookie)
  })

  test("a code Google won't swap, or a callback with no code (as when the person cancels at Google), signs nobody in", async () => {
    const flow = await beginFlow(t, { sub: 'g-x' })
    const wrongCode = await callback(t, { code: 'code-google-never-gave', state: flow.state, cookie: flow.cookie })
    assert.equal(wrongCode.location, '/?signin=failed'); assert.equal(wrongCode.cookie, null)
    const cancelled = await beginFlow(t, { sub: 'g-x' })
    const noCode = await callback(t, { state: cancelled.state, cookie: cancelled.cookie })
    assert.equal(noCode.location, '/?signin=failed'); assert.equal(noCode.cookie, null)
    assert.equal(await accountCount(), 1)
  })

  test("a declined Google account is told so and not signed in, and can't sign up again", async () => {
    const first = await googleFlow({ sub: 'g-d', email: 'dee@example.com' })
    const { id } = (await t.apiAs(first.cookie, 'GET', '/me')).body.user
    await t.api('POST', `/admin/accounts/${id}/decline`, {})
    const again = await googleFlow({ sub: 'g-d', email: 'dee@example.com' })
    assert.equal(again.location, '/?signin=declined'); assert.equal(again.cookie, null)
    assert.equal(await accountCount(), 2, 'no new account')
  })

  test('with sign-ups closed, a new Google account is told so and nothing is made, while a known one still signs in', async () => {
    const known = await googleFlow({ sub: 'g-k' })
    assert.equal(known.location, '/')
    await t.api('PATCH', '/admin/config', { accountLimit: 2 })   // the admin and g-k: full
    const closed = await googleFlow({ sub: 'g-new', email: 'new@example.com' })
    assert.equal(closed.location, '/?signin=closed'); assert.equal(closed.cookie, null)
    assert.match(t.logs(), /^Google sign-in failed from \S+: sign-ups are closed$/m)
    assert.equal(await accountCount(), 2); assert.equal(identities(t).length, 1)
    const back = await googleFlow({ sub: 'g-k' })
    assert.equal(back.location, '/'); assert.ok(back.cookie)
  })

  test("Google's email is kept only once Google has checked it, and an account is never found by its email", async () => {
    const first = await googleFlow({ sub: 'g-v', email: 'kim@example.com' })
    const kim = (await t.apiAs(first.cookie, 'GET', '/me')).body.user
    assert.equal(kim.username, 'kim'); assert.equal(kim.email, 'kim@example.com'); assert.equal(kim.hasPassword, false)
    // Another Google account with the same checked email is a new account of its own.
    const second = await googleFlow({ sub: 'g-w', email: 'kim@example.com' })
    const other = (await t.apiAs(second.cookie, 'GET', '/me')).body.user
    assert.notEqual(other.id, kim.id); assert.match(other.username, /^kim\d{2}$/); assert.equal(other.status, 'pending')
    // An email Google hasn't checked still suggests the username, but is not kept.
    const unchecked = await googleFlow({ sub: 'g-u', email: 'lee@example.com', email_verified: false })
    const lee = (await t.apiAs(unchecked.cookie, 'GET', '/me')).body.user
    assert.equal(lee.username, 'lee'); assert.equal(lee.email, null)
    assert.deepEqual(identities(t), [
      { subject: 'g-v', userId: kim.id, email: 'kim@example.com' },
      { subject: 'g-w', userId: other.id, email: 'kim@example.com' },
      { subject: 'g-u', userId: lee.id, email: null },
    ])
  })

  test("Google's name becomes the display name, cut to 60 characters, and a missing or blank one leaves the username", async () => {
    for (const [claims, displayName] of [
      [{ sub: 'g-n1', email: 'long@example.com', name: `  ${'x'.repeat(70)}  ` }, 'x'.repeat(60)],
      [{ sub: 'g-n2', email: 'emoji@example.com', name: `${'y'.repeat(59)}😀` }, 'y'.repeat(59)],   // never cut through a character
      [{ sub: 'g-n3', email: 'blank@example.com', name: '   ' }, 'blank'],
      [{ sub: 'g-n4', email: 'none@example.com' }, 'none'],
    ]) {
      const done = await googleFlow(claims)
      assert.equal(done.location, '/', claims.sub)
      assert.equal((await t.apiAs(done.cookie, 'GET', '/me')).body.user.displayName, displayName, claims.sub)
    }
  })

  /* ---------- Linking ---------- */

  test('a linked Google account then signs in to that account; linking starts no new sign-in and leaves the account email alone', async () => {
    const linked = await googleFlow({ sub: 'g-4', email: 'nathaniel@example.com' }, { linkWith: t.cookie })
    assert.equal(linked.location, '/?google=linked'); assert.equal(linked.cookie, null)
    const admin = (await t.api('GET', '/me')).body.user
    assert.equal(admin.email, null)
    assert.deepEqual(identities(t), [{ subject: 'g-4', userId: admin.id, email: 'nathaniel@example.com' }])
    const signedIn = await googleFlow({ sub: 'g-4' })
    assert.equal(signedIn.location, '/'); assert.equal((await t.apiAs(signedIn.cookie, 'GET', '/me')).body.user.id, admin.id)
    assert.equal((await googleFlow({ sub: 'g-4' }, { linkWith: t.cookie })).location, '/?google=linked', 'linking it again does no harm')
  })

  test('a Google account linked to another account is not linked again, and still signs in to its own', async () => {
    const kim = await googleFlow({ sub: 'g-5', email: 'kim@example.com' })
    const kimId = (await t.apiAs(kim.cookie, 'GET', '/me')).body.user.id
    const done = await googleFlow({ sub: 'g-5' }, { linkWith: t.cookie })
    assert.equal(done.location, '/?google=failed'); assert.equal(done.cookie, null)
    const admin = await t.api('GET', '/me')
    assert.equal(admin.status, 200, 'still signed in'); assert.equal(admin.body.user.hasGoogle, false)
    const again = await googleFlow({ sub: 'g-5' })
    assert.equal((await t.apiAs(again.cookie, 'GET', '/me')).body.user.id, kimId)
  })

  test('a link comes back only to the account that started it, signed in on this browser and not declined', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    for (const [what, signedInNow] of [['signed out by then', null], ['signed in as Sam by then', sam.cookie]]) {
      const flow = await beginFlow(t, { sub: 'g-l' }, { signedIn: t.cookie })
      const done = await callback(t, { code: flow.code, state: flow.state, cookie: [flow.cookie, signedInNow].filter(Boolean).join('; ') })
      assert.equal(done.location, '/?google=failed', what); assert.equal(done.cookie, null, what)
    }
    const flow = await beginFlow(t, { sub: 'g-l' }, { signedIn: sam.cookie })
    await t.api('POST', `/admin/accounts/${sam.body.user.id}/decline`, {})
    const declined = await callback(t, { code: flow.code, state: flow.state, cookie: `${flow.cookie}; ${sam.cookie}` })
    assert.equal(declined.location, '/?google=failed'); assert.equal(declined.cookie, null)
    const admin = await t.api('GET', '/me')
    assert.equal(admin.status, 200, 'the admin is still signed in'); assert.equal(admin.body.user.hasGoogle, false)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.hasGoogle, false)
    assert.equal(identities(t).length, 0); assert.equal(await accountCount(), 2, 'no account was made for g-l')
  })

  /* ---------- How a sign-in began, and what only a recent one may do ---------- */

  test('each sign-in records how it began: with a password for a sign-up and a sign-in, with Google for the callback', async () => {
    await t.signup('lee', 'Lee-password-1')
    await googleFlow({ sub: 'g-m', email: 'mia@example.com' })
    const methods = readDb(t, `SELECT users.username AS who, login_sessions.method AS method
      FROM login_sessions JOIN users ON users.id = login_sessions.user_id ORDER BY login_sessions.rowid`)
    assert.deepEqual(methods, [{ who: 'nathaniel', method: 'password' }, { who: 'lee', method: 'password' }, { who: 'mia', method: 'google' }])
  })

  test('a first password needs a Google sign-in less than ten minutes old: an older one has to sign in with Google again', async () => {
    const first = await googleFlow({ sub: 'g-pw', email: 'pat@example.com' })   // a new account, which has no password
    assert.equal((await t.apiAs(first.cookie, 'GET', '/me')).body.user.hasPassword, false)
    backdateSignIn(t, first.cookie, 11 * 60_000)
    const refused = await t.apiAs(first.cookie, 'PATCH', '/me', { newPassword: 'First-password-1' })
    assert.equal(refused.status, 403); assert.equal(refused.body.error, 'Sign in with Google again to set a password.')
    assert.equal((await t.apiAs(first.cookie, 'GET', '/me')).body.user.hasPassword, false, 'no password was set')
    const again = await googleFlow({ sub: 'g-pw' })
    const set = await t.apiAs(again.cookie, 'PATCH', '/me', { newPassword: 'First-password-1' })
    assert.equal(set.status, 200); assert.equal(set.body.user.hasPassword, true)
    assert.equal((await t.apiAs(first.cookie, 'GET', '/me')).status, 401, 'the older sign-in is ended by the new password')
    assert.equal((await t.apiAs(set.cookie, 'GET', '/me')).status, 200, 'the device that asked, with its new cookie')
    assert.equal((await t.post('/api/login', { username: 'pat', password: 'First-password-1' })).status, 200)
  })

  test('a link starts only from a sign-in less than ten minutes old, by either method; an older one is sent back without going to Google', async () => {
    const start = (cookie) => fetch(`${t.base}/auth/google/start?link=1`, { redirect: 'manual', headers: { Cookie: cookie } })
    const sentBack = async (cookie, what) => {
      const res = await start(cookie)
      assert.equal(res.status, 302, what); assert.equal(res.headers.get('location'), '/?google=stale', what)
      assert.deepEqual(res.headers.getSetCookie(), [], `${what}: no flow was started`)
    }
    // A password sign-in (the admin's) and a Google one, each 11 minutes old.
    backdateSignIn(t, t.cookie, 11 * 60_000)
    await sentBack(t.cookie, 'a password sign-in')
    const viaGoogle = await googleFlow({ sub: 'g-st' })
    backdateSignIn(t, viaGoogle.cookie, 11 * 60_000)
    await sentBack(viaGoogle.cookie, 'a Google sign-in')
    assert.equal((await t.api('GET', '/me')).status, 200, 'both are still signed in'); assert.equal((await t.apiAs(viaGoogle.cookie, 'GET', '/me')).status, 200)
    // One that began 9 minutes ago goes to Google, as a new one does, and a cookie that is no sign-in is a plain sign-in, as before.
    const recent = (await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).cookie
    backdateSignIn(t, recent, 9 * 60_000)
    for (const cookie of [recent, 'tidal=not-a-session']) {
      const res = await start(cookie)
      assert.equal(res.status, 302); assert.ok(res.headers.get('location').startsWith(`${fake.base}/auth?`), res.headers.get('location'))
      assert.match(res.headers.getSetCookie()[0], /^tidal_g=/)
    }
    assert.equal((await t.api('GET', '/me')).body.user.hasGoogle, false, 'nothing was linked to the admin')
  })

  test('an account holds one Google account at most: a different one is not linked and the first stays, and the same one again is no harm', async () => {
    assert.equal((await googleFlow({ sub: 'g-one', email: 'one@example.com' }, { linkWith: t.cookie })).location, '/?google=linked')
    const second = await googleFlow({ sub: 'g-two', email: 'two@example.com' }, { linkWith: t.cookie })
    assert.equal(second.location, '/?google=failed'); assert.equal(second.cookie, null)
    const admin = await t.api('GET', '/me')
    assert.equal(admin.status, 200, 'still signed in'); assert.equal(admin.body.user.hasGoogle, true)
    assert.deepEqual(identities(t), [{ subject: 'g-one', userId: admin.body.user.id, email: 'one@example.com' }])
    assert.equal((await googleFlow({ sub: 'g-one' }, { linkWith: t.cookie })).location, '/?google=linked', 'the same one again is no harm')
    // The one that was refused belongs to nobody, and signs in as a new account of its own.
    const own = await googleFlow({ sub: 'g-two', email: 'two@example.com' })
    assert.equal(own.location, '/'); assert.notEqual((await t.apiAs(own.cookie, 'GET', '/me')).body.user.id, admin.body.user.id)
  })

  /* ---------- What the page is told ---------- */

  test('with Google set up, the page is told Google sign-in is on, without signing in, and only GET is answered', async () => {
    const res = await fetch(`${t.base}/api/auth-options`)
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await res.json(), { google: true })
    assert.deepEqual((await t.api('GET', '/auth-options')).body, { google: true }, 'the same when signed in')
    const post = await fetch(`${t.base}/api/auth-options`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(post.status, 405); assert.equal(post.headers.get('allow'), 'GET')
  })

  /* ---------- The flow cookie's path ---------- */

  test("the flow cookie goes only to Google's routes: a browser sends it back to the callback, which reads it, and not to the API", async () => {
    const started = await fetch(`${t.base}/auth/google/start`, { redirect: 'manual' })
    const flowCookie = started.headers.getSetCookie().find((c) => c.startsWith('tidal_g='))
    const cookiePath = flowCookie.split('; ').find((part) => part.startsWith('Path=')).slice('Path='.length)
    assert.equal(cookiePath, '/auth/google/')
    // A browser sends a cookie to a path that starts with the cookie's path, when that path ends in a slash (RFC 6265, 5.1.4).
    const sentTo = (route) => route.startsWith(cookiePath)
    assert.equal(sentTo(new URL(REDIRECT_URI).pathname), true, 'the callback, where Google sends the browser back')
    for (const route of ['/', '/api/me', '/api/state', '/auth/google']) assert.equal(sentTo(route), false, route)
    // And the callback still reads it, through the real start and callback.
    const done = await googleFlow({ sub: 'g-path', email: 'path@example.com' })
    assert.equal(done.location, '/'); assert.equal((await t.apiAs(done.cookie, 'GET', '/me')).body.user.hasGoogle, true)
    const linked = await googleFlow({ sub: 'g-path-link' }, { linkWith: t.cookie })
    assert.equal(linked.location, '/?google=linked')
  })

  /* ---------- Deleting an account that signs in with Google alone ---------- */

  test('an account with no password deletes itself only from a Google sign-in less than ten minutes old', async () => {
    const first = await googleFlow({ sub: 'g-del', email: 'dee@example.com' })   // a new account, which has no password
    const { user } = (await t.apiAs(first.cookie, 'GET', '/me')).body
    assert.equal(user.hasPassword, false)
    backdateSignIn(t, first.cookie, 11 * 60_000)
    const refused = await t.apiAs(first.cookie, 'DELETE', '/me', { confirm: user.username })
    assert.equal(refused.status, 403); assert.equal(refused.body.error, 'Sign in with Google again to delete your account.')
    assert.equal(identities(t).length, 1, 'nothing was deleted')
    const again = await googleFlow({ sub: 'g-del' })
    const done = await t.apiAs(again.cookie, 'DELETE', '/me', { confirm: user.username })
    assert.equal(done.status, 200); assert.deepEqual(done.body, { ok: true })
    assert.equal(identities(t).length, 0, 'the link went with it')
    assert.equal((await t.apiAs(first.cookie, 'GET', '/me')).status, 401, 'and every sign-in')
  })

  /* ---------- Telling the admin's phone ---------- */

  test('a new Google account sends one notification, saying it signed up with Google', async () => {
    await googleFlow({ sub: 'g-p1', email: 'sam.k@example.com', name: 'Sam K' })
    const got = await ntfy.next()
    assert.equal(got.headers.title, 'New Tidal sign-up')
    assert.equal(got.body, 'Sam K (sam.k) signed up with Google and is waiting for approval.')
    // One, not two: the next to arrive is for the next person.
    await t.signup('lee', 'Lee-password-1')
    assert.match((await ntfy.next()).body, /^lee \(lee\) signed up with a password/)
  })

  test('a known Google account signing in again, and linking Google, send no notification', async () => {
    await googleFlow({ sub: 'g-p2', email: 'kim@example.com' })
    assert.match((await ntfy.next()).body, /^kim \(kim\) signed up with Google/)
    assert.equal((await googleFlow({ sub: 'g-p2' })).location, '/', 'signs straight in')
    assert.equal((await googleFlow({ sub: 'g-p3' }, { linkWith: t.cookie })).location, '/?google=linked')
    await t.signup('lee', 'Lee-password-1')
    assert.match((await ntfy.next()).body, /^lee \(lee\) signed up/, 'the first to arrive is for the next sign-up')
  })

  test('a Google sign-in that is refused sends no notification', async () => {
    assert.equal((await googleFlow({ sub: 'g-p4' }, { tamper: 'wrong-state' })).location, '/?signin=failed')
    await t.api('PATCH', '/admin/config', { accountLimit: 1 })   // the admin fills it
    assert.equal((await googleFlow({ sub: 'g-p5', email: 'new@example.com' })).location, '/?signin=closed')
    await t.api('PATCH', '/admin/config', { accountLimit: 100 })
    await t.signup('lee', 'Lee-password-1')
    assert.match((await ntfy.next()).body, /^lee \(lee\) signed up/, 'the first to arrive is for the one that was accepted')
  })
})
