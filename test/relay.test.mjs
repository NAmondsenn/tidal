// Tidal's relay for Blank: Blank reads the account's notes from Notes (/internal/notes/list and /internal/notes/item) and sends cards
// to GetFlashed (/internal/cards) through Tidal, which calls each app on this server with that app's own key and the account in
// X-Tidal-Account. Fake Notes and GetFlashed servers on loopback stand in for the apps and keep every request they get. Notes also
// learns Blank's address from its timer (blankUrl).
import { test, describe, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer, NOTES_KEY, FLASHCARDS_KEY, BLANK_KEY, SYNC_KEY, BLANK_URL } from './helpers.mjs'
import { loadConfig } from '../server/config.mjs'

const TIMEOUT_MS = 1500                  // the relay's wait, made short for the slow app below
const NOTES_DOWN = { error: 'Notes could not be reached.' }
const FLASH_DOWN = { error: 'GetFlashed could not be reached.' }
const NO_DECK = { error: 'This subject has no GetFlashed deck yet.', code: 'no_deck' }
const WRONG_APP = { error: 'Not for this app.' }
const UNKNOWN = { error: 'unknown_grant' }

/**
 * A fake app on a free loopback port. Each request is kept as { method, path, headers, body } (header names in lower case, the
 * body parsed when it is JSON). `answer(fn)` sets how it answers: fn(request) gives { status, body, headers, delayMs, raw }.
 */
async function startFakeApp() {
  const requests = []
  let answerWith = () => ({ status: 200, body: {} })
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', async () => {
      const text = Buffer.concat(chunks).toString('utf8')
      let body = text
      try { body = text ? JSON.parse(text) : undefined } catch { /* kept as text */ }
      const request = { method: req.method, path: req.url, headers: req.headers, body }
      requests.push(request)
      const { status = 200, body: out = {}, headers = {}, delayMs = 0, raw } = answerWith(request)
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      if (res.destroyed) return
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
      res.end(raw ?? JSON.stringify(out))
    })
  })
  server.unref()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    answer(fn) { answerWith = fn },
    close: () => new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    }),
  }
}

// A loopback port with nothing listening on it.
function closedPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

// An account's saved state, read from tidal.db.
function stateIn(t, userId) {
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'), { readOnly: true })
  try {
    return JSON.parse(db.prepare('SELECT json FROM user_state WHERE user_id = ?').get(userId).json)
  } finally {
    db.close()
  }
}

/* ---------- Settings ---------- */

test('the two internal addresses are optional, lose trailing slashes, and the relay waits 8 seconds unless told otherwise', () => {
  const none = loadConfig({})
  assert.deepEqual(none.relay, { notes: '', flashcards: '', timeoutMs: 8000 })
  const set = loadConfig({ TIDAL_NOTES_INTERNAL_URL: 'http://127.0.0.1:8787//', TIDAL_FLASHCARDS_INTERNAL_URL: 'https://127.0.0.1:3005/', TIDAL_RELAY_TIMEOUT_MS: '250' })
  assert.deepEqual(set.relay, { notes: 'http://127.0.0.1:8787', flashcards: 'https://127.0.0.1:3005', timeoutMs: 250 })
  assert.deepEqual(loadConfig({ TIDAL_NOTES_INTERNAL_URL: '' }).relay.notes, '', 'empty counts as not set')
})

test('an internal address that is not http or https, or carries a query, a fragment or a sign-in, is refused and named', () => {
  for (const name of ['TIDAL_NOTES_INTERNAL_URL', 'TIDAL_FLASHCARDS_INTERNAL_URL']) {
    for (const value of ['127.0.0.1:8787', 'ftp://127.0.0.1', 'http://127.0.0.1:8787/?a=1', 'http://127.0.0.1:8787/#x', 'http://u:p@127.0.0.1:8787', 'http://']) {
      assert.throws(() => loadConfig({ [name]: value }), new RegExp(name), `${name}=${value}`)
    }
  }
  for (const value of ['0', '-1', '1.5', 'soon', '600001']) {
    assert.throws(() => loadConfig({ TIDAL_RELAY_TIMEOUT_MS: value }), /TIDAL_RELAY_TIMEOUT_MS/, value)
  }
})

