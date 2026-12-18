import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP_NAMES } from '../server/config.mjs'
import { openDatabase } from '../server/db.mjs'
import { createUser, setStatus } from '../server/accounts.mjs'
import {
  CODE_MS, GRANTS_PER_APP, KEEP_ENDED_MS, accountOf, createCode, takeCode, issueGrant, checkGrant, revokeGrants,
  recordDeletion, deletedAccounts, appsSignedIn, pruneConnect,
} from '../server/connect.mjs'

// Each test gets a database of its own, in a folder of its own that is removed when the test ends.
let folder, db
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-connect-'))
  db = openDatabase(path.join(folder, 'tidal.db'))
})
afterEach(() => {
  db.close()
  fs.rmSync(folder, { recursive: true, force: true })
})

const B64 = /^[A-Za-z0-9_-]{43}$/
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const T0 = 1_000_000_000_000
const sha256hex = (text) => crypto.createHash('sha256').update(text).digest('hex')
const pkce = () => {
  const v = crypto.randomBytes(32).toString('base64url')
  return { v, c: crypto.createHash('sha256').update(v).digest('base64url') }
}
const approved = (username, now = T0) => {
  const user = createUser(db, { username, now })
  return setStatus(db, user.id, 'approved', now)
}
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n
const grantRow = (grant) => db.prepare('SELECT * FROM grants WHERE grant_hash = ?').get(sha256hex(grant))

test('a code is 43 base64url characters and only its hash is stored', () => {
  const user = approved('sam')
  const { c } = pkce()
  const code = createCode(db, { app: 'notes', userId: user.id, challenge: c, now: T0 })
  assert.match(code, B64)
  const rows = db.prepare('SELECT * FROM connect_codes').all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].code_hash, sha256hex(code))
  assert.equal(rows[0].expires_at, T0 + CODE_MS)
  assert.equal(CODE_MS, 60_000)
  for (const value of Object.values(rows[0])) assert.notEqual(value, code)
  assert.notEqual(createCode(db, { app: 'notes', userId: user.id, challenge: c, now: T0 }), code)
})

test('a code swaps once, for its own app, before 60 seconds, with the verifier of its challenge', () => {
  const user = approved('sam')
  const { v, c } = pkce()
  const code = createCode(db, { app: 'flashcards', userId: user.id, challenge: c, now: T0 })
  assert.equal(takeCode(db, { app: 'flashcards', code, codeVerifier: v, now: T0 + 59_999 }), user.id)
  assert.equal(takeCode(db, { app: 'flashcards', code, codeVerifier: v, now: T0 + 59_999 }), null)
  assert.equal(count('connect_codes'), 0)
})

test('a wrong verifier, the other app or an expired code gives null and uses the code up', () => {
  const user = approved('sam')
  const { v, c } = pkce()
  const cases = {
    'wrong verifier': { app: 'notes', codeVerifier: pkce().v, now: T0 + 1 },
    'the other app': { app: 'flashcards', codeVerifier: v, now: T0 + 1 },
    'expired at exactly 60 seconds': { app: 'notes', codeVerifier: v, now: T0 + CODE_MS },
    'a verifier that is not text': { app: 'notes', codeVerifier: 12345, now: T0 + 1 },
    'no verifier': { app: 'notes', codeVerifier: undefined, now: T0 + 1 },
    'a verifier of another length': { app: 'notes', codeVerifier: v + 'x', now: T0 + 1 },
  }
  for (const [name, attempt] of Object.entries(cases)) {
    const code = createCode(db, { app: 'notes', userId: user.id, challenge: c, now: T0 })
    assert.equal(takeCode(db, { code, ...attempt }), null, name)
    assert.equal(takeCode(db, { app: 'notes', code, codeVerifier: v, now: T0 + 1 }), null, `${name}: then the right one`)
  }
  assert.equal(count('connect_codes'), 0)
})

