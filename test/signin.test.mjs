import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, PASSWORD } from './helpers.mjs'
import { hashPassword } from '../server/passwords.mjs'

const RULE = 'Use at least 8 characters, with a capital letter, a number and a special character.'
// The sign-in cookie lasts 90 days, in seconds.
const COOKIE_LIFE = 90 * 24 * 3600

// These start a server of their own, so they sit outside the shared one below.

test('the first start imports tidal.json into the admin account and leaves the file alone', async () => {
  const seed = { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }],
    sessions: [{ id: 'x1', subjectId: 's1', startTime: 1000, endTime: 61000, duration: 60, source: 'manual', detail: null }] }
  const t = await startServer({ seed })
  try {
    const before = fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8')
    assert.equal(before, JSON.stringify(seed), 'not even rewritten at the start')
    const state = (await t.api('GET', '/state')).body
    assert.equal(state.subjects[0].name, 'Maths'); assert.equal(state.sessions.length, 1)
    assert.equal(fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8'), before)
    assert.ok(t.readState().importedAt > 0, 'the import time is kept')
  } finally {
    await t.stop()
  }
})

test('a restart carries on from tidal.db: data and sign-ins are kept, and tidal.json and TIDAL_PASSWORD are not used again', async () => {
  const t = await startServer({ seed: { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }] } })
  try {
    await t.api('POST', '/subjects', { name: 'Physics' })
    await t.restart({ TIDAL_PASSWORD: 'another-password-2' })
    const state = await t.api('GET', '/state')
    assert.equal(state.status, 200, 'still signed in')
    assert.deepEqual(state.body.subjects.map((s) => s.name), ['Maths', 'Physics'])
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'another-password-2' })).status, 401)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 200)
  } finally {
    await t.stop()
  }
})

// The warning a start gives when tidal.json has changed since the first start, as it does once the earlier Tidal has run again.
const TIDAL_JSON_WARNING = /tidal\.json (changed after it was imported|was never imported).*/g
const iso = (ms) => new Date(ms).toISOString()

test('a start warns once when tidal.json changed after it was imported, changes nothing else, and is quiet while it has not', async () => {
  const t = await startServer({ seed: { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }] } })
  try {
    assert.equal(t.logs().match(TIDAL_JSON_WARNING), null, 'not at the first start, which imported it')
    await t.restart()
    assert.equal(t.logs().match(TIDAL_JSON_WARNING), null, 'nor at a later start, with tidal.json as it was imported')
    // The earlier Tidal, run again after a switch back, writes tidal.json.
    await t.halt()
    const file = path.join(t.dir, 'tidal.json')
    fs.writeFileSync(file, JSON.stringify({ subjects: [{ id: 's2', name: 'Biology', color: '#34c759', createdAt: 2, updatedAt: 2, deletedAt: null }] }))
    const saved = t.readStateText()
    await t.restart()
    assert.deepEqual(t.logs().match(TIDAL_JSON_WARNING), [
      `tidal.json changed after it was imported (imported ${iso(JSON.parse(saved).importedAt)}, changed ${iso(fs.statSync(file).mtimeMs)}); it is not imported again.`,
    ])
    assert.deepEqual((await t.api('GET', '/state')).body.subjects.map((s) => s.name), ['Maths'], 'it is not imported again')
    assert.equal(t.readStateText(), saved, 'nothing is saved')
  } finally {
    await t.stop()
  }
})

test('a start warns when tidal.json is there but the first start imported none, however old the file is', async () => {
  const t = await startServer()
  try {
    const { createdAt } = (await t.api('GET', '/me')).body.user
    await t.halt()
    // Moved in by hand, which keeps a file's own time: from before the first start.
    const file = path.join(t.dir, 'tidal.json')
    fs.writeFileSync(file, '{"subjects":[]}')
    fs.utimesSync(file, new Date(createdAt - 3600_000), new Date(createdAt - 3600_000))
    await t.restart()
    assert.deepEqual(t.logs().match(TIDAL_JSON_WARNING), [
      `tidal.json was never imported, since the first start found none (first start ${iso(createdAt)}, changed ${iso(fs.statSync(file).mtimeMs)}); it is not imported now.`,
    ])
    assert.equal(t.readState().importedAt, null); assert.equal((await t.api('GET', '/state')).body.subjects.length, 0)
  } finally {
    await t.stop()
  }
})

test('the first start needs TIDAL_PASSWORD to be 8 to 200 characters, and says why not', async () => {
  for (const [password, why] of [
    ['', 'Use a password of at least 8 characters.'], ['Seven-7', 'Use a password of at least 8 characters.'],
    ['x'.repeat(201), 'Use a password of at most 200 characters.'],
  ]) {
    await assert.rejects(startServer({ env: { TIDAL_PASSWORD: password } }),
      (err) => err.message.includes(`Set TIDAL_PASSWORD to the admin password for the first start. ${why}`), password)
  }
})

