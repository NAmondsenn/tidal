/**
 * The island journey: where an account is on the ten islands, worked out afresh from its stored sessions and goal history
 * every time, so it always agrees with the history (editing or deleting a session moves it back).
 *
 * The islands are in shared/islands.json, which the page reads too. Progress is counted study plus boosts:
 * - Counted study: timer sessions (any source but 'manual'), and hand-added ones only when `countsManual` (the admin, while the
 *   admin switch is on). A timer session counts at most its originalDuration (its length before it was changed by hand), and
 *   at most its countedMax (its checked point plus the check interval when it stopped; see timerAction in study.mjs). One
 *   saved before there was a countedMax counts, from the journey's start on, at most capMins, and in full before it.
 * - Boosts, from the journey's start on: a day whose counted study (from sessions that started after the start) meets the daily
 *   goal adds goal / dailyDivisor; the weeklyDays-th such day in a Monday-to-Sunday week adds goal / weeklyDivisor as well. Only
 *   a goal of at least minGoalMins earns either, and each day is judged by the goal in force that day: the last one set on or
 *   before it.
 * - The journey starts at goalHistory[0].at: when a new account was made, or when the earlier Tidal's data was imported. What
 *   came before counts in full, with no cap and no boosts, so on switch-over day an account is exactly where its hours put it.
 *
 * A session counts on the day it started. Days and weeks are in the server's time zone, as the preview's (stats.mjs).
 * Nothing here reads the clock: the time is passed in as `now`.
 */
import fs from 'node:fs'
import { countable, dayKey, fourDigitYear, mondayOf, shiftDay } from './stats.mjs'

const ISLANDS_FILE = new URL('../shared/islands.json', import.meta.url)
const DEFAULT_TIME_ZONE = 'Europe/London'
// The Grand Isle never finishes; its drawing fills over its first this-many upgrades and then stays full.
const GRAND_FILL = 40
const ISLAND_COUNT = 10

/**
 * @typedef {object} Journey
 * @property {number} start            when the journey started (goalHistory[0].at)
 * @property {string} day              the day (YYYY-MM-DD, in the server's time zone) it was worked out on, which boostsToday is for
 * @property {number} countedSecs      counted study, in seconds
 * @property {number} boostSecs        boosts, in seconds
 * @property {number} island           the island being built, 0 (Sandbar) to 9 (the Grand Isle)
 * @property {number} upgrades         its upgrades so far
 * @property {number | null} upgradesTotal  how many it has, or null for the Grand Isle
 * @property {number | null} nextInSecs     progress still needed for the next upgrade
 * @property {{ island: number, at: number, studySecs: number }[]} finished
 *   each finished island, oldest first: when it was finished, and the counted study done while it was the one being built
 * @property {{ daily: boolean, weekly: boolean }} boostsToday  whether today earned the daily boost, and the weekly one
 * @property {FeatureFigures} features
 * @property {number | null} seenAt    when the account last saw its journey (POST /api/journey/seen), or null
 *
 * @typedef {object} FeatureFigures  the all-time numbers behind each island's living feature, counting all study as Stats does
 * @property {number} totalHours
 * @property {number} bestStreak       the longest run of days in a row at or over today's goal
 * @property {number} goalDays         days at or over today's goal
 * @property {number} weeksActive      weeks with a session, this week counted even when it has none
 * @property {number[]} subjectHours   hours per subject that has any, most first (sizes only, no names)
 * @property {number} longestSessionMins
 * @property {number} sessions
 * @property {number} months20h        calendar months with 20 hours or more
 * @property {number} examsPassed      exams and coursework (not deleted) whose time has passed
 */

/* ---------- The island table ---------- */

const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0
const words = (w) => typeof w === 'string' && w.trim() !== ''

