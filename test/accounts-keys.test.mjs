import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/accounts-keys.sh')
const ADMIN_ID = '9e94a016-1111-4222-8333-444455556666'
const OLD_SYNC = 'placeholder-sync-key-placeholder-sync-key'

const folders = []
afterEach(() => { for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })

/** A stand-in for the server: the three env files (placeholder values, one with no final newline), a tidal.db with an admin, and a backup folder. */
function rig({ admins = [ADMIN_ID] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-keys-'))
  folders.push(dir)
  fs.mkdirSync(path.join(dir, 'gf'))
  const files = { tidal: path.join(dir, 'tidal.env'), notes: path.join(dir, 'notes.env'), gf: path.join(dir, 'gf', '.env') }
  fs.writeFileSync(files.tidal, `TIDAL_SYNC_KEY=${OLD_SYNC}\nTIDAL_PASSWORD=placeholder-pw\nTIDAL_PUBLIC_URL=https://tidal.amondsen.uk\n# a comment\nTIDAL_NTFY_TOKEN=placeholder-token`, { mode: 0o600 })
  fs.writeFileSync(files.notes, `NOTES_PASSWORD=placeholder-notes-pw\nTIDAL_URL=http://127.0.0.1:8790\nTIDAL_SYNC_KEY=${OLD_SYNC}\nPORT=8787\nTIDAL_PUBLIC_URL=\n`, { mode: 0o600 })
  fs.writeFileSync(files.gf, `SESSION_SECRET=placeholder-session\nDATA_KEY=placeholder-data\nPORT=3005\nTIDAL_URL=http://127.0.0.1:8790\nTIDAL_SYNC_KEY=${OLD_SYNC}\n`, { mode: 0o640 })
  fs.chmodSync(files.tidal, 0o600); fs.chmodSync(files.notes, 0o600); fs.chmodSync(files.gf, 0o640)
  const db = new DatabaseSync(path.join(dir, 'tidal.db'))
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','user')))")
  admins.forEach((id, i) => db.prepare("INSERT INTO users VALUES (?, ?, 'admin')").run(id, `admin${i}`))
  db.prepare("INSERT INTO users VALUES (?, 'someone', 'user')").run('11111111-2222-4333-8444-555566667777')
  db.close()
  const env = {
    ...process.env, TIDAL_ENV_FILE: files.tidal, NOTES_ENV_FILE: files.notes, GETFLASHED_ENV_FILE: files.gf,
    TIDAL_DB_FILE: path.join(dir, 'tidal.db'), NODE_BIN: process.execPath, BACKUP_ROOT: path.join(dir, 'backups'),
  }
  const run = (...args) => {
    const r = spawnSync('bash', [SCRIPT, ...args], { env, encoding: 'utf8' })
    return { code: r.status, output: `${r.stdout}${r.stderr}` }
  }
  const lines = (name) => fs.readFileSync(files[name], 'utf8').split('\n').filter((l) => l !== '')
  const value = (name, key) => lines(name).findLast((l) => l.startsWith(`${key}=`))?.slice(key.length + 1)
  const backups = () => (fs.existsSync(env.BACKUP_ROOT) ? fs.readdirSync(env.BACKUP_ROOT).sort() : [])
  const snapshot = () => Object.values(files).map((f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'))
  return { dir, files, env, run, lines, value, backups, snapshot }
}
const mode = (file) => (fs.statSync(file).mode & 0o777).toString(8)

test('sets every setting, shares each app key with Tidal only, keeps every other line, owner and mode', () => {
  const r = rig()
  const before = { tidal: r.lines('tidal'), notes: r.lines('notes'), gf: r.lines('gf') }
  const { code, output } = r.run()
  assert.equal(code, 0, output)

  assert.equal(r.value('tidal', 'TIDAL_NOTES_URL'), 'https://notes.amondsen.uk')
  assert.equal(r.value('tidal', 'TIDAL_FLASHCARDS_URL'), 'https://flashcards.amondsen.uk')
  assert.match(r.value('tidal', 'TIDAL_NOTES_KEY'), /^[0-9a-f]{64}$/)
  assert.match(r.value('tidal', 'TIDAL_FLASHCARDS_KEY'), /^[0-9a-f]{64}$/)
  assert.notEqual(r.value('tidal', 'TIDAL_NOTES_KEY'), r.value('tidal', 'TIDAL_FLASHCARDS_KEY'))
  assert.equal(r.value('notes', 'TIDAL_APP_KEY'), r.value('tidal', 'TIDAL_NOTES_KEY'))
  assert.equal(r.value('gf', 'TIDAL_APP_KEY'), r.value('tidal', 'TIDAL_FLASHCARDS_KEY'))
  for (const name of ['notes', 'gf']) {
    assert.equal(r.value(name, 'TIDAL_PUBLIC_URL'), 'https://tidal.amondsen.uk')
    assert.equal(r.value(name, 'TIDAL_ADMIN_ACCOUNT_ID'), ADMIN_ID)
  }

  // Notes and GetFlashed never depend on each other: no key is in both their files. The only settings the two share are
  // Tidal's address and the admin's id (and, until --finish, the old sync key), and Notes' file is given nothing for GetFlashed.
  const settings = (name) => new Map(r.lines(name).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  const notesSettings = settings('notes')
  const shared = [...settings('gf')].filter(([name, v]) => notesSettings.get(name) === v).map(([name]) => name).sort()
  assert.deepEqual(shared, ['TIDAL_ADMIN_ACCOUNT_ID', 'TIDAL_PUBLIC_URL', 'TIDAL_SYNC_KEY', 'TIDAL_URL'])
  assert.deepEqual([...notesSettings.keys()].filter((n) => /FLASH|GETFLASHED|SUMMARY/.test(n)), [])

  // Every line that was there is still there, in order and unchanged, except TIDAL_PUBLIC_URL= in Notes' file, which was
  // blank and is filled in where it was. The old sync key stays.
  for (const name of ['tidal', 'notes', 'gf']) {
    const now = r.lines(name)
    const filled = before[name].map((l) => (name === 'notes' && l === 'TIDAL_PUBLIC_URL=' ? 'TIDAL_PUBLIC_URL=https://tidal.amondsen.uk' : l))
    assert.deepEqual(now.slice(0, before[name].length), filled)
    assert.equal(r.value(name, 'TIDAL_SYNC_KEY'), OLD_SYNC)
  }
  assert.deepEqual([mode(r.files.tidal), mode(r.files.notes), mode(r.files.gf)], ['600', '600', '640'])
  assert.equal(fs.statSync(r.files.gf).uid, process.getuid())
  for (const dir of [r.dir, path.dirname(r.files.gf)]) assert.deepEqual(fs.readdirSync(dir).filter((n) => n.includes('.new.')), [], 'no temp file is left behind')

  // Names only, never a value.
  assert.match(output, /Tidal: TIDAL_NOTES_KEY set/)
  assert.match(output, /Notes: TIDAL_PUBLIC_URL set/)
  assert.equal((output.match(/ set$/gm) ?? []).length, 10)
  for (const secret of [r.value('tidal', 'TIDAL_NOTES_KEY'), r.value('tidal', 'TIDAL_FLASHCARDS_KEY'), OLD_SYNC, ADMIN_ID, 'placeholder-pw', 'placeholder-token']) {
    assert.ok(!output.includes(secret), 'the output must not hold a value')
  }

  // One backup of the three files as they were, private.
  const [backup] = r.backups()
  assert.match(backup, /^env-before-accounts-/)
  const backupDir = path.join(r.env.BACKUP_ROOT, backup)
  assert.equal(mode(backupDir), '700')
  assert.equal(fs.readFileSync(path.join(backupDir, 'tidal.env'), 'utf8'), before.tidal.join('\n'))
  assert.deepEqual(fs.readdirSync(backupDir).sort(), ['getflashed.env', 'notes.env', 'tidal.env'])
  for (const f of fs.readdirSync(backupDir)) assert.equal(mode(path.join(backupDir, f)), '600')
})

test('a second run changes nothing and makes no new backup', () => {
  const r = rig()
  assert.equal(r.run().code, 0)
  const snap = r.snapshot()
  const backups = r.backups()
  const { code, output } = r.run()
  assert.equal(code, 0, output)
  assert.deepEqual(r.snapshot(), snap)
  assert.deepEqual(r.backups(), backups)
  assert.equal((output.match(/already set/g) ?? []).length, 10)
  assert.ok(!/^(?!.*already).* set$/m.test(output))
})

test('a key one file already has is copied to its partner, not replaced', () => {
  const r = rig()
  const key = 'a'.repeat(40)
  fs.appendFileSync(r.files.notes, `TIDAL_APP_KEY=${key}\n`)
  assert.equal(r.run().code, 0)
  assert.equal(r.value('tidal', 'TIDAL_NOTES_KEY'), key)
  assert.equal(r.value('notes', 'TIDAL_APP_KEY'), key)
})

test('refuses, changing nothing, when two files hold different keys, a short key, or the wrong admin id', () => {
  const differing = rig()
  fs.appendFileSync(differing.files.notes, `TIDAL_APP_KEY=${'a'.repeat(40)}\n`)
  fs.appendFileSync(differing.files.tidal, `\nTIDAL_NOTES_KEY=${'b'.repeat(40)}\n`)
  const short = rig()
  fs.appendFileSync(short.files.gf, 'TIDAL_APP_KEY=tooshort\n')
  const wrongAdmin = rig()
  fs.appendFileSync(wrongAdmin.files.notes, 'TIDAL_ADMIN_ACCOUNT_ID=00000000-0000-4000-8000-000000000000\n')
  for (const r of [differing, short, wrongAdmin]) {
    const snap = r.snapshot()
    const { code, output } = r.run()
    assert.notEqual(code, 0, output)
    assert.deepEqual(r.snapshot(), snap)
    assert.deepEqual(r.backups(), [])
  }
})

test('refuses when tidal.db has no admin, two admins or does not exist, and never makes the database', () => {
  for (const r of [rig({ admins: [] }), rig({ admins: [ADMIN_ID, '22222222-3333-4444-8555-666677778888'] })]) {
    const snap = r.snapshot()
    const { code, output } = r.run()
    assert.notEqual(code, 0, output)
    assert.match(output, /exactly one admin/)
    assert.deepEqual(r.snapshot(), snap)
  }
  const none = rig()
  fs.rmSync(path.join(none.dir, 'tidal.db'))
  const snap = none.snapshot()
  assert.notEqual(none.run().code, 0)
  assert.ok(!fs.existsSync(path.join(none.dir, 'tidal.db')))
  assert.deepEqual(none.snapshot(), snap)
})

test('refuses when an env file is missing', () => {
  const r = rig()
  fs.rmSync(r.files.gf)
  const { code, output } = r.run()
  assert.notEqual(code, 0)
  assert.match(output, /cannot read and write/)
  assert.deepEqual(r.backups(), [])
})

test('--finish removes the old sync key from all three and the old password from Notes, then does nothing the second time', () => {
  const r = rig()
  assert.equal(r.run().code, 0)
  const keep = {
    tidal: r.lines('tidal').filter((l) => !l.startsWith('TIDAL_SYNC_KEY=')),
    notes: r.lines('notes').filter((l) => !l.startsWith('TIDAL_SYNC_KEY=') && !l.startsWith('NOTES_PASSWORD=')),
    gf: r.lines('gf').filter((l) => !l.startsWith('TIDAL_SYNC_KEY=')),
  }
  const { code, output } = r.run('--finish')
  assert.equal(code, 0, output)
  for (const name of ['tidal', 'notes', 'gf']) assert.deepEqual(r.lines(name), keep[name])
  assert.match(output, /Notes: NOTES_PASSWORD removed/)
  assert.ok(!output.includes(OLD_SYNC) && !output.includes('placeholder-notes-pw'))
  assert.deepEqual([mode(r.files.tidal), mode(r.files.notes), mode(r.files.gf)], ['600', '600', '640'])
  assert.deepEqual(r.backups().map((b) => b.replace(/-\d{8}-\d{6}.*$/, '')), ['env-before-accounts', 'env-before-finish'])
  const finishBackup = path.join(r.env.BACKUP_ROOT, r.backups()[1])
  assert.match(fs.readFileSync(path.join(finishBackup, 'notes.env'), 'utf8'), /^NOTES_PASSWORD=/m)

  const snap = r.snapshot()
  const again = r.run('--finish')
  assert.equal(again.code, 0, again.output)
  assert.deepEqual(r.snapshot(), snap)
  assert.equal(r.backups().length, 2)
  // Keys mode after --finish keeps the keys and does not bring the old settings back.
  assert.equal(r.run().code, 0)
  assert.equal(r.value('tidal', 'TIDAL_SYNC_KEY'), undefined)
})

test('an unknown argument is refused', () => {
  const r = rig()
  const { code } = r.run('--bogus')
  assert.equal(code, 2)
})
