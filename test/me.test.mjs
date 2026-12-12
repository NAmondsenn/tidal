import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, PASSWORD } from './helpers.mjs'

const NOT_YOURS = "That isn't your current password."
const LOCKED = 'Too many wrong attempts. Try again in 1 min.'
const CHANGED_MEANWHILE = 'Your password was changed meanwhile. Try again.'
const SET_A_PASSWORD = 'Set a password first, so you can still sign in.'
const HOUR = 3600_000

// How many of `results` came back with each status, as { 200: 5, 429: 3 }.
const statuses = (results) => results.reduce((count, { status }) => ({ ...count, [status]: (count[status] ?? 0) + 1 }), {})

// Runs `fn` after `ms` milliseconds, and gives what it gives.
const later = (ms, fn) => new Promise((resolve) => setTimeout(resolve, ms)).then(fn)

// A password hash with four times the usual work (p = 4), the most a stored hash may ask for: checking it takes about four
// times as long as making a new one, so a request checking it is still busy while another one comes and goes.
function slowHash(password) {
  const salt = crypto.randomBytes(16)
  const key = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 4, maxmem: 64 * 1024 * 1024 })
  return ['scrypt', 16384, 8, 4, salt.toString('base64url'), key.toString('base64url')].join('$')
}

describe('your own account', () => {
  let t
  beforeEach(async () => { t = await startServer() })
  afterEach(async () => { await t.stop() })

  // Runs `work` on tidal.db straight in the file, behind the server's back, and gives what it gives.
  function inDb(work) {
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
    try {
      return work(db)
    } finally {
      db.close()
    }
  }
  const storeHash = (id, hash) => inDb((db) => db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id))
  const passwordHash = (id) => inDb((db) => db.prepare('SELECT password_hash AS hash FROM users WHERE id = ?').get(id)?.hash ?? null)
  // An account that signs in with Google alone has no password.
  const removePassword = (id) => inDb((db) => db.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(id))
  const linkGoogle = (id, subject) => inDb((db) => db.prepare(
    "INSERT INTO identities (provider, subject, user_id, email, created_at) VALUES ('google', ?, ?, NULL, 1)").run(subject, id))
  const googleLinks = (id) => inDb((db) => db.prepare("SELECT subject FROM identities WHERE provider = 'google' AND user_id = ?").all(id).map((row) => row.subject))
  // How many rows tidal.db holds for an account in the three tables that carry its data.
  const saved = (id) => inDb((db) => {
    const count = (sql) => db.prepare(sql).get(id).n
    return {
      account: count('SELECT COUNT(*) AS n FROM users WHERE id = ?'),
      state: count('SELECT COUNT(*) AS n FROM user_state WHERE user_id = ?'),
      signIns: count('SELECT COUNT(*) AS n FROM login_sessions WHERE user_id = ?'),
    }
  })

  // Signs in again as `username`, as on a second device, and gives that device's cookie.
  const signInAgain = async (username = 'sam', password = 'sam-password-1') => (await t.post('/api/login', { username, password })).cookie

  // A call from `address`, as Cloudflare passes the client's address on, signed in with `cookie` when there is one.
  async function callFrom(address, method, route, body, cookie = '') {
    const res = await fetch(`${t.base}/api${route}`, {
      method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': address, Cookie: cookie }, body: JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
  }
  const changeFrom = (address, cookie, body) => callFrom(address, 'PATCH', '/me', body, cookie)
  const loginFrom = (address, username, password) => callFrom(address, 'POST', '/login', { username, password })
  // A request to change the password, with a current password that is wrong (the number makes each one different).
  const wrongGuess = (i) => ({ currentPassword: `wrong-${i}-pass`, newPassword: 'new-password-1' })

  /* ---------- The plan's tests ---------- */

  test('changing the password needs the current one and signs out other devices', async () => {
    const sam = await t.approved('sam'); const other = (await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).cookie
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'nope-nope-1', newPassword: 'new-password-1' })).status, 403)
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })).status, 200)
    assert.equal((await t.apiAs(other, 'GET', '/me')).status, 401); assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200)
  })

  test('deleting your own account needs your username typed', async () => {
    const sam = await t.approved('sam')
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me', { confirm: 'nope' })).status, 400)
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me', { confirm: 'SAM' })).status, 200)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 401)
  })

  test('clearing all sessions needs confirming', async () => {
    assert.equal((await t.api('DELETE', '/sessions', {})).status, 400)
    assert.equal((await t.api('DELETE', '/sessions', { confirm: 'clear' })).status, 200)
  })

  test('Notes and GetFlashed act on the admin, never on other accounts', async () => {
    const sam = await t.approved('sam')
    await t.internal('/reconcile/notes', { items: [{ id: 'nb-1', name: 'Physics', updatedAt: 5 }] })
    assert.ok(t.readState().subjects.some((s) => s.name === 'Physics'))
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.length, 0)
  })

  /* ---------- Changing the profile and the password ---------- */

  test('the display name and email change with no password, and a blank email removes it', async () => {
    const sam = await t.approved('sam'), other = await signInAgain()
    const first = await t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: '  Sam K  ', email: ' sam@example.com ' })
    assert.equal(first.status, 200); assert.deepEqual([first.body.user.displayName, first.body.user.email], ['Sam K', 'sam@example.com'])
    const renamed = await t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: 'Samantha' })
    assert.deepEqual([renamed.body.user.displayName, renamed.body.user.email], ['Samantha', 'sam@example.com'], 'what is not sent is kept')
    const blank = await t.apiAs(sam.cookie, 'PATCH', '/me', { email: '' })
    assert.deepEqual([blank.body.user.displayName, blank.body.user.email], ['Samantha', null])
    const nothing = await t.apiAs(sam.cookie, 'PATCH', '/me', {})
    assert.equal(nothing.status, 200); assert.deepEqual([nothing.body.user.displayName, nothing.body.user.email], ['Samantha', null])
    assert.equal((await t.apiAs(other, 'GET', '/me')).status, 200, 'a change of profile signs nobody out')
    assert.equal(JSON.stringify(first.body).includes('scrypt'), false, 'no password hash is ever sent')
  })

  test('a bad display name or email is refused, and a good one beside it is not kept either', async () => {
    const sam = await t.approved('sam')
    for (const [what, body, error] of [
      ['a blank display name', { displayName: '  ' }, 'Use a display name of 1 to 60 characters.'],
      ['a display name that is too long', { displayName: 'x'.repeat(61) }, 'Use a display name of 1 to 60 characters.'],
      ['an email with no @', { email: 'sam.example.com' }, "That isn't a valid email address."],
      ['an email that is too long', { email: `${'x'.repeat(200)}@example.com` }, 'Use an email address of at most 200 characters.'],
      ['a good name beside a bad email', { displayName: 'Sam K', email: 'nope' }, "That isn't a valid email address."],
    ]) {
      const res = await t.apiAs(sam.cookie, 'PATCH', '/me', body)
      assert.equal(res.status, 400, what); assert.equal(res.body.error, error, what)
      const { user } = (await t.apiAs(sam.cookie, 'GET', '/me')).body
      assert.deepEqual([user.displayName, user.email], ['sam', null], `${what}: nothing was kept`)
    }
  })

  test('the name, the email and the password in one request are saved together, and the hash is a new one', async () => {
    const sam = await t.approved('sam'), other = await signInAgain()
    const before = passwordHash(sam.id)
    const res = await t.apiAs(sam.cookie, 'PATCH', '/me', {
      displayName: 'Sam K', email: 'sam@example.com', currentPassword: 'sam-password-1', newPassword: 'new-password-1',
    })
    assert.equal(res.status, 200)
    assert.deepEqual([res.body.user.displayName, res.body.user.email, res.body.user.hasPassword], ['Sam K', 'sam@example.com', true])
    assert.equal(JSON.stringify(res.body).includes('scrypt'), false)
    const after = passwordHash(sam.id)
    assert.match(after, /^scrypt\$/); assert.notEqual(after, before); assert.equal(after.includes('new-password-1'), false)
    assert.equal(saved(sam.id).signIns, 1, 'the other device is signed out, and this one is not')
    assert.equal((await t.apiAs(other, 'GET', '/me')).status, 401)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 401)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'new-password-1' })).status, 200)
  })

  test('the admin changes his own password here, and stays signed in', async () => {
    const res = await t.api('PATCH', '/me', { displayName: 'Nathaniel A', currentPassword: PASSWORD, newPassword: 'admin-new-pass-1' })
    assert.equal(res.status, 200); assert.deepEqual([res.body.user.role, res.body.user.displayName], ['admin', 'Nathaniel A'])
    assert.equal((await t.api('GET', '/state')).status, 200)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 401)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'admin-new-pass-1' })).status, 200)
  })

  /* ---------- The current password counts against the sign-in lockouts ---------- */

  test('five wrong current passwords lock the address, for signing in too, and a right one has to wait', async () => {
    const sam = await t.approved('sam')
    for (let i = 0; i < 5; i++) assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', wrongGuess(i))).status, 403, `guess ${i + 1}`)
    const locked = await t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: 'Sam K', currentPassword: 'sam-password-1', newPassword: 'new-password-1' })
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.displayName, 'sam', 'a request that has to wait keeps nothing')
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 429, 'the address is held up for signing in too')
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: 'Sam K' })).status, 200, 'only the password is held up')
    assert.equal((await loginFrom('10.0.0.9', 'sam', 'sam-password-1')).status, 200, 'from elsewhere the old password still signs in: nothing was changed')
  })

  test('guesses sent all at once are counted before any is checked', async () => {
    const sam = await t.approved('sam')
    const burst = await Promise.all(Array.from({ length: 20 }, (_, i) => t.apiAs(sam.cookie, 'PATCH', '/me', wrongGuess(i))))
    assert.deepEqual(statuses(burst), { 403: 5, 429: 15 })
    assert.ok(burst.filter((r) => r.status === 429).every((r) => r.body.error === LOCKED))
  })

  test('ten wrong current passwords lock that username from every address, sign-in included, and nine do not', async () => {
    const sam = await t.approved('sam')
    // Each from an address of its own, so that none has made more than one.
    for (let i = 0; i < 10; i++) assert.equal((await changeFrom(`10.0.1.${i}`, sam.cookie, wrongGuess(i))).status, 403, `guess ${i + 1}`)
    const locked = await changeFrom('10.0.1.99', sam.cookie, { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED)
    const signIn = await loginFrom('10.0.1.98', 'sam', 'sam-password-1')
    assert.equal(signIn.status, 429); assert.equal(signIn.body.error, LOCKED)
  })

  test('a right current password takes back only its own attempt from the address: the wrong ones before it stay', async () => {
    const sam = await t.approved('sam')
    for (let i = 0; i < 4; i++) assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', wrongGuess(i))).status, 403, `guess ${i + 1}`)
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })).status, 200)
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', wrongGuess(4))).status, 403, 'the fifth wrong one: four stayed, so the address waits now')
    const locked = await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'new-password-1', newPassword: 'another-pass-1' })
    assert.equal(locked.status, 429); assert.equal(locked.body.error, LOCKED)
  })

  test("a right current password clears that username's wrong guesses, wherever they came from", async () => {
    const sam = await t.approved('sam')
    for (let i = 0; i < 9; i++) assert.equal((await changeFrom(`10.0.2.${i}`, sam.cookie, wrongGuess(i))).status, 403, `guess ${i + 1}`)
    assert.equal((await changeFrom('10.0.2.20', sam.cookie, { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })).status, 200)
    // With the nine kept, they and the right one would make ten, and this one would have to wait.
    assert.equal((await changeFrom('10.0.2.21', sam.cookie, wrongGuess(9))).status, 403, 'checked, not held up')
  })

  /* ---------- A request that is refused changes nothing ---------- */

  test('a request that is refused changes nothing, whichever part of it is refused', async () => {
    const sam = await t.approved('sam'), other = await signInAgain()
    const good = { currentPassword: 'sam-password-1', newPassword: 'new-password-1' }
    const TOO_SHORT = 'Use a password of at least 8 characters.'
    for (const [what, body, status, error] of [
      ['a wrong current password', { displayName: 'Sam K', email: 'sam@example.com', currentPassword: 'nope-nope-1', newPassword: 'new-password-1' }, 403, NOT_YOURS],
      ['no current password', { displayName: 'Sam K', newPassword: 'new-password-1' }, 403, NOT_YOURS],
      ['a new password that is too short', { displayName: 'Sam K', currentPassword: 'sam-password-1', newPassword: 'short' }, 400, TOO_SHORT],
      ['a new password that is not text', { displayName: 'Sam K', currentPassword: 'sam-password-1', newPassword: 12345678 }, 400, TOO_SHORT],
      ['a bad email beside a good password', { ...good, displayName: 'Sam K', email: 'not-an-email' }, 400, "That isn't a valid email address."],
      ['a bad display name beside a good password', { ...good, displayName: 'x'.repeat(61) }, 400, 'Use a display name of 1 to 60 characters.'],
    ]) {
      const res = await t.apiAs(sam.cookie, 'PATCH', '/me', body)
      assert.equal(res.status, status, what); assert.equal(res.body.error, error, what)
      const { user } = (await t.apiAs(sam.cookie, 'GET', '/me')).body
      assert.deepEqual([user.displayName, user.email], ['sam', null], `${what}: the profile is as it was`)
      assert.equal((await t.apiAs(other, 'GET', '/me')).status, 200, `${what}: the other device is still signed in`)
    }
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 200, 'the password is the old one')
  })

  test('a request refused before the password is checked is not counted as a wrong guess', async () => {
    const sam = await t.approved('sam')
    for (let i = 0; i < 10; i++) {
      assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { ...wrongGuess(i), email: 'not-an-email' })).status, 400)
      assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: `wrong-${i}-pass`, newPassword: 'short' })).status, 400)
    }
    assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })).status, 200, 'not held up')
  })

  /* ---------- The password read again after the awaits ---------- */

  test('a password that is changed while the current one is being checked is refused with 409, and nothing of the request is kept', async () => {
    const sam = await t.approved('sam'), other = await signInAgain()
    // The reset is sent a moment after the change, so that the change has read the password it checks; the reset then hashes its
    // new password first, at the usual cost, so it is saved while the slow check of the old one is still going.
    storeHash(sam.id, slowHash('sam-password-1'))
    const [change, reset] = await Promise.all([
      t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: 'Sam K', currentPassword: 'sam-password-1', newPassword: 'new-password-1' }),
      later(20, () => t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})),
    ])
    assert.equal(reset.status, 200)
    assert.equal(change.status, 409); assert.equal(change.body.error, CHANGED_MEANWHILE)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'new-password-1' })).status, 401, 'the new password was not set')
    assert.equal((await t.post('/api/login', { username: 'sam', password: reset.body.temporaryPassword })).status, 200, 'the reset one stands')
    assert.equal((await t.api('GET', '/admin/accounts')).body.accounts.find((a) => a.id === sam.id).displayName, 'sam', 'nor was the name')
    assert.equal((await t.apiAs(other, 'GET', '/me')).status, 401, 'the reset signed this device out, as it does every device')
  })

  test('two changes of the password at once, from the same current one: one is made, and the other is refused', async () => {
    const sam = await t.approved('sam')
    const passwords = ['first-new-pass-1', 'second-new-pass-1']
    const results = await Promise.all(passwords.map((newPassword) => t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'sam-password-1', newPassword })))
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    assert.equal(results.find((r) => r.status === 409).body.error, CHANGED_MEANWHILE)
    const [winner, loser] = results[0].status === 200 ? passwords : passwords.toReversed()
    assert.equal((await t.post('/api/login', { username: 'sam', password: loser })).status, 401)
    assert.equal((await t.post('/api/login', { username: 'sam', password: winner })).status, 200)
  })

  /* ---------- Deleting your own account ---------- */

  test('deleting takes the account, its data and every sign-in with it, clears the cookie and frees the name', async () => {
    const sam = await t.approved('sam'), other = await signInAgain()
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
    assert.deepEqual(saved(sam.id), { account: 1, state: 1, signIns: 2 })
    const res = await fetch(`${t.base}/api/me`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json', Cookie: sam.cookie }, body: JSON.stringify({ confirm: 'Sam' }),
    })
    assert.equal(res.status, 200); assert.deepEqual(await res.json(), { ok: true })
    assert.match(res.headers.get('set-cookie'), /^tidal=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0$/)
    assert.deepEqual(saved(sam.id), { account: 0, state: 0, signIns: 0 })
    for (const cookie of [sam.cookie, other]) assert.equal((await t.apiAs(cookie, 'GET', '/me')).status, 401)
    const again = await t.approved('sam')
    assert.equal((await t.apiAs(again.cookie, 'GET', '/state')).body.subjects.length, 0, 'a new account of that name starts empty')
  })

  test('only the username confirms deleting, in any case and with spaces round it as at sign-in; anything else is refused', async () => {
    const sam = await t.approved('sam')
    for (const body of [undefined, {}, { confirm: '' }, { confirm: 'sa' }, { confirm: 'samuel' }, { confirm: 'nathaniel' }, { confirm: 5 }, { confirm: null },
      { confirm: ['sam'] }]) {
      const res = await t.apiAs(sam.cookie, 'DELETE', '/me', body)
      assert.equal(res.status, 400, JSON.stringify(body)); assert.equal(res.body.error, 'Type your username to confirm.')
    }
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200, 'still there')
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me', { confirm: ' sAm ' })).status, 200)
  })

  test("the admin account can't be deleted, whatever is typed, and keeps working", async () => {
    for (const body of [{ confirm: 'nathaniel' }, { confirm: 'NATHANIEL' }, { confirm: 'nope' }, {}]) {
      const res = await t.api('DELETE', '/me', body)
      assert.equal(res.status, 403, JSON.stringify(body)); assert.equal(res.body.error, "The admin account can't be deleted.")
    }
    assert.equal((await t.api('GET', '/state')).status, 200)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 200)
  })

  /* ---------- Removing Google sign-in ---------- */

  test('removing Google sign-in needs a password to be left, signs the other devices out, and takes that account\'s links only', async () => {
    const sam = await t.approved('sam'), kim = await t.approved('kim')
    const phone = await signInAgain()
    linkGoogle(sam.id, 'g-sam'); linkGoogle(kim.id, 'g-kim')
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.hasGoogle, true)
    removePassword(sam.id)   // sam signs in with Google alone
    const refused = await t.apiAs(sam.cookie, 'DELETE', '/me/google')
    assert.equal(refused.status, 400); assert.equal(refused.body.error, SET_A_PASSWORD)
    assert.deepEqual(googleLinks(sam.id), ['g-sam'], 'the link stays')
    assert.equal((await t.apiAs(phone, 'GET', '/me')).status, 200, 'a refusal signs nobody out')
    // A Google-only account sets its first password without a current one (which signs its other devices out), and then Google can go.
    const first = await t.apiAs(sam.cookie, 'PATCH', '/me', { newPassword: 'first-password-1' })
    assert.equal(first.status, 200); assert.equal(first.body.user.hasPassword, true)
    assert.equal((await t.apiAs(phone, 'GET', '/me')).status, 401)
    const tablet = await signInAgain('sam', 'first-password-1')
    assert.ok(tablet, 'the first password signs in')
    const done = await t.apiAs(sam.cookie, 'DELETE', '/me/google')
    assert.equal(done.status, 200); assert.deepEqual([done.body.user.username, done.body.user.hasGoogle, done.body.user.hasPassword], ['sam', false, true])
    assert.equal((await t.apiAs(tablet, 'GET', '/me')).status, 401, 'the other device is signed out')
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200, 'the device that asked is not')
    assert.deepEqual(googleLinks(sam.id), []); assert.deepEqual(googleLinks(kim.id), ['g-kim'], "someone else's link is not touched")
    assert.equal((await t.apiAs(kim.cookie, 'GET', '/me')).status, 200, "nor is anyone else's sign-in")
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me/google')).status, 200, 'with none to remove it is no fault')
  })

  /* ---------- Who can reach these routes ---------- */

  test('a visitor who is not signed in is turned away from every one of them', async () => {
    for (const [method, route, body] of [['PATCH', '/me', { displayName: 'Sneaky' }], ['DELETE', '/me', { confirm: 'sam' }], ['DELETE', '/me/google']]) {
      const res = await t.apiAs('', method, route, body)
      assert.equal(res.status, 401, `${method} ${route}`); assert.equal(res.body.error, 'Sign in first.')
    }
  })

  test('a waiting account can change its profile, take Google off and delete itself, as it can read /me', async () => {
    const alex = await t.signup('alex', 'alex-password-1')
    linkGoogle(alex.body.user.id, 'g-alex')
    const renamed = await t.apiAs(alex.cookie, 'PATCH', '/me', { displayName: 'New Name' })
    assert.equal(renamed.status, 200); assert.deepEqual([renamed.body.user.displayName, renamed.body.user.status], ['New Name', 'pending'])
    const off = await t.apiAs(alex.cookie, 'DELETE', '/me/google')
    assert.equal(off.status, 200); assert.equal(off.body.user.hasGoogle, false)
    assert.equal((await t.apiAs(alex.cookie, 'DELETE', '/me', { confirm: 'alex' })).status, 200)
    assert.deepEqual((await t.api('GET', '/admin/accounts')).body.accounts.map((a) => a.username), ['nathaniel'])
  })

  test('a declined account is refused on each of them, as the study routes refuse it, and nothing changes; the admin can still delete it', async () => {
    const kim = await t.signup('kim', 'kim-password-1'), id = kim.body.user.id
    const other = await signInAgain('kim', 'kim-password-1')
    linkGoogle(id, 'g-kim')
    await t.api('POST', `/admin/accounts/${id}/decline`, {})
    const hash = passwordHash(id), before = saved(id)
    const studyRoutes = await t.apiAs(kim.cookie, 'GET', '/state')
    assert.equal(studyRoutes.status, 403); assert.deepEqual(studyRoutes.body, { error: 'This account was not approved.', status: 'declined' })
    for (const [method, route, body] of [
      ['PATCH', '/me', { displayName: 'New Name', email: 'kim@example.com', currentPassword: 'kim-password-1', newPassword: 'new-password-1' }],
      ['DELETE', '/me', { confirm: 'kim' }],
      ['DELETE', '/me/google'],
    ]) {
      const res = await t.apiAs(kim.cookie, method, route, body)
      assert.equal(res.status, 403, `${method} ${route}`); assert.deepEqual(res.body, studyRoutes.body, `${method} ${route}`)
    }
    const { user } = (await t.apiAs(kim.cookie, 'GET', '/me')).body
    assert.deepEqual([user.displayName, user.email, user.status, user.hasGoogle], ['kim', null, 'declined', true])
    assert.equal(passwordHash(id), hash, 'the password is as it was'); assert.deepEqual(googleLinks(id), ['g-kim'])
    assert.deepEqual(saved(id), before, 'the account and its sign-ins are all there')
    assert.equal((await t.apiAs(other, 'GET', '/me')).status, 200, 'no other sign-in was ended')
    assert.equal((await t.api('DELETE', `/admin/accounts/${id}`)).status, 200)
    assert.deepEqual(saved(id), { account: 0, state: 0, signIns: 0 })
  })

  /* ---------- Clearing all sessions ---------- */

  test('a clear that is not confirmed leaves every session, and only "clear" itself confirms', async () => {
    const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
    await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 3 * HOUR, durationMins: 30 })
    for (const body of [undefined, {}, { confirm: '' }, { confirm: 'CLEAR' }, { confirm: 'yes' }, { confirm: true }, { confirm: ['clear'] }]) {
      const res = await t.api('DELETE', '/sessions', body)
      assert.equal(res.status, 400, JSON.stringify(body)); assert.equal(res.body.error, 'Confirm clearing all sessions.')
    }
    assert.equal((await t.api('GET', '/state')).body.sessions.length, 1, 'nothing was cleared')
    const cleared = await t.api('DELETE', '/sessions', { confirm: 'clear' })
    assert.equal(cleared.status, 200); assert.deepEqual(cleared.body.sessions, []); assert.equal(cleared.body.subjects.length, 1, 'the subjects are kept')
  })
})
