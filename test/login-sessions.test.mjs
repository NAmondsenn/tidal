import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../server/db.mjs'
import { createUser, findUser, setStatus, deleteUser } from '../server/accounts.mjs'
import { SESSION_DAYS, RECENT_MS, startSession, sessionUser, signedInRecently, replaceToken, endSession, endAllSessions } from '../server/login-sessions.mjs'
import { createLockout, createRateLimit, lockoutMessage, addressKey } from '../server/limits.mjs'

// Each test gets a database of its own, in a folder of its own that is removed when the test ends, and an account to sign in as.
let folder, db, user
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-sessions-'))
  db = openDatabase(path.join(folder, 'tidal.db'))
  user = createUser(db, { username: 'sam', now: 0 })
})
afterEach(() => {
  db.close()
  fs.rmSync(folder, { recursive: true, force: true })
})

const MINUTE = 60000, HOUR = 3600000, DAY = 86400000
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
// What refusing a time that is missing or not a number looks like (any other TypeError, such as a missing function, is not it).
const BAD_TIME = { name: 'TypeError', message: /^Expected a time in milliseconds, but got / }
// The same for a sign-in that does not say how it began.
const BAD_METHOD = { name: 'TypeError', message: /^Expected a sign-in method of 'password' or 'google', but got / }
// The stored row for a token (or undefined), and how many rows there are, all of them or those matching a condition.
const sessionRow = (token) => db.prepare('SELECT * FROM login_sessions WHERE token_hash = ?').get(sha256(token))
const sessionCount = (where = '', ...args) => db.prepare(`SELECT COUNT(*) AS n FROM login_sessions ${where}`).get(...args).n

/* ---------- Starting a session ---------- */

test('a session lasts 90 days from its last use', () => {
  const token = startSession(db, user.id, 0, 'password')
  assert.equal(sessionUser(db, token, 89 * DAY).id, user.id)    // used: now lasts to day 179
  assert.equal(sessionUser(db, token, 178 * DAY).id, user.id)   // used: now lasts to day 268
  assert.equal(sessionUser(db, token, 269 * DAY), null)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM login_sessions').get().n, 0)
})