test('a code that is missing, made up or not text gives null and costs nothing', () => {
  const user = approved('sam')
  const { v, c } = pkce()
  const code = createCode(db, { app: 'notes', userId: user.id, challenge: c, now: T0 })
  for (const bad of [undefined, null, 5, '', {}, crypto.randomBytes(32).toString('base64url')]) {
    assert.equal(takeCode(db, { app: 'notes', code: bad, codeVerifier: v, now: T0 + 1 }), null)
  }
  assert.equal(count('connect_codes'), 1)
  assert.equal(takeCode(db, { app: 'notes', code, codeVerifier: v, now: T0 + 1 }), user.id)
})

test('codes and grants refuse a time that is not a number, and an app that is not one', () => {
  const user = approved('sam')
  const { v, c } = pkce()
  for (const now of [undefined, NaN, '5', null]) {
    assert.throws(() => createCode(db, { app: 'notes', userId: user.id, challenge: c, now }), TypeError)
    assert.throws(() => takeCode(db, { app: 'notes', code: 'x', codeVerifier: v, now }), TypeError)
    assert.throws(() => issueGrant(db, { app: 'notes', userId: user.id, now }), TypeError)
    assert.throws(() => checkGrant(db, { app: 'notes', grant: 'x', now }), TypeError)
    assert.throws(() => revokeGrants(db, user.id, 'revoked', now), TypeError)
    assert.throws(() => recordDeletion(db, user.id, now), TypeError)
    assert.throws(() => deletedAccounts(db, now), TypeError)
    assert.throws(() => pruneConnect(db, now), TypeError)
  }
  assert.throws(() => createCode(db, { app: 'mail', userId: user.id, challenge: c, now: T0 }), /CHECK constraint failed/)
  assert.throws(() => issueGrant(db, { app: 'mail', userId: user.id, now: T0 }), /CHECK constraint failed/)
  assert.throws(() => revokeGrants(db, user.id, 'because', T0), TypeError)
})

test('a grant is 43 base64url characters and only its hash is stored', () => {
  const user = approved('sam')
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  assert.match(grant, B64)
  const rows = db.prepare('SELECT * FROM grants').all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].grant_hash, sha256hex(grant))
  assert.equal(rows[0].created_at, T0); assert.equal(rows[0].last_used_at, T0); assert.equal(rows[0].revoked_at, null)
  for (const value of Object.values(rows[0])) assert.notEqual(value, grant)
})

test('checkGrant gives the account for its own app and unknown_grant for the other app, a made-up grant or none', () => {
  const user = approved('sam')
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  const ok = checkGrant(db, { app: 'notes', grant, now: T0 + 1 })
  assert.equal(ok.user.id, user.id); assert.equal(ok.user.status, 'approved')
  assert.equal(ok.status, undefined)
  for (const bad of [crypto.randomBytes(32).toString('base64url'), '', undefined, null, 7]) {
    const result = checkGrant(db, { app: 'notes', grant: bad, now: T0 + 1 })
    assert.equal(result.status, 401); assert.deepEqual(result.body, { error: 'unknown_grant' })
  }
  const other = checkGrant(db, { app: 'flashcards', grant, now: T0 + 1 })
  assert.equal(other.status, 401); assert.deepEqual(other.body, { error: 'unknown_grant' })
})

test("a waiting account's grant is refused as pending unless pending is allowed", () => {
  const user = createUser(db, { username: 'sam', now: T0 })
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  assert.deepEqual(checkGrant(db, { app: 'notes', grant, now: T0 + 1 }), { status: 403, body: { error: 'grant_ended', reason: 'pending' } })
  const allowed = checkGrant(db, { app: 'notes', grant, now: T0 + 1, allowPending: true })
  assert.equal(allowed.user.status, 'pending')
  setStatus(db, user.id, 'approved', T0 + 2)
  assert.equal(checkGrant(db, { app: 'notes', grant, now: T0 + 3 }).user.status, 'approved')
})

