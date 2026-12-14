import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, PASSWORD } from './helpers.mjs'
import { checkPassword } from '../server/passwords.mjs'

const ADMIN_ONLY = 'Only the admin can do that.'
const HOUR = 3600_000

// What tidal.db holds for one account, read straight from the file: how many rows it has in the three tables that carry
// its data, and its password hash.
function saved(t, id) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
  try {
    const count = (sql) => db.prepare(sql).get(id).n
    return {
      account: count('SELECT COUNT(*) AS n FROM users WHERE id = ?'),
      state: count('SELECT COUNT(*) AS n FROM user_state WHERE user_id = ?'),
      signIns: count('SELECT COUNT(*) AS n FROM login_sessions WHERE user_id = ?'),
      passwordHash: db.prepare('SELECT password_hash AS hash FROM users WHERE id = ?').get(id)?.hash ?? null,
    }
  } finally {
    db.close()
  }
}

// Rewrites an account's saved state straight in the file, behind the server's back: what the server then shows is either what
// it kept in memory or what it read again.
function rewriteSavedState(t, id, change) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    const state = JSON.parse(db.prepare('SELECT json FROM user_state WHERE user_id = ?').get(id).json)
    change(state)
    db.prepare('UPDATE user_state SET json = ? WHERE user_id = ?').run(JSON.stringify(state), id)
  } finally {
    db.close()
  }
}

// A password hash with four times the usual work (p = 4), the most a stored hash may ask for: checking it takes about four
// times as long as making a new one, so a sign-in checking it is still busy while other requests come and go.
function slowHash(password) {
  const salt = crypto.randomBytes(16)
  const key = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 4, maxmem: 64 * 1024 * 1024 })
  return ['scrypt', 16384, 8, 4, salt.toString('base64url'), key.toString('base64url')].join('$')
}

// Stores a password hash for an account straight in the file.
function storeHash(t, id, hash) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id)
  } finally {
    db.close()
  }
}

// Runs `fn` after `ms` milliseconds, and gives what it gives.
const later = (ms, fn) => new Promise((resolve) => setTimeout(resolve, ms)).then(fn)

