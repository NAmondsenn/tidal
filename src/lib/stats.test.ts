import { describe, expect, test } from 'vitest'
import {
  allWeeks, bestStreak, byWeekday, dayMap, daysStudied, goalSecs, liveSecs, longestSession, month, streak, subjectTotals,
  todaySecs, totalSecs, week, weeksActive,
} from './stats'
import { dayKey, weekStart } from './dates'
import type { Session, StudyState, Timer } from './types'
// The server's own preview numbers: the page's must agree with them for the same data. (Plain JS, so it has no types.)
// @ts-expect-error the server is not typed
import { previewSummary } from '../../server/stats.mjs'
import { NEW_JOURNEY } from './journeyFixture'

// Sunday 13 December 2026, 12:00 London time (the test script fixes TZ=Europe/London). Its week is 7-13 December.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const NOW = at(2026, 12, 13, 12)
const HOUR = 3600
const GOAL = 7200 // two hours, the default goal

const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }

let n = 0
function session(subjectId: string, startTime: number, duration: number, over: Partial<Session> = {}): Session {
  return { id: `s${++n}`, subjectId, startTime, endTime: startTime + duration * 1000, duration, source: null, detail: null, ...over }
}

function make(sessions: Session[], timer: Partial<Timer> = {}, goalMins = 120): StudyState {
  return {
    rev: 1,
    journey: NEW_JOURNEY,
    subjects: [
      { id: 'maths', name: 'Maths', color: '#4ea3ff' },
      { id: 'hist', name: 'History', color: '#ff9f0a' },
      { id: 'gone', name: 'Latin', color: '#bf5af2', deletedAt: at(2026, 11, 1) },
    ],
    exams: [],
    sessions,
    timer: { ...idle, ...timer },
    settings: { dailyGoalMins: goalMins, appearance: 'auto', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 },
  }
}

// The fixture week: Mon 2h maths, Tue 1h history, Wed 23:30 to Thu 00:30 timed maths (counts on Wednesday), Sat 30 min of
// the deleted subject; nothing Thu, Fri or Sun. Plus Tuesday 24 November, 45 min of maths, in an earlier week.
const fixture = () => make([
  session('maths', at(2026, 11, 24, 10), 45 * 60),
  session('maths', at(2026, 12, 7, 9), 2 * HOUR),
  session('hist', at(2026, 12, 8, 10), HOUR),
  session('maths', at(2026, 12, 9, 23, 30), HOUR, { source: 'notes', detail: 'Chapter 4' }),
  session('gone', at(2026, 12, 12, 15), 30 * 60, { source: 'manual' }),
])

const MON = at(2026, 12, 7)

describe('the live timer', () => {
  test('liveSecs is 0 with no timer', () => {
    expect(liveSecs(fixture(), NOW)).toBe(0)
  })

  test('a running timer counts on from when its reply arrived', () => {
    const s = { ...make([], { active: true, subjectId: 'maths', elapsedMs: 90_000 }), receivedAt: NOW - 30_000 }
    expect(liveSecs(s, NOW)).toBe(120)
  })

  test('without receivedAt the elapsed time is taken as of now', () => {
    expect(liveSecs(make([], { active: true, subjectId: 'maths', elapsedMs: 90_500 }), NOW)).toBe(90)
  })

  test('a paused timer keeps its elapsed time and does not count on', () => {
    const s = { ...make([], { active: true, paused: true, subjectId: 'maths', elapsedMs: 90_000 }), receivedAt: NOW - 30_000 }
    expect(liveSecs(s, NOW)).toBe(90)
  })
})