test('a declined account answers declined, even when pending is allowed', () => {
  const user = approved('sam')
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  setStatus(db, user.id, 'declined', T0 + 1)
  const body = { error: 'grant_ended', reason: 'declined' }
  assert.deepEqual(checkGrant(db, { app: 'notes', grant, now: T0 + 2 }), { status: 403, body })
  assert.deepEqual(checkGrant(db, { app: 'notes', grant, now: T0 + 2, allowPending: true }), { status: 403, body })
})

test('ended grants answer 403 with their reason: revoked, declined, deleted', () => {
  for (const reason of ['revoked', 'declined', 'deleted']) {
    const user = approved(`user-${reason}`)
    const grant = issueGrant(db, { app: 'flashcards', userId: user.id, now: T0 })
    assert.equal(revokeGrants(db, user.id, reason, T0 + 5), 1)
    assert.deepEqual(checkGrant(db, { app: 'flashcards', grant, now: T0 + 6 }), { status: 403, body: { error: 'grant_ended', reason } })
    assert.equal(grantRow(grant).revoked_at, T0 + 5)
    // Ended is ended, whatever the account is now, and pending being allowed does not bring it back.
    assert.equal(checkGrant(db, { app: 'flashcards', grant, now: T0 + 6, allowPending: true }).status, 403)
    // The other app's name still gives unknown_grant, not the reason.
    assert.equal(checkGrant(db, { app: 'notes', grant, now: T0 + 6 }).status, 401)
  }
})

test("a grant whose account row is gone answers deleted, though it was never revoked", () => {
  const user = approved('sam')
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
  assert.deepEqual(checkGrant(db, { app: 'notes', grant, now: T0 + 1 }), { status: 403, body: { error: 'grant_ended', reason: 'deleted' } })
  assert.deepEqual(checkGrant(db, { app: 'notes', grant, now: T0 + 1, allowPending: true }).body, { error: 'grant_ended', reason: 'deleted' })
})

test("revokeGrants ends only that account's live grants, and an ended grant keeps its first reason", () => {
  const sam = approved('sam'), kim = approved('kim')
  const g1 = issueGrant(db, { app: 'notes', userId: sam.id, now: T0 })
  const g2 = issueGrant(db, { app: 'flashcards', userId: sam.id, now: T0 })
  const k1 = issueGrant(db, { app: 'notes', userId: kim.id, now: T0 })
  assert.equal(revokeGrants(db, sam.id, 'revoked', T0 + 10), 2)
  assert.equal(revokeGrants(db, sam.id, 'deleted', T0 + 20), 0)
  for (const [app, grant] of [['notes', g1], ['flashcards', g2]]) {
    assert.deepEqual(checkGrant(db, { app, grant, now: T0 + 30 }).body, { error: 'grant_ended', reason: 'revoked' })
    assert.equal(grantRow(grant).revoked_at, T0 + 10)
  }
  assert.equal(checkGrant(db, { app: 'notes', grant: k1, now: T0 + 30 }).user.id, kim.id)
  // A new sign-in after the revoking is a live grant again, and a later revoke counts only that one.
  const g3 = issueGrant(db, { app: 'notes', userId: sam.id, now: T0 + 40 })
  assert.equal(revokeGrants(db, sam.id, 'declined', T0 + 50), 1)
  assert.deepEqual(checkGrant(db, { app: 'notes', grant: g3, now: T0 + 60 }).body, { error: 'grant_ended', reason: 'declined' })
  assert.deepEqual(checkGrant(db, { app: 'notes', grant: g1, now: T0 + 60 }).body, { error: 'grant_ended', reason: 'revoked' })
})