/* ---------- The relay, with both apps set up ---------- */

// Sign-ups are limited to five an hour per server; this group makes two.
describe("the relay for Blank, with Notes and GetFlashed set up", () => {
  let t, notes, flash, sam, lee, samBlank, leeBlank, samNotes, samFlash, maths, physics, chemistry, biology

  const asBlank = (method, route, options = {}) => t.internalCall(method, route, { key: BLANK_KEY, grant: samBlank, ...options })
  const subjectsOf = async (cookie) => Object.fromEntries((await t.apiAs(cookie, 'GET', '/state')).body.subjects.map((s) => [s.name, s]))

  const NOTE_LIST = [
    { id: 'n1', title: 'Vectors', notebookId: 'nb-maths', notebook: 'Maths', updatedAt: 3, headings: [{ level: 1, text: 'Dot product' }] },
    { id: 'n2', title: 'Loose', notebookId: 'nb-nowhere', notebook: 'Inbox', updatedAt: 2, headings: [] },
    { id: 'n3', title: 'Acids', notebookId: 'nb-chem', notebook: 'Chemistry', updatedAt: 1, headings: [] },
  ]

  before(async () => {
    notes = await startFakeApp()
    flash = await startFakeApp()
    // Trailing slashes on the addresses are dropped, so the paths the fakes see have no double slash.
    t = await startServer({ env: { TIDAL_NOTES_INTERNAL_URL: `${notes.url}/`, TIDAL_FLASHCARDS_INTERNAL_URL: flash.url, TIDAL_RELAY_TIMEOUT_MS: String(TIMEOUT_MS) } })
    sam = await t.approved('sam')
    lee = await t.approved('lee')
    samBlank = (await t.signInApp(sam.cookie, 'blank')).grant
    leeBlank = (await t.signInApp(lee.cookie, 'blank')).grant
    samNotes = (await t.signInApp(sam.cookie, 'notes')).grant
    samFlash = (await t.signInApp(sam.cookie, 'flashcards')).grant
    for (const name of ['Maths', 'Physics', 'Chemistry']) assert.equal((await t.apiAs(sam.cookie, 'POST', '/subjects', { name })).status, 200)
    ;({ Maths: maths, Physics: physics, Chemistry: chemistry } = await subjectsOf(sam.cookie))
    // Notes' notebooks: Maths and Chemistry join their subjects by name; Physics gets one made with its own id.
    const notesRound = await t.internalCall('POST', '/reconcile/notes', { key: NOTES_KEY, grant: samNotes, body: { items: [
      { id: 'nb-maths', name: 'Maths', updatedAt: 1 }, { id: 'nb-chem', name: 'Chemistry', updatedAt: 1 },
    ], deleted: [] } })
    assert.equal(notesRound.status, 200)
    // GetFlashed's decks: Maths joins deck-maths, the others get decks made with their own ids.
    const flashRound = await t.internalCall('POST', '/reconcile/flashcards', { key: FLASHCARDS_KEY, grant: samFlash, body: { items: [{ id: 'deck-maths', name: 'Maths', updatedAt: 1 }], deleted: [] } })
    assert.equal(flashRound.status, 200)
    // Chemistry is deleted after it was linked (the link stays until the next reconcile), and Biology is made after the decks were.
    assert.equal((await t.apiAs(sam.cookie, 'DELETE', `/subjects/${chemistry.id}`)).status, 200)
    assert.equal((await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Biology' })).status, 200)
    biology = (await subjectsOf(sam.cookie)).Biology
    const links = stateIn(t, sam.id).links
    assert.equal(links.notes[maths.id], 'nb-maths'); assert.equal(links.notes[chemistry.id], 'nb-chem', 'the deleted subject is still linked')
    assert.equal(links.notes[physics.id], physics.id)
    assert.equal(links.flashcards[maths.id], 'deck-maths'); assert.equal(links.flashcards[biology.id], undefined)
  })
  after(async () => {
    await t.stop()
    await notes.close()
    await flash.close()
  })
  beforeEach(() => {
    notes.requests.length = 0
    flash.requests.length = 0
    notes.answer(() => ({ body: { notes: NOTE_LIST } }))
    flash.answer((req) => ({ body: { added: req.body?.cards?.length ?? 0 } }))
  })

  /** Checks the one request an app got was for `account`, with that app's key, and carried nothing of Blank's. */
  function assertFromTidal(request, key, account) {
    assert.equal(request.headers.authorization, `Bearer ${key}`)
    assert.equal(request.headers['x-tidal-account'], account)
    assert.equal(request.headers['x-tidal-grant'], undefined, "Blank's grant is not passed on")
    assert.equal(request.headers['x-from-blank'], undefined, "Blank's headers are not passed on")
    assert.equal(request.headers.cookie, undefined)
    assert.ok(!JSON.stringify(request.headers).includes(BLANK_KEY), "Blank's key is not passed on")
    assert.ok(!JSON.stringify(request.headers).includes(samBlank), "Blank's grant is nowhere")
  }

  test("GET /internal/notes/list passes on Notes' list for the grant's account, with each note's subject", async () => {
    const res = await asBlank('GET', '/notes/list', { headers: { 'X-From-Blank': 'yes' } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { notes: [
      { ...NOTE_LIST[0], subjectId: maths.id },
      { ...NOTE_LIST[1], subjectId: null },
      { ...NOTE_LIST[2], subjectId: null },
    ] }, 'linked, not linked, and linked to a deleted subject')
    assert.equal(notes.requests.length, 1)
    const [request] = notes.requests
    assert.equal(request.method, 'GET'); assert.equal(request.path, '/internal/tidal/notes')
    assertFromTidal(request, NOTES_KEY, sam.id)
    assert.equal(flash.requests.length, 0)
  })

  test("each account is named as itself: Lee's grant asks Notes for Lee's notes", async () => {
    await asBlank('GET', '/notes/list', { grant: leeBlank })
    assert.equal(notes.requests[0].headers['x-tidal-account'], lee.id)
    // Lee has no links, so even a notebook id Sam has linked is on no subject for Lee.
    const res = await asBlank('GET', '/notes/list', { grant: leeBlank })
    assert.ok(res.body.notes.every((note) => note.subjectId === null))
  })

  test('GET /internal/notes/item passes on one note, with its subject, asking Notes by the id given', async () => {
    const note = { id: 'n1', title: 'Vectors', notebookId: 'nb-maths', updatedAt: 3, blocks: [{ type: 'heading', level: 1, text: 'Dot product' }, { type: 'para', text: 'a.b', keyFact: true }] }
    notes.answer(() => ({ body: { note } }))
    const res = await asBlank('GET', '/notes/item?id=n1', { headers: { 'X-From-Blank': 'yes' } })
    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { note: { ...note, subjectId: maths.id } })
    assert.equal(notes.requests[0].method, 'GET'); assert.equal(notes.requests[0].path, '/internal/tidal/notes/n1')
    assertFromTidal(notes.requests[0], NOTES_KEY, sam.id)

    notes.answer(() => ({ body: { note: { ...note, notebookId: 'nb-chem' } } }))
    assert.equal((await asBlank('GET', '/notes/item?id=n3')).body.note.subjectId, null, 'a deleted subject is no subject')
    notes.answer(() => ({ body: { note: { ...note, notebookId: 'nb-nowhere' } } }))
    assert.equal((await asBlank('GET', '/notes/item?id=n2')).body.note.subjectId, null)
    notes.answer(() => ({ body: { note: { ...note, notebookId: physics.id } } }))
    assert.equal((await asBlank('GET', '/notes/item?id=n4')).body.note.subjectId, physics.id)

    // An id of letters, digits, _ . : and - is sent as it is, as one part of the path.
    notes.requests.length = 0
    await asBlank('GET', `/notes/item?id=${encodeURIComponent('Note_1.v2:a-b')}`)
    assert.equal(notes.requests[0].path, '/internal/tidal/notes/Note_1.v2%3Aa-b')
  })

  test("Notes' 404 for a note is passed through, with Notes' words; no id, a long one, . or .. or any other character is 400 and Notes is not asked", async () => {
    notes.answer(() => ({ status: 404, body: { error: 'Note not found.' } }))
    const missing = await asBlank('GET', '/notes/item?id=gone')
    assert.equal(missing.status, 404); assert.deepEqual(missing.body, { error: 'Note not found.' })
    notes.answer(() => ({ status: 404, raw: 'nothing here' }))
    const plain = await asBlank('GET', '/notes/item?id=gone')
    assert.equal(plain.status, 404); assert.deepEqual(plain.body, { error: 'Not found.' })
    notes.requests.length = 0
    const bad = ['.', '..', 'a/b', '../x', 'a b', 'a?b', 'a#b', 'a%2Fb', 'é', 'a\\b']
    assert.equal((await asBlank('GET', `/notes/item?id=${'x'.repeat(200)}`)).status, 404, '200 characters is allowed (and Notes says 404 here)')
    notes.requests.length = 0
    for (const query of ['', '?id=', `?id=${'x'.repeat(201)}`, ...bad.map((id) => `?id=${encodeURIComponent(id)}`)]) {
      const res = await asBlank('GET', `/notes/item${query}`)
      assert.equal(res.status, 400, query); assert.deepEqual(res.body, { error: 'Name a note.' })
    }
    assert.equal(notes.requests.length, 0)
  })

  test("POST /internal/cards sends the cards, trimmed, to the subject's deck in GetFlashed and gives back how many were added", async () => {
    const res = await asBlank('POST', '/cards', { body: { subjectId: maths.id, cards: [{ front: '  What is a.b?  ', back: 'The dot product', extra: 'dropped' }, { front: 'Q2', back: 'A2' }] }, headers: { 'X-From-Blank': 'yes' } })
    assert.equal(res.status, 200); assert.deepEqual(res.body, { added: 2 })
    assert.equal(flash.requests.length, 1)
    const [request] = flash.requests
    assert.equal(request.method, 'POST'); assert.equal(request.path, '/internal/tidal/cards')
    assert.match(request.headers['content-type'], /^application\/json/)
    assert.deepEqual(request.body, { deckId: 'deck-maths', cards: [{ front: 'What is a.b?', back: 'The dot product' }, { front: 'Q2', back: 'A2' }] })
    assertFromTidal(request, FLASHCARDS_KEY, sam.id)
    assert.equal(notes.requests.length, 0)

    // A deck made by reconcile with the subject's own id is found the same way; 50 cards at the longest sides are allowed.
    const most = Array.from({ length: 50 }, () => ({ front: 'f'.repeat(1000), back: 'b'.repeat(4000) }))
    const full = await asBlank('POST', '/cards', { body: { subjectId: physics.id, cards: most } })
    assert.equal(full.status, 200); assert.deepEqual(full.body, { added: 50 })
    assert.equal(flash.requests[1].body.deckId, physics.id)
  })

  test('a subject with no deck yet is 409 no_deck, and GetFlashed is not called', async () => {
    const res = await asBlank('POST', '/cards', { body: { subjectId: biology.id, cards: [{ front: 'Q', back: 'A' }] } })
    assert.equal(res.status, 409); assert.deepEqual(res.body, NO_DECK)
    assert.equal(flash.requests.length, 0)
  })

  test('cards are checked before GetFlashed is called: 1 to 50, sides of text up to 1000 and 4000, on a subject of the account that is not deleted', async () => {
    const card = { front: 'Q', back: 'A' }
    const bad = {
      'no cards': [{ subjectId: maths.id, cards: [] }, 400],
      'cards not a list': [{ subjectId: maths.id, cards: card }, 400],
      '51 cards': [{ subjectId: maths.id, cards: Array.from({ length: 51 }, () => card) }, 400],
      'a front over 1000': [{ subjectId: maths.id, cards: [{ front: 'f'.repeat(1001), back: 'A' }] }, 400],
      'a back over 4000': [{ subjectId: maths.id, cards: [{ front: 'Q', back: 'b'.repeat(4001) }] }, 400],
      'an empty front': [{ subjectId: maths.id, cards: [{ front: '   ', back: 'A' }] }, 400],
      'no back': [{ subjectId: maths.id, cards: [{ front: 'Q' }] }, 400],
      'a side that is not text': [{ subjectId: maths.id, cards: [{ front: 7, back: 'A' }] }, 400],
      'a card that is not an object': [{ subjectId: maths.id, cards: ['Q'] }, 400],
      'no subject': [{ cards: [card] }, 404],
      'an unknown subject': [{ subjectId: 'nope', cards: [card] }, 404],
      'a deleted subject': [{ subjectId: chemistry.id, cards: [card] }, 404],
    }
    for (const [what, [body, status]] of Object.entries(bad)) {
      const res = await asBlank('POST', '/cards', { body })
      assert.equal(res.status, status, what); assert.equal(typeof res.body.error, 'string', what)
    }
    // Sam's subject is not Lee's.
    const others = await asBlank('POST', '/cards', { grant: leeBlank, body: { subjectId: maths.id, cards: [card] } })
    assert.equal(others.status, 404)
    assert.equal(flash.requests.length, 0)
  })

  test("only Blank's key with a Blank grant reaches the relay: other keys are 403, a missing or wrong grant 401, the sync key 401", async () => {
    const routes = [['GET', '/notes/list'], ['GET', '/notes/item?id=n1'], ['POST', '/cards']]
    const body = { subjectId: maths.id, cards: [{ front: 'Q', back: 'A' }] }
    for (const [method, route] of routes) {
      const withBody = method === 'POST' ? body : undefined
      for (const [name, key, grant] of [['Notes', NOTES_KEY, samNotes], ['GetFlashed', FLASHCARDS_KEY, samFlash]]) {
        for (const g of [grant, samBlank, undefined]) {
          const res = await t.internalCall(method, route, { key, grant: g, body: withBody })
          assert.equal(res.status, 403, `${name}'s key on ${route}`); assert.deepEqual(res.body, WRONG_APP)
        }
      }
      for (const [what, grant] of [['no grant', undefined], ['an empty grant', ''], ['a made-up grant', 'made-up'], ["Notes' grant", samNotes], ["GetFlashed's grant", samFlash]]) {
        const res = await asBlank(method, route, { grant, body: withBody })
        assert.equal(res.status, 401, `${what} on ${route}`); assert.deepEqual(res.body, UNKNOWN)
      }
      for (const key of [SYNC_KEY, 'x'.repeat(40), null]) {
        const res = await t.internalCall(method, route, { key, body: withBody })
        assert.equal(res.status, 401, `${key} on ${route}`); assert.deepEqual(res.body, { error: 'Wrong key.' })
      }
      // The wrong method is no route.
      assert.equal((await asBlank(method === 'GET' ? 'POST' : 'GET', route.split('?')[0], { body: method === 'GET' ? {} : undefined })).status, 404)
    }
    assert.equal(notes.requests.length + flash.requests.length, 0, 'no app was called')
  })

  test('a request that came through the tunnel is refused on every relay route, whatever it carries', async () => {
    for (const [method, route] of [['GET', '/notes/list'], ['GET', '/notes/item?id=n1'], ['POST', '/cards']]) {
      for (const key of [BLANK_KEY, NOTES_KEY, null]) {
        const res = await t.internalCall(method, route, { key, grant: samBlank, headers: { 'cf-connecting-ip': '203.0.113.9' }, body: method === 'POST' ? {} : undefined })
        assert.equal(res.status, 403); assert.deepEqual(res.body, { error: 'Internal routes are not open from outside.' })
      }
    }
    assert.equal(notes.requests.length + flash.requests.length, 0)
  })

  test("an app that is too slow is 502, and Tidal answers once its wait is up", async () => {
    notes.answer(() => ({ delayMs: TIMEOUT_MS * 3, body: { notes: [] } }))
    const started = Date.now()
    const res = await asBlank('GET', '/notes/list')
    assert.equal(res.status, 502); assert.deepEqual(res.body, NOTES_DOWN)
    assert.ok(Date.now() - started < TIMEOUT_MS * 3, 'Tidal did not wait for the slow answer')
    flash.answer(() => ({ delayMs: TIMEOUT_MS * 3, body: { added: 1 } }))
    const cards = await asBlank('POST', '/cards', { body: { subjectId: maths.id, cards: [{ front: 'Q', back: 'A' }] } })
    assert.equal(cards.status, 502); assert.deepEqual(cards.body, FLASH_DOWN)
    assert.match(t.logs(), /Tidal's relay could not reach Notes: no answer in 1\.5 seconds/)
  })

  test("an answer Tidal can't use is 502, and the reason is logged without the app's address or key", async () => {
    const cases = [
      ['the wrong key (401)', () => ({ status: 401, body: { error: 'Wrong key.' } })],
      ['not set up (503)', () => ({ status: 503, body: { error: 'Not set up.' } })],
      ['a server error', () => ({ status: 500, body: {} })],
      ['a redirect', () => ({ status: 302, headers: { Location: `${notes.url}/elsewhere` } })],
      ['not JSON', () => ({ raw: '<html>' })],
      ['no notes list', () => ({ body: { notes: 'many' } })],
    ]
    for (const [what, answer] of cases) {
      notes.requests.length = 0
      notes.answer(answer)
      const res = await asBlank('GET', '/notes/list')
      assert.equal(res.status, 502, what); assert.deepEqual(res.body, NOTES_DOWN, what)
      assert.equal(notes.requests.length, 1, `${what}: asked once, and a redirect is not followed`)
    }
    notes.answer(() => ({ body: { note: 'text' } }))
    assert.equal((await asBlank('GET', '/notes/item?id=n1')).status, 502)
    flash.answer(() => ({ body: { added: 'lots' } }))
    assert.equal((await asBlank('POST', '/cards', { body: { subjectId: maths.id, cards: [{ front: 'Q', back: 'A' }] } })).status, 502)
    assert.match(t.logs(), /Notes answered Tidal's relay with HTTP 401/)
    assert.match(t.logs(), /Notes answered Tidal's relay with HTTP 302/)
    assert.ok(!t.logs().includes(notes.url) && !t.logs().includes(flash.url), 'no address in the log')
    assert.ok(!t.logs().includes(NOTES_KEY) && !t.logs().includes(FLASHCARDS_KEY), 'no key in the log')
  })

  test("Notes' timer has blankUrl, Blank's public address, when Blank is set up; GetFlashed's and Blank's have none", async () => {
    const forNotes = await t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant: samNotes })
    assert.equal(forNotes.status, 200); assert.equal(forNotes.body.blankUrl, BLANK_URL)
    const forFlash = await t.internalCall('GET', '/timer?app=flashcards', { key: FLASHCARDS_KEY, grant: samFlash })
    assert.ok(!('blankUrl' in forFlash.body))
    const forBlank = await asBlank('GET', '/timer?app=blank')
    assert.ok(!('blankUrl' in forBlank.body))
    const posted = await t.internalCall('POST', '/timer', { key: NOTES_KEY, grant: samNotes, body: { app: 'notes', action: 'activity' } })
    assert.equal(posted.body.blankUrl, BLANK_URL, 'the POST answers the same')
  })
})

/* ---------- The relay not set up, or an app down ---------- */

describe('the relay not set up, or an app that is down', () => {
  let t, sam, samBlank, samNotes, samFlash, maths, downPort

  before(async () => {
    downPort = await closedPort()
    // Notes' internal address is not set; GetFlashed's points at a port nothing listens on.
    t = await startServer({ env: { TIDAL_FLASHCARDS_INTERNAL_URL: `http://127.0.0.1:${downPort}`, TIDAL_RELAY_TIMEOUT_MS: String(TIMEOUT_MS) } })
    sam = await t.approved('sam')
    samBlank = (await t.signInApp(sam.cookie, 'blank')).grant
    samNotes = (await t.signInApp(sam.cookie, 'notes')).grant
    samFlash = (await t.signInApp(sam.cookie, 'flashcards')).grant
    assert.equal((await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Maths' })).status, 200)
    maths = (await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects[0]
    await t.internalCall('POST', '/reconcile/flashcards', { key: FLASHCARDS_KEY, grant: samFlash, body: { items: [{ id: 'deck-maths', name: 'Maths', updatedAt: 1 }], deleted: [] } })
  })
  after(() => t.stop())

  const asBlank = (method, route, options = {}) => t.internalCall(method, route, { key: BLANK_KEY, grant: samBlank, ...options })
  const cards = { subjectId: undefined, cards: [{ front: 'Q', back: 'A' }] }

  test("Notes' relay with no internal address is 503, saying Notes is not linked", async () => {
    for (const route of ['/notes/list', '/notes/item?id=n1']) {
      const res = await asBlank('GET', route)
      assert.equal(res.status, 503, route); assert.deepEqual(res.body, { error: 'Notes is not linked to Tidal on this server.' })
    }
  })

  test('GetFlashed down (nothing listening) is 502, said as GetFlashed could not be reached', async () => {
    const res = await asBlank('POST', '/cards', { body: { ...cards, subjectId: maths.id } })
    assert.equal(res.status, 502); assert.deepEqual(res.body, FLASH_DOWN)
    assert.match(t.logs(), /Tidal's relay could not reach GetFlashed: ECONNREFUSED/)
    assert.ok(!t.logs().includes(`127.0.0.1:${downPort}`), 'no address in the log')
  })

  test("an internal address without the app's key is 503 too, and Blank without its key gives Notes no blankUrl", async () => {
    // Notes down, GetFlashed with an address but no key of its own; Blank keeps its key so its grant still works.
    await t.restart({ TIDAL_NOTES_INTERNAL_URL: `http://127.0.0.1:${downPort}`, TIDAL_FLASHCARDS_KEY: '' })
    const list = await asBlank('GET', '/notes/list')
    assert.equal(list.status, 502); assert.deepEqual(list.body, NOTES_DOWN)
    const sent = await asBlank('POST', '/cards', { body: { ...cards, subjectId: maths.id } })
    assert.equal(sent.status, 503); assert.deepEqual(sent.body, { error: 'GetFlashed is not linked to Tidal on this server.' })
    assert.equal((await t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant: samNotes })).body.blankUrl, BLANK_URL)

    await t.restart({ TIDAL_BLANK_KEY: '' })
    const timer = await t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant: samNotes })
    assert.equal(timer.status, 200); assert.ok(!('blankUrl' in timer.body), 'Blank has no key here')
    await t.restart({ TIDAL_BLANK_URL: '' })
    assert.ok(!('blankUrl' in (await t.internalCall('GET', '/timer?app=notes', { key: NOTES_KEY, grant: samNotes })).body), 'Blank has no address here')
  })
})