describe('a running timer counts on the day it started', () => {
  // Started 23:30 yesterday and still running at 00:30 today: an hour, all on yesterday.
  const now = at(2026, 12, 14, 0, 30)
  const started = at(2026, 12, 13, 23, 30)
  const running = (sessions: Session[] = []) => ({
    ...make(sessions, { active: true, subjectId: 'maths', startedAt: started, elapsedMs: HOUR * 1000 }),
    receivedAt: now,
  })
  const saved = (sessions: Session[] = []) => make([...sessions, session('maths', started, HOUR)])

  test('its seconds go on yesterday, and Today reads only today\'s sessions', () => {
    const s = running([session('hist', at(2026, 12, 14, 0, 10), 300)])
    expect(todaySecs(s, now)).toBe(300)
    expect(dayMap(s, now).get('2026-12-13')?.total).toBe(HOUR)
    expect(dayMap(s, now).get('2026-12-13')?.per.get('maths')).toBe(HOUR)
    expect(dayMap(s, now).get('2026-12-14')?.total).toBe(300)
  })

  test('saving it as a session changes none of the numbers', () => {
    const goalMet = [session('hist', at(2026, 12, 13, 9), GOAL - HOUR)] // with the timer's hour, yesterday meets the goal
    const a = running(goalMet)
    const b = saved(goalMet)
    expect(todaySecs(a, now)).toBe(todaySecs(b, now))
    expect(streak(a, now)).toBe(streak(b, now))
    expect(bestStreak(a, now)).toBe(1)
    expect(bestStreak(a, now)).toBe(bestStreak(b, now))
    expect(daysStudied(a, now)).toBe(daysStudied(b, now))
    expect(totalSecs(a, now)).toBe(totalSecs(b, now))
    expect(longestSession(a, now)).toBe(longestSession(b, now))
    const monday = at(2026, 12, 7)
    expect(week(a, monday, now)).toEqual(week(b, monday, now))
    expect(week(a, monday, now).days[6]).toBe(GOAL)
    expect(week(a, monday, now).goalDays).toBe(1)
    expect(byWeekday(a, now)).toEqual(byWeekday(b, now))
    expect(month(a, at(2026, 12, 1), now)).toEqual(month(b, at(2026, 12, 1), now))
    const names = (s: StudyState) => subjectTotals(s, 0, Infinity, now).map((r) => [r.subjectId, r.secs])
    expect(names(a)).toEqual(names(b))
  })

  test('the subject totals of the week it started in include it, and those of the new week do not', () => {
    const s = running()
    expect(subjectTotals(s, at(2026, 12, 7), at(2026, 12, 14), now).map((r) => [r.subjectId, r.secs])).toEqual([['maths', HOUR]])
    expect(subjectTotals(s, at(2026, 12, 14), at(2026, 12, 21), now)).toEqual([])
  })

  test('a running timer with no subject is counted nowhere, by every number', () => {
    const s = make([], { active: true, subjectId: null, startedAt: started, elapsedMs: HOUR * 1000 })
    expect(totalSecs(s, now)).toBe(0)
    expect(longestSession(s, now)).toBe(0)
    expect(dayMap(s, now).size).toBe(0)
  })
})

describe('today, goal and streak', () => {
  test('goalSecs is the daily goal in seconds', () => {
    expect(goalSecs(fixture())).toBe(GOAL)
    expect(goalSecs(make([], {}, 45))).toBe(2700)
  })

  test('todaySecs counts the sessions that started today, plus the running timer', () => {
    const s = make([session('maths', at(2026, 12, 13, 9), 1800)])
    expect(todaySecs(s, NOW)).toBe(1800)
    const running = make(s.sessions, { active: true, subjectId: 'hist', elapsedMs: 600_000 })
    expect(todaySecs(running, NOW)).toBe(2400)
    expect(todaySecs(fixture(), NOW)).toBe(0)
  })

  test('the streak is 0 until today meets the goal, even after a long run ending yesterday', () => {
    const s = make([
      session('maths', at(2026, 12, 10, 9), GOAL), session('maths', at(2026, 12, 11, 9), GOAL), session('maths', at(2026, 12, 12, 9), GOAL),
    ])
    expect(streak(s, NOW)).toBe(0)
  })

  test('three met days ending today make a streak of 3, and a day below the goal ends the run', () => {
    const s = make([
      session('maths', at(2026, 12, 10, 9), GOAL - 1), // one second short: ends the run
      session('maths', at(2026, 12, 11, 9), GOAL),
      session('maths', at(2026, 12, 12, 9), GOAL),
      session('maths', at(2026, 12, 13, 9), GOAL),
    ])
    expect(streak(s, NOW)).toBe(3)
  })

  test('the running timer can meet today\'s goal and start the streak', () => {
    const s = make([session('maths', at(2026, 12, 12, 9), GOAL)], { active: true, subjectId: 'maths', elapsedMs: GOAL * 1000 })
    expect(streak(s, NOW)).toBe(2)
  })

  test('a session counts on the day it started, so a timed one over midnight keeps the earlier day', () => {
    const s = make([session('maths', at(2026, 12, 12, 23, 30), GOAL)]) // Saturday 23:30 to Sunday 01:30
    expect(todaySecs(s, NOW)).toBe(0)
    expect(dayMap(s, NOW).get('2026-12-12')?.total).toBe(GOAL)
    expect(dayMap(s, NOW).has('2026-12-13')).toBe(false)
  })

  test('a streak ends however small the goal', () => {
    expect(streak(make([session('maths', at(2026, 12, 13, 9), 60)], {}, 0), NOW)).toBe(1)
  })

  test('streak steps by calendar days across a clock change', () => {
    const now = at(2026, 10, 26, 12)
    const s = make([
      session('maths', at(2026, 10, 24, 9), GOAL), session('maths', at(2026, 10, 25, 9), GOAL), session('maths', at(2026, 10, 26, 9), GOAL),
    ])
    expect(streak(s, now)).toBe(3)
    expect(bestStreak(s, now)).toBe(3)
  })
})

