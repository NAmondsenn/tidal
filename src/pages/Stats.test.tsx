import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import appCss from '../styles/app.css?raw'
import { resetStoreForTests } from '../lib/store'
import type { Session, StudyState, Subject, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00, the first study on Monday 23 November ---------- */

const at = (d: number, h: number, m = 0, month = 11) => new Date(2026, month, d, h, m).getTime()
const nov = (d: number, h: number, m = 0) => at(d, h, m, 10)
const NOW = at(9, 14)

const subjects: Subject[] = [
  { id: 's1', name: 'CSC2031', color: '#34c759' },
  { id: 's2', name: 'CSC2032', color: '#2fb39a' },
  { id: 's3', name: 'Old module', color: '#ff5fa2', deletedAt: at(1, 9) },
  { id: 's4', name: 'Other Work', color: '#9f7aea' },
]
const session = (id: string, subjectId: string, startTime: number, duration: number, source: string | null = null, detail: string | null = null): Session =>
  ({ id, subjectId, startTime, endTime: startTime + duration * 1000, duration, source, detail })
const sessions: Session[] = [
  session('a', 's1', nov(23, 10), 10800), // Monday, 3h: the longest, goal met
  session('b', 's1', nov(24, 10), 7200, 'notes', 'Lecture 4'), // goal met
  session('c', 's2', nov(25, 9), 3600, 'manual'),
  session('d', 's1', nov(25, 14), 3600, 'flashcards'), // Wednesday 25th: 2h, goal met: three days in a row
  session('e', 's1', at(7, 10), 7200), // Monday 7 December, goal met
  session('f', 's2', at(8, 10), 5400),
  session('g', 's1', at(8, 15), 1800), // Tuesday: 2h, goal met
  session('h', 's1', at(9, 9), 2700, 'manual'),
  session('i', 's3', at(9, 11), 900, 'notes'),
  session('j', 'gone', at(9, 12), 600),
]
// Total 43,800s (12h 10m) over six days and three weeks. s1 33,300 · s2 9,000 · s3 900 · gone 600.
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }

const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/* ---------- A pretend server that keeps the sessions ---------- */

