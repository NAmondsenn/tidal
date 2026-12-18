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

const SUBJECT = { id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }
const STOP_FIRST = 'Stop the timer first, then add this session.'
const OVERLAP = 'That overlaps a session you already have.'

test('overlap with the running timer asks for it to be stopped first', async () => {
  const startedAt = Date.now() - 2 * HOUR
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1,
      subjects: [SUBJECT],
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source: null, detail: null },
    },
  })
  const inside = await add({ subjectId: 's1', startTime: startedAt + 10 * MIN, durationMins: 30 })
  assert.equal(inside.status, 409)
  assert.equal(inside.body.error, STOP_FIRST)
  const across = await add({ subjectId: 's1', startTime: startedAt - 30 * MIN, durationMins: 45 })
  assert.equal(across.status, 409)
  assert.equal(across.body.error, STOP_FIRST)
  // Before it, even touching, is fine.
  const before = await add({ subjectId: 's1', startTime: startedAt - 30 * MIN, durationMins: 30 })
  assert.equal(before.status, 200)
  assert.equal(before.body.timer.active, true, 'the timer is untouched')
})

test('a paused timer still asks to be stopped first, and after Stop the same entry fits its gap', async () => {
  const startedAt = Date.now() - 3 * HOUR
  await t.stop()
  // Paused with 1 h counted of the 3 h since it started: a 2 h gap once it is stopped.
  t = await startServer({
    seed: {
      rev: 1,
      subjects: [SUBJECT],
      timer: { active: true, paused: true, subjectId: 's1', startedAt, runningSince: null, accumulated: HOUR, source: null, detail: null },
    },
  })
  const entry = { subjectId: 's1', startTime: startedAt + 30 * MIN, durationMins: 30 }
  const refused = await add(entry)
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error, STOP_FIRST)
  assert.equal(t.readState().sessions.length, 0)

  const stopped = await t.api('POST', '/timer', { action: 'stop' })
  assert.equal(stopped.body.sessions.length, 1)
  assert.equal(stopped.body.sessions[0].duration, 3600)
  const accepted = await add(entry)
  assert.equal(accepted.status, 200)
  assert.equal(accepted.body.sessions.length, 2)
})

/** A stored timer session over `span` ms ending an hour ago, of which `counted` ms were studied: the rest was paused. */
async function withTimerSession(spanMs, countedMs) {
  const endTime = Date.now() - HOUR
  const startTime = endTime - spanMs
  const session = { id: 'timer-1', subjectId: 's1', startTime, endTime, duration: countedMs / 1000, source: null, detail: null }
  await t.stop()
  t = await startServer({ seed: { rev: 1, subjects: [SUBJECT], sessions: [session] } })
  return session
}
const totalSecs = (state) => state.sessions.reduce((sum, s) => sum + s.duration, 0)

test('an entry that fits the paused gap of a stored timer session is accepted, and totals stay truthful', async () => {
  const timer = await withTimerSession(2 * HOUR, HOUR)   // 1 h of gap
  const res = await add({ subjectId: 's1', startTime: timer.startTime + 20 * MIN, durationMins: 30 })
  assert.equal(res.status, 200)
  assert.equal(totalSecs(res.body), 90 * 60, '1 h timed plus 30 min by hand, nothing counted twice')
  // An entry exactly as long as what is left (30 min) fits too.
  assert.equal((await add({ subjectId: 's1', startTime: timer.startTime + 60 * MIN, durationMins: 30 })).status, 200)
})

test('an entry bigger than the gap is refused', async () => {
  const timer = await withTimerSession(2 * HOUR, HOUR)
  const res = await add({ subjectId: 's1', startTime: timer.startTime + 10 * MIN, durationMins: 61 })
  assert.equal(res.status, 409)
  assert.equal(res.body.error, OVERLAP)
  // Only the part inside the span counts: 90 min that starts 30 min before it overlaps by 60.
  assert.equal((await add({ subjectId: 's1', startTime: timer.startTime - 30 * MIN, durationMins: 90 })).status, 200)
  assert.equal(t.readState().sessions.length, 2)
})

