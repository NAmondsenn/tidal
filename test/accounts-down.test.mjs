import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { startServer } from './helpers.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/accounts-down.mjs')

let t = null
const folders = []
afterEach(async () => {
  await t?.stop()
  t = null
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

/** Runs deploy/accounts-down.mjs as the README says: no arguments, the data folder in TIDAL_DATA. Gives { code, output }. */
function accountsDown(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, TIDAL_DATA: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

// Reads tidal.db without changing it (the tests stop Tidal first, as the README says).
function read(dir, work) {
  const db = new DatabaseSync(path.join(dir, 'tidal.db'), { readOnly: true })
  try { return work(db) } finally { db.close() }
}
const version = (dir) => read(dir, (db) => db.prepare('PRAGMA user_version').get().user_version)
const tables = (dir) => read(dir, (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name))
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

// What the way back must keep: how many rows each kept table has, every sign-in, and a hash of every account's study data.
const kept = (dir) => read(dir, (db) => ({
  counts: Object.fromEntries(['users', 'login_sessions', 'identities', 'user_state', 'config'].map((name) => [name, db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get().n])),
  states: db.prepare('SELECT user_id, rev, json FROM user_state ORDER BY user_id').all().map((r) => [r.user_id, r.rev, crypto.createHash('sha256').update(r.json).digest('hex')]),
  sessions: db.prepare('SELECT token_hash FROM login_sessions ORDER BY token_hash').all().map((r) => r.token_hash),
}))

test('takes a version-2 database back to version 1, dropping only the three new tables', async () => {
  t = await startServer()
  assert.equal(version(t.dir), 2)
  await t.halt()
  const run = await accountsDown(t.dir)
  assert.equal(run.code, 0, run.output)
  assert.match(run.output, /tidal\.db is back at version 1, for the Tidal before accounts in Notes, GetFlashed and Blank\./)
  assert.deepEqual(tables(t.dir), ['config', 'identities', 'login_sessions', 'user_state', 'users'])
  assert.equal(version(t.dir), 1)
  const indexes = read(t.dir, (db) => db.prepare("SELECT name FROM sqlite_master WHERE name = 'grants_by_account'").all())
  assert.equal(indexes.length, 0)
})

test('keeps every account, sign-in, subject and exam made since the switch', async () => {
  t = await startServer()
  const sam = await t.approved('sam')
  assert.equal((await t.api('POST', '/subjects', { name: 'Maths' })).status, 200)
  assert.equal((await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Sam only' })).status, 200)
  assert.equal((await t.api('POST', '/exams', { name: 'Physics', at: Date.now() + 86400000, durationMin: 90 })).status, 200)
  await t.signInApp(sam.cookie, 'notes')
  await t.halt()

  const before = kept(t.dir)
  assert.ok(before.counts.users >= 2 && before.counts.login_sessions >= 2 && before.counts.user_state >= 1)
  const run = await accountsDown(t.dir)
  assert.equal(run.code, 0, run.output)
  assert.deepEqual(kept(t.dir), before)
  const admin = read(t.dir, (db) => JSON.parse(db.prepare("SELECT json FROM user_state WHERE user_id = (SELECT id FROM users WHERE role = 'admin')").get().json))
  assert.ok(admin.subjects.some((s) => s.name === 'Maths') && admin.exams.some((e) => e.name === 'Physics'))
})

test('the new Tidal starts again on the downgraded file, brings it back to version 2, and the old sign-ins still work', async () => {
  t = await startServer()
  const sam = await t.approved('sam')
  await t.halt()
  const run = await accountsDown(t.dir)
  assert.equal(run.code, 0, run.output)
  assert.equal(version(t.dir), 1)

  await t.restart()
  assert.equal(version(t.dir), 2)
  assert.equal((await t.api('GET', '/me')).status, 200)
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200)
})

test('a version-1 database is left as it is', async () => {
  t = await startServer()
  await t.halt()
  assert.equal((await accountsDown(t.dir)).code, 0)
  const file = path.join(t.dir, 'tidal.db')
  const hash = sha256(file)
  const run = await accountsDown(t.dir)
  assert.equal(run.code, 0, run.output)
  assert.match(run.output, /tidal\.db is already at version 1\. Nothing was changed\./)
  assert.equal(sha256(file), hash)
  assert.equal(version(t.dir), 1)
})

test('a newer database or a missing one is refused, and nothing is made or changed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-accounts-down-'))
  folders.push(dir)
  const file = path.join(dir, 'tidal.db')

  const missing = await accountsDown(dir)
  assert.equal(missing.code, 1, missing.output)
  assert.match(missing.output, /No tidal\.db in .*\. Nothing was changed\./)
  assert.deepEqual(fs.readdirSync(dir), [])
  const nowhere = await accountsDown(path.join(dir, 'not-here'))
  assert.equal(nowhere.code, 1, nowhere.output)
  assert.ok(!fs.existsSync(path.join(dir, 'not-here')), 'a folder that was not there is not made')

  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE grants (x); PRAGMA user_version = 3')
  db.close()
  const hash = sha256(file)
  const newer = await accountsDown(dir)
  assert.equal(newer.code, 1, newer.output)
  assert.match(newer.output, /version 3.*Nothing was changed\./)
  assert.equal(version(dir), 3)
  assert.equal(sha256(file), hash)
  assert.deepEqual(fs.readdirSync(dir), ['tidal.db'])
})

test('a file that is not as version 2 should be is refused whole: nothing is dropped and the version stays', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-accounts-down-'))
  folders.push(dir)
  const file = path.join(dir, 'tidal.db')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE grants (x); CREATE TABLE connect_codes (x); PRAGMA user_version = 2')   // no deleted_accounts
  db.close()
  const run = await accountsDown(dir)
  assert.equal(run.code, 1, run.output)
  assert.match(run.output, /tidal\.db was not changed: /)
  assert.equal(version(dir), 2)
  assert.deepEqual(tables(dir), ['connect_codes', 'grants'])

  fs.writeFileSync(file, 'this is not a database, it is long enough to be read as one'.repeat(20))
  const junk = await accountsDown(dir)
  assert.equal(junk.code, 1, junk.output)
  assert.match(junk.output, /tidal\.db was not changed: /)
})
