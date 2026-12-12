import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../server/db.mjs'
import { createUser } from '../server/accounts.mjs'
import { emptyState } from '../server/study.mjs'
import { createStore } from '../server/store.mjs'

// Each test gets a database of its own, closed and removed when the test ends.
const opened = []
afterEach(() => {
  for (const { db, dir } of opened.splice(0)) {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
function freshDatabase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-store-'))
  const db = openDatabase(path.join(dir, 'tidal.db'))
  opened.push({ db, dir })
  return db
}
// An account in `status`, given an empty state through `store`; returns its id.
function account(db, store, username, status = 'approved') {
  const { id } = createUser(db, { username, status, now: 1000 })
  store.create(id, emptyState(1000))
  return id
}
// What the database holds for an account: its rev and its state.
function saved(db, userId) {
  const row = db.prepare('SELECT rev, json FROM user_state WHERE user_id = ?').get(userId)
  return { rev: row.rev, state: JSON.parse(row.json) }
}

test('create saves a state; a change runs on it, adds one to rev, saves it and gives back what it returned', async () => {
  const db = freshDatabase(); const store = createStore(db); const id = account(db, store, 'sam')
  assert.equal(saved(db, id).rev, 0)
  const value = await store.change(id, (s) => { s.settings.dailyGoalMins = 90; return 'done' })
  assert.equal(value, 'done'); assert.equal(store.get(id).rev, 1)
  const after = saved(db, id)
  assert.equal(after.rev, 1); assert.equal(after.state.rev, 1); assert.equal(after.state.settings.dailyGoalMins, 90)
})

test('maybeChange saves only when the function says it changed something, and gives back its value', async () => {
  const db = freshDatabase(); const store = createStore(db); const id = account(db, store, 'sam')
  assert.equal(await store.maybeChange(id, () => ({ changed: false, value: 'nothing' })), 'nothing')
  assert.equal(saved(db, id).rev, 0); assert.equal(store.get(id).rev, 0)
  assert.equal(await store.maybeChange(id, (s) => { s.promptSnoozedUntil = 5; return { changed: true, value: 'kept' } }), 'kept')
  const after = saved(db, id)
  assert.equal(after.rev, 1); assert.equal(after.state.promptSnoozedUntil, 5)
})

test("one account's changes run one at a time in the order asked, and another account's do not wait for them", async () => {
  const db = freshDatabase(); const store = createStore(db)
  const sam = account(db, store, 'sam'), alex = account(db, store, 'alex')
  const order = []
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const first = store.change(sam, async () => { await gate; order.push('first') })
  const second = store.change(sam, () => { order.push('second') })
  await store.change(alex, () => { order.push('other account') })
  assert.deepEqual(order, ['other account'])
  release()
  await Promise.all([first, second])
  assert.deepEqual(order, ['other account', 'first', 'second'])
  assert.equal(saved(db, sam).rev, 2)
})

test('a change that throws leaves the state as it was before it began, unsaved activity included, and saves nothing', async () => {
  const db = freshDatabase(); const store = createStore(db); const id = account(db, store, 'sam')
  // Activity is noted in memory without a save, as /timer's activity does.
  await store.maybeChange(id, (s) => { s.timer.lastActivity = 5000; return { changed: false } })
  await assert.rejects(store.change(id, (s) => { s.settings.dailyGoalMins = 90; throw new Error('refused') }), /refused/)
  await assert.rejects(store.maybeChange(id, (s) => { s.subjects.push({ id: 'half' }); throw new Error('refused too') }), /refused too/)
  const s = store.get(id)
  assert.equal(s.settings.dailyGoalMins, 120); assert.equal(s.subjects.length, 0); assert.equal(s.timer.lastActivity, 5000); assert.equal(s.rev, 0)
  assert.equal(saved(db, id).rev, 0)
  // The next change starts from there.
  await store.change(id, (state) => { state.settings.appearance = 'dark' })
  const after = saved(db, id).state
  assert.equal(after.settings.dailyGoalMins, 120); assert.equal(after.subjects.length, 0)
  assert.equal(after.settings.appearance, 'dark'); assert.equal(after.timer.lastActivity, 5000)
})

test("forget drops an account's state from memory: forEach no longer visits it, and get reads it from the database again", async () => {
  const db = freshDatabase(); const store = createStore(db)
  const sam = account(db, store, 'sam'), alex = account(db, store, 'alex')
  const kept = store.get(sam)
  store.forget(sam)
  const seen = []
  store.forEach((userId) => seen.push(userId))
  assert.deepEqual(seen, [alex])
  const again = store.get(sam)
  assert.notEqual(again, kept, 'read again, not the copy that was kept'); assert.equal(again.rev, 0)
  await store.change(sam, (s) => { s.settings.dailyGoalMins = 90 })
  assert.equal(saved(db, sam).state.settings.dailyGoalMins, 90, 'changes carry on after it')
})

test('forget on an account that has been deleted leaves nothing of it in memory, and an account it does not know is no trouble', () => {
  const db = freshDatabase(); const store = createStore(db); const id = account(db, store, 'sam')
  db.prepare('DELETE FROM users WHERE id = ?').run(id) // its saved state goes with it
  assert.ok(store.get(id), 'the copy in memory outlives the account until it is forgotten')
  store.forget(id)
  assert.equal(store.get(id), null)
  const seen = []
  store.forEach((userId) => seen.push(userId))
  assert.deepEqual(seen, [])
  store.forget('nobody')
})

test('a new store reads every approved account\'s state for forEach, and any other state only when asked', () => {
  const db = freshDatabase(); const earlier = createStore(db)
  const sam = account(db, earlier, 'sam')
  const alex = account(db, earlier, 'alex', 'declined')
  const kim = createUser(db, { username: 'kim', now: 1000 }).id
  const store = createStore(db)
  const seen = []
  store.forEach((userId, s) => seen.push([userId, s.rev]))
  assert.deepEqual(seen, [[sam, 0]])
  assert.equal(store.get(alex).rev, 0, 'read when asked')
  assert.equal(store.get(kim), null, 'an account with no state')
})