test('a stored timer session with no pauses allows no overlap', async () => {
  const timer = await withTimerSession(HOUR, HOUR)
  const res = await add({ subjectId: 's1', startTime: timer.startTime + 10 * MIN, durationMins: 1 })
  assert.equal(res.status, 409)
  assert.equal(res.body.error, OVERLAP)
})

test('two entries that each fit the gap but not together: the second is refused', async () => {
  const timer = await withTimerSession(2 * HOUR, HOUR)   // 1 h of gap
  assert.equal((await add({ subjectId: 's1', startTime: timer.startTime + 5 * MIN, durationMins: 40 })).status, 200)
  const second = await add({ subjectId: 's1', startTime: timer.startTime + 60 * MIN, durationMins: 40 })
  assert.equal(second.status, 409)
  assert.equal(second.body.error, OVERLAP)
  // Hand entries stay strict with each other, gap or not.
  assert.equal((await add({ subjectId: 's1', startTime: timer.startTime + 30 * MIN, durationMins: 5 })).status, 409)
  assert.equal(t.readState().sessions.length, 2)
})

test('stopping the timer keeps sessions in end-time order', async () => {
  // A hand entry may end up to a minute ahead of the clock, so a timer stopped now ends before it.
  const startedAt = Date.now() - 2 * HOUR
  const ahead = { id: 'hand-1', subjectId: 's1', startTime: Date.now() - 29 * MIN, endTime: Date.now() + 30_000, duration: 1770, source: 'manual', detail: null }
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1,
      subjects: [SUBJECT],
      sessions: [ahead],
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source: null, detail: null },
    },
  })
  const res = await t.api('POST', '/timer', { action: 'stop' })
  assert.deepEqual(res.body.sessions.map((s) => s.source), [null, 'manual'])
  const ends = res.body.sessions.map((s) => s.endTime)
  assert.deepEqual(ends, [...ends].sort((a, b) => a - b))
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

test('a timed session can be deleted too', async () => {
  const maths = await addSubject()
  const timerSession = { id: 'timer-1', subjectId: maths.id, startTime: 1000, endTime: 61_000, duration: 60, source: 'notes', detail: 'Week 3' }
  const seeded = t.readState()
  await t.stop()
  t = await startServer({ seed: { ...seeded, sessions: [timerSession] } })
  const res = await t.api('DELETE', '/sessions/timer-1')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.sessions, [])
  assert.equal(t.readState().sessions.length, 0)
})

test('PATCH changes a session, sends the whole state back and saves it, and a timed one remembers its length', async () => {
  const timer = await withTimerSession(2 * HOUR, HOUR)   // a timed session with an hour of pause, from Tidal itself
  const res = await t.api('PATCH', `/sessions/${timer.id}`, { startTime: timer.startTime - HOUR, durationMins: 45 })
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.body), ['rev', 'subjects', 'exams', 'sessions', 'timer', 'settings', 'journey'])
  const [changed] = res.body.sessions
  assert.deepEqual(changed, {
    id: timer.id, subjectId: 's1', startTime: timer.startTime - HOUR, endTime: timer.startTime - HOUR + 45 * MIN, duration: 2700,
    source: null, detail: null, originalDuration: 3600,
  })
  assert.equal(t.readState().sessions[0].originalDuration, 3600, 'saved to disk before the reply')
})

test('PATCH refuses an unknown session, a bad change and the running timer\'s span, in the words the page shows', async () => {
  const startedAt = Date.now() - 2 * HOUR
  const hand = { id: 'hand-1', subjectId: 's1', startTime: startedAt - 2 * HOUR, endTime: startedAt - HOUR, duration: 3600, source: 'manual', detail: null }
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1, subjects: [SUBJECT], sessions: [hand],
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source: null, detail: null },
    },
  })
  const missing = await t.api('PATCH', '/sessions/nope', { durationMins: 30 })
  assert.equal(missing.status, 404); assert.equal(missing.body.error, 'Session not found.')
  const bad = await t.api('PATCH', '/sessions/hand-1', { durationMins: 1441 })
  assert.equal(bad.status, 400); assert.equal(bad.body.error, 'The length must be a whole number of minutes from 1 to 1440.')
  const intoTimer = await t.api('PATCH', '/sessions/hand-1', { durationMins: 130 })
  assert.equal(intoTimer.status, 409); assert.equal(intoTimer.body.error, 'Stop the timer first, then change this session.')
  assert.deepEqual(t.readState().sessions, [hand])
  assert.equal((await t.api('PATCH', '/sessions/hand-1', { durationMins: 120 })).status, 200, 'ending as the timer started is fine')
})

