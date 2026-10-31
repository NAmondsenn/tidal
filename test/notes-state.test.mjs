import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers.mjs'

let t
afterEach(async () => { await t.stop() })

// What an app sees: any accepted internal call replies with the timer as that app sees it.
const seenBy = async (app) => (await t.internal('/timer', { app, action: 'activity' })).body

test('deckId reaches notes only', async () => {
  t = await startServer({ env: { FLASHCARDS_PUBLIC_URL: 'https://flashcards.example.test/' } })
  await t.api('POST', '/subjects', { name: 'Biology' })
  // The flashcards app is told to make Biology's deck; History is added after, so it has none.
  const sync = await t.internal('/reconcile/flashcards', { items: [], deleted: [] })
  const deck = sync.body.actions.create.find((c) => c.name === 'Biology')
  assert.ok(deck)
  await t.api('POST', '/subjects', { name: 'History' })

  const notes = await seenBy('notes')
  assert.equal(notes.subjects.find((s) => s.name === 'Biology').deckId, deck.id)
  assert.equal(notes.subjects.find((s) => s.name === 'History').deckId, null)
  assert.equal(notes.flashcardsUrl, 'https://flashcards.example.test', 'trailing slash dropped')

  const flashcards = await seenBy('flashcards')
  assert.equal(flashcards.subjects.length, 2)
  for (const s of flashcards.subjects) assert.ok(!('deckId' in s), 'no deckId for flashcards')
  assert.ok(!('flashcardsUrl' in flashcards), 'no flashcardsUrl for flashcards')
})

test('flashcardsUrl is null when not set', async () => {
  t = await startServer()
  assert.equal((await seenBy('notes')).flashcardsUrl, null)
})

test('a deleted subfolder is ignored, never a subject', async () => {
  t = await startServer()
  const items = [
    { id: 'maths-nb', name: 'Maths', color: '#2f5bd7', updatedAt: 10 },
    { id: 'algebra-nb', name: 'Algebra', color: '#2f5bd7', updatedAt: 11, topLevel: false },
  ]
  const first = await t.internal('/reconcile/notes', { items, deleted: [] })
  assert.deepEqual(first.body.actions, { create: [], update: [], remove: [] })
  const live = () => t.readState().subjects.filter((s) => !s.deletedAt).map((s) => s.name)
  assert.deepEqual(live(), ['Maths'], 'the subfolder is not a subject')

  // The subfolder is deleted in Notes and its tombstone arrives; Tidal has no link for it.
  const after = await t.internal('/reconcile/notes', { items: [items[0]], deleted: ['algebra-nb'] })
  assert.deepEqual(after.body.actions, { create: [], update: [], remove: [] })
  assert.deepEqual(live(), ['Maths'], 'no subject deleted')
  assert.deepEqual(Object.values(t.readState().links.notes), ['maths-nb'], 'still linked')

  // A tombstone for an id nobody has heard of changes nothing either.
  const unknown = await t.internal('/reconcile/notes', { items: [items[0]], deleted: ['never-seen'] })
  assert.deepEqual(unknown.body.actions, { create: [], update: [], remove: [] })
  assert.deepEqual(live(), ['Maths'])
})
