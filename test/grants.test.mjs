// Ending grants: what ends an account's sign-ins to Notes and GetFlashed (a new password, a password reset, Sign out everywhere,
// declining, deleting), what the apps are told, the list of deleted accounts and the admin's list of apps. Making grants and
// checking them is tested in connect-store.test.mjs and internal.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, FLASHCARDS_KEY, SYNC_KEY } from './helpers.mjs'

const ended = (reason) => ({ status: 403, body: { error: 'grant_ended', reason } })
const NEW_PASSWORD = 'Brand-new-password-2'

/** What /internal/account answers for a grant of `app`, as { status, body }. */
const answerFor = async (t, grant, app = 'notes') => {
  const res = await t.internalCall('GET', '/account', { key: app === 'notes' ? undefined : FLASHCARDS_KEY, grant })
  return { status: res.status, body: res.body }
}

/** Sam, signed in to both apps. Returns { sam, notes, flashcards } with the grants. */
async function samInBothApps(t, name = 'sam') {
  const sam = await t.approved(name)
  const notes = (await t.signInApp(sam.cookie, 'notes')).grant
  const flashcards = (await t.signInApp(sam.cookie, 'flashcards')).grant
  return { sam, notes, flashcards }
}

async function assertWorking(t, grant, app = 'notes', message) {
  const answer = await answerFor(t, grant, app)
  assert.equal(answer.status, 200, message)
}

test('a new password ends the account\'s grants as revoked, and a new sign-in to the app works', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam, notes, flashcards } = await samInBothApps(t)

  // A change of name alone leaves the apps signed in.
  const renamed = await t.apiAs(sam.cookie, 'PATCH', '/me', { displayName: 'Sam S' })
  assert.equal(renamed.status, 200)
  await assertWorking(t, notes, 'notes', 'a new display name must not end the grants')

  const changed = await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'Sam-password-1', newPassword: NEW_PASSWORD })
  assert.equal(changed.status, 200)
  assert.deepEqual(await answerFor(t, notes), ended('revoked'))
  assert.deepEqual(await answerFor(t, flashcards, 'flashcards'), ended('revoked'))

  // The device that changed the password stays signed in to Tidal, and its next sign-in to the app is a new grant that works.
  const again = await t.signInApp(changed.cookie, 'notes')
  assert.notEqual(again.grant, notes)
  await assertWorking(t, again.grant)
  assert.deepEqual(await answerFor(t, notes), ended('revoked'), 'the old grant stays ended')
})

test('Sign out everywhere ends every Tidal session, this one included, and every grant', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam, notes, flashcards } = await samInBothApps(t)
  const second = await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })
  assert.equal(second.status, 200)

  const res = await fetch(`${t.base}/api/me/sign-out-everywhere`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: sam.cookie }, body: '{}' })
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true })
  const cleared = res.headers.getSetCookie().find((c) => c.startsWith('tidal='))
  assert.ok(cleared, 'it clears the cookie')
  assert.ok(cleared.startsWith('tidal=;'), cleared)
  assert.match(cleared, /Max-Age=0/)

  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 401)
  assert.equal((await t.apiAs(second.cookie, 'GET', '/me')).status, 401)
  assert.deepEqual(await answerFor(t, notes), ended('revoked'))
  assert.deepEqual(await answerFor(t, flashcards, 'flashcards'), ended('revoked'))

  // Signing in again is allowed, and a new sign-in to an app works.
  const back = await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })
  assert.equal(back.status, 200)
  await assertWorking(t, (await t.signInApp(back.cookie)).grant)
})

test('Sign out everywhere needs a sign-in, answers POST only, and is open to a waiting account', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const none = await t.post('/api/me/sign-out-everywhere', {})
  assert.equal(none.status, 401)
  assert.equal((await t.apiAs(t.cookie, 'GET', '/me/sign-out-everywhere')).status, 404)

  // A waiting account may sign out, as it only takes access away.
  const waiting = await t.signup('wendy', 'Wendy-password-1')
  assert.equal(waiting.status, 200)
  assert.equal((await t.apiAs(waiting.cookie, 'POST', '/me/sign-out-everywhere', {})).status, 200)
  assert.equal((await t.apiAs(waiting.cookie, 'GET', '/me')).status, 401)
})

