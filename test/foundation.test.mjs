import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig, canSignIn, APP_NAMES } from '../server/config.mjs'
import { openDatabase, getSetting, setSetting } from '../server/db.mjs'
import { createUser } from '../server/accounts.mjs'
import { createCode, takeCode, issueGrant, checkGrant, revokeGrants } from '../server/connect.mjs'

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
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 3)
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
  const newer = new DatabaseSync(file); newer.exec('PRAGMA user_version = 4'); newer.close()
  assert.throws(() => openDatabase(file), /newer Tidal/)
  const check = new DatabaseSync(file, { readOnly: true })
  assert.equal(check.prepare('PRAGMA user_version').get().user_version, 4)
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

/* ---------- A version-2 file made before Blank was added ---------- */

// Migration 2 was edited in place to name Blank, so a version-2 file made before that (the accounts preview's) still has two apps in
// the CHECKs of connect_codes and grants, and is never migrated again. Only those two tables differ (239cb30 has them), so such a
// file is today's schema with these two made again from the old text. An index and a trigger that someone added to them (the last
// two lines) stand for anything else attached to the tables.
const OLD_APP_TABLES = `
  DROP TABLE connect_codes;
  DROP TABLE grants;
  CREATE TABLE connect_codes (
    code_hash TEXT PRIMARY KEY,
    app TEXT NOT NULL CHECK (app IN ('notes','flashcards')),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    challenge TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE grants (
    grant_hash TEXT PRIMARY KEY,
    app TEXT NOT NULL CHECK (app IN ('notes','flashcards')),
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    revoked_at INTEGER,
    revoked_reason TEXT CHECK (revoked_reason IN ('revoked','declined','deleted'))
  );
  CREATE INDEX grants_by_account ON grants (user_id, app);
  CREATE INDEX grants_by_app ON grants (app, revoked_at);
  CREATE TRIGGER codes_taken AFTER DELETE ON connect_codes BEGIN SELECT 1; END;
`
const T = 1_800_000_000_000
const sqlOf = (db, name) => db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name).sql
const hasBlank = (db, name) => sqlOf(db, name).includes("'blank'")

/** Reads a file without changing it: `work` is given the connection. */
function reading(file, work) {
  const db = new DatabaseSync(file, { readOnly: true })
  try { return work(db) } finally { db.close() }
}
/** Every object in a file's schema except users, which migration 3 changes when such a file is opened (the version is checked apart). */
const schemaOf = (file) => reading(file, (db) => ({
  schema: db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE tbl_name <> 'users' ORDER BY type, name").all().map((row) => ({ ...row })),
}))
/** Takes a file made by today's code back to what version 2 was: no ai_key_enc column and the version 2 (on a connection of its own). */
const asVersion2 = (db) => db.exec('ALTER TABLE users DROP COLUMN ai_key_enc; PRAGMA user_version = 2')
/** The schema, and every row of the two tables the repair rebuilds. */
const snapshot = (file) => ({
  ...schemaOf(file),
  ...reading(file, (db) => ({
    grants: db.prepare('SELECT * FROM grants ORDER BY grant_hash').all().map((row) => ({ ...row })),
    codes: db.prepare('SELECT * FROM connect_codes ORDER BY code_hash').all().map((row) => ({ ...row })),
  })),
})

/** A version-2 file whose two tables (and what hangs on them) are made from `tables`, with nothing in them. */
function fileWith(tables) {
  const file = tempFile()
  openDatabase(file).close()
  const made = new DatabaseSync(file)
  asVersion2(made)
  made.exec(tables)
  made.close()
  return file
}

/**
 * A version-2 file the way 239cb30 made it, with Sam's Notes and GetFlashed grants and a Notes code for him, and Lee's Notes grant,
 * ended. Made with the real connect.mjs on a connection that never went through openDatabase, so nothing has repaired it.
 */