test('a token is 32 random bytes in base64url, and only its SHA-256 hash is stored', () => {
  assert.equal(SESSION_DAYS, 90)
  const token = startSession(db, user.id, 5, 'password')
  assert.match(token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(Buffer.from(token, 'base64url').length, 32)
  assert.notEqual(startSession(db, user.id, 5, 'password'), token)
  assert.equal(sessionCount(), 2)
  const row = sessionRow(token)
  assert.equal(row.user_id, user.id)
  assert.equal(row.created_at, 5); assert.equal(row.last_seen_at, 5); assert.equal(row.expires_at, 5 + SESSION_DAYS * DAY)
  assert.equal(findUser(db, user.id).lastSeenAt, 5, 'signing in counts as the account being used')
  for (const stored of db.prepare('SELECT * FROM login_sessions').all()) {
    assert.equal(Object.values(stored).some((value) => String(value).includes(token)), false, 'the token itself is never stored')
  }
})

test('a session records how the sign-in began, and when, and keeps both however long it is used', () => {
  const byPassword = startSession(db, user.id, 5, 'password'), byGoogle = startSession(db, user.id, 6, 'google')
  assert.deepEqual([sessionRow(byPassword).method, sessionRow(byPassword).created_at], ['password', 5])
  assert.deepEqual([sessionRow(byGoogle).method, sessionRow(byGoogle).created_at], ['google', 6])
  // Using it much later moves its end on, never when or how it began.
  assert.ok(sessionUser(db, byGoogle, 2 * HOUR))
  const row = sessionRow(byGoogle)
  assert.deepEqual([row.method, row.created_at, row.last_seen_at, row.expires_at], ['google', 6, 2 * HOUR, 2 * HOUR + SESSION_DAYS * DAY])
})

test('a sign-in has to say how it began, password or Google, and nothing else', () => {
  for (const bad of [undefined, null, '', 'Google', 'magic', 5]) assert.throws(() => startSession(db, user.id, 0, bad), BAD_METHOD, String(bad))
  assert.throws(() => startSession(db, user.id, 0), BAD_METHOD, 'left out')
  assert.equal(sessionCount(), 0, 'no session was started')
})

test('a sign-in is recent for less than ten minutes after it began, and only by the method asked for when one is named', () => {
  assert.equal(RECENT_MS, 10 * MINUTE)
  const byGoogle = startSession(db, user.id, 1000, 'google'), byPassword = startSession(db, user.id, 1000, 'password')
  for (const [at, recent] of [[1000, true], [1000 + 10 * MINUTE - 1, true], [1000 + 10 * MINUTE, false], [1000 + 11 * MINUTE, false]]) {
    assert.equal(signedInRecently(db, byGoogle, at), recent, `any method, at ${at}`)
    assert.equal(signedInRecently(db, byGoogle, at, 'google'), recent, `google, at ${at}`)
    assert.equal(signedInRecently(db, byPassword, at, 'password'), recent, `password, at ${at}`)
    assert.equal(signedInRecently(db, byGoogle, at, 'password'), false, `a Google sign-in is not a password one, at ${at}`)
    assert.equal(signedInRecently(db, byPassword, at, 'google'), false, `a password sign-in is not a Google one, at ${at}`)
  }
  assert.throws(() => signedInRecently(db, byGoogle, 1000, 'Google'), BAD_METHOD, 'a method that is not one is refused, not taken as no match')
})

test('using a sign-in later does not make it recent, and a token that is not a session never is', () => {
  const token = startSession(db, user.id, 0, 'google')
  assert.ok(sessionUser(db, token, 2 * HOUR))
  assert.equal(signedInRecently(db, token, 2 * HOUR), false)
  for (const bad of ['', 'not-a-session', undefined, null, 5, {}]) assert.equal(signedInRecently(db, bad, 0), false, String(bad))
  endSession(db, token)
  assert.equal(signedInRecently(db, token, 1), false, 'one that has ended')
  for (const bad of [undefined, null, NaN, Infinity, '5']) assert.throws(() => signedInRecently(db, token, bad), BAD_TIME, String(bad))
})

test('signing in marks that account as used at that time, and nobody else', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  assert.equal(findUser(db, user.id).lastSeenAt, null)
  startSession(db, user.id, 5, 'password')
  assert.equal(findUser(db, user.id).lastSeenAt, 5); assert.equal(findUser(db, other.id).lastSeenAt, null)
  startSession(db, other.id, 9, 'password')
  assert.equal(findUser(db, other.id).lastSeenAt, 9); assert.equal(findUser(db, user.id).lastSeenAt, 5)
  startSession(db, user.id, 20, 'password')
  assert.equal(findUser(db, user.id).lastSeenAt, 20, 'every sign-in counts, not only the first')
})

test('a session cannot be started for an account that is not there', () => {
  assert.throws(() => startSession(db, 'nobody', 0, 'password'), /FOREIGN KEY/)
  assert.equal(sessionCount(), 0)
})

test('only the newest 50 sessions are kept', () => {
  const tokens = Array.from({ length: 52 }, (_, i) => startSession(db, user.id, i, 'password'))
  assert.equal(sessionUser(db, tokens[0], 100), null); assert.ok(sessionUser(db, tokens[51], 100))
})

test('each account keeps its own newest 50, and starting one account\'s session never costs another its sessions', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  const theirs = Array.from({ length: 3 }, (_, i) => startSession(db, other.id, i, 'password'))
  for (let i = 0; i < 60; i++) startSession(db, user.id, 10 + i, 'password')
  assert.equal(sessionCount('WHERE user_id = ?', user.id), 50); assert.equal(sessionCount('WHERE user_id = ?', other.id), 3)
  for (const token of theirs) assert.ok(sessionUser(db, token, 100))
})

