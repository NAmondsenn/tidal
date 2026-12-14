import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, getSetting, setSetting } from '../server/db.mjs'
import { HttpError, fail } from '../server/errors.mjs'
import { checkPassword, hashPassword, verifyPassword, temporaryPassword, DUMMY_HASH } from '../server/passwords.mjs'
import {
  normaliseUsername, checkNewUser, createUser, findUser, findUserByUsername, passwordHashOf, listUsers, setStatus, deleteUser,
  setPasswordHash, checkProfile, updateProfile, countActiveAccounts, accountLimit, setAccountLimit, usernameFromEmail,
  findUserByIdentity, linkIdentity, unlinkIdentities,
} from '../server/accounts.mjs'

// Each test gets a database of its own, in a folder of its own that is removed when the test ends.
let folder, db
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-accounts-'))
  db = openDatabase(path.join(folder, 'tidal.db'))
})
afterEach(() => {
  db.close()
  fs.rmSync(folder, { recursive: true, force: true })
})

// For assert.throws: the error must have been thrown through fail(), with this status and these words.
function refusal(status, message) {
  return (e) => {
    assert.ok(e instanceof HttpError, `expected an HttpError, got ${e}`)
    assert.equal(e.status, status); assert.equal(e.message, message)
    return true
  }
}

const BAD_USERNAME = 'Usernames are 3 to 24 letters, digits, dots, dashes or underscores.'
const NO_SUCH_ACCOUNT = 'Account not found.'

// Characters beyond ASCII, made from their code points so that this file stays plain ASCII.
const A_UMLAUT = String.fromCodePoint(0xe4), O_UMLAUT = String.fromCodePoint(0xf6), E_ACUTE = String.fromCodePoint(0xe9)
const JAPANESE = String.fromCodePoint(0x65e5, 0x672c, 0x8a9e), ZERO_WIDTH_SPACE = String.fromCodePoint(0x200b)

/* ---------- Errors ---------- */

test('fail throws an HttpError that carries the status, the message and any extra fields', () => {
  assert.throws(() => fail(403, 'Waiting for approval.', { status: 'pending' }), (e) => {
    assert.ok(e instanceof HttpError); assert.ok(e instanceof Error)
    assert.equal(e.status, 403); assert.equal(e.message, 'Waiting for approval.'); assert.deepEqual(e.extra, { status: 'pending' })
    return true
  })
  assert.throws(() => fail(404, 'Not here.'), (e) => e instanceof HttpError && e.status === 404 && Object.keys(e.extra).length === 0)
})

/* ---------- Passwords ---------- */

test('passwords hash and check', async () => {
  const a = await hashPassword('correct horse'), b = await hashPassword('correct horse')
  assert.notEqual(a, b); assert.match(a, /^scrypt\$16384\$8\$1\$/)
  assert.equal(await verifyPassword('correct horse', a), true)
  assert.equal(await verifyPassword('wrong horse', a), false)
  assert.equal(await verifyPassword('x', null), false)
  assert.equal(checkPassword('short'), 'Use a password of at least 8 characters.')
  assert.equal(checkPassword('a'.repeat(201)), 'Use a password of at most 200 characters.')
})

test('a hash is scrypt, its settings, a 16-byte salt and a 32-byte key, the last two in base64url', async () => {
  const parts = (await hashPassword('correct horse')).split('$')
  assert.equal(parts.length, 6); assert.deepEqual(parts.slice(0, 4), ['scrypt', '16384', '8', '1'])
  for (const part of parts.slice(4)) assert.match(part, /^[A-Za-z0-9_-]+$/)
  assert.equal(Buffer.from(parts[4], 'base64url').length, 16); assert.equal(Buffer.from(parts[5], 'base64url').length, 32)
})

test('a password with accents and other scripts hashes and checks like any other', async () => {
  const password = `p${A_UMLAUT}ssw${O_UMLAUT}rd-${JAPANESE}`
  const hash = await hashPassword(password)
  assert.equal(await verifyPassword(password, hash), true)
  assert.equal(await verifyPassword(`passw${O_UMLAUT}rd-${JAPANESE}`, hash), false)
})