test('the first start takes the admin\'s existing password even when it fails the rule for new ones, which still holds for a change', async () => {
  const old = 'first-start-1'
  const t = await startServer({ env: { TIDAL_PASSWORD: old } })
  try {
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: old })).status, 200, 'signs in with it')
    const change = await t.api('PATCH', '/me', { currentPassword: old, newPassword: 'still-lower-1' })
    assert.equal(change.status, 400)
    assert.equal(change.body.error, RULE)
  } finally {
    await t.stop()
  }
})

test('a tidal.json that is not JSON, or not an object, stops the first start with the reason, and nothing is made', async () => {
  const NOT_JSON = "Could not read tidal.json: it isn't valid JSON; nothing was imported."
  const NOT_AN_OBJECT = 'Could not read tidal.json: it is not a JSON object; nothing was imported.'
  for (const [what, text, reason] of [
    ['cut short', '{"subjects": [', NOT_JSON], ['empty', '', NOT_JSON], ['with a stray word', '{"subjects": [Secret-Maths-7]}', NOT_JSON],
    ['an array', '[]', NOT_AN_OBJECT], ['null', 'null', NOT_AN_OBJECT], ['a string', '"subjects"', NOT_AN_OBJECT],
  ]) {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-test-'))
    try {
      fs.writeFileSync(path.join(data, 'tidal.json'), text)
      await assert.rejects(startServer({ env: { TIDAL_DATA: data } }), (err) => {
        assert.ok(err.message.includes(reason), `${what}: ${err.message}`)
        // The reason is Tidal's own words: nothing from the file is quoted in the log.
        assert.doesNotMatch(err.message, /Secret|subjects|Unexpected/, `${what}: nothing from the file`)
        assert.doesNotMatch(err.message, /^\s+at /m, `${what}: with no stack`)
        return true
      })
      const db = new DatabaseSync(path.join(data, 'tidal.db'), { readOnly: true })
      try {
        for (const table of ['users', 'user_state', 'login_sessions', 'identities', 'config']) {
          assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, `${what}: ${table}`)
        }
      } finally {
        db.close()
      }
      assert.equal(fs.readFileSync(path.join(data, 'tidal.json'), 'utf8'), text, `${what}: tidal.json is as it was`)
    } finally {
      fs.rmSync(data, { recursive: true, force: true })
    }
  }
})

test('an admin username that is not an allowed username stops the start with what to fix, not a stack', async () => {
  await assert.rejects(startServer({ env: { TIDAL_ADMIN_USERNAME: 'two words' } }), (err) => {
    assert.match(err.message, /TIDAL_ADMIN_USERNAME must be 3 to 24 letters, digits, dots, dashes or underscores\./)
    assert.doesNotMatch(err.message, /^\s+at /m, 'with no stack')
    return true
  })
})

test('the data folder is made readable by the server alone, and so are the database and its log', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-test-'))
  const data = path.join(parent, 'new', 'data')
  const t = await startServer({ env: { TIDAL_DATA: data } })
  try {
    assert.equal(fs.statSync(data).mode & 0o777, 0o700)
    for (const file of ['tidal.db', 'tidal.db-wal', 'tidal.db-shm']) assert.equal(fs.statSync(path.join(data, file)).mode & 0o777, 0o600, file)
  } finally {
    await t.stop()
    fs.rmSync(parent, { recursive: true, force: true })
  }
})

