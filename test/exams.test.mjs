import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startServer } from './helpers.mjs'

const DAY = 24 * 3600 * 1000
let t
// A fresh server for each test, so one test's exams never show up in another's replies.
beforeEach(async () => { t = await startServer() })
afterEach(async () => { await t.stop() })

const future = () => Date.now() + 30 * DAY
const liveExams = (state) => state.exams.filter((e) => !e.deletedAt)
// An item as GetFlashed sends it.
const item = (over = {}) => ({
  id: 'fc-1', kind: 'exam', name: 'Maths final', subjectItemId: null, at: future(),
  location: 'Hall A', notes: 'Bring a calculator', durationMin: 90, createdAt: 1000, updatedAt: 2000, ...over,
})
async function addSubject(name) {
  const res = await t.api('POST', '/subjects', { name })
  return res.body.subjects.find((s) => s.name === name)
}

test('create validates fields', async () => {
  const at = future()
  const ok = await t.api('POST', '/exams', { name: '  Physics  ', at, location: ' Room 1 ', notes: ' n ', durationMin: 120 })
  assert.equal(ok.status, 200)
  const exam = ok.body.exams.find((e) => e.name === 'Physics')
  assert.ok(exam, 'name is trimmed')
  assert.equal(exam.kind, 'exam')
  assert.equal(exam.location, 'Room 1')
  assert.equal(exam.notes, 'n')
  assert.equal(exam.durationMin, 120)
  assert.equal(exam.subjectId, null)
  assert.equal(exam.deletedAt, null)
  assert.ok(exam.id && exam.createdAt && exam.updatedAt)

  const bad = [
    {},
    { name: '   ', at },
    { name: 5, at },
    { name: 'x'.repeat(201), at },
    { name: 'x', at: 0 },
    { name: 'x', at: -5 },
    { name: 'x', at: 'soon' },
    { name: 'x', at: null },
    { name: 'x', at, kind: 'quiz' },
    { name: 'x', at, location: 'l'.repeat(201) },
    { name: 'x', at, notes: 'n'.repeat(2001) },
    { name: 'x', at, durationMin: -1 },
    { name: 'x', at, durationMin: 1441 },
    { name: 'x', at, durationMin: 1.5 },
    { name: 'x', at, durationMin: '90' },
  ]
  for (const body of bad) {
    const res = await t.api('POST', '/exams', body)
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80))
  }
  // Limits are inclusive, and a too-long name is refused rather than cut.
  const edge = await t.api('POST', '/exams', { name: 'n'.repeat(200), at, location: 'l'.repeat(200), notes: 'n'.repeat(2000), durationMin: 1440 })
  assert.equal(edge.status, 200)
  const zero = await t.api('POST', '/exams', { name: 'zero', at, durationMin: 0 })
  assert.equal(zero.status, 200)

  const patched = await t.api('PATCH', `/exams/${exam.id}`, { notes: 'changed' })
  const after = patched.body.exams.find((e) => e.id === exam.id)
  assert.equal(after.notes, 'changed')
  assert.equal(after.name, 'Physics')
  assert.ok(after.updatedAt > exam.updatedAt)
  assert.equal((await t.api('PATCH', `/exams/${exam.id}`, { name: '' })).status, 400)
  assert.equal((await t.api('PATCH', '/exams/nope', { name: 'x' })).status, 404)
})

test('coursework drops location and duration', async () => {
  const res = await t.api('POST', '/exams', { kind: 'coursework', name: 'Essay', at: future(), location: 'Library', durationMin: 60 })
  assert.equal(res.status, 200)
  const essay = res.body.exams.find((e) => e.name === 'Essay')
  assert.equal(essay.kind, 'coursework')
  assert.equal(essay.location, '')
  assert.equal(essay.durationMin, null)
  // Turning an exam into coursework clears them; they stay clear.
  const exam = (await t.api('POST', '/exams', { name: 'Switch', at: future(), location: 'Hall', durationMin: 30 })).body.exams.find((e) => e.name === 'Switch')
  const switched = (await t.api('PATCH', `/exams/${exam.id}`, { kind: 'coursework' })).body.exams.find((e) => e.id === exam.id)
  assert.equal(switched.location, '')
  assert.equal(switched.durationMin, null)
  const again = (await t.api('PATCH', `/exams/${exam.id}`, { location: 'Hall', durationMin: 30 })).body.exams.find((e) => e.id === exam.id)
  assert.equal(again.location, '')
  assert.equal(again.durationMin, null)
})

