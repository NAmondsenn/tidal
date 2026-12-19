import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { resetStoreForTests } from '../lib/store'
import { applyPageZoom } from '../lib/pageZoom'
import type { Exam, Session, StudyState, Subject, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import { placeAt } from '../lib/journey'
import type { Journey } from '../lib/types'
import * as scenes from '../islands/scenes'

// The island picture's builder, wrapped so a test can count how often it draws.
vi.mock('../islands/scenes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../islands/scenes')>()
  return { ...real, islandCard: vi.fn(real.islandCard) }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00, in the week of 7–13 Dec ---------- */

const at = (d: number, h: number, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime()
const NOW = at(9, 14)

const subjects: Subject[] = [
  { id: 's1', name: 'CSC1101', color: '#34c759' },
  { id: 's2', name: 'CSC1102', color: '#2fb39a' },
  { id: 's3', name: 'Old module', color: '#ff5fa2', deletedAt: at(1, 9) },
  { id: 's4', name: 'Other Work', color: '#9f7aea' },
]
const session = (id: string, subjectId: string, startTime: number, duration: number, source: string | null = null): Session =>
  ({ id, subjectId, startTime, endTime: startTime + duration * 1000, duration, source })
const sessions: Session[] = [
  session('a', 's1', at(6, 20), 3600), // last week
  session('b', 's1', at(7, 10), 7200), // Monday: goal met
  session('c', 's2', at(8, 10), 5400),
  session('d', 's1', at(8, 15), 1800), // Tuesday: 2h, goal met
  session('e', 's1', at(9, 9), 2700),
  session('f', 's3', at(9, 11), 900), // Wednesday: 1h
]
const exam = (id: string, over: Partial<Exam>): Exam =>
  ({ id, kind: 'exam', name: id, at: NOW, subjectId: null, location: '', durationMin: null, notes: '', ...over })
const exams: Exam[] = [
  exam('Algorithms', { at: new Date(2027, 0, 13, 9, 30).getTime(), durationMin: 113, location: 'Hall A', subjectId: 's1' }),
  exam('Practical 2', { kind: 'coursework', at: at(11, 15), subjectId: 's2' }),
  exam('Long gone', { at: at(1, 9) }),
  exam('Later today', { at: at(9, 16) }),
  exam('Fifth', { at: at(28, 9) }),
  exam('Fourth', { at: at(20, 9) }),
  exam('Sixth', { at: at(30, 9) }),
]
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }

const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/* ---------- A pretend server that runs the timer ---------- */

let server: StudyState
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
const elapsed = (t: Timer, now: number) => t.elapsedMs + (t.active && !t.paused && t.startedAt !== null ? now - (t as Timer & { from: number }).from : 0)

fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
  const now = Date.now()
  if (url === '/api/me') return reply(200, { user: me })
  if (url === '/api/state') return reply(200, server)
  if (url.startsWith('/api/state?rev=')) {
    return Number(url.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  }
  if (url === '/api/timer') {
    const body = JSON.parse(init.body as string) as { action: string; subjectId?: string }
    const t = server.timer as Timer & { from: number }
    if (body.action === 'activity') {
      // The reply carries the timer as it stands now, as the server's does (a stale one would send the clock back).
      if (t.active) server = { ...server, timer: { ...t, elapsedMs: elapsed(t, now), from: now } as Timer }
      return reply(200, server)
    }
    if (body.action === 'start') server.timer = { ...idle, active: true, subjectId: body.subjectId!, startedAt: now, from: now } as Timer
    if (body.action === 'pause') server.timer = { ...t, paused: true, elapsedMs: elapsed(t, now) }
    if (body.action === 'resume') server.timer = { ...t, paused: false, from: now } as Timer
    if (body.action === 'stop') server.timer = idle
    if (body.action === 'confirm') server.timer = { ...t, elapsedMs: elapsed(t, now), checkedMs: elapsed(t, now), from: now } as Timer
    server = { ...server, rev: server.rev + 1 }
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})

const timerBodies = () =>
  fetchMock.mock.calls.filter((c) => c[0] === '/api/timer').map((c) => JSON.parse(c[1].body as string)).filter((b) => b.action !== 'activity')

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)]
const button = (text: string) => qa('button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const timerButton = (text: string) => qa('.timer-card .timer-actions button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement

function setMedia(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('640px'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

async function open(state: Partial<StudyState> = {}) {
  server = { rev: 1, journey: NEW_JOURNEY, subjects, exams, sessions, timer: idle, settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 }, ...state }
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  setMedia(false)
  resetStoreForTests()
  // What the island card last showed is kept per browser: each test starts with none, so nothing drops in on opening.
  localStorage.removeItem('tidal_seen_pieces')
  window.history.replaceState(null, '', '/')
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

/* ---------- Layout ---------- */

test('on a wide screen the Summary is two halves: the island over Today and This week; the timer, the totals, then exams beside subjects', async () => {
  applyPageZoom(2000, 1030)
  try {
    await open()
    const halves = qa('.summary-grid > .summary-half')
    expect(halves).toHaveLength(2)
    const names = (els: Element[]) => els.map((c) => c.className)
    expect(names([...halves[0].children])).toEqual(['card island-card span-2', 'summary-pair'])
    expect(names(qa('.summary-pair > *'))).toEqual(['card today-card headed', 'card week-card'])
    expect(names([...halves[1].children]).map((n) => n.split(' ')[1] ?? n)).toEqual(['timer-card', 'totals-card', 'summary-lists'])
    expect(names(qa('.summary-lists > *')).map((n) => n.split(' ')[1])).toEqual(['exams-card', 'subjects-card'])
    // Today's label sits at the top, as This week's does; the lists scroll inside their own boxes.
    expect(q('.today-card .card-head .eyebrow-small')?.textContent).toBe('TODAY')
    expect(qa('.exams-card .exam-list > .exam-row').length).toBeGreaterThan(0)
    expect(qa('.subjects-card .subject-list > .subject-row').length).toBe(qa('.subject-row').length)
    expect(q('.summary-side')).toBeNull()
  } finally {
    applyPageZoom(1024, 768)
  }
})

test('the Summary is the date and title, then the island, timer, today, this week, totals, exams and subjects, in that order', async () => {
  await open()
  const grid = q('.summary-grid')!
  expect(grid).not.toBeNull()
  // The exams and subjects sit in .summary-side, which is no box of its own (display: contents) unless the screen is wide.
  const order = qa('.summary-grid > :not(.summary-side), .summary-side > *').map((c) =>
    ['page-head', 'island-card', 'timer-card', 'today-card', 'week-card', 'totals-card', 'exams-card', 'subjects-card'].find((name) => c.classList.contains(name)))
  expect(order).toEqual(['page-head', 'island-card', 'timer-card', 'today-card', 'week-card', 'totals-card', 'exams-card', 'subjects-card'])
  expect(qa('.summary-side > *').map((c) => c.className.split(' ')[1])).toEqual(['exams-card', 'subjects-card'])
  // Two columns wide: the island and the exams; the rest one each.
  expect(qa('.span-2').map((c) => c.classList.contains('island-card') || c.classList.contains('exams-card'))).toEqual([true, true])
  expect(q('.page-head .eyebrow')?.textContent).toBe('Wednesday 9 December')
  expect(q('.page-head h1')?.textContent).toBe('Summary')
})

test('Today shows the day against the goal with what is left; This week, the totals and the subjects come from the sessions', async () => {
  await open()
  const today = q('.today-card')!
  expect(today.textContent).toContain('1h')
  expect(today.textContent).toContain('/ 2h')
  expect(q('.today-card .today-status')?.textContent).toBe('1h to go')
  const days = qa('.week-card .week-day')
  expect(days.map((d) => d.classList.contains('met'))).toEqual([true, true, false, false, false, false, false])
  expect(days[2].classList.contains('today')).toBe(true)
  expect(q('.week-card .week-line')?.textContent).toBe('5h studied · 2 of 7 goal days')
  const totals = q('.totals-card')!.textContent
  expect(totals).toContain('6h')
  expect(totals).toContain('0 days')
  expect(totals).toContain('2Weeks active')
  // Kept subjects in their order, this week's time or "none yet"; the deleted one is not listed.
  const rows = qa('.subjects-card .subject-row')
  expect(rows.map((r) => r.querySelector('.subject-name')?.textContent)).toEqual(['CSC1101', 'CSC1102', 'Other Work'])
  expect(rows.map((r) => r.querySelector('.subject-time')?.textContent)).toEqual(['3h 15m', '1h 30m', 'none yet'])
  const fills = rows.map((r) => (r.querySelector('.subject-fill') as HTMLElement | null)?.style.width ?? null)
  expect(fills[0]).toBe('100%')
  expect(parseFloat(fills[1]!)).toBeCloseTo((5400 / 11700) * 100, 1)
  expect(fills[2]).toBeNull()
  expect(q('.subjects-card')?.textContent).toContain('This week')
})

test('Today says Goal reached once a goal too small for island boosts is met', async () => {
  await open({ settings: { dailyGoalMins: 45, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 } })
  expect(q('.today-card .today-status')?.textContent).toBe('Goal reached')
  expect(q('.today-card .today-status')?.classList.contains('met')).toBe(true)
})

/* ---------- The island ---------- */

/** A journey at `progress` seconds, placed the page's way, worked out today (Wednesday 9 December). */
function journeyAt(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  const finished = Array.from({ length: placed.island }, (_, island) => ({ island, at: at(1, 9), studySecs: 3600 }))
  return { ...NEW_JOURNEY, day: '2026-12-09', countedSecs: progress, ...placed, finished, ...over }
}
// His account on switch-over day: Frost Isle, 12 of 60, next in 24 min.
const FROST = journeyAt((1800 + 366) * 60)

async function reopen(state: Partial<StudyState>) {
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  await open(state)
}

test('the island card shows where the journey is; Open the map goes to the map and Replay journey is offered', async () => {
  await open({ journey: FROST })
  const card = q('.island-card')!
  expect(card.querySelector('h2')?.textContent).toBe('Frost Isle')
  expect(card.querySelector('.island-count')?.textContent).toBe('Island 4 of 10')
  expect(card.querySelector('.island-upgrades')?.textContent).toBe('12 of 60 upgrades')
  expect(card.querySelector('.island-next')?.textContent).toBe('next in 24 min')
  expect(card.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Frost Isle, 12 of 60 upgrades')
  expect(q('.totals-card')?.textContent).toContain('3Islands finished')
  // Idle with a subject chosen, the timer says where its time will go (boards summaryC and p1).
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle')
  await click(button('Replay journey')!)
  const push = vi.spyOn(window.history, 'pushState')
  await click(button('Open the map')!)
  expect(push).toHaveBeenCalledWith(null, '', '/map')
  push.mockRestore()
})

test('a running timer moves "next in" and the upgrades live and says where it counts; the picture is drawn again only when an upgrade lands (Review Focus 2 and 4)', async () => {
  const draw = vi.mocked(scenes.islandCard)
  draw.mockClear()
  const ran = 23.5 * 60_000
  await open({ journey: FROST, timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - ran, elapsedMs: ran, from: NOW } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle')
  expect(q('.island-next')?.textContent).toBe('next in under a minute')
  await advance(5000)
  expect(q('.island-upgrades')?.textContent).toBe('12 of 60 upgrades')
  expect(draw).toHaveBeenCalledTimes(1)
  await advance(25_000)
  expect(q('.island-upgrades')?.textContent).toBe('13 of 60 upgrades')
  expect(q('.island-next')?.textContent).toBe('next in 30 min')
  // The upgrade's new piece drops in live, then the island is drawn plainly once the drop-in has played.
  expect(q('.pieces-tag')?.textContent).toBe('+1 piece')
  expect(q('.island-picture')?.innerHTML).toMatch(/piece-(new|grown)/)
  expect(draw).toHaveBeenCalledTimes(2)
  await advance(60_000)
  expect(q('.island-next')?.textContent).toBe('next in 29 min')
  expect(q('.pieces-tag')?.textContent).toBe('')
  expect(draw).toHaveBeenCalledTimes(3)
  await advance(60_000)
  expect(q('.island-next')?.textContent).toBe('next in 28 min')
  expect(draw).toHaveBeenCalledTimes(3)
})

test("Today names the island boost once today has earned it, and says the boost needs timer time when the ring is full without it", async () => {
  const twoHours = [...sessions, session('g', 's1', at(9, 12), 3600)]
  await open({ sessions: twoHours, journey: { ...FROST, boostsToday: { daily: true, weekly: false } } })
  expect(q('.today-card .today-status')?.textContent).toBe('+15 min island boost')
  await reopen({ sessions: [...sessions, session('g', 's1', at(9, 12), 3600, 'manual')], journey: FROST })
  expect(q('.today-card .today-status')?.textContent).toBe('The boost needs timer time')
  // A journey worked out yesterday says nothing about today's boost.
  await reopen({ sessions: twoHours, journey: { ...FROST, day: '2026-12-08', boostsToday: { daily: true, weekly: false } } })
  expect(q('.today-card .today-status')?.textContent).toBe('The boost needs timer time')
})

test('a running timer counts towards the island up to its limit, then says it is not counting; its button confirms, and the time counts again', async () => {
  const ran = (179 * 60 + 30) * 1000 // the limit is 3 h of an unconfirmed timer
  await open({ journey: FROST, timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - ran, elapsedMs: ran, from: NOW } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle')
  expect(button('I’m still studying')).toBeUndefined()
  await advance(30_000)
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle')
  await advance(1000)
  expect(q('.timer-note')?.textContent).toBe('Not counting: are you still studying?')
  // The question sheet opens over the page as well; closing it with Escape confirms nothing, so the card still asks.
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(timerBodies()).toEqual([])
  expect(q('.timer-note')?.textContent).toBe('Not counting: are you still studying?')
  await click(button('I’m still studying')!)
  await settle()
  expect(timerBodies()).toEqual([{ action: 'confirm' }])
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle')
  expect(button('I’m still studying')).toBeUndefined()
})

test('past its limit a timer from Notes says it is not counting too, and a timer whose checked point is close behind still counts', async () => {
  const long = 300 * 60_000
  await open({ journey: FROST, timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - long, elapsedMs: long, from: NOW, source: 'notes' } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Not counting: are you still studying?')
  expect(button('I’m still studying')).toBeDefined()
  // Steady typing in Notes keeps the checked point up: five hours in, checked a minute ago, it all counts.
  await reopen({ journey: FROST, timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - long, elapsedMs: long, from: NOW, source: 'notes', checkedMs: long - 60_000 } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Counts towards Frost Isle · in Notes')
  expect(button('I’m still studying')).toBeUndefined()
})

test('a timer paused past its limit says it is paused and not counting, and its button confirms', async () => {
  const long = 300 * 60_000
  await open({ journey: FROST, timer: { ...idle, active: true, paused: true, subjectId: 's1', startedAt: NOW - long, elapsedMs: long, from: NOW } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Paused · not counting')
  expect(button('I’m still studying')).toBeDefined()
  // Paused with time to spare, it is only paused.
  const short = 60 * 60_000
  await reopen({ journey: FROST, timer: { ...idle, active: true, paused: true, subjectId: 's1', startedAt: NOW - short, elapsedMs: short, from: NOW } as Timer })
  expect(q('.timer-note')?.textContent).toBe('Paused')
  expect(button('I’m still studying')).toBeUndefined()
})

/* ---------- The timer ---------- */

test('the timer card shows the subjects as chips, the first chosen, 00:00, End off and Start on, and the Space hint', async () => {
  await open()
  const card = q('.timer-card')!
  expect(card.querySelector('h3')?.textContent).toBe('Timer')
  expect(card.querySelector('.timer-note')?.textContent).toBe('Counts towards Sandbar')
  expect(q('.timer-digits')?.textContent).toBe('00:00')
  const chips = qa('.timer-card .chip')
  expect(chips.map((c) => c.textContent?.trim())).toEqual(['CSC1101', 'CSC1102', 'Other Work'])
  expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
  expect(timerButton('End').disabled).toBe(true)
  expect(timerButton('Start').disabled).toBe(false)
  expect(q('.timer-hint')?.textContent).toBe('Press Space to start')
})

test('start, pause, resume and stop send the timer the actions, with the chosen subject, and the buttons follow', async () => {
  await open()
  await click(qa('.timer-card .chip')[1])
  expect(qa('.timer-card .chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
  await click(timerButton('Start'))
  await settle()
  expect(timerBodies()).toEqual([{ action: 'start', subjectId: 's2' }])
  expect(q('.timer-note')?.textContent).toBe('Counts towards Sandbar')
  expect(timerButton('End').disabled).toBe(false)
  expect(timerButton('End').classList.contains('danger')).toBe(true)
  expect(q('.timer-hint')?.textContent).toBe('Press Space to pause')
  // While it runs the chips cannot change the subject.
  expect(qa('.timer-card .chip').every((c) => (c as HTMLButtonElement).disabled)).toBe(true)

  await click(timerButton('Pause'))
  await settle()
  expect(q('.timer-note')?.textContent).toBe('Paused')
  expect(q('.timer-hint')?.textContent).toBe('Press Space to resume')
  expect(q('.timer-digits')?.classList.contains('paused')).toBe(true)
  expect(qa('.timer-card .chip').every((c) => (c as HTMLButtonElement).disabled)).toBe(true)

  await click(timerButton('Resume'))
  await settle()
  await click(timerButton('End'))
  await settle()
  expect(timerBodies()).toEqual([{ action: 'start', subjectId: 's2' }, { action: 'pause' }, { action: 'resume' }, { action: 'stop' }])
  expect(timerButton('Start')).toBeDefined()
  expect(timerButton('End').disabled).toBe(true)
  // The subject that ran stays chosen for the next start.
  expect(qa('.timer-card .chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
})

test('the timer note says where a timer runs from, and when it paused for no activity', async () => {
  const running = (over: Partial<Timer>): Timer => ({ ...idle, active: true, subjectId: 's1', startedAt: NOW - 60_000, elapsedMs: 60_000, ...over })
  await open({ timer: running({ source: 'notes' }) })
  expect(q('.timer-note')?.textContent).toBe('Counts towards Sandbar · in Notes')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  await open({ timer: running({ source: 'flashcards', paused: true }) })
  expect(q('.timer-note')?.textContent).toBe('Paused · in GetFlashed')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  await open({ timer: running({ source: 'blank' }) })
  expect(q('.timer-note')?.textContent).toBe('Counts towards Sandbar · in Blank')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  await open({ timer: running({ source: 'notes', paused: true, idle: true }) })
  expect(q('.timer-note')?.textContent).toBe('Paused · no activity')
})

test('a running timer moves the digits and Today every second; paused they stand still', async () => {
  const from = NOW
  await open({ timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - 60_000, elapsedMs: 60_000, from } as Timer })
  expect(q('.timer-digits')?.textContent).toBe('01:00')
  expect(q('.today-card .big-number')?.textContent).toContain('1h 1m')
  await advance(1000)
  expect(q('.timer-digits')?.textContent).toBe('01:01')
  await advance(59_000)
  expect(q('.timer-digits')?.textContent).toBe('02:00')
  expect(q('.today-card .big-number')?.textContent).toContain('1h 2m')
  expect(q('.totals-card')?.textContent).toContain('6h 2m')

  await click(timerButton('Pause'))
  await settle()
  const frozen = q('.timer-digits')?.textContent
  await advance(5000)
  expect(q('.timer-digits')?.textContent).toBe(frozen)
  expect(q('.today-card .big-number')?.textContent).toContain('1h 2m')
})

test('crossing midnight with the timer running, Today turns to the new day and the timer, started yesterday, stays on yesterday (Review Focus 3)', async () => {
  vi.setSystemTime(at(9, 23, 59, 30))
  const from = Date.now()
  await open({ timer: { ...idle, active: true, subjectId: 's1', startedAt: at(9, 23), elapsedMs: 59.5 * 60_000, from } as Timer })
  expect(q('.page-head .eyebrow')?.textContent).toBe('Wednesday 9 December')
  expect(q('.today-card .big-number')?.textContent).toContain('1h 59m')
  expect(q('.timer-digits')?.textContent).toBe('59:30')

  await advance(60_000) // 00:00:30 on Thursday
  expect(q('.page-head .eyebrow')?.textContent).toBe('Thursday 10 December')
  expect(q('.today-card .big-number')?.textContent).toContain('0m')
  expect(q('.today-card .today-status')?.textContent).toBe('2h to go')
  expect(q('.timer-digits')?.textContent).toBe('1:00:30')
  const days = qa('.week-card .week-day')
  expect(days[3].classList.contains('today')).toBe(true)
  // Wednesday keeps the timer's time: 1h of sessions and the hour the timer has run.
  expect(q('.week-card .week-line')?.textContent).toBe('6h studied · 3 of 7 goal days')
})

test('with no subjects the timer says how to add one, Start is off, the Subjects card is gone, and Add a session opens a new subject', async () => {
  await open({ subjects: [], sessions: [] })
  expect(q('.timer-card')?.textContent).toContain('Add a subject in Settings to start tracking.')
  expect(qa('.timer-card .chip')).toHaveLength(0)
  // With no subject chosen there is nothing to count yet, so no note.
  expect(q('.timer-note')?.textContent ?? '').toBe('')
  expect(timerButton('Start').disabled).toBe(true)
  expect(q('.subjects-card')).toBeNull()
  await click(button('Add a session')!)
  expect(q('[role="dialog"] h2')?.textContent).toBe('New subject')
  expect(window.location.pathname).toBe('/')
})

/* ---------- Exams and coursework ---------- */

test('Exams and coursework lists the next five, soonest first, with their details and countdowns, and All goes to the Exams page', async () => {
  await open()
  const card = q('.exams-card')!
  expect(card.querySelector('h3')?.textContent).toBe('Exams and coursework')
  const rows = qa('.exams-card .exam-row')
  expect(rows.map((r) => r.querySelector('.exam-name')?.textContent)).toEqual(['Later today', 'Practical 2', 'Fourth', 'Fifth', 'Sixth'])
  expect(rows.map((r) => r.querySelector('.exam-count')?.textContent)).toEqual(['in 2 h', 'in 2 days', 'in 11 days', 'in 19 days', 'in 21 days'])
  expect(rows.map((r) => r.querySelector('.exam-count')?.classList.contains('soon'))).toEqual([true, false, false, false, false])
  expect(rows[1].querySelector('.exam-detail')?.textContent).toBe('Coursework · due Fri 11 Dec, 15:00 · CSC1102')
  expect(rows[0].querySelector('.exam-detail')?.textContent).toBe('Exam · Wed 9 Dec, 16:00')
  expect((rows[1].querySelector('.exam-dot') as HTMLElement).style.background).toBe('rgb(47, 179, 154)')
  expect((rows[0].querySelector('.exam-dot') as HTMLElement).style.background).toBe('rgb(142, 142, 147)')
  const all = [...card.querySelectorAll('a')].find((a) => a.textContent === 'All')!
  await click(all)
  expect(window.location.pathname).toBe('/exams')
})

test('done coursework is left out of the next five, so a sixth entry moves up, and the card has no tick', async () => {
  await open({ exams: exams.map((e) => (e.id === 'Practical 2' ? { ...e, doneAt: at(8, 10) } : e)) })
  const rows = qa('.exams-card .exam-row')
  expect(rows.map((r) => r.querySelector('.exam-name')?.textContent)).toEqual(['Later today', 'Fourth', 'Fifth', 'Sixth', 'Algorithms'])
  expect(qa('.exams-card .exam-tick')).toHaveLength(0)
  expect(qa('.exams-card button')).toHaveLength(5)
})

test('an exam shows its length, place and subject, and the countdowns move every 30 seconds', async () => {
  await open({ exams: [exam('Algorithms', { at: at(9, 14, 10), durationMin: 113, location: 'Hall A', subjectId: 's1' })] })
  const row = q('.exams-card .exam-row')!
  expect(row.querySelector('.exam-detail')?.textContent).toBe('Exam · Wed 9 Dec, 14:10 · 113 min · Hall A · CSC1101')
  expect(row.querySelector('.exam-count')?.textContent).toBe('in 10 min')
  await advance(5 * 60_000)
  expect(q('.exams-card .exam-count')?.textContent).toBe('in 5 min')
})

test('with nothing coming up the card says so', async () => {
  await open({ exams: [exam('Long gone', { at: at(1, 9) })] })
  expect(q('.exams-card')?.textContent).toContain('Nothing coming up.')
  expect(qa('.exams-card .exam-row')).toHaveLength(0)
})

/* ---------- The sheets ---------- */

test('Review opens the week sheet for this week, and Done closes it', async () => {
  await open()
  await click(qa('.week-card button').find((b) => b.textContent === 'Review')!)
  const sheet = q('[role="dialog"]')!
  expect(sheet.querySelector('h2')?.textContent).toBe('Week of 7–13 Dec')
  await click(button('Done')!)
  expect(q('[role="dialog"]')).toBeNull()
})

test('Add a session opens the add-session sheet, and Cancel closes it', async () => {
  await open()
  await click(button('Add a session')!)
  expect(q('[role="dialog"] h2')?.textContent).toBe('Add session')
  await click(button('Cancel')!)
  expect(q('[role="dialog"]')).toBeNull()
})

/* ---------- On a phone ---------- */

test('on a phone the timer has no Space hint (Add a session stays), and the exam rows mark what a phone leaves out', async () => {
  setMedia(true)
  await open()
  expect(q('.timer-hint')).toBeNull()
  expect(button('Add a session')).toBeDefined()
  const practical = qa('.exams-card .exam-row')[1]
  expect([...practical.querySelectorAll('.wide-only')].map((e) => e.textContent)).toEqual(['due ', ' · CSC1102', 'in '])
})