let server: StudyState
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
  if (url === '/api/me') return reply(200, { user: me })
  if (url === '/api/state') return reply(200, server)
  if (url.startsWith('/api/state?rev=')) {
    return Number(url.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  }
  if (url.startsWith('/api/sessions/') && init?.method === 'DELETE') {
    const id = decodeURIComponent(url.slice('/api/sessions/'.length))
    server = { ...server, rev: server.rev + 1, sessions: server.sessions.filter((s) => s.id !== id) }
    return reply(200, server)
  }
  if (url.startsWith('/api/sessions/') && init?.method === 'PATCH') {
    const id = decodeURIComponent(url.slice('/api/sessions/'.length))
    const body = JSON.parse(init.body as string) as { durationMins?: number }
    const duration = body.durationMins ? body.durationMins * 60 : undefined
    server = { ...server, rev: server.rev + 1, sessions: server.sessions.map((s) => (s.id === id && duration ? { ...s, duration } : s)) }
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})
const patches = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'PATCH').map((c) => ({ url: c[0] as string, body: JSON.parse(c[1].body as string) }))
const deletes = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'DELETE').map((c) => c[0] as string)

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)]
const button = (text: string) => qa('button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const text = (sel: string) => q(sel)?.textContent ?? ''
const cell = (label: string) => qa('.cal-day').find((c) => c.getAttribute('aria-label')?.startsWith(label)) as HTMLButtonElement
const prev = () => q<HTMLButtonElement>('button[aria-label="Previous month"]')!
const next = () => q<HTMLButtonElement>('button[aria-label="Next month"]')!

async function open(state: Partial<StudyState> = {}) {
  server = { rev: 1, journey: NEW_JOURNEY, subjects, exams: [], sessions, timer: idle, settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 }, ...state }
  window.history.replaceState(null, '', '/stats')
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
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

/* ---------- The page and the highlights ---------- */

test('Stats is "All time" over the title, then four highlights, the calendar, Subjects, By weekday and All weeks on the three-column grid', async () => {
  await open()
  expect(text('.page-head .eyebrow')).toBe('All time')
  expect(text('.page-head h1')).toBe('Stats')
  const grid = q('.summary-grid')!
  expect([...grid.children].map((c) => ['page-head', 'stats-highlights', 'stats-calendar', 'stats-side', 'stats-weeks'].find((n) => c.classList.contains(n)))).toEqual(
    ['page-head', 'stats-highlights', 'stats-calendar', 'stats-side', 'stats-weeks'])
  // Subjects and By weekday share one right-hand column wrapper, in that order.
  expect([...q('.stats-side')!.children].map((c) => ['stats-subjects', 'stats-weekday'].find((n) => c.classList.contains(n)))).toEqual(['stats-subjects', 'stats-weekday'])
  expect(q('.stats-calendar')!.classList.contains('span-2')).toBe(true)
  expect(q('.stats-highlights')!.classList.contains('card')).toBe(true)
  expect(qa('.stats-highlights .card')).toHaveLength(0)
  const cards = qa('.stats-highlights .highlight')
  expect(cards.map((c) => c.querySelector('.small-label')?.textContent)).toEqual(['Total time', 'Days studied', 'Best streak', 'Longest session'])
  expect(cards.map((c) => c.querySelector('.big-number')?.textContent)).toEqual(['12h 10m', '6 days', '3 days', '3h'])
})

test('the highlights count the running timer: total, days studied and the longest session', async () => {
  const running: Timer = { ...idle, active: true, subjectId: 's4', startedAt: NOW - 4 * 3600_000, elapsedMs: 4 * 3600_000, source: null }
  await open({ timer: running, sessions: sessions.filter((s) => s.id !== 'j' && s.id !== 'h') })
  // 43,800 - 600 - 2,700 + 4h = 54,900s; the timer started today, which already has study: still six days.
  expect(qa('.highlight .big-number').map((c) => c.textContent)).toEqual(['15h 15m', '6 days', '3 days', '4h'])
})

test('one day is "1 day", not "1 days"', async () => {
  await open({ sessions: [session('x', 's1', at(9, 9), 7200)] })
  expect(qa('.highlight .big-number').map((c) => c.textContent)).toEqual(['2h', '1 day', '1 day', '2h'])
})

/* ---------- The calendar ---------- */

test('the calendar shows the month, its sum-up line, the weekdays Monday first, and each day as studied, goal met, today or still to come', async () => {
  await open()
  expect(text('.stats-calendar h3')).toBe('December 2026')
  expect(text('.cal-sub')).toBe('3 days studied · 5h 10m · avg 1h 43m a day')
  expect(qa('.cal-weekdays span').map((s) => s.textContent)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S'])
  const days = qa('.cal-day')
  expect(days).toHaveLength(31)
  // 1 December 2026 is a Tuesday: one blank cell before it.
  expect(qa('.cal-grid .cal-blank')).toHaveLength(1)
  expect(cell('Monday 7 December').classList.contains('met')).toBe(true)
  expect(cell('Tuesday 8 December').classList.contains('met')).toBe(true)
  const today = cell('Wednesday 9 December')
  expect(today.classList.contains('studied')).toBe(true)
  expect(today.classList.contains('met')).toBe(false)
  expect(today.classList.contains('today')).toBe(true)
  expect(today.classList.contains('selected')).toBe(true)
  expect(today.getAttribute('aria-label')).toBe('Wednesday 9 December: 1h 10m')
  expect(cell('Wednesday 2 December').getAttribute('aria-label')).toBe('Wednesday 2 December: no study')
  expect(cell('Wednesday 2 December').classList.contains('studied')).toBe(false)
  const future = cell('Thursday 10 December')
  expect(future.classList.contains('future')).toBe(true)
  expect(future.disabled).toBe(true)
  expect(qa('.cal-legend span').map((s) => s.textContent)).toEqual(['None', 'Studied', 'Goal met'])
})

test('a month with no study says so', async () => {
  await open({ sessions: [session('x', 's1', nov(20, 10), 3600)] })
  expect(text('.cal-sub')).toBe('No study logged this month')
})

test('the months go back to the first session and forward to this month, and Today comes back', async () => {
  await open()
  expect(next().disabled).toBe(true)
  expect(prev().disabled).toBe(false)
  expect(button('Today')).toBeUndefined()
  await click(prev())
  expect(text('.stats-calendar h3')).toBe('November 2026')
  expect(prev().disabled).toBe(true) // the first session was in November
  expect(next().disabled).toBe(false)
  expect(text('.cal-sub')).toBe('3 days studied · 7h · avg 2h 20m a day')
  // 1 November 2026 is a Sunday: six blanks.
  expect(qa('.cal-grid .cal-blank')).toHaveLength(6)
  expect(qa('.cal-day').filter((c) => (c as HTMLButtonElement).disabled)).toHaveLength(0)
  await click(prev()) // refused at the limit
  expect(text('.stats-calendar h3')).toBe('November 2026')
  await click(button('Today')!)
  expect(text('.stats-calendar h3')).toBe('December 2026')
  expect(button('Today')).toBeUndefined()
  expect(cell('Wednesday 9 December').classList.contains('selected')).toBe(true)
  await click(prev())
  await click(next())
  expect(text('.stats-calendar h3')).toBe('December 2026')
  expect(button('Today')).toBeUndefined()
})

test('with no sessions at all both arrows are off, the first month being this one', async () => {
  await open({ sessions: [] })
  expect(prev().disabled).toBe(true)
  expect(next().disabled).toBe(true)
  expect(text('.cal-sub')).toBe('No study logged this month')
})

test('a chosen day does not outlive its month: when this month rolls over, the new month and its first day are shown', async () => {
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 30).getTime())
  await open()
  await click(cell('Sunday 20 December'))
  expect(text('.day-head h4')).toBe('Sunday 20 December')
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(text('.stats-calendar h3')).toBe('January 2027')
  expect(button('Today')).toBeUndefined()
  expect(text('.day-head h4')).toBe('Friday 1 January')
  expect(cell('Friday 1 January').classList.contains('selected')).toBe(true)
  expect(qa('.cal-day.selected')).toHaveLength(1)
})

