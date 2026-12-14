/**
 * Every number the page shows, worked out from the state and the time `now`. Each session counts, all of it, on the day it
 * started (so one timed over midnight keeps its first day); weeks start on Monday; days are in the browser's time zone. These
 * rules are the server's preview rules (server/stats.mjs), with one addition: the running timer's seconds count too, as the
 * session they will become: on the day the timer started (timer.startedAt) and on the subject it runs on (see liveSession).
 */
import { addDays, dayKey, parseDayKey, weekStart } from './dates'
import type { Session, StudyState } from './types'

// The furthest a date can be from 1970, either way, in milliseconds.
const MAX_TIME = 8.64e15
const UNKNOWN_NAME = 'Deleted subject'
const UNKNOWN_COLOR = '#8e8e93'

/** A subject by id, a deleted one under its own name; an id the state does not know is "Deleted subject". */
export function subjectOf(study: StudyState, id: string): { name: string; color: string } {
  const subject = study.subjects.find((s) => s.id === id)
  return subject ? { name: subject.name, color: subject.color } : { name: UNKNOWN_NAME, color: UNKNOWN_COLOR }
}

/** Whether a session can be counted: its length is a number and its start a time a date can hold. */
const countable = (s: Session) => Number.isFinite(s.duration) && Number.isFinite(s.startTime) && Math.abs(s.startTime) <= MAX_TIME

const counted = (state: StudyState) => state.sessions.filter(countable)

/**
 * The running timer as the session it will become, or null when no timer is running (or it has no subject): it starts when the
 * timer started (an older server that does not say counts it from `now`) and lasts what the timer has counted. Every number that
 * adds the timer in goes through this, so they all put its seconds on the same day and subject.
 */
function liveSession(state: StudyState, now: number): { subjectId: string; startTime: number; secs: number } | null {
  const secs = liveSecs(state, now)
  const { subjectId, startedAt } = state.timer
  if (secs <= 0 || !subjectId) return null
  return { subjectId, startTime: startedAt ?? now, secs }
}

/** The seconds the running timer has counted, as of `now`. It counts on from when the reply arrived (state.receivedAt) unless paused. */
export function liveSecs(state: StudyState, now: number): number {
  const t = state.timer
  if (!t.active) return 0
  const since = t.paused || state.receivedAt === undefined ? 0 : Math.max(0, now - state.receivedAt)
  return Math.max(0, Math.floor((t.elapsedMs + since) / 1000))
}

/** The daily goal in seconds. */
export const goalSecs = (state: StudyState): number => state.settings.dailyGoalMins * 60

export interface DayTotal {
  total: number
  /** Seconds by subject id. */
  per: Map<string, number>
}

/** Each day that has study time (by day key), with the running timer added to the day it started. */
export function dayMap(state: StudyState, now: number): Map<string, DayTotal> {
  const days = new Map<string, DayTotal>()
  const add = (key: string, subjectId: string, secs: number) => {
    let day = days.get(key)
    if (!day) days.set(key, (day = { total: 0, per: new Map() }))
    day.total += secs
    day.per.set(subjectId, (day.per.get(subjectId) ?? 0) + secs)
  }
  for (const s of counted(state)) add(dayKey(s.startTime), s.subjectId, s.duration)
  const live = liveSession(state, now)
  if (live) add(dayKey(live.startTime), live.subjectId, live.secs)
  return days
}

/** Seconds studied today: the sessions that started today, and the running timer when it started today. */
export function todaySecs(state: StudyState, now: number): number {
  return dayMap(state, now).get(dayKey(now))?.total ?? 0
}

/**
 * How many days in a row, counting back from today, are at or over the goal. Today counts once its goal is met, so it is 0
 * until then, whatever came before.
 */
export function streak(state: StudyState, now: number): number {
  const days = dayMap(state, now)
  const goal = goalSecs(state)
  let count = 0
  // Every day of a streak has study time, so it is never longer than the days that have some: that ends the count for any goal.
  for (let day = parseDayKey(dayKey(now)); count < days.size && (days.get(dayKey(day))?.total ?? 0) >= goal; day = addDays(day, -1)) count++
  return count
}

/** The longest run of days in a row that met the goal. */
export function bestStreak(state: StudyState, now: number): number {
  const goal = goalSecs(state)
  const met = [...dayMap(state, now)].filter(([, d]) => d.total >= goal).map(([key]) => key).sort()
  let best = 0
  let run = 0
  let previous: string | null = null
  for (const key of met) {
    run = previous !== null && dayKey(addDays(parseDayKey(previous), 1)) === key ? run + 1 : 1
    best = Math.max(best, run)
    previous = key
  }
  return best
}