test('the oldest session goes first, by when it was started and not by when it was added', () => {
  const first = startSession(db, user.id, 1000, 'password')                                        // added first, but started later than the next 49
  const rest = Array.from({ length: 49 }, (_, i) => startSession(db, user.id, 1 + i, 'password'))  // started at 1 to 49
  const newest = startSession(db, user.id, 2000, 'password')                                        // the 51st
  assert.equal(sessionUser(db, rest[0], 3000), null)
  for (const token of [first, rest[1], rest[48], newest]) assert.ok(sessionUser(db, token, 3000))
  assert.equal(sessionCount(), 50)
})

test('sessions started in the same millisecond go in the order they were added', () => {
  const tokens = Array.from({ length: 52 }, () => startSession(db, user.id, 7, 'password'))
  for (const token of tokens.slice(0, 2)) assert.equal(sessionUser(db, token, 8), null)
  for (const token of tokens.slice(2)) assert.ok(sessionUser(db, token, 8))
})

/* ---------- Looking a session up ---------- */

test('using a session within the hour changes nothing; after more than an hour its end moves on and the account is marked as seen', () => {
  const token = startSession(db, user.id, 0, 'password')
  assert.equal(sessionUser(db, token, HOUR).lastSeenAt, 0)             // an hour exactly is not over an hour: still the time of sign-in
  assert.equal(sessionRow(token).last_seen_at, 0); assert.equal(sessionRow(token).expires_at, 90 * DAY)
  const seen = sessionUser(db, token, HOUR + 1)
  assert.equal(sessionRow(token).last_seen_at, HOUR + 1); assert.equal(sessionRow(token).expires_at, HOUR + 1 + 90 * DAY)
  assert.equal(seen.lastSeenAt, HOUR + 1); assert.equal(findUser(db, user.id).lastSeenAt, HOUR + 1)
  sessionUser(db, token, HOUR + 1 + 30 * MINUTE)
  assert.equal(sessionRow(token).last_seen_at, HOUR + 1, 'not written again within the hour')
  assert.equal(findUser(db, user.id).lastSeenAt, HOUR + 1)
})

test('moving a session on touches only that session and that account', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  const mine = startSession(db, user.id, 0, 'password'), alsoMine = startSession(db, user.id, 0, 'password'), theirs = startSession(db, other.id, 0, 'password')
  sessionUser(db, mine, 2 * HOUR)
  assert.equal(sessionRow(mine).last_seen_at, 2 * HOUR); assert.equal(sessionRow(mine).expires_at, 2 * HOUR + 90 * DAY)
  for (const untouched of [alsoMine, theirs]) {
    assert.equal(sessionRow(untouched).last_seen_at, 0); assert.equal(sessionRow(untouched).expires_at, 90 * DAY)
  }
  assert.equal(findUser(db, user.id).lastSeenAt, 2 * HOUR); assert.equal(findUser(db, other.id).lastSeenAt, 0)   // still the time of that account's own sign-in
})

test('the account comes from the database on every call, so a change of status shows with the same token', () => {
  const token = startSession(db, user.id, 0, 'password')   // a person who is waiting for approval is signed in too
  assert.equal(sessionUser(db, token, 1).status, 'pending')
  setStatus(db, user.id, 'approved', 2)
  assert.equal(sessionUser(db, token, 3).status, 'approved')
  setStatus(db, user.id, 'declined', 4)
  assert.equal(sessionUser(db, token, 5).status, 'declined')
})

test('a token that is not a session gives nobody, however odd it is', () => {
  startSession(db, user.id, 0, 'password')
  for (const token of ['', 'nope', 'A'.repeat(43), undefined, null, 12345, {}, ['x']]) {
    assert.equal(sessionUser(db, token, 1), null, String(token))
  }
  assert.equal(sessionCount(), 1)
})

test('an expired session is deleted when it is looked up, and the instant it ends is already too late', () => {
  const justLeft = startSession(db, user.id, 0, 'password'), tooLate = startSession(db, user.id, 0, 'password'), later = startSession(db, user.id, 10 * DAY, 'password')
  assert.ok(sessionUser(db, justLeft, 90 * DAY - 1))
  assert.equal(sessionUser(db, tooLate, 90 * DAY), null)
  assert.equal(sessionRow(tooLate), undefined)
  assert.equal(sessionCount(), 2)
  assert.ok(sessionUser(db, later, 90 * DAY))
})

