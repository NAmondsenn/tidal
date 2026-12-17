import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig, canSignIn, APP_NAMES } from '../server/config.mjs'
import { openDatabase, getSetting, setSetting } from '../server/db.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Each test that needs a database gets a folder of its own, removed when the test ends.
const folders = []
afterEach(() => { for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })
function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-db-'))
  folders.push(dir)
  return path.join(dir, 'tidal.db')
}

/* ---------- Settings ---------- */

test('loadConfig applies the defaults', () => {
  const c = loadConfig({})
  assert.equal(c.port, 8790); assert.equal(c.adminUsername, 'nathaniel'); assert.equal(c.timeZone, 'Europe/London')
  assert.equal(c.google, null); assert.equal(c.ntfy, null)
})

test('the other defaults: data beside the code, this machine only, nothing set up', () => {
  const c = loadConfig({})
  assert.equal(c.dataDir, path.join(ROOT, 'data')); assert.equal(c.host, '127.0.0.1')
  for (const name of ['bootstrapPassword', 'syncKey', 'publicUrl', 'flashcardsUrl']) assert.equal(c[name], '', name)
})

test('loadConfig reads every setting and trims trailing slashes from addresses', () => {
  const c = loadConfig({
    TIDAL_DATA: '/srv/tidal', PORT: '9001', HOST: '0.0.0.0', TIDAL_ADMIN_USERNAME: 'boss', TIDAL_PASSWORD: 'first-start-password',
    TIDAL_SYNC_KEY: 's'.repeat(32), TIDAL_PUBLIC_URL: 'https://tidal.example.test//', FLASHCARDS_PUBLIC_URL: 'https://flashcards.example.test/',
    TIDAL_TIME_ZONE: 'America/New_York',
    TIDAL_GOOGLE_CLIENT_ID: 'client-id', TIDAL_GOOGLE_CLIENT_SECRET: 'client-secret',
    TIDAL_GOOGLE_AUTH_URL: 'http://127.0.0.1:5000/auth/', TIDAL_GOOGLE_TOKEN_URL: 'http://127.0.0.1:5000/token/', TIDAL_GOOGLE_CERTS_URL: 'http://127.0.0.1:5000/certs/',
    TIDAL_GOOGLE_FLOW_MS: '1500',
    TIDAL_NTFY_URL: 'https://ntfy.example.test/tidal/', TIDAL_NTFY_TOKEN: 'tk_secret',
  })
  assert.equal(c.dataDir, path.resolve('/srv/tidal')); assert.equal(c.port, 9001); assert.equal(c.host, '0.0.0.0')
  assert.equal(c.adminUsername, 'boss'); assert.equal(c.bootstrapPassword, 'first-start-password'); assert.equal(c.syncKey, 's'.repeat(32))
  assert.equal(c.publicUrl, 'https://tidal.example.test'); assert.equal(c.flashcardsUrl, 'https://flashcards.example.test')
  assert.equal(c.timeZone, 'America/New_York')
  assert.deepEqual(c.google, {
    clientId: 'client-id', clientSecret: 'client-secret',
    authUrl: 'http://127.0.0.1:5000/auth', tokenUrl: 'http://127.0.0.1:5000/token', certsUrl: 'http://127.0.0.1:5000/certs', flowMs: 1500,
  })
  assert.deepEqual(c.ntfy, { url: 'https://ntfy.example.test/tidal', token: 'tk_secret' })
})