/** The seconds on each day from Monday (`weekStartMs`) to Sunday, their total, and how many of the days met the goal. */
export function week(state: StudyState, weekStartMs: number, now: number): { days: number[]; total: number; goalDays: number } {
  const map = dayMap(state, now)
  const goal = goalSecs(state)
  const days = Array.from({ length: 7 }, (_, i) => map.get(dayKey(addDays(weekStartMs, i)))?.total ?? 0)
  return { days, total: days.reduce((sum, secs) => sum + secs, 0), goalDays: days.filter((secs) => secs >= goal).length }
}

/** The Mondays of the weeks that have a session. */
const sessionWeeks = (state: StudyState): Set<number> => new Set(counted(state).map((s) => weekStart(s.startTime)))

/** How many weeks have study time, this week counted even when it has none. */
export function weeksActive(state: StudyState, now: number): number {
  return new Set([weekStart(now), ...sessionWeeks(state)]).size
}

/** Every week from the newest (this one, or a later one that has a session) back to the first session's, newest first, with no gaps. */
export function allWeeks(state: StudyState, now: number): number[] {
  const starts = [weekStart(now), ...sessionWeeks(state)]
  const oldest = Math.min(...starts)
  const weeks: number[] = []
  for (let w = Math.max(...starts); w >= oldest; w = addDays(w, -7)) weeks.push(w)
  return weeks
}

/** Seconds studied in all, the running timer included. */
export function totalSecs(state: StudyState, now: number): number {
  return counted(state).reduce((sum, s) => sum + s.duration, 0) + (liveSession(state, now)?.secs ?? 0)
}

/** The longest single session in seconds, the running timer counted as one. */
export function longestSession(state: StudyState, now: number): number {
  return Math.max(0, liveSession(state, now)?.secs ?? 0, ...counted(state).map((s) => s.duration))
}

/** How many days have study time. */
export function daysStudied(state: StudyState, now: number): number {
  return [...dayMap(state, now).values()].filter((d) => d.total > 0).length
}

export interface SubjectTotal {
  subjectId: string
  name: string
  color: string
  secs: number
  /** The subject has been deleted (or is unknown): its sessions are still counted, under its own name if it is known. */
  deleted: boolean
}

/**
 * What each subject was studied for by the sessions that started from `fromMs` up to (not including) `toMs`, longest first.
 * The running timer counts for its subject when it started in that range. Subjects with no time are left out. A deleted
 * subject keeps its name and colour; an id the state does not know is called "Deleted subject".
 */
export function subjectTotals(state: StudyState, fromMs: number, toMs: number, now: number): SubjectTotal[] {
  const totals = new Map<string, number>()
  const add = (id: string, secs: number) => totals.set(id, (totals.get(id) ?? 0) + secs)
  for (const s of counted(state)) if (s.startTime >= fromMs && s.startTime < toMs) add(s.subjectId, s.duration)
  const live = liveSession(state, now)
  if (live && live.startTime >= fromMs && live.startTime < toMs) add(live.subjectId, live.secs)
  return [...totals]
    .filter(([, secs]) => secs > 0)
    .map(([subjectId, secs]): SubjectTotal => {
      const subject = state.subjects.find((x) => x.id === subjectId)
      return {
        subjectId, secs,
        name: subject?.name ?? UNKNOWN_NAME,
        color: subject?.color ?? UNKNOWN_COLOR,
        deleted: !subject || Boolean(subject.deletedAt),
      }
    })
    .sort((a, b) => b.secs - a.secs)
}

/** Seconds studied on each weekday in all, Monday first. */
export function byWeekday(state: StudyState, now: number): number[] {
  const totals = new Array<number>(7).fill(0)
  for (const [key, day] of dayMap(state, now)) totals[(new Date(parseDayKey(key)).getDay() + 6) % 7] += day.total
  return totals
}

/** The days with study time in the month starting at `monthStartMs`, the seconds in all, and the average on those days. */
export function month(state: StudyState, monthStartMs: number, now: number): { days: number; total: number; average: number } {
  const first = new Date(monthStartMs)
  let days = 0
  let total = 0
  for (const [key, day] of dayMap(state, now)) {
    const date = new Date(parseDayKey(key))
    if (day.total > 0 && date.getFullYear() === first.getFullYear() && date.getMonth() === first.getMonth()) {
      days++
      total += day.total
    }
  }
  return { days, total, average: days ? total / days : 0 }
}