describe('best streak', () => {
  test('is the longest run of goal-met days', () => {
    const met = (d: number) => session('maths', at(2026, 12, d, 9), GOAL)
    const s = make([met(1), met(2), session('maths', at(2026, 12, 3, 9), 100), met(4), met(5), met(6), met(7), session('maths', at(2026, 12, 9, 9), GOAL - 1)])
    expect(bestStreak(s, NOW)).toBe(4)
  })

  test('is 0 with nothing met, and counts the running timer on today', () => {
    expect(bestStreak(make([]), NOW)).toBe(0)
    expect(bestStreak(make([], { active: true, subjectId: 'maths', elapsedMs: GOAL * 1000 }), NOW)).toBe(1)
  })
})

describe('weeks', () => {
  test('week gives each day Monday to Sunday, the total and the days that met the goal', () => {
    const w = week(fixture(), MON, NOW)
    expect(w.days).toEqual([GOAL, HOUR, HOUR, 0, 0, 1800, 0])
    expect(w.total).toBe(GOAL + 2 * HOUR + 1800)
    expect(w.goalDays).toBe(1)
  })

  test('the running timer is added to today in the current week only', () => {
    const s = make(fixture().sessions, { active: true, subjectId: 'maths', elapsedMs: 600_000 })
    expect(week(s, MON, NOW).days).toEqual([GOAL, HOUR, HOUR, 0, 0, 1800, 600])
    expect(week(s, MON, NOW).total).toBe(GOAL + 2 * HOUR + 1800 + 600)
    expect(week(s, at(2026, 11, 30), NOW).total).toBe(0)
    expect(week(s, at(2026, 11, 23), NOW).days).toEqual([0, 2700, 0, 0, 0, 0, 0])
  })

  test('a session over midnight on Sunday stays in the week it started in', () => {
    const s = make([session('maths', at(2026, 12, 6, 23, 30), HOUR)]) // Sunday 6 Dec 23:30 to Monday 00:30
    expect(week(s, at(2026, 11, 30), NOW).days).toEqual([0, 0, 0, 0, 0, 0, HOUR])
    expect(week(s, MON, NOW).total).toBe(0)
  })

  test('weeksActive counts the weeks with a session, and this week even with none', () => {
    expect(weeksActive(make([]), NOW)).toBe(1)
    expect(weeksActive(fixture(), NOW)).toBe(2)
    const old = make([session('maths', at(2026, 1, 5, 9), 600), session('maths', at(2026, 1, 7, 9), 600)])
    expect(weeksActive(old, NOW)).toBe(2)
  })

  test('allWeeks lists every Monday from this week back to the first session, newest first, with no gaps', () => {
    expect(allWeeks(make([]), NOW)).toEqual([MON])
    expect(allWeeks(fixture(), NOW)).toEqual([MON, at(2026, 11, 30), at(2026, 11, 23)])
    const across = make([session('maths', at(2026, 3, 25, 9), 600)], {}, 120)
    const weeks = allWeeks(across, at(2026, 4, 8, 12))
    expect(weeks).toEqual([at(2026, 4, 6), at(2026, 3, 30), at(2026, 3, 23)])
    expect(weeks.every((w) => w === weekStart(w))).toBe(true)
  })
})