test('the highlights are one card across the grid, split by thin lines, two by two on narrower widths, with values on one line', () => {
  const rule = (css: string, selector: string) => css.match(new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*{([^}]*)}`))?.[1] ?? ''
  const media = (width: number) => appCss.slice(appCss.search(new RegExp(`@media \\(max-width: ${width}px\\)\\s*{\\s*(?:/\\*[^*]*\\*/\\s*)?\\.stats-highlights`)))
  expect(rule(appCss, '.stats-highlights')).toMatch(/grid-column:\s*1 \/ -1/)
  expect(rule(appCss, '.stats-highlights')).toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
  expect(rule(appCss, '.stats-highlights')).toMatch(/overflow:\s*hidden/)
  expect(rule(appCss, '.highlight + .highlight')).toMatch(/border-left:\s*1px solid var\(--card-border\)/)
  expect(appCss).toMatch(/\.highlight \.big-number,\s*\.highlight \.small-label\s*{[^}]*white-space:\s*nowrap/)
  const narrow = media(880)
  expect(narrow).toMatch(/\.stats-highlights\s*{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/)
  expect(narrow).toMatch(/\.highlight:nth-child\(odd\)\s*{[^}]*border-left:\s*0/)
  expect(narrow).toMatch(/\.highlight:nth-child\(n \+ 3\)\s*{[^}]*border-top:\s*1px solid var\(--card-border\)/)
  expect(appCss).toMatch(/@media \(max-width: 640px\)\s*{\s*[^{}]*\n\s*\.highlight\s*{[^}]*flex-direction:\s*column/)
})

test('beside the calendar Subjects keeps to its content and By weekday takes the rest of one right-hand column, which is plain flow on narrow widths', () => {
  const rule = (css: string, selector: string) => css.match(new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*{([^}]*)}`))?.[1] ?? ''
  const calendar = rule(appCss, '.stats-calendar')
  expect(calendar).not.toMatch(/grid-row:\s*span/)
  const side = rule(appCss, '.stats-side')
  expect(side).toMatch(/display:\s*flex/)
  expect(side).toMatch(/flex-direction:\s*column/)
  expect(side).toMatch(/gap:\s*20px/)
  expect(rule(appCss, '.stats-subjects')).toMatch(/flex:\s*none/)
  expect(rule(appCss, '.stats-side .stats-weekday')).toMatch(/flex:\s*1 1 auto/)
  const chart = rule(appCss, '.stats-weekday .weekday-chart')
  expect(chart).toMatch(/flex:\s*1 1 120px/)
  expect(chart).toMatch(/min-height:\s*120px/)
  expect(chart).toMatch(/height:\s*auto/)
  const narrow = appCss.slice(appCss.search(/@media \(max-width: 880px\)\s*{\s*(?:\/\*[^*]*\*\/\s*)?\.stats-highlights/))
  expect(narrow).toMatch(/\.stats-side\s*{[^}]*display:\s*contents/)
})