test('an admin password reset ends the grants as revoked', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam, notes, flashcards } = await samInBothApps(t)
  const reset = await t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})
  assert.equal(reset.status, 200)
  assert.deepEqual(await answerFor(t, notes), ended('revoked'))
  assert.deepEqual(await answerFor(t, flashcards, 'flashcards'), ended('revoked'))

  const back = await t.post('/api/login', { username: 'sam', password: reset.body.temporaryPassword })
  assert.equal(back.status, 200)
  await assertWorking(t, (await t.signInApp(back.cookie)).grant)
})

test('declining ends the grants as declined, and approving again does not bring them back', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam, notes, flashcards } = await samInBothApps(t)
  assert.equal((await t.api('POST', `/admin/accounts/${sam.id}/decline`, {})).status, 200)
  assert.deepEqual(await answerFor(t, notes), ended('declined'))
  assert.deepEqual(await answerFor(t, flashcards, 'flashcards'), ended('declined'))

  assert.equal((await t.api('POST', `/admin/accounts/${sam.id}/approve`, {})).status, 200)
  assert.deepEqual(await answerFor(t, notes), ended('declined'), 'the old grant stays ended after approval')
  assert.deepEqual(await answerFor(t, flashcards, 'flashcards'), ended('declined'))
  // Only a new sign-in to the app works.
  const fresh = await t.signInApp(sam.cookie, 'notes')
  await assertWorking(t, fresh.grant)
  assert.deepEqual(await answerFor(t, notes), ended('declined'))
})

test('an account deleted by itself or by the admin answers deleted, and is on the deleted list', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const sam = await samInBothApps(t, 'sam')
  const tess = await samInBothApps(t, 'tess')
  const adminId = (await t.api('GET', '/me')).body.user.id
  const started = Date.now()

  const own = await t.apiAs(sam.sam.cookie, 'DELETE', '/me', { confirm: 'sam', currentPassword: 'Sam-password-1' })
  assert.equal(own.status, 200)
  assert.equal((await t.api('DELETE', `/admin/accounts/${tess.sam.id}`)).status, 200)

  for (const who of [sam, tess]) {
    assert.deepEqual(await answerFor(t, who.notes), ended('deleted'))
    assert.deepEqual(await answerFor(t, who.flashcards, 'flashcards'), ended('deleted'))
  }

  const list = await t.internalCall('GET', '/deleted-accounts', { key: FLASHCARDS_KEY })
  assert.equal(list.status, 200)
  assert.deepEqual(list.body.accounts.map((a) => a.id).sort(), [sam.sam.id, tess.sam.id].sort())
  for (const account of list.body.accounts) {
    assert.deepEqual(Object.keys(account).sort(), ['deletedAt', 'id'])
    assert.equal(typeof account.deletedAt, 'number')
    assert.ok(account.deletedAt >= started && account.deletedAt <= Date.now(), String(account.deletedAt))
  }
  assert.ok(!list.body.accounts.some((a) => a.id === adminId), 'the admin is never on the list')

  // A refused deletion records nothing: the admin's own account, and an id that is no account.
  assert.equal((await t.api('DELETE', `/admin/accounts/${adminId}`)).status, 403)
  assert.equal((await t.api('DELETE', '/admin/accounts/no-such-account')).status, 404)
  const after = await t.internalCall('GET', '/deleted-accounts', { key: FLASHCARDS_KEY })
  assert.equal(after.body.accounts.length, 2)
})