test('Google uses its own addresses and ten minutes unless told otherwise; ntfy needs no token', () => {
  const c = loadConfig({
    TIDAL_GOOGLE_CLIENT_ID: 'id', TIDAL_GOOGLE_CLIENT_SECRET: 'secret', TIDAL_PUBLIC_URL: 'https://tidal.example.test',
    TIDAL_NTFY_URL: 'https://ntfy.example.test/tidal',
  })
  assert.equal(c.google.authUrl, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(c.google.tokenUrl, 'https://oauth2.googleapis.com/token')
  assert.equal(c.google.certsUrl, 'https://www.googleapis.com/oauth2/v3/certs')
  assert.equal(c.google.flowMs, 600000)
  assert.equal(c.ntfy.token, '')
})

test('a blank setting counts as not set, and a token on its own starts no notifications', () => {
  const c = loadConfig({
    PORT: '', HOST: '', TIDAL_DATA: '', TIDAL_TIME_ZONE: '', TIDAL_SYNC_KEY: '',
    TIDAL_GOOGLE_CLIENT_ID: '', TIDAL_GOOGLE_CLIENT_SECRET: '', TIDAL_NTFY_URL: '', TIDAL_NTFY_TOKEN: 'no-address-to-use-it-with',
  })
  assert.equal(c.port, 8790); assert.equal(c.host, '127.0.0.1'); assert.equal(c.dataDir, path.join(ROOT, 'data'))
  assert.equal(c.timeZone, 'Europe/London'); assert.equal(c.syncKey, '')
  assert.equal(c.google, null); assert.equal(c.ntfy, null)
})

test('loadConfig refuses bad settings', () => {
  assert.throws(() => loadConfig({ TIDAL_SYNC_KEY: 'short' }), /at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_GOOGLE_CLIENT_ID: 'x' }), /Google sign-in needs TIDAL_GOOGLE_CLIENT_ID, TIDAL_GOOGLE_CLIENT_SECRET and TIDAL_PUBLIC_URL/)
  assert.throws(() => loadConfig({ TIDAL_TIME_ZONE: 'Mars/Base' }), /not a time zone/)
})

test('loadConfig refuses a port or a Google flow time that is not a whole number, and half a Google set-up', () => {
  for (const PORT of ['abc', '0', '70000', '-1', '80.5', '8 0']) assert.throws(() => loadConfig({ PORT }), /PORT must be/, PORT)
  const google = { TIDAL_GOOGLE_CLIENT_ID: 'id', TIDAL_GOOGLE_CLIENT_SECRET: 'secret', TIDAL_PUBLIC_URL: 'https://tidal.example.test' }
  for (const TIDAL_GOOGLE_FLOW_MS of ['soon', '0', '-5', '1.5']) {
    assert.throws(() => loadConfig({ ...google, TIDAL_GOOGLE_FLOW_MS }), /TIDAL_GOOGLE_FLOW_MS must be/, TIDAL_GOOGLE_FLOW_MS)
  }
  // The secret alone, or both without Tidal's public address, is half a set-up; all three together is fine.
  assert.throws(() => loadConfig({ TIDAL_GOOGLE_CLIENT_SECRET: 'secret' }), /Google sign-in needs/)
  assert.throws(() => loadConfig({ TIDAL_GOOGLE_CLIENT_ID: 'id', TIDAL_GOOGLE_CLIENT_SECRET: 'secret' }), /Google sign-in needs/)
  assert.ok(loadConfig(google).google)
})

test('loadConfig refuses an admin username that is not an allowed username, with what to fix', () => {
  for (const TIDAL_ADMIN_USERNAME of ['ab', 'x'.repeat(25), 'two words', 'émile', 'a/b']) {
    assert.throws(() => loadConfig({ TIDAL_ADMIN_USERNAME }),
      { message: 'TIDAL_ADMIN_USERNAME must be 3 to 24 letters, digits, dots, dashes or underscores.' }, TIDAL_ADMIN_USERNAME)
  }
  assert.equal(loadConfig({ TIDAL_ADMIN_USERNAME: 'Boss.1_x-y' }).adminUsername, 'Boss.1_x-y')
})

