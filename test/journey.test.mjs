import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startServer } from './helpers.mjs'
import { emptyState, normaliseState } from '../server/study.mjs'
import { journeyOf, placement, islandTable, readIslands } from '../server/journey.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
const TZ = 'Europe/London'
// December 2026 in London is GMT, so these are London times too. 9 December 2026 is a Wednesday, 14 December a Monday.
const at = (day, hour, min = 0) => Date.UTC(2026, 11, day, hour, min)
// The journey starts at noon on Wednesday 9 December (the switch-over).
const START = at(9, 12)
const LATER = at(28, 12)

let t = null
afterEach(async () => {
  await t?.stop()
  t = null
})

let count = 0
/** A session of `secs` seconds from `startTime`; `source` null is Tidal's timer, 'manual' one added by hand. */
const session = (startTime, secs, source = null, extra = {}) =>
  ({ id: `s${count++}`, subjectId: 'maths', startTime, endTime: startTime + secs * 1000, duration: secs, source, detail: null, ...extra })

/** An account whose journey starts at `start` with a daily goal of `goalMins`, and these sessions. */
function stateWith(sessions, { goalMins = 120, start = START, goalHistory } = {}) {
  const s = emptyState(start)
  s.settings.dailyGoalMins = goalMins
  s.goalHistory = goalHistory ?? [{ at: start, mins: goalMins }]
  s.sessions = [...sessions].sort((a, b) => a.endTime - b.endTime)
  return s
}
const journey = (s, options = {}) => journeyOf(s, { countsManual: false, now: LATER, timeZone: TZ, ...options })

/* ---------- The island table ---------- */

test('the island table holds the ten islands, their costs and when each unlocks', () => {
  const table = islandTable()
  assert.equal(table.capMins, 240)
  assert.deepEqual(table.boost, { dailyDivisor: 8, weeklyDivisor: 2, weeklyDays: 5, minGoalMins: 60 })
  const { islands } = table
  assert.deepEqual(islands.map((i) => i.id), ['sandbar', 'jungle', 'pharaoh', 'frost', 'candy', 'volcano', 'mushroom', 'aether', 'shadow', 'grand'])
  assert.deepEqual(islands.map((i) => i.name), [
    'Sandbar', 'Jungle Falls', "Pharaoh's Sands", 'Frost Isle', 'Candy Isle', 'Volcano Isle', 'Mushroom Grove', 'Aether Isle', 'Shadow Isle', 'The Grand Isle',
  ])
  assert.deepEqual(islands.slice(0, 9).map((i) => i.finishMins / i.upgradeMins), [18, 32, 45, 50, 48, 45, 44, 44, 38])
  assert.deepEqual(islands.map((i) => i.upgradeMins), [10, 15, 20, 30, 45, 60, 75, 90, 120, 120])
  assert.deepEqual(islands.map((i) => i.unlockMins / 60), [0, 3, 11, 26, 51, 87, 132, 187, 253, 329])
  assert.equal(islands[9].finishMins, null)
  assert.equal(islands[7].feature.line, 'Rise with every month you study 20 hours')
  for (const island of islands) assert.ok(island.feature.id && island.feature.title && island.feature.line, island.id)
})