const RULE = 'Use at least 8 characters, with a capital letter, a number and a special character.'

test('the password rules accept 8 to 200 characters and refuse anything that is not text', () => {
  assert.equal(checkPassword('Pass-67'), 'Use a password of at least 8 characters.')
  for (const ok of ['Pass-678', `A1-${'a'.repeat(197)}`]) assert.equal(checkPassword(ok), null)
  assert.equal(checkPassword(`A1-${'a'.repeat(198)}`), 'Use a password of at most 200 characters.')
  for (const notText of [undefined, null, 12345678, ['Pass-678']]) {
    assert.equal(checkPassword(notText), 'Use a password of at least 8 characters.', String(notText))
  }
})

test('a new password needs a capital letter, a number and a special character, in any alphabet', () => {
  for (const missing of ['password-1', 'password 1', 'Password-x', 'Password12', 'Pässwörd99']) {
    assert.equal(checkPassword(missing), RULE, missing)
  }
  // A space counts as a special character, and so does anything that is not a letter or a digit.
  for (const ok of ['Correct horse 1', 'Password1!', 'ÄBC-défg-٣', 'Œuvre_2024', 'Paßwort 99']) assert.equal(checkPassword(ok), null, ok)
  // The length is checked first: a short one hears about the length.
  assert.equal(checkPassword('abc'), 'Use a password of at least 8 characters.')
})

test('a temporary password is 16 characters with a capital, a lower-case letter, a number and one of - _ . ! *, and passes the rule', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const password = temporaryPassword()
    assert.match(password, /^[A-Za-z0-9_.!*-]{16}$/)
    for (const needed of [/[A-Z]/, /[a-z]/, /[0-9]/, /[-_.!*]/]) assert.match(password, needed)
    assert.equal(checkPassword(password), null, password)
    seen.add(password)
  }
  assert.equal(seen.size, 200, 'never the same twice')
})

test('verifyPassword says no, rather than throwing, to anything that is not a hash it can check', async () => {
  const [, N, r, p, salt, key] = (await hashPassword('correct horse')).split('$')
  const lead = `scrypt$${N}$${r}$${p}$${salt}`
  const zeros = Buffer.alloc(32).toString('base64url')   // a key of the right length that 'correct horse' does not make
  const firstByte = Buffer.from(key, 'base64url').subarray(0, 1).toString('base64url')
  // The right key for 'correct horse' with this salt and five times the work (p = 5).
  const costly = crypto.scryptSync('correct horse', Buffer.from(salt, 'base64url'), 32, { N: 16384, r: 8, p: 5 }).toString('base64url')
  for (const stored of [
    undefined, '', 'plain-text', 'bcrypt$10$abc$def',
    lead, `${lead}$`,                           // the key is missing or empty
    `${lead}$A`,                                // a key that decodes to nothing must never match every password
    `${lead}$${firstByte}`,                     // the right key cut to 1 byte, which one guess in 256 would match: only 32 bytes will do
    `scrypt$16384$8$5$${salt}$${costly}`,       // right, but N * r * p is over 4 * 16384 * 8, so scrypt is never asked
    `scrypt$1000$${r}$${p}$${salt}$${zeros}`,   // settings scrypt will not run: 1000 is not a power of two
    `scrypt$4194304$${r}$${p}$${salt}$${zeros}`, // and this one would need 4 GB
    `scrypt$0$${r}$${p}$${salt}$${zeros}`, `scrypt$abc$${r}$${p}$${salt}$${zeros}`,
  ]) assert.equal(await verifyPassword('correct horse', stored), false, String(stored))
  assert.equal(await verifyPassword(undefined, `${lead}$${key}`), false)
  assert.equal(await verifyPassword(12345678, `${lead}$${key}`), false)
})

test('the dummy hash takes the work of a real one to check, and nothing matches it', async () => {
  const real = (await hashPassword('correct horse')).split('$'), dummy = DUMMY_HASH.split('$')
  assert.deepEqual(dummy.slice(0, 4), real.slice(0, 4), 'the same settings')
  assert.equal(Buffer.from(dummy[4], 'base64url').length, 16); assert.equal(Buffer.from(dummy[5], 'base64url').length, 32)
  for (const password of ['correct horse', '', 'x'.repeat(200)]) assert.equal(await verifyPassword(password, DUMMY_HASH), false)
})

