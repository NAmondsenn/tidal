import { describe, expect, test } from 'vitest'
import {
  addDays, countdown, dayKey, fmtClock, fmtGoal, fmtLongDate, fmtMonth, fmtShort, fmtShortDate, fmtWeekRange, fmtWhen,
  localTime, parseDayKey, weekStart,
} from './dates'
import type { Exam } from './types'

// The test script fixes TZ=Europe/London, so these are local times there. Months count from 0 in Date.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()

test('the tests run in London time', () => {
  expect(new Date(2026, 5, 1, 12).getTimezoneOffset()).toBe(-60)
  expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).toBe(0)
})

describe('day keys', () => {
  test('dayKey is the local calendar day as YYYY-MM-DD', () => {
    expect(dayKey(at(2026, 12, 13, 14))).toBe('2026-12-13')
    expect(dayKey(at(2026, 1, 5, 0, 0))).toBe('2026-01-05')
    expect(dayKey(at(2026, 1, 5, 23, 59))).toBe('2026-01-05')
  })

  test('dayKey of 00:30 on the day the clocks go forward (29 March 2026)', () => {
    expect(dayKey(Date.UTC(2026, 2, 29, 0, 30))).toBe('2026-03-29')
    expect(dayKey(Date.UTC(2026, 2, 28, 23, 59))).toBe('2026-03-28')
    expect(dayKey(Date.UTC(2026, 2, 29, 23, 30))).toBe('2026-03-30')
  })

  test('dayKey of 00:30 on the day the clocks go back (25 October 2026)', () => {
    // 00:30 BST is 23:30 UTC on the 24th.
    expect(dayKey(Date.UTC(2026, 9, 24, 23, 30))).toBe('2026-10-25')
    expect(dayKey(Date.UTC(2026, 9, 24, 22, 59))).toBe('2026-10-24')
    expect(dayKey(Date.UTC(2026, 9, 25, 23, 30))).toBe('2026-10-25')
  })

  test('parseDayKey is local midnight and undoes dayKey', () => {
    expect(parseDayKey('2026-12-13')).toBe(at(2026, 12, 13))
    expect(dayKey(parseDayKey('2026-03-29'))).toBe('2026-03-29')
    expect(dayKey(parseDayKey('2026-10-25'))).toBe('2026-10-25')
  })

  test('addDays moves on the calendar, so a clock-change day is 23 or 25 hours', () => {
    expect(addDays(at(2026, 3, 28), 1)).toBe(at(2026, 3, 29))
    expect(addDays(at(2026, 3, 29), 1)).toBe(at(2026, 3, 30))
    expect(addDays(at(2026, 3, 29), 1) - at(2026, 3, 29)).toBe(23 * 3600_000)
    expect(addDays(at(2026, 10, 25), 1) - at(2026, 10, 25)).toBe(25 * 3600_000)
    expect(addDays(at(2026, 3, 30), -1)).toBe(at(2026, 3, 29))
    expect(addDays(at(2026, 12, 31), 1)).toBe(at(2027, 1, 1))
    expect(addDays(at(2026, 12, 13, 14, 30), 7)).toBe(at(2026, 12, 20, 14, 30))
  })
})

describe('weekStart', () => {
  test('is Monday 00:00 local', () => {
    expect(weekStart(at(2026, 12, 13, 14))).toBe(at(2026, 12, 7)) // Sunday
    expect(weekStart(at(2026, 12, 7))).toBe(at(2026, 12, 7)) // Monday 00:00
    expect(weekStart(at(2026, 12, 7, 0, 1))).toBe(at(2026, 12, 7))
    expect(weekStart(at(2026, 12, 9, 12))).toBe(at(2026, 12, 7)) // Wednesday
    expect(weekStart(at(2026, 12, 6, 23, 59))).toBe(at(2026, 11, 30)) // Sunday night
  })

  test('works across both clock changes', () => {
    expect(weekStart(Date.UTC(2026, 2, 29, 0, 30))).toBe(at(2026, 3, 23)) // the Sunday the clocks go forward
    expect(weekStart(at(2026, 3, 30, 0, 10))).toBe(at(2026, 3, 30))
    expect(weekStart(Date.UTC(2026, 9, 24, 23, 30))).toBe(at(2026, 10, 19)) // 00:30 BST on Sunday 25 October
    expect(weekStart(at(2026, 10, 26, 8))).toBe(at(2026, 10, 26))
  })
})

