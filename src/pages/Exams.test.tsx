import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { resetStoreForTests } from '../lib/store'
import type { Exam, StudyState, Subject, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00 ---------- */

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14)

const subjects: Subject[] = [
  { id: 's1', name: 'CSC1101', color: '#34c759' },
  { id: 's2', name: 'CSC1102', color: '#2fb39a' },
  { id: 's3', name: 'Old module', color: '#ff5fa2', deletedAt: at(1, 9) },
]
const exam = (id: string, over: Partial<Exam>): Exam =>
  ({ id, kind: 'exam', name: id, at: NOW, subjectId: null, location: '', durationMin: null, notes: '', ...over })
const exams: Exam[] = [
  exam('Algorithms', { at: at(15, 9, 30), durationMin: 113, location: 'Hall A', subjectId: 's1', notes: 'Bring ID' }),
  exam('Practical 2', { kind: 'coursework', at: at(11, 15), subjectId: 's2', notes: 'Hand in online' }),
  exam('Past paper', { at: at(2, 9), durationMin: 60 }),
  exam('Old essay', { kind: 'coursework', at: at(5, 12), subjectId: 's3' }),
  exam('Running', { at: at(9, 13, 30), durationMin: 60 }),
]
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/* ---------- A pretend server that keeps the exams ---------- */

let server: StudyState
let refusal: string | null
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
  if (url === '/api/me') return reply(200, { user: me })
  if (url === '/api/state') return reply(200, server)
  if (url.startsWith('/api/state?rev=')) {
    return Number(url.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  }
  if (url.startsWith('/api/exams') && init?.method && init.method !== 'GET') {
    if (refusal) return reply(400, { error: refusal })
    const id = decodeURIComponent(url.slice('/api/exams/'.length))
    const body = init.body ? JSON.parse(init.body as string) : {}
    if (init.method === 'POST') server = { ...server, rev: server.rev + 1, exams: [...server.exams, { id: 'new', ...body }] }
    if (init.method === 'PATCH') {
      // Like the server: `done` becomes doneAt, and is never stored.
      const { done, ...rest } = body
      const changes = done === undefined ? rest : { ...rest, doneAt: done ? NOW : null }
      server = { ...server, rev: server.rev + 1, exams: server.exams.map((e) => (e.id === id ? { ...e, ...changes } : e)) }
    }
    if (init.method === 'DELETE') server = { ...server, rev: server.rev + 1, exams: server.exams.filter((e) => e.id !== id) }
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})
/** The changes sent to /api/exams, as method, path and body. */
const sent = () =>
  fetchMock.mock.calls
    .filter((c) => (c[0] as string).startsWith('/api/exams') && c[1]?.method !== 'GET')
    .map((c) => ({ method: c[1].method as string, path: c[0] as string, body: c[1].body ? JSON.parse(c[1].body as string) : null }))

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)]
const button = (label: string) => qa('button').find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined
const text = (sel: string) => q(sel)?.textContent ?? ''
const toast = () => q('[role="status"]')?.textContent ?? ''
const sheet = () => q('[role="dialog"]')
const field = <T extends HTMLElement = HTMLInputElement>(label: string) => {
  const l = [...host.querySelectorAll<HTMLLabelElement>('[role="dialog"] label')].find((x) => x.textContent?.trim() === label)
  return (l?.htmlFor ? document.getElementById(l.htmlFor) : null) as T
}
const rowNames = (sel: string) => qa(`${sel} .exam-name`).map((n) => n.textContent)

async function type(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  await act(async () => { el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })) })
}

async function open(state: Partial<StudyState> = {}, path = '/exams') {
  server = { rev: 1, journey: NEW_JOURNEY, subjects, exams, sessions: [], timer: idle, settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 }, ...state }
  window.history.replaceState(null, '', path)
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  refusal = null
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  resetStoreForTests()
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

/* ---------- The page ---------- */

