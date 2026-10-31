import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
let t
beforeEach(async () => { t = await startServer() })
afterEach(async () => { await t.stop() })

async function addSubject(name = 'Maths') {
  const res = await t.api('POST', '/subjects', { name })
  return res.body.subjects.find((s) => s.name === name)
}
/** A session body that ended `endedAgo` ms ago and lasted `mins` minutes. */
const body = (subjectId, mins, endedAgo = HOUR) => ({ subjectId, startTime: Date.now() - endedAgo - mins * MIN, durationMins: mins })
const add = (b) => t.api('POST', '/sessions', b)

test('adds a session and it counts in state', async () => {
  const maths = await addSubject()
  const b = body(maths.id, 45)
  const res = await add(b)
  assert.equal(res.status, 200)
  assert.equal(res.body.sessions.length, 1)
  const s = res.body.sessions[0]
  assert.ok(s.id)
  assert.deepEqual({ ...s, id: undefined }, {
    id: undefined, subjectId: maths.id, startTime: b.startTime, endTime: b.startTime + 45 * MIN, duration: 45 * 60, source: 'manual', detail: null,
  })
  assert.equal(t.readState().sessions.length, 1, 'saved to disk before the reply')
})

test('missing or deleted subject refused', async () => {
  const maths = await addSubject()
  for (const subjectId of [undefined, null, 'nope', 5]) {
    const res = await add({ ...body(maths.id, 30), subjectId })
    assert.equal(res.status, 400, String(subjectId))
  }
  await t.api('DELETE', `/subjects/${maths.id}`)
  assert.equal((await add(body(maths.id, 30))).status, 400)
  assert.equal(t.readState().sessions.length, 0)
})

test('bad start or length refused', async () => {
  const maths = await addSubject()
  const ok = body(maths.id, 30)
  const bad = [
    { startTime: 0 }, { startTime: -5 }, { startTime: 'now' }, { startTime: null }, { startTime: undefined },
    { durationMins: 0 }, { durationMins: 1.5 }, { durationMins: '30' }, { durationMins: null }, { durationMins: -3 },
  ]
  for (const over of bad) {
    const res = await add({ ...ok, ...over })
    assert.equal(res.status, 400, JSON.stringify(over))
  }
  assert.equal(t.readState().sessions.length, 0)
})

test('future end refused', async () => {
  const maths = await addSubject()
  const res = await add({ subjectId: maths.id, startTime: Date.now() - 10 * MIN, durationMins: 30 })
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'That session ends in the future.')
  // A little clock slack is allowed, a lot is not.
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 59 * MIN - 30_000, durationMins: 60 })).status, 200)
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 58 * MIN, durationMins: 60 })).status, 400)
})

test('overlap with a session refused', async () => {
  const maths = await addSubject()
  const first = body(maths.id, 60, 3 * HOUR)   // 4h ago to 3h ago
  assert.equal((await add(first)).status, 200)
  const cases = [
    { startTime: first.startTime + 10 * MIN, durationMins: 10 },   // inside
    { startTime: first.startTime - 30 * MIN, durationMins: 40 },   // over the start
    { startTime: first.startTime + 50 * MIN, durationMins: 30 },   // over the end
    { startTime: first.startTime - HOUR, durationMins: 180 },      // around it
    { startTime: first.startTime, durationMins: 60 },              // the same
  ]
  for (const c of cases) {
    const res = await add({ subjectId: maths.id, ...c })
    assert.equal(res.status, 409, JSON.stringify(c))
    assert.equal(res.body.error, 'That overlaps a session you already have.')
  }
  assert.equal(t.readState().sessions.length, 1)
})

test('touching sessions allowed', async () => {
  const maths = await addSubject()
  const first = body(maths.id, 60, 3 * HOUR)
  await add(first)
  const before = await add({ subjectId: maths.id, startTime: first.startTime - 30 * MIN, durationMins: 30 })
  const after = await add({ subjectId: maths.id, startTime: first.startTime + 60 * MIN, durationMins: 30 })
  assert.equal(before.status, 200)
  assert.equal(after.status, 200)
  assert.equal(after.body.sessions.length, 3)
})

test('overlap with the running timer refused', async () => {
  const startedAt = Date.now() - 2 * HOUR
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1,
      subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }],
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source: null, detail: null },
    },
  })
  const inside = await add({ subjectId: 's1', startTime: startedAt + 10 * MIN, durationMins: 30 })
  assert.equal(inside.status, 409)
  assert.equal(inside.body.error, 'That overlaps a session you already have.')
  const across = await add({ subjectId: 's1', startTime: startedAt - 30 * MIN, durationMins: 45 })
  assert.equal(across.status, 409)
  // Before it, even touching, is fine.
  const before = await add({ subjectId: 's1', startTime: startedAt - 30 * MIN, durationMins: 30 })
  assert.equal(before.status, 200)
  assert.equal(before.body.timer.active, true, 'the timer is untouched')
})