/* ---------- A day's detail ---------- */

test("today's detail shows the day, its total, the time on each subject and its sessions, oldest first", async () => {
  await open()
  const detail = q('.day-detail')!
  expect(detail.querySelector('.day-head h4')?.textContent).toBe('Wednesday 9 December')
  expect(detail.querySelector('.day-head .day-total')?.textContent).toBe('1h 10m')
  const per = qa('.day-subject')
  expect(per.map((r) => r.querySelector('.day-subject-name')?.textContent)).toEqual(['CSC2031', 'Old module', 'Deleted subject'])
  expect(per.map((r) => r.querySelector('.day-subject-time')?.textContent)).toEqual(['45m', '15m', '10m'])
  expect(text('.day-sessions h5')).toBe('3 sessions')
  const rows = qa('.day-session')
  expect(rows.map((r) => r.querySelector('.session-time')?.textContent)).toEqual(['09:00', '11:00', '12:00'])
  expect(rows.map((r) => r.querySelector('.session-name')?.textContent)).toEqual(['CSC2031', 'Old module', 'Deleted subject'])
  expect(rows.map((r) => r.querySelector('.session-source')?.textContent)).toEqual(['Added by hand', 'Notes', 'Tidal'])
  expect(rows.map((r) => r.querySelector('.session-length')?.textContent)).toEqual(['45m', '15m', '10m'])
})

test('a session says where it came from: by hand, Notes with its detail, GetFlashed, Blank, or Tidal', async () => {
  await open()
  await click(prev())
  await click(cell('Tuesday 24 November'))
  expect(text('.day-sessions h5')).toBe('1 session')
  expect(text('.session-source')).toBe('Notes · Lecture 4')
  await click(cell('Wednesday 25 November'))
  expect(text('.day-head h4')).toBe('Wednesday 25 November')
  expect(qa('.day-session .session-source').map((s) => s.textContent)).toEqual(['Added by hand', 'GetFlashed'])
  await click(cell('Monday 23 November'))
  expect(text('.session-source')).toBe('Tidal')
  // A session from before sources were recorded counts as Tidal's, with or without the field.
  const bare: Session = session('z', 's1', nov(26, 10), 600)
  delete bare.source
  await act(async () => { server = { ...server, rev: 2, sessions: [...server.sessions, bare] }; await vi.advanceTimersByTimeAsync(6000) })
  await click(cell('Thursday 26 November'))
  expect(text('.session-source')).toBe('Tidal')
  // A session timed from Blank is Blank's, with what it says.
  const fromBlank: Session = session('y', 's1', nov(27, 10), 600, 'blank', 'Week 2')
  await act(async () => { server = { ...server, rev: 3, sessions: [...server.sessions, fromBlank] }; await vi.advanceTimersByTimeAsync(6000) })
  await click(cell('Friday 27 November'))
  expect(text('.session-source')).toBe('Blank · Week 2')
})

test('a day with no study says "Nothing logged this day." and has no session list', async () => {
  await open()
  await click(cell('Wednesday 2 December'))
  expect(cell('Wednesday 2 December').classList.contains('selected')).toBe(true)
  expect(cell('Wednesday 9 December').classList.contains('selected')).toBe(false)
  expect(text('.day-head h4')).toBe('Wednesday 2 December')
  expect(text('.day-head .day-total')).toBe('0m')
  expect(text('.day-detail')).toContain('Nothing logged this day.')
  expect(q('.day-sessions')).toBeNull()
  expect(qa('.day-subject')).toHaveLength(0)
})