function oldVersion2File() {
  const file = tempFile()
  openDatabase(file).close()
  const old = new DatabaseSync(file)
  old.exec('PRAGMA foreign_keys = ON')
  asVersion2(old)
  old.exec(OLD_APP_TABLES)
  const sam = createUser(old, { username: 'sam', status: 'approved', now: T })
  const lee = createUser(old, { username: 'lee', status: 'approved', now: T })
  const verifier = crypto.randomBytes(32).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const notesGrant = issueGrant(old, { app: 'notes', userId: sam.id, now: T })
  const flashGrant = issueGrant(old, { app: 'flashcards', userId: sam.id, now: T })
  const notesCode = createCode(old, { app: 'notes', userId: sam.id, challenge, now: T })
  const leeGrant = issueGrant(old, { app: 'notes', userId: lee.id, now: T })
  revokeGrants(old, lee.id, 'revoked', T + 5)
  old.close()
  return { file, sam, lee, verifier, challenge, notesGrant, flashGrant, notesCode, leeGrant }
}

test('a version-2 file made before Blank was added is repaired when it is opened: its grants and codes stay, and Blank can sign in', (t) => {
  const { file, sam, lee, verifier, challenge, notesGrant, flashGrant, notesCode, leeGrant } = oldVersion2File()
  // As it was made: the CHECKs name two apps, so Blank could not even make a code or a grant.
  const old = new DatabaseSync(file)
  assert.ok(!hasBlank(old, 'grants') && !hasBlank(old, 'connect_codes'))
  assert.throws(() => createCode(old, { app: 'blank', userId: sam.id, challenge, now: T }), /CHECK constraint failed/)
  assert.throws(() => issueGrant(old, { app: 'blank', userId: sam.id, now: T }), /CHECK constraint failed/)
  old.close()
  const before = snapshot(file)
  assert.equal(before.grants.length, 3); assert.equal(before.codes.length, 1)

  const log = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  const db = openDatabase(file)
  // One plain line says what was done, and nothing else is said.
  assert.equal(log.mock.callCount(), 1); assert.equal(warn.mock.callCount(), 0)
  assert.match(log.mock.calls[0].arguments.join(' '), /Blank/)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3, 'brought on to version 3 after the repair')

  // The two tables, and the index, are now exactly what migration 2 makes today.
  const fresh = openDatabase(tempFile())
  for (const name of ['connect_codes', 'grants', 'grants_by_account']) assert.equal(sqlOf(db, name), sqlOf(fresh, name), name)
  fresh.close()
  assert.deepEqual(db.prepare('PRAGMA index_info(grants_by_account)').all().map((c) => c.name), ['user_id', 'app'])

  // Every grant and code is as it was: the ended grant still ended for its reason, the code still good. So is anything else attached.
  const after = snapshot(file)
  assert.deepEqual(after.grants, before.grants); assert.deepEqual(after.codes, before.codes)
  for (const name of ['grants_by_app', 'codes_taken']) {
    const was = before.schema.find((row) => row.name === name)
    assert.ok(was, name); assert.deepEqual(after.schema.find((row) => row.name === name), was, name)
  }
  assert.equal(checkGrant(db, { app: 'notes', grant: notesGrant, now: T + 10 }).user.id, sam.id)
  assert.equal(checkGrant(db, { app: 'flashcards', grant: flashGrant, now: T + 10 }).user.id, sam.id)
  assert.equal(checkGrant(db, { app: 'flashcards', grant: notesGrant, now: T + 10 }).status, 401, 'a Notes grant is still no good to GetFlashed')
  assert.deepEqual(checkGrant(db, { app: 'notes', grant: leeGrant, now: T + 10 }), { status: 403, body: { error: 'grant_ended', reason: 'revoked' } })
  assert.equal(takeCode(db, { app: 'notes', code: notesCode, codeVerifier: verifier, now: T + 10 }), sam.id)

  // Blank can sign in now (a code, its swap, a grant), and the tables still refuse an app that is none of the three.
  const blankCode = createCode(db, { app: 'blank', userId: sam.id, challenge, now: T + 20 })
  assert.equal(takeCode(db, { app: 'blank', code: blankCode, codeVerifier: verifier, now: T + 21 }), sam.id)
  const blankGrant = issueGrant(db, { app: 'blank', userId: lee.id, now: T + 20 })
  assert.equal(checkGrant(db, { app: 'blank', grant: blankGrant, now: T + 21 }).user.id, lee.id)
  assert.equal(checkGrant(db, { app: 'notes', grant: blankGrant, now: T + 21 }).status, 401, "Blank's grant is no good to Notes")
  assert.throws(() => issueGrant(db, { app: 'mail', userId: sam.id, now: T }), /CHECK constraint failed/)
  assert.throws(() => createCode(db, { app: 'mail', userId: sam.id, challenge, now: T }), /CHECK constraint failed/)

  // As before, a person's codes go with the person and their grants stay.
  createCode(db, { app: 'notes', userId: sam.id, challenge, now: T + 30 })
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM connect_codes WHERE user_id = ?').get(sam.id).n, 1)
  db.prepare('DELETE FROM users WHERE id = ?').run(sam.id)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM connect_codes WHERE user_id = ?').get(sam.id).n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM grants WHERE user_id = ?').get(sam.id).n, 2)
  db.close()
})

