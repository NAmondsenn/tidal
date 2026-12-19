// /internal/*: which account another server may act for. An app comes in with its own key (and for anything of an account's own,
// the grant it was given at sign-in), the old sync key still acts on the admin while it is set, and nothing that came through the
// tunnel gets in. The codes and grants themselves are tested in connect-store.test.mjs, the browser's half in connect.test.mjs.
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { startServer, NOTES_KEY, FLASHCARDS_KEY, BLANK_KEY, SYNC_KEY } from './helpers.mjs'

const B64 = /^[A-Za-z0-9_-]{43}$/
const INVALID = { error: 'invalid_code' }
const UNKNOWN = { error: 'unknown_grant' }
const WRONG_APP = { error: 'Not for this app.' }
const sha256hex = (text) => crypto.createHash('sha256').update(text).digest('hex')

// Runs `sql` on tidal.db straight from the file (the server has it open too, which SQLite allows).
function writeDb(t, sql, ...params) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    return db.prepare(sql).run(...params)
  } finally {
    db.close()
  }
}

/** The swap of a code, as an app would send it. */
const swap = (t, code, codeVerifier, key = NOTES_KEY) => t.internalCall('POST', '/connect/token', { key, body: { code, codeVerifier } })

describe('who may call', () => {
  let t, sam, grant
  before(async () => {
    t = await startServer()
    sam = await t.approved('sam')
    grant = (await t.signInApp(sam.cookie)).grant
  })
  after(() => t.stop())

  test('a request that came through the tunnel is refused on every internal route, whatever it carries', async () => {
    const headers = { 'cf-connecting-ip': '203.0.113.9' }
    const routes = [['POST', '/connect/token'], ['GET', '/account'], ['GET', '/timer?app=notes'], ['GET', '/timer?app=blank'], ['POST', '/timer'], ['GET', '/study/blank'], ['POST', '/reconcile/notes'], ['GET', '/deleted-accounts'], ['GET', '/nothing']]
    for (const [method, route] of routes) {
      for (const [name, key] of [['the app key', NOTES_KEY], ["Blank's key", BLANK_KEY], ['the sync key', SYNC_KEY], ['a wrong key', 'x'.repeat(40)], ['no key', null]]) {
        for (const withGrant of [false, true]) {
          const res = await t.internalCall(method, route, { key, grant: withGrant ? grant : undefined, headers, body: method === 'POST' ? {} : undefined })
          assert.equal(res.status, 403, `${method} ${route} with ${name}${withGrant ? ' and a grant' : ''}`)
          assert.deepEqual(res.body, { error: 'Internal routes are not open from outside.' })
        }
      }
    }
  })

  test('no key or a wrong key is 401; the sync key on the new routes is 401', async () => {
    for (const key of [null, 'x'.repeat(40), NOTES_KEY.slice(1), `${NOTES_KEY}x`, '']) {
      const res = await t.internalCall('GET', '/account', { key, grant })
      assert.equal(res.status, 401, String(key)); assert.deepEqual(res.body, { error: 'Wrong key.' })
    }
    const noBearer = await t.internalCall('GET', '/account', { key: null, grant, headers: { Authorization: NOTES_KEY } })
    assert.equal(noBearer.status, 401)
    for (const [method, route] of [['POST', '/connect/token'], ['GET', '/account'], ['GET', '/deleted-accounts']]) {
      const res = await t.internalCall(method, route, { key: SYNC_KEY, body: method === 'POST' ? {} : undefined })
      assert.equal(res.status, 401, route); assert.deepEqual(res.body, { error: 'Wrong key.' })
    }
  })

  test('an unknown route, or a known one with the wrong method, is 404 for an app', async () => {
    assert.equal((await t.internalCall('GET', '/nothing', { grant })).status, 404)
    assert.equal((await t.internalCall('GET', '/connect/token', { grant })).status, 404)
    assert.equal((await t.internalCall('POST', '/account', { grant, body: {} })).status, 404)
    assert.equal((await t.internalCall('GET', '/reconcile/notes', { grant })).status, 404)
    // Blank has no reconcile or exams route: it is not sent actions, it reads.
    for (const route of ['/reconcile/blank', '/exams/blank']) {
      assert.equal((await t.internalCall('POST', route, { key: BLANK_KEY, grant, body: {} })).status, 404, route)
    }
    // Its one study route is a read of its own: no other method, and no such route for the other apps.
    assert.equal((await t.internalCall('POST', '/study/blank', { key: BLANK_KEY, grant, body: {} })).status, 404)
    for (const key of [NOTES_KEY, FLASHCARDS_KEY, BLANK_KEY]) {
      for (const route of ['/study', '/study/', '/study/notes', '/study/flashcards', '/study/blank/', '/study/Blank']) {
        assert.equal((await t.internalCall('GET', route, { key, grant })).status, 404, route)
      }
    }
  })
})

// Sign-ups are limited to five an hour per server, so each group makes only the accounts it needs.
describe('swapping a code', () => {
  let t, sam
  before(async () => {
    t = await startServer()
    sam = await t.approved('sam')
  })
  after(() => t.stop())

  test('the token route swaps a code once for the account and a grant', async () => {
    const { code, verifier } = await t.codeFor(sam.cookie)
    const res = await swap(t, code, verifier)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.account, { id: sam.id, username: 'sam', displayName: 'sam', status: 'approved', role: 'user' })
    assert.match(res.body.grant, B64)
    assert.deepEqual(Object.keys(res.body).sort(), ['account', 'grant'])
    const again = await swap(t, code, verifier)
    assert.equal(again.status, 400); assert.deepEqual(again.body, INVALID)
  })

  test("a wrong verifier, the other app's key or an expired code all answer invalid_code, and use the code up", async () => {
        const attempts = {
      'a wrong verifier': (c) => swap(t, c.code, 'v'.repeat(43)),
      'no verifier': (c) => swap(t, c.code, undefined),
      'a verifier that is not text': (c) => swap(t, c.code, 7),
      "the other app's key": (c) => swap(t, c.code, c.verifier, FLASHCARDS_KEY),
      'a code that is not text': (c) => swap(t, { code: c.code }, c.verifier),
      'an expired code': (c) => {
        writeDb(t, 'UPDATE connect_codes SET expires_at = ? WHERE code_hash = ?', Date.now() - 1, sha256hex(c.code))
        return swap(t, c.code, c.verifier)
      },
    }
    for (const [name, attempt] of Object.entries(attempts)) {
      const c = await t.codeFor(sam.cookie)
      const res = await attempt(c)
      assert.equal(res.status, 400, name); assert.deepEqual(res.body, INVALID, name)
      if (name !== 'a code that is not text') {
        const right = await swap(t, c.code, c.verifier)
        assert.equal(right.status, 400, `${name}: the right swap afterwards finds the code used up`)
      }
    }
    assert.deepEqual((await swap(t, 'made-up', 'v'.repeat(43))).body, INVALID)
    assert.deepEqual((await t.internalCall('POST', '/connect/token', { body: {} })).body, INVALID)
  })

  test("Blank swaps its own code with its own key for the account and a grant, and no other app's key can", async () => {
    const mine = await t.codeFor(sam.cookie, 'blank')
    const res = await swap(t, mine.code, mine.verifier, BLANK_KEY)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.account, { id: sam.id, username: 'sam', displayName: 'sam', status: 'approved', role: 'user' })
    assert.match(res.body.grant, B64)
    assert.deepEqual(Object.keys(res.body).sort(), ['account', 'grant'])
    assert.deepEqual((await swap(t, mine.code, mine.verifier, BLANK_KEY)).body, INVALID, 'it works once')

    // Notes' and GetFlashed's keys get invalid_code for a Blank code, and the code is used up; and Blank's key gets it for theirs.
    for (const [name, key, app] of [["Notes' key on Blank's code", NOTES_KEY, 'blank'], ["GetFlashed's key on Blank's code", FLASHCARDS_KEY, 'blank'],
      ["Blank's key on Notes' code", BLANK_KEY, 'notes'], ["Blank's key on GetFlashed's code", BLANK_KEY, 'flashcards']]) {
      const c = await t.codeFor(sam.cookie, app)
      const wrong = await swap(t, c.code, c.verifier, key)
      assert.equal(wrong.status, 400, name); assert.deepEqual(wrong.body, INVALID, name)
      const right = await swap(t, c.code, c.verifier, app === 'blank' ? BLANK_KEY : app === 'notes' ? NOTES_KEY : FLASHCARDS_KEY)
      assert.equal(right.status, 400, `${name}: the right key afterwards finds the code used up`)
    }
  })

  test('two swaps of one code at once: exactly one gets a grant', async () => {
        for (let round = 0; round < 3; round++) {
      const { code, verifier } = await t.codeFor(sam.cookie)
      const both = await Promise.all([swap(t, code, verifier), swap(t, code, verifier)])
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 400])
      assert.deepEqual(both.find((r) => r.status === 400).body, INVALID)
    }
  })

  test('a code whose account was declined or deleted before the swap answers invalid_code', async () => {
    const dee = await t.approved('dee'), del = await t.approved('del')
    const forDee = await t.codeFor(dee.cookie), forDel = await t.codeFor(del.cookie)
    assert.equal((await t.api('POST', `/admin/accounts/${dee.id}/decline`, {})).status, 200)
    assert.equal((await t.api('DELETE', `/admin/accounts/${del.id}`)).status, 200)
    for (const c of [forDee, forDel]) {
      const res = await swap(t, c.code, c.verifier)
      assert.equal(res.status, 400); assert.deepEqual(res.body, INVALID)
    }
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM grants WHERE user_id IN (?, ?)').get(dee.id, del.id).n, 0, 'no grant was made')
    } finally {
      db.close()
    }
  })

  test('a waiting account gets a grant, and the account says pending', async () => {
    const waiting = await t.signup('wendy', 'Wendy-password-1')
    const signedIn = await t.signInApp(waiting.cookie)
    assert.equal(signedIn.account.status, 'pending')
    assert.match(signedIn.grant, B64)
  })
})