test('the page is "Exams and coursework": the upcoming entries soonest first, with their details, countdowns and Add entry', async () => {
  await open()
  expect(text('.page-head h1')).toBe('Exams and coursework')
  expect(text('.exams-page h2')).toBe('Upcoming')
  expect(rowNames('.exams-upcoming')).toEqual(['Running', 'Practical 2', 'Algorithms'])
  const rows = qa('.exams-upcoming .exam-row')
  expect(rows.map((r) => r.querySelector('.exam-count')?.textContent)).toEqual(['Now', 'in 2 days', 'in 6 days'])
  expect(rows[2].querySelector('.exam-detail')?.textContent).toBe('Exam · Tue 15 Dec, 09:30 · 113 min · Hall A · CSC1101')
  expect(rows[1].querySelector('.exam-detail')?.textContent).toBe('Coursework · due Fri 11 Dec, 15:00 · CSC1102')
  expect(qa('.exams-upcoming .exam-open').every((b) => b.tagName === 'BUTTON')).toBe(true)
  expect(button('Add entry')).toBeTruthy()
  expect(q('.exams-page .card-empty')).toBeNull()
  expect(text('.exams-page')).not.toContain('They’re shared with')
})

test('past entries are behind "Show 2 past entries", latest first, dimmed and marked Past', async () => {
  await open()
  expect(qa('.exams-past .exam-row')).toHaveLength(0)
  const toggle = button('Show 2 past entries')!
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  await click(toggle)
  expect(rowNames('.exams-past')).toEqual(['Old essay', 'Past paper'])
  expect(qa('.exams-past .exam-count').map((c) => c.textContent)).toEqual(['Past', 'Past'])
  expect(qa('.exams-past .exam-row').every((r) => r.classList.contains('past'))).toBe(true)
  // A subject that was deleted leaves the entry grey.
  expect((q('.exams-past .exam-dot') as HTMLElement).style.background).toBe('rgb(142, 142, 147)')
  expect(button('Hide 2 past entries')!.getAttribute('aria-expanded')).toBe('true')
  await click(button('Hide 2 past entries')!)
  expect(qa('.exams-past .exam-row')).toHaveLength(0)
})

test('one past entry is "entry", not "entries"', async () => {
  await open({ exams: exams.filter((e) => e.id !== 'Old essay') })
  expect(button('Show 1 past entry')).toBeTruthy()
  await click(button('Show 1 past entry')!)
  expect(button('Hide 1 past entry')).toBeTruthy()
})

test('with no entries at all it says what the page is for; with only past ones there is no Upcoming heading', async () => {
  await open({ exams: [] })
  expect(text('.exams-page')).toContain('Add your exams and coursework deadlines. They’re shared with GetFlashed and Blank.')
  expect(q('.exams-page h2')).toBeNull()
  expect(button('Show 0 past entries')).toBeUndefined()
  expect(button('Add entry')).toBeTruthy()
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  await open({ exams: exams.filter((e) => e.id === 'Past paper') })
  expect(q('.exams-page h2')).toBeNull()
  expect(text('.exams-page')).not.toContain('They’re shared with')
  expect(button('Show 1 past entry')).toBeTruthy()
})

test('an entry moves to the past when it ends, and the countdowns move every 30 seconds', async () => {
  await open({ exams: [exam('Soon', { at: at(9, 14, 10), durationMin: 5 })] })
  expect(text('.exams-upcoming .exam-count')).toBe('in 10 min')
  await advance(5 * 60_000)
  expect(text('.exams-upcoming .exam-count')).toBe('in 5 min')
  await advance(11 * 60_000)
  expect(button('Show 1 past entry')).toBeTruthy()
  expect(qa('.exams-upcoming .exam-row')).toHaveLength(0)
})

/* ---------- A new entry ---------- */