test('a server started on such a file repairs it, says so once, keeps the Notes sign-in and lets Blank sign in', async () => {
  const { startServer, NOTES_KEY } = await import('./helpers.mjs')
  const t = await startServer()
  try {
    const sam = await t.approved('sam')
    const notes = await t.signInApp(sam.cookie, 'notes')
    await t.halt()
    // Stopped, the file goes back to what the accounts branch made: the same grant, in a table that names two apps.
    const old = new DatabaseSync(path.join(t.dir, 'tidal.db'))
    asVersion2(old)
    old.exec('CREATE TEMP TABLE kept AS SELECT * FROM grants')
    old.exec(OLD_APP_TABLES)
    old.exec('INSERT INTO grants SELECT * FROM kept')
    old.close()
    await t.restart()
    assert.equal(t.logs().match(/Rebuilt connect_codes and grants/g)?.length, 1, t.logs())
    assert.equal((await t.internalCall('GET', '/account', { key: NOTES_KEY, grant: notes.grant })).status, 200, "Notes' grant still works")
    const blank = await t.signInApp(sam.cookie, 'blank')
    assert.equal(blank.account.username, 'sam')
    await t.restart()
    assert.ok(!t.logs().includes('Rebuilt'), 'the next start has nothing to say')
  } finally {
    await t.stop()
  }
})

test('opening a repaired file again changes nothing and says nothing', (t) => {
  const { file } = oldVersion2File()
  t.mock.method(console, 'log', () => {})
  openDatabase(file).close()
  const repaired = snapshot(file)
  assert.ok(repaired.schema.every((row) => !['grants', 'connect_codes'].includes(row.name) || row.sql.includes("'blank'")), 'the first open repaired it')

  const log = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  openDatabase(file).close()
  openDatabase(file).close()
  assert.deepEqual(snapshot(file), repaired)
  assert.equal(log.mock.callCount(), 0); assert.equal(warn.mock.callCount(), 0)
})

test('a new database, and a version-1 one, still get their tables from migration 2, with nothing to repair', (t) => {
  const log = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  const fresh = openDatabase(tempFile())
  assert.ok(hasBlank(fresh, 'grants') && hasBlank(fresh, 'connect_codes'))
  fresh.close()

  // A version-1 file is a version-3 one without the three tables migration 2 adds and the column migration 3 adds (which is what accounts-down.mjs leaves).
  const file = tempFile()
  const first = openDatabase(file)
  createUser(first, { username: 'sam', status: 'approved', now: T })
  first.exec('ALTER TABLE users DROP COLUMN ai_key_enc; DROP TABLE grants; DROP TABLE connect_codes; DROP TABLE deleted_accounts; PRAGMA user_version = 1')
  first.close()
  const again = openDatabase(file)
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 3)
  assert.ok(hasBlank(again, 'grants') && hasBlank(again, 'connect_codes'))
  assert.deepEqual(again.prepare('SELECT username FROM users').all().map((row) => row.username), ['sam'], 'what it held is kept')
  assert.equal(again.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('grants_by_account', 'deleted_accounts')").get().n, 2)
  again.close()
  assert.equal(log.mock.callCount(), 0); assert.equal(warn.mock.callCount(), 0)
})