test('a time that is missing or not a number is refused, rather than making a session that never ends', () => {
  const token = startSession(db, user.id, 0, 'password')
  for (const bad of [undefined, null, NaN, Infinity, '5']) {
    assert.throws(() => startSession(db, user.id, bad, 'password'), BAD_TIME, String(bad))
    assert.throws(() => sessionUser(db, token, bad), BAD_TIME, String(bad))
  }
  assert.equal(sessionCount(), 1, 'no session was started')
  assert.equal(sessionRow(token).expires_at, 90 * DAY, 'and the one there was not moved on')
  assert.equal(sessionUser(db, token, 90 * DAY), null)
})

test('deleting an account ends its sessions', () => {
  const token = startSession(db, user.id, 0, 'password')
  deleteUser(db, user.id)
  assert.equal(sessionUser(db, token, 1), null)
})

test('a session given a new token is the same sign-in: how and when it began, when it was last used and when it ends are kept', () => {
  const token = startSession(db, user.id, 5, 'google'), other = startSession(db, user.id, 6, 'password')
  sessionUser(db, token, 2 * HOUR)   // moved on, so its times differ from when it began
  const before = { ...sessionRow(token) }
  const fresh = replaceToken(db, token)
  assert.match(fresh, /^[A-Za-z0-9_-]{43}$/); assert.notEqual(fresh, token)
  assert.equal(sessionUser(db, token, 3 * HOUR), null, 'the old token no longer signs in')
  assert.equal(sessionUser(db, fresh, 2 * HOUR).id, user.id)
  assert.deepEqual({ ...sessionRow(fresh), token_hash: null }, { ...before, token_hash: null })
  assert.ok(signedInRecently(db, fresh, 5 + RECENT_MS - 1, 'google'), 'recent for as long as the sign-in it was')
  assert.equal(signedInRecently(db, fresh, 5 + RECENT_MS), false)
  assert.equal(sessionCount(), 2); assert.ok(sessionUser(db, other, 2 * HOUR), 'another session is not touched')
  for (const notOne of ['', 'nope', token, undefined, null]) assert.equal(replaceToken(db, notOne), null, String(notOne))
  assert.equal(sessionCount(), 2)
})

/* ---------- Ending sessions ---------- */

test('ending one session or all of them', () => {
  const a = startSession(db, user.id, 0, 'password'), b = startSession(db, user.id, 0, 'password')
  endSession(db, a); assert.equal(sessionUser(db, a, 1), null); assert.ok(sessionUser(db, b, 1))
  const c = startSession(db, user.id, 0, 'password'); endAllSessions(db, user.id, c)
  assert.equal(sessionUser(db, b, 1), null); assert.ok(sessionUser(db, c, 1))
})

test('ending a session ends only that one, and a token that is not a session does nothing', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  const mine = startSession(db, user.id, 0, 'password'), alsoMine = startSession(db, user.id, 0, 'password'), theirs = startSession(db, other.id, 0, 'password')
  for (const token of ['', 'nope', undefined, null, 12345]) endSession(db, token)
  assert.equal(sessionCount(), 3)
  endSession(db, mine)
  assert.equal(sessionCount(), 2); assert.ok(sessionUser(db, alsoMine, 1)); assert.ok(sessionUser(db, theirs, 1))
})

test('ending all sessions ends that account\'s sessions and nobody else\'s', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  startSession(db, user.id, 0, 'password'); startSession(db, user.id, 0, 'password')
  const theirs = startSession(db, other.id, 0, 'password')
  endAllSessions(db, user.id)
  assert.equal(sessionCount('WHERE user_id = ?', user.id), 0); assert.ok(sessionUser(db, theirs, 1))
})