test('a hash made with other settings still checks, because the settings are kept in the hash', async () => {
  const salt = crypto.randomBytes(16), key = crypto.scryptSync('old password', salt, 32, { N: 1024, r: 8, p: 1 })
  const stored = `scrypt$1024$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`
  assert.equal(await verifyPassword('old password', stored), true)
  assert.equal(await verifyPassword('new password', stored), false)
})

/* ---------- Usernames ---------- */

test('usernames ignore case and surrounding spaces', async () => {
  assert.deepEqual(normaliseUsername(' Nathaniel '), { username: 'Nathaniel', key: 'nathaniel' })
  for (const bad of ['ab', 'a b c', 'x'.repeat(25), 'sam!', '', 5]) assert.equal(normaliseUsername(bad), null)
})

test('usernames use letters, digits, dots, dashes and underscores, 3 to 24 of them', () => {
  for (const ok of ['abc', '123', 'a.b', 'a_b', 'a-b', 'Sam_K-99.x', 'x'.repeat(24)]) assert.ok(normaliseUsername(ok), ok)
  const bad = ['a', 'ab', 'x'.repeat(25), 'sam k', 'sam\nk', 'sam@home', `jos${E_ACUTE}`, `sam${ZERO_WIDTH_SPACE}`, ' ', null, undefined, {}, ['sam'], 123]
  for (const raw of bad) assert.equal(normaliseUsername(raw), null, JSON.stringify(raw))
})

test('the same username in another case is refused', async () => {
  createUser(db, { username: 'Sam', now: 1 })
  assert.throws(() => createUser(db, { username: 'SAM', now: 2 }), (e) => e.status === 409)
  assert.equal(findUserByUsername(db, ' sam ').username, 'Sam')
})

test('" Nathaniel " and "nathaniel" are one account, and "NATHANIEL" cannot sign up again', () => {
  const made = createUser(db, { username: ' Nathaniel ', now: 1 })
  assert.equal(made.username, 'Nathaniel')
  for (const typed of ['nathaniel', ' NATHANIEL ', 'Nathaniel']) assert.equal(findUserByUsername(db, typed).id, made.id, typed)
  assert.throws(() => createUser(db, { username: 'NATHANIEL', now: 2 }), refusal(409, 'That username is taken.'))
  assert.throws(() => createUser(db, { username: '  nathaniel  ', now: 3 }), refusal(409, 'That username is taken.'))
  assert.equal(listUsers(db).length, 1)
})

test('a declined account keeps its username, so the same name cannot keep signing up', () => {
  const sam = createUser(db, { username: 'Sam', now: 1 })
  setStatus(db, sam.id, 'declined', 2)
  assert.throws(() => createUser(db, { username: 'sam', now: 3 }), refusal(409, 'That username is taken.'))
})

test('findUserByUsername finds nobody for a name that is not allowed or not there', () => {
  createUser(db, { username: 'sam', now: 1 })
  for (const raw of ['kim', '', 'sa m', null, undefined, 5]) assert.equal(findUserByUsername(db, raw), null, String(raw))
})

/* ---------- Creating and finding accounts ---------- */

test('a new account is waiting, with the name as typed and nothing else set', () => {
  const user = createUser(db, { username: ' Sam ', now: 5 })
  assert.equal(typeof user.id, 'string'); assert.ok(user.id.length > 0)
  assert.deepEqual({ ...user, id: 'the id' }, {
    id: 'the id', username: 'Sam', displayName: 'Sam', email: null, role: 'user', status: 'pending',
    createdAt: 5, approvedAt: null, lastSeenAt: null, hasPassword: false, hasGoogle: false,
  })
  assert.notEqual(createUser(db, { username: 'Kim', now: 5 }).id, user.id)
  assert.deepEqual({ ...findUser(db, user.id) }, { ...user })
  assert.equal(findUser(db, 'nobody'), null)
})

