import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { startServer, PASSWORD, NOTES_KEY } from './helpers.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../deploy/set-password.mjs')
const NEW_PASSWORD = 'A-new-password-9'

let t = null
const folders = []
afterEach(async () => {
  await t?.stop()
  t = null
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

/**
 * Runs deploy/set-password.mjs as tidal-set-password does: `args` after the script's name, `stdin` sent as it is, and the data
 * folder in TIDAL_DATA. Gives { code, output }, where output is everything it printed.
 */
function setPassword(dataDir, args, stdin) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, TIDAL_DATA: dataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.stdin.on('error', () => {})   // a script that refuses at once may not read what is sent
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
    child.stdin.end(stdin)
  })
}

// What a refused run must leave as it was: every account's password hash and every sign-in, read from the file.
function snapshot(dir) {
  const db = new DatabaseSync(path.join(dir, 'tidal.db'), { readOnly: true })
  try {
    return JSON.stringify([
      db.prepare('SELECT id, password_hash FROM users ORDER BY id').all(),
      db.prepare('SELECT token_hash FROM login_sessions ORDER BY token_hash').all(),
    ])
  } finally {
    db.close()
  }
}

const signIn = (username, password) => t.post('/api/login', { username, password })

test('the new password signs in and the old one does not, and the account is signed out on every device, whatever the case of its username', async () => {
  t = await startServer()
  const sam = await t.approved('sam')
  assert.equal((await t.api('GET', '/me')).status, 200)

  // The server keeps running, as it does when tidal-set-password is used.
  const run = await setPassword(t.dir, ['NATHANIEL'], `${NEW_PASSWORD}\n`)
  assert.equal(run.code, 0, run.output)
  assert.match(run.output, /nathaniel/)
  assert.ok(!run.output.includes(NEW_PASSWORD), 'the password is not printed')

  assert.equal((await t.api('GET', '/me')).status, 401, 'the account was signed out')
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200, 'another account was not')
  const old = await signIn('nathaniel', PASSWORD)
  assert.equal(old.status, 401); assert.equal(old.cookie, null)
  const fresh = await signIn('nathaniel', NEW_PASSWORD)
  assert.equal(fresh.status, 200); assert.ok(fresh.cookie)
  assert.equal((await t.apiAs(fresh.cookie, 'GET', '/me')).body.user.username, 'nathaniel')
})

test("a new password ends the account's app grants, as changing it in Tidal does, and no other account's", async () => {
  t = await startServer()
  const sam = await t.approved('sam')
  const adminGrant = (await t.signInApp(t.cookie)).grant
  const samGrant = (await t.signInApp(sam.cookie)).grant
  const get = (grant) => t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant })
  assert.equal((await get(adminGrant)).status, 200)

  const run = await setPassword(t.dir, ['nathaniel'], `${NEW_PASSWORD}\n`)
  assert.equal(run.code, 0, run.output)

  const ended = await get(adminGrant)
  assert.equal(ended.status, 403); assert.deepEqual(ended.body, { error: 'grant_ended', reason: 'revoked' })
  assert.equal((await get(samGrant)).status, 200, "another account's grant is kept")
})

test('the password is kept as given, apart from the line ending: spaces at its ends count, and nothing in it is interpreted', async () => {
  t = await startServer()
  const odd = '  two words, "quotes", a \\ and a $HOME 2  '
  const run = await setPassword(t.dir, ['nathaniel'], `${odd}\n`)
  assert.equal(run.code, 0, run.output)
  assert.ok(!run.output.includes(odd.trim()), 'the password is not printed')
  assert.equal((await signIn('nathaniel', odd.trim())).status, 401)
  assert.equal((await signIn('nathaniel', odd)).status, 200)
})

test('a password Tidal would refuse is refused, and nothing is changed', async () => {
  t = await startServer()
  const before = snapshot(t.dir)
  for (const password of ['short', 'x'.repeat(201), '', 'no-capital-1', 'No-number-here', 'Nospecial123']) {
    const run = await setPassword(t.dir, ['nathaniel'], `${password}\n`)
    assert.equal(run.code, 1, run.output)
    assert.match(run.output, /(Use a password of at (least|most) \d+ characters|Use at least 8 characters, with a capital letter, a number and a special character)\. Nothing was changed\./)
    if (password) assert.ok(!run.output.includes(password), 'the password is not printed')
    assert.equal(snapshot(t.dir), before)
  }
  assert.equal((await t.api('GET', '/me')).status, 200, 'the account is still signed in')
  assert.equal((await signIn('nathaniel', PASSWORD)).status, 200, 'and the old password still works')
})

test('a username with no account is refused, and nothing is changed', async () => {
  t = await startServer()
  const before = snapshot(t.dir)
  // One that nobody has, one that is not an allowed username at all, and none given.
  for (const args of [['nobody'], ['not allowed!'], ['a'], ['']]) {
    const run = await setPassword(t.dir, args, `${NEW_PASSWORD}\n`)
    assert.equal(run.code, 1, run.output)
    assert.match(run.output, /There is no account with that username\. Nothing was changed\./)
    assert.ok(!run.output.includes(NEW_PASSWORD), 'the password is not printed')
    assert.equal(snapshot(t.dir), before)
  }
  const none = await setPassword(t.dir, [], `${NEW_PASSWORD}\n`)
  assert.equal(none.code, 1, none.output); assert.match(none.output, /Usage: .*Nothing was changed\./)
  assert.equal(snapshot(t.dir), before)
  assert.equal((await signIn('nathaniel', NEW_PASSWORD)).status, 401, 'the admin did not get the password either')
})

test('the password is read from standard input and never from an argument', async () => {
  t = await startServer()
  const before = snapshot(t.dir)
  const run = await setPassword(t.dir, ['nathaniel', NEW_PASSWORD], '')
  assert.equal(run.code, 1, run.output)
  assert.match(run.output, /Nothing was changed\./)
  assert.ok(!run.output.includes(NEW_PASSWORD), 'the argument is not printed back')
  assert.equal(snapshot(t.dir), before)
  assert.equal((await signIn('nathaniel', NEW_PASSWORD)).status, 401)
})

test('it makes no database of its own: a folder with no tidal.db is refused and left as it was', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-set-password-'))
  folders.push(empty)
  const run = await setPassword(empty, ['nathaniel'], `${NEW_PASSWORD}\n`)
  assert.equal(run.code, 1, run.output)
  assert.match(run.output, /There is no tidal\.db in .*\. Start Tidal once first.*Nothing was changed\./)
  assert.deepEqual(fs.readdirSync(empty), [])

  const missing = path.join(empty, 'not-here')
  const again = await setPassword(missing, ['nathaniel'], `${NEW_PASSWORD}\n`)
  assert.equal(again.code, 1, again.output)
  assert.ok(!fs.existsSync(missing), 'a folder that was not there is not made')
})