test('ending all sessions but one spares that one only, and a token that is not one of the account\'s spares nothing', () => {
  const other = createUser(db, { username: 'kim', now: 0 })
  const keep = startSession(db, user.id, 0, 'password')
  startSession(db, user.id, 0, 'password'); startSession(db, user.id, 0, 'password')
  const theirs = startSession(db, other.id, 0, 'password')
  endAllSessions(db, user.id, keep)
  assert.equal(sessionCount('WHERE user_id = ?', user.id), 1); assert.ok(sessionUser(db, keep, 1))
  for (const notTheirs of ['', 'nope', theirs]) {
    startSession(db, user.id, 0, 'password')
    endAllSessions(db, user.id, notTheirs)
    assert.equal(sessionCount('WHERE user_id = ?', user.id), 0, String(notTheirs))
  }
  assert.ok(sessionUser(db, theirs, 1))
})

/* ---------- Lockouts ---------- */

test('lockout waits double after five failures, up to an hour', () => {
  const lock = createLockout()
  for (let i = 0; i < 4; i++) lock.fail('k', 1000)
  assert.equal(lock.wait('k', 1000), 0)
  lock.fail('k', 1000); assert.equal(lock.wait('k', 1000), 60000)
  lock.fail('k', 1000); assert.equal(lock.wait('k', 1000), 120000)
  lock.clear('k'); assert.equal(lock.wait('k', 1000), 0)
})

test('the wait counts down from the last failure and is never negative; a later failure makes the next wait longer', () => {
  const lock = createLockout()
  for (let i = 0; i < 5; i++) lock.fail('k', 1000)
  assert.equal(lock.wait('k', 1000 + 25000), 35000)
  assert.equal(lock.wait('k', 1000 + 60000), 0)
  assert.equal(lock.wait('k', 1000 + 90000), 0)
  lock.fail('k', 1000 + 90000)                                        // the sixth, as soon as the wait was over
  assert.equal(lock.wait('k', 1000 + 90000), 120000)
})

test('the wait never goes past an hour, however many failures there are', () => {
  const lock = createLockout()
  for (let i = 0; i < 9; i++) lock.fail('k', 2000)
  assert.equal(lock.wait('k', 2000), 960000)                          // 60000 * 2 ** 4
  lock.fail('k', 2000); assert.equal(lock.wait('k', 2000), 1920000)
  lock.fail('k', 2000); assert.equal(lock.wait('k', 2000), 3600000)   // 60000 * 2 ** 6 is more than an hour
  for (let i = 0; i < 30; i++) lock.fail('k', 2000)
  assert.equal(lock.wait('k', 2000), 3600000)
})

test('a failure counts for 15 minutes, and then falls out of the window', () => {
  const inside = createLockout(), outside = createLockout()
  for (let i = 0; i < 4; i++) { inside.fail('k', 0); outside.fail('k', 0) }
  inside.fail('k', 899999); outside.fail('k', 900000)
  assert.equal(inside.wait('k', 899999), 60000)
  assert.equal(outside.wait('k', 900000), 0)
})

test('the window, the failures allowed and the longest wait can be set', () => {
  const lock = createLockout({ windowMs: 10000, softLimit: 2, capMs: 100000 })
  lock.fail('k', 0); assert.equal(lock.wait('k', 0), 0)
  lock.fail('k', 0); assert.equal(lock.wait('k', 0), 60000)
  lock.fail('k', 0); assert.equal(lock.wait('k', 0), 100000)
  assert.equal(lock.wait('k', 9999), 100000 - 9999)
  assert.equal(lock.wait('k', 10000), 0)
})

test('forgiving takes back one attempt made at exactly that time, and no other', () => {
  const lock = createLockout()
  for (let i = 0; i < 3; i++) lock.fail('k', 1000)
  lock.fail('k', 2000); lock.fail('k', 2000)
  assert.equal(lock.wait('k', 2000), 60000)                    // five
  lock.forgiveOne('k', 2000)
  assert.equal(lock.wait('k', 2000), 0)                        // four: three at 1000 and one at 2000
  lock.forgiveOne('k', 1500); lock.forgiveOne('other', 1000)   // nothing was counted then, or for that key: no change
  lock.fail('k', 3000)
  assert.equal(lock.wait('k', 3000), 60000, 'five again')
  lock.forgiveOne('k', 1000); lock.forgiveOne('k', 1000)
  assert.equal(lock.wait('k', 3000), 0, 'three left')
  lock.fail('k', 3000); lock.fail('k', 3000)
  assert.equal(lock.wait('k', 3000), 60000, 'and the one left at 1000 still counts')
})