test('loadConfig reads the two apps, their addresses without trailing slashes', () => {
  const c = loadConfig({ TIDAL_NOTES_URL: 'https://notes.example/', TIDAL_NOTES_KEY: 'n'.repeat(40),
    TIDAL_FLASHCARDS_URL: 'https://flashcards.example', TIDAL_FLASHCARDS_KEY: 'f'.repeat(40) })
  assert.deepEqual(c.apps.notes, { id: 'notes', name: 'Notes', url: 'https://notes.example', key: 'n'.repeat(40) })
  assert.deepEqual(c.apps.flashcards, { id: 'flashcards', name: 'GetFlashed', url: 'https://flashcards.example', key: 'f'.repeat(40) })
  assert.equal(canSignIn(c.apps.notes), true)
})

test('an app with no address or no key cannot sign in, and nothing set means neither can', () => {
  assert.equal(canSignIn(loadConfig({ TIDAL_NOTES_KEY: 'n'.repeat(40) }).apps.notes), false)
  assert.equal(canSignIn(loadConfig({ TIDAL_NOTES_URL: 'https://notes.example' }).apps.notes), false)
  assert.deepEqual(loadConfig({}).apps.flashcards, { id: 'flashcards', name: 'GetFlashed', url: '', key: '' })
})

test('loadConfig refuses a short app key, one key for both apps, or an app key that is the sync key', () => {
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'short' }), /TIDAL_NOTES_KEY must be at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_FLASHCARDS_KEY: 'short' }), /TIDAL_FLASHCARDS_KEY must be at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'x'.repeat(40), TIDAL_FLASHCARDS_KEY: 'x'.repeat(40) }), /TIDAL_NOTES_KEY and TIDAL_FLASHCARDS_KEY must be different/)
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'x'.repeat(40), TIDAL_SYNC_KEY: 'x'.repeat(40) }), /TIDAL_NOTES_KEY must be different from TIDAL_SYNC_KEY/)
  assert.throws(() => loadConfig({ TIDAL_FLASHCARDS_KEY: 'x'.repeat(40), TIDAL_SYNC_KEY: 'x'.repeat(40) }), /TIDAL_FLASHCARDS_KEY must be different from TIDAL_SYNC_KEY/)
})

test('loadConfig refuses an app address that is not http or https, or carries a query, a fragment or a sign-in', () => {
  for (const TIDAL_NOTES_URL of ['notes.example', 'ftp://notes.example', 'https://notes.example/?a=1', 'https://notes.example/#x', 'https://', 'https://notes.example?', 'https://notes.example/#', 'https://notes.example/path?', 'https://user@notes.example', 'https://user:pass@notes.example', 'https://:pass@notes.example']) {
    assert.throws(() => loadConfig({ TIDAL_NOTES_URL }), /TIDAL_NOTES_URL must be an http or https address with no query, fragment or sign-in/, TIDAL_NOTES_URL)
  }
})

test('loadConfig reads Blank as the third app: its address without trailing slashes, its own key, and the apps in the order Notes, GetFlashed, Blank', () => {
  const c = loadConfig({ TIDAL_BLANK_URL: 'https://blank.example//', TIDAL_BLANK_KEY: 'b'.repeat(40) })
  assert.deepEqual(c.apps.blank, { id: 'blank', name: 'Blank', url: 'https://blank.example', key: 'b'.repeat(40) })
  assert.equal(canSignIn(c.apps.blank), true)
  assert.deepEqual(Object.keys(c.apps), ['notes', 'flashcards', 'blank'])
  assert.deepEqual(Object.values(c.apps).map((app) => app.name), ['Notes', 'GetFlashed', 'Blank'])
  assert.deepEqual(Object.keys(APP_NAMES), ['notes', 'flashcards', 'blank'])
})

test('Blank with no address or no key cannot sign in, and nothing set means it cannot either', () => {
  assert.equal(canSignIn(loadConfig({ TIDAL_BLANK_KEY: 'b'.repeat(40) }).apps.blank), false)
  assert.equal(canSignIn(loadConfig({ TIDAL_BLANK_URL: 'https://blank.example' }).apps.blank), false)
  assert.deepEqual(loadConfig({}).apps.blank, { id: 'blank', name: 'Blank', url: '', key: '' })
})

