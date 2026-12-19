import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Toast } from '../components/Toast'
import { boot, resetStoreForTests, selectSubject } from '../lib/store'
import type { Session, StudyState, Subject, User } from '../lib/types'
import { SessionSheet } from './SessionSheet'
import { WeekSheet } from './WeekSheet'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14, 7) // Wednesday 9 December 2026, 14:07

const subjects: Subject[] = [
  { id: 's1', name: 'CSC1101', color: '#34c759' },
  { id: 's2', name: 'CSC1102', color: '#2fb39a' },
  { id: 's3', name: 'Old module', color: '#ff5fa2', deletedAt: at(1, 9) },
]
const session = (id: string, subjectId: string, startTime: number, duration: number, source: string | null = null): Session =>
  ({ id, subjectId, startTime, endTime: startTime + duration * 1000, duration, source })
const sessions: Session[] = [
  session('a', 's1', at(6, 20), 3600), // the week before
  session('b', 's1', at(7, 10), 7200),
  session('c', 's2', at(8, 10), 5400),
  session('d', 's1', at(8, 15), 1800),
  session('e', 's1', at(9, 9), 2700),
  session('f', 's3', at(9, 11), 900),
  session('g', 'gone', at(9, 12), 600),
  session('m', 's2', at(-5, 10), 1800, 'manual'), // 25 November, added by hand, long before the weeks under test
  session('o', 's1', at(-5, 8), 2730), // 45.5 minutes
  session('t', 's1', at(-5, 6), 20), // under a minute
]
const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}
const study = (over: Partial<StudyState> = {}): StudyState => ({
  rev: 1, journey: NEW_JOURNEY, subjects, exams: [], sessions,
  timer: { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 },
  settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 },
  ...over,
})

let sessionsReply: { status: number; body: unknown }
let served: StudyState
const fetchMock = vi.fn()
fetchMock.mockImplementation(async (url: string) => {
  const answer = url === '/api/me' ? { status: 200, body: { user: me } }
    : url === '/api/state' || url.startsWith('/api/state?') ? { status: 200, body: served }
    : url === '/api/sessions' || url.startsWith('/api/sessions/') ? sessionsReply
    : { status: 404, body: { error: 'Not found.' } }
  return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
})
const posted = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/sessions').map((c) => JSON.parse(c[1].body as string))
/** What was sent to /api/sessions/:id, as method, id and body. */
const changed = () => fetchMock.mock.calls
  .filter((c) => (c[0] as string).startsWith('/api/sessions/'))
  .map((c) => ({ method: c[1].method as string, id: (c[0] as string).slice('/api/sessions/'.length), body: c[1].body ? JSON.parse(c[1].body as string) : undefined }))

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
  served = study()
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
  expect([...subject.options].filter((o) => !o.disabled).map((o) => o.textContent)).toEqual(['CSC1101', 'CSC1102'])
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

/* ---------- Edit a session ---------- */

async function openEdit(sessionId: string) {
  onClose.mockClear()
  await act(async () => root.render(<><SessionSheet key={sessionId} sessionId={sessionId} onClose={onClose} /><Toast /></>))
}

test('the edit sheet is "Edit session" with Cancel and Save, seeded from the session', async () => {
  await openEdit('b') // Monday 7 December, 10:00, 2h
  expect(q('[role="dialog"] h2')?.textContent).toBe('Edit session')
  expect(button('Cancel')).toBeDefined()
  expect(button('Save')).toBeDefined()
  expect(button('Add')).toBeUndefined()
  expect(field<HTMLSelectElement>('Subject').value).toBe('s1')
  expect(field('Date').value).toBe('2026-12-07')
  expect(field('Start time').value).toBe('10:00')
  expect(field('Hours').value).toBe('2')
  expect(field('Minutes').value).toBe('0')
})

test('the length is seeded in whole minutes, at least one', async () => {
  await openEdit('e') // 2700 seconds
  expect([field('Hours').value, field('Minutes').value]).toEqual(['0', '45'])
  await openEdit('c') // 5400 seconds
  expect([field('Hours').value, field('Minutes').value]).toEqual(['1', '30'])
  await openEdit('o') // 2730 seconds
  expect([field('Hours').value, field('Minutes').value]).toEqual(['0', '46'])
  await openEdit('t') // 20 seconds
  expect([field('Hours').value, field('Minutes').value]).toEqual(['0', '1'])
})

test('a session of a deleted subject keeps showing that subject and sends nothing for it', async () => {
  await openEdit('f') // Old module, deleted
  expect(field<HTMLSelectElement>('Subject').value).toBe('s3')
  expect(field<HTMLSelectElement>('Subject').selectedOptions[0].textContent).toBe('Old module')
  await type(field('Minutes'), '20')
  await click(button('Save'))
  await settle()
  expect(changed()).toEqual([{ method: 'PATCH', id: 'f', body: { durationMins: 20 } }])
})