describe('what a grant lets an app do', () => {
  let t, sam, samGrant, samFlash, samBlank, waitingGrant
  before(async () => {
    t = await startServer()
    sam = await t.approved('sam')
    waitingGrant = (await t.signInApp((await t.signup('wendy', 'Wendy-password-1')).cookie)).grant
    samGrant = (await t.signInApp(sam.cookie)).grant
    samFlash = (await t.signInApp(sam.cookie, 'flashcards')).grant
    samBlank = (await t.signInApp(sam.cookie, 'blank')).grant
  })
  after(() => t.stop())

  test("/internal/account answers the grant's account, a waiting one too", async () => {
    const res = await t.internalCall('GET', '/account', { grant: samGrant })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { account: { id: sam.id, username: 'sam', displayName: 'sam', status: 'approved', role: 'user' } })
    const pending = await t.internalCall('GET', '/account', { grant: waitingGrant })
    assert.equal(pending.status, 200); assert.equal(pending.body.account.status, 'pending')
  })

  test("/internal/account answers Blank's key and grant with the account, a waiting one too", async () => {
    const res = await t.internalCall('GET', '/account', { key: BLANK_KEY, grant: samBlank })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { account: { id: sam.id, username: 'sam', displayName: 'sam', status: 'approved', role: 'user' } })
    const waiting = await t.signup('wanda', 'Wanda-password-1')
    const grant = (await t.signInApp(waiting.cookie, 'blank')).grant
    const pending = await t.internalCall('GET', '/account', { key: BLANK_KEY, grant })
    assert.equal(pending.status, 200); assert.equal(pending.body.account.status, 'pending')
    // A waiting account's Blank grant is refused everywhere but /account, as the others' are.
    const refused = await t.internalCall('GET', '/timer?app=blank', { key: BLANK_KEY, grant })
    assert.equal(refused.status, 403); assert.deepEqual(refused.body, { error: 'grant_ended', reason: 'pending' })
  })

  test("Blank's grant is no good to Notes' or GetFlashed's key, nor theirs to Blank's: 401 unknown_grant", async () => {
    const pairs = [
      ['Notes key with a Blank grant', NOTES_KEY, samBlank], ['GetFlashed key with a Blank grant', FLASHCARDS_KEY, samBlank],
      ['Blank key with a Notes grant', BLANK_KEY, samGrant], ['Blank key with a GetFlashed grant', BLANK_KEY, samFlash],
    ]
    for (const [name, key, grant] of pairs) {
      const res = await t.internalCall('GET', '/account', { key, grant })
      assert.equal(res.status, 401, name); assert.deepEqual(res.body, UNKNOWN, name)
    }
    for (const grant of [undefined, '', 'made-up', 'g'.repeat(43)]) {
      const res = await t.internalCall('GET', '/account', { key: BLANK_KEY, grant })
      assert.equal(res.status, 401, String(grant)); assert.deepEqual(res.body, UNKNOWN)
    }
  })

  test("a missing, made-up or other app's grant is 401 unknown_grant", async () => {
    for (const grant of [undefined, '', 'made-up', 'g'.repeat(43), samFlash, samBlank]) {
      for (const [method, route, body] of [['GET', '/account'], ['GET', '/timer?app=notes'], ['POST', '/timer', { app: 'notes', action: 'activity' }], ['POST', '/reconcile/notes', { items: [], deleted: [] }]]) {
        const res = await t.internalCall(method, route, { grant, body })
        assert.equal(res.status, 401, `${route} with ${String(grant)}`); assert.deepEqual(res.body, UNKNOWN)
      }
    }
    // GetFlashed's grant is no good to Notes' key, and the other way round.
    assert.deepEqual((await t.internalCall('POST', '/exams/flashcards', { key: FLASHCARDS_KEY, grant: samGrant, body: { items: [], deleted: [] } })).body, UNKNOWN)
  })

  test("the timer, reconcile and exams routes act on the grant's account and never the admin's", async () => {
    const physics = (await t.api('POST', '/subjects', { name: 'Physics' })).body.subjects.find((s) => s.name === 'Physics')
    await t.api('POST', '/timer', { action: 'start', subjectId: physics.id })
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Chemistry' })
    const adminBefore = sha256hex(t.readStateText())

    const notes = await t.internalCall('POST', '/reconcile/notes', { grant: samGrant, body: { items: [], deleted: [] } })
    assert.equal(notes.status, 200)
    assert.deepEqual(notes.body.actions.create.map((c) => c.name), ['Chemistry'])

    const timer = await t.internalCall('GET', '/timer?app=notes', { grant: samGrant })
    assert.equal(timer.status, 200); assert.equal(timer.body.timer.active, false, "the admin's running timer is not Sam's")
    assert.deepEqual(timer.body.subjects.map((s) => s.name), ['Chemistry'])
    const started = await t.internalCall('POST', '/timer', { grant: samGrant, body: { app: 'notes', action: 'start', itemId: notes.body.actions.create[0].id } })
    assert.equal(started.status, 200); assert.equal(started.body.timer.active, true)
    assert.equal(started.body.timer.subject.name, 'Chemistry')

    const exams = await t.internalCall('POST', '/exams/flashcards', { key: FLASHCARDS_KEY, grant: samFlash, body: { items: [], deleted: [] } })
    assert.equal(exams.status, 200); assert.deepEqual(Object.keys(exams.body), ['actions'])

    const admin = t.readState()
    assert.equal(admin.timer.active, true, "the admin's timer still runs")
    assert.deepEqual(admin.subjects.map((s) => s.name), ['Physics'])
    // Only the timer's own bookkeeping may differ: the admin's saved state must not have been written by Sam's calls.
    assert.equal(sha256hex(t.readStateText()), adminBefore, "the admin's state is untouched")
    const samState = (await t.apiAs(sam.cookie, 'GET', '/state')).body
    assert.equal(samState.timer.active, true)
    assert.deepEqual(samState.subjects.map((s) => s.name), ['Chemistry'])
  })

  test("reconcile/notes takes only Notes' key; reconcile/flashcards and exams/flashcards only GetFlashed's", async () => {
    const cases = [
      ['/reconcile/notes', NOTES_KEY, samGrant, FLASHCARDS_KEY, samFlash],
      ['/reconcile/notes', NOTES_KEY, samGrant, BLANK_KEY, samBlank],
      ['/reconcile/flashcards', FLASHCARDS_KEY, samFlash, NOTES_KEY, samGrant],
      ['/reconcile/flashcards', FLASHCARDS_KEY, samFlash, BLANK_KEY, samBlank],
      ['/exams/flashcards', FLASHCARDS_KEY, samFlash, NOTES_KEY, samGrant],
      ['/exams/flashcards', FLASHCARDS_KEY, samFlash, BLANK_KEY, samBlank],
    ]
    for (const [route, rightKey, rightGrant, wrongKey, itsOwnGrant] of cases) {
      const body = { items: [], deleted: [] }
      const refused = await t.internalCall('POST', route, { key: wrongKey, grant: itsOwnGrant, body })
      assert.equal(refused.status, 403, route); assert.deepEqual(refused.body, WRONG_APP)
      assert.equal((await t.internalCall('POST', route, { key: wrongKey, body })).status, 403, `${route}: refused before the grant is looked at`)
      assert.equal((await t.internalCall('POST', route, { key: rightKey, grant: rightGrant, body })).status, 200, route)
    }
  })

  test('the timer refuses an app that is not the key\'s, in the query or the body', async () => {
    const query = await t.internalCall('GET', '/timer?app=flashcards', { grant: samGrant })
    assert.equal(query.status, 403); assert.deepEqual(query.body, WRONG_APP)
    const body = await t.internalCall('POST', '/timer', { grant: samGrant, body: { app: 'flashcards', action: 'activity' } })
    assert.equal(body.status, 403); assert.deepEqual(body.body, WRONG_APP)
    const noGrant = await t.internalCall('GET', '/timer?app=flashcards')
    assert.equal(noGrant.status, 403, 'before the grant is looked at')
    for (const app of ['', 'tidal', undefined]) {
      assert.deepEqual((await t.internalCall('POST', '/timer', { grant: samGrant, body: { app, action: 'activity' } })).body, { error: 'Unknown app.' })
    }
    assert.equal((await t.internalCall('GET', '/timer', { grant: samGrant })).status, 400)
    const own = await t.internalCall('GET', '/timer?app=flashcards', { key: FLASHCARDS_KEY, grant: samFlash })
    assert.equal(own.status, 200)
  })

  test("a Notes or GetFlashed key naming Blank's timer, or Blank's key naming theirs, is refused before the grant is looked at", async () => {
    for (const key of [NOTES_KEY, FLASHCARDS_KEY]) {
      const own = key === NOTES_KEY ? samGrant : samFlash
      for (const grant of [own, undefined]) {
        const query = await t.internalCall('GET', '/timer?app=blank', { key, grant })
        assert.equal(query.status, 403); assert.deepEqual(query.body, WRONG_APP)
        const body = await t.internalCall('POST', '/timer', { key, grant, body: { app: 'blank', action: 'activity' } })
        assert.equal(body.status, 403); assert.deepEqual(body.body, WRONG_APP)
      }
    }
    for (const app of ['notes', 'flashcards']) {
      const query = await t.internalCall('GET', `/timer?app=${app}`, { key: BLANK_KEY, grant: samBlank })
      assert.equal(query.status, 403, app); assert.deepEqual(query.body, WRONG_APP)
      const body = await t.internalCall('POST', '/timer', { key: BLANK_KEY, grant: samBlank, body: { app, action: 'activity' } })
      assert.equal(body.status, 403, app); assert.deepEqual(body.body, WRONG_APP)
    }
    // Blank's key still needs its own grant for its own app.
    const noGrant = await t.internalCall('GET', '/timer?app=blank', { key: BLANK_KEY })
    assert.equal(noGrant.status, 401); assert.deepEqual(noGrant.body, UNKNOWN)
    const other = await t.internalCall('GET', '/timer?app=blank', { key: BLANK_KEY, grant: samGrant })
    assert.equal(other.status, 401); assert.deepEqual(other.body, UNKNOWN)
  })

  test("a waiting account's grant is refused everywhere but /internal/account with reason pending", async () => {
    const grant = waitingGrant
    for (const [method, route, body] of [['GET', '/timer?app=notes'], ['POST', '/timer', { app: 'notes', action: 'activity' }], ['POST', '/reconcile/notes', { items: [], deleted: [] }]]) {
      const res = await t.internalCall(method, route, { grant, body })
      assert.equal(res.status, 403, route); assert.deepEqual(res.body, { error: 'grant_ended', reason: 'pending' })
    }
    assert.equal((await t.internalCall('GET', '/account', { grant })).status, 200)
  })

  test('a grant that ended says why on every route, and acts on nothing', async () => {
    const lee = await t.approved('lee')
    const { grant } = await t.signInApp(lee.cookie)
    assert.equal((await t.api('POST', `/admin/accounts/${lee.id}/decline`, {})).status, 200)
    for (const [method, route] of [['GET', '/account'], ['GET', '/timer?app=notes']]) {
      const res = await t.internalCall(method, route, { grant })
      assert.equal(res.status, 403, route); assert.deepEqual(res.body, { error: 'grant_ended', reason: 'declined' })
    }
  })
})