test('loadConfig refuses a Blank key shorter than 32 characters', () => {
  assert.throws(() => loadConfig({ TIDAL_BLANK_KEY: 'short' }), { message: 'TIDAL_BLANK_KEY must be at least 32 characters.' })
  assert.throws(() => loadConfig({ TIDAL_BLANK_KEY: 'b'.repeat(31) }), /TIDAL_BLANK_KEY must be at least 32 characters/)
  assert.equal(loadConfig({ TIDAL_BLANK_KEY: 'b'.repeat(32) }).apps.blank.key, 'b'.repeat(32))
})

test("loadConfig refuses a Blank key that is Notes' key", () => {
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'x'.repeat(40), TIDAL_BLANK_KEY: 'x'.repeat(40) }), { message: 'TIDAL_NOTES_KEY and TIDAL_BLANK_KEY must be different.' })
})

test("loadConfig refuses a Blank key that is GetFlashed's key", () => {
  assert.throws(() => loadConfig({ TIDAL_FLASHCARDS_KEY: 'x'.repeat(40), TIDAL_BLANK_KEY: 'x'.repeat(40) }), { message: 'TIDAL_FLASHCARDS_KEY and TIDAL_BLANK_KEY must be different.' })
})

test('loadConfig refuses a Blank key that is the sync key', () => {
  assert.throws(() => loadConfig({ TIDAL_BLANK_KEY: 'x'.repeat(40), TIDAL_SYNC_KEY: 'x'.repeat(40) }), { message: 'TIDAL_BLANK_KEY must be different from TIDAL_SYNC_KEY.' })
})

test('three different keys, and a key left unset beside another that is set, are fine', () => {
  const c = loadConfig({ TIDAL_NOTES_KEY: 'n'.repeat(40), TIDAL_FLASHCARDS_KEY: 'f'.repeat(40), TIDAL_BLANK_KEY: 'b'.repeat(40), TIDAL_SYNC_KEY: 'k'.repeat(40) })
  assert.deepEqual(Object.values(c.apps).map((app) => app.key), ['n'.repeat(40), 'f'.repeat(40), 'b'.repeat(40)])
  // An unset key is never "the same" as another unset key.
  assert.equal(loadConfig({ TIDAL_BLANK_KEY: 'b'.repeat(40) }).apps.notes.key, '')
  assert.equal(loadConfig({ TIDAL_SYNC_KEY: 'k'.repeat(40) }).apps.blank.key, '')
})

test('loadConfig refuses a Blank address that is not http or https, or carries a query, a fragment or a sign-in', () => {
  for (const TIDAL_BLANK_URL of ['blank.example', 'ftp://blank.example', 'https://blank.example/?a=1', 'https://blank.example/#x', 'https://', 'https://blank.example?', 'https://blank.example/#', 'https://user@blank.example', 'https://user:pass@blank.example']) {
    assert.throws(() => loadConfig({ TIDAL_BLANK_URL }), /TIDAL_BLANK_URL must be an http or https address with no query, fragment or sign-in/, TIDAL_BLANK_URL)
  }
})

// This must be the first test in the file to load ./helpers.mjs: the module is cached, so an earlier import would read the
// environment before the shell values below are set, and this test would no longer exercise the filter.
test("a server under test takes none of Tidal's settings from the shell the tests run in", async () => {
  // As a shell might have them: another admin's username, and Tidal's and GetFlashed's public addresses. They are set before the
  // helpers are loaded, which is when the helpers read the environment.
  const shell = { TIDAL_ADMIN_USERNAME: 'someone-else', TIDAL_PUBLIC_URL: 'https://tidal.example.test', FLASHCARDS_PUBLIC_URL: 'https://flashcards.example.test' }
  Object.assign(process.env, shell)
  try {
    const { startServer, SYNC_KEY } = await import('./helpers.mjs')
    const t = await startServer()   // it signs in as nathaniel, which the shell's admin would not be
    try {
      const res = await fetch(`${t.base}/internal/timer?app=notes`, { headers: { Authorization: `Bearer ${SYNC_KEY}` } })
      const { url, flashcardsUrl } = await res.json()
      assert.equal(url, null); assert.equal(flashcardsUrl, null)
    } finally {
      await t.stop()
    }
  } finally {
    for (const name of Object.keys(shell)) delete process.env[name]
  }
})