test.each([
  ['the subject', async () => type(field<HTMLSelectElement>('Subject'), 's2'), { subjectId: 's2' }],
  ['the date', async () => type(field('Date'), '2026-12-08'), { startTime: at(8, 10) }],
  ['the start time', async () => type(field('Start time'), '10:30'), { startTime: at(7, 10, 30) }],
  ['the minutes', async () => type(field('Minutes'), '15'), { durationMins: 135 }],
  ['the hours', async () => type(field('Hours'), '1'), { durationMins: 60 }],
])('changing only %s sends only that field as PATCH, and closes', async (_name, change, body) => {
  await openEdit('b')
  await change()
  await click(button('Save'))
  await settle()
  expect(changed()).toEqual([{ method: 'PATCH', id: 'b', body }])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('changing several fields sends each changed one', async () => {
  await openEdit('b')
  await type(field<HTMLSelectElement>('Subject'), 's2')
  await type(field('Start time'), '11:00')
  await type(field('Minutes'), '30')
  await click(button('Save'))
  await settle()
  expect(changed()).toEqual([{ method: 'PATCH', id: 'b', body: { subjectId: 's2', startTime: at(7, 11), durationMins: 150 } }])
})

test('a field changed and put back counts as unchanged', async () => {
  await openEdit('b')
  await type(field('Start time'), '10:30')
  await type(field('Start time'), '10:00')
  await click(button('Save'))
  await settle()
  expect(changed()).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('Save with nothing changed just closes', async () => {
  await openEdit('b')
  await click(button('Save'))
  await settle()
  expect(changed()).toEqual([])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a changed field that is not valid says what is wrong and sends nothing', async () => {
  await openEdit('b')
  await type(field('Hours'), '0')
  await type(field('Minutes'), '0')
  await click(button('Save'))
  await settle()
  expect(toast()).toBe('Give it a length of at least a minute and at most 24 hours.')
  expect(document.activeElement).toBe(field('Hours'))
  expect(changed()).toEqual([])
  expect(onClose).not.toHaveBeenCalled()
})

test('a refused save keeps the sheet and what was typed, shows the server’s message, and can be sent again', async () => {
  sessionsReply = { status: 409, body: { error: 'That session overlaps another.' } }
  await openEdit('b')
  await type(field('Minutes'), '20')
  await click(button('Save'))
  await settle()
  expect(toast()).toBe('That session overlaps another.')
  expect(onClose).not.toHaveBeenCalled()
  expect(field('Minutes').value).toBe('20')
  expect(button('Save').disabled).toBe(false)
  sessionsReply = { status: 200, body: study({ rev: 2 }) }
  await click(button('Save'))
  await settle()
  expect(changed().map((c) => c.body)).toEqual([{ durationMins: 140 }, { durationMins: 140 }])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('what was typed survives new data arriving', async () => {
  await openEdit('b')
  await type(field('Minutes'), '20')
  served = study({ rev: 5, sessions: sessions.map((s) => (s.id === 'b' ? { ...s, duration: 600 } : s)) })
  await act(async () => { await boot() })
  expect(field('Minutes').value).toBe('20')
  expect(field('Hours').value).toBe('2')
})

test('the islands line is under Length for a session that was not added by hand, and only then', async () => {
  const line = "Islands count at most this session's original length."
  await openEdit('b') // timed
  expect(q('.sheet-form')?.textContent).toContain(line)
  await openEdit('m') // by hand
  expect(q('.sheet-form')?.textContent).not.toContain(line)
  await openSessionSheet()
  expect(q('.sheet-form')?.textContent).not.toContain(line)
})

test('Delete session asks with the existing question, and sends DELETE only on Delete, then closes', async () => {
  await openEdit('b') // a timed session
  await click(button('Delete session'))
  const alert = q('[role="alertdialog"]')!
  expect(alert.querySelector('h2')?.textContent).toBe('Delete this session?')
  expect(alert.querySelector('p')?.textContent).toBe('CSC1101, 2h on 7 Dec. It comes out of your totals.')
  await click([...q('[role="alertdialog"]')!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!)
  expect(q('[role="alertdialog"]')).toBeNull()
  expect(changed()).toEqual([])
  expect(onClose).not.toHaveBeenCalled()
  await click(button('Delete session'))
  await click([...q('[role="alertdialog"]')!.querySelectorAll('button')].find((b) => b.textContent === 'Delete')!)
  await settle()
  expect(changed()).toEqual([{ method: 'DELETE', id: 'b', body: {} }])
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('there is no Delete session button when adding', async () => {
  await openSessionSheet()
  expect(button('Delete session')).toBeUndefined()
})

test('the sheet closes itself when its session is deleted somewhere else', async () => {
  await openEdit('b')
  served = study({ rev: 6, sessions: sessions.filter((s) => s.id !== 'b') })
  await act(async () => { await boot() })
  expect(onClose).toHaveBeenCalled()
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
  // Tuesday's bar is CSC1101 then CSC1102, in the subjects' order; Wednesday ends with the deleted subject and the unknown one.
  const segments = (i: number) => [...bars[i].querySelectorAll<HTMLElement>('.week-segment')].map((s) => s.style.background)
  expect(segments(1)).toEqual(['rgb(52, 199, 89)', 'rgb(47, 179, 154)'])
  expect(segments(2)).toEqual(['rgb(52, 199, 89)', 'rgb(255, 95, 162)', 'rgb(142, 142, 147)'])
  // The scale is the larger of 1.2 times the goal and the longest day: 2h 24m here.
  expect(parseFloat(bars[0].querySelector<HTMLElement>('.week-bar-fill')!.style.height)).toBeCloseTo((7200 / 8640) * 100, 1)
  expect(q('.week-goal-line')?.textContent).toBe('Goal 2h')
  expect(parseFloat(q<HTMLElement>('.week-goal-line')!.style.bottom)).toBeCloseTo((7200 / 8640) * 100, 1)
  expect(qa('.week-letters span').map((s) => s.classList.contains('today'))).toEqual([false, false, true, false, false, false, false])
  const rows = qa('.week-subject').map((r) => [r.querySelector('.week-subject-name')?.textContent, r.querySelector('.week-subject-time')?.textContent])
  expect(rows).toEqual([['CSC1101', '3h 15m'], ['CSC1102', '1h 30m'], ['Old module', '15m'], ['Deleted subject', '10m']])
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
