import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Toast } from '../components/Toast'
import { boot, resetStoreForTests, selectSubject } from '../lib/store'
import type { Session, StudyState, Subject, User } from '../lib/types'
import { SessionSheet } from './SessionSheet'
import { WeekSheet } from './WeekSheet'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14, 7) // Wednesday 9 December 2026, 14:07

const subjects: Subject[] = [
  { id: 's1', name: 'CSC2031', color: '#34c759' },
  { id: 's2', name: 'CSC2032', color: '#2fb39a' },
  { id: 's3', name: 'Old module', color: '#ff5fa2', deletedAt: at(1, 9) },
]
const session = (id: string, subjectId: string, startTime: number, duration: number): Session =>
  ({ id, subjectId, startTime, endTime: startTime + duration * 1000, duration, source: null })
const sessions: Session[] = [
  session('a', 's1', at(6, 20), 3600), // the week before
  session('b', 's1', at(7, 10), 7200),
  session('c', 's2', at(8, 10), 5400),
  session('d', 's1', at(8, 15), 1800),
  session('e', 's1', at(9, 9), 2700),
  session('f', 's3', at(9, 11), 900),
  session('g', 'gone', at(9, 12), 600),
]
const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false,
}
const study = (over: Partial<StudyState> = {}): StudyState => ({
  rev: 1, subjects, exams: [], sessions,
  timer: { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false },
  settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20 },
  ...over,
})

