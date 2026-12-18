import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from '../server/config.mjs'
import { openDatabase } from '../server/db.mjs'
import { createUser } from '../server/accounts.mjs'
import { saveAiKey, readAiKey, removeAiKey, hasAiKey, encryptSecret, decryptSecret } from '../server/ai-key.mjs'

const folders = []
afterEach(() => { for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })
function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-aikey-'))
  folders.push(dir)
  return path.join(dir, 'tidal.db')
}
const dataKey = crypto.randomBytes(32)
const person = (db) => createUser(db, { username: 'sam', status: 'approved', now: 1000 }).id

test('a saved key reads back and is not stored in clear', () => {
  const db = openDatabase(tempFile())
  const id = person(db)
  assert.equal(readAiKey(db, dataKey, id), null)
  saveAiKey(db, dataKey, id, 'sk-ant-test-123')
  assert.equal(readAiKey(db, dataKey, id), 'sk-ant-test-123')
  const raw = db.prepare('SELECT ai_key_enc FROM users WHERE id = ?').get(id).ai_key_enc
  assert.ok(raw && !raw.includes('sk-ant'))
  assert.equal(decryptSecret(dataKey, encryptSecret(dataKey, 'hello')), 'hello')
  db.close()
})

test('a blob made with another data key reads as null', () => {
  const db = openDatabase(tempFile())
  const id = person(db)
  saveAiKey(db, crypto.randomBytes(32), id, 'sk-ant-test-123')
  assert.equal(readAiKey(db, dataKey, id), null)
  assert.equal(decryptSecret(dataKey, 'not a blob'), null)
  assert.equal(decryptSecret(dataKey, ''), null)
  db.close()
})

test('removeAiKey clears it and hasAiKey follows', () => {
  const db = openDatabase(tempFile())
  const id = person(db)
  assert.equal(hasAiKey(db, id), false)
  saveAiKey(db, dataKey, id, 'sk-ant-test-123')
  assert.equal(hasAiKey(db, id), true)
  removeAiKey(db, id)
  assert.equal(hasAiKey(db, id), false)
  assert.equal(readAiKey(db, dataKey, id), null)
  db.close()
})

test('migration 3 adds ai_key_enc and user_version is 3', () => {
  const file = tempFile()
  // A version 2 file: made by the current code, then taken back a step.
  const first = openDatabase(file)
  const id = person(first)
  first.exec('ALTER TABLE users DROP COLUMN ai_key_enc; PRAGMA user_version = 2')
  first.close()
  const old = new DatabaseSync(file)
  assert.equal(old.prepare('PRAGMA user_version').get().user_version, 2)
  assert.ok(!old.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'ai_key_enc'))
  old.close()
  const again = openDatabase(file)
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 3)
  assert.ok(again.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'ai_key_enc'))
  assert.equal(again.prepare('SELECT username FROM users WHERE id = ?').get(id).username, 'sam')
  again.close()
})

test('loadConfig refuses a TIDAL_DATA_KEY that is not 64 hex, and gives dataKey null when blank', () => {
  assert.equal(loadConfig({}).dataKey, null)
  assert.equal(loadConfig({ TIDAL_DATA_KEY: '' }).dataKey, null)
  const hex = crypto.randomBytes(32).toString('hex')
  const good = loadConfig({ TIDAL_DATA_KEY: hex }).dataKey
  assert.ok(Buffer.isBuffer(good) && good.length === 32 && good.toString('hex') === hex)
  for (const bad of ['abc', hex.slice(1), hex + '0', 'z'.repeat(64)]) {
    assert.throws(() => loadConfig({ TIDAL_DATA_KEY: bad }), /TIDAL_DATA_KEY must be 64 hex characters/)
  }
})

test('loadConfig reads the AI settings with defaults and limits', () => {
  const ai = loadConfig({}).ai
  assert.equal(ai.apiUrl, 'https://api.anthropic.com')
  assert.equal(ai.strongModel, 'claude-sonnet-5-5')
  assert.equal(ai.fastModel, 'claude-haiku-5-5')
  assert.equal(ai.timeoutMs, 120000)
  const set = loadConfig({ TIDAL_ANTHROPIC_API_URL: 'http://127.0.0.1:9/', TIDAL_AI_STRONG_MODEL: 'a', TIDAL_AI_FAST_MODEL: 'b', TIDAL_AI_TIMEOUT_MS: '5000' }).ai
  assert.deepEqual([set.apiUrl, set.strongModel, set.fastModel, set.timeoutMs], ['http://127.0.0.1:9', 'a', 'b', 5000])
  for (const bad of ['999', '600001', 'x']) assert.throws(() => loadConfig({ TIDAL_AI_TIMEOUT_MS: bad }), /TIDAL_AI_TIMEOUT_MS/)
})