/** What is wrong with a parsed island table, or null when it is fine. */
function tableProblem(table) {
  if (!table || typeof table !== 'object') return 'it must hold an object'
  if (!positive(table.capMins)) return 'it must have capMins, a number of minutes over 0'
  const boost = table.boost
  if (!boost || !['dailyDivisor', 'weeklyDivisor', 'weeklyDays', 'minGoalMins'].every((key) => positive(boost[key]))) {
    return 'it must have boost with dailyDivisor, weeklyDivisor, weeklyDays and minGoalMins, each a number over 0'
  }
  if (!Array.isArray(table.islands) || table.islands.length !== ISLAND_COUNT) return 'it must hold ten islands'
  let unlock = 0
  for (const [i, island] of table.islands.entries()) {
    const last = i === ISLAND_COUNT - 1
    const label = `island ${i + 1}`
    if (!island || !words(island.id) || !words(island.name)) return `${label} needs an id and a name`
    if (!Number.isInteger(island.upgradeMins) || island.upgradeMins <= 0) return `${label} needs upgradeMins, a whole number over 0`
    if (last ? island.finishMins !== null : !(Number.isInteger(island.finishMins) && island.finishMins > 0 && island.finishMins % island.upgradeMins === 0)) {
      return last ? 'the last island never finishes, so its finishMins must be null' : `${label} needs finishMins, a whole number of upgrades`
    }
    if (island.unlockMins !== unlock) return `${label} must unlock at ${unlock} minutes, when the islands before it are finished`
    const feature = island.feature
    if (!feature || !words(feature.id) || !words(feature.title) || !words(feature.line)) return `${label} needs a feature with an id, a title and a line`
    unlock += island.finishMins ?? 0
  }
  return null
}

/**
 * The island table in `file`, checked. A file that can't be read, isn't JSON or doesn't hold the table throws an Error whose
 * words say which file and what is wrong, for the server to print before it stops.
 */
export function readIslands(file) {
  const name = file instanceof URL ? file.pathname : file
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (err) {
    throw new Error(`Tidal needs shared/islands.json, the island table, but ${name} could not be read (${err.code ?? err.message}).`)
  }
  let table
  try {
    table = JSON.parse(text)
  } catch {
    throw new Error(`${name} isn't valid JSON, so Tidal has no island table.`)
  }
  const problem = tableProblem(table)
  if (problem) throw new Error(`${name} is not a whole island table: ${problem}.`)
  return table
}

let table = null
/** The island table from shared/islands.json, read on first use (the server asks at its start, so a bad file stops it there). */
export function islandTable() {
  table ??= readIslands(ISLANDS_FILE)
  return table
}

/**
 * Where `progressSecs` of progress puts an account: the island (0 to 9), its upgrades so far and how many it has (null for the
 * Grand Isle), the progress still needed for the next upgrade, and how far its drawing is built (upgrades over upgradesTotal;
 * for the Grand Isle, over its first 40 upgrades, then full). The page works this out the same way.
 */
export function placement(progressSecs) {
  const { islands } = islandTable()
  const progress = Math.max(0, progressSecs)
  let i = islands.length - 1
  while (i > 0 && progress < islands[i].unlockMins * 60) i--
  const island = islands[i]
  const step = island.upgradeMins * 60
  const within = progress - island.unlockMins * 60
  const upgradesTotal = island.finishMins === null ? null : island.finishMins / island.upgradeMins
  let upgrades = Math.floor(within / step)
  if (upgradesTotal !== null) upgrades = Math.min(upgrades, upgradesTotal)
  return {
    island: i,
    upgrades,
    upgradesTotal,
    nextInSecs: step - (within - upgrades * step),
    fraction: upgradesTotal === null ? Math.min(1, upgrades / GRAND_FILL) : upgrades / upgradesTotal,
  }
}

/* ---------- Days ---------- */

const wallFormatters = new Map()
/** The wall-clock time `ms` shows in `timeZone`, as if that were UTC. */
function wallClock(ms, timeZone) {
  let format = wallFormatters.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    })
    wallFormatters.set(timeZone, format)
  }
  const part = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, Number(value)]))
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second)
}