describe('clock and duration formats', () => {
  test('fmtClock', () => {
    expect(fmtClock(0)).toBe('00:00')
    expect(fmtClock(65)).toBe('01:05')
    expect(fmtClock(3599)).toBe('59:59')
    expect(fmtClock(3600)).toBe('1:00:00')
    expect(fmtClock(3725)).toBe('1:02:05')
    expect(fmtClock(36000 + 61)).toBe('10:01:01')
    expect(fmtClock(61.9)).toBe('01:01')
    expect(fmtClock(-5)).toBe('00:00')
  })

  test('fmtShort', () => {
    expect(fmtShort(0)).toBe('0m')
    expect(fmtShort(30)).toBe('30s')
    expect(fmtShort(2700)).toBe('45m')
    expect(fmtShort(7200)).toBe('2h')
    expect(fmtShort(3900)).toBe('1h 5m')
    expect(fmtShort(59)).toBe('59s')
    expect(fmtShort(60)).toBe('1m')
    expect(fmtShort(3599)).toBe('59m')
    expect(fmtShort(-20)).toBe('0m')
    expect(fmtShort(30.9)).toBe('30s')
  })

  test('fmtGoal', () => {
    expect(fmtGoal(135)).toBe('2 hr 15 min')
    expect(fmtGoal(120)).toBe('2 hr')
    expect(fmtGoal(45)).toBe('45 min')
  })
})

describe('date formats', () => {
  test('fmtLongDate', () => {
    expect(fmtLongDate(at(2026, 12, 13, 9))).toBe('Sunday 13 December')
    expect(fmtLongDate(at(2026, 3, 2))).toBe('Monday 2 March')
  })

  test('fmtShortDate', () => {
    expect(fmtShortDate(at(2026, 12, 13, 9))).toBe('13 Dec')
    expect(fmtShortDate(at(2026, 1, 2))).toBe('2 Jan')
  })

  test('short months are three letters, September included', () => {
    expect(fmtShortDate(at(2026, 9, 3))).toBe('3 Sep')
    expect(fmtWhen(at(2026, 9, 3, 8, 15))).toBe('Thu 3 Sep, 08:15')
    expect(fmtWeekRange(at(2026, 9, 7), at(2026, 9, 10))).toBe('7–13 Sep')
    expect(fmtWeekRange(at(2026, 8, 31), at(2026, 9, 10))).toBe('31 Aug – 6 Sep')
    expect(fmtWeekRange(at(2026, 9, 28), at(2026, 9, 29))).toBe('28 Sep – 4 Oct')
    expect(fmtMonth(at(2026, 9, 1))).toBe('September 2026')
    const shorts = Array.from({ length: 12 }, (_, m) => fmtShortDate(at(2026, m + 1, 1)))
    expect(shorts).toEqual(['1 Jan', '1 Feb', '1 Mar', '1 Apr', '1 May', '1 Jun', '1 Jul', '1 Aug', '1 Sep', '1 Oct', '1 Nov', '1 Dec'])
  })

  test('fmtMonth', () => {
    expect(fmtMonth(at(2026, 12, 1))).toBe('December 2026')
    expect(fmtMonth(at(2027, 1, 20))).toBe('January 2027')
  })

  test('fmtWhen', () => {
    expect(fmtWhen(at(2026, 12, 13, 14))).toBe('Sun 13 Dec, 14:00')
    expect(fmtWhen(at(2026, 12, 14, 9, 5))).toBe('Mon 14 Dec, 09:05')
    expect(fmtWhen(at(2026, 12, 14, 0, 0))).toBe('Mon 14 Dec, 00:00')
  })

  test('fmtWeekRange: same month, two months, and the year when it is not this year', () => {
    const now = at(2026, 12, 13, 10)
    expect(fmtWeekRange(at(2026, 12, 7), now)).toBe('7–13 Dec')
    expect(fmtWeekRange(at(2026, 11, 30), now)).toBe('30 Nov – 6 Dec')
    expect(fmtWeekRange(at(2025, 12, 8), now)).toBe('8–14 Dec 2025')
    expect(fmtWeekRange(at(2025, 11, 24), now)).toBe('24–30 Nov 2025')
    expect(fmtWeekRange(at(2025, 12, 1), now)).toBe('1–7 Dec 2025')
    expect(fmtWeekRange(at(2025, 6, 30), now)).toBe('30 Jun – 6 Jul 2025')
  })

  test('fmtWeekRange: the year is the year the week ends in', () => {
    // Monday 29 December 2025 to Sunday 4 January 2026.
    expect(fmtWeekRange(at(2025, 12, 29), at(2026, 1, 10))).toBe('29 Dec – 4 Jan')
    expect(fmtWeekRange(at(2025, 12, 29), at(2025, 12, 30))).toBe('29 Dec – 4 Jan 2026')
  })
})