test('a new account can be given a display name, an email, a password hash, a role and a status', () => {
  const boss = createUser(db, {
    username: 'boss', displayName: ' The Boss ', email: ' boss@example.com ', passwordHash: 'the-stored-hash',
    role: 'admin', status: 'approved', now: 7,
  })
  assert.equal(boss.displayName, 'The Boss'); assert.equal(boss.email, 'boss@example.com')
  assert.equal(boss.role, 'admin'); assert.equal(boss.status, 'approved'); assert.equal(boss.approvedAt, 7)
  assert.equal(boss.hasPassword, true)
  assert.equal(passwordHashOf(db, boss.id), 'the-stored-hash')
  assert.equal(JSON.stringify(boss).includes('the-stored-hash'), false, 'the hash is never part of a User')
  const sam = createUser(db, { username: 'sam', now: 8 })
  assert.equal(passwordHashOf(db, sam.id), null); assert.equal(passwordHashOf(db, 'nobody'), null)
})

test('createUser refuses a bad username, display name or email, and creates nothing', () => {
  for (const username of ['ab', 'sam!', 'x'.repeat(25), '', undefined]) {
    assert.throws(() => createUser(db, { username, now: 1 }), refusal(400, BAD_USERNAME), String(username))
  }
  assert.throws(() => createUser(db, { username: 'okay1', displayName: 'x'.repeat(61), now: 1 }), refusal(400, 'Use a display name of 1 to 60 characters.'))
  assert.throws(() => createUser(db, { username: 'okay1', email: 'not an email', now: 1 }), refusal(400, "That isn't a valid email address."))
  assert.equal(listUsers(db).length, 0)
  // Nobody has to fill in a display name or an email: a blank one counts as none given.
  const sam = createUser(db, { username: 'okay1', displayName: '   ', email: '', now: 1 })
  assert.equal(sam.displayName, 'okay1'); assert.equal(sam.email, null)
})

test('checkNewUser refuses what createUser would, in the same words, and makes nothing', () => {
  createUser(db, { username: 'Sam', now: 1 })
  assert.throws(() => checkNewUser(db, { username: 'ab' }), refusal(400, BAD_USERNAME))
  assert.throws(() => checkNewUser(db, { username: 'okay1', displayName: 'x'.repeat(61) }), refusal(400, 'Use a display name of 1 to 60 characters.'))
  assert.throws(() => checkNewUser(db, { username: 'okay1', email: 'not an email' }), refusal(400, "That isn't a valid email address."))
  assert.throws(() => checkNewUser(db, { username: ' SAM ' }), refusal(409, 'That username is taken.'))
  assert.deepEqual(checkNewUser(db, { username: ' Okay1 ', displayName: '  ', email: '' }), { username: 'Okay1', key: 'okay1', displayName: 'Okay1', email: null })
  assert.deepEqual(checkNewUser(db, { username: 'okay1', displayName: ' Kim ', email: ' kim@example.com ' }),
    { username: 'okay1', key: 'okay1', displayName: 'Kim', email: 'kim@example.com' })
  assert.equal(listUsers(db).length, 1)
})

test('the account list puts the admin first, then the newest, and includes every status', () => {
  createUser(db, { username: 'old1', now: 1 })
  createUser(db, { username: 'boss', role: 'admin', status: 'approved', now: 2 })
  createUser(db, { username: 'new1', now: 9 })
  const tie1 = createUser(db, { username: 'tie1', now: 5 }), tie2 = createUser(db, { username: 'tie2', now: 5 })
  setStatus(db, tie1.id, 'declined', 6)
  assert.deepEqual(listUsers(db).map((u) => u.username), ['boss', 'new1', 'tie2', 'tie1', 'old1'])
  assert.equal(listUsers(db).find((u) => u.id === tie2.id).status, 'pending')
})

/* ---------- Approval and deletion ---------- */

test('approval sets the time; the admin cannot be deleted', () => {
  const u = createUser(db, { username: 'pending1', now: 5 })
  assert.equal(setStatus(db, u.id, 'approved', 9).approvedAt, 9)
  const admin = createUser(db, { username: 'boss', role: 'admin', status: 'approved', now: 1 })
  assert.throws(() => deleteUser(db, admin.id), (e) => e.status === 403)
})