// What Blank reads and runs through Tidal: its subjects and exams, and the timer, for the grant's account. Sign-ups are limited to
// five an hour per server and this group makes four.
describe("Blank's subjects, exams and timer", () => {
  const PUBLIC = 'https://tidal.example'
  const AT = 1_900_000_123_456                  // not a whole number of seconds, so any rounding shows
  const NO_SUBJECT = { error: 'That isn’t a subject in Tidal yet. Try again in a few seconds.' }
  let t, sam, lee, samBlank, leeBlank, samNotes, samFlash
  let maths, physics, chemistry, leeOnly, biology, adminOnly, mathsFinal, essay, mock

  /** A call to /internal as Blank, with Sam's Blank grant unless `grant` says otherwise. */
  const asBlank = (method, route, options = {}) => t.internalCall(method, route, { key: BLANK_KEY, grant: samBlank, ...options })
  const timerAs = (body, options = {}) => asBlank('POST', '/timer', { body: { app: 'blank', ...body }, ...options })
  const stateOf = async (cookie = sam.cookie) => (await t.apiAs(cookie, 'GET', '/state')).body
  /** Stops Sam's timer through the page, so a test starts with none running whatever the one before it did. */
  const reset = async () => assert.equal((await t.apiAs(sam.cookie, 'POST', '/timer', { action: 'stop' })).status, 200)
  const subjectsOf = (state) => Object.fromEntries(state.subjects.map((s) => [s.name, s]))
  const examsOf = (state) => Object.fromEntries(state.exams.map((e) => [e.name, e]))

  // Changes an account's saved state in tidal.db (the server has to be stopped, since it keeps states in memory).
  function editState(userId, change) {
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
    try {
      const state = JSON.parse(db.prepare('SELECT json FROM user_state WHERE user_id = ?').get(userId).json)
      change(state)
      db.prepare('UPDATE user_state SET json = ? WHERE user_id = ?').run(JSON.stringify(state), userId)
    } finally {
      db.close()
    }
  }

  before(async () => {
    t = await startServer({ env: { TIDAL_PUBLIC_URL: PUBLIC } })
    sam = await t.approved('sam')
    lee = await t.approved('lee')
    samBlank = (await t.signInApp(sam.cookie, 'blank')).grant
    leeBlank = (await t.signInApp(lee.cookie, 'blank')).grant
    samNotes = (await t.signInApp(sam.cookie, 'notes')).grant
    samFlash = (await t.signInApp(sam.cookie, 'flashcards')).grant

    // Sam: three subjects and three exams, one of each deleted. Lee and the admin: one of each of their own.
    for (const name of ['Maths', 'Physics', 'Chemistry']) await t.apiAs(sam.cookie, 'POST', '/subjects', { name })
    let state = await stateOf()
    ;[maths, physics, chemistry] = ['Maths', 'Physics', 'Chemistry'].map((name) => subjectsOf(state)[name])
    await t.apiAs(sam.cookie, 'POST', '/exams', { kind: 'exam', name: 'Maths final', subjectId: maths.id, at: AT, location: 'Hall A', notes: 'Bring a calculator', durationMin: 90 })
    await t.apiAs(sam.cookie, 'POST', '/exams', { kind: 'coursework', name: 'Essay', subjectId: physics.id, at: AT + 86_400_000, notes: 'Draft' })
    await t.apiAs(sam.cookie, 'POST', '/exams', { kind: 'exam', name: 'Mock', subjectId: chemistry.id, at: AT + 2 * 86_400_000 })
    state = await stateOf()
    ;[mathsFinal, essay, mock] = ['Maths final', 'Essay', 'Mock'].map((name) => examsOf(state)[name])
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', `/subjects/${chemistry.id}`)).status, 200)
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', `/exams/${mock.id}`)).status, 200)
    // Lee also has an exam on a subject that was deleted after it was made.
    for (const name of ['Lee only', 'Biology']) await t.apiAs(lee.cookie, 'POST', '/subjects', { name })
    state = await stateOf(lee.cookie)
    leeOnly = subjectsOf(state)['Lee only']; biology = subjectsOf(state).Biology
    await t.apiAs(lee.cookie, 'POST', '/exams', { name: 'Lee exam', at: AT })
    await t.apiAs(lee.cookie, 'POST', '/exams', { name: 'Biology test', subjectId: biology.id, at: AT })
    assert.equal((await t.apiAs(lee.cookie, 'DELETE', `/subjects/${biology.id}`)).status, 200)
    await t.api('POST', '/subjects', { name: 'Admin only' })
    adminOnly = subjectsOf((await t.api('GET', '/state')).body)['Admin only']
    await t.api('POST', '/exams', { name: 'Admin exam', at: AT })
  })
  after(() => t.stop())

  test("GET /internal/study/blank gives the grant's account its subjects and exams that are not deleted, with each time as Tidal stores it", async () => {
    const rev = (await stateOf()).rev
    const res = await asBlank('GET', '/study/blank')
    assert.equal(res.status, 200)
    assert.equal((await stateOf()).rev, rev, 'a read saves nothing')
    assert.deepEqual(Object.keys(res.body), ['subjects', 'exams'])
    assert.deepEqual(res.body.subjects.map((s) => s.name), ['Maths', 'Physics'], 'Chemistry was deleted')
    assert.deepEqual(res.body.subjects.map((s) => s.id), [maths.id, physics.id])
    for (const subject of res.body.subjects) assert.deepEqual(Object.keys(subject).sort(), ['color', 'id', 'name'])
    assert.deepEqual(res.body.subjects.map((s) => s.color), [maths.color, physics.color])
    assert.deepEqual(res.body.exams.map((e) => e.name), ['Maths final', 'Essay'], 'Mock was deleted')
    assert.deepEqual(res.body.exams[0], { id: mathsFinal.id, kind: 'exam', name: 'Maths final', subjectId: maths.id, at: AT, location: 'Hall A', notes: 'Bring a calculator', durationMin: 90 })
    assert.deepEqual(res.body.exams[1], { id: essay.id, kind: 'coursework', name: 'Essay', subjectId: physics.id, at: AT + 86_400_000, location: '', notes: 'Draft', durationMin: null })
    for (const exam of res.body.exams) assert.deepEqual(Object.keys(exam).sort(), ['at', 'durationMin', 'id', 'kind', 'location', 'name', 'notes', 'subjectId'])
  })

  test("it never gives one account another's subjects or exams, the admin's included", async () => {
    const mine = await asBlank('GET', '/study/blank')
    const lees = await asBlank('GET', '/study/blank', { grant: leeBlank })
    assert.equal(lees.status, 200)
    assert.deepEqual(lees.body.subjects.map((s) => s.name), ['Lee only']); assert.deepEqual(lees.body.exams.map((e) => e.name), ['Lee exam', 'Biology test'])
    const everything = JSON.stringify([mine.body, lees.body])
    assert.ok(!everything.includes('Admin only') && !everything.includes('Admin exam'), "the admin's")
    assert.ok(!JSON.stringify(mine.body).includes('Lee') && !JSON.stringify(mine.body).includes('Biology'), "Lee's is not Sam's")
    assert.ok(!JSON.stringify(lees.body).includes('Maths') && !JSON.stringify(lees.body).includes('Essay'), "Sam's is not Lee's")
    assert.ok(![...mine.body.subjects, ...mine.body.exams].some((x) => x.id === leeOnly.id || x.id === adminOnly.id))
  })

  test('an exam on a subject that has since been deleted is on no subject, though Tidal keeps what it stored', async () => {
    const res = await asBlank('GET', '/study/blank', { grant: leeBlank })
    const biologyTest = res.body.exams.find((e) => e.name === 'Biology test')
    assert.equal(biologyTest.subjectId, null)
    assert.ok(!res.body.subjects.some((s) => s.id === biology.id), 'the subject is not listed either')
    assert.equal((await stateOf(lee.cookie)).exams.find((e) => e.name === 'Biology test').subjectId, biology.id)
    assert.equal(res.body.exams.find((e) => e.name === 'Lee exam').subjectId, null, 'an exam made with no subject')
  })

  test("Notes' or GetFlashed's key on it is 403 Not for this app, with or without a grant; Blank's key needs Blank's own grant", async () => {
    for (const [name, key, own] of [['Notes', NOTES_KEY, samNotes], ['GetFlashed', FLASHCARDS_KEY, samFlash]]) {
      for (const [what, grant] of [[`${name}'s own grant`, own], ['a Blank grant', samBlank], ['no grant', undefined], ['a made-up grant', 'made-up']]) {
        const res = await t.internalCall('GET', '/study/blank', { key, grant })
        assert.equal(res.status, 403, `${name}'s key with ${what}`); assert.deepEqual(res.body, WRONG_APP, `${name}'s key with ${what}`)
      }
    }
    for (const [what, grant] of [['no grant', undefined], ['an empty grant', ''], ['a made-up grant', 'made-up'], ["Notes' grant", samNotes], ["GetFlashed's grant", samFlash]]) {
      const res = await t.internalCall('GET', '/study/blank', { key: BLANK_KEY, grant })
      assert.equal(res.status, 401, what); assert.deepEqual(res.body, UNKNOWN, what)
    }
    for (const key of ['x'.repeat(40), null]) assert.equal((await t.internalCall('GET', '/study/blank', { key, grant: samBlank })).status, 401)
  })

  test("a waiting or declined account's Blank grant is 403 with the reason, and the old sync key reaches no study route", async () => {
    const wendy = await t.signup('wendy', 'Wendy-password-1')
    const waiting = (await t.signInApp(wendy.cookie, 'blank')).grant
    const pending = await asBlank('GET', '/study/blank', { grant: waiting })
    assert.equal(pending.status, 403); assert.deepEqual(pending.body, { error: 'grant_ended', reason: 'pending' })
    const dee = await t.approved('dee')
    const deeGrant = (await t.signInApp(dee.cookie, 'blank')).grant
    assert.equal((await asBlank('GET', '/study/blank', { grant: deeGrant })).status, 200)
    assert.equal((await t.api('POST', `/admin/accounts/${dee.id}/decline`, {})).status, 200)
    const declined = await asBlank('GET', '/study/blank', { grant: deeGrant })
    assert.equal(declined.status, 403); assert.deepEqual(declined.body, { error: 'grant_ended', reason: 'declined' })
    const old = await t.internalCall('GET', '/study/blank', { key: SYNC_KEY })
    assert.equal(old.status, 401); assert.deepEqual(old.body, { error: 'Wrong key.' })
  })

  test("GET /internal/timer?app=blank answers as for the others, with the subjects as id, name and colour and no notebook, deck or Flashcards address", async () => {
    await reset()
    const res = await asBlank('GET', '/timer?app=blank')
    assert.equal(res.status, 200)
    assert.deepEqual(Object.keys(res.body).sort(), ['goalSecs', 'prompt', 'sessions', 'subjects', 'timer', 'url'])
    assert.deepEqual(res.body.timer, { active: false, paused: false, idle: false, elapsedMs: 0, source: null, detail: null, subject: null })
    assert.deepEqual(res.body.subjects, [{ id: maths.id, name: 'Maths', color: maths.color }, { id: physics.id, name: 'Physics', color: physics.color }])
    assert.equal(res.body.url, PUBLIC); assert.equal(res.body.goalSecs, 7200)
    assert.deepEqual({ ...res.body.prompt, snoozedUntil: 0 }, { enabled: true, afterMins: 2, snoozedUntil: 0 })
    // Notes' own answer still has its extras.
    const notes = await t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant: samNotes })
    assert.deepEqual(Object.keys(notes.body.subjects[0]).sort(), ['color', 'deckId', 'id', 'itemId', 'name'])
    assert.ok('flashcardsUrl' in notes.body)
    // Another account's timer shows its own subjects only.
    const lees = await asBlank('GET', '/timer?app=blank', { grant: leeBlank })
    assert.ok(lees.body.subjects.some((s) => s.id === leeOnly.id) && !lees.body.subjects.some((s) => s.id === maths.id))
  })

  test("Blank starts the timer on a Tidal subject id, with what it was doing, and Tidal says it is Blank's, on that subject", async () => {
    await reset()
    const adminBefore = sha256hex(t.readStateText())
    const started = await timerAs({ action: 'start', subjectId: maths.id, detail: '  Topic   one ' })
    assert.equal(started.status, 200)
    const { elapsedMs, ...timer } = started.body.timer
    assert.ok(elapsedMs >= 0 && elapsedMs < 10_000)
    assert.deepEqual(timer, { active: true, paused: false, idle: false, source: 'blank', detail: 'Topic one', subject: { id: maths.id, name: 'Maths', color: maths.color } })
    assert.deepEqual(started.body.subjects.map((s) => Object.keys(s).sort()), [['color', 'id', 'name'], ['color', 'id', 'name']])
    // Blank decides whether a timer is its own by what a read of it says: who started it, and the subject's Tidal id.
    const read = await asBlank('GET', '/timer?app=blank')
    assert.equal(read.body.timer.source, 'blank'); assert.equal(read.body.timer.subject.id, maths.id); assert.equal(read.body.timer.active, true)
    const page = (await stateOf()).timer
    assert.deepEqual([page.active, page.subjectId, page.source, page.detail], [true, maths.id, 'blank', 'Topic one'])
    // Other accounts' timers, and the admin's, are not touched.
    assert.equal((await asBlank('GET', '/timer?app=blank', { grant: leeBlank })).body.timer.active, false)
    assert.equal(sha256hex(t.readStateText()), adminBefore, "the admin's state is untouched")
    const stopped = await timerAs({ action: 'stop' })
    assert.equal(stopped.body.timer.active, false); assert.equal(stopped.body.timer.subject, null); assert.equal(stopped.body.timer.source, null)
  })

  test('starting the same subject again carries on: a paused timer is resumed, a running one is left alone', async () => {
    await reset()
    await timerAs({ action: 'start', subjectId: maths.id })
    const startedAt = (await stateOf()).timer.startedAt
    const paused = await timerAs({ action: 'pause' })
    assert.equal(paused.body.timer.paused, true)
    const resumed = await timerAs({ action: 'start', subjectId: maths.id, detail: 'Other' })
    assert.equal(resumed.status, 200); assert.equal(resumed.body.timer.paused, false)
    assert.deepEqual([resumed.body.timer.source, resumed.body.timer.detail], ['blank', null])
    assert.equal((await stateOf()).timer.startedAt, startedAt, 'the same session')
    const again = await timerAs({ action: 'start', subjectId: maths.id })
    assert.equal(again.body.timer.active, true); assert.equal(again.body.timer.paused, false)
    assert.equal((await stateOf()).timer.startedAt, startedAt)
    await reset()
  })

  test("starting another subject ends the running session first, and saves it as Blank's", async () => {
    await reset()
    // The page can't make five minutes pass, so Sam's timer is saved as already five minutes old, and the server started again.
    await t.halt()
    const fiveMinutesAgo = Date.now() - 5 * 60_000
    editState(sam.id, (state) => {
      Object.assign(state.timer, { active: true, paused: false, subjectId: maths.id, startedAt: fiveMinutesAgo, runningSince: fiveMinutesAgo, accumulated: 0, source: 'blank', detail: 'Topic one', lastActivity: fiveMinutesAgo, idle: false, checkedMs: 0 })
    })
    await t.restart()
    const switched = await timerAs({ action: 'start', subjectId: physics.id, detail: 'Waves' })
    assert.equal(switched.status, 200)
    assert.deepEqual([switched.body.timer.active, switched.body.timer.subject.id, switched.body.timer.source, switched.body.timer.detail], [true, physics.id, 'blank', 'Waves'])
    const state = await stateOf()
    const saved = state.sessions.filter((s) => s.source === 'blank')
    assert.equal(saved.length, 1)
    assert.deepEqual([saved[0].subjectId, saved[0].detail], [maths.id, 'Topic one'])
    assert.ok(saved[0].duration >= 300 && saved[0].duration < 400, `five minutes, not ${saved[0].duration} seconds`)
    assert.equal(state.timer.subjectId, physics.id)
    // What a read of the sessions says of it is as for the others: the subject's name and colour, and nothing only Tidal keeps.
    const seen = (await asBlank('GET', '/timer?app=blank')).body.sessions.find((s) => s.id === saved[0].id)
    assert.deepEqual(Object.keys(seen).sort(), ['color', 'detail', 'duration', 'endTime', 'id', 'name', 'source', 'startTime', 'subjectId'])
    assert.deepEqual([seen.name, seen.color], ['Maths', maths.color])
    await reset()
  })

  test("a Blank timer that Tidal paused for idleness is woken by Blank's next activity, and the idle time is not counted", async () => {
    await reset()
    // Saved as paused for idleness (the pause itself is the 20-second sweep's, which a test cannot wait for): five minutes into a
    // sitting that had run for three seconds, and the server started again.
    await t.halt()
    const fiveMinutesAgo = Date.now() - 5 * 60_000
    editState(sam.id, (state) => {
      Object.assign(state.timer, { active: true, paused: true, idle: true, subjectId: maths.id, startedAt: fiveMinutesAgo, runningSince: null, accumulated: 3000, source: 'blank', detail: 'Topic one', lastActivity: fiveMinutesAgo + 3000, checkedMs: 0 })
    })
    await t.restart()
    // What Blank reads while it waits: the timer is Blank's, on the subject, and not running.
    const asleep = (await asBlank('GET', '/timer?app=blank')).body.timer
    assert.deepEqual([asleep.active, asleep.paused, asleep.idle, asleep.source, asleep.subject.id, asleep.elapsedMs], [true, true, true, 'blank', maths.id, 3000])
    // Its activity ping wakes the timer, and the answer says it runs: that is what keeps the sitting counting.
    const woken = await timerAs({ action: 'activity' })
    assert.equal(woken.status, 200)
    const timer = woken.body.timer
    assert.deepEqual([timer.active, timer.paused, timer.idle, timer.source, timer.subject.id, timer.detail], [true, false, false, 'blank', maths.id, 'Topic one'])
    assert.ok(timer.elapsedMs >= 3000 && timer.elapsedMs < 10_000, `the five idle minutes are not counted: ${timer.elapsedMs} ms`)
    const page = (await stateOf()).timer
    assert.deepEqual([page.active, page.paused, page.idle], [true, false, false])
    // Now it runs, so another ping changes nothing about that.
    const again = await timerAs({ action: 'activity' })
    assert.deepEqual([again.body.timer.paused, again.body.timer.idle], [false, false])
    await reset()
  })

  test("a start on a subject that is missing, deleted or another account's is 404, and nothing changes whether a timer runs or not", async () => {
    for (const running of [false, true]) {
      await reset()
      if (running) assert.equal((await timerAs({ action: 'start', subjectId: maths.id })).status, 200)
      const before = await stateOf()
      for (const [what, subjectId] of [['a deleted one', chemistry.id], ["another account's", leeOnly.id], ["the admin's", adminOnly.id], ['an unknown one', 'no-such-subject'],
        ['none', undefined], ['null', null], ['a number', 7], ['an object', { id: maths.id }]]) {
        const res = await timerAs({ action: 'start', subjectId, detail: 'Nope' })
        assert.equal(res.status, 404, `${running ? 'running: ' : ''}${what}`); assert.deepEqual(res.body, NO_SUBJECT, what)
      }
      const after = await stateOf()
      assert.equal(after.rev, before.rev, 'nothing was saved')
      assert.deepEqual([after.timer.active, after.timer.subjectId, after.timer.startedAt, after.timer.source], [before.timer.active, before.timer.subjectId, before.timer.startedAt, before.timer.source])
      assert.equal(after.sessions.length, before.sessions.length)
    }
    // Lee's and the admin's own timers were not started by any of it.
    assert.equal((await asBlank('GET', '/timer?app=blank', { grant: leeBlank })).body.timer.active, false)
    assert.equal((await t.api('GET', '/state')).body.timer.active, false)
    await reset()
  })

  test('Blank starts by subjectId only, and the others by their own ids only', async () => {
    await reset()
    const itemId = await timerAs({ action: 'start', itemId: maths.id })
    assert.equal(itemId.status, 404); assert.deepEqual(itemId.body, NO_SUBJECT)
    for (const [app, key, grant] of [['notes', NOTES_KEY, samNotes], ['flashcards', FLASHCARDS_KEY, samFlash]]) {
      const res = await t.internalCall('POST', '/timer', { key, grant, body: { app, action: 'start', subjectId: maths.id } })
      assert.equal(res.status, 404, app); assert.deepEqual(res.body, NO_SUBJECT, app)
    }
    assert.equal((await stateOf()).timer.active, false)
  })

  test('pause, resume, stop, activity and snooze act on the timer as they do for the others, and an unknown action is 400', async () => {
    await reset()
    await timerAs({ action: 'start', subjectId: maths.id })
    assert.equal((await timerAs({ action: 'pause' })).body.timer.paused, true)
    const whilePaused = await timerAs({ action: 'activity' })
    assert.equal(whilePaused.status, 200); assert.equal(whilePaused.body.timer.paused, true, 'activity does not undo a pause made by hand')
    assert.equal((await timerAs({ action: 'resume' })).body.timer.paused, false)
    const active = await timerAs({ action: 'activity' })
    assert.equal(active.status, 200); assert.deepEqual([active.body.timer.active, active.body.timer.paused, active.body.timer.source], [true, false, 'blank'])
    const snoozed = await timerAs({ action: 'snooze' })
    assert.equal(snoozed.status, 200); assert.ok(snoozed.body.prompt.snoozedUntil > Date.now() + 29 * 60_000)
    assert.deepEqual([snoozed.body.timer.active, snoozed.body.timer.paused], [true, false], 'a snooze leaves the timer alone')
    for (const action of ['dance', undefined]) {
      const refused = await timerAs({ action })
      assert.equal(refused.status, 400, String(action)); assert.deepEqual(refused.body, { error: 'Unknown timer action.' })
    }
    const stopped = await timerAs({ action: 'stop' })
    assert.deepEqual([stopped.body.timer.active, stopped.body.timer.subject], [false, null])
    // With nothing running, activity and the rest are answered with the idle timer.
    for (const action of ['activity', 'pause', 'resume', 'stop']) assert.equal((await timerAs({ action })).body.timer.active, false, action)
  })

  test("a Notes or GetFlashed key can't start Blank's timer, nor Blank's key theirs: 403 before the grant, and nothing changes", async () => {
    await reset()
    const before = await stateOf()
    for (const [key, own] of [[NOTES_KEY, samNotes], [FLASHCARDS_KEY, samFlash]]) {
      for (const grant of [own, samBlank, undefined]) {
        for (const body of [{ app: 'blank', action: 'start', subjectId: maths.id }, { app: 'blank', action: 'snooze' }, { app: 'blank', action: 'stop' }]) {
          const res = await t.internalCall('POST', '/timer', { key, grant, body })
          assert.equal(res.status, 403, `${body.action}`); assert.deepEqual(res.body, WRONG_APP)
        }
      }
    }
    for (const [app, body] of [['notes', { action: 'start', itemId: 'x' }], ['flashcards', { action: 'start', itemId: 'x' }], ['notes', { action: 'snooze' }]]) {
      const res = await t.internalCall('POST', '/timer', { key: BLANK_KEY, grant: samBlank, body: { app, ...body } })
      assert.equal(res.status, 403, app); assert.deepEqual(res.body, WRONG_APP)
    }
    const after = await stateOf()
    assert.equal(after.rev, before.rev); assert.equal(after.timer.active, false)
  })

  test('the old sync key still names only Notes and GetFlashed: app=blank is 400 Unknown app, and the admin is never given a Blank timer', async () => {
    const before = sha256hex(t.readStateText())
    for (const res of [
      await t.internalCall('GET', '/timer?app=blank', { key: SYNC_KEY }),
      await t.internalCall('POST', '/timer', { key: SYNC_KEY, body: { app: 'blank', action: 'start', subjectId: adminOnly.id } }),
      await t.internalCall('POST', '/timer', { key: SYNC_KEY, body: { app: 'blank', action: 'activity' } }),
      await t.internalCall('POST', '/timer', { key: SYNC_KEY, body: { app: 'blank', action: 'snooze' } }),
    ]) {
      assert.equal(res.status, 400); assert.deepEqual(res.body, { error: 'Unknown app.' })
    }
    assert.equal(sha256hex(t.readStateText()), before, "the admin's state is untouched")
    assert.equal((await t.api('GET', '/state')).body.timer.active, false)
    // Notes' and GetFlashed's timers are still the old key's, as before.
    for (const app of ['notes', 'flashcards']) assert.equal((await t.internalCall('GET', `/timer?app=${app}`, { key: SYNC_KEY })).status, 200, app)
  })
})