test('unknown subject rejected', async () => {
  const at = future()
  assert.equal((await t.api('POST', '/exams', { name: 'x', at, subjectId: 'no-such-subject' })).status, 400)
  const subject = await addSubject('Chemistry')
  const ok = await t.api('POST', '/exams', { name: 'Chem exam', at, subjectId: subject.id })
  assert.equal(ok.status, 200)
  const exam = ok.body.exams.find((e) => e.name === 'Chem exam')
  assert.equal(exam.subjectId, subject.id)
  assert.equal((await t.api('PATCH', `/exams/${exam.id}`, { subjectId: 'no-such-subject' })).status, 400)
  const cleared = await t.api('PATCH', `/exams/${exam.id}`, { subjectId: null })
  assert.equal(cleared.body.exams.find((e) => e.id === exam.id).subjectId, null)
  // A deleted subject is no longer live.
  const gone = await addSubject('Gone')
  await t.api('DELETE', `/subjects/${gone.id}`)
  assert.equal((await t.api('POST', '/exams', { name: 'x', at, subjectId: gone.id })).status, 400)
})

test('delete leaves a tombstone', async () => {
  const exam = (await t.api('POST', '/exams', { name: 'Doomed', at: future() })).body.exams.find((e) => e.name === 'Doomed')
  const res = await t.api('DELETE', `/exams/${exam.id}`)
  assert.equal(res.status, 200)
  assert.ok(!res.body.exams.some((e) => e.id === exam.id), 'hidden from the state')
  const stored = t.readState().exams.find((e) => e.id === exam.id)
  assert.ok(stored.deletedAt >= exam.updatedAt, 'kept on disk with deletedAt')
  assert.equal((await t.api('DELETE', `/exams/${exam.id}`)).status, 404)
  assert.equal((await t.api('PATCH', `/exams/${exam.id}`, { name: 'back' })).status, 404)
})

test('adopts a new item with its id', async () => {
  const subject = await addSubject('Biology')
  // Link the subject to a deck by letting the reconcile route create the deck item.
  const sync = await t.internal('/reconcile/flashcards', { items: [], deleted: [] })
  const deck = sync.body.actions.create.find((c) => c.name === 'Biology')
  assert.ok(deck, 'deck created for subject')

  const actions = await t.exams([item({ id: 'adopt-1', name: 'Bio exam', subjectItemId: deck.id, createdAt: 111, updatedAt: 222 })])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  const stored = liveExams(t.readState()).find((e) => e.id === 'adopt-1')
  assert.equal(stored.name, 'Bio exam')
  assert.equal(stored.subjectId, subject.id)
  assert.equal(stored.createdAt, 111)
  assert.equal(stored.updatedAt, 222)
  assert.equal(stored.location, 'Hall A')
  // Visible to the web app, too.
  const state = (await t.api('GET', '/state')).body
  assert.ok(state.exams.some((e) => e.id === 'adopt-1'))
})

test('newest updatedAt wins each way', async () => {
  const mine = (await t.api('POST', '/exams', { name: 'Tidal first', at: future() })).body.exams.find((e) => e.name === 'Tidal first')
  // The app has the same entry and it is older: Tidal's copy is sent back.
  let actions = await t.exams([item({ id: mine.id, name: 'Old name', updatedAt: mine.updatedAt - 500 })])
  assert.equal(actions.update.length, 1)
  assert.equal(actions.update[0].id, mine.id)
  assert.equal(actions.update[0].name, 'Tidal first')
  assert.equal(actions.update[0].updatedAt, mine.updatedAt)
  assert.deepEqual(Object.keys(actions.update[0]).sort(), ['at', 'createdAt', 'doneAt', 'durationMin', 'id', 'kind', 'location', 'name', 'notes', 'subjectItemId', 'updatedAt'])
  assert.deepEqual([actions.create, actions.remove], [[], []])
  assert.equal(liveExams(t.readState()).find((e) => e.id === mine.id).name, 'Tidal first')

  // The app's copy is newer: Tidal takes it and sends nothing.
  const at = future() + DAY
  actions = await t.exams([item({ id: mine.id, name: 'App edit', at, updatedAt: mine.updatedAt + 5000 })])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  const stored = liveExams(t.readState()).find((e) => e.id === mine.id)
  assert.equal(stored.name, 'App edit')
  assert.equal(stored.at, at)
  assert.equal(stored.updatedAt, mine.updatedAt + 5000)
  assert.equal(stored.createdAt, mine.createdAt, 'Tidal keeps its own createdAt')
})

