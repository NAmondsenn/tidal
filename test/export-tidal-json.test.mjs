import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { startServer } from './helpers.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/export-tidal-json.mjs')
const HOUR = 3600_000, DAY = 24 * HOUR

let t = null
const folders = []
afterEach(async () => {
  await t?.stop()
  t = null
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

// The backups of tidal.json that an export has left in `dir`, by name, oldest first.
const backups = (dir) => fs.readdirSync(dir).filter((name) => name.startsWith('tidal.json.before-export')).sort()
// The name an export run at `ms` gives its backup: the local date and time to the second.
function backupName(ms) {
  const d = new Date(ms), two = (n) => String(n).padStart(2, '0')
  return `tidal.json.before-export-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
}

/** Runs deploy/export-tidal-json.mjs on the data folder `dataDir`. Gives { code, output }, where output is everything it printed. */
function exportJson(dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, TIDAL_DATA: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

test("the export writes the admin's data to tidal.json for the earlier Tidal, and keeps the tidal.json that was there beside it", async () => {
  const seed = { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }] }
  t = await startServer({ seed })
  // Some of everything since the import: a subject, a session, an exam and a setting.
  const physics = (await t.api('POST', '/subjects', { name: 'Physics' })).body.subjects[1]
  await t.api('POST', '/sessions', { subjectId: physics.id, startTime: Date.now() - 3 * HOUR, durationMins: 30 })
  await t.api('POST', '/exams', { name: 'Mock exam', at: Date.now() + DAY })
  await t.api('PATCH', '/settings', { dailyGoalMins: 90 })
  await t.halt()   // it is run with Tidal stopped

  const ranFrom = Date.now()
  const run = await exportJson(t.dir)
  const ranTo = Date.now()
  assert.equal(run.code, 0, run.output)
  const stored = t.readState()
  const written = JSON.parse(fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8'))
  for (const part of ['subjects', 'sessions', 'exams', 'settings']) assert.deepEqual(written[part], stored[part], part)
  assert.deepEqual(written.subjects.map((s) => s.name), ['Maths', 'Physics']); assert.equal(written.sessions.length, 1)
  assert.equal(written.exams[0].name, 'Mock exam'); assert.equal(written.settings.dailyGoalMins, 90)
  const [backup] = backups(t.dir)
  assert.match(backup, /^tidal\.json\.before-export-\d{8}-\d{6}$/)
  assert.ok([backupName(ranFrom), backupName(ranTo)].includes(backup), `${backup} is named for when it ran`)
  assert.equal(fs.readFileSync(path.join(t.dir, backup), 'utf8'), JSON.stringify(seed), 'the old file is kept beside it')
  assert.ok(run.output.includes(`kept as ${backup}.`), run.output)
  assert.equal(fs.statSync(path.join(t.dir, 'tidal.json')).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(t.dir).filter((name) => name.endsWith('.tmp')), [], 'no part-written file is left')
})

test('the export refuses, and changes nothing, when there is no tidal.db or it holds no study data for the admin', async () => {
  // A folder with a tidal.json and no tidal.db, and a folder that isn't there.
  const noDb = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-export-'))
  folders.push(noDb)
  fs.writeFileSync(path.join(noDb, 'tidal.json'), '{"subjects":[]}')
  for (const dir of [noDb, path.join(noDb, 'not-here')]) {
    const run = await exportJson(dir)
    assert.equal(run.code, 1, run.output); assert.match(run.output, /There is no tidal\.db in .*\. Nothing was changed\./)
  }
  assert.deepEqual(fs.readdirSync(noDb), ['tidal.json']); assert.equal(fs.readFileSync(path.join(noDb, 'tidal.json'), 'utf8'), '{"subjects":[]}')

  // A tidal.db whose admin has no study data.
  t = await startServer({ seed: { subjects: [] } })
  await t.halt()
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    db.exec('DELETE FROM user_state')
  } finally {
    db.close()
  }
  const run = await exportJson(t.dir)
  assert.equal(run.code, 1, run.output); assert.match(run.output, /tidal\.db holds no study data for the admin\. Nothing was changed\./)
  assert.equal(fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8'), '{"subjects":[]}')
  assert.deepEqual(backups(t.dir), [])
})

test('a second export keeps the first one\'s backup, and one that would overwrite a backup is refused with nothing changed', async () => {
  t = await startServer({ seed: { subjects: [] } })
  await t.halt()
  const json = path.join(t.dir, 'tidal.json')
  assert.equal((await exportJson(t.dir)).code, 0)
  const [first] = backups(t.dir)
  assert.equal(fs.readFileSync(path.join(t.dir, first), 'utf8'), '{"subjects":[]}')
  // As the old Tidal would after a switch back: it changes tidal.json. The next export is made in a later second.
  fs.writeFileSync(json, '{"subjects":[],"changed":true}')
  await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000) + 50))
  assert.equal((await exportJson(t.dir)).code, 0)
  const both = backups(t.dir)
  assert.equal(both.length, 2); assert.equal(both[0], first)
  assert.equal(fs.readFileSync(path.join(t.dir, first), 'utf8'), '{"subjects":[]}', 'the first backup is as it was')
  assert.equal(fs.readFileSync(path.join(t.dir, both[1]), 'utf8'), '{"subjects":[],"changed":true}')

  // Backups already named for every second of the next half minute: whenever the export runs, its name is taken.
  for (const name of both) fs.rmSync(path.join(t.dir, name))
  const start = Date.now()
  const taken = Array.from({ length: 31 }, (_, i) => backupName(start + i * 1000))
  for (const name of taken) fs.writeFileSync(path.join(t.dir, name), `kept ${name}`)
  fs.writeFileSync(json, '{"subjects":[],"third":true}')
  const run = await exportJson(t.dir)
  assert.equal(run.code, 1, run.output); assert.match(run.output, /tidal\.json\.before-export-\d{8}-\d{6} is there already; try again in a second\. Nothing was changed\./)
  for (const name of taken) assert.equal(fs.readFileSync(path.join(t.dir, name), 'utf8'), `kept ${name}`, name)
  assert.equal(fs.readFileSync(json, 'utf8'), '{"subjects":[],"third":true}', 'tidal.json is as it was')
  assert.deepEqual(fs.readdirSync(t.dir).filter((name) => name.endsWith('.tmp')), [])
})