test('PATCH can\'t move a short timed session into the running timer by starting it in the future', async () => {
  const startedAt = Date.now() - 10 * MIN
  const short = { id: 'short-1', subjectId: 's1', startTime: startedAt - HOUR, endTime: startedAt - HOUR + 30_000, duration: 30, source: 'notes', detail: null }
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1, subjects: [SUBJECT], sessions: [short],
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source: null, detail: null },
    },
  })
  const moved = await t.api('PATCH', '/sessions/short-1', { startTime: Date.now() + 20_000 })
  assert.equal(moved.status, 409); assert.equal(moved.body.error, 'Stop the timer first, then change this session.')
  assert.deepEqual(t.readState().sessions, [short])
})

test('the long-session setting starts at 3 hours, takes 1 to 4 hours and refuses others, Off and 6 included', async () => {
  assert.equal((await t.api('GET', '/state')).body.settings.longSessionHours, 3)
  for (const hours of [1, 2, 4]) {
    const res = await t.api('PATCH', '/settings', { longSessionHours: hours })
    assert.equal(res.status, 200); assert.equal(res.body.settings.longSessionHours, hours); assert.equal(res.body.timer.checkEveryMs, hours * HOUR)
  }
  for (const odd of [0, 5, 6]) {
    const res = await t.api('PATCH', '/settings', { longSessionHours: odd })
    assert.equal(res.status, 400); assert.equal(res.body.error, 'Pick one of the long session times.')
  }
  assert.equal(t.readState().settings.longSessionHours, 4)
})

test('an imported Off becomes 3 hours and an imported 6 hours becomes 4', async () => {
  for (const [saved, hours] of [[0, 3], [6, 4]]) {
    await t.stop()
    t = await startServer({ seed: { rev: 1, subjects: [SUBJECT], settings: { dailyGoalMins: 60, longSessionHours: saved } } })
    assert.equal((await t.api('GET', '/state')).body.settings.longSessionHours, hours, String(saved))
  }
})

/** Restarts the server with the admin's timer on Maths, started `ago` ms ago, from `source` (null for Tidal). */
async function timerStarted(ago, source = null) {
  const startedAt = Date.now() - ago
  await t.stop()
  t = await startServer({
    seed: {
      rev: 1,
      subjects: [SUBJECT],
      links: { notes: { s1: 'nb-maths' }, flashcards: {} },
      timer: { active: true, paused: false, subjectId: 's1', startedAt, runningSince: startedAt, accumulated: 0, source, detail: null },
    },
  })
  return startedAt
}

test('a forgotten timer stopped after 9 hours, checking every 3, saves countedMax of 3 hours and its whole length', async () => {
  await timerStarted(9 * HOUR)
  const state = (await t.api('GET', '/state')).body
  assert.equal(state.timer.checkedMs, 0); assert.equal(state.timer.checkEveryMs, 3 * HOUR)
  const res = await t.api('POST', '/timer', { action: 'stop' })
  assert.equal(res.status, 200)
  const [saved] = t.readState().sessions
  assert.equal(saved.countedMax, 3 * 3600); assert.ok(Math.abs(saved.duration - 9 * 3600) <= 2, String(saved.duration))
  assert.equal(res.body.journey.countedSecs, 3 * 3600)
})

test('POST /api/timer confirm moves the checked point up to now and saves it; all of an answered 9 hours counts', async () => {
  await timerStarted(9 * HOUR)
  const res = await t.api('POST', '/timer', { action: 'confirm' })
  assert.equal(res.status, 200)
  assert.ok(Math.abs(res.body.timer.checkedMs - 9 * HOUR) < 5000, String(res.body.timer.checkedMs))
  assert.equal(t.readState().timer.checkedMs, res.body.timer.checkedMs, 'saved before the reply')
  await t.api('POST', '/timer', { action: 'stop' })
  const [saved] = t.readState().sessions
  assert.equal(saved.countedMax, saved.duration)
})