test('each key has its own failures, clearing one leaves the others, and each lockout keeps its own count', () => {
  const lock = createLockout(), another = createLockout()
  for (let i = 0; i < 5; i++) { lock.fail('a', 0); lock.fail('b', 0); another.fail('c', 0) }
  assert.equal(lock.wait('c', 0), 0); assert.equal(another.wait('a', 0), 0); assert.equal(another.wait('c', 0), 60000)
  lock.clear('a'); lock.clear('never failed')
  assert.equal(lock.wait('a', 0), 0); assert.equal(lock.wait('b', 0), 60000)
  for (let i = 0; i < 4; i++) lock.fail('a', 0)
  assert.equal(lock.wait('a', 0), 0, 'after clearing, the count starts again from none')
})

// A sign-in can have to wait for its address and for its username at once; over HTTP both waits stop at a minute, so the
// choice between them is pinned here.
test('a sign-in that has to wait is told the longer of the two waits, in whole minutes rounded up', () => {
  assert.equal(lockoutMessage(0, 0), null, 'no wait, no refusal')
  assert.equal(lockoutMessage(MINUTE, 4 * MINUTE), 'Too many wrong attempts. Try again in 4 min.')
  assert.equal(lockoutMessage(4 * MINUTE, MINUTE), 'Too many wrong attempts. Try again in 4 min.')
  assert.equal(lockoutMessage(0, 1), 'Too many wrong attempts. Try again in 1 min.')
  assert.equal(lockoutMessage(MINUTE + 1, 0), 'Too many wrong attempts. Try again in 2 min.')
})

/* ---------- The key an address is limited by ---------- */

test('an IPv6 address counts by its /64, written out in full, an IPv4-mapped one as its IPv4 address, and an IPv4 one as it is', () => {
  const key = addressKey('2001:db8:1:2::1')
  assert.equal(key, '2001:db8:1:2::/64')
  for (const same of ['2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:DB8:1:2::9', '2001:0db8:0001:0002:0:0:0:1']) assert.equal(addressKey(same), key, same)
  for (const other of ['2001:db8:1:3::1', '2001:db8::1', '2001:db9:1:2::1']) assert.notEqual(addressKey(other), key, other)
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64'); assert.equal(addressKey('::1'), '0:0:0:0::/64'); assert.equal(addressKey('::'), '0:0:0:0::/64')
  for (const mapped of ['::ffff:198.51.100.7', '::FFFF:198.51.100.7', '::ffff:c633:6407', '0:0:0:0:0:ffff:198.51.100.7']) {
    assert.equal(addressKey(mapped), '198.51.100.7', mapped)
  }
  assert.equal(addressKey('198.51.100.7'), '198.51.100.7')
  assert.equal(addressKey('64:ff9b::198.51.100.7'), '64:ff9b:0:0::/64', 'an IPv4 address at the end of an IPv6 one that is not mapped')
})

test('an address that is not one is its own key, and none throws', () => {
  for (const odd of ['', 'unknown', 'not an address', '198.51.100', '[2001:db8::1]', ':::', '1::2::3']) assert.equal(addressKey(odd), odd, odd)
  // A zone id names this machine's network card, and is left off.
  assert.equal(addressKey('fe80::1%eth0'), 'fe80:0:0:0::/64'); assert.equal(addressKey('fe80::2%25eth1'), 'fe80:0:0:0::/64')
})

/* ---------- Rate limits ---------- */

test('a rate limit allows max per window', () => {
  const limit = createRateLimit({ windowMs: 1000, max: 5 })
  for (let i = 0; i < 5; i++) assert.equal(limit.take('ip', 0), true)
  assert.equal(limit.take('ip', 10), false); assert.equal(limit.take('ip', 1001), true)
})