test('same-window edits in both apps settle and stay settled after two more rounds', async () => {
  const base = Date.now()
  await t.exams([item({ id: 'race-1', name: 'Start', updatedAt: base })])
  // Both sides edit before the next round: Tidal at base+200, the app at base+100.
  await t.api('PATCH', '/exams/race-1', { name: 'Tidal edit' })
  const tidalCopy = t.readState().exams.find((e) => e.id === 'race-1')
  const appCopy = item({ id: 'race-1', name: 'App edit', updatedAt: tidalCopy.updatedAt - 100 })

  const first = await t.exams([appCopy])
  assert.equal(first.update.length, 1)
  assert.equal(first.update[0].name, 'Tidal edit')
  // The app applies the reply, keeping the given updatedAt.
  const applied = { ...appCopy, ...first.update[0] }
  const afterFirst = t.readStateText()
  for (let round = 0; round < 2; round++) {
    const actions = await t.exams([applied])
    assert.deepEqual(actions, { create: [], update: [], remove: [] }, `round ${round + 2} is quiet`)
  }
  assert.equal(t.readStateText(), afterFirst, 'settled rounds write nothing')
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'race-1').name, 'Tidal edit')

  // The same window the other way: the app is newer, Tidal takes it, then it stays put.
  const newer = { ...applied, name: 'App wins', updatedAt: applied.updatedAt + 100 }
  assert.deepEqual(await t.exams([newer]), { create: [], update: [], remove: [] })
  const settled = t.readStateText()
  for (let round = 0; round < 2; round++) assert.deepEqual(await t.exams([newer]), { create: [], update: [], remove: [] })
  assert.equal(t.readStateText(), settled)
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'race-1').name, 'App wins')

  // An exact tie keeps Tidal's copy and sends no update.
  const tie = { ...newer, name: 'Tie edit' }
  assert.deepEqual(await t.exams([tie]), { create: [], update: [], remove: [] })
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'race-1').name, 'App wins')
})

test('app deletion tombstones the entry', async () => {
  const base = Date.now() - 1000
  await t.exams([item({ id: 'del-1', updatedAt: base })])
  assert.deepEqual(await t.exams([], [{ id: 'del-1', at: base + 500 }]), { create: [], update: [], remove: [] })
  const stored = t.readState().exams.find((e) => e.id === 'del-1')
  assert.ok(stored.deletedAt)
  assert.ok(!(await t.api('GET', '/state')).body.exams.some((e) => e.id === 'del-1'))
  // Not offered back to the app.
  assert.deepEqual(await t.exams([]), { create: [], update: [], remove: [] })

  // An id Tidal never saw is tombstoned so it can't be adopted later.
  assert.deepEqual(await t.exams([], [{ id: 'never-seen', at: base + 600 }]), { create: [], update: [], remove: [] })
  assert.ok(t.readState().exams.find((e) => e.id === 'never-seen').deletedAt)
  const actions = await t.exams([item({ id: 'never-seen', updatedAt: base + 600 })])
  assert.deepEqual(actions.remove, ['never-seen'])
  assert.ok(!liveExams(t.readState()).some((e) => e.id === 'never-seen'))
})

test('edit newer than a deletion revives it', async () => {
  // Tidal edited after the app deleted: Tidal keeps it and hands it back.
  const mine = (await t.api('POST', '/exams', { name: 'Edited later', at: future() })).body.exams.find((e) => e.name === 'Edited later')
  const actions = await t.exams([], [{ id: mine.id, at: mine.updatedAt - 1 }])
  assert.equal(actions.create.length, 1)
  assert.equal(actions.create[0].id, mine.id)
  assert.equal(actions.create[0].name, 'Edited later')
  assert.ok(liveExams(t.readState()).some((e) => e.id === mine.id))

  // The app edits after Tidal's tombstone: the item comes back to life.
  const gone = (await t.api('POST', '/exams', { name: 'Gone then back', at: future() })).body.exams.find((e) => e.name === 'Gone then back')
  await t.api('DELETE', `/exams/${gone.id}`)
  const deletedAt = t.readState().exams.find((e) => e.id === gone.id).deletedAt
  const revived = await t.exams([item({ id: mine.id, name: 'Edited later', updatedAt: mine.updatedAt }), item({ id: gone.id, name: 'Revived', updatedAt: deletedAt + 1 })])
  assert.deepEqual(revived, { create: [], update: [], remove: [] })
  const stored = t.readState().exams.find((e) => e.id === gone.id)
  assert.equal(stored.deletedAt, null)
  assert.equal(stored.name, 'Revived')
  assert.equal(stored.updatedAt, deletedAt + 1)
})