let sessionsReply: { status: number; body: unknown }
const fetchMock = vi.fn()
fetchMock.mockImplementation(async (url: string) => {
  const answer = url === '/api/me' ? { status: 200, body: { user: me } }
    : url === '/api/state' ? { status: 200, body: study() }
    : url === '/api/sessions' ? sessionsReply
    : { status: 404, body: { error: 'Not found.' } }
  return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
})
const posted = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/sessions').map((c) => JSON.parse(c[1].body as string))

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)]
const button = (text: string) => qa('button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement
const field = <T extends HTMLElement = HTMLInputElement>(label: string) => {
  const l = [...host.querySelectorAll<HTMLLabelElement>('label')].find((x) => x.textContent?.trim() === label)
  const el = l?.htmlFor ? document.getElementById(l.htmlFor) : host.querySelector(`[aria-label="${label}"]`)
  return el as T
}
const toast = () => q('[role="status"]')?.textContent ?? ''

/** Types into a field the way React hears it. */
async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  await act(async () => { el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  sessionsReply = { status: 200, body: study({ rev: 2 }) }
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  resetStoreForTests()
  await act(async () => { await boot() })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/* ---------- Add a session ---------- */

const onClose = vi.fn()
async function openSessionSheet(day?: string) {
  onClose.mockClear()
  await act(async () => root.render(<><SessionSheet day={day} onClose={onClose} /><Toast /></>))
}

test('the add-session sheet starts on the chosen subject, today, an hour ago rounded down to five minutes, for an hour', async () => {
  await act(async () => selectSubject('s2'))
  await openSessionSheet()
  expect(q('[role="dialog"] h2')?.textContent).toBe('Add session')
  const subject = field<HTMLSelectElement>('Subject')
  expect(subject.value).toBe('s2')
  // Only kept subjects to pick from.
  expect([...subject.options].filter((o) => !o.disabled).map((o) => o.textContent)).toEqual(['CSC2031', 'CSC2032'])
  expect(field('Date').value).toBe('2026-12-09')
  expect(field('Date').max).toBe('2026-12-09')
  expect(field('Start time').value).toBe('13:05')
  expect(field('Hours').value).toBe('1')
  expect(field('Minutes').value).toBe('0')
})

test('early in the day the start never goes back past midnight, and the length is the time since', async () => {
  vi.setSystemTime(at(9, 0, 23))
  await openSessionSheet()
  expect(field('Start time').value).toBe('00:00')
  expect(field('Hours').value).toBe('0')
  expect(field('Minutes').value).toBe('23')
})

test('for another day it starts at 09:00 for an hour', async () => {
  await openSessionSheet('2026-12-02')
  expect(field('Date').value).toBe('2026-12-02')
  expect(field('Start time').value).toBe('09:00')
  expect(field('Hours').value).toBe('1')
  expect(field('Minutes').value).toBe('0')
})

test('Add sends the subject, the local start time and the length in minutes, and closes', async () => {
  await openSessionSheet()
  await type(field('Start time'), '10:30')
  await type(field('Hours'), '1')
  await type(field('Minutes'), '15')
  await click(button('Add'))
  await settle()
  expect(posted()).toEqual([{ subjectId: 's1', startTime: at(9, 10, 30), durationMins: 75 }])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('Enter in the start time or the length adds the session', async () => {
  await openSessionSheet()
  await act(async () => { field('Minutes').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await settle()
  expect(posted()).toHaveLength(1)
})

test.each([
  ['no subject', async () => type(field<HTMLSelectElement>('Subject'), ''), 'Pick a subject.', 'Subject'],
  ['no date', async () => type(field('Date'), ''), 'Pick a date.', 'Date'],
  ['no start time', async () => type(field('Start time'), ''), 'Pick a start time.', 'Start time'],
  // 01:30 on 29 March 2026 does not happen in London: the clocks go from 01:00 to 02:00.
  ['a time that does not exist', async () => { await type(field('Date'), '2026-03-29'); await type(field('Start time'), '01:30') }, 'That date or time isn’t valid.', 'Date'],
  ['no length', async () => { await type(field('Hours'), '0'); await type(field('Minutes'), '0') }, 'Give it a length of at least a minute and at most 24 hours.', 'Hours'],
  ['more than a day', async () => { await type(field('Hours'), '24'); await type(field('Minutes'), '1') }, 'Give it a length of at least a minute and at most 24 hours.', 'Hours'],
  ['part of a minute', async () => { await type(field('Hours'), '0'); await type(field('Minutes'), '1.5') }, 'Give it a length of at least a minute and at most 24 hours.', 'Hours'],
])('with %s it says what is wrong, focuses the field and sends nothing', async (_name, change, message, focused) => {
  await openSessionSheet()
  await change()
  await click(button('Add'))
  await settle()
  expect(toast()).toBe(message)
  expect(document.activeElement).toBe(field(focused))
  expect(posted()).toEqual([])
  expect(onClose).not.toHaveBeenCalled()
})

test('a refused add keeps the sheet and what was typed, shows the server’s message, and can be sent again', async () => {
  sessionsReply = { status: 400, body: { error: 'That session overlaps another.' } }
  await openSessionSheet()
  await type(field('Minutes'), '20')
  await click(button('Add'))
  await settle()
  expect(toast()).toBe('That session overlaps another.')
  expect(onClose).not.toHaveBeenCalled()
  expect(field('Minutes').value).toBe('20')
  expect(button('Add').disabled).toBe(false)
  sessionsReply = { status: 200, body: study({ rev: 2 }) }
  await click(button('Add'))
  await settle()
  expect(posted()).toHaveLength(2)
  expect(onClose).toHaveBeenCalledTimes(1)
})

/* ---------- The week ---------- */

async function openWeek(weekStartMs: number) {
  await act(async () => root.render(<WeekSheet weekStart={weekStartMs} onClose={() => {}} />))
}

test('the week sheet adds up the week: total, daily average over the days so far, goals met, each day and each subject', async () => {
  await openWeek(at(7, 0))
  expect(q('[role="dialog"] h2')?.textContent).toBe('Week of 7–13 Dec')
  const stats = qa('.week-stat').map((s) => [s.querySelector('.small-label')?.textContent, s.querySelector('.big-number')?.textContent])
  // 2h + 2h + (45m + 15m + 10m) = 5h 10m over the three days so far (Monday to Wednesday).
  expect(stats).toEqual([['Total time', '5h 10m'], ['Daily average', '1h 43m'], ['Goals met', '2/7']])
  const bars = qa('.week-chart .week-bar')
  expect(bars).toHaveLength(7)
  expect(bars.map((b) => b.title)).toEqual(['Monday: 2h', 'Tuesday: 2h', 'Wednesday: 1h 10m', 'Thursday: 0m', 'Friday: 0m', 'Saturday: 0m', 'Sunday: 0m'])
  // Tuesday's bar is CSC2031 then CSC2032, in the subjects' order; Wednesday ends with the deleted subject and the unknown one.
  const segments = (i: number) => [...bars[i].querySelectorAll<HTMLElement>('.week-segment')].map((s) => s.style.background)
  expect(segments(1)).toEqual(['rgb(52, 199, 89)', 'rgb(47, 179, 154)'])
  expect(segments(2)).toEqual(['rgb(52, 199, 89)', 'rgb(255, 95, 162)', 'rgb(142, 142, 147)'])
  // The scale is the larger of 1.2 times the goal and the longest day: 2h 24m here.
  expect(parseFloat(bars[0].querySelector<HTMLElement>('.week-bar-fill')!.style.height)).toBeCloseTo((7200 / 8640) * 100, 1)
  expect(q('.week-goal-line')?.textContent).toBe('Goal 2h')
  expect(parseFloat(q<HTMLElement>('.week-goal-line')!.style.bottom)).toBeCloseTo((7200 / 8640) * 100, 1)
  expect(qa('.week-letters span').map((s) => s.classList.contains('today'))).toEqual([false, false, true, false, false, false, false])
  const rows = qa('.week-subject').map((r) => [r.querySelector('.week-subject-name')?.textContent, r.querySelector('.week-subject-time')?.textContent])
  expect(rows).toEqual([['CSC2031', '3h 15m'], ['CSC2032', '1h 30m'], ['Old module', '15m'], ['Deleted subject', '10m']])
})

test('a past week averages over all seven days, and an empty week says there were no sessions', async () => {
  await openWeek(new Date(2026, 10, 30).getTime()) // Monday 30 November
  expect(q('[role="dialog"] h2')?.textContent).toBe('Week of 30 Nov – 6 Dec')
  const stats = qa('.week-stat').map((s) => s.querySelector('.big-number')?.textContent)
  expect(stats).toEqual(['1h', '8m', '0/7'])
  expect(qa('.week-letters span.today')).toHaveLength(0)
  await openWeek(at(14, 0))
  expect(q('.week-subjects')?.textContent).toContain('No sessions this week.')
})
