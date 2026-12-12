import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, PASSWORD } from './helpers.mjs'

const LOCKED = 'Too many wrong attempts. Try again in 1 min.'
const TOO_MANY_SIGN_UPS = 'Too many sign-ups from here. Try again later.'
const CLOSED = 'Sign-ups are closed for now.'
// However it fails, a sign-in answers no sooner than this after it came in.
const FAILED_SIGN_IN_MS = 500

// How many of `results` came back with each status, as { 200: 5, 429: 3 }.
const statuses = (results) => results.reduce((count, { status }) => ({ ...count, [status]: (count[status] ?? 0) + 1 }), {})

// Takes an account's password away, straight in the file: an account that signs in with Google alone has none.
function removePassword(t, id) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    db.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(id)
  } finally {
    db.close()
  }
}

describe('limits at sign-in and sign-up', () => {
  let t
  beforeEach(async () => { t = await startServer() })
  afterEach(async () => { await t.stop() })

  // A POST with no sign-in cookie from `address`, as Cloudflare passes the client's address on. Returns { status, body, cookie }.
  async function postFrom(address, route, body) {
    const res = await fetch(`${t.base}${route}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': address }, body: JSON.stringify(body),
    })
    return { status: res.status, body: await res.json(), cookie: res.headers.getSetCookie().find((c) => c.startsWith('tidal=')) ?? null }
  }
  const loginFrom = (address, username, password) => postFrom(address, '/api/login', { username, password })
  const signupFrom = (address, username) => postFrom(address, '/api/signup', { username, password: 'password-123' })
  // Nine wrong passwords for `username` at once, three from each of three addresses: fewer than any one address may make.
  const nineWrong = (username, prefix) => Promise.all(Array.from({ length: 9 }, (_, i) => loginFrom(`${prefix}.${i % 3}`, username, `wrong-${i}-pass`)))

  /* ---------- The plan's tests ---------- */

  // From one address, the address's own lockout (from the fifth) answers before the username's (from the tenth).
  test('five wrong passwords lock that username', async () => {
    for (let i = 0; i < 5; i++) await t.post('/api/login', { username: 'nathaniel', password: `wrong-${i}-pass` })
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 429)
  })

  test('sign-ups are limited per address', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await t.signup(`user${i}x`, 'password-123')).status, 200)
    assert.equal((await t.signup('user5x', 'password-123')).status, 429)
  })

  test('the account limit closes sign-ups', async () => {
    await t.api('PATCH', '/admin/config', { accountLimit: 2 })
    assert.equal((await t.signup('first', 'password-123')).status, 200)
    const closed = await t.signup('second', 'password-123')
    assert.equal(closed.status, 403); assert.equal(closed.body.error, 'Sign-ups are closed for now.')
  })

  test('weak passwords and bad usernames are refused', async () => {
    assert.equal((await t.signup('okname', 'short')).body.error, 'Use a password of at least 8 characters.')
    assert.equal((await t.signup('a', 'password-123')).status, 400)
  })

  /* ---------- Signing in ---------- */

  test('ten wrong passwords lock that username from every address, and nine do not', async () => {
    assert.deepEqual(statuses(await nineWrong('nathaniel', '10.0.1')), { 401: 9 })
    assert.equal((await loginFrom('10.0.1.9', 'NATHANIEL ', 'wrong-9-pass')).status, 401, 'the tenth is still checked, whatever its case')
    const locked = await loginFrom('10.0.2.1', ' Nathaniel', PASSWORD)
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED); assert.equal(locked.cookie, null)
    assert.equal((await loginFrom('10.0.2.2', 'nobody-else', 'wrong-pass-1')).status, 401, 'another username is not held up')
  })

  test("a right password clears that username's wrong guesses, wherever they came from", async () => {
    assert.deepEqual(statuses(await nineWrong('nathaniel', '10.0.1')), { 401: 9 })
    assert.equal((await loginFrom('10.0.1.9', 'nathaniel', PASSWORD)).status, 200)
    assert.deepEqual(statuses(await nineWrong('nathaniel', '10.0.2')), { 401: 9 }, 'the nine before are forgotten')
    assert.equal((await loginFrom('10.0.2.9', 'nathaniel', PASSWORD)).status, 200)
  })

  test('signing in again and again from one address never locks it, even with wrong guesses from there too', async () => {
    for (let i = 0; i < 4; i++) assert.equal((await t.post('/api/login', { username: 'nathaniel', password: `wrong-${i}-pass` })).status, 401)
    for (let i = 0; i < 8; i++) assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 200, `sign-in ${i + 1}`)
  })

  test("a right password never clears the address's wrong guesses from before it: one more makes five, and the address waits", async () => {
    for (let i = 0; i < 4; i++) assert.equal((await t.post('/api/login', { username: 'nathaniel', password: `wrong-${i}-pass` })).status, 401)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 200)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'wrong-4-pass' })).status, 401)
    const locked = await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED); assert.equal(locked.cookie, null)
  })

  test('guesses sent all at once are counted before any is checked, by address and by username', async () => {
    const fromOne = await Promise.all(Array.from({ length: 20 }, (_, i) => t.post('/api/login', { username: `guess-${i}`, password: 'wrong-pass-1' })))
    assert.deepEqual(statuses(fromOne), { 401: 5, 429: 15 })
    // A username that has no account is locked just the same, so a lock says nothing about which usernames exist.
    const atOne = await Promise.all(Array.from({ length: 20 }, (_, i) => loginFrom(`10.0.3.${i}`, 'nobody-here', `wrong-${i}-pass`)))
    assert.deepEqual(statuses(atOne), { 401: 10, 429: 10 })
  })

  test('an IPv6 address shares its lockout with its /64 and no further, and an IPv4-mapped address with that IPv4 address', async () => {
    // One wrong password from each of five addresses in one /64 locks all of it.
    const fromOneBlock = await Promise.all(Array.from({ length: 5 }, (_, i) => loginFrom(`2001:db8:a:b::${i + 1}`, 'nathaniel', `wrong-${i}-pass`)))
    assert.deepEqual(statuses(fromOneBlock), { 401: 5 })
    const locked = await loginFrom('2001:db8:a:b:ffff::9', 'nathaniel', PASSWORD)
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED)
    assert.equal((await loginFrom('2001:db8:a:c::1', 'nathaniel', PASSWORD)).status, 200, 'the next /64 is not held up')
    // Five from the mapped form lock the IPv4 form.
    const mapped = await Promise.all(Array.from({ length: 5 }, (_, i) => loginFrom('::ffff:198.51.100.7', 'nobody-here', `wrong-${i}-pass`)))
    assert.deepEqual(statuses(mapped), { 401: 5 })
    const sameAddress = await loginFrom('198.51.100.7', 'nathaniel', PASSWORD)
    assert.equal(sameAddress.status, 429); assert.equal(sameAddress.body.error, LOCKED)
  })

  test('a password reset lets that person sign in at once, even with their username locked', async () => {
    const sam = await t.approved('sam')
    assert.deepEqual(statuses(await Promise.all(Array.from({ length: 10 }, (_, i) => loginFrom(`10.0.4.${i}`, 'sam', `wrong-${i}-pass`)))), { 401: 10 })
    assert.equal((await loginFrom('10.0.4.99', 'sam', 'sam-password-1')).status, 429, 'locked, even with the right password')
    const { temporaryPassword } = (await t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})).body
    const signedIn = await loginFrom('10.0.4.99', 'sam', temporaryPassword)
    assert.equal(signedIn.status, 200); assert.ok(signedIn.cookie)
  })

  test('every failed sign-in answers no sooner than 500 ms after it came in, whatever went wrong', async () => {
    const kim = await t.signup('kim', 'kim-password-1')
    removePassword(t, kim.body.user.id)
    const alex = await t.signup('alex', 'alex-password-1')
    await t.api('POST', `/admin/accounts/${alex.body.user.id}/decline`, {})
    const attempts = [
      ['a wrong password', 'nathaniel', 'wrong-password', 401],
      ['an unknown username', 'nobody-here', 'wrong-password', 401],
      ['a username that is not allowed', 'a', 'wrong-password', 401],
      ['an account with no password', 'kim', 'kim-password-1', 401],
      ['a declined account', 'alex', 'alex-password-1', 403],
    ]
    await Promise.all(attempts.map(async ([what, username, password, status], i) => {
      const started = performance.now()
      const res = await loginFrom(`10.0.5.${i}`, username, password)
      const took = performance.now() - started
      assert.ok(took >= FAILED_SIGN_IN_MS, `${what} answered after ${took} ms`)
      assert.equal(res.status, status, what); assert.equal(res.cookie, null, what)
      assert.equal(res.body.error, status === 401 ? 'Wrong username or password.' : 'This account was not approved.', what)
    }))
  })

  /* ---------- Signing up ---------- */

  test('only sign-ups that are made count towards the five: a refused one does not use one up', async () => {
    assert.equal((await t.signup('taken', 'password-123')).status, 200)
    for (const [what, username, password, extra, status] of [
      ['a short password', 'okname', 'short', {}, 400], ['a username that is not allowed', 'a', 'password-123', {}, 400],
      ['a taken username', 'TAKEN', 'password-123', {}, 409], ['a display name that is too long', 'okname', 'password-123', { displayName: 'x'.repeat(61) }, 400],
    ]) assert.equal((await t.signup(username, password, extra)).status, status, what)
    const notJson = await fetch(`${t.base}/api/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })
    assert.equal(notJson.status, 400); await notJson.json()
    await t.api('PATCH', '/admin/config', { accountLimit: 2 })
    assert.equal((await t.signup('okname', 'password-123')).status, 403, 'closed')
    await t.api('PATCH', '/admin/config', { accountLimit: 100 })
    for (let i = 0; i < 4; i++) assert.equal((await t.signup(`more${i}`, 'password-123')).status, 200, `sign-up ${i + 2}`)
    const refused = await t.signup('onemore', 'password-123')
    assert.equal(refused.status, 429); assert.equal(refused.body.error, TOO_MANY_SIGN_UPS); assert.equal(refused.cookie, null)
  })

  test('sign-ups sent all at once go past neither five from one address nor the account limit', async () => {
    assert.deepEqual(statuses(await Promise.all(Array.from({ length: 8 }, (_, i) => signupFrom('10.0.6.1', `burst${i}`)))), { 200: 5, 429: 3 })
    await t.api('PATCH', '/admin/config', { accountLimit: 8 })   // the admin and five others: two places left
    const crowd = await Promise.all(Array.from({ length: 6 }, (_, i) => signupFrom(`10.0.7.${i}`, `crowd${i}`)))
    assert.deepEqual(statuses(crowd), { 200: 2, 403: 4 })
    assert.ok(crowd.filter((r) => r.status === 403).every((r) => r.body.error === CLOSED && r.cookie === null))
    assert.equal((await t.api('GET', '/admin/accounts')).body.accounts.length, 8)
  })

  test('a sign-up refused after its hash, because another took the name first, gives its go back', async () => {
    assert.deepEqual(statuses(await Promise.all(Array.from({ length: 3 }, () => signupFrom('10.0.8.1', 'twin')))), { 200: 1, 409: 2 })
    for (let i = 0; i < 4; i++) assert.equal((await signupFrom('10.0.8.1', `single${i}`)).status, 200, `sign-up ${i + 2}`)
    assert.equal((await signupFrom('10.0.8.1', 'single4')).status, 429)
  })

  /* ---------- Both ---------- */

  test('sign-up and sign-in take JSON only, so a form posted from another site signs nobody up or in', async () => {
    const forms = [
      ['/api/signup', 'application/x-www-form-urlencoded', 'username=sam&password=sam-password-1'],
      ['/api/signup', 'text/plain', JSON.stringify({ username: 'sam', password: 'sam-password-1' })],
      ['/api/login', 'application/x-www-form-urlencoded', `username=nathaniel&password=${PASSWORD}`],
      ['/api/login', 'text/plain', JSON.stringify({ username: 'nathaniel', password: PASSWORD })],
    ]
    for (const [route, type, body] of forms) {
      const res = await fetch(`${t.base}${route}`, { method: 'POST', headers: { 'Content-Type': type }, body })
      assert.equal(res.status, 415, `${route} ${type}`); assert.equal((await res.json()).error, 'Send JSON.')
      assert.deepEqual(res.headers.getSetCookie(), [], `${route} ${type}`)
    }
    assert.deepEqual((await t.api('GET', '/admin/accounts')).body.accounts.map((a) => a.username), ['nathaniel'], 'no account was made')
  })
})