test('a server whose app keys are wrong does not start, and says why', async () => {
  const { startServer } = await import('./helpers.mjs')
  await assert.rejects(startServer({ env: { TIDAL_FLASHCARDS_KEY: 'n'.repeat(40) } }), /TIDAL_NOTES_KEY and TIDAL_FLASHCARDS_KEY must be different/)
})

test("a server whose Blank key is short, or is another app's key or the sync key, does not start, and says which setting", async () => {
  const { startServer, NOTES_KEY, FLASHCARDS_KEY, SYNC_KEY } = await import('./helpers.mjs')
  const cases = [
    ['too short', 'short', 'TIDAL_BLANK_KEY must be at least 32 characters.'],
    ["Notes' key", NOTES_KEY, 'TIDAL_NOTES_KEY and TIDAL_BLANK_KEY must be different.'],
    ["GetFlashed's key", FLASHCARDS_KEY, 'TIDAL_FLASHCARDS_KEY and TIDAL_BLANK_KEY must be different.'],
    ['the sync key', SYNC_KEY, 'TIDAL_BLANK_KEY must be different from TIDAL_SYNC_KEY.'],
  ]
  for (const [what, TIDAL_BLANK_KEY, line] of cases) {
    // A server that does start is stopped again, so that a failure here leaves nothing running.
    let refusal = null
    try {
      await (await startServer({ env: { TIDAL_BLANK_KEY } })).stop()
    } catch (err) {
      refusal = err.message
    }
    assert.notEqual(refusal, null, `${what}: the server started`)
    // The server prints the one line and stops; the line is the last thing it printed.
    assert.ok(refusal.startsWith('server exited early (1)') && refusal.endsWith(`${line}\n`), `${what}: ${refusal}`)
  }
})

/* ---------- Database ---------- */

test('openDatabase creates the schema once and keeps data', () => {
  const file = tempFile()
  const db = openDatabase(file); setSetting(db, 'account_limit', '100'); db.close()
  const again = openDatabase(file)
  assert.equal(getSetting(again, 'account_limit', '0'), '100')
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 2)
  again.close()
})

test('openDatabase makes the eight tables and turns on write-ahead logging and foreign keys', () => {
  const db = openDatabase(tempFile())
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name)
  assert.deepEqual(tables, ['config', 'connect_codes', 'deleted_accounts', 'grants', 'identities', 'login_sessions', 'user_state', 'users'])
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal')
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
  db.close()
})