test("the 51st live grant for one app ends the oldest; the other app's and ended ones are untouched", () => {
  const sam = approved('sam'), kim = approved('kim')
  assert.equal(GRANTS_PER_APP, 50)
  const kimGrant = issueGrant(db, { app: 'notes', userId: kim.id, now: T0 })
  const ended = issueGrant(db, { app: 'notes', userId: sam.id, now: T0 })
  revokeGrants(db, sam.id, 'revoked', T0 + 1)
  const flash = issueGrant(db, { app: 'flashcards', userId: sam.id, now: T0 + 2 })
  // Ended grants do not count towards the 50, whether newer or older than the live ones.
  const live = []
  // Same millisecond for all of them: rowid breaks the tie, so the first made is the oldest.
  for (let i = 0; i < GRANTS_PER_APP; i++) live.push(issueGrant(db, { app: 'notes', userId: sam.id, now: T0 + 10 }))
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM grants WHERE user_id = ? AND app = 'notes' AND revoked_at IS NULL").get(sam.id).n, 50)
  assert.ok(checkGrant(db, { app: 'notes', grant: live[0], now: T0 + 11 }).user)
  const extra = issueGrant(db, { app: 'notes', userId: sam.id, now: T0 + 10 })
  assert.equal(checkGrant(db, { app: 'notes', grant: live[0], now: T0 + 11 }).status, 401)
  assert.ok(checkGrant(db, { app: 'notes', grant: live[1], now: T0 + 11 }).user)
  assert.ok(checkGrant(db, { app: 'notes', grant: extra, now: T0 + 11 }).user)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM grants WHERE user_id = ? AND app = 'notes' AND revoked_at IS NULL").get(sam.id).n, 50)
  assert.ok(checkGrant(db, { app: 'flashcards', grant: flash, now: T0 + 11 }).user)
  assert.ok(checkGrant(db, { app: 'notes', grant: kimGrant, now: T0 + 11 }).user)
  assert.deepEqual(checkGrant(db, { app: 'notes', grant: ended, now: T0 + 11 }).body, { error: 'grant_ended', reason: 'revoked' })
})

test('last_used_at moves on at most once an hour', () => {
  const user = approved('sam')
  const grant = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  checkGrant(db, { app: 'notes', grant, now: T0 + HOUR })
  assert.equal(grantRow(grant).last_used_at, T0, 'exactly an hour is not over an hour')
  checkGrant(db, { app: 'notes', grant, now: T0 + HOUR + 1 })
  assert.equal(grantRow(grant).last_used_at, T0 + HOUR + 1)
  checkGrant(db, { app: 'notes', grant, now: T0 + HOUR + 60_000 })
  assert.equal(grantRow(grant).last_used_at, T0 + HOUR + 1)
  // A refused check is not a use.
  revokeGrants(db, user.id, 'revoked', T0 + 3 * HOUR)
  checkGrant(db, { app: 'notes', grant, now: T0 + 5 * HOUR })
  assert.equal(grantRow(grant).last_used_at, T0 + HOUR + 1)
})

test('accountOf keeps the five fields an app may see', () => {
  const user = approved('Sam')
  assert.deepEqual(accountOf(user), { id: user.id, username: 'Sam', displayName: 'Sam', status: 'approved', role: 'user' })
  assert.equal(Object.keys(accountOf(user)).length, 5)
})

test('deletedAccounts lists the last 90 days, oldest first, as { id, deletedAt }', () => {
  assert.equal(KEEP_ENDED_MS, 90 * DAY)
  const now = T0 + 200 * DAY
  recordDeletion(db, 'b', now - 10 * DAY)
  recordDeletion(db, 'a', now - 20 * DAY)
  recordDeletion(db, 'edge', now - KEEP_ENDED_MS)
  recordDeletion(db, 'old', now - KEEP_ENDED_MS - 1)
  recordDeletion(db, 'new', now)
  assert.deepEqual(deletedAccounts(db, now), [
    { id: 'a', deletedAt: now - 20 * DAY }, { id: 'b', deletedAt: now - 10 * DAY }, { id: 'new', deletedAt: now },
  ])
  // Recording one again keeps the first time.
  recordDeletion(db, 'a', now)
  assert.equal(deletedAccounts(db, now)[0].deletedAt, now - 20 * DAY)
})

