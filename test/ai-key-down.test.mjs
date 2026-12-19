import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { startServer } from './helpers.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/ai-key-down.mjs')

let t = null
afterEach(async () => {
  await t?.stop()
  t = null
})

function aiKeyDown(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, TIDAL_DATA: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

function read(dir, work) {
  const db = new DatabaseSync(path.join(dir, 'tidal.db'), { readOnly: true })
  try { return work(db) } finally { db.close() }
}
const version = (dir) => read(dir, (db) => db.prepare('PRAGMA user_version').get().user_version)
const columns = (dir) => read(dir, (db) => db.prepare("SELECT name FROM pragma_table_info('users')").all().map((r) => r.name))
const grants = (dir) => read(dir, (db) => db.prepare('SELECT COUNT(*) AS n FROM grants').get().n)
const setVersion = (dir, v) => { const db = new DatabaseSync(path.join(dir, 'tidal.db')); db.exec(`PRAGMA user_version = ${v}`); db.close() }

test('takes a version-3 file back to version 2: no AI key column, grants and accounts kept, and the new Tidal brings it forward again', async () => {
  t = await startServer()
  const sam = await t.approved('sam')
  await t.signInApp(sam.cookie, 'notes')
  await t.halt()
  assert.equal(version(t.dir), 3)
  assert.ok(columns(t.dir).includes('ai_key_enc'))
  const before = grants(t.dir)
  assert.ok(before >= 1)

  const run = await aiKeyDown(t.dir)
  assert.equal(run.code, 0, run.output)
  assert.match(run.output, /tidal\.db is back at version 2/)
  assert.equal(version(t.dir), 2)
  assert.ok(!columns(t.dir).includes('ai_key_enc'))
  assert.equal(grants(t.dir), before)

  await t.restart()
  assert.equal(version(t.dir), 3)
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200)
})

test('refuses a version-2 file, a newer file and a missing file, changing nothing', async () => {
  t = await startServer()
  await t.halt()
  for (const v of [2, 4]) {
    setVersion(t.dir, v)
    const run = await aiKeyDown(t.dir)
    assert.equal(run.code, 1, run.output)
    assert.match(run.output, /Nothing was changed\./)
    assert.equal(version(t.dir), v)
    assert.ok(columns(t.dir).includes('ai_key_enc'))
  }
  const missing = await aiKeyDown(path.join(t.dir, 'nowhere'))
  assert.equal(missing.code, 1)
})