test('Add entry opens an empty sheet: an exam, tomorrow at 09:00, and every field', async () => {
  await open()
  await click(button('Add entry')!)
  expect(text('[role="dialog"] h2')).toBe('New entry')
  expect(button('Cancel')).toBeTruthy()
  expect(button('Add')).toBeTruthy()
  const kinds = qa('[role="radio"]')
  expect(kinds.map((k) => k.textContent)).toEqual(['Exam', 'Coursework'])
  expect(kinds[0].getAttribute('aria-checked')).toBe('true')
  expect(field('Name').value).toBe('')
  expect(field('Name').placeholder).toBe('Name')
  expect(field('Name').maxLength).toBe(200)
  const subject = field<HTMLSelectElement>('Subject')
  expect(subject.value).toBe('')
  expect([...subject.options].map((o) => o.textContent)).toEqual(['None', 'CSC1101', 'CSC1102'])
  expect(field('Date and time').type).toBe('datetime-local')
  expect(field('Date and time').value).toBe('2026-12-10T09:00')
  const length = field('Length (minutes)')
  expect([length.type, length.min, length.max, length.placeholder, length.value]).toEqual(['number', '0', '1440', 'Optional', ''])
  expect([field('Location').maxLength, field('Location').placeholder]).toEqual([200, 'Optional'])
  const notes = field<HTMLTextAreaElement>('Notes')
  expect([notes.tagName, notes.maxLength, notes.placeholder]).toEqual(['TEXTAREA', 2000, 'Optional'])
  expect(button('Delete entry')).toBeUndefined()
  // Name has the focus once the sheet has settled (after 60 ms).
  await advance(60)
  expect(document.activeElement).toBe(field('Name'))
})

test('Add posts the entry with the local time, the subject, the length, the place and the trimmed notes, and closes', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Name'), '  Databases  ')
  await type(field<HTMLSelectElement>('Subject'), 's2')
  await type(field('Date and time'), '2026-12-18T13:15')
  await type(field('Length (minutes)'), '90')
  await type(field('Location'), ' Hall B ')
  await type(field<HTMLTextAreaElement>('Notes'), ' Calculator allowed ')
  await click(button('Add')!)
  await settle()
  expect(sent()).toEqual([
    { method: 'POST', path: '/api/exams', body: { kind: 'exam', name: 'Databases', at: at(18, 13, 15), subjectId: 's2', location: 'Hall B', durationMin: 90, notes: 'Calculator allowed' } },
  ])
  expect(sheet()).toBeNull()
  expect(rowNames('.exams-upcoming')).toContain('Databases')
})

test('a blank length is sent as null, and a subject left on None as null', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Name'), 'Quiz')
  await click(button('Add')!)
  await settle()
  expect(sent()[0].body).toEqual({ kind: 'exam', name: 'Quiz', at: at(10, 9), subjectId: null, location: '', durationMin: null, notes: '' })
})

test('Enter in the name adds the entry', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Name'), 'Quiz')
  await act(async () => { field('Name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await settle()
  expect(sent()).toHaveLength(1)
})

test('Coursework says Due, hides Length and Location, and posts no place or length even if they were typed first', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Length (minutes)'), '90')
  await type(field('Location'), 'Hall B')
  await click(qa('[role="radio"]').find((r) => r.textContent === 'Coursework')!)
  expect(field('Due').type).toBe('datetime-local')
  expect(field('Date and time')).toBeNull()
  expect(field('Length (minutes)')).toBeNull()
  expect(field('Location')).toBeNull()
  expect(field('Notes')).toBeTruthy()
  await type(field('Name'), 'Report')
  await click(button('Add')!)
  await settle()
  expect(sent()[0].body).toEqual({ kind: 'coursework', name: 'Report', at: at(10, 9), subjectId: null, location: '', durationMin: null, notes: '' })
})

test('without a name or a date it sends nothing, says nothing and focuses the field', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Name'), '   ')
  await click(button('Add')!)
  expect(sent()).toHaveLength(0)
  expect(toast()).toBe('')
  expect(document.activeElement).toBe(field('Name'))
  await type(field('Name'), 'Quiz')
  await type(field('Date and time'), '')
  await click(button('Add')!)
  expect(sent()).toHaveLength(0)
  expect(toast()).toBe('')
  expect(document.activeElement).toBe(field('Date and time'))
})

test('a refused save keeps the sheet and everything typed, shows why in a toast, and can be tried again', async () => {
  await open()
  await click(button('Add entry')!)
  await type(field('Name'), 'Databases')
  await type(field('Length (minutes)'), '1.5')
  await type(field('Location'), 'Hall B')
  await type(field<HTMLTextAreaElement>('Notes'), 'Bring a pen')
  refusal = 'The length must be a whole number of minutes from 0 to 1440.'
  await click(button('Add')!)
  await settle()
  expect(toast()).toBe(refusal)
  expect(sheet()).not.toBeNull()
  expect([field('Name').value, field('Length (minutes)').value, field('Location').value, field<HTMLTextAreaElement>('Notes').value]).toEqual(['Databases', '1.5', 'Hall B', 'Bring a pen'])
  expect(button('Add')!.disabled).toBe(false)
  refusal = null
  await type(field('Length (minutes)'), '90')
  await click(button('Add')!)
  await settle()
  expect(sent()).toHaveLength(2)
  expect(sheet()).toBeNull()
})