test('tidal deletion tells the app to remove', async () => {
  const exam = (await t.api('POST', '/exams', { name: 'Remove me', at: future() })).body.exams.find((e) => e.name === 'Remove me')
  await t.api('DELETE', `/exams/${exam.id}`)
  const deletedAt = t.readState().exams.find((e) => e.id === exam.id).deletedAt
  // Same updatedAt as before, and equal to the deletion time: still removed.
  for (const updatedAt of [exam.updatedAt, deletedAt]) {
    const actions = await t.exams([item({ id: exam.id, updatedAt })])
    assert.deepEqual(actions, { create: [], update: [], remove: [exam.id] })
  }
  assert.equal(t.readState().exams.find((e) => e.id === exam.id).deletedAt, deletedAt)
  // Once the app has removed it, nothing more is said.
  assert.deepEqual(await t.exams([]), { create: [], update: [], remove: [] })
})

test('subject ids translate through links.flashcards', async () => {
  const subject = await addSubject('History')
  const deck = (await t.internal('/reconcile/flashcards', { items: [], deleted: [] })).body.actions.create.find((c) => c.name === 'History')
  assert.ok(deck)
  await t.api('POST', '/exams', { name: 'History exam', at: future(), subjectId: subject.id })

  // Tidal's entry is created in the app with the deck id, not the subject id.
  let actions = await t.exams([])
  const created = actions.create.find((c) => c.name === 'History exam')
  assert.equal(created.subjectItemId, deck.id)
  assert.ok(!('subjectId' in created))

  // An update carries the deck id too.
  actions = await t.exams([{ ...created, name: 'stale', updatedAt: created.updatedAt - 10 }])
  assert.equal(actions.update.find((u) => u.id === created.id).subjectItemId, deck.id)

  // A deck id that maps to nothing becomes no subject; a known one maps to Tidal's subject.
  const fromApp = { ...created, id: 'tr-1', subjectItemId: 'unknown-deck', updatedAt: 9000 }
  await t.exams([fromApp])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'tr-1').subjectId, null)
  await t.exams([{ ...fromApp, subjectItemId: deck.id, updatedAt: 9001 }])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'tr-1').subjectId, subject.id)

  // Deleting the subject: the deck no longer maps to a live subject.
  await t.api('DELETE', `/subjects/${subject.id}`)
  await t.exams([{ ...fromApp, subjectItemId: deck.id, updatedAt: 9002 }])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'tr-1').subjectId, null)
})

