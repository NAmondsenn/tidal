import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers.mjs'
import { emptyState, addSubject, timerAction } from '../server/study.mjs'
import { dayKey, previewSummary } from '../server/stats.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
// The route's tests start their own server, the others need none.
let t = null
afterEach(async () => {
  await t?.stop()
  t = null
})

/* ---------- The numbers ---------- */

/** A state with a daily goal of `goalMins` minutes and a session for each [start time, seconds]. */
function stateWith(sessions, goalMins = 60) {
  const s = emptyState(0)
  s.settings.dailyGoalMins = goalMins
  s.sessions = sessions.map(([startTime, secs], i) =>
    ({ id: `s${i}`, subjectId: 'x', startTime, endTime: startTime + secs * 1000, duration: secs, source: null, detail: null }))
  return s
}

test('days follow London time in summer and winter', () => {
  assert.equal(dayKey(Date.UTC(2026, 6, 1, 22, 30), 'Europe/London'), '2026-07-01')   // 23:30 BST
  assert.equal(dayKey(Date.UTC(2026, 11, 1, 23, 30), 'Europe/London'), '2026-12-01')  // 23:30 GMT
  assert.equal(dayKey(Date.UTC(2026, 6, 1, 23, 30), 'Europe/London'), '2026-07-02')   // 00:30 BST
})
test('today, the week, the streak and the total come from the sessions', () => {
  const now = Date.UTC(2026, 11, 9, 12)  // Wednesday 9 Dec 2026, noon in London
  const s = emptyState(0); s.settings.dailyGoalMins = 60
  const at = (d, h) => Date.UTC(2026, 11, d, h)
  s.sessions = [[7, 3600], [8, 3600], [9, 4000], [1, 600]].map(([d, secs], i) =>
    ({ id: `s${i}`, subjectId: 'x', startTime: at(d, 9), endTime: at(d, 9) + secs * 1000, duration: secs, source: null, detail: null }))
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.todaySecs, 4000); assert.equal(p.totalSecs, 11800); assert.equal(p.goalSecs, 3600)
  assert.equal(p.week.start, '2026-12-07'); assert.deepEqual(p.week.days, [3600, 3600, 4000, 0, 0, 0, 0])
  assert.equal(p.week.goalDays, 3); assert.equal(p.streakDays, 3); assert.equal(p.weeksActive, 2)
})
test('a session counts on the London day it started: 23:30 in winter and summer, and 00:30 in summer', () => {
  const cases = [
    // what it is, when it started, the weekday it counts on (0 is Monday), and that week's Monday
    ['23:30 GMT on Wednesday 2 December', Date.UTC(2026, 11, 2, 23, 30), 2, '2026-11-30'],
    ['23:30 BST on Wednesday 1 July', Date.UTC(2026, 6, 1, 22, 30), 2, '2026-06-29'],
    ['00:30 BST on Thursday 2 July', Date.UTC(2026, 6, 1, 23, 30), 3, '2026-06-29'],
  ]
  for (const [what, startTime, weekday, monday] of cases) {
    // A quarter of an hour, which meets a goal of 15 minutes; now is 20 minutes after it began, still on the same London day.
    const p = previewSummary(stateWith([[startTime, 900]], 15), startTime + 20 * MIN, 'Europe/London')
    const days = [0, 0, 0, 0, 0, 0, 0]
    days[weekday] = 900
    assert.deepEqual(p.week.days, days, what); assert.equal(p.week.start, monday, what)
    assert.equal(p.todaySecs, 900, what); assert.equal(p.week.goalDays, 1, what); assert.equal(p.streakDays, 1, what)
  }
})
test('a session that runs past midnight counts wholly on the day, and in the week, it started', () => {
  const hourFrom = (startTime) => stateWith([[startTime, 3600]])
  // 23:30 on Wednesday 2 December to 00:30: at a quarter to one it is Thursday, and none of it counts as today.
  const wednesday = Date.UTC(2026, 11, 2, 23, 30)
  let p = previewSummary(hourFrom(wednesday), wednesday + 75 * MIN, 'Europe/London')
  assert.deepEqual(p.week.days, [0, 0, 3600, 0, 0, 0, 0]); assert.equal(p.todaySecs, 0)
  // 23:30 on Sunday 6 December to 00:30: the new week starts empty, with the one before it counted as having a session.
  const sunday = Date.UTC(2026, 11, 6, 23, 30)
  p = previewSummary(hourFrom(sunday), sunday + 75 * MIN, 'Europe/London')
  assert.equal(p.week.start, '2026-12-07'); assert.deepEqual(p.week.days, [0, 0, 0, 0, 0, 0, 0]); assert.equal(p.weeksActive, 2)
})
test('a streak counts every day across the spring clock change, when a day is 23 hours long', () => {
  // 00:30 BST on Monday 30 March 2026. The clocks went forward at 01:00 on Sunday the 29th, so 24 hours back from here is
  // 23:30 on Saturday the 28th, which skips the 29th.
  const now = Date.UTC(2026, 2, 29, 23, 30)
  // A goal of 15 minutes, met on the 27th, 28th, 29th and 30th.
  const s = stateWith([
    [Date.UTC(2026, 2, 27, 12), 900],      // noon GMT
    [Date.UTC(2026, 2, 28, 12), 900],      // noon GMT
    [Date.UTC(2026, 2, 29, 11), 900],      // noon BST
    [Date.UTC(2026, 2, 29, 23, 5), 900],   // five past midnight BST, so on the 30th
  ], 15)
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.streakDays, 4); assert.equal(p.week.start, '2026-03-30')
  assert.deepEqual(p.week.days, [900, 0, 0, 0, 0, 0, 0]); assert.equal(p.todaySecs, 900)
})
test('a streak counts every day once across the autumn clock change, when a day is 25 hours long', () => {
  // 23:30 GMT on Sunday 25 October 2026. The clocks went back at 02:00 on that day, so 24 hours back from here is 00:30 BST
  // on the same Sunday, and the Sunday would be counted twice.
  const now = Date.UTC(2026, 9, 25, 23, 30)
  // A goal of 15 minutes, met at noon on Thursday the 22nd, Friday the 23rd, Saturday the 24th and Sunday the 25th.
  const s = stateWith([
    [Date.UTC(2026, 9, 22, 11), 900],   // noon BST
    [Date.UTC(2026, 9, 23, 11), 900],   // noon BST
    [Date.UTC(2026, 9, 24, 11), 900],   // noon BST
    [Date.UTC(2026, 9, 25, 12), 900],   // noon GMT
  ], 15)
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.streakDays, 4); assert.equal(p.week.start, '2026-10-19')
  assert.deepEqual(p.week.days, [0, 0, 0, 900, 900, 900, 900]); assert.equal(p.week.goalDays, 4)
})
test('the streak counts back from today while each day is at or over the goal', () => {
  const now = Date.UTC(2026, 11, 9, 12)   // Wednesday 9 December, noon
  const at = (d, h = 9) => Date.UTC(2026, 11, d, h)
  // A goal of an hour. Friday the 4th and Saturday the 5th meet it, Sunday the 6th has nothing, Monday the 7th meets it and
  // Tuesday the 8th does too, in two half hours.
  const earlier = [[at(4), 3600], [at(5), 3600], [at(7), 3600], [at(8), 1800], [at(8, 15), 1800]]
  const streak = (today) => previewSummary(stateWith([...earlier, [at(9), today]]), now, 'Europe/London').streakDays
  assert.equal(streak(3599), 0, 'a second short of the goal today: no streak yet, though yesterday met it')
  assert.equal(streak(3600), 3, 'exactly the goal counts, and the empty Sunday ends the streak')
})
test('a timer that is running is left out until it stops', () => {
  const now = Date.UTC(2026, 11, 9, 12)   // Wednesday 9 December, noon
  const s = stateWith([[Date.UTC(2026, 11, 9, 9), 1800]])
  timerAction(s, 'start', addSubject(s, 'Maths', null, 0).id, {}, now - HOUR)
  let p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.todaySecs, 1800); assert.equal(p.totalSecs, 1800); assert.deepEqual(p.week.days, [0, 0, 1800, 0, 0, 0, 0])
  timerAction(s, 'stop', null, {}, now)
  p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.todaySecs, 1800 + 3600); assert.equal(p.totalSecs, 1800 + 3600)
})
test('a session whose start or length is not a number is left out, and the sums stay numbers', () => {
  const now = Date.UTC(2026, 11, 9, 12)   // Wednesday 9 December, noon
  const nine = Date.UTC(2026, 11, 9, 9)
  const s = stateWith([[nine, 900]], 15)
  const session = (id, startTime, duration) => ({ id, subjectId: 'x', startTime, endTime: nine + 900_000, duration, source: null, detail: null })
  for (const [i, bad] of [NaN, Infinity, -Infinity, undefined, null].entries()) {
    s.sessions.push(session(`start${i}`, bad, 900), session(`length${i}`, nine, bad))
  }
  // Text that reads as a number, and a start further off than any date can be.
  s.sessions.push(session('start-text', String(nine), 900), session('length-text', nine, '900'), session('start-far', 8.64e15 + 1, 900))
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.totalSecs, 900); assert.equal(p.todaySecs, 900); assert.deepEqual(p.week.days, [0, 0, 900, 0, 0, 0, 0])
  assert.equal(p.week.goalDays, 1); assert.equal(p.streakDays, 1); assert.equal(p.weeksActive, 1)
})
test('a session that is not an object, or whose start falls outside the years 1000 to 9999, is left out', () => {
  const now = Date.UTC(2026, 11, 9, 12)   // Wednesday 9 December, noon
  const nine = Date.UTC(2026, 11, 9, 9)
  const s = stateWith([[nine, 900]], 15)
  // A time in `year` (any year, even one below 100, which Date.UTC would take for 1900 onwards), on 1 June at noon UTC.
  const inYear = (year) => new Date(Date.UTC(2000, 5, 1, 12)).setUTCFullYear(year)
  const session = (id, startTime) => ({ id, subjectId: 'x', startTime, endTime: startTime + 900_000, duration: 900, source: null, detail: null })
  s.sessions.push(null, undefined, 'a session', 900, true, [nine, 900])
  for (const year of [999, 10000, 0, -5, 275000]) s.sessions.push(session(`year${year}`, inYear(year)))
  // The first and last years that are counted.
  s.sessions.push(session('year1000', inYear(1000)), session('year9999', inYear(9999)))
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.totalSecs, 900 * 3); assert.equal(p.todaySecs, 900); assert.deepEqual(p.week.days, [0, 0, 900, 0, 0, 0, 0])
  assert.equal(p.week.goalDays, 1); assert.equal(p.streakDays, 1); assert.equal(p.weeksActive, 3)
})
test('with no sessions this week is the only week, and there is no streak', () => {
  const p = previewSummary(emptyState(0), Date.UTC(2026, 11, 9, 12), 'Europe/London')
  assert.equal(p.weeksActive, 1); assert.equal(p.streakDays, 0)
  assert.equal(p.totalSecs, 0); assert.equal(p.todaySecs, 0); assert.equal(p.goalSecs, 7200)   // the starting goal is 120 minutes
  assert.equal(p.week.start, '2026-12-07'); assert.deepEqual(p.week.days, [0, 0, 0, 0, 0, 0, 0]); assert.equal(p.week.goalDays, 0)
})