test('Cancel closes without sending', async () => {
  await open()
  await click(button('Add entry')!)
  await click(button('Cancel')!)
  expect(sheet()).toBeNull()
  expect(sent()).toHaveLength(0)
})

/* ---------- An existing entry ---------- */

const rowOf = (name: string) => qa('.exam-row').find((r) => r.querySelector('.exam-name')?.textContent === name)!
const openRow = async (name: string) => click(rowOf(name).querySelector('.exam-open')!)

test('a row opens the entry for editing with everything filled in, and Done patches it', async () => {
  await open()
  await openRow('Algorithms')
  expect(text('[role="dialog"] h2')).toBe('Edit entry')
  expect(button('Done')).toBeTruthy()
  expect(button('Add')).toBeUndefined()
  expect(qa('[role="radio"]').map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  expect(field('Name').value).toBe('Algorithms')
  expect(field<HTMLSelectElement>('Subject').value).toBe('s1')
  expect(field('Date and time').value).toBe('2026-12-15T09:30')
  expect(field('Length (minutes)').value).toBe('113')
  expect(field('Location').value).toBe('Hall A')
  expect(field<HTMLTextAreaElement>('Notes').value).toBe('Bring ID')
  expect(button('Delete entry')).toBeTruthy()
  await type(field('Name'), 'Algorithms and data')
  await type(field('Length (minutes)'), '')
  await click(button('Done')!)
  await settle()
  expect(sent()).toEqual([
    { method: 'PATCH', path: '/api/exams/Algorithms', body: { kind: 'exam', name: 'Algorithms and data', at: at(15, 9, 30), subjectId: 's1', location: 'Hall A', durationMin: null, notes: 'Bring ID' } },
  ])
  expect(sheet()).toBeNull()
})

test('an entry keeps its exact time when only something else is changed', async () => {
  const exact = at(15, 9, 30) + 25_000
  await open({ exams: [exam('Exact', { at: exact })] })
  await openRow('Exact')
  await type(field<HTMLTextAreaElement>('Notes'), 'Hi')
  await click(button('Done')!)
  await settle()
  expect(sent()[0].body.at).toBe(exact)
})

test('an entry whose subject was deleted shows None', async () => {
  await open()
  await click(button('Show 2 past entries')!)
  await openRow('Old essay')
  expect(field<HTMLSelectElement>('Subject').value).toBe('')
  expect(qa('[role="radio"]').map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true'])
  expect(field('Due')).toBeTruthy()
})

test('Delete entry asks first; Cancel goes back to the sheet with what was typed', async () => {
  await open()
  await openRow('Algorithms')
  await type(field('Name'), 'Changed')
  await click(button('Delete entry')!)
  const alert = q('[role="alertdialog"]')!
  expect(alert.querySelector('h2')?.textContent).toBe('Delete “Algorithms”?')
  expect(alert.querySelector('p')?.textContent).toBe('It’s removed from GetFlashed and Blank too.')
  await click([...alert.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!)
  expect(q('[role="alertdialog"]')).toBeNull()
  expect(field('Name').value).toBe('Changed')
  expect(sent()).toHaveLength(0)
})

test('confirming the delete sends it and closes both', async () => {
  await open()
  await openRow('Algorithms')
  await click(button('Delete entry')!)
  await click([...q('[role="alertdialog"]')!.querySelectorAll('button')].find((b) => b.textContent === 'Delete')!)
  await settle()
  expect(sent()).toEqual([{ method: 'DELETE', path: '/api/exams/Algorithms', body: {} }])
  expect(q('[role="alertdialog"]')).toBeNull()
  expect(sheet()).toBeNull()
  expect(rowNames('.exams-upcoming')).toEqual(['Running', 'Practical 2'])
})

test('an entry deleted elsewhere closes its sheet', async () => {
  await open()
  await openRow('Algorithms')
  expect(sheet()).not.toBeNull()
  server = { ...server, rev: 2, exams: server.exams.filter((e) => e.id !== 'Algorithms') }
  await advance(30_000)
  expect(sheet()).toBeNull()
})

test('a poll that brings new data leaves what was typed in an open sheet alone', async () => {
  await open()
  await openRow('Algorithms')
  await type(field('Name'), 'Mine')
  server = { ...server, rev: 2, exams: server.exams.map((e) => (e.id === 'Algorithms' ? { ...e, name: 'Theirs' } : e)) }
  await advance(30_000)
  expect(field('Name').value).toBe('Mine')
})

/* ---------- From Summary ---------- */

test('on Summary the rows of Exams and coursework are buttons that open the entry for editing', async () => {
  await open({}, '/')
  const rows = qa('.exams-card .exam-row')
  expect(qa('.exams-card .exam-open').every((b) => b.tagName === 'BUTTON')).toBe(true)
  await click(rows.find((r) => r.querySelector('.exam-name')?.textContent === 'Practical 2')!.querySelector('.exam-open')!)
  expect(text('[role="dialog"] h2')).toBe('Edit entry')
  expect(field('Name').value).toBe('Practical 2')
  expect(field('Due').value).toBe('2026-12-11T15:00')
  await click(button('Cancel')!)
  expect(sheet()).toBeNull()
  expect(window.location.pathname).toBe('/')
})

/* ---------- The tick ---------- */

test('coursework has a tick button beside its open button, not pressed; an exam has none, only its dot', async () => {
  await open()
  const row = rowOf('Practical 2')
  const tick = row.querySelector('button.exam-tick') as HTMLButtonElement
  expect(tick.getAttribute('aria-label')).toBe('Mark Practical 2 as completed')
  expect(tick.getAttribute('aria-pressed')).toBe('false')
  expect(tick.querySelector('svg')).toBeNull()
  expect(tick.style.getPropertyValue('--tick')).toBe('#2fb39a')
  expect(row.querySelectorAll('button')).toHaveLength(2)
  expect(tick.closest('button.exam-open')).toBeNull()
  expect(row.classList.contains('done')).toBe(false)
  const exam = rowOf('Algorithms')
  expect(exam.querySelector('.exam-tick')).toBeNull()
  expect(exam.querySelector('.exam-dot')).not.toBeNull()
  expect(exam.querySelectorAll('button')).toHaveLength(1)
})

test('the tick sends done: true, and the row greys, says Completed, and stays in Upcoming in date order', async () => {
  await open()
  await click(rowOf('Practical 2').querySelector('.exam-tick')!)
  await settle()
  expect(sent()).toEqual([{ method: 'PATCH', path: '/api/exams/Practical%202', body: { done: true } }])
  expect(sheet()).toBeNull()
  const row = rowOf('Practical 2')
  expect(row.classList.contains('done')).toBe(true)
  expect(row.querySelector('.exam-count')?.textContent).toBe('Completed')
  expect(row.querySelector('.exam-count')?.classList.contains('soon')).toBe(false)
  expect(row.querySelector('.exam-tick svg')).not.toBeNull()
  const tick = row.querySelector('.exam-tick')!
  expect([tick.getAttribute('aria-label'), tick.getAttribute('aria-pressed')]).toEqual(['Mark Practical 2 as not completed', 'true'])
  expect(rowNames('.exams-upcoming')).toEqual(['Running', 'Practical 2', 'Algorithms'])
})

test('the tick on a done row sends done: false and the countdown comes back', async () => {
  await open({ exams: exams.map((e) => (e.id === 'Practical 2' ? { ...e, doneAt: at(8, 10) } : e)) })
  expect(rowOf('Practical 2').classList.contains('done')).toBe(true)
  await click(rowOf('Practical 2').querySelector('.exam-tick')!)
  await settle()
  expect(sent()).toEqual([{ method: 'PATCH', path: '/api/exams/Practical%202', body: { done: false } }])
  expect(rowOf('Practical 2').classList.contains('done')).toBe(false)
  expect(rowOf('Practical 2').querySelector('.exam-count')?.textContent).toBe('in 2 days')
})

test('the tick does not open the sheet, and the open button still does', async () => {
  await open()
  await click(rowOf('Practical 2').querySelector('.exam-tick')!)
  expect(sheet()).toBeNull()
  await openRow('Practical 2')
  expect(sheet()).not.toBeNull()
})

test('a done entry past its date is in the past list, still ticked and saying Completed', async () => {
  await open({ exams: exams.map((e) => (e.id === 'Old essay' ? { ...e, doneAt: at(4, 10) } : e)) })
  await click(button('Show 2 past entries')!)
  const row = rowOf('Old essay')
  expect(row.classList.contains('past')).toBe(true)
  expect(row.classList.contains('done')).toBe(true)
  expect(row.querySelector('.exam-count')?.textContent).toBe('Completed')
  expect(row.querySelector('.exam-tick')?.getAttribute('aria-pressed')).toBe('true')
  // The past entry that is not done still says Past.
  expect(rowOf('Past paper').querySelector('.exam-count')?.textContent).toBe('Past')
})

test('a refused tick shows why and leaves the row as it was', async () => {
  await open()
  refusal = 'Only coursework can be marked done.'
  await click(rowOf('Practical 2').querySelector('.exam-tick')!)
  await settle()
  expect(toast()).toBe(refusal)
  expect(rowOf('Practical 2').classList.contains('done')).toBe(false)
})

test('the sheet of coursework has a Mark as completed switch showing doneAt; an exam sheet has none', async () => {
  await open({ exams: exams.map((e) => (e.id === 'Practical 2' ? { ...e, doneAt: at(8, 10) } : e)) })
  await openRow('Practical 2')
  const on = field<HTMLButtonElement>('Mark as completed')
  expect([on.getAttribute('role'), on.getAttribute('aria-checked')]).toEqual(['switch', 'true'])
  // Named apart from the save button, so only one control in the sheet is called Done.
  expect(field('Done')).toBeNull()
  expect(qa('[role="dialog"] button').filter((b) => b.textContent?.trim() === 'Done')).toHaveLength(1)
  await click(button('Cancel')!)
  await openRow('Running')
  expect(field('Mark as completed')).toBeNull()
  expect(qa('[role="switch"]')).toHaveLength(0)
})

test('toggling the Mark as completed switch and saving sends done; leaving it alone sends no done', async () => {
  await open()
  await openRow('Practical 2')
  expect(field('Mark as completed').getAttribute('aria-checked')).toBe('false')
  await click(field('Mark as completed'))
  expect(field('Mark as completed').getAttribute('aria-checked')).toBe('true')
  await click(button('Done')!)
  await settle()
  expect(sent()).toHaveLength(1)
  expect(sent()[0].body).toMatchObject({ kind: 'coursework', name: 'Practical 2', done: true })
  expect(rowOf('Practical 2').classList.contains('done')).toBe(true)
  await openRow('Practical 2')
  await type(field<HTMLTextAreaElement>('Notes'), 'Changed')
  await click(button('Done')!)
  await settle()
  expect('done' in sent()[1].body).toBe(false)
  await openRow('Practical 2')
  await click(field('Mark as completed'))
  await click(button('Done')!)
  await settle()
  expect(sent()[2].body.done).toBe(false)
})

test('switching the kind to Exam hides the Mark as completed switch and sends no done, even for a done entry', async () => {
  await open({ exams: exams.map((e) => (e.id === 'Practical 2' ? { ...e, doneAt: at(8, 10) } : e)) })
  await openRow('Practical 2')
  await click(qa('[role="radio"]').find((r) => r.textContent === 'Exam')!)
  expect(field('Mark as completed')).toBeNull()
  await click(button('Done')!)
  await settle()
  expect(sent()[0].body.kind).toBe('exam')
  expect('done' in sent()[0].body).toBe(false)
})

test('a new entry has no Mark as completed switch', async () => {
  await open()
  await click(button('Add entry')!)
  await click(qa('[role="radio"]').find((r) => r.textContent === 'Coursework')!)
  expect(field('Mark as completed')).toBeNull()
})