test('approving again keeps the first approval time, and an account that is not approved has none', () => {
  const sam = createUser(db, { username: 'sam', now: 1 })
  assert.equal(sam.approvedAt, null)
  assert.equal(setStatus(db, sam.id, 'approved', 10).approvedAt, 10)
  assert.equal(setStatus(db, sam.id, 'approved', 20).approvedAt, 10)
  const declined = setStatus(db, sam.id, 'declined', 30)
  assert.equal(declined.status, 'declined'); assert.equal(declined.approvedAt, null)
  assert.equal(setStatus(db, sam.id, 'approved', 40).approvedAt, 40)
  assert.equal(findUser(db, sam.id).approvedAt, 40)
  assert.equal(setStatus(db, sam.id, 'pending', 50).approvedAt, null)
})

test('only the named account changes status', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  setStatus(db, sam.id, 'approved', 2)
  assert.equal(findUser(db, kim.id).status, 'pending'); assert.equal(findUser(db, kim.id).approvedAt, null)
})

test('the admin stays when someone tries to delete it', () => {
  const admin = createUser(db, { username: 'boss', role: 'admin', status: 'approved', now: 1 })
  assert.throws(() => deleteUser(db, admin.id), refusal(403, "The admin account can't be deleted."))
  assert.equal(findUser(db, admin.id).username, 'boss')
})

test('deleting an account takes its sign-ins, sessions and study data with it, and nobody else\'s', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  for (const person of [sam, kim]) {
    linkIdentity(db, person.id, 'google', `g-${person.username}`, null, 1)
    db.prepare("INSERT INTO login_sessions (token_hash, user_id, method, created_at, last_seen_at, expires_at) VALUES (?, ?, 'password', 1, 1, 9)").run(`h-${person.username}`, person.id)
    db.prepare("INSERT INTO user_state (user_id, rev, json) VALUES (?, 0, '{}')").run(person.id)
  }
  deleteUser(db, sam.id)
  assert.equal(findUser(db, sam.id), null); assert.equal(findUserByIdentity(db, 'google', 'g-sam'), null)
  for (const table of ['identities', 'login_sessions', 'user_state']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 1, table)
  }
  assert.equal(findUser(db, kim.id).username, 'kim'); assert.equal(findUserByIdentity(db, 'google', 'g-kim').id, kim.id)
})

test('changing or deleting an account that is not there is a 404', () => {
  const gone = refusal(404, NO_SUCH_ACCOUNT)
  assert.throws(() => setStatus(db, 'nobody', 'approved', 1), gone)
  assert.throws(() => updateProfile(db, 'nobody', { displayName: 'Sam' }), gone)
  assert.throws(() => setPasswordHash(db, 'nobody', 'a-hash'), gone)
  assert.throws(() => deleteUser(db, 'nobody'), gone)
})

/* ---------- Passwords and profiles ---------- */

test('a password hash can be set and replaced, and only for the account named', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  assert.equal(sam.hasPassword, false); assert.equal(passwordHashOf(db, sam.id), null)
  setPasswordHash(db, sam.id, 'hash-1')
  assert.equal(passwordHashOf(db, sam.id), 'hash-1'); assert.equal(findUser(db, sam.id).hasPassword, true)
  setPasswordHash(db, sam.id, 'hash-2'); assert.equal(passwordHashOf(db, sam.id), 'hash-2')
  assert.equal(passwordHashOf(db, kim.id), null); assert.equal(findUser(db, kim.id).hasPassword, false)
})

test('a display name is 1 to 60 characters once trimmed', () => {
  const sam = createUser(db, { username: 'sam', now: 1 })
  for (const bad of ['', '   ', 'x'.repeat(61), 7, null]) {
    assert.throws(() => updateProfile(db, sam.id, { displayName: bad }), refusal(400, 'Use a display name of 1 to 60 characters.'), String(bad))
  }
  assert.equal(updateProfile(db, sam.id, { displayName: '  Sam K  ' }).displayName, 'Sam K')
  assert.equal(updateProfile(db, sam.id, { displayName: 'x' }).displayName, 'x')
  assert.equal(updateProfile(db, sam.id, { displayName: 'y'.repeat(60) }).displayName.length, 60)
  assert.equal(findUser(db, sam.id).displayName.length, 60)
})

