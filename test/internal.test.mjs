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
    const routes = [['POST', '/connect/token'], ['GET', '/account'], ['GET', '/timer?app=notes'], ['POST', '/reconcile/notes'], ['GET', '/deleted-accounts'], ['GET', '/nothing']]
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