test('another month shows "Pick a day to see what you studied." until a day is chosen, and the month change clears the choice', async () => {
  await open()
  await click(prev())
  expect(text('.day-detail')).toContain('Pick a day to see what you studied.')
  expect(button('Add session')).toBeUndefined()
  await click(cell('Tuesday 24 November'))
  expect(text('.day-detail')).not.toContain('Pick a day')
  await click(next())
  // Back in the month that holds today: today is the chosen day again.
  expect(text('.day-head h4')).toBe('Wednesday 9 December')
  await click(cell('Tuesday 8 December'))
  await click(prev())
  await click(next())
  expect(text('.day-head h4')).toBe('Wednesday 9 December')
})

test('Today in another month goes back to this month and its day', async () => {
  await open()
  await click(prev())
  await click(cell('Monday 23 November'))
  await click(button('Today')!)
  expect(text('.stats-calendar h3')).toBe('December 2026')
  expect(text('.day-head h4')).toBe('Wednesday 9 December')
})

test('Add session on a day opens the sheet on that day', async () => {
  await open()
  await click(cell('Tuesday 8 December'))
  await click(button('Add session')!)
  const sheet = q('[role="dialog"]')!
  expect(sheet.querySelector('h2')?.textContent).toBe('Add session')
  expect((sheet.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('2026-12-08')
})

test('with no kept subject, Add session opens a new subject', async () => {
  await open({ subjects: subjects.map((s) => ({ ...s, deletedAt: 1 })) })
  await click(button('Add session')!)
  expect(q('[role="dialog"] h2')?.textContent).toBe('New subject')
  expect(window.location.pathname).toBe('/stats')
})

/* ---------- Editing and deleting a session ---------- */

const sheetField = (label: string) => {
  const l = [...document.querySelectorAll<HTMLLabelElement>('[role="dialog"] label')].find((x) => x.textContent?.trim() === label)
  return (l?.htmlFor ? document.getElementById(l.htmlFor) : document.querySelector(`[role="dialog"] [aria-label="${label}"]`)) as HTMLInputElement
}
async function type(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  await act(async () => { el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const alertButton = (label: string) => qa('[role="alertdialog"] button').find((b) => b.textContent === label)!
const dialogButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent?.trim() === label)

test('every session row is a button, and there is no × any more', async () => {
  await open()
  const rows = qa('.day-session')
  expect(rows.map((r) => r.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON'])
  expect(q('button[aria-label="Delete session"]')).toBeNull()
  expect(q('.session-delete')).toBeNull()
})

test('a row’s name says when, which subject, where it came from and how long, and that it opens an editor', async () => {
  await open()
  expect(qa('.day-session').map((r) => r.getAttribute('aria-label'))).toEqual([
    '09:00 CSC2031, Added by hand, 45m, edit', '11:00 Old module, Notes, 15m, edit', '12:00 Deleted subject, Tidal, 10m, edit',
  ])
})

test('a row opens the edit sheet with that session’s subject, date, start and length', async () => {
  await open()
  await click(qa('.day-session')[1]) // 11:00, Old module, 15 minutes, Notes
  expect(q('[role="dialog"] h2')?.textContent).toBe('Edit session')
  expect((document.querySelector('[role="dialog"] select') as HTMLSelectElement).value).toBe('s3')
  expect(sheetField('Date').value).toBe('2026-12-09')
  expect(sheetField('Start time').value).toBe('11:00')
  expect([sheetField('Hours').value, sheetField('Minutes').value]).toEqual(['0', '15'])
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Islands count at most this session's original length.")
})

test('a session added by hand opens without the islands line', async () => {
  await open()
  await click(qa('.day-session')[0]) // 09:00, by hand
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Islands count')
})

test('a timed session of an odd length, opened and saved untouched, sends nothing', async () => {
  // 90 s is shown as 2 minutes and 1h 29m 40s as 1h 30m; neither counts as a change of length.
  await open({ sessions: [session('o', 's1', at(9, 9), 90, 'notes'), session('p', 's1', at(9, 10), 5380, 'flashcards')] })
  await click(qa('.day-session')[0])
  expect([sheetField('Hours').value, sheetField('Minutes').value]).toEqual(['0', '2'])
  await click(dialogButton('Save')!)
  await settle()
  expect(q('[role="dialog"]')).toBeNull()
  await click(qa('.day-session')[1])
  expect([sheetField('Hours').value, sheetField('Minutes').value]).toEqual(['1', '30'])
  await click(dialogButton('Save')!)
  await settle()
  expect(q('[role="dialog"]')).toBeNull()
  expect(patches()).toEqual([])
})

test('Save sends only what changed, and the day follows the server’s reply', async () => {
  await open()
  await click(qa('.day-session')[0])
  await type(sheetField('Minutes'), '30')
  await click(dialogButton('Save')!)
  await settle()
  expect(patches()).toEqual([{ url: '/api/sessions/h', body: { durationMins: 30 } }])
  expect(q('[role="dialog"]')).toBeNull()
  expect(qa('.day-session .session-length')[0].textContent).toBe('30m')
})

test('deleting from the sheet asks first, in UK dates, and posts DELETE /sessions/:id only on Delete, then the day, the totals and the list follow', async () => {
  await open()
  await click(qa('.day-session')[0])
  await click(dialogButton('Delete session')!)
  const alert = q('[role="alertdialog"]')!
  expect(alert.querySelector('h2')?.textContent).toBe('Delete this session?')
  expect(alert.querySelector('p')?.textContent).toBe('CSC2031, 45m on 9 Dec. It comes out of your totals.')
  // Cancel posts nothing and leaves the sheet.
  await click(alertButton('Cancel'))
  expect(q('[role="alertdialog"]')).toBeNull()
  expect(deletes()).toEqual([])
  expect(q('[role="dialog"] h2')?.textContent).toBe('Edit session')

  await click(dialogButton('Delete session')!)
  await click(qa('[role="alertdialog"] button').find((b) => b.textContent === 'Delete')!)
  await settle()
  expect(q('[role="alertdialog"]')).toBeNull()
  expect(q('[role="dialog"]')).toBeNull()
  expect(deletes()).toEqual(['/api/sessions/h'])
  expect(qa('.day-session')).toHaveLength(2)
  expect(text('.day-head .day-total')).toBe('25m')
  expect(qa('.highlight .big-number')[0].textContent).toBe('11h 25m')
})

test('a timed session (Notes, GetFlashed or Tidal) can be deleted the same way', async () => {
  await open()
  await click(qa('.day-session')[2]) // 12:00, Tidal's own timer
  await click(dialogButton('Delete session')!)
  await click(qa('[role="alertdialog"] button').find((b) => b.textContent === 'Delete')!)
  await settle()
  expect(deletes()).toEqual(['/api/sessions/j'])
  expect(qa('.day-session')).toHaveLength(2)
})

test('an unknown subject is called "Deleted subject" in the question, and a deleted one keeps its name', async () => {
  await open({ sessions: [session('m', 'gone', at(9, 9), 600, 'manual'), session('n', 's3', at(9, 10), 900, 'manual')] })
  await click(qa('.day-session')[0])
  await click(dialogButton('Delete session')!)
  expect(text('[role="alertdialog"] p')).toBe('Deleted subject, 10m on 9 Dec. It comes out of your totals.')
  await click(alertButton('Cancel'))
  await click(dialogButton('Cancel')!)
  await click(qa('.day-session')[1])
  await click(dialogButton('Delete session')!)
  expect(text('[role="alertdialog"] p')).toBe('Old module, 15m on 9 Dec. It comes out of your totals.')
})

/* ---------- Subjects and By weekday ---------- */

test('Subjects, all time: every subject with time, deleted ones under their own name, longest first, with bars and shares', async () => {
  await open()
  const card = q('.stats-subjects')!
  expect(card.querySelector('h3')?.textContent).toBe('Subjects')
  expect(card.textContent).toContain('All time')
  const rows = qa('.stats-subjects .subject-row')
  expect(rows.map((r) => r.querySelector('.subject-name')?.textContent)).toEqual(['CSC2031', 'CSC2032', 'Old module', 'Deleted subject'])
  expect(rows.map((r) => r.querySelector('.subject-time')?.textContent)).toEqual(['9h 15m', '2h 30m', '15m', '10m'])
  expect(rows.map((r) => r.querySelector('.subject-share')?.textContent)).toEqual(['76%', '21%', '2%', '1%'])
  const fills = rows.map((r) => (r.querySelector('.subject-fill') as HTMLElement).style)
  expect(fills[0].width).toBe('100%')
  expect(parseFloat(fills[1].width)).toBeCloseTo((9000 / 33300) * 100, 1)
  expect(fills[0].background).toBe('rgb(52, 199, 89)')
  expect(fills[2].background).toBe('rgb(255, 95, 162)')
  expect(fills[3].background).toBe('rgb(142, 142, 147)')
})

test('Subjects says so when nothing has been logged', async () => {
  await open({ sessions: [] })
  expect(text('.stats-subjects')).toContain('No study time logged yet.')
  expect(qa('.stats-subjects .subject-row')).toHaveLength(0)
})

test('By weekday: seven bars from Monday, the most-studied weekday named and marked', async () => {
  await open()
  const card = q('.stats-weekday')!
  expect(card.querySelector('h3')?.textContent).toBe('By weekday')
  expect(card.textContent).toContain('Most on Mondays')
  const bars = qa('.stats-weekday .weekday-bar')
  expect(bars.map((b) => b.getAttribute('title'))).toEqual(['Monday: 5h', 'Tuesday: 4h', 'Wednesday: 3h 10m', 'Thursday: 0m', 'Friday: 0m', 'Saturday: 0m', 'Sunday: 0m'])
  const heights = bars.map((b) => parseFloat((b.querySelector('.weekday-fill') as HTMLElement).style.height))
  expect(heights[0]).toBe(100)
  expect(heights[1]).toBeCloseTo(80, 1)
  expect(heights[3]).toBe(0)
  expect(qa('.stats-weekday .weekday-letters span').map((s) => s.textContent)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S'])
  expect(qa('.stats-weekday .weekday-letters span').map((s) => s.classList.contains('top'))).toEqual([true, false, false, false, false, false, false])
})

test('By weekday names no day when there is no time', async () => {
  await open({ sessions: [] })
  expect(text('.stats-weekday')).not.toContain('Most on')
  expect(qa('.stats-weekday .weekday-letters .top')).toHaveLength(0)
})

/* ---------- All weeks ---------- */

test('All weeks lists every week from this one back to the first session, empty ones too, each with its goal days and total', async () => {
  await open()
  const card = q('.stats-weeks')!
  expect(card.querySelector('h3')?.textContent).toBe('All weeks (3)')
  const rows = qa('.stats-weeks .week-row')
  expect(rows.map((r) => r.querySelector('.week-row-title')?.textContent)).toEqual(['7–13 Dec', '30 Nov – 6 Dec', '23–29 Nov'])
  expect(rows.map((r) => r.querySelector('.week-row-sub')?.textContent)).toEqual(['This week · 2 of 7 goals met', '0 of 7 goals met', '3 of 7 goals met'])
  expect(rows.map((r) => r.querySelector('.week-row-total')?.textContent)).toEqual(['5h 10m', '0m', '7h'])
  const squares = rows[0].querySelectorAll('.week-row-strip i')
  expect([...squares].map((s) => (s.classList.contains('met') ? 'met' : s.classList.contains('studied') ? 'studied' : 'none'))).toEqual(
    ['met', 'met', 'studied', 'none', 'none', 'none', 'none'])
  expect(card.textContent).toContain('Tap a week to see its day-by-day breakdown.')
})

test('a week with one goal day says "1 of 7 goals met"', async () => {
  await open({ sessions: [session('x', 's1', at(7, 10), 7200)] })
  expect(text('.week-row-sub')).toBe('This week · 1 of 7 goals met')
})

test('a week row opens the week sheet for that week, and Done closes it', async () => {
  await open()
  await click(qa('.stats-weeks .week-row')[2])
  const sheet = q('[role="dialog"]')!
  expect(sheet.querySelector('h2')?.textContent).toBe('Week of 23–29 Nov')
  await click(button('Done')!)
  expect(q('[role="dialog"]')).toBeNull()
})

test('with no sessions All weeks is this week alone', async () => {
  await open({ sessions: [] })
  expect(text('.stats-weeks h3')).toBe('All weeks (1)')
  expect(qa('.stats-weeks .week-row')).toHaveLength(1)
})