test('the tables refuse bad rows, and a person\'s rows go with the person', () => {
  const db = openDatabase(tempFile())
  const addUser = db.prepare('INSERT INTO users (id, username, username_key, display_name, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  addUser.run('u1', 'Sam', 'sam', 'Sam', 'user', 'pending', 1)
  assert.throws(() => addUser.run('u2', 'SAM', 'sam', 'SAM', 'user', 'pending', 2), /UNIQUE constraint failed: users.username_key/)
  assert.throws(() => addUser.run('u3', 'Kim', 'kim', 'Kim', 'owner', 'pending', 3), /CHECK constraint failed/)
  assert.throws(() => addUser.run('u3', 'Kim', 'kim', 'Kim', 'user', 'banned', 3), /CHECK constraint failed/)
  // Rows that belong to a person need that person to exist.
  assert.throws(() => db.prepare("INSERT INTO user_state (user_id, rev, json) VALUES ('nobody', 0, '{}')").run(), /FOREIGN KEY constraint failed/)

  // A sign-in says how it began, password or Google, and nothing else.
  const addSignIn = db.prepare('INSERT INTO login_sessions (token_hash, user_id, method, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, 1, 1, 9)')
  assert.throws(() => addSignIn.run('h0', 'u1', 'magic'), /CHECK constraint failed/)
  assert.throws(() => addSignIn.run('h0', 'u1', null), /NOT NULL constraint failed: login_sessions.method/)
  assert.throws(() => db.prepare("INSERT INTO login_sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES ('h0', 'u1', 1, 1, 9)").run(),
    /NOT NULL constraint failed: login_sessions.method/)

  db.prepare("INSERT INTO identities (provider, subject, user_id, created_at) VALUES ('google', 'g1', 'u1', 1)").run()
  addSignIn.run('h1', 'u1', 'password')
  addSignIn.run('h2', 'u1', 'google')
  db.prepare("INSERT INTO user_state (user_id, rev, json) VALUES ('u1', 0, '{}')").run()
  db.prepare("DELETE FROM users WHERE id = 'u1'").run()
  for (const table of ['identities', 'login_sessions', 'user_state']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table)
  }
  db.close()
})

test('a missing setting gives the fallback, a new value replaces the old, and only text is saved', () => {
  const db = openDatabase(tempFile())
  assert.equal(getSetting(db, 'account_limit', '100'), '100')
  setSetting(db, 'account_limit', '5'); setSetting(db, 'account_limit', '7')
  assert.equal(getSetting(db, 'account_limit', '100'), '7')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM config').get().n, 1)
  // SQLite would keep the number 5 as the text "5.0", so it is refused rather than saved wrongly.
  assert.throws(() => setSetting(db, 'account_limit', 5), TypeError)
  assert.equal(getSetting(db, 'account_limit', '100'), '7')
  db.close()
})

test('a set-up that fails part-way leaves nothing half made', () => {
  const file = tempFile()
  // Someone else's database, with a table called config already in it, so creating Tidal's tables must fail.
  const other = new DatabaseSync(file); other.exec('CREATE TABLE config (note TEXT)'); other.close()
  assert.throws(() => openDatabase(file), /already exists/)
  const check = new DatabaseSync(file, { readOnly: true })
  const tables = check.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
  assert.deepEqual(tables, ['config'], 'none of Tidal\'s other tables were kept')
  assert.equal(check.prepare('PRAGMA user_version').get().user_version, 0)
  check.close()
})

test('openDatabase refuses a file from a newer Tidal and leaves it as it was', () => {
  const file = tempFile()
  openDatabase(file).close()
  const newer = new DatabaseSync(file); newer.exec('PRAGMA user_version = 3'); newer.close()
  assert.throws(() => openDatabase(file), /newer Tidal/)
  const check = new DatabaseSync(file, { readOnly: true })
  assert.equal(check.prepare('PRAGMA user_version').get().user_version, 3)
  check.close()
})

test('deleting an account takes its codes but keeps its grants', () => {
  const db = openDatabase(tempFile())
  db.prepare("INSERT INTO users (id, username, username_key, display_name, role, status, created_at) VALUES ('u1', 'Sam', 'sam', 'Sam', 'user', 'approved', 1)").run()
  db.prepare("INSERT INTO connect_codes (code_hash, app, user_id, challenge, created_at, expires_at) VALUES ('c1', 'notes', 'u1', 'x', 1, 9)").run()
  db.prepare("INSERT INTO grants (grant_hash, app, user_id, created_at, last_used_at) VALUES ('g1', 'notes', 'u1', 1, 1)").run()
  db.prepare("DELETE FROM users WHERE id = 'u1'").run()
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM connect_codes').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM grants').get().n, 1)
  db.close()
})