/** The first millisecond of the day `key` (YYYY-MM-DD) in `timeZone`. */
export function startOfDay(key, timeZone) {
  const target = Date.parse(`${key}T00:00:00Z`)
  let ms = target
  // Move by the zone's offset until the wall clock reads midnight; a clock change can take a second step.
  for (let i = 0; i < 3; i++) ms += target - wallClock(ms, timeZone)
  return ms
}

/** The last millisecond of the day `key` in `timeZone`. */
const endOfDay = (key, timeZone) => startOfDay(shiftDay(key, 1), timeZone) - 1

/* ---------- The journey ---------- */

/** The seconds of `session` that build islands (see the top of this file). */
function countedOf(session, afterStart, countsManual, capSecs) {
  const secs = Math.max(0, session.duration)
  if (session.source === 'manual') return countsManual ? secs : 0
  let counted = Number.isFinite(session.originalDuration) ? Math.min(secs, Math.max(0, session.originalDuration)) : secs
  if (Number.isFinite(session.countedMax)) counted = Math.min(counted, Math.max(0, session.countedMax))
  else if (afterStart) counted = Math.min(counted, capSecs)
  return counted
}

/** A function giving the daily goal (minutes) in force on a day: the last one set on or before it, else the first. */
function goalOnDay(s, timeZone) {
  const history = Array.isArray(s.goalHistory) && s.goalHistory.length ? s.goalHistory : [{ at: 0, mins: s.settings.dailyGoalMins }]
  const keyed = history.map(({ at, mins }) => ({ day: dayKey(at, timeZone), mins }))
  return (day) => {
    let mins = keyed[0].mins
    for (const entry of keyed) if (entry.day <= day) mins = entry.mins
    return mins
  }
}

/**
 * The journey of state `s` at time `now` (see Journey). `countsManual` is whether hand-added sessions count (the admin, while
 * the admin switch is on). The state is only read.
 * @returns {Journey}
 */
export function journeyOf(s, { countsManual, now, timeZone = DEFAULT_TIME_ZONE }) {
  const { capMins, boost } = islandTable()
  const start = s.goalHistory?.[0]?.at ?? 0
  const today = dayKey(now, timeZone)
  const sessions = []
  for (const session of s.sessions) {
    if (!countable(session)) continue
    const day = dayKey(session.startTime, timeZone)
    if (fourDigitYear(day)) sessions.push({ session, day })
  }

  // Counted study, as events in time order, and per day the counted study that started after the start (for the boosts).
  const events = []
  const afterStartByDay = new Map()
  let countedSecs = 0
  for (const { session, day } of sessions) {
    const afterStart = session.startTime >= start
    const secs = countedOf(session, afterStart, countsManual, capMins * 60)
    if (secs <= 0) continue
    countedSecs += secs
    // A session from an older tidal.json may have no end: it then ends its counted time after its start.
    const end = Number.isFinite(session.endTime) ? session.endTime : session.startTime + secs * 1000
    events.push({ t: session.startTime, order: 0, secs, study: true, end })
    if (afterStart) afterStartByDay.set(day, (afterStartByDay.get(day) ?? 0) + secs)
  }

  // Boosts: a daily one at the end of its day, a weekly one at the end of its Sunday, neither later than now.
  const goalOn = goalOnDay(s, timeZone)
  const goalDaysInWeek = new Map()
  const boostsToday = { daily: false, weekly: false }
  let boostSecs = 0
  for (const day of [...afterStartByDay.keys()].sort()) {
    const goal = goalOn(day)
    if (goal < boost.minGoalMins || afterStartByDay.get(day) < goal * 60) continue
    const daily = goal * 60 / boost.dailyDivisor
    boostSecs += daily
    events.push({ t: Math.min(endOfDay(day, timeZone), now), order: 1, secs: daily, study: false })
    if (day === today) boostsToday.daily = true
    const monday = mondayOf(day)
    const goalDays = (goalDaysInWeek.get(monday) ?? 0) + 1
    goalDaysInWeek.set(monday, goalDays)
    if (goalDays === boost.weeklyDays) {
      const weekly = goal * 60 / boost.weeklyDivisor
      boostSecs += weekly
      events.push({ t: Math.min(endOfDay(shiftDay(monday, 6), timeZone), now), order: 2, secs: weekly, study: false })
      if (day === today) boostsToday.weekly = true
    }
  }

  return {
    start,
    day: today,
    countedSecs,
    boostSecs,
    ...withoutFraction(placement(countedSecs + boostSecs)),
    finished: finishedIslands(events),
    boostsToday,
    features: featureFigures(s, sessions, now, timeZone),
    seenAt: s.journeySeenAt ?? null,
  }
}