test('an email is blank to clear it, otherwise something@something with no spaces, up to 200 characters', () => {
  const sam = createUser(db, { username: 'sam', now: 1 })
  for (const bad of ['sam', 'sam@', '@example.com', 'a b@example.com', 'a@b@c', 5, null]) {
    assert.throws(() => updateProfile(db, sam.id, { email: bad }), refusal(400, "That isn't a valid email address."), String(bad))
  }
  const longest = `${'a'.repeat(200 - '@example.com'.length)}@example.com`
  assert.equal(longest.length, 200)
  assert.throws(() => updateProfile(db, sam.id, { email: `a${longest}` }), refusal(400, 'Use an email address of at most 200 characters.'))
  assert.equal(updateProfile(db, sam.id, { email: longest }).email, longest)
  assert.equal(updateProfile(db, sam.id, { email: '  sam@example.com ' }).email, 'sam@example.com')
  assert.equal(updateProfile(db, sam.id, { email: '' }).email, null)
  assert.equal(findUser(db, sam.id).email, null)
})

test('a profile change touches only what it names, only that account, and is refused whole if any part is bad', () => {
  const sam = createUser(db, { username: 'sam', displayName: 'Sam', email: 'sam@example.com', now: 1 })
  const kim = createUser(db, { username: 'kim', now: 1 })
  assert.equal(updateProfile(db, sam.id, { displayName: 'Samantha' }).email, 'sam@example.com')
  assert.equal(updateProfile(db, sam.id, { email: 'samantha@example.com' }).displayName, 'Samantha')
  assert.equal(updateProfile(db, sam.id, {}).displayName, 'Samantha')
  assert.throws(() => updateProfile(db, sam.id, { displayName: 'Changed', email: 'bad' }), (e) => e.status === 400)
  assert.equal(findUser(db, sam.id).displayName, 'Samantha'); assert.equal(findUser(db, sam.id).email, 'samantha@example.com')
  assert.equal(findUser(db, kim.id).displayName, 'kim'); assert.equal(findUser(db, kim.id).email, null)
})

/* ---------- The account limit ---------- */

test('the account limit counts waiting and approved accounts only', () => {
  createUser(db, { username: 'one1', now: 1 }); createUser(db, { username: 'two2', status: 'approved', now: 1 })
  setStatus(db, createUser(db, { username: 'three', now: 1 }).id, 'declined', 2)
  assert.equal(countActiveAccounts(db), 2); assert.equal(accountLimit(db), 100)
})

test('the account limit can be set to a whole number from 1 to 1000, and nothing else', () => {
  assert.equal(accountLimit(db), 100)
  setAccountLimit(db, 5); assert.equal(accountLimit(db), 5); assert.equal(getSetting(db, 'account_limit', 'none'), '5')
  setAccountLimit(db, 1); assert.equal(accountLimit(db), 1)
  setAccountLimit(db, 1000); assert.equal(accountLimit(db), 1000)
  for (const bad of [0, 1001, -3, 2.5, NaN, Infinity, '7', null, undefined]) {
    assert.throws(() => setAccountLimit(db, bad), refusal(400, 'Use a whole number from 1 to 1000.'), String(bad))
  }
  assert.equal(accountLimit(db), 1000)
})

test('a damaged limit setting falls back to 100 instead of switching the limit off', () => {
  for (const damaged of ['', 'many', '0', '-4', '2.5', '5000']) {
    setSetting(db, 'account_limit', damaged)
    assert.equal(accountLimit(db), 100, damaged)
  }
})

/* ---------- Usernames from email addresses ---------- */

test('usernameFromEmail gives a free, valid username', () => {
  createUser(db, { username: 'sam.kx', now: 1 })
  const name = usernameFromEmail(db, 'Sam.K+x@gmail.com')
  assert.match(name, /^sam\.kx\d{2,4}$/); assert.ok(normaliseUsername(name))
})