test('activity on a forgotten 9-hour timer moves nothing, so stopping it still counts 3 hours', async () => {
  await timerStarted(9 * HOUR)
  await t.api('POST', '/timer', { action: 'activity' })
  assert.equal((await t.api('GET', '/state')).body.timer.checkedMs, 0)
  await t.api('POST', '/timer', { action: 'stop' })
  assert.equal(t.readState().sessions[0].countedMax, 3 * 3600)
})

test('confirm with no timer running changes nothing', async () => {
  const res = await t.api('POST', '/timer', { action: 'confirm' })
  assert.equal(res.status, 200); assert.equal(res.body.timer.active, false); assert.equal(res.body.timer.checkedMs, 0)
})

test('activity in Tidal or in Notes moves the checked point and saves it, and Notes is sent what it always was', async () => {
  await timerStarted(2 * HOUR)
  await t.api('POST', '/timer', { action: 'activity' })
  const first = t.readState().timer.checkedMs
  assert.ok(Math.abs(first - 2 * HOUR) < 5000, String(first))
  await t.stop()
  await timerStarted(2 * HOUR, 'notes')
  const reply = await t.internal('/timer', { app: 'notes', action: 'activity' })
  assert.equal(reply.status, 200)
  assert.ok(Math.abs(t.readState().timer.checkedMs - 2 * HOUR) < 5000)
  // blankUrl is the one addition, there because the test server has Blank set up (relay.test.mjs has it absent).
  assert.deepEqual(Object.keys(reply.body), ['timer', 'goalSecs', 'prompt', 'subjects', 'sessions', 'url', 'flashcardsUrl', 'blankUrl'])
  assert.deepEqual(Object.keys(reply.body.timer), ['active', 'paused', 'idle', 'elapsedMs', 'source', 'detail', 'subject'])
  const stopped = await t.internal('/timer', { app: 'notes', action: 'stop' })
  assert.equal(t.readState().sessions[0].countedMax, t.readState().sessions[0].duration)
  assert.deepEqual(Object.keys(stopped.body.sessions[0]).sort(), ['color', 'detail', 'duration', 'endTime', 'id', 'name', 'source', 'startTime', 'subjectId'])
})

test('Notes and GetFlashed cannot confirm: their timer routes refuse it as before', async () => {
  await timerStarted(HOUR, 'notes')
  const res = await t.internal('/timer', { app: 'notes', action: 'confirm' })
  assert.equal(res.status, 400); assert.equal(res.body.error, 'Unknown timer action.')
})

test('unknown id 404', async () => {
  assert.equal((await t.api('DELETE', '/sessions/nope')).status, 404)
})

test('deleting all sessions still works, once it is confirmed', async () => {
  const maths = await addSubject()
  await add(body(maths.id, 30))
  const res = await t.api('DELETE', '/sessions', { confirm: 'clear' })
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
  // A timer session also keeps countedMax, which an older version leaves alone.
  assert.deepEqual(Object.keys(manual).sort(), Object.keys(timer).filter((key) => key !== 'countedMax').sort())
  assert.equal(timer.countedMax, timer.duration)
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

test('the page\'s state tells when the running timer started, and the session it becomes starts then', async () => {
  const maths = await addSubject()
  assert.equal((await t.api('GET', '/state')).body.timer.startedAt, null)
  const before = Date.now()
  const started = (await t.api('POST', '/timer', { action: 'start', subjectId: maths.id })).body
  const after = Date.now()
  assert.ok(started.timer.startedAt >= before && started.timer.startedAt <= after)
  const polled = (await t.api('GET', '/state')).body.timer
  assert.equal(polled.active, true)
  assert.equal(polled.startedAt, started.timer.startedAt)
  // Stopping ends it (a run this short makes no session), and an idle timer carries no start.
  const stopped = (await t.api('POST', '/timer', { action: 'stop' })).body
  assert.equal(stopped.timer.startedAt, null)
})