describe('countdown', () => {
  const now = at(2026, 12, 13, 10, 0)
  const exam = (over: Partial<Exam>): Exam => ({
    id: 'e', kind: 'exam', name: 'Maths', at: now, subjectId: null, location: '', durationMin: null, notes: '', ...over,
  })

  test('Past: an exam whose end has gone (default length 2 hours)', () => {
    expect(countdown(exam({ at: at(2026, 12, 13, 7, 59) }), now)).toEqual({ text: 'Past', soon: false })
    expect(countdown(exam({ at: at(2026, 12, 13, 8, 0) }), now)).toEqual({ text: 'Past', soon: false })
  })

  test('Past: coursework ends the moment it is due', () => {
    expect(countdown(exam({ kind: 'coursework', at: now }), now)).toEqual({ text: 'Past', soon: false })
  })

  test('Now: started but not finished', () => {
    expect(countdown(exam({ at: at(2026, 12, 13, 9, 0), durationMin: 90 }), now)).toEqual({ text: 'Now', soon: true })
    expect(countdown(exam({ at: now }), now)).toEqual({ text: 'Now', soon: true })
  })

  test('in N days from two days on', () => {
    expect(countdown(exam({ at: at(2026, 12, 15, 9) }), now)).toEqual({ text: 'in 2 days', soon: false })
    expect(countdown(exam({ at: at(2026, 12, 25, 0, 5) }), now)).toEqual({ text: 'in 12 days', soon: false })
  })

  test('in N days counts calendar days across a clock change', () => {
    const before = at(2026, 3, 27, 22)
    expect(countdown(exam({ at: at(2026, 3, 30, 9) }), before)).toEqual({ text: 'in 3 days', soon: false })
    const late = at(2026, 10, 23, 23, 30)
    expect(countdown(exam({ at: at(2026, 10, 26, 0, 30) }), late)).toEqual({ text: 'in 3 days', soon: false })
  })

  test('Tomorrow is the next calendar day, however near', () => {
    expect(countdown(exam({ at: at(2026, 12, 14, 9) }), now)).toEqual({ text: 'Tomorrow', soon: true })
    expect(countdown(exam({ at: at(2026, 12, 14, 0, 5) }), at(2026, 12, 13, 23, 50))).toEqual({ text: 'Tomorrow', soon: true })
  })

  test('in N h and in N min later today, never under 1 min', () => {
    expect(countdown(exam({ at: at(2026, 12, 13, 14, 0) }), now)).toEqual({ text: 'in 4 h', soon: true })
    expect(countdown(exam({ at: at(2026, 12, 13, 11, 30) }), now)).toEqual({ text: 'in 2 h', soon: true }) // 90 min rounds to 2 h
    expect(countdown(exam({ at: at(2026, 12, 13, 10, 45) }), now)).toEqual({ text: 'in 45 min', soon: true })
    expect(countdown(exam({ at: now + 20_000 }), now)).toEqual({ text: 'in 1 min', soon: true })
  })
})

test('localTime is the local time a date and a time name, or null when they name none', () => {
  expect(localTime('2026-12-13', '14:05')).toBe(at(2026, 12, 13, 14, 5))
  expect(localTime('2026-02-30', '09:00')).toBeNull() // no such day
  expect(localTime('2026-03-29', '01:30')).toBeNull() // the clocks skip it in London
  expect(localTime('', '09:00')).toBeNull()
})
