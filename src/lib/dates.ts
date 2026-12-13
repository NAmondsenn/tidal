/**
 * Days, weeks and the words for them, in the browser's time zone with UK formats. A day is a calendar day, so a step from one
 * day to another goes through the calendar (addDays), never by adding 24 hours: the days the clocks change last 23 or 25.
 */
import type { Exam } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

/** The calendar day `ms` falls on, as YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Local midnight at the start of a day written YYYY-MM-DD. */
export function parseDayKey(key: string): number {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** The same time of day `n` calendar days later (earlier when n is negative). */
export function addDays(ms: number, n: number): number {
  const d = new Date(ms)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

/** Midnight at the start of the Monday of the week `ms` is in. */
export function weekStart(ms: number): number {
  const d = new Date(ms)
  const sinceMonday = (d.getDay() + 6) % 7 // getDay() counts Sunday as 0
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - sinceMonday)
  return d.getTime()
}

/** Midnight at the start of the first of the month `ms` is in. */
export function monthStart(ms: number): number {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

/* ---------- Lengths of time ---------- */

/** 05:09, or 1:05:09 from an hour on. */
export function fmtClock(secs: number): string {
  const s = Math.max(0, Math.floor(secs))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`
}

/** 1h 5m, 2h, 45m, 30s (under a minute) or 0m. */
export function fmtShort(secs: number): string {
  const s = Math.max(0, Math.floor(secs))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`
  if (m > 0) return `${m}m`
  return s > 0 ? `${s}s` : '0m'
}

/** 2 hr 15 min, 2 hr or 45 min. */
export function fmtGoal(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h && m) return `${h} hr ${m} min`
  return h ? `${h} hr` : `${m} min`
}

/* ---------- Dates ---------- */

const parts = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', options)
  return (ms: number): Record<string, string> => {
    const found = Object.fromEntries(format.formatToParts(ms).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]))
    // Short months are three letters everywhere: Intl writes September as "Sept".
    if (options.month === 'short') found.month = found.month.slice(0, 3)
    return found
  }
}
const longDateParts = parts({ weekday: 'long', day: 'numeric', month: 'long' })
const shortDateParts = parts({ day: 'numeric', month: 'short' })
const monthParts = parts({ month: 'long', year: 'numeric' })
const whenParts = parts({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The local time a date (YYYY-MM-DD) and a time (HH:MM) name, or null when they name none (a day that is not, a time the clocks skip). */
export function localTime(date: string, time: string): number | null {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  if (![y, mo, d, h, mi].every(Number.isInteger)) return null
  const when = new Date(y, mo - 1, d, h, mi)
  const same = when.getFullYear() === y && when.getMonth() === mo - 1 && when.getDate() === d && when.getHours() === h && when.getMinutes() === mi
  return same ? when.getTime() : null
}

/** Sunday 13 December */
export function fmtLongDate(ms: number): string {
  const p = longDateParts(ms)
  return `${p.weekday} ${p.day} ${p.month}`
}

/** 13 Dec */
export function fmtShortDate(ms: number): string {
  const p = shortDateParts(ms)
  return `${p.day} ${p.month}`
}

/** December 2026 */
export function fmtMonth(ms: number): string {
  const p = monthParts(ms)
  return `${p.month} ${p.year}`
}

/** Sun 13 Dec, 14:00 */
export function fmtWhen(ms: number): string {
  const p = whenParts(ms)
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`
}

/** 7–13 Dec, or 30 Nov – 6 Dec; the year is added (7–13 Dec 2025) when the week ends in a year other than `now`'s. */
export function fmtWeekRange(weekStartMs: number, now: number): string {
  const first = new Date(weekStartMs)
  const last = new Date(addDays(weekStartMs, 6))
  const a = shortDateParts(weekStartMs)
  const b = shortDateParts(last.getTime())
  const range = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()
    ? `${a.day}–${b.day} ${b.month}`
    : `${a.day} ${a.month} – ${b.day} ${b.month}`
  return last.getFullYear() === new Date(now).getFullYear() ? range : `${range} ${last.getFullYear()}`
}

/* ---------- Exams ---------- */

/** When an exam is over: after its length (two hours when it has none), and coursework the moment it is due. */
export const examEnd = (exam: Pick<Exam, 'kind' | 'at' | 'durationMin'>): number =>
  exam.at + (exam.kind === 'coursework' ? 0 : (exam.durationMin ?? 120) * 60_000)

/** How long to an exam, in words, and whether it is close enough to stand out (today, tomorrow or on now). */
export function countdown(exam: Pick<Exam, 'kind' | 'at' | 'durationMin'>, now: number): { text: string; soon: boolean } {
  if (now >= examEnd(exam)) return { text: 'Past', soon: false }
  if (now >= exam.at) return { text: 'Now', soon: true }
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const days = Math.round((midnight(exam.at) - midnight(now)) / 86_400_000) // rounded, as a day can be 23 or 25 hours
  if (days >= 2) return { text: `in ${days} days`, soon: false }
  if (days === 1) return { text: 'Tomorrow', soon: true }
  const mins = Math.max(1, Math.round((exam.at - now) / 60_000))
  return { text: mins >= 60 ? `in ${Math.round(mins / 60)} h` : `in ${mins} min`, soon: true }
}