test('a go that is refused does not count, so the window slides', () => {
  const limit = createRateLimit({ windowMs: 1000, max: 2 })
  assert.equal(limit.take('ip', 0), true); assert.equal(limit.take('ip', 0), true)
  assert.equal(limit.take('ip', 500), false)
  assert.equal(limit.take('ip', 1001), true)           // the two at 0 are out of the window; the refused one at 500 left no mark
  assert.equal(limit.take('ip', 1002), true)
  assert.equal(limit.take('ip', 1003), false)
})

test('a rate limit counts each key on its own, and a go leaves the window after exactly windowMs', () => {
  const limit = createRateLimit({ windowMs: 1000, max: 1 })
  assert.equal(limit.take('a', 0), true); assert.equal(limit.take('b', 0), true)
  assert.equal(limit.take('a', 999), false)
  assert.equal(limit.take('a', 1000), true)
})

test('a go given back no longer counts, and only that one go is given back', () => {
  const limit = createRateLimit({ windowMs: 1000, max: 2 })
  assert.equal(limit.take('ip', 0), true); assert.equal(limit.take('ip', 10), true)
  assert.equal(limit.take('ip', 20), false)
  limit.giveBack('ip', 10)
  assert.equal(limit.take('ip', 30), true)
  assert.equal(limit.take('ip', 40), false)
  limit.giveBack('ip', 25); limit.giveBack('other', 0)         // nothing was taken then, or by that key: no change
  assert.equal(limit.take('ip', 50), false)
  assert.equal(limit.take('ip', 1001), true, 'the go at 0 has left the window')
})

/* ---------- Both ---------- */

test('housekeeping for keys that have gone quiet never forgets one that is still locked or limited', () => {
  const lock = createLockout()
  lock.fail('first', 0)                                    // starts the first window
  for (let i = 0; i < 5; i++) lock.fail('busy', 899000)
  lock.fail('later', 900000)                               // a whole window has gone by
  assert.equal(lock.wait('busy', 900000), 59000)
  const limit = createRateLimit({ windowMs: 1000, max: 1 })
  limit.take('first', 0); limit.take('busy', 900)
  limit.take('later', 1000)
  assert.equal(limit.take('busy', 1000), false)
})

test('a time that is missing or not a number is refused, rather than quietly switching a limit off', () => {
  const lock = createLockout(), limit = createRateLimit({ windowMs: 1000, max: 1 })
  for (let i = 0; i < 5; i++) lock.fail('k', 0)
  limit.take('k', 0)
  for (const bad of [undefined, null, NaN, Infinity, '0']) {
    assert.throws(() => lock.fail('k', bad), BAD_TIME, String(bad))
    assert.throws(() => lock.wait('k', bad), BAD_TIME, String(bad))
    assert.throws(() => limit.take('k', bad), BAD_TIME, String(bad))
    assert.throws(() => lock.forgiveOne('k', bad), BAD_TIME, String(bad))
    assert.throws(() => limit.giveBack('k', bad), BAD_TIME, String(bad))
  }
  assert.equal(lock.wait('k', 0), 60000, 'the failures counted before are all still there')
  assert.equal(limit.take('k', 0), false, 'and so is the go')
})

test('a limiter with a missing or nonsense setting is refused, rather than quietly never limiting', () => {
  for (const bad of [0, -1, 1.5, NaN, Infinity, '5', null]) {
    assert.throws(() => createLockout({ windowMs: bad }), /windowMs must be a whole number of 1 or more/, String(bad))
    assert.throws(() => createLockout({ softLimit: bad }), /softLimit must be a whole number of 1 or more/, String(bad))
    assert.throws(() => createLockout({ capMs: bad }), /capMs must be a whole number of 1 or more/, String(bad))
    assert.throws(() => createRateLimit({ windowMs: bad, max: 5 }), /windowMs must be a whole number of 1 or more/, String(bad))
    assert.throws(() => createRateLimit({ windowMs: 1000, max: bad }), /max must be a whole number of 1 or more/, String(bad))
  }
  assert.throws(() => createRateLimit(), /windowMs/)
  assert.throws(() => createRateLimit({ windowMs: 1000 }), /max/)
})
