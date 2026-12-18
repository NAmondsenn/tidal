import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers.mjs'
import { emptyState, addSubject, timerAction } from '../server/study.mjs'
import { dayKey, mondayOf, previewSummary } from '../server/stats.mjs'
import { examplePreview } from '../server/example.mjs'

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

/* ---------- The example ---------- */

test('the example is on Candy Isle with 30 of 40 upgrades on every day of the week and in every time zone', () => {
  // Fifteen days in a row (each weekday twice, across the autumn clock change), a moment after midnight and at 23:59, in three zones.
  for (const timeZone of ['Europe/London', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
    for (let d = 0; d < 15; d++) {
      for (const at of [Date.UTC(2026, 9, 20 + d, 12), Date.UTC(2026, 9, 20 + d, 0, 1), Date.UTC(2026, 9, 20 + d, 23, 59)]) {
        const { journey, preview } = examplePreview(at, timeZone)
        const what = `${timeZone} ${new Date(at).toISOString()}`
        assert.equal(journey.island, 4, what); assert.equal(journey.upgrades, 30, what); assert.equal(journey.upgradesTotal, 40, what)
        assert.equal(journey.day, dayKey(at, timeZone), what)
        assert.equal(preview.week.start, mondayOf(journey.day), what)
      }
    }
  }
})
test("the example's figures: the streak, the week, the best streak, four subjects and two exams passed", () => {
  const now = Date.UTC(2026, 11, 17, 12)   // Thursday 17 December 2026
  const { preview, journey } = examplePreview(now, 'Europe/London')
  assert.equal(preview.goalSecs, 7200)
  assert.equal(preview.streakDays, 8); assert.equal(preview.weeksActive, 10)
  assert.equal(preview.week.goalDays, 4)   // Monday to Thursday, the streak
  assert.equal(preview.todaySecs, 150 * 60)   // two and a half hours
  const f = journey.features
  assert.equal(f.bestStreak, 12); assert.equal(f.examsPassed, 2); assert.equal(f.weeksActive, 10)
  assert.equal(f.subjectHours.length, 4); assert.ok(f.subjectHours.every((h) => h > 0))
  assert.ok(new Set(f.subjectHours.map((h) => h.toFixed(1))).size > 1, 'the lollipops are different sizes')
  assert.deepEqual(journey.finished.map((x) => x.island), [0, 1, 2, 3])
  assert.equal(journey.boostsToday.daily, true)
  // The numbers agree: the preview's total is the journey's total hours, to the second.
  assert.equal(Math.round(f.totalHours * 3600), preview.totalSecs)
  // Nothing private or personal: no names, the journey carries no subject, exam or session list.
  const text = JSON.stringify({ preview, journey })
  for (const hidden of ['"subjects"', '"exams"', '"sessions":[', '"timer"', 'seenAt']) assert.equal(text.includes(hidden), false, hidden)
})
/** Local midnight at the start of the day `key` in `timeZone` (every zone's offset is a whole number of quarter hours). */
function midnightOf(key, timeZone) {
  let ms = Date.parse(`${key}T00:00:00Z`) - 15 * HOUR
  while (dayKey(ms, timeZone) < key) ms += 15 * MIN
  return ms
}
test("today's made-up study has ended by now: in the small hours it is only as long as the day so far, from half past two all of it", () => {
  for (const timeZone of ['Europe/London', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
    for (let d = 0; d < 9; d++) {
      const day = dayKey(Date.UTC(2026, 9, 20 + d, 12), timeZone)
      const midnight = midnightOf(day, timeZone)
      for (const mins of [0, 1, 30, 60, 90, 149, 150, 8 * 60, 11 * 60 + 59]) {
        const at = midnight + mins * MIN
        const what = `${timeZone} ${new Date(at).toISOString()}`
        const { journey, preview, fixed } = examplePreview(at, timeZone)
        assert.equal(journey.day, day, what)
        assert.equal(journey.island, 4, what); assert.equal(journey.upgrades, 30, what)
        // Never more study today than the day has had so far.
        assert.ok(preview.todaySecs <= mins * 60, `${what}: ${preview.todaySecs}s today`)
        if (mins < 150) {
          // Under today's length, the session began at midnight and is still going: the rest of the day will be different.
          assert.equal(preview.todaySecs, mins * 60, what); assert.equal(fixed, false, what)
        } else {
          // By half past two all of today's session is in, the eighth day of the streak, and the example stays as it is until midnight.
          assert.equal(preview.todaySecs, 150 * 60, what); assert.equal(preview.streakDays, 8, what); assert.equal(fixed, true, what)
        }
      }
    }
  }
})
test('the example is the same every time on one day, and reads nothing but the time', () => {
  const noon = Date.UTC(2026, 11, 17, 12), evening = Date.UTC(2026, 11, 17, 20)
  const a = examplePreview(noon, 'Europe/London'), b = examplePreview(noon, 'Europe/London')
  assert.deepEqual(a, b)
  // Later the same day only the clock moves what is clamped to now, not the sessions or the island.
  assert.deepEqual(examplePreview(evening, 'Europe/London').preview, a.preview)
  assert.equal(examplePreview(evening, 'Europe/London').journey.upgrades, 30)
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
test("signed out, anyone gets the made-up example on Candy Isle, the reply is marked uncacheable, and reading it changes nothing", async () => {
  t = await startServer()
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 5 * HOUR, durationMins: 45 })
  const saved = t.readStateText(), shown = JSON.stringify((await t.api('GET', '/state')).body)

  const asked = Date.now()
  const res = await fetch(`${t.base}/api/preview`)   // no sign-in cookie
  const body = await res.json()
  assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(Object.keys(body).sort(), ['generatedAt', 'journey', 'preview'])
  assert.ok(body.generatedAt >= asked && body.generatedAt <= Date.now())
  const { preview, journey } = body
  assert.deepEqual(Object.keys(preview).sort(), ['goalSecs', 'streakDays', 'todaySecs', 'totalSecs', 'week', 'weeksActive'])
  assert.deepEqual(Object.keys(preview.week).sort(), ['days', 'goalDays', 'start'])
  assert.equal(preview.week.days.length, 7); assert.match(preview.week.start, /^\d{4}-\d{2}-\d{2}$/)
  // Candy Isle (the fifth island), 30 of its 40 upgrades; the admin's 45 minutes is nowhere in it.
  assert.equal(journey.island, 4); assert.equal(journey.upgrades, 30); assert.equal(journey.upgradesTotal, 40)
  assert.equal(journey.finished.length, 4)
  assert.equal('seenAt' in journey, false)
  assert.ok(preview.totalSecs > 45 * 60); assert.equal(preview.goalSecs, 7200)

  assert.equal(t.readStateText(), saved, 'nothing is saved')
  assert.equal(JSON.stringify((await t.api('GET', '/state')).body), shown, 'nothing changes in memory')
})
test("the example does not change when the admin's study does, and none of the admin's numbers are in it", async () => {
  t = await startServer()
  const read = async () => { const { generatedAt, ...rest } = await (await fetch(`${t.base}/api/preview`)).json(); return rest }
  const first = await read()
  // A session of a distinctive length (4321 seconds), today, from the admin; the example is the same afterwards.
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 2 * HOUR, durationMins: 72 })
  await t.api('PATCH', '/settings', { dailyGoalMins: 31 })
  const second = await read()
  assert.deepEqual(second, first)
  // Not the admin's goal, nor the 72 minutes (4320 seconds) added to the example's day.
  assert.equal(second.preview.goalSecs, 7200); assert.equal(second.preview.todaySecs, first.preview.todaySecs)
})
test('the example is there with the admin account holding nothing at all, or only sessions the preview cannot count', async () => {
  const nine = Date.UTC(2026, 11, 9, 9)
  const session = (id, startTime) => ({ id, subjectId: 's1', startTime, endTime: startTime + 600_000, duration: 600, source: null, detail: null })
  const sessions = [session('good', nine), null, 'a session', session('far', new Date(nine).setUTCFullYear(10000))]
  for (const seed of [undefined, { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }], sessions }]) {
    t = await startServer({ seed })
    const res = await fetch(`${t.base}/api/preview`)
    assert.equal(res.status, 200)
    const { preview, journey } = await res.json()
    assert.equal(journey.island, 4); assert.equal(journey.upgrades, 30); assert.ok(preview.totalSecs > 600)
    await t.stop(); t = null
  }
})
test('a second visit the same day gets the same example, with its own time', async () => {
  t = await startServer()
  const read = async () => (await fetch(`${t.base}/api/preview`)).json()
  const first = await read()
  await new Promise((resolve) => setTimeout(resolve, 5))
  const again = await read()
  assert.deepEqual(again.preview, first.preview); assert.deepEqual(again.journey, first.journey); assert.ok(again.generatedAt > first.generatedAt)
})
test('only GET is answered', async () => {
  t = await startServer()
  const res = await fetch(`${t.base}/api/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(res.status, 405); assert.equal(res.headers.get('allow'), 'GET')
})
test('days follow TIDAL_TIME_ZONE', async () => {
  // Kiritimati is 14 hours ahead of UTC all year. The example's days are worked out in the server's zone, so its week starts
  // on that zone's Monday and it is still Candy Isle with 30 upgrades.
  t = await startServer({ env: { TIDAL_TIME_ZONE: 'Pacific/Kiritimati' } })
  const res = await fetch(`${t.base}/api/preview`)
  assert.equal(res.status, 200)
  const { preview, journey } = await res.json()
  assert.equal(journey.day, dayKey(Date.now(), 'Pacific/Kiritimati'))
  assert.equal(mondayOf(journey.day), preview.week.start)
  assert.equal(journey.island, 4); assert.equal(journey.upgrades, 30); assert.equal(preview.weeksActive, 10)
})