test('usernameFromEmail uses the plain name when it is free, cut down to the allowed characters and 20 of them', () => {
  assert.equal(usernameFromEmail(db, 'Sam.K+x@gmail.com'), 'sam.kx')
  assert.equal(usernameFromEmail(db, 'a_b-c.d@example.com'), 'a_b-c.d')
  assert.equal(usernameFromEmail(db, `${'A'.repeat(30)}@example.com`), 'a'.repeat(20))
  assert.equal(usernameFromEmail(db, `jos${E_ACUTE}.garcia@example.com`), 'jos.garcia')
  assert.equal(usernameFromEmail(db, 'abc@example.com'), 'abc')
  assert.equal(listUsers(db).length, 0, 'it only suggests a name')
})

test('usernameFromEmail falls back to "user" when fewer than 3 usable characters are left', () => {
  for (const email of ['a@example.com', 'ab@example.com', '+++@example.com', '@example.com', '', `jo${E_ACUTE}@example.com`, undefined, null]) {
    assert.equal(usernameFromEmail(db, email), 'user', String(email))
  }
  createUser(db, { username: 'user', now: 1 })
  assert.match(usernameFromEmail(db, 'a@example.com'), /^user\d{2,4}$/)
})

test('usernameFromEmail treats a taken name as taken whatever its case, and always stays within 24 characters', () => {
  createUser(db, { username: 'Sam.K', now: 1 })
  assert.match(usernameFromEmail(db, 'sam.k@example.com'), /^sam\.k\d{2,4}$/)
  const twenty = 'a'.repeat(20)
  createUser(db, { username: twenty, now: 2 })
  const name = usernameFromEmail(db, `${twenty}b@example.com`)
  assert.match(name, /^a{20}\d{2,4}$/); assert.ok(normaliseUsername(name))
})

test('checkProfile gives the fields that were sent as updateProfile would keep them, and refuses what it would refuse', () => {
  assert.deepEqual(checkProfile({ displayName: '  Sam K ', email: ' sam@example.com ' }), { displayName: 'Sam K', email: 'sam@example.com' })
  assert.deepEqual(checkProfile({ email: '  ' }), { email: null }, 'a blank email is the removal of it')
  assert.deepEqual(checkProfile({ displayName: 'Sam' }), { displayName: 'Sam' }, 'what is not sent is not in it')
  assert.deepEqual(checkProfile({}), {}); assert.deepEqual(checkProfile(), {})
  assert.throws(() => checkProfile({ displayName: '' }), refusal(400, 'Use a display name of 1 to 60 characters.'))
  assert.throws(() => checkProfile({ displayName: 'Sam', email: 'nope' }), refusal(400, "That isn't a valid email address."))
})

test('usernameFromEmail adds more digits as the shorter ones fill up, and fails only when every choice is taken', () => {
  const insert = db.prepare('INSERT INTO users (id, username, username_key, display_name, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const take = (name) => insert.run(name, name, name, name, 'user', 'pending', 1)
  const takeAll = (base, digits) => {
    db.exec('BEGIN')
    for (let n = 0; n < 10 ** digits; n++) take(base + String(n).padStart(digits, '0'))
    db.exec('COMMIT')
  }
  take('bob')
  assert.match(usernameFromEmail(db, 'bob@example.com'), /^bob\d{2}$/)
  takeAll('bob', 2)
  assert.match(usernameFromEmail(db, 'bob@example.com'), /^bob\d{3}$/)
  takeAll('bob', 3)
  assert.match(usernameFromEmail(db, 'bob@example.com'), /^bob\d{4}$/)
  takeAll('bob', 4)
  // The Google path logs this message, so it must not hold any part of the email address.
  assert.throws(() => usernameFromEmail(db, 'bob@example.com'), { message: 'No username is free for this email address.' })
})

/* ---------- Google accounts ---------- */

test('a linked Google account finds its account, and shows on it', () => {
  const sam = createUser(db, { username: 'sam', now: 1 })
  assert.equal(sam.hasGoogle, false); assert.equal(findUserByIdentity(db, 'google', 'g-1'), null)
  linkIdentity(db, sam.id, 'google', 'g-1', 'sam@example.com', 5)
  const found = findUserByIdentity(db, 'google', 'g-1')
  assert.equal(found.id, sam.id); assert.equal(found.hasGoogle, true); assert.equal(findUser(db, sam.id).hasGoogle, true)
  assert.equal(findUserByIdentity(db, 'google', 'g-2'), null)
  assert.equal(findUserByIdentity(db, 'other', 'g-1'), null, 'the provider is part of what identifies an account')
  const row = db.prepare('SELECT * FROM identities').get()
  assert.equal(row.email, 'sam@example.com'); assert.equal(row.created_at, 5); assert.equal(row.user_id, sam.id)
})

test('only a Google link makes hasGoogle true, and an account with none stays without it', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  linkIdentity(db, sam.id, 'other-provider', 'o-1', null, 2)
  assert.equal(findUser(db, sam.id).hasGoogle, false)
  linkIdentity(db, kim.id, 'google', 'g-1', null, 3)
  assert.equal(findUser(db, kim.id).hasGoogle, true); assert.equal(findUser(db, sam.id).hasGoogle, false)
  assert.equal(findUser(db, kim.id).hasPassword, false, 'a Google-only account has no password')
})