/* ---------- GET /api/preview ---------- */

test('the preview never carries private fields', async () => {
  t = await startServer()
  const subject = (await t.api('POST', '/subjects', { name: 'Secret Subject' })).body.subjects[0]
  await t.api('POST', '/exams', { name: 'Secret Exam', at: Date.now() + 86400000, location: 'Room 9' })
  await t.api('POST', '/timer', { action: 'start', subjectId: subject.id })
  const res = await fetch(`${t.base}/api/preview`); const text = await res.text()
  assert.equal(res.status, 200)
  // The journey's features carry a count called "sessions"; the list of sessions would be "sessions":[.
  for (const hidden of ['Secret Subject', 'Secret Exam', 'Room 9', '"subjects"', '"exams"', '"sessions":[', '"timer"']) assert.equal(text.includes(hidden), false, hidden)
})
test("anyone can read the admin's numbers, the reply is marked uncacheable, and reading them changes nothing", async () => {
  t = await startServer()
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 5 * HOUR, durationMins: 45 })
  // Another account's study time is not the admin's.
  const sam = await t.approved('sam')
  const biology = (await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Biology' })).body.subjects[0]
  await t.apiAs(sam.cookie, 'POST', '/sessions', { subjectId: biology.id, startTime: Date.now() - 3 * HOUR, durationMins: 30 })
  const saved = t.readStateText(), shown = JSON.stringify((await t.api('GET', '/state')).body)

  const asked = Date.now()
  const res = await fetch(`${t.base}/api/preview`)   // no sign-in cookie
  const body = await res.json()
  assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(Object.keys(body).sort(), ['generatedAt', 'journey', 'preview'])
  assert.ok(body.generatedAt >= asked && body.generatedAt <= Date.now())
  const { preview } = body
  assert.deepEqual(Object.keys(preview).sort(), ['goalSecs', 'streakDays', 'todaySecs', 'totalSecs', 'week', 'weeksActive'])
  assert.deepEqual(Object.keys(preview.week).sort(), ['days', 'goalDays', 'start'])
  assert.equal(preview.week.days.length, 7); assert.match(preview.week.start, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(preview.totalSecs, 45 * 60); assert.equal(preview.goalSecs, 7200)

  assert.equal(t.readStateText(), saved, 'nothing is saved')
  assert.equal(JSON.stringify((await t.api('GET', '/state')).body), shown, 'nothing changes in memory')
})
test('an imported session the preview cannot count is skipped, not a fault', async () => {
  // Only an older tidal.json could hold these: Tidal itself never saves them.
  const nine = Date.UTC(2026, 11, 9, 9)
  const session = (id, startTime) => ({ id, subjectId: 's1', startTime, endTime: startTime + 600_000, duration: 600, source: null, detail: null })
  const sessions = [session('good', nine), null, 'a session', session('far', new Date(nine).setUTCFullYear(10000)), session('early', new Date(nine).setUTCFullYear(999))]
  t = await startServer({ seed: { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }], sessions } })
  const res = await fetch(`${t.base}/api/preview`)
  assert.equal(res.status, 200); assert.equal((await res.json()).preview.totalSecs, 600)
})
test('only GET is answered', async () => {
  t = await startServer()
  const res = await fetch(`${t.base}/api/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(res.status, 405); assert.equal(res.headers.get('allow'), 'GET')
})
test('days follow TIDAL_TIME_ZONE', async () => {
  // Kiritimati is 14 hours ahead of UTC all year. Noon UTC on Sunday 28 and on Monday 29 June 2026 are in two different weeks
  // in London or UTC (Sunday 13:00 and Monday 13:00), and in one in Kiritimati (Monday 02:00 and Tuesday 02:00). So weeksActive,
  // which counts this week as well, is 3 in London or UTC and 2 in Kiritimati.
  t = await startServer({ env: { TIDAL_TIME_ZONE: 'Pacific/Kiritimati' } })
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  for (const day of [28, 29]) {
    await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.UTC(2026, 5, day, 12), durationMins: 30 })
  }
  const res = await fetch(`${t.base}/api/preview`)
  assert.equal(res.status, 200); assert.equal((await res.json()).preview.weeksActive, 2)
})
test("a change to the admin's data shows in the very next preview", async () => {
  t = await startServer()
  const read = async () => (await fetch(`${t.base}/api/preview`)).json()
  const first = await read()
  assert.equal(first.preview.totalSecs, 0); assert.equal(first.preview.goalSecs, 7200)
  // Asked again with nothing changed, it gives the same numbers, and its time is the reply's own.
  await new Promise((resolve) => setTimeout(resolve, 5))
  const again = await read()
  assert.deepEqual(again.preview, first.preview); assert.ok(again.generatedAt > first.generatedAt)
  // A session through the API shows in the next one, and so does a new daily goal.
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 3 * HOUR, durationMins: 45 })
  assert.equal((await read()).preview.totalSecs, 45 * 60)
  await t.api('PATCH', '/settings', { dailyGoalMins: 30 })
  const last = (await read()).preview
  assert.equal(last.goalSecs, 1800); assert.equal(last.totalSecs, 45 * 60)
})