describe('with the admin signed in', () => {
  let t
  beforeEach(async () => { t = await startServer() })
  afterEach(async () => { await t.stop() })

  test('sign-in needs the right username and password', async () => {
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'wrong-password' })).status, 401)
    assert.equal((await t.post('/api/login', { username: ' Nathaniel ', password: PASSWORD })).body.status, 'approved')
  })

  test('a sign-up waits and cannot reach study data', async () => {
    const sam = await t.signup('sam', 'Sam-password-1')
    assert.equal(sam.body.status, 'pending')
    const state = await t.apiAs(sam.cookie, 'GET', '/state')
    assert.equal(state.status, 403); assert.equal(state.body.status, 'pending')
    assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.status, 'pending')
  })

  test('parallel changes to the admin state are all kept', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => t.api('POST', '/subjects', { name: `S${i}` })))
    assert.equal(t.readState().subjects.length, 10)
  })

  test('with no tidal.json the admin starts with nothing', async () => {
    const state = t.readState()
    assert.equal(state.importedAt, null); assert.equal(state.subjects.length, 0); assert.equal(state.sessions.length, 0)
  })

  test('the first start makes the admin account, and a secret for signing cookies', async () => {
    const { user } = (await t.api('GET', '/me')).body
    assert.deepEqual([user.username, user.role, user.status, user.hasPassword], ['nathaniel', 'admin', 'approved', true])
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
    try {
      assert.match(db.prepare("SELECT value FROM config WHERE key = 'cookie_secret'").get().value, /^[0-9a-f]{64}$/)
    } finally {
      db.close()
    }
  })

  test('a sign-up is told what is wrong, and its words are the waiting message', async () => {
    const sam = await t.signup('sam', 'Sam-password-1', { displayName: 'Sam K' })
    assert.equal(sam.status, 200); assert.equal(sam.body.user.displayName, 'Sam K'); assert.equal(sam.body.user.role, 'user')
    const state = await t.apiAs(sam.cookie, 'GET', '/state')
    assert.equal(state.body.error, 'Waiting for approval.')
    assert.equal((await t.signup('alex', 'short')).body.error, 'Use a password of at least 8 characters.')
    for (const password of ['alex-weak-pass-1', 'Alex-weak-pass', 'Alexweakpass1']) {
      const weak = await t.signup('alex', password)
      assert.equal(weak.status, 400); assert.equal(weak.body.error, RULE); assert.equal(weak.cookie, null)
    }
    assert.equal((await t.signup('SAM', 'Another-pass-1')).status, 409)
    const bad = await t.signup('a', 'Password-123')
    assert.equal(bad.status, 400); assert.equal(bad.cookie, null)
  })

  test('a password made before the rule still signs in', async () => {
    const old = 'old-password-1'   // no capital letter
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
    try {
      db.exec('PRAGMA busy_timeout = 5000')
      db.prepare("UPDATE users SET password_hash = ? WHERE role = 'admin'").run(await hashPassword(old))
    } finally {
      db.close()
    }
    const signedIn = await t.post('/api/login', { username: 'nathaniel', password: old })
    assert.equal(signedIn.status, 200); assert.ok(signedIn.cookie)
  })

  test('a wrong password and an unknown username get the same answer after the same wait', async () => {
    for (const attempt of [{ username: 'nathaniel', password: 'wrong-password' }, { username: 'nobody-here', password: 'wrong-password' }]) {
      const started = Date.now()
      const res = await t.post('/api/login', attempt)
      assert.ok(Date.now() - started >= 390, `${attempt.username} answered after ${Date.now() - started} ms`)
      assert.equal(res.status, 401); assert.equal(res.body.error, 'Wrong username or password.'); assert.equal(res.cookie, null)
    }
  })

  test('signing in to an account of your own does not clear the wrong guesses from your address', async () => {
    for (let i = 0; i < 4; i++) assert.equal((await t.post('/api/login', { username: 'nathaniel', password: `wrong-${i}-pass` })).status, 401)
    await t.signup('sam', 'Sam-password-1')
    assert.equal((await t.post('/api/login', { username: 'sam', password: 'Sam-password-1' })).status, 200)
    assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'wrong-4-pass' })).status, 401)
    const locked = await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })
    assert.equal(locked.status, 429); assert.equal(locked.body.error, 'Too many wrong attempts. Try again in 1 min.'); assert.equal(locked.cookie, null)
  })

  test('/me and /state send the sign-in cookie again for another 90 days', async () => {
    const { rev } = (await t.api('GET', '/state')).body
    for (const route of ['/me', '/state', `/state?rev=${rev}`]) {
      const res = await fetch(`${t.base}/api${route}`, { headers: { Cookie: t.cookie } })
      assert.equal(res.status, 200, route)
      assert.equal(res.headers.get('set-cookie'), `${t.cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_LIFE}`, route)
    }
    const https = await fetch(`${t.base}/api/me`, { headers: { Cookie: t.cookie, 'X-Forwarded-Proto': 'https' } })
    assert.match(https.headers.get('set-cookie'), /; Secure$/)
  })

  test('signing out ends the session and clears the cookie', async () => {
    const res = await fetch(`${t.base}/api/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: t.cookie }, body: '{}' })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('set-cookie'), /^tidal=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0$/)
    assert.equal((await t.api('GET', '/me')).status, 401)
  })

  test('a change refused part-way is not kept, even once the next change is saved', async () => {
    // The goal is accepted before the appearance is refused.
    const refused = await t.api('PATCH', '/settings', { dailyGoalMins: 90, appearance: 'blue' })
    assert.equal(refused.status, 400); assert.equal(refused.body.error, 'Unknown appearance.')
    assert.equal((await t.api('GET', '/state')).body.settings.dailyGoalMins, 120)
    assert.equal((await t.api('PATCH', '/settings', { appearance: 'dark' })).status, 200)
    const saved = t.readState()
    assert.equal(saved.settings.dailyGoalMins, 120); assert.equal(saved.settings.appearance, 'dark'); assert.equal(saved.goalHistory.length, 1)
  })
})