test('wrong key is 401', async () => {
  const body = { items: [item({ id: 'nokey' })], deleted: [] }
  assert.equal((await t.internal('/exams/flashcards', body, 'x'.repeat(40))).status, 401)
  assert.equal((await t.internal('/exams/flashcards', body, '')).status, 401)
  const res = await fetch(`${t.base}/internal/exams/flashcards`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal(res.status, 401)
  assert.ok(!t.readState().exams.some((e) => e.id === 'nokey'))
})

test('tombstones older than 90 days are pruned', async () => {
  const now = Date.now()
  const stale = { id: 'old-tomb', kind: 'exam', name: 'x', subjectId: null, at: 1, location: '', notes: '', durationMin: null, createdAt: 1, updatedAt: now - 91 * DAY, deletedAt: now - 91 * DAY }
  const fresh = { ...stale, id: 'new-tomb', updatedAt: now - 89 * DAY, deletedAt: now - 89 * DAY }
  const second = await startServer({ seed: { rev: 1, subjects: [], exams: [stale, fresh] } })
  try {
    await second.exams([])
    const ids = second.readState().exams.map((e) => e.id)
    assert.deepEqual(ids, ['new-tomb'])
  } finally {
    await second.stop()
  }
})

test('invalid items are skipped and do not stop the round', async () => {
  const good = item({ id: 'good-1', updatedAt: 3000 })
  const bad = [
    item({ id: 'bad-name', name: '   ' }),
    item({ id: 'bad-long', name: 'x'.repeat(201) }),
    item({ id: 'bad-at', at: 0 }),
    item({ id: 'bad-at2', at: 'tomorrow' }),
    item({ id: 'bad-kind', kind: 'quiz' }),
    item({ id: 'bad-dur', durationMin: 5000 }),
    item({ id: 'bad-upd', updatedAt: 0 }),
    item({ id: 'bad-loc', location: 'l'.repeat(201) }),
    null,
    'text',
    { name: 'no id', at: future(), updatedAt: 5 },
  ]
  const actions = await t.exams([...bad, good])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  const ids = liveExams(t.readState()).map((e) => e.id)
  assert.ok(ids.includes('good-1'))
  assert.ok(!ids.some((id) => id.startsWith('bad-')))
  // Invalid entries in `deleted` are skipped as well.
  const res = await t.exams([good], [null, { id: 'x', at: 0 }, { id: 5, at: 5 }, { id: 'bad-del', at: Infinity }, { id: 'ok-del', at: Date.now() - 5 }])
  assert.deepEqual(res, { create: [], update: [], remove: [] })
  const stored = t.readState().exams.map((e) => e.id)
  assert.ok(stored.includes('ok-del'))
  assert.ok(!stored.includes('bad-del') && !stored.includes('x'))
})

test('a round that changes nothing writes nothing, and old files get an empty list', async () => {
  const first = await t.exams([item({ id: 'quiet-1', updatedAt: 4000 })])
  assert.deepEqual(first, { create: [], update: [], remove: [] })
  const before = t.readStateText()
  const rev = JSON.parse(before).rev
  await t.exams([item({ id: 'quiet-1', updatedAt: 4000 })])
  assert.equal(t.readStateText(), before)
  assert.equal(t.readState().rev, rev)

  const old = await startServer({ seed: { rev: 3, subjects: [] } })
  try {
    assert.deepEqual((await old.api('GET', '/state')).body.exams, [])
  } finally {
    await old.stop()
  }
})

/* ---------- Coursework done ---------- */

const addWork = async (over = {}) => {
  const name = over.name ?? 'Essay'
  const res = await t.api('POST', '/exams', { kind: 'coursework', name, at: future(), ...over })
  return res.body.exams.find((e) => e.name === name)
}
const findExam = (res, id) => res.body.exams.find((e) => e.id === id)

test('coursework can be marked done and undone', async () => {
  const work = await addWork()
  assert.equal(work.doneAt, null)
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  assert.equal(typeof done.doneAt, 'number')
  assert.ok(done.updatedAt > work.updatedAt)
  // Ticking it again keeps the first time.
  const again = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  assert.equal(again.doneAt, done.doneAt)
  const undone = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: false }), work.id)
  assert.equal(undone.doneAt, null)
  assert.ok(undone.updatedAt > again.updatedAt)
  // Done can go with other fields.
  const both = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true, notes: 'sent' }), work.id)
  assert.equal(typeof both.doneAt, 'number')
  assert.equal(both.notes, 'sent')
})

test('an exam cannot be marked done', async () => {
  const exam = (await t.api('POST', '/exams', { name: 'Final', at: future() })).body.exams.find((e) => e.name === 'Final')
  const before = t.readStateText()
  assert.equal((await t.api('PATCH', `/exams/${exam.id}`, { done: true })).status, 400)
  assert.equal(t.readStateText(), before)
  // Done is ignored when creating.
  const made = await t.api('POST', '/exams', { kind: 'coursework', name: 'Born done', at: future(), done: true })
  assert.equal(findExam(made, made.body.exams.find((e) => e.name === 'Born done').id).doneAt, null)
})

test('turning done coursework into an exam clears doneAt', async () => {
  const work = await addWork()
  await t.api('PATCH', `/exams/${work.id}`, { done: true })
  const exam = findExam(await t.api('PATCH', `/exams/${work.id}`, { kind: 'exam' }), work.id)
  assert.equal(exam.kind, 'exam')
  assert.equal(exam.doneAt, null)
  // Asking for both at once is refused, and nothing changes.
  const back = await addWork({ name: 'Report' })
  await t.api('PATCH', `/exams/${back.id}`, { done: true })
  const before = t.readStateText()
  assert.equal((await t.api('PATCH', `/exams/${back.id}`, { kind: 'exam', done: true })).status, 400)
  assert.equal(t.readStateText(), before)
})