// Blank adds a subject by name (POST /internal/subjects/blank). Sign-ups are limited to five an hour per server and this
// group makes two.
describe('Blank adding a subject', () => {
  let t, sam, lee, samBlank, leeBlank, samNotes, samFlash
  const add = (name, options = {}) => t.internalCall('POST', '/subjects/blank', { key: BLANK_KEY, grant: samBlank, body: { name }, ...options })
  const stateOf = async (cookie = sam.cookie) => (await t.apiAs(cookie, 'GET', '/state')).body
  const names = (state) => state.subjects.filter((s) => !s.deletedAt).map((s) => s.name)

  before(async () => {
    t = await startServer()
    sam = await t.approved('sam')
    lee = await t.approved('lee')
    samBlank = (await t.signInApp(sam.cookie, 'blank')).grant
    leeBlank = (await t.signInApp(lee.cookie, 'blank')).grant
    samNotes = (await t.signInApp(sam.cookie, 'notes')).grant
    samFlash = (await t.signInApp(sam.cookie, 'flashcards')).grant
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })
  })
  after(() => t.stop())

  test("the subject is made on the grant's account, its colour Tidal's, and answered as id, name and colour", async () => {
    const res = await add('  CSC1101   Security Programming ')
    assert.equal(res.status, 200)
    assert.deepEqual(Object.keys(res.body), ['subject'])
    assert.deepEqual(Object.keys(res.body.subject).sort(), ['color', 'id', 'name'])
    const made = (await stateOf()).subjects.find((s) => s.id === res.body.subject.id)
    assert.deepEqual(res.body.subject, { id: made.id, name: 'CSC1101 Security Programming', color: made.color })
    assert.match(made.color, /^#[0-9a-f]{6}$/)
    assert.notEqual(made.color, (await stateOf()).subjects.find((s) => s.name === 'Maths').color, "the palette's first free colour")
    assert.ok((await t.internalCall('GET', '/study/blank', { key: BLANK_KEY, grant: samBlank })).body.subjects.some((s) => s.id === made.id))
  })

  test('the same name, in any case and spacing, gives the existing subject back and saves nothing', async () => {
    const state = await stateOf()
    const maths = state.subjects.find((s) => s.name === 'Maths')
    const res = await add('  mATHS ')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { subject: { id: maths.id, name: 'Maths', color: maths.color } })
    const after = await stateOf()
    assert.equal(after.rev, state.rev, 'nothing saved')
    assert.equal(names(after).filter((n) => n.toLowerCase() === 'maths').length, 1, 'never two')
  })

  test('an empty name is refused with a sentence, and nothing is made', async () => {
    const before = (await stateOf()).subjects.length
    for (const body of [{ name: '' }, { name: '   ' }, { name: 7 }, {}]) {
      const res = await t.internalCall('POST', '/subjects/blank', { key: BLANK_KEY, grant: samBlank, body })
      assert.equal(res.status, 400, JSON.stringify(body)); assert.deepEqual(res.body, { error: 'Give the subject a name.' })
    }
    assert.equal((await stateOf()).subjects.length, before)
  })

  test("another app's key is refused before the grant, the old sync key and a bad grant too, and nothing is made", async () => {
    const before = (await stateOf()).subjects.length
    for (const [key, grant] of [[NOTES_KEY, samNotes], [FLASHCARDS_KEY, samFlash], [NOTES_KEY, samBlank], [NOTES_KEY, undefined]]) {
      const res = await add('Physics', { key, grant })
      assert.equal(res.status, 403); assert.deepEqual(res.body, WRONG_APP)
    }
    for (const grant of [undefined, 'made-up', samNotes]) {
      const res = await add('Physics', { grant })
      assert.equal(res.status, 401); assert.deepEqual(res.body, UNKNOWN)
    }
    assert.equal((await add('Physics', { key: SYNC_KEY, grant: undefined })).status, 401)
    assert.equal((await stateOf()).subjects.length, before)
    assert.ok(!names(await stateOf()).includes('Physics'))
    assert.equal((await t.internalCall('GET', '/subjects/blank', { key: BLANK_KEY, grant: samBlank })).status, 404)
    for (const route of ['/subjects/notes', '/subjects/flashcards', '/subjects']) {
      assert.equal((await t.internalCall('POST', route, { key: BLANK_KEY, grant: samBlank, body: { name: 'Physics' } })).status, 404, route)
    }
  })

  test('a grant acts on its own account only: never on another account or the admin', async () => {
    const adminBefore = sha256hex(t.readStateText())
    const samBefore = (await stateOf()).rev
    const res = await add('Lee only', { grant: leeBlank })
    assert.equal(res.status, 200)
    assert.deepEqual(names(await stateOf(lee.cookie)), ['Lee only'])
    assert.ok(!names(await stateOf()).includes('Lee only')); assert.equal((await stateOf()).rev, samBefore)
    assert.equal(sha256hex(t.readStateText()), adminBefore, "the admin's state is untouched")
    // Lee's Maths is a new subject, not Sam's.
    const leeMaths = await add('Maths', { grant: leeBlank })
    assert.ok(!(await stateOf()).subjects.some((s) => s.id === leeMaths.body.subject.id))
  })

  test("a subject Blank adds is offered to Notes' and GetFlashed's next reconcile as an item to create", async () => {
    const made = (await add('PHY1023 Waves')).body.subject
    const notes = await t.internalCall('POST', '/reconcile/notes', { key: NOTES_KEY, grant: samNotes, body: { items: [], deleted: [] } })
    assert.equal(notes.status, 200)
    const notebook = notes.body.actions.create.find((c) => c.name === 'PHY1023 Waves')
    assert.deepEqual({ id: notebook.id, color: notebook.color }, { id: made.id, color: made.color })
    const decks = await t.internalCall('POST', '/reconcile/flashcards', { key: FLASHCARDS_KEY, grant: samFlash, body: { items: [], deleted: [] } })
    assert.ok(decks.body.actions.create.some((c) => c.id === made.id && c.name === 'PHY1023 Waves'))
  })
})