const withoutFraction = ({ fraction, ...rest }) => rest

/**
 * Walks the events in time order and says when each island was finished, with the counted study done while it was the one
 * being built (boosts move it on but are not study). A session that finishes an island is split there: its finish is that far
 * into the session (no later than its end), and the rest goes to the next island.
 */
function finishedIslands(events) {
  const unlockSecs = islandTable().islands.map((island) => island.unlockMins * 60)
  events.sort((a, b) => a.t - b.t || a.order - b.order)
  const finished = []
  let progress = 0, island = 0, studySecs = 0
  for (const event of events) {
    let left = event.secs
    while (island < unlockSecs.length - 1 && progress + left >= unlockSecs[island + 1]) {
      const need = unlockSecs[island + 1] - progress
      const at = event.study ? Math.min(event.end, event.t + need * 1000) : event.t
      finished.push({ island, at, studySecs: studySecs + (event.study ? need : 0) })
      progress += need
      left -= need
      island++
      studySecs = 0
    }
    progress += left
    if (event.study) studySecs += left
  }
  return finished
}

/** The numbers behind the living features: all study, whatever its source, at full length, as Stats counts it. */
function featureFigures(s, sessions, now, timeZone) {
  const goalSecs = s.settings.dailyGoalMins * 60
  const perDay = new Map(), perMonth = new Map(), perSubject = new Map()
  let totalSecs = 0, longestSecs = 0
  for (const { session, day } of sessions) {
    const secs = session.duration
    totalSecs += secs
    longestSecs = Math.max(longestSecs, secs)
    perDay.set(day, (perDay.get(day) ?? 0) + secs)
    perMonth.set(day.slice(0, 7), (perMonth.get(day.slice(0, 7)) ?? 0) + secs)
    perSubject.set(session.subjectId, (perSubject.get(session.subjectId) ?? 0) + secs)
  }
  const metDays = [...perDay].filter(([, secs]) => secs >= goalSecs).map(([day]) => day).sort()
  let bestStreak = 0, run = 0, previous = null
  for (const day of metDays) {
    run = previous !== null && shiftDay(previous, 1) === day ? run + 1 : 1
    bestStreak = Math.max(bestStreak, run)
    previous = day
  }
  return {
    totalHours: totalSecs / 3600,
    bestStreak,
    goalDays: metDays.length,
    weeksActive: new Set([mondayOf(dayKey(now, timeZone)), ...Array.from(perDay.keys(), (day) => mondayOf(day))]).size,
    subjectHours: [...perSubject.values()].filter((secs) => secs > 0).sort((a, b) => b - a).map((secs) => secs / 3600),
    longestSessionMins: longestSecs / 60,
    sessions: sessions.length,
    months20h: [...perMonth.values()].filter((secs) => secs >= 20 * 3600).length,
    examsPassed: (s.exams ?? []).filter((exam) => exam && !exam.deletedAt && Number.isFinite(exam.at) && exam.at < now).length,
  }
}