test('a Google account links to one account only, and linking it again to the same account does no harm', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  linkIdentity(db, sam.id, 'google', 'g-1', null, 5)
  linkIdentity(db, sam.id, 'google', 'g-1', null, 6)
  assert.throws(() => linkIdentity(db, kim.id, 'google', 'g-1', null, 7), refusal(409, 'That Google account is already linked to another account.'))
  assert.equal(findUserByIdentity(db, 'google', 'g-1').id, sam.id); assert.equal(findUser(db, kim.id).hasGoogle, false)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM identities').get().n, 1)
})

test('an account holds one account at a provider at most: another is refused, the same one again is no harm, and a second provider is allowed', () => {
  const sam = createUser(db, { username: 'sam', now: 1 })
  const full = refusal(409, 'This account already has a Google account linked.')
  linkIdentity(db, sam.id, 'google', 'g-1', 'sam@example.com', 2)
  assert.throws(() => linkIdentity(db, sam.id, 'google', 'g-2', null, 3), full)
  assert.equal(findUserByIdentity(db, 'google', 'g-2'), null, 'the second was not linked')
  assert.equal(findUserByIdentity(db, 'google', 'g-1').id, sam.id, 'and the first stays')
  linkIdentity(db, sam.id, 'google', 'g-1', 'sam@example.com', 4)   // the same one again: no harm
  linkIdentity(db, sam.id, 'other-provider', 'o-1', null, 5)       // another provider is another matter
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM identities').get().n, 2)
  // A Google account that is another account's is refused as before.
  const kim = createUser(db, { username: 'kim', now: 1 })
  assert.throws(() => linkIdentity(db, kim.id, 'google', 'g-1', null, 6), refusal(409, 'That Google account is already linked to another account.'))
  // Once let go, a different one can be linked.
  unlinkIdentities(db, sam.id, 'google')
  linkIdentity(db, sam.id, 'google', 'g-2', null, 7)
  assert.equal(findUserByIdentity(db, 'google', 'g-2').id, sam.id)
})

test('unlinkIdentities takes an account\'s links to one provider, and nobody else\'s or another provider\'s', () => {
  const sam = createUser(db, { username: 'sam', now: 1 }), kim = createUser(db, { username: 'kim', now: 1 })
  linkIdentity(db, sam.id, 'google', 'g-1', null, 2); linkIdentity(db, sam.id, 'other-provider', 'o-1', null, 3)
  linkIdentity(db, kim.id, 'google', 'g-3', null, 4)
  unlinkIdentities(db, sam.id, 'google')
  assert.equal(findUser(db, sam.id).hasGoogle, false); assert.equal(findUserByIdentity(db, 'google', 'g-1'), null)
  assert.equal(findUserByIdentity(db, 'other-provider', 'o-1').id, sam.id); assert.equal(findUserByIdentity(db, 'google', 'g-3').id, kim.id)
  unlinkIdentities(db, sam.id, 'google')   // none left: no harm
  const lee = createUser(db, { username: 'lee', now: 1 })
  linkIdentity(db, lee.id, 'google', 'g-1', null, 5)   // the Google account that was let go is free for someone else
  assert.equal(findUserByIdentity(db, 'google', 'g-1').id, lee.id)
})