describe('an account that ends while its request body is still arriving', () => {
  let t
  before(async () => { t = await startServer() })
  after(() => t.stop())

  // Sends the body in two halves with `between` run in the gap, so that the account changes while the server is reading it.
  function slowPost(route, grant, body, between, key = NOTES_KEY) {
    const text = JSON.stringify(body)
    const cut = Math.floor(text.length / 2)
    return new Promise((resolve, reject) => {
      const req = http.request(`${t.base}/internal${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), Authorization: `Bearer ${key}`, 'X-Tidal-Grant': grant },
      }, (res) => {
        let data = ''
        res.on('data', (d) => (data += d))
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }))
      })
      req.on('error', reject)
      req.write(text.slice(0, cut))
      setTimeout(async () => {
        try { await between() } catch (err) { return reject(err) }
        req.end(text.slice(cut))
      }, 150)
    })
  }

  const stateOf = (id) => {
    const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
    try { return db.prepare('SELECT json FROM user_state WHERE user_id = ?').get(id)?.json ?? null } finally { db.close() }
  }

  for (const [route, key, app] of [['/reconcile/notes', NOTES_KEY, 'notes'], ['/exams/flashcards', FLASHCARDS_KEY, 'flashcards']]) {
    test(`${route}: a decline during the read is answered grant_ended and writes nothing`, async () => {
      const lee = await t.approved(`lee-${app}`)
      const { grant } = await t.signInApp(lee.cookie, app)
      const body = app === 'notes'
        ? { items: [{ id: 'late', name: 'Latecomer', color: '#2f5bd7', updatedAt: 5 }], deleted: [] }
        : { items: [], deleted: [{ id: 'late', at: 5 }] }
      const before = stateOf(lee.id)
      const res = await slowPost(route, grant, body, async () => {
        assert.equal((await t.api('POST', `/admin/accounts/${lee.id}/decline`, {})).status, 200)
      }, key)
      assert.equal(res.status, 403); assert.deepEqual(res.body, { error: 'grant_ended', reason: 'declined' })
      assert.equal(stateOf(lee.id), before, 'nothing was written')
    })

    test(`${route}: a deletion during the read is answered grant_ended, not a 500`, async () => {
      const kim = await t.approved(`kim-${app}`)
      const { grant } = await t.signInApp(kim.cookie, app)
      const res = await slowPost(route, grant, { items: [], deleted: [] }, async () => {
        assert.equal((await t.api('DELETE', `/admin/accounts/${kim.id}`)).status, 200)
      }, key)
      assert.equal(res.status, 403); assert.deepEqual(res.body, { error: 'grant_ended', reason: 'deleted' })
    })
  }
})

describe('the old sync key', () => {
  let t, sam, samGrant
  before(async () => {
    t = await startServer()
    sam = await t.approved('sam')
    samGrant = (await t.signInApp(sam.cookie)).grant
  })
  after(() => t.stop())

  test('the old sync key still acts on the admin with no grant, and with a grant header is refused', async () => {
    const ok = await t.internalCall('POST', '/timer', { key: SYNC_KEY, body: { app: 'notes', action: 'activity' } })
    assert.equal(ok.status, 200); assert.equal(ok.body.timer.active, false)
    const physics = (await t.api('POST', '/subjects', { name: 'Physics' })).body.subjects.find((s) => s.name === 'Physics')
    await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Chemistry' })
    const seen = await t.internalCall('GET', '/timer?app=notes', { key: SYNC_KEY })
    assert.deepEqual(seen.body.subjects.map((s) => s.name), ['Physics'], 'the admin\'s, with the old key')
    assert.equal(physics.name, 'Physics')
    const mixed = await t.internalCall('POST', '/timer', { key: SYNC_KEY, grant: samGrant, body: { app: 'notes', action: 'activity' } })
    assert.equal(mixed.status, 400); assert.deepEqual(mixed.body, { error: 'The sync key takes no grant.' })
    const mixedEmpty = await t.internalCall('GET', '/timer?app=notes', { key: SYNC_KEY, headers: { 'X-Tidal-Grant': '' } })
    assert.equal(mixedEmpty.status, 400, 'an empty grant header is still a grant header')
    for (const [route, body] of [['/reconcile/notes', { items: [], deleted: [] }], ['/exams/flashcards', { items: [], deleted: [] }]]) {
      assert.equal((await t.internalCall('POST', route, { key: SYNC_KEY, body })).status, 200, route)
    }
    // The old key reaches nothing else; an unknown route is as wrong as the new ones.
    assert.equal((await t.internalCall('GET', '/anything', { key: SYNC_KEY })).status, 401)
  })

  test('an app key with no grant on a per-account route never acts on the admin', async () => {
    const before = sha256hex(t.readStateText())
    const res = await t.internalCall('POST', '/timer', { body: { app: 'notes', action: 'start', itemId: 'x' } })
    assert.equal(res.status, 401); assert.deepEqual(res.body, UNKNOWN)
    assert.equal((await t.internalCall('POST', '/reconcile/notes', { body: { items: [{ id: 'a', name: 'Sneaky', color: '#2f5bd7', updatedAt: 5 }], deleted: [] } })).status, 401)
    assert.equal(sha256hex(t.readStateText()), before)
  })
})

describe('the settings', () => {
  let t
  before(async () => { t = await startServer() })
  after(() => t.stop())

  test('with TIDAL_SYNC_KEY unset the old contract is off, and with no keys at all every internal route is 503', async () => {
    await t.restart({ TIDAL_SYNC_KEY: '' })
    const off = await t.internalCall('GET', '/timer?app=notes', { key: SYNC_KEY })
    assert.equal(off.status, 401); assert.deepEqual(off.body, { error: 'Wrong key.' })
    assert.equal((await t.internalCall('GET', '/timer?app=notes', { key: null })).status, 401)
    assert.equal((await t.internalCall('GET', '/account', { key: '' })).status, 401, 'an empty key matches no unset key')

    await t.restart({ TIDAL_SYNC_KEY: '', TIDAL_NOTES_KEY: '', TIDAL_FLASHCARDS_KEY: '', TIDAL_BLANK_KEY: '' })
    for (const key of [SYNC_KEY, NOTES_KEY, BLANK_KEY, null, '']) {
      const res = await t.internalCall('GET', '/account', { key })
      assert.equal(res.status, 503, String(key)); assert.deepEqual(res.body, { error: 'Syncing is not set up on this server.' })
    }
    assert.equal((await t.internalCall('GET', '/account', { key: NOTES_KEY, headers: { 'cf-connecting-ip': '203.0.113.9' } })).status, 403, 'the tunnel refusal comes first')
  })

  test("Blank's key alone is enough for /internal to be set up", async () => {
    await t.restart({ TIDAL_SYNC_KEY: '', TIDAL_NOTES_KEY: '', TIDAL_FLASHCARDS_KEY: '' })
    const known = await t.internalCall('GET', '/account', { key: BLANK_KEY })
    assert.equal(known.status, 401); assert.deepEqual(known.body, UNKNOWN, 'the key is known, and there is no grant')
    const others = await t.internalCall('GET', '/account', { key: NOTES_KEY })
    assert.equal(others.status, 401); assert.deepEqual(others.body, { error: 'Wrong key.' })
    const bea = await t.approved('bea')
    assert.equal((await t.signInApp(bea.cookie, 'blank')).account.username, 'bea')
  })

  test("an app whose key is unset can't swap codes, and the other still can", async () => {
    await t.restart({ TIDAL_NOTES_KEY: '' })
    assert.equal((await t.internalCall('POST', '/connect/token', { key: NOTES_KEY, body: {} })).status, 401)
    const sam = await t.approved('sam')
    const { code, verifier } = await t.codeFor(sam.cookie, 'flashcards')
    assert.equal((await swap(t, code, verifier, FLASHCARDS_KEY)).status, 200)
    const blank = await t.codeFor(sam.cookie, 'blank')
    assert.equal((await swap(t, blank.code, blank.verifier, BLANK_KEY)).status, 200)
  })

  test("Blank whose key is unset can't swap codes, and the others still can", async () => {
    const cal = await t.approved('cal')
    const before = await t.codeFor(cal.cookie, 'blank')
    assert.equal((await swap(t, before.code, before.verifier, BLANK_KEY)).status, 200, 'with its key set it can')
    await t.restart({ TIDAL_BLANK_KEY: '' })
    assert.equal((await t.internalCall('POST', '/connect/token', { key: BLANK_KEY, body: {} })).status, 401)
    const { code, verifier } = await t.codeFor(cal.cookie, 'notes')
    assert.equal((await swap(t, code, verifier, NOTES_KEY)).status, 200)
  })
})