test('editing done coursework keeps it done', async () => {
  const work = await addWork()
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  const edited = findExam(await t.api('PATCH', `/exams/${work.id}`, { name: 'New' }), work.id)
  assert.equal(edited.name, 'New')
  assert.equal(edited.doneAt, done.doneAt)
})

test('done must be true or false', async () => {
  const work = await addWork()
  for (const done of ['yes', 1, 0, null, {}]) {
    assert.equal((await t.api('PATCH', `/exams/${work.id}`, { done })).status, 400, JSON.stringify(done))
  }
  assert.equal(findExam(await t.api('GET', '/state'), work.id).doneAt, null)
})

test('old entries load as not done', async () => {
  const at = future()
  const old = await startServer({ seed: { rev: 3, subjects: [], exams: [{ id: 'old-1', kind: 'coursework', name: 'Old essay', subjectId: null, at, location: '', notes: '', durationMin: null, createdAt: 1, updatedAt: 2, deletedAt: null }] } })
  try {
    const exam = (await old.api('GET', '/state')).body.exams.find((e) => e.id === 'old-1')
    assert.equal(exam.doneAt, null)
  } finally {
    await old.stop()
  }
})

test("GetFlashed's newer item with doneAt sets it", async () => {
  const work = await addWork()
  const doneAt = Date.now() - 1000
  const actions = await t.exams([item({ id: work.id, kind: 'coursework', name: work.name, at: work.at, location: '', durationMin: null, doneAt, updatedAt: work.updatedAt + 5000 })])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  assert.equal(liveExams(t.readState()).find((e) => e.id === work.id).doneAt, doneAt)
  // A new item is adopted with its doneAt.
  await t.exams([item({ id: 'adopt-done', kind: 'coursework', name: 'Adopted', doneAt, location: '', durationMin: null })])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'adopt-done').doneAt, doneAt)
  // An item without the key is adopted as not done.
  await t.exams([item({ id: 'adopt-plain', kind: 'coursework', name: 'Plain', location: '', durationMin: null })])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'adopt-plain').doneAt, null)
})

test("an item with no doneAt key keeps Tidal's", async () => {
  const work = await addWork()
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  const actions = await t.exams([item({ id: work.id, kind: 'coursework', name: 'Renamed in app', at: work.at, location: '', durationMin: null, updatedAt: done.updatedAt + 5000 })])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  const stored = liveExams(t.readState()).find((e) => e.id === work.id)
  assert.equal(stored.name, 'Renamed in app')
  assert.equal(stored.doneAt, done.doneAt)
})

test('doneAt null from a newer item clears it', async () => {
  const work = await addWork()
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  const actions = await t.exams([item({ id: work.id, kind: 'coursework', name: work.name, at: work.at, location: '', durationMin: null, doneAt: null, updatedAt: done.updatedAt + 5000 })])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  assert.equal(liveExams(t.readState()).find((e) => e.id === work.id).doneAt, null)
})

test("Tidal's newer done entry goes back as an update carrying doneAt", async () => {
  const work = await addWork()
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  const actions = await t.exams([item({ id: work.id, kind: 'coursework', name: work.name, at: work.at, location: '', durationMin: null, doneAt: null, updatedAt: done.updatedAt - 500 })])
  assert.equal(actions.update.length, 1)
  assert.equal(actions.update[0].doneAt, done.doneAt)
  assert.equal(actions.update[0].updatedAt, done.updatedAt)
  assert.deepEqual([actions.create, actions.remove], [[], []])
  // A piece of coursework the app lacks is created with it, too.
  const created = await t.exams([])
  assert.equal(created.create.find((c) => c.id === work.id).doneAt, done.doneAt)
})

test('an exam item carrying doneAt is taken with doneAt null', async () => {
  await t.exams([item({ id: 'exam-done', kind: 'exam', doneAt: Date.now() - 1000 })])
  assert.equal(liveExams(t.readState()).find((e) => e.id === 'exam-done').doneAt, null)
  // A newer exam item wipes the mark off coursework that becomes an exam.
  const work = await addWork({ name: 'Turns' })
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  await t.exams([item({ id: work.id, kind: 'exam', name: 'Turns', at: work.at, updatedAt: done.updatedAt + 5000 })])
  const stored = liveExams(t.readState()).find((e) => e.id === work.id)
  assert.equal(stored.kind, 'exam')
  assert.equal(stored.doneAt, null)
})