test('pruneConnect drops expired codes, grants ended over 90 days ago and deletions over 90 days old, and nothing newer', () => {
  const user = approved('sam')
  const { c } = pkce()
  const now = T0 + 200 * DAY
  const make = (app, madeAt) => createCode(db, { app, userId: user.id, challenge: c, now: madeAt })
  const expired = make('notes', now - CODE_MS)       // expires exactly now
  const live = make('notes', now - CODE_MS + 1)
  const oldEnded = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  const edgeEnded = issueGrant(db, { app: 'flashcards', userId: user.id, now: T0 })
  const newEnded = issueGrant(db, { app: 'flashcards', userId: user.id, now: T0 })
  const liveOld = issueGrant(db, { app: 'notes', userId: user.id, now: T0 })
  db.prepare('UPDATE grants SET revoked_at = ?, revoked_reason = ? WHERE grant_hash = ?').run(now - KEEP_ENDED_MS - 1, 'revoked', sha256hex(oldEnded))
  db.prepare('UPDATE grants SET revoked_at = ?, revoked_reason = ? WHERE grant_hash = ?').run(now - KEEP_ENDED_MS, 'revoked', sha256hex(edgeEnded))
  db.prepare('UPDATE grants SET revoked_at = ?, revoked_reason = ? WHERE grant_hash = ?').run(now - KEEP_ENDED_MS + 1, 'revoked', sha256hex(newEnded))
  recordDeletion(db, 'gone-old', now - KEEP_ENDED_MS)
  recordDeletion(db, 'gone-new', now - KEEP_ENDED_MS + 1)
  pruneConnect(db, now)
  assert.deepEqual(db.prepare('SELECT code_hash FROM connect_codes').all().map((r) => r.code_hash), [sha256hex(live)])
  assert.equal(grantRow(oldEnded), undefined)
  assert.equal(grantRow(edgeEnded), undefined)
  assert.ok(grantRow(newEnded)); assert.ok(grantRow(liveOld))
  assert.deepEqual(db.prepare('SELECT user_id FROM deleted_accounts').all().map((r) => r.user_id), ['gone-new'])
  assert.notEqual(sha256hex(expired), sha256hex(live))
})

test('appsSignedIn lists the apps each account has a live grant for', () => {
  const sam = approved('sam'), kim = approved('kim'), lee = approved('lee')
  issueGrant(db, { app: 'flashcards', userId: sam.id, now: T0 })
  issueGrant(db, { app: 'notes', userId: sam.id, now: T0 })
  issueGrant(db, { app: 'notes', userId: sam.id, now: T0 + 1 })
  issueGrant(db, { app: 'flashcards', userId: kim.id, now: T0 })
  issueGrant(db, { app: 'notes', userId: lee.id, now: T0 })
  const map = appsSignedIn(db)
  assert.ok(map instanceof Map)
  assert.deepEqual(map.get(sam.id), ['notes', 'flashcards'])
  assert.deepEqual(map.get(kim.id), ['flashcards'])
  assert.deepEqual(map.get(lee.id), ['notes'])
  revokeGrants(db, sam.id, 'revoked', T0 + 5)
  assert.equal(appsSignedIn(db).has(sam.id), false)
  assert.equal(appsSignedIn(db).size, 2)
})