test('the deleted list needs an app key: none or the sync key is 401', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const empty = await t.internalCall('GET', '/deleted-accounts')
  assert.equal(empty.status, 200); assert.deepEqual(empty.body, { accounts: [] })
  for (const key of [null, SYNC_KEY, 'x'.repeat(40)]) {
    const res = await t.internalCall('GET', '/deleted-accounts', { key })
    assert.equal(res.status, 401, String(key)); assert.deepEqual(res.body, { error: 'Wrong key.' })
  }
  // GET only.
  assert.equal((await t.internalCall('POST', '/deleted-accounts', { body: {} })).status, 404)
})

test('ending one account\'s grants leaves every other account\'s working', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const sam = await samInBothApps(t, 'sam')
  const tess = await samInBothApps(t, 'tess')
  const uma = await samInBothApps(t, 'uma')

  assert.equal((await t.apiAs(sam.sam.cookie, 'POST', '/me/sign-out-everywhere', {})).status, 200)
  assert.equal((await t.api('POST', `/admin/accounts/${tess.sam.id}/reset-password`, {})).status, 200)
  assert.equal((await t.api('DELETE', `/admin/accounts/${uma.sam.id}`)).status, 200)
  const vic = await samInBothApps(t, 'vic')
  assert.equal((await t.api('POST', `/admin/accounts/${vic.sam.id}/decline`, {})).status, 200)
  const wes = await samInBothApps(t, 'wes')

  await assertWorking(t, wes.notes)
  await assertWorking(t, wes.flashcards, 'flashcards')
  for (const gone of [sam, tess, uma, vic]) assert.equal((await answerFor(t, gone.notes)).status, 403)
})

test('the admin list shows the apps each account has signed in to, and drops one once its grants end', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam } = await samInBothApps(t)
  const tess = await t.approved('tess')
  await t.signInApp(tess.cookie, 'flashcards')
  const uma = await t.approved('uma')

  const rows = async () => Object.fromEntries((await t.api('GET', '/admin/accounts')).body.accounts.map((a) => [a.username, a.apps]))
  assert.deepEqual(await rows(), { nathaniel: [], sam: ['notes', 'flashcards'], tess: ['flashcards'], uma: [] })

  const changed = await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'Sam-password-1', newPassword: NEW_PASSWORD })
  assert.equal(changed.status, 200)
  assert.deepEqual(await rows(), { nathaniel: [], sam: [], tess: ['flashcards'], uma: [] })

  // A deleted account is not listed at all, and its grants are no longer apps.
  assert.equal((await t.api('DELETE', `/admin/accounts/${tess.id}`)).status, 200)
  assert.deepEqual(await rows(), { nathaniel: [], sam: [], uma: [] })
})

test('the server drops what ended over 90 days ago when it starts, and keeps what is newer', async (ctx) => {
  const t = await startServer()
  ctx.after(() => t.stop())
  const { sam } = await samInBothApps(t)
  assert.equal((await t.api('DELETE', `/admin/accounts/${sam.id}`)).status, 200)
  await t.halt()

  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  const day = 24 * 60 * 60 * 1000
  const counts = () => [db.prepare('SELECT COUNT(*) AS n FROM grants').get().n, db.prepare('SELECT COUNT(*) AS n FROM deleted_accounts').get().n]
  try {
    assert.deepEqual(counts(), [2, 1])
    db.prepare('UPDATE grants SET revoked_at = ? WHERE app = ?').run(Date.now() - 91 * day, 'notes')
    db.prepare('UPDATE grants SET revoked_at = ? WHERE app = ?').run(Date.now() - 89 * day, 'flashcards')
    db.prepare('UPDATE deleted_accounts SET deleted_at = ?').run(Date.now() - 91 * day)
  } finally {
    db.close()
  }
  await t.restart()
  const after = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
  try {
    assert.deepEqual(after.prepare('SELECT app FROM grants').all().map((r) => r.app), ['flashcards'])
    assert.equal(after.prepare('SELECT COUNT(*) AS n FROM deleted_accounts').get().n, 0)
  } finally {
    after.close()
  }
})
