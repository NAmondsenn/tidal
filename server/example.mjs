/**
 * The example a visitor who isn't signed in is shown: a made-up account on Candy Isle, with a few weeks of study behind it.
 * It is built as a real state (study.mjs) with real sessions and run through the same journeyOf and previewSummary as any
 * account, so every figure agrees with the others. Nothing in it is the admin's, and nothing reads the admin's account.
 *
 * It is worked out from `now` alone, with no random numbers: the same day always gives the same example. The made-up account:
 * - a daily goal of two hours, and a journey that began ten weeks ago;
 * - the streak: the last eight days (today included) met the goal, the day before did not;
 * - today: two and a half hours;
 * - goal days a little over the goal (2 to 16 minutes), and a run of twelve days in a row at the goal seven weeks back, so the best streak is 12;
 * - one goal day a week in the other weeks, and shorter study on most other days;
 * - four subjects (a size each for the lollipops), and two exams passed.
 * The shorter days are then adjusted, to the second, so the journey lands on exactly 30 of Candy Isle's 40 upgrades, with
 * 20 minutes toward the 31st. (Which weeks hold five goal days, and so a weekly boost, depends on the weekday, so the
 * adjustment is worked out afresh for each day.)
 *
 * Today's session has always ended by `now`: it starts at midday, or earlier so that it ends by now, and never before midnight.
 * In the small hours, before there has been time for all of it, it runs from midnight to the last whole minute, so today is not
 * yet a goal day (and the streak is 0, as it would be for anyone). From then until midnight the example stays the same.
 */
import { emptyState } from './study.mjs'
import { dayKey, mondayOf, shiftDay, previewSummary } from './stats.mjs'
import { islandTable, journeyOf, startOfDay } from './journey.mjs'

const MIN = 60 * 1000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// Candy Isle, and how far up it the example is.
const ISLAND = 4
const UPGRADES = 30
// Progress past the last upgrade, toward the next one.
const EXTRA_MINS = 20
const WEEKS = 10
const GOAL_MINS = 120
// The streak (today included) and today's study.
const STREAK_DAYS = 8
const TODAY_MINS = 150
// The twelve-day run: from the Monday this many weeks back, through the Friday of the week after.
const RUN_WEEKS_BACK = 7
const RUN_DAYS = 12
// Which subject (0 to 3) each study day goes to, in turn: the first gets the most hours and the last the fewest.
const SUBJECT_ORDER = [0, 1, 0, 2, 0, 1, 3, 0, 2, 1]
// Weekdays (0 is Monday) of the other weeks: a goal day on Thursday, a rest day on Saturday, shorter study on the rest.
const GOAL_WEEKDAY = 3
const REST_WEEKDAY = 5

/**
 * A moment on the calendar day `key` in `timeZone`, near midday where the zone allows: a day is a calendar day there, so a
 * session must start on it.
 */
function middayOf(key, timeZone) {
  let ms = Date.parse(`${key}T12:00:00Z`)
  for (let i = 0; i < 30 && dayKey(ms, timeZone) !== key; i++) ms += dayKey(ms, timeZone) > key ? -HOUR : HOUR
  return ms
}

/**
 * The made-up state (see the top of this file) at time `now`, with its short days still at their starting lengths, and whether
 * today's session has all of its length (`fixed`: the example is then the same for the rest of the day).
 */
function exampleState(now, timeZone) {
  const today = dayKey(now, timeZone)
  const monday = mondayOf(today)
  const first = shiftDay(monday, -7 * (WEEKS - 1))
  const runStart = shiftDay(monday, -7 * RUN_WEEKS_BACK)
  const runEnd = shiftDay(runStart, RUN_DAYS - 1)

  const s = emptyState(middayOf(first, timeZone) - HOUR)
  s.settings.dailyGoalMins = GOAL_MINS

  // One session a day. A goal day is a little over the goal, a short day well under it (kind: 'short'), a rest day has none.
  let n = 0
  let fixed = true
  for (let day = first; day <= today; day = shiftDay(day, 1), n++) {
    const back = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY)
    const weekday = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${mondayOf(day)}T00:00:00Z`)) / DAY)
    let kind
    if (back < STREAK_DAYS || (day >= runStart && day <= runEnd)) kind = 'goal'
    else if (back === STREAK_DAYS || weekday === REST_WEEKDAY) kind = 'rest'
    else kind = weekday === GOAL_WEEKDAY ? 'goal' : 'short'
    if (kind === 'rest') continue
    let mins = day === today ? TODAY_MINS : kind === 'goal' ? GOAL_MINS + 2 + (n * 7) % 15 : 20 + (n * 11) % 30
    let startTime = middayOf(day, timeZone)
    if (day === today) {
      // Today's session has ended by now: from midnight to the last whole minute while the day is shorter than the session.
      const midnight = startOfDay(today, timeZone)
      const sofar = Math.floor((now - midnight) / MIN)
      if (sofar < mins) {
        fixed = false
        mins = sofar
        startTime = midnight
      } else {
        startTime = Math.min(startTime, now - mins * MIN)
      }
      if (mins === 0) continue
    }
    s.sessions.push({
      id: `example-${day}`, subjectId: `subject-${SUBJECT_ORDER[n % SUBJECT_ORDER.length]}`, kind,
      startTime, endTime: startTime + mins * MIN, duration: mins * 60, source: null, detail: null,
    })
  }

  // Two exams, a few weeks back, which the journey's figures count as passed.
  s.exams = [14, 38].map((back) => ({ id: `example-exam-${back}`, at: middayOf(shiftDay(today, -back), timeZone), deletedAt: null }))
  return { s, fixed }
}

/**
 * The example's `{ preview, journey }`, the same shapes GET /api/preview sends, and `fixed`: whether it stays the same for the
 * rest of today (until then, today's session grows by the minute). The journey is Candy Isle with 30 of 40 upgrades done. The
 * short days are adjusted so that is exact whatever the weekday and time, which moves the boosts about.
 * @param {number} now  milliseconds since 1970
 * @param {string} timeZone
 */
export function examplePreview(now, timeZone) {
  const { s, fixed } = exampleState(now, timeZone)
  const island = islandTable().islands[ISLAND]
  const targetSecs = (island.unlockMins + UPGRADES * island.upgradeMins + EXTRA_MINS) * 60
  const progress = () => {
    const j = journeyOf(s, { countsManual: false, now, timeZone })
    return j.countedSecs + j.boostSecs
  }

  // Share what is missing (or over) among the short days. They stay under the goal, so no boost is gained or lost by it.
  const short = s.sessions.filter((session) => session.kind === 'short')
  const missing = targetSecs - progress()
  const each = Math.floor(missing / short.length)
  const spare = missing - each * short.length
  short.forEach((session, i) => {
    session.duration += each + (i < spare ? 1 : 0)
    session.endTime = session.startTime + session.duration * 1000
    if (session.duration <= 0 || session.duration >= GOAL_MINS * 60) throw new Error('The example\'s short days no longer fit under the goal.')
  })
  for (const session of s.sessions) delete session.kind

  const { seenAt, ...journey } = journeyOf(s, { countsManual: false, now, timeZone })
  return { preview: previewSummary(s, now, timeZone), journey, fixed }
}
