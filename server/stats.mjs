/**
 * The numbers on Tidal's public front page, worked out from one account's state (State in study.mjs): what was studied today,
 * this week and in all, and the streak. Each session counts, all of it, on the day it started; weeks start on Monday, and a
 * streak counts back from today while each day meets the goal. Only numbers come out, never a subject, exam, session or timer.
 *
 * A day is a calendar day in the server's time zone (TIDAL_TIME_ZONE), written YYYY-MM-DD. Days around a clock change last 23
 * or 25 hours, so a step from one day to another is made on the calendar (shiftDay), never by adding or taking away 24 hours.
 */

/**
 * @typedef {object} Preview  what a visitor who isn't signed in is told
 * @property {number} totalSecs    seconds studied in all
 * @property {number} todaySecs    seconds studied today
 * @property {number} goalSecs     the daily goal, in seconds
 * @property {{ start: string, days: number[], goalDays: number }} week
 *   this week: its Monday (YYYY-MM-DD), the seconds studied on each day from Monday to Sunday, and how many of those days
 *   are at or over the goal
 * @property {number} streakDays   how many days in a row, counting back from today, are at or over the goal; 0 when today isn't yet
 * @property {number} weeksActive  how many weeks (Monday to Sunday) have a session, this week counted even when it has none
 */

// Making a formatter is slow and every session needs a day, so each time zone's is kept.
const formatters = new Map()
// The furthest a date can be from 1970, either way, in milliseconds.
const MAX_TIME = 8.64e15

// Whether a session can be counted: it is an object, its length is a number and its start a time a date can hold. Tidal only
// ever saves such sessions, but one in an older tidal.json might not be, and the preview must not fail, or turn its sums into
// text, for it.
export const countable = (session) => typeof session === 'object' && session !== null
  && Number.isFinite(session.duration) && Number.isFinite(session.startTime) && Math.abs(session.startTime) <= MAX_TIME
// Whether a day's year has four digits, 1000 to 9999. The steps from day to day read a day back as a date, which can't be
// done for a day written with a year of any other length.
export const fourDigitYear = (key) => /^[1-9]\d{3}-/.test(key)

/** The calendar day that `ms` (milliseconds since 1970) falls on in `timeZone`, as YYYY-MM-DD. */
export function dayKey(ms, timeZone) {
  let format = formatters.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatters.set(timeZone, format)
  }
  return format.format(ms)
}

const dateOf = (key) => new Date(`${key}T00:00:00Z`)

/** The day `n` days after `key` on the calendar, or before it when `n` is negative. */
export function shiftDay(key, n) {
  const date = dateOf(key)
  date.setUTCDate(date.getUTCDate() + n)
  return date.toISOString().slice(0, 10)
}

/** The Monday of the week that `key` is in. */
export function mondayOf(key) {
  const sinceMonday = (dateOf(key).getUTCDay() + 6) % 7   // getUTCDay() counts Sunday as 0
  return shiftDay(key, -sinceMonday)
}

/**
 * The preview of a state at time `now`. A timer that is running is not counted; its time counts once it stops and becomes a
 * session. A session that is not an object, whose start or length is not a number, or whose day falls outside the years
 * 1000 to 9999 is left out (see countable and fourDigitYear). The state is only read.
 * @param {object} s  the state (State in study.mjs)
 * @param {number} now  milliseconds since 1970
 * @param {string} timeZone
 * @returns {Preview}
 */
export function previewSummary(s, now, timeZone) {
  const goalSecs = s.settings.dailyGoalMins * 60
  // The seconds studied on each day that has a session, by day.
  const perDay = new Map()
  let totalSecs = 0
  for (const session of s.sessions) {
    if (!countable(session)) continue
    const day = dayKey(session.startTime, timeZone)
    if (!fourDigitYear(day)) continue
    perDay.set(day, (perDay.get(day) ?? 0) + session.duration)
    totalSecs += session.duration
  }

  const today = dayKey(now, timeZone)
  const monday = mondayOf(today)
  const days = Array.from({ length: 7 }, (_, i) => perDay.get(shiftDay(monday, i)) ?? 0)
  const weeks = new Set([monday, ...Array.from(perDay.keys(), (day) => mondayOf(day))])

  // Every day of a streak has a session, so a streak is never longer than the days that have one. That makes the count end
  // whatever the goal, even a goal of 0 (which the settings never allow) that every day would meet.
  let streakDays = 0
  for (let day = today; streakDays < perDay.size && (perDay.get(day) ?? 0) >= goalSecs; day = shiftDay(day, -1)) {
    streakDays++
  }

  return {
    totalSecs,
    todaySecs: perDay.get(today) ?? 0,
    goalSecs,
    week: { start: monday, days, goalDays: days.filter((secs) => secs >= goalSecs).length },
    streakDays,
    weeksActive: weeks.size,
  }
}