test('a repair that cannot be done is one line in the log and never stops the start', (t) => {
  const file = tempFile()
  // A version 2 with the old two-app CHECK in a grants table that is nothing like one: there is no way to copy what it holds.
  openDatabase(file).close()
  const odd = new DatabaseSync(file)
  asVersion2(odd)
  odd.exec("DROP TABLE grants; CREATE TABLE grants (app TEXT CHECK (app IN ('notes','flashcards')))")
  odd.close()
  const before = schemaOf(file)
  const log = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  const db = openDatabase(file)
  assert.equal(log.mock.callCount(), 0); assert.equal(warn.mock.callCount(), 1)
  const line = warn.mock.calls[0].arguments.join(' ')
  assert.ok(/Blank/.test(line) && /grants/.test(line) && !line.includes('\n'), line)
  db.close()
  assert.deepEqual(schemaOf(file), before, 'the file is as it was: all of the repair or none of it')
})

test("the old two-app list is found however it was spaced, as SQLite keeps a table's text as it was written", (t) => {
  // The same old file, with each CHECK spread over lines and spaced out.
  const spaced = OLD_APP_TABLES.replaceAll("CHECK (app IN ('notes','flashcards'))", "CHECK (\n      app   IN ( 'notes' ,\n\t'flashcards' )\n    )")
  assert.notEqual(spaced, OLD_APP_TABLES)
  const file = fileWith(spaced)
  const before = schemaOf(file)
  assert.ok(before.schema.find((row) => row.name === 'grants').sql.includes("'notes' ,\n\t'flashcards' )"), 'kept as it was written')
  const log = t.mock.method(console, 'log', () => {})
  const db = openDatabase(file)
  assert.equal(log.mock.callCount(), 1)
  assert.ok(hasBlank(db, 'connect_codes') && hasBlank(db, 'grants'))
  db.close()
})

test('a table whose CHECK names neither the old two-app list nor Blank is left alone: no repair, nothing in the log', (t) => {
  // Not what 239cb30 made, so not the repair's business: say, a later version that changed the list.
  const log = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  for (const list of ["'notes'", "'notes','mail'", "'notes','flashcards','mail'", "'flashcards','notes'", "'NOTES','FLASHCARDS'"]) {
    const file = fileWith(OLD_APP_TABLES.replaceAll("('notes','flashcards')", `(${list})`))
    const before = snapshot(file)
    assert.ok(before.schema.every((row) => !row.sql?.includes("'blank'")), list)
    openDatabase(file).close()
    assert.deepEqual(snapshot(file), before, list)
  }
  // The same words about another column are not an app list either.
  const other = fileWith(OLD_APP_TABLES.replaceAll('CHECK (app IN', 'CHECK (user_id IN'))
  const before = snapshot(other)
  openDatabase(other).close()
  assert.deepEqual(snapshot(other), before)
  assert.equal(log.mock.callCount(), 0); assert.equal(warn.mock.callCount(), 0)
})

test('each of the two tables is judged by itself', (t) => {
  // connect_codes as 239cb30 made it, grants with a list of its own.
  const parts = OLD_APP_TABLES.split("('notes','flashcards')")
  assert.equal(parts.length, 3)
  const file = fileWith(`${parts[0]}('notes','flashcards')${parts[1]}('notes','mail')${parts[2]}`)
  const grants = schemaOf(file).schema.find((row) => row.name === 'grants')
  const log = t.mock.method(console, 'log', () => {})
  const db = openDatabase(file)
  assert.equal(log.mock.callCount(), 1)
  assert.match(log.mock.calls[0].arguments.join(' '), /^Rebuilt connect_codes in /)
  assert.ok(hasBlank(db, 'connect_codes'))
  assert.equal(sqlOf(db, 'grants'), grants.sql, 'grants is as it was')
  db.close()
})

test('no table refers to connect_codes or grants, so rebuilding them takes no foreign-key care', () => {
  // If a later migration adds a table that does, the repair has to follow SQLite's order for it (foreign keys off outside the
  // transaction, foreign_key_check before the commit): this test is where that is noticed.
  const db = openDatabase(tempFile())
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
  for (const table of tables) {
    const parents = db.prepare(`PRAGMA foreign_key_list(${table})`).all().map((row) => row.table)
    assert.ok(!parents.includes('grants') && !parents.includes('connect_codes'), `${table} refers to ${parents.join(', ')}`)
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_list(connect_codes)').all().map((row) => [row.table, row.on_delete]), [['users', 'CASCADE']])
  assert.deepEqual(db.prepare('PRAGMA foreign_key_list(grants)').all(), [])
  db.close()
})