test('a missing or malformed island table is refused with words that say which file and why', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-islands-'))
  try {
    assert.throws(() => readIslands(path.join(dir, 'none.json')), /islands\.json.*could not be read/)
    const bad = path.join(dir, 'bad.json')
    fs.writeFileSync(bad, '{ not json')
    assert.throws(() => readIslands(bad), /isn't valid JSON/)
    fs.writeFileSync(bad, JSON.stringify({ ...islandTable(), islands: islandTable().islands.slice(0, 9) }))
    assert.throws(() => readIslands(bad), /ten islands/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('placement: the island, its upgrades, the time to the next one and how far it is built', () => {
  assert.deepEqual(placement(0), { island: 0, upgrades: 0, upgradesTotal: 18, nextInSecs: 600, fraction: 0 })
  assert.deepEqual(placement(3 * 3600), { island: 1, upgrades: 0, upgradesTotal: 32, nextInSecs: 900, fraction: 0 })
  assert.deepEqual(placement(3 * 3600 - 1), { island: 0, upgrades: 17, upgradesTotal: 18, nextInSecs: 1, fraction: 17 / 18 })
  // 36.1 hours: 10.1 into Frost Isle, 20 upgrades of 30 minutes and 6 minutes towards the next.
  assert.deepEqual(placement(129_960), { island: 3, upgrades: 20, upgradesTotal: 50, nextInSecs: 24 * 60, fraction: 20 / 50 })
})

test('the Grand Isle never finishes: no total, it keeps counting, and its drawing fills over the first 40 upgrades', () => {
  const grand = 329 * 3600
  assert.deepEqual(placement(grand + 5 * 7200 + 100), { island: 9, upgrades: 5, upgradesTotal: null, nextInSecs: 7100, fraction: 5 / 40 })
  assert.deepEqual(placement(grand + 100 * 7200), { island: 9, upgrades: 100, upgradesTotal: null, nextInSecs: 7200, fraction: 1 })
  // A history far past it, through the server's journey.
  const j = journey(stateWith([session(at(1, 9), 400 * 3600)]), { countsManual: true })
  assert.equal(j.island, 9); assert.equal(j.upgradesTotal, null); assert.equal(j.upgrades, Math.floor(71 * 3600 / 7200))
  assert.deepEqual(j.finished.map((f) => f.island), [0, 1, 2, 3, 4, 5, 6, 7, 8])
})

/* ---------- Counting ---------- */

test('his 9 Dec history: 36.1 hours of imported timer and hand sessions puts him on Frost Isle at 20 of 50, exactly', () => {
  // A six-hour timed session on the morning of switch-over day (before the start: no cap, and no boost for that day), and 14
  // sessions of 2 h 9 min over the fortnight before, timed in Tidal, Notes and GetFlashed or added by hand. 6 h + 30.1 h = 36.1 h.
  const sources = [null, 'notes', 'flashcards', 'manual']
  const sessions = [session(at(9, 5), 6 * 3600)]
  for (let i = 0; i < 14; i++) sessions.push(session(Date.UTC(2026, 10, 25 + i, 9), 7740, sources[i % 4]))
  const s = stateWith(sessions)
  const j = journey(s, { countsManual: true, now: at(9, 13) })
  assert.equal(j.start, START)
  assert.equal(j.countedSecs, 129_960); assert.equal(j.boostSecs, 0)
  assert.equal(j.island, 3); assert.equal(islandTable().islands[j.island].name, 'Frost Isle')
  assert.equal(j.upgrades, 20); assert.equal(j.upgradesTotal, 50); assert.equal(j.nextInSecs, 24 * 60)
  assert.deepEqual(j.finished.map((f) => f.island), [0, 1, 2])
  assert.deepEqual(j.finished.map((f) => f.studySecs), [3 * 3600, 8 * 3600, 15 * 3600], 'each island\'s own hours')
  for (const f of j.finished) assert.ok(f.at < START, 'finished before the switch-over')
  assert.ok(j.finished[0].at < j.finished[1].at && j.finished[1].at < j.finished[2].at)
  assert.deepEqual(j.boostsToday, { daily: false, weekly: false })
  assert.equal(j.seenAt, null)
})

test('a timer session after the start counts at most four hours; one added by hand counts only for the admin with the switch on', () => {
  const timed = stateWith([session(at(10, 8), 6 * 3600)])
  assert.equal(journey(timed).countedSecs, 240 * 60)
  const hand = stateWith([session(at(10, 8), 6 * 3600, 'manual')])
  assert.equal(journey(hand, { countsManual: false }).countedSecs, 0, 'an ordinary account, or the admin with the switch off')
  assert.equal(journey(hand, { countsManual: true }).countedSecs, 360 * 60, 'the admin with the switch on')
  assert.equal(journey(hand).boostSecs, 0, 'hand-added time earns no boost where it does not count')
})

test('an edited timed session counts at most its original length', () => {
  const s = stateWith([session(at(10, 8), 3600, 'notes', { originalDuration: 1800 })])
  assert.equal(journey(s).countedSecs, 30 * 60)
})

test('a daily boost: an eighth of a goal of an hour or more, from the start on, with the goal in force that day', () => {
  const twoHours = (day) => session(at(day, 9), 7200)
  assert.equal(journey(stateWith([twoHours(10)])).boostSecs, 15 * 60, 'a 2 h goal met')
  assert.equal(journey(stateWith([twoHours(10)], { goalMins: 60 })).boostSecs, 450, 'a 1 h goal met')
  assert.equal(journey(stateWith([twoHours(10)], { goalMins: 45 })).boostSecs, 0, 'a goal under an hour earns nothing')
  assert.equal(journey(stateWith([session(at(10, 9), 7199)])).boostSecs, 0, 'a second short of the goal')
  assert.equal(journey(stateWith([twoHours(8)])).boostSecs, 0, 'a day before the start')
  // The goal went up to 4 hours on the 15th: the 10th keeps its boost, judged by the 2 hours in force then, and the 16th has none.
  const goalHistory = [{ at: START, mins: 120 }, { at: at(15, 9), mins: 240 }]
  const raised = stateWith([twoHours(10), twoHours(16)], { goalMins: 240, goalHistory })
  assert.equal(journey(raised).boostSecs, 15 * 60)
  // Today's boost is said so.
  assert.deepEqual(journey(stateWith([twoHours(10)]), { now: at(10, 20) }).boostsToday, { daily: true, weekly: false })
  assert.deepEqual(journey(stateWith([twoHours(10)]), { now: at(11, 8) }).boostsToday, { daily: false, weekly: false })
})

test('a weekly boost: half the goal on the fifth goal day of a Monday-to-Sunday week, once, with that day\'s goal', () => {
  const threeHours = (day) => session(at(day, 9), 3 * 3600)
  const week = (days) => stateWith(days.map(threeHours))
  // Four goal days on a 2 h goal: four daily boosts of 15 minutes, no weekly one.
  assert.equal(journey(week([14, 15, 16, 17])).boostSecs, 4 * 900)
  // The fifth adds an hour; the sixth and seventh add only their daily boosts.
  assert.equal(journey(week([14, 15, 16, 17, 18])).boostSecs, 5 * 900 + 3600)
  assert.equal(journey(week([14, 15, 16, 17, 18, 19, 20])).boostSecs, 7 * 900 + 3600)
  // Five goal days split over two weeks earn none.
  assert.equal(journey(week([10, 11, 12, 13, 14])).boostSecs, 5 * 900)
  // The goal went up to 3 hours from the 17th: the fifth goal day (the 18th) has the weekly boost at 90 minutes.
  const goalHistory = [{ at: START, mins: 120 }, { at: at(17, 0), mins: 180 }]
  const raised = stateWith([14, 15, 16, 17, 18].map(threeHours), { goalMins: 180, goalHistory })
  assert.equal(journey(raised).boostSecs, 3 * 900 + 2 * 1350 + 5400)
  assert.deepEqual(journey(raised, { now: at(18, 20) }).boostsToday, { daily: true, weekly: true })
  assert.deepEqual(journey(raised, { now: at(17, 20) }).boostsToday, { daily: true, weekly: false })
})

test('deleting a session moves the placement back and works the finished islands out again', () => {
  const sessions = [session(at(1, 9), 7200), session(at(2, 9), 7200), session(at(3, 9), 7200)]
  const s = stateWith(sessions)
  let j = journey(s, { countsManual: true })
  assert.equal(j.island, 1); assert.equal(j.finished.length, 1)
  assert.equal(j.finished[0].at, at(2, 10), 'Sandbar was finished an hour into the second session')
  assert.equal(j.finished[0].studySecs, 3 * 3600)
  s.sessions = s.sessions.filter((x) => x !== sessions[1])
  j = journey(s, { countsManual: true })
  assert.equal(j.island, 1); assert.equal(j.finished[0].at, at(3, 10), 'now an hour into the third')
  s.sessions = s.sessions.filter((x) => x !== sessions[2])
  j = journey(s, { countsManual: true })
  assert.equal(j.island, 0); assert.deepEqual(j.finished, []); assert.equal(j.upgrades, 12)
})

test('an island finished by a boost is dated at the end of its day, and boosts never count as study on an island', () => {
  // 2 h 55 min after the start, then a 15 minute boost at the end of the day takes Sandbar past 3 hours.
  const s = stateWith([session(at(10, 9), 175 * 60)])
  const j = journey(s)
  assert.equal(j.island, 1); assert.equal(j.finished[0].studySecs, 175 * 60)
  assert.equal(j.finished[0].at, at(11, 0) - 1)
  // Asked before the day is over, the boost is already there, dated no later than now.
  assert.equal(journey(s, { now: at(10, 20) }).finished[0].at, at(10, 20))
})

test('the living features count all study, as Stats does', () => {
  const s = stateWith([
    session(at(1, 9), 2 * 3600, 'manual'), session(at(2, 9), 3 * 3600), session(at(3, 9), 600),
    { ...session(at(4, 9), 3600), subjectId: 'art' }, session(Date.UTC(2026, 10, 2, 9), 21 * 3600),
  ])
  s.exams = [
    { id: 'e1', kind: 'exam', name: 'Past', at: at(5, 9), deletedAt: null },
    { id: 'e2', kind: 'exam', name: 'Gone', at: at(5, 9), deletedAt: at(6, 9) },
    { id: 'e3', kind: 'coursework', name: 'Future', at: at(30, 9), deletedAt: null },
  ]
  const { features } = journey(s)
  assert.equal(features.totalHours, 97_800 / 3600)
  assert.equal(features.bestStreak, 2); assert.equal(features.goalDays, 3)
  assert.deepEqual(features.subjectHours, [94_200 / 3600, 1])
  assert.equal(features.longestSessionMins, 21 * 60); assert.equal(features.sessions, 5)
  assert.equal(features.months20h, 1); assert.equal(features.examsPassed, 1)
  assert.equal(features.weeksActive, 3)
})

test('the journey says which day it was worked out on, in the server\'s time zone', () => {
  const s = stateWith([])
  assert.equal(journey(s).day, '2026-12-28')
  // Half past eleven at night in London is already the next day fourteen hours ahead.
  assert.equal(journey(s, { now: at(10, 23, 30) }).day, '2026-12-10')
  assert.equal(journey(s, { now: at(10, 23, 30), timeZone: 'Pacific/Kiritimati' }).day, '2026-12-11')
})

test('a session with no end (only an older tidal.json could hold one) dates a finish by its start and counted time', () => {
  const noEnd = (startTime) => { const { endTime, ...rest } = session(startTime, 7200); return rest }
  const j = journey(stateWith([session(at(1, 9), 7200), noEnd(at(2, 9))]), { countsManual: true })
  assert.equal(j.finished.length, 1); assert.equal(j.finished[0].at, at(2, 10))
})

test('the state remembers when the journey was last seen, and an older state starts with none', () => {
  assert.equal(emptyState(5).journeySeenAt, null)
  assert.equal(normaliseState({ sessions: [] }, 5).journeySeenAt, null)
  const s = stateWith([]); s.journeySeenAt = 1234
  assert.equal(journey(s).seenAt, 1234)
})

/* ---------- Through the server ---------- */

test("the state carries the account's journey: the admin's hand-added time counts while the switch is on, an ordinary account's never", async () => {
  t = await startServer()
  const maths = (await t.api('POST', '/subjects', { name: 'Maths' })).body.subjects[0]
  const added = await t.api('POST', '/sessions', { subjectId: maths.id, startTime: Date.now() - 3 * HOUR, durationMins: 90 })
  assert.equal(added.body.journey.countedSecs, 90 * 60)
  const before = (await t.api('GET', '/state')).body
  assert.equal(before.journey.countedSecs, 90 * 60)
  assert.match(before.journey.day, /^\d{4}-\d{2}-\d{2}$/)
  // Turning the switch off saves his state again, so a poll with the rev his page knows gets the whole state, and the new journey.
  await t.api('PATCH', '/admin/config', { adminHandAddedCount: false })
  const polled = (await t.api('GET', `/state?rev=${before.rev}`)).body
  assert.equal(polled.unchanged, undefined); assert.equal(polled.rev, before.rev + 1)
  assert.equal(polled.journey.countedSecs, 0)
  // Setting it to what it already is changes nothing.
  await t.api('PATCH', '/admin/config', { adminHandAddedCount: false })
  assert.equal((await t.api('GET', `/state?rev=${polled.rev}`)).body.unchanged, true)

  const sam = await t.approved('sam')
  const biology = (await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Biology' })).body.subjects[0]
  const samAdded = await t.apiAs(sam.cookie, 'POST', '/sessions', { subjectId: biology.id, startTime: Date.now() - 3 * HOUR, durationMins: 90 })
  assert.equal(samAdded.body.journey.countedSecs, 0); assert.equal(samAdded.body.journey.island, 0)

  // Seen: the time is kept and sent back with the state.
  const asked = Date.now()
  const seen = await t.api('POST', '/journey/seen', {})
  assert.equal(seen.status, 200)
  assert.ok(seen.body.journey.seenAt >= asked && seen.body.journey.seenAt <= Date.now())
  assert.equal(t.readState().journeySeenAt, seen.body.journey.seenAt)
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).body.journey.seenAt, null, "another account's is its own")
})

test("the preview carries the admin's journey with nothing hidden in it, and follows the switch at once", async () => {
  t = await startServer()
  const subject = (await t.api('POST', '/subjects', { name: 'Secret Subject' })).body.subjects[0]
  await t.api('POST', '/exams', { name: 'Secret Exam', at: Date.now() - 86400000, location: 'Room 9' })
  await t.api('POST', '/sessions', { subjectId: subject.id, startTime: Date.now() - 5 * HOUR, durationMins: 60 })
  await t.api('POST', '/journey/seen', {})
  await t.api('POST', '/timer', { action: 'start', subjectId: subject.id })
  const read = async () => (await fetch(`${t.base}/api/preview`)).text()
  const text = await read()
  const { journey: j } = JSON.parse(text)
  for (const hidden of ['Secret Subject', 'Secret Exam', 'Room 9', '"timer"', '"seenAt"', subject.id]) assert.equal(text.includes(hidden), false, hidden)
  assert.equal(j.countedSecs, 3600); assert.deepEqual(j.features.subjectHours, [1]); assert.equal(j.features.examsPassed, 1)
  assert.match(j.day, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(j.features.subjectHours.every((h) => typeof h === 'number'))
  await t.api('PATCH', '/admin/config', { adminHandAddedCount: false })
  assert.equal(JSON.parse(await read()).journey.countedSecs, 0)
})