test('appsSignedIn lists Blank after Notes and GetFlashed, whatever order the grants were made in', () => {
  const sam = approved('sam'), kim = approved('kim'), lee = approved('lee')
  issueGrant(db, { app: 'blank', userId: sam.id, now: T0 })
  issueGrant(db, { app: 'flashcards', userId: sam.id, now: T0 })
  issueGrant(db, { app: 'notes', userId: sam.id, now: T0 })
  issueGrant(db, { app: 'blank', userId: kim.id, now: T0 })
  issueGrant(db, { app: 'notes', userId: kim.id, now: T0 })
  issueGrant(db, { app: 'blank', userId: lee.id, now: T0 })
  const map = appsSignedIn(db)
  assert.deepEqual(map.get(sam.id), ['notes', 'flashcards', 'blank'])
  assert.deepEqual(map.get(kim.id), ['notes', 'blank'])
  assert.deepEqual(map.get(lee.id), ['blank'])
  revokeGrants(db, kim.id, 'revoked', T0 + 5)
  assert.equal(appsSignedIn(db).has(kim.id), false)
  assert.equal(appsSignedIn(db).size, 2)
})

test("appsSignedIn lists the apps in the order APP_NAMES has them, whichever order the grants were made in", () => {
  const order = Object.keys(APP_NAMES)
  const permutations = (apps) => (apps.length < 2 ? [apps] : apps.flatMap((app, i) => permutations([...apps.slice(0, i), ...apps.slice(i + 1)]).map((rest) => [app, ...rest])))
  const all = permutations(order)
  assert.equal(all.length, 6)
  all.forEach((made, n) => {
    const user = approved(`user${n}`)
    made.forEach((app, i) => issueGrant(db, { app, userId: user.id, now: T0 + i }))
    assert.deepEqual(appsSignedIn(db).get(user.id), order, `made in the order ${made.join(', ')}`)
  })
})

test("Blank has codes and grants of its own: the tables take 'blank', and no other app can swap or use them", () => {
  const sam = approved('sam')
  const { v, c } = pkce()
  const blankCode = () => createCode(db, { app: 'blank', userId: sam.id, challenge: c, now: T0 })
  assert.equal(takeCode(db, { app: 'notes', code: blankCode(), codeVerifier: v, now: T0 + 1 }), null, "Notes can't swap Blank's code")
  assert.equal(takeCode(db, { app: 'flashcards', code: blankCode(), codeVerifier: v, now: T0 + 1 }), null, "GetFlashed can't swap Blank's code")
  assert.equal(takeCode(db, { app: 'blank', code: blankCode(), codeVerifier: v, now: T0 + 59_999 }), sam.id)
  for (const app of ['notes', 'flashcards']) {
    const code = createCode(db, { app, userId: sam.id, challenge: c, now: T0 })
    assert.equal(takeCode(db, { app: 'blank', code, codeVerifier: v, now: T0 + 1 }), null, `Blank can't swap ${app}'s code`)
  }

  const grant = issueGrant(db, { app: 'blank', userId: sam.id, now: T0 })
  assert.equal(grantRow(grant).app, 'blank')
  assert.equal(checkGrant(db, { app: 'blank', grant, now: T0 + 1 }).user.id, sam.id)
  for (const app of ['notes', 'flashcards']) {
    assert.deepEqual(checkGrant(db, { app, grant, now: T0 + 1 }), { status: 401, body: { error: 'unknown_grant' } }, `${app} can't use Blank's grant`)
    const theirs = issueGrant(db, { app, userId: sam.id, now: T0 })
    assert.equal(checkGrant(db, { app: 'blank', grant: theirs, now: T0 + 1 }).status, 401, `Blank can't use ${app}'s grant`)
  }
  // Blank's live grants are kept 50 at a time, as for the others, and the other apps' are not counted.
  for (let i = 0; i < GRANTS_PER_APP; i++) issueGrant(db, { app: 'blank', userId: sam.id, now: T0 + 10 })
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM grants WHERE user_id = ? AND app = 'blank' AND revoked_at IS NULL").get(sam.id).n, GRANTS_PER_APP)
  assert.equal(checkGrant(db, { app: 'blank', grant, now: T0 + 11 }).status, 401, 'the oldest ended')
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM grants WHERE user_id = ? AND app != 'blank' AND revoked_at IS NULL").get(sam.id).n, 2)
})