test('1 and 1440 minute limits', async () => {
  const maths = await addSubject()
  const day = 24 * HOUR
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 5 * day, durationMins: 1440 })).status, 200)
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 2 * day, durationMins: 1 })).status, 200)
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 3 * day, durationMins: 1441 })).status, 400)
  assert.equal((await add({ subjectId: maths.id, startTime: Date.now() - 3 * day, durationMins: 0 })).status, 400)
  assert.equal(t.readState().sessions.length, 2)
})

test('deleting a manual session', async () => {
  const maths = await addSubject()
  const res = await add(body(maths.id, 30))
  const id = res.body.sessions[0].id
  const gone = await t.api('DELETE', `/sessions/${id}`)
  assert.equal(gone.status, 200)
  assert.equal(gone.body.sessions.length, 0)
  assert.equal(t.readState().sessions.length, 0)
})

test('timer session can’t be deleted', async () => {
  const maths = await addSubject()
  const timerSession = { id: 'timer-1', subjectId: maths.id, startTime: 1000, endTime: 61_000, duration: 60, source: null, detail: null }
  const seeded = t.readState()
  await t.stop()
  t = await startServer({ seed: { ...seeded, sessions: [timerSession] } })
  const res = await t.api('DELETE', '/sessions/timer-1')
  assert.equal(res.status, 403)
  assert.equal(t.readState().sessions.length, 1)
})

test('unknown id 404', async () => {
  assert.equal((await t.api('DELETE', '/sessions/nope')).status, 404)
})

test('deleting all sessions still works', async () => {
  const maths = await addSubject()
  await add(body(maths.id, 30))
  const res = await t.api('DELETE', '/sessions')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.sessions, [])
})

test('sessions stay in end-time order', async () => {
  const maths = await addSubject()
  const late = body(maths.id, 30, HOUR)
  const early = body(maths.id, 30, 5 * HOUR)
  const middle = body(maths.id, 30, 3 * HOUR)
  for (const b of [late, early, middle]) assert.equal((await add(b)).status, 200)
  const ends = t.readState().sessions.map((s) => s.endTime)
  assert.deepEqual(ends, [...ends].sort((a, b) => a - b))
  assert.equal(ends[0], early.startTime + 30 * MIN)
})

test('a hand-added session has the same keys as a timer session, so an older version loads it', async () => {
  const maths = await addSubject()
  await t.api('POST', '/timer', { action: 'start', subjectId: maths.id })
  // Backdate the running timer so that stopping it records a session.
  const seeded = t.readState()
  await t.stop()
  const startedAt = Date.now() - 3 * HOUR
  t = await startServer({ seed: { ...seeded, timer: { ...seeded.timer, startedAt, runningSince: startedAt } } })
  await t.api('POST', '/timer', { action: 'stop' })
  await add(body(maths.id, 30, 5 * HOUR))
  const sessions = t.readState().sessions
  const manual = sessions.find((s) => s.source === 'manual')
  const timer = sessions.find((s) => s.source === null)
  assert.ok(manual && timer)
  assert.deepEqual(Object.keys(manual).sort(), Object.keys(timer).sort())
})

test('survives a restart', async () => {
  const maths = await addSubject()
  const b = body(maths.id, 30)
  await add(b)
  const saved = t.readState()
  await t.stop()
  t = await startServer({ seed: saved })
  const state = (await t.api('GET', '/state')).body
  assert.equal(state.sessions.length, 1)
  assert.equal(state.sessions[0].source, 'manual')
  assert.equal(state.sessions[0].startTime, b.startTime)
  // And it still guards against overlap.
  assert.equal((await add(b)).status, 409)
})

test('an old data file still loads', async () => {
  const old = {
    rev: 4,
    subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }],
    sessions: [
      { id: 'a', subjectId: 's1', startTime: Date.now() - 5 * HOUR, endTime: Date.now() - 4 * HOUR, duration: 3600, source: null, detail: null },
      { id: 'b', subjectId: 's1', startTime: Date.now() - 3 * HOUR, endTime: Date.now() - 2 * HOUR, duration: 3600, source: 'notes', detail: 'Week 3' },
    ],
  }
  await t.stop()
  t = await startServer({ seed: old })
  const state = (await t.api('GET', '/state')).body
  assert.equal(state.sessions.length, 2)
  const res = await add({ subjectId: 's1', startTime: Date.now() - 90 * MIN - 20 * MIN, durationMins: 20 })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.sessions.map((s) => s.id).slice(0, 2), ['a', 'b'])
  assert.equal(res.body.sessions.length, 3)
})