test('a bad doneAt drops the item like any bad row', async () => {
  // NaN and Infinity cannot be sent as JSON (they arrive as null), so they are not listed.
  const good = item({ id: 'good-done', kind: 'coursework', location: '', durationMin: null, doneAt: Date.now() - 1000, updatedAt: 3000 })
  const bad = ['yesterday', -5, 0, true, {}, []].map((doneAt, i) => item({ id: `bad-done-${i}`, kind: 'coursework', location: '', durationMin: null, doneAt }))
  const actions = await t.exams([...bad, good])
  assert.deepEqual(actions, { create: [], update: [], remove: [] })
  const ids = liveExams(t.readState()).map((e) => e.id)
  assert.ok(ids.includes('good-done'))
  assert.ok(!ids.some((id) => id.startsWith('bad-done')))
})

test('entries the store holds without doneAt read as not done, in the state and in sync actions', async () => {
  const work = await addWork({ name: 'Saved before' })
  await t.api('PATCH', `/exams/${work.id}`, { done: true })
  // Take doneAt out of what the database holds, as a state saved before this change has it, and start again on it.
  await t.halt()
  const db = new DatabaseSync(path.join(t.dir, 'tidal.db'))
  try {
    const row = db.prepare("SELECT user_id, json FROM user_state WHERE user_id = (SELECT id FROM users WHERE role = 'admin')").get()
    const saved = JSON.parse(row.json)
    for (const exam of saved.exams) delete exam.doneAt
    db.prepare('UPDATE user_state SET json = ? WHERE user_id = ?').run(JSON.stringify(saved), row.user_id)
  } finally {
    db.close()
  }
  await t.restart()
  assert.ok(!('doneAt' in liveExams(t.readState())[0]), 'the store still holds it without doneAt')
  const mine = findExam(await t.api('GET', '/state'), work.id)
  assert.equal(mine.doneAt, null)
  // Sync hands it to the app with doneAt null (the app's copy is older, so Tidal's goes back as an update).
  const actions = await t.exams([item({ id: work.id, kind: 'coursework', name: 'Older', at: work.at, location: '', durationMin: null, updatedAt: 1 })])
  assert.equal(actions.update[0].doneAt, null)
  assert.equal((await t.exams([])).create[0].doneAt, null)
  // An edit of it works and keeps it not done; ticking it done then stamps a time.
  assert.equal(findExam(await t.api('PATCH', `/exams/${work.id}`, { name: 'Edited' }), work.id).doneAt, null)
  assert.equal(typeof findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id).doneAt, 'number')
})

test('a tie whose doneAt differs sends Tidal\'s copy back, and a tie that agrees says nothing', async () => {
  const work = await addWork({ name: 'Tied' })
  const done = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: true }), work.id)
  const tied = (over) => item({ id: work.id, kind: 'coursework', name: 'Tied', at: work.at, location: '', durationMin: null, notes: '', updatedAt: done.updatedAt, ...over })
  // An app that took the stamp without the tick (an older GetFlashed): Tidal's tick goes back to it.
  let actions = await t.exams([tied({ doneAt: null })])
  assert.equal(actions.update.length, 1)
  assert.equal(actions.update[0].doneAt, done.doneAt)
  assert.equal(actions.update[0].updatedAt, done.updatedAt)
  assert.deepEqual([actions.create, actions.remove], [[], []])
  assert.equal(liveExams(t.readState()).find((e) => e.id === work.id).doneAt, done.doneAt, 'Tidal keeps its tick')
  // The same tick, or no doneAt key at all, is a quiet tie.
  assert.deepEqual(await t.exams([tied({ doneAt: done.doneAt })]), { create: [], update: [], remove: [] })
  assert.deepEqual(await t.exams([tied({})]), { create: [], update: [], remove: [] })
  // The other way round: an untick here and a tick there at the same stamp sends the null back.
  const undone = findExam(await t.api('PATCH', `/exams/${work.id}`, { done: false }), work.id)
  actions = await t.exams([tied({ doneAt: done.doneAt, updatedAt: undone.updatedAt })])
  assert.equal(actions.update.length, 1)
  assert.equal(actions.update[0].doneAt, null)
})