describe('totals and ranges', () => {
  test('totalSecs adds every session and the running timer', () => {
    expect(totalSecs(fixture(), NOW)).toBe(2700 + GOAL + HOUR + HOUR + 1800)
    const running = make(fixture().sessions, { active: true, subjectId: 'maths', elapsedMs: 125_000 })
    expect(totalSecs(running, NOW)).toBe(2700 + GOAL + HOUR + HOUR + 1800 + 125)
  })

  test('longestSession is the longest of the sessions and the running timer', () => {
    expect(longestSession(fixture(), NOW)).toBe(GOAL)
    expect(longestSession(make([]), NOW)).toBe(0)
    expect(longestSession(make(fixture().sessions, { active: true, subjectId: 'maths', elapsedMs: 3 * HOUR * 1000 }), NOW)).toBe(3 * HOUR)
  })

  test('daysStudied counts the days with time, today included while the timer runs', () => {
    expect(daysStudied(fixture(), NOW)).toBe(5)
    expect(daysStudied(make(fixture().sessions, { active: true, subjectId: 'maths', elapsedMs: 5000 }), NOW)).toBe(6)
  })

  test('dayMap holds each day\'s total and its seconds by subject', () => {
    const map = dayMap(fixture(), NOW)
    expect(map.get('2026-12-07')?.total).toBe(GOAL)
    expect(map.get('2026-12-09')?.per.get('maths')).toBe(HOUR)
    expect(map.get('2026-12-10')).toBeUndefined()
    const running = dayMap(make([session('hist', at(2026, 12, 13, 8), 600)], { active: true, subjectId: 'maths', elapsedMs: 60_000 }), NOW)
    expect(running.get('2026-12-13')?.total).toBe(660)
    expect(running.get('2026-12-13')?.per.get('maths')).toBe(60)
    expect(running.get('2026-12-13')?.per.get('hist')).toBe(600)
  })

  test('subjectTotals names every subject, deleted or unknown, biggest first, and adds the running timer in range', () => {
    const s = make([...fixture().sessions, session('mystery', at(2026, 12, 11, 9), 600)], { active: true, subjectId: 'hist', elapsedMs: 900_000 })
    const rows = subjectTotals(s, MON, at(2026, 12, 14), NOW)
    expect(rows.map((r) => [r.subjectId, r.name, r.secs, r.deleted])).toEqual([
      ['maths', 'Maths', GOAL + HOUR, false],
      ['hist', 'History', HOUR + 900, false],
      ['gone', 'Latin', 1800, true],
      ['mystery', 'Deleted subject', 600, true],
    ])
    expect(rows[2].color).toBe('#bf5af2')
    expect(rows[3].color).toBe('#8e8e93')
  })

  test('subjectTotals leaves out subjects with no time, and the running timer outside its range', () => {
    const s = make(fixture().sessions, { active: true, subjectId: 'hist', elapsedMs: 900_000 })
    const rows = subjectTotals(s, at(2026, 11, 23), at(2026, 11, 30), NOW)
    expect(rows.map((r) => r.subjectId)).toEqual(['maths'])
    expect(rows[0].secs).toBe(2700)
    expect(subjectTotals(s, 0, Infinity, NOW).map((r) => r.subjectId)).toEqual(['maths', 'hist', 'gone'])
  })

  test('byWeekday sums the days by weekday, Monday first', () => {
    // Mon 7 Dec 2h and Tue 24 Nov 45 min fall on Mon and Tue; Wed 1h, Tue 1h, Sat 30 min.
    expect(byWeekday(fixture(), NOW)).toEqual([GOAL, HOUR + 2700, HOUR, 0, 0, 1800, 0])
  })

  test('month counts the days with time, the total and the average', () => {
    expect(month(fixture(), at(2026, 12, 1), NOW)).toEqual({ days: 4, total: GOAL + 2 * HOUR + 1800, average: (GOAL + 2 * HOUR + 1800) / 4 })
    expect(month(fixture(), at(2026, 11, 1), NOW)).toEqual({ days: 1, total: 2700, average: 2700 })
    expect(month(fixture(), at(2026, 10, 1), NOW)).toEqual({ days: 0, total: 0, average: 0 })
  })

  test('month includes the running timer on today', () => {
    const s = make([], { active: true, subjectId: 'maths', elapsedMs: 600_000 })
    expect(month(s, at(2026, 12, 1), NOW)).toEqual({ days: 1, total: 600, average: 600 })
  })
})

describe('sessions that cannot be counted', () => {
  test('one with no length or start is left out of every number', () => {
    const bad = [
      session('maths', at(2026, 12, 13, 9), Number.NaN),
      session('maths', Number.NaN, 600),
      session('maths', Infinity, 600),
    ]
    const s = make([...bad, session('maths', at(2026, 12, 13, 8), 600)])
    expect(totalSecs(s, NOW)).toBe(600)
    expect(todaySecs(s, NOW)).toBe(600)
    expect(longestSession(s, NOW)).toBe(600)
    expect(weeksActive(s, NOW)).toBe(1)
    expect(allWeeks(s, NOW)).toEqual([MON])
  })
})

describe('agreement with the server preview', () => {
  test('the same data gives the same today, week, streak, weeks active and total', () => {
    const states: StudyState[] = [
      fixture(),
      make([]),
      make([
        session('maths', at(2026, 12, 10, 9), GOAL), session('maths', at(2026, 12, 11, 23, 30), GOAL),
        session('maths', at(2026, 12, 12, 9), GOAL), session('maths', at(2026, 12, 13, 9), GOAL),
        session('maths', at(2026, 12, 6, 23, 45), HOUR), session('hist', at(2025, 5, 5, 9), 100),
      ]),
    ]
    for (const s of states) {
      const p = previewSummary(s, NOW, 'Europe/London')
      const w = week(s, weekStart(NOW), NOW)
      expect(totalSecs(s, NOW)).toBe(p.totalSecs)
      expect(todaySecs(s, NOW)).toBe(p.todaySecs)
      expect(goalSecs(s)).toBe(p.goalSecs)
      expect(w.days).toEqual(p.week.days)
      expect(w.goalDays).toBe(p.week.goalDays)
      expect(dayKey(weekStart(NOW))).toBe(p.week.start)
      expect(streak(s, NOW)).toBe(p.streakDays)
      expect(weeksActive(s, NOW)).toBe(p.weeksActive)
    }
  })
})