describe('the admin API', () => {
  let t
  beforeEach(async () => { t = await startServer() })
  afterEach(async () => { await t.stop() })

  /* ---------- Approving and declining ---------- */

  test('approval takes effect on the very next request with the same cookie', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 403)
    const approval = await t.api('POST', `/admin/accounts/${sam.body.user.id}/approve`, {})
    assert.equal(approval.status, 200); assert.equal(approval.body.account.status, 'approved'); assert.ok(approval.body.account.approvedAt > 0)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 200)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.status, 'approved')
  })

  test("approving makes the account's empty state if it has none, and approving again keeps what it has", async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    assert.equal(saved(t, sam.body.user.id).state, 0, 'nothing is saved for an account that is waiting')
    await t.api('POST', `/admin/accounts/${sam.body.user.id}/approve`, {})
    assert.equal(saved(t, sam.body.user.id).state, 1)
    const empty = (await t.apiAs(sam.cookie, 'GET', '/state')).body
    assert.deepEqual([empty.subjects.length, empty.sessions.length, empty.exams.length, empty.rev], [0, 0, 0, 0])
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
    await t.api('POST', `/admin/accounts/${sam.body.user.id}/approve`, {})
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.length, 1, 'approving twice does not start the state again')
    // An account declined while it waited has no state either, and gets its empty one when it is approved later.
    const alex = await t.signup('alex', 'Alex-password-1')
    await t.api('POST', `/admin/accounts/${alex.body.user.id}/decline`, {})
    assert.equal(saved(t, alex.body.user.id).state, 0)
    await t.api('POST', `/admin/accounts/${alex.body.user.id}/approve`, {})
    assert.equal((await t.apiAs(alex.cookie, 'GET', '/state')).body.subjects.length, 0)
  })

  test("accounts never see each other's data", async () => {
    const sam = await t.approved('sam')
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Sam only' })
    assert.equal((await t.api('GET', '/state')).body.subjects.some((s) => s.name === 'Sam only'), false)
    await t.api('POST', '/subjects', { name: 'Admin only' })
    assert.deepEqual((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.map((s) => s.name), ['Sam only'])
  })

  test('a declined account cannot sign in and its username stays taken', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    const declined = await t.api('POST', `/admin/accounts/${sam.body.user.id}/decline`, {})
    assert.equal(declined.status, 200); assert.equal(declined.body.account.status, 'declined'); assert.equal(declined.body.account.approvedAt, null)
    const login = await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })
    assert.equal(login.status, 403); assert.equal(login.body.error, 'This account was not approved.'); assert.equal(login.body.status, 'declined')
    assert.equal(login.cookie, null, 'no sign-in cookie')
    assert.equal((await t.signup('SAM', 'Another-pass-1')).status, 409)
  })

  test("a declined account's session is refused on the very next request, and approving it again gives its data back", async () => {
    const sam = await t.approved('sam')
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
    await t.api('POST', `/admin/accounts/${sam.id}/decline`, {})
    for (const [method, route, body] of [['GET', '/state'], ['POST', '/subjects', { name: 'More' }], ['PATCH', '/settings', { appearance: 'dark' }]]) {
      const res = await t.apiAs(sam.cookie, method, route, body)
      assert.equal(res.status, 403, route); assert.equal(res.body.status, 'declined', route); assert.equal(res.body.error, 'This account was not approved.', route)
    }
    const me = await t.apiAs(sam.cookie, 'GET', '/me')
    assert.equal(me.status, 200); assert.equal(me.body.user.status, 'declined')
    // A waiting account that is declined while signed in is refused in the same way.
    const alex = await t.signup('alex', 'Alex-password-1')
    await t.api('POST', `/admin/accounts/${alex.body.user.id}/decline`, {})
    const refused = await t.apiAs(alex.cookie, 'GET', '/state')
    assert.equal(refused.status, 403); assert.equal(refused.body.status, 'declined')
    await t.api('POST', `/admin/accounts/${sam.id}/approve`, {})
    assert.deepEqual((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.map((s) => s.name), ['Maths'])
  })

  test("declining lets go of the account's data in memory, so approving it again gets what is saved", async () => {
    const sam = await t.approved('sam')
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
    await t.api('POST', `/admin/accounts/${sam.id}/decline`, {})
    rewriteSavedState(t, sam.id, (s) => { s.subjects[0].name = 'Physics' })
    await t.api('POST', `/admin/accounts/${sam.id}/approve`, {})
    assert.deepEqual((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.map((s) => s.name), ['Physics'], 'read again, not kept from before')
  })

  test('a waiting account is refused on a write route too, and nothing it sends is kept', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    const write = await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Sneaky' })
    assert.equal(write.status, 403); assert.equal(write.body.status, 'pending'); assert.equal(write.body.error, 'Waiting for approval.')
    assert.equal((await t.api('GET', '/state')).body.subjects.length, 0)
    await t.api('POST', `/admin/accounts/${sam.body.user.id}/approve`, {})
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.length, 0)
  })

  test('the status comes from the route alone: a body cannot choose it, and no other word is a route', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    const id = sam.body.user.id
    assert.equal((await t.api('POST', `/admin/accounts/${id}/approve`, { status: 'declined' })).body.account.status, 'approved')
    for (const word of ['promote', 'pending', 'status']) assert.equal((await t.api('POST', `/admin/accounts/${id}/${word}`, { status: 'approved' })).status, 404, word)
    assert.equal((await t.api('PATCH', `/admin/accounts/${id}`, { status: 'declined' })).status, 404)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.status, 'approved')
  })

  /* ---------- The admin account, and who can reach any of this ---------- */

  test("the admin account can't be approved, declined or deleted, and keeps working", async () => {
    const admin = (await t.api('GET', '/me')).body.user
    for (const action of ['approve', 'decline']) {
      const res = await t.api('POST', `/admin/accounts/${admin.id}/${action}`, {})
      assert.equal(res.status, 403, action); assert.equal(res.body.error, "The admin account can't be changed.", action)
    }
    const deleted = await t.api('DELETE', `/admin/accounts/${admin.id}`)
    assert.equal(deleted.status, 403); assert.equal(deleted.body.error, "The admin account can't be deleted.")
    assert.equal((await t.api('GET', '/state')).status, 200)
    assert.equal((await t.api('GET', '/me')).body.user.status, 'approved')
    assert.equal(saved(t, admin.id).state, 1)
  })

  test("the admin's own password can't be reset here, and his sign-in still works afterwards", async () => {
    const admin = (await t.api('GET', '/me')).body.user
    const hashBefore = saved(t, admin.id).passwordHash
    const res = await t.api('POST', `/admin/accounts/${admin.id}/reset-password`, {})
    assert.equal(res.status, 403); assert.equal(res.body.error, "The admin account can't be changed."); assert.equal(res.body.temporaryPassword, undefined)
    assert.equal((await t.api('GET', '/me')).status, 200, 'his session is not ended')
    assert.equal((await t.api('GET', '/state')).status, 200)
    assert.equal(saved(t, admin.id).passwordHash, hashBefore, 'and his password is not changed')
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 200, 'the password he had still signs in')
  })

  test('only the admin reaches the admin routes: a signed-in account of any status is refused, and so is a signed-out visitor', async () => {
    const sam = await t.approved('sam')
    const alex = await t.signup('alex', 'Alex-password-1')
    const kim = await t.signup('kim', 'Kim-password-1')
    await t.api('POST', `/admin/accounts/${kim.body.user.id}/decline`, {})
    const routes = [
      ['GET', '/admin/accounts'], ['POST', `/admin/accounts/${sam.id}/approve`, {}], ['POST', `/admin/accounts/${sam.id}/decline`, {}],
      ['POST', `/admin/accounts/${alex.body.user.id}/approve`, {}], ['POST', `/admin/accounts/${sam.id}/reset-password`, {}],
      ['DELETE', `/admin/accounts/${sam.id}`], ['GET', '/admin/config'], ['PATCH', '/admin/config', { accountLimit: 5, adminHandAddedCount: false }],
    ]
    for (const [who, cookie] of [['an approved account', sam.cookie], ['a waiting account', alex.cookie], ['a declined account', kim.cookie]]) {
      for (const [method, route, body] of routes) {
        const res = await t.apiAs(cookie, method, route, body)
        assert.equal(res.status, 403, `${who}: ${method} ${route}`); assert.equal(res.body.error, ADMIN_ONLY, `${who}: ${method} ${route}`)
      }
    }
    for (const [method, route, body] of routes) {
      const res = await t.apiAs('', method, route, body)
      assert.equal(res.status, 401, `signed out: ${method} ${route}`); assert.equal(res.body.error, 'Sign in first.')
    }
    // None of it did anything.
    const { accounts, accountLimit } = (await t.api('GET', '/admin/accounts')).body
    assert.deepEqual(accounts.map((a) => [a.username, a.status]), [['nathaniel', 'approved'], ['kim', 'declined'], ['alex', 'pending'], ['sam', 'approved']])
    assert.equal(accountLimit, 100)
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 200, 'sam is still signed in')
    assert.equal((await t.api('GET', '/admin/config')).body.adminHandAddedCount, true)
  })

  test('the admin routes that change things take JSON only, so a form posted from another site does nothing', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    const res = await fetch(`${t.base}/api/admin/accounts/${sam.body.user.id}/approve`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: t.cookie }, body: 'x=1',
    })
    assert.equal(res.status, 415); await res.json()
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 403, 'still waiting')
  })

  test('an account that does not exist is a 404 for every action, and an id that is not one is not a route', async () => {
    const ghost = `/admin/accounts/${crypto.randomUUID()}`
    for (const [method, route] of [['POST', `${ghost}/approve`], ['POST', `${ghost}/decline`], ['POST', `${ghost}/reset-password`], ['DELETE', ghost]]) {
      const res = await t.api(method, route, method === 'POST' ? {} : undefined)
      assert.equal(res.status, 404, route); assert.equal(res.body.error, 'Account not found.', route)
    }
    const odd = await t.api('POST', '/admin/accounts/not%20an%20id/approve', {})
    assert.equal(odd.status, 404); assert.equal(odd.body.error, 'Not found.')
  })

  /* ---------- Resetting passwords ---------- */

  test('a reset gives a temporary password and signs them out', async () => {
    const sam = await t.approved('sam')
    const otherDevice = (await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })).cookie
    const { temporaryPassword } = (await t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})).body
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 401)
    assert.equal((await t.apiAs(otherDevice, 'GET', '/me')).status, 401, 'every device, not just one')
    assert.equal((await t.api('GET', '/me')).status, 200, "the admin's own sign-in is not touched")
    assert.equal((await t.post('/api/login', { username: 'sam', password: temporaryPassword })).status, 200)
  })

  test('the temporary password is 16 characters and new each time, only the latest signs in, and it is kept only as a hash', async () => {
    const sam = await t.approved('sam')
    const reset = async () => (await t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})).body.temporaryPassword
    const first = await reset(), second = await reset()
    for (const temporary of [first, second]) {
      assert.match(temporary, /^[A-Za-z0-9_.!*-]{16}$/); assert.equal(checkPassword(temporary), null, 'it passes the rule for new passwords')
    }
    assert.notEqual(first, second)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })).status, 401, 'the old password is gone')
    assert.equal((await t.post('/api/login', { username: 'sam', password: first })).status, 401, 'and so is the earlier temporary one')
    assert.equal((await t.post('/api/login', { username: 'sam', password: second })).status, 200)
    const { passwordHash } = saved(t, sam.id)
    assert.match(passwordHash, /^scrypt\$/); assert.equal(passwordHash.includes(second), false)
    assert.equal(JSON.stringify((await t.api('GET', '/admin/accounts')).body).includes(second), false, 'shown in that one reply only')
  })

  test('a reset, decline or delete that lands while a sign-in is still checking the password ends that sign-in, with no session left', async () => {
    for (const [what, act, status] of [
      // The reset hashes the new password first, at the usual cost, so it is saved while the slow check is still going.
      ['reset', (id) => t.api('POST', `/admin/accounts/${id}/reset-password`, {}), 401],
      // These take no hashing, so they are sent a moment after the sign-in has read the account.
      ['declined', (id) => later(20, () => t.api('POST', `/admin/accounts/${id}/decline`, {})), 403],
      ['deleted', (id) => later(20, () => t.api('DELETE', `/admin/accounts/${id}`)), 401],
    ]) {
      const sam = await t.approved(`sam-${what}`)
      await t.apiAs(sam.cookie, 'POST', '/logout', {})
      storeHash(t, sam.id, slowHash('Sam-password-1'))
      const [signIn, done] = await Promise.all([t.post('/api/login', { username: `sam-${what}`, password: 'Sam-password-1' }), act(sam.id)])
      assert.equal(done.status, 200, what)
      assert.equal(signIn.status, status, what); assert.equal(signIn.cookie, null, what)
      assert.equal(signIn.body.error, status === 401 ? 'Wrong username or password.' : 'This account was not approved.', what)
      assert.equal(saved(t, sam.id).signIns, 0, `${what}: no session outlives it`)
    }
  })

  /* ---------- Deleting ---------- */

  test('deleting removes the account; the admin cannot be deleted; others get 403', async () => {
    const sam = await t.approved('sam')
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/admin/accounts')).status, 403)
    await t.api('DELETE', `/admin/accounts/${sam.id}`)
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })).status, 401)
    const admin = (await t.api('GET', '/me')).body.user
    assert.equal((await t.api('DELETE', `/admin/accounts/${admin.id}`)).status, 403)
  })

  test("deleting takes the account's data and sign-ins with it, and frees its username", async () => {
    const sam = await t.approved('sam')
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
    const before = saved(t, sam.id)
    assert.deepEqual([before.account, before.state, before.signIns], [1, 1, 1])
    const deleted = await t.api('DELETE', `/admin/accounts/${sam.id}`)
    assert.equal(deleted.status, 200); assert.deepEqual(deleted.body, { ok: true })
    const after = saved(t, sam.id)
    assert.deepEqual([after.account, after.state, after.signIns, after.passwordHash], [0, 0, 0, null])
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 401)
    const again = await t.approved('sam')
    assert.equal((await t.apiAs(again.cookie, 'GET', '/state')).body.subjects.length, 0, 'a new account of that name starts empty')
  })

  /* ---------- The list ---------- */

  test('the list has every account with its study time in seconds, the admin first and then the newest, and the account limit', async () => {
    const sam = await t.approved('sam')
    await t.signup('alex', 'Alex-password-1')
    const { subjects } = (await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })).body
    for (const [startTime, durationMins] of [[Date.now() - 3 * HOUR, 30], [Date.now() - 2 * HOUR, 15]]) {
      assert.equal((await t.apiAs(sam.cookie, 'POST', '/sessions', { subjectId: subjects[0].id, startTime, durationMins })).status, 200)
    }
    const { accounts, accountLimit } = (await t.api('GET', '/admin/accounts')).body
    assert.equal(accountLimit, 100)
    assert.deepEqual(accounts.map((a) => [a.username, a.role, a.status, a.totalSecs]),
      [['nathaniel', 'admin', 'approved', 0], ['alex', 'user', 'pending', 0], ['sam', 'user', 'approved', 45 * 60]])
    const row = accounts[2]
    assert.deepEqual([row.id, row.displayName, row.hasPassword, row.hasGoogle], [sam.id, 'sam', true, false])
    assert.ok(row.createdAt > 0 && row.approvedAt >= row.createdAt && row.lastSeenAt > 0)
    assert.equal(JSON.stringify(accounts).includes('scrypt'), false, 'no password hash is ever sent')
    // A declined account keeps its data, and its time still shows.
    await t.api('POST', `/admin/accounts/${sam.id}/decline`, {})
    const declined = (await t.api('GET', '/admin/accounts')).body.accounts.find((a) => a.id === sam.id)
    assert.deepEqual([declined.status, declined.totalSecs], ['declined', 45 * 60])
  })

  /* ---------- The settings ---------- */

  test('the config starts at its defaults, takes either setting on its own, and keeps them over a restart', async () => {
    assert.deepEqual((await t.api('GET', '/admin/config')).body, { accountLimit: 100, adminHandAddedCount: true })
    assert.deepEqual((await t.api('PATCH', '/admin/config', { accountLimit: 50 })).body, { accountLimit: 50, adminHandAddedCount: true })
    assert.deepEqual((await t.api('PATCH', '/admin/config', { adminHandAddedCount: false })).body, { accountLimit: 50, adminHandAddedCount: false })
    assert.deepEqual((await t.api('PATCH', '/admin/config', {})).body, { accountLimit: 50, adminHandAddedCount: false }, 'nothing asked, nothing changed')
    await t.restart()
    assert.deepEqual((await t.api('GET', '/admin/config')).body, { accountLimit: 50, adminHandAddedCount: false })
    assert.equal((await t.api('GET', '/admin/accounts')).body.accountLimit, 50)
    assert.deepEqual((await t.api('PATCH', '/admin/config', { accountLimit: 1000, adminHandAddedCount: true })).body, { accountLimit: 1000, adminHandAddedCount: true })
  })

  test('a bad value in the config is refused, and nothing else in the same request is kept', async () => {
    for (const accountLimit of [0, 1001, 2.5, '50', null]) {
      const res = await t.api('PATCH', '/admin/config', { accountLimit })
      assert.equal(res.status, 400, String(accountLimit)); assert.equal(res.body.error, 'Use a whole number from 1 to 1000.')
    }
    for (const adminHandAddedCount of ['no', 0, null]) {
      const res = await t.api('PATCH', '/admin/config', { accountLimit: 7, adminHandAddedCount })
      assert.equal(res.status, 400, String(adminHandAddedCount)); assert.equal(res.body.error, 'Turn counting hand-added sessions on or off.')
    }
    assert.equal((await t.api('PATCH', '/admin/config', { accountLimit: 0, adminHandAddedCount: false })).status, 400)
    assert.deepEqual((await t.api('GET', '/admin/config')).body, { accountLimit: 100, adminHandAddedCount: true })
  })
})
