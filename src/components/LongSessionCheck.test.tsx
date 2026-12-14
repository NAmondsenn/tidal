import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { resetStoreForTests } from '../lib/store'
import type { Session, Settings, StudyState, Subject, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

// On Jungle Falls: a timer of a few hours there finishes no island, so no celebration shares the screen with the question.
const JOURNEY = { ...NEW_JOURNEY, island: 1, upgrades: 0, upgradesTotal: 40, nextInSecs: 900, countedSecs: 36_060 };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00 ---------- */

const H = 3600_000
const NOW = new Date(2026, 11, 9, 14, 0).getTime()
const STARTED = NOW - 5 * H // the timers below began five hours ago (wall clock), whatever they have counted

const subjects: Subject[] = [{ id: 's1', name: 'CSC2031', color: '#007aff' }]
const baseUser: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false,
}
const SETTINGS: Settings = { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: false, promptAfterMins: 2, longSessionHours: 3 }
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
// Three hours between checks (the setting), nothing confirmed yet unless a test says so.
const running = (elapsedMs: number, over: Partial<Timer> = {}): Timer => ({
  active: true, paused: false, subjectId: 's1', startedAt: STARTED, elapsedMs, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 3 * H, ...over,
})

/* ---------- A pretend server ---------- */

let server: StudyState
let refuseStop: boolean
let refuseConfirm: boolean
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
/** Ends the timer the way the server does: a session that starts when the timer did and lasts what it counted. */
function endTimer(secs: number) {
  const t = server.timer
  const made: Session = { id: `made-${t.startedAt}`, subjectId: t.subjectId!, startTime: t.startedAt!, endTime: t.startedAt! + secs * 1000, duration: secs, source: t.source }
  server = { ...server, rev: server.rev + 1, timer: idle, sessions: [...server.sessions, made] }
}
fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'
  const path = url.replace(/^\/api/, '')
  const body = init.body ? JSON.parse(init.body as string) : {}
  if (path === '/me') return reply(200, { user: baseUser })
  if (path === '/state') return reply(200, server)
  if (path.startsWith('/state?rev=')) return Number(path.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  if (path === '/timer' && method === 'POST') {
    if (body.action === 'confirm') {
      if (refuseConfirm) return reply(500, { error: 'Something went wrong.' })
      // The checked point moves up to the elapsed time now; the page's next reply counts on from here.
      const t = server.timer
      const elapsed = t.elapsedMs + (t.paused ? 0 : Date.now() - stoppedFrom)
      server = { ...server, rev: server.rev + 1, timer: { ...t, elapsedMs: elapsed, checkedMs: elapsed } }
      stoppedFrom = Date.now()
      return reply(200, server)
    }
    if (body.action === 'stop') {
      if (refuseStop) return reply(500, { error: 'Something went wrong.' })
      endTimer(Math.floor(server.timer.elapsedMs / 1000) + Math.floor((Date.now() - stoppedFrom) / 1000))
    }
    return reply(200, server)
  }
  if (path.startsWith('/sessions/') && method === 'PATCH') return reply(200, server)
  if (path === '/journey/seen' && method === 'POST') {
    server = { ...server, rev: server.rev + 1, journey: { ...server.journey, seenAt: Date.now() } }
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})
/** When the page last learned the server's elapsed time (the server counts on from there). */
let stoppedFrom = 0

/** The server's timer as a person elsewhere would find it: set from outside, picked up by the page's next poll. */
function setServerTimer(timer: Timer) {
  server = { ...server, rev: server.rev + 1, timer }
  stoppedFrom = Date.now()
}

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const dialog = () => q('[role="dialog"]')
const dialogTitle = () => dialog()?.querySelector('h2')?.textContent
const toast = () => q('[role="status"]:not(.notice-region)')?.textContent ?? ''
const button = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const timerPosts = () =>
  fetchMock.mock.calls.filter((c) => c[0] === '/api/timer').map((c) => JSON.parse(c[1].body as string)).filter((b) => b.action !== 'activity')

async function open(state: Partial<StudyState> = {}) {
  server = { rev: 1, journey: JOURNEY, subjects, exams: [], sessions: [], timer: idle, settings: SETTINGS, ...state }
  stoppedFrom = Date.now()
  window.history.replaceState(null, '', '/')
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}
async function closePage() {
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  refuseStop = false
  refuseConfirm = false
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  localStorage.clear()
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

/* ---------- The question ---------- */

test('a timer that reaches its limit opens the question, and Keep going sends a confirm and closes it', async () => {
  await open({ timer: running(3 * H - 5000) })
  expect(dialog()).toBeNull()
  await advance(4000)
  expect(dialog()).toBeNull()
  await advance(2000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(dialog()!.textContent).toContain(
    'This timer has been running for 3h. Time after 3h counts towards your islands once you say you’re still studying.',
  )
  expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Keep going', 'Stop now', 'Stop and fix the length'])
  await click(button('Keep going')!)
  await settle()
  expect(timerPosts()).toEqual([{ action: 'confirm' }])
  expect(dialog()).toBeNull()
  await advance(30_000)
  expect(dialog()).toBeNull()
  expect(timerPosts()).toEqual([{ action: 'confirm' }])
})

test('after a confirm the question comes back when the next interval passes, not before', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  await click(button('Keep going')!)
  await settle()
  expect(dialog()).toBeNull()
  // The server holds the checked point at about 3 h; two and a half hours later the time still counts.
  setServerTimer(running(5.5 * H, { checkedMs: 3 * H + 1000 }))
  await advance(6000)
  expect(dialog()).toBeNull()
  // Past the checked point plus three hours: asked again, with the new figures.
  setServerTimer(running(6 * H + 2000, { checkedMs: 3 * H + 1000 }))
  await advance(6000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(dialog()!.textContent).toContain('Time after 6h counts towards your islands')
  await click(button('Keep going')!)
  await settle()
  expect(timerPosts()).toEqual([{ action: 'confirm' }, { action: 'confirm' }])
  expect(dialog()).toBeNull()
})

test('Escape closes the question without confirming; it reopens when the next interval passes, and when the page is reloaded', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(dialog()).toBeNull()
  await advance(20_000)
  expect(dialog()).toBeNull()
  expect(timerPosts()).toEqual([])
  // Still inside the same interval (nothing confirmed, five hours in): it stays closed.
  setServerTimer(running(5 * H))
  await advance(6000)
  expect(dialog()).toBeNull()
  // The next interval passes (six hours): it asks again, and nothing was confirmed meanwhile.
  setServerTimer(running(6 * H + 2000))
  await advance(6000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(dialog()!.textContent).toContain('This timer has been running for 6h.')
  expect(timerPosts()).toEqual([])
  // Closed again, then the page reloads: the question is back at once.
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(dialog()).toBeNull()
  await closePage()
  await open({ timer: running(6 * H + 60_000) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(timerPosts()).toEqual([])
})

test('tapping outside the question closes it without confirming, like Escape', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  await click(q('.scrim')!)
  expect(dialog()).toBeNull()
  expect(timerPosts()).toEqual([])
})

test('if the confirm is refused the question stays, so nothing is lost', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  refuseConfirm = true
  await click(button('Keep going')!)
  await settle()
  expect(dialogTitle()).toBe('Still studying?')
  expect(toast()).toBe('Something went wrong.')
})

test('a timer whose checked point is close behind (steady work in Notes) never asks, however long it runs', async () => {
  await open({ timer: running(6 * H, { source: 'notes', checkedMs: 6 * H - 60_000 }) })
  await advance(10_000)
  expect(dialog()).toBeNull()
  setServerTimer(running(9 * H, { source: 'notes', checkedMs: 9 * H - 30_000 }))
  await advance(6000)
  expect(dialog()).toBeNull()
})

test('a timer under its limit does not ask, and one started in Notes asks once it is over, with its own interval', async () => {
  await open({ timer: running(2 * H + 59 * 60_000) })
  await advance(10_000)
  expect(dialog()).toBeNull()
  await closePage()
  await open({ timer: running(4 * H, { source: 'notes', checkEveryMs: 4 * H }), settings: { ...SETTINGS, longSessionHours: 4 } })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(dialog()!.textContent).toContain('This timer has been running for 4h.')
})

test('time spent paused does not count towards the limit', async () => {
  // Started five hours ago, but it has only counted two hours: it is paused, so nothing more is counted.
  await open({ timer: running(2 * H, { paused: true }) })
  await advance(30 * 60_000)
  expect(dialog()).toBeNull()
})

test('the question shows on any page, not only the Summary', async () => {
  window.history.replaceState(null, '', '/stats')
  server = { rev: 1, journey: JOURNEY, subjects, exams: [], sessions: [], timer: running(3 * H + 5000), settings: SETTINGS }
  await act(async () => root.render(<App />))
  await settle()
  await settle()
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
})

test('with a page sheet already open the question comes after it in the page, and Escape closes the question first, then the sheet', async () => {
  await open()
  await click(button('Add a session')!)
  expect(dialogTitle()).toBe('Add session')
  setServerTimer(running(3 * H + 1000))
  await advance(6000)
  const dialogs = [...host.querySelectorAll('[role="dialog"]')]
  expect(dialogs.map((d) => d.querySelector('h2')?.textContent)).toEqual(['Add session', 'Still studying?'])
  // Drawn later in the page, so on top where both share a z-index.
  expect(dialogs[0].compareDocumentPosition(dialogs[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(dialogTitle()).toBe('Add session')
  expect(timerPosts()).toEqual([])
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(dialog()).toBeNull()
})

/* ---------- The answers ---------- */

test('Stop now stops the timer and nothing else, and no toast follows', async () => {
  await open({ timer: running(3 * H + 2000) })
  await advance(1000)
  await click(button('Stop now')!)
  await settle()
  expect(timerPosts()).toEqual([{ action: 'stop' }])
  expect(dialog()).toBeNull()
  expect(toast()).toBe('')
  await advance(10_000)
  expect(dialog()).toBeNull()
  expect(toast()).toBe('')
})

test('Stop and fix the length stops the timer, then opens the edit sheet for the session it just saved', async () => {
  const older: Session = { id: 'older', subjectId: 's1', startTime: STARTED - 20 * H, endTime: STARTED - 19 * H, duration: 3600, source: null }
  await open({ timer: running(3 * H + 2000), sessions: [older] })
  await advance(1000)
  await click(button('Stop and fix the length')!)
  await settle()
  expect(timerPosts()).toEqual([{ action: 'stop' }])
  expect(dialogTitle()).toBe('Edit session')
  // It is the saved session's own sheet: its date, start and length are the timer's.
  const hours = dialog()!.querySelector<HTMLInputElement>('input[aria-label="Hours"]')!
  expect(hours.value).toBe('3')
  expect(toast()).toBe('')
})

test('if the stop is refused the question stays, so nothing is lost', async () => {
  await open({ timer: running(3 * H + 2000) })
  await advance(1000)
  refuseStop = true
  await click(button('Stop now')!)
  await settle()
  expect(dialogTitle()).toBe('Still studying?')
  expect(toast()).toBe('Something went wrong.')
})

/* ---------- A stop nobody answered ---------- */

test('a long timer stopped elsewhere before the question was answered gives one toast, with its length', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  // Stopped in Notes: a 3 h 1 min session. The page finds out on its next poll.
  endTimer(3 * 3600 + 60)
  await advance(5000)
  expect(dialog()).toBeNull()
  expect(toast()).toBe('That session was 3h 1m. You can fix its length in Stats.')
  expect(localStorage.getItem('tidal_long_toasted')).toBe(String(STARTED))
  await advance(5000) // the toast goes after four seconds
  expect(toast()).toBe('')
  await advance(30_000)
  expect(toast()).toBe('')
})

test('the toast also follows an End press, and no question stays on screen', async () => {
  await open({ timer: running(4 * H) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  endTimer(4 * 3600)
  await advance(5000)
  expect(dialog()).toBeNull()
  expect(toast()).toBe('That session was 4h. You can fix its length in Stats.')
})

test('no toast when the question was answered, or when this page never saw the timer past its limit', async () => {
  // Answered with Keep going, then stopped elsewhere.
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  await click(button('Keep going')!)
  await settle()
  endTimer(3 * 3600 + 120)
  await advance(5000)
  expect(toast()).toBe('')
  await closePage()
  // A timer this page only ever saw at one hour, stopped elsewhere: it never saw it past its limit, whatever the saved length.
  await open({ timer: running(H, { startedAt: STARTED + 1 }) })
  await advance(2000)
  endTimer(4 * 3600)
  await advance(5000)
  expect(toast()).toBe('')
})

test('only one toast per run, even if the same stop is seen again', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  endTimer(3 * 3600 + 60)
  await advance(5000)
  expect(toast()).toContain('That session was 3h 1m.')
  await advance(5000)
  // The same run comes back (an old reply arriving late is not a new stop): nothing more to say.
  setServerTimer(running(3 * H + 60_000))
  await advance(5000)
  setServerTimer(idle)
  await advance(5000)
  expect(toast()).toBe('')
})

/* ---------- Not over a celebration or the walkthrough ---------- */

test('the question waits for the walkthrough: it opens when Done is pressed, and focus and Escape go to the walkthrough meanwhile', async () => {
  await open({ journey: { ...JOURNEY, seenAt: null }, timer: running(3 * H + 1000) })
  await advance(1000)
  expect(dialog()?.classList.contains('moment')).toBe(true)
  expect(dialogTitle()).not.toBe('Still studying?')
  expect(host.textContent).not.toContain('Still studying?')
  expect(dialog()!.contains(document.activeElement)).toBe(true)
  await click(button('Done') ?? button('Skip')!)
  expect(dialogTitle()).toBe('Still studying?')
  expect(dialog()!.contains(document.activeElement)).toBe(true)
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  expect(dialog()).toBeNull()
  expect(timerPosts()).toEqual([])
})

test('the question waits for a celebration that starts with it, and opens as that closes', async () => {
  // The Sandbar finishes in five seconds, the same moment the timer reaches three hours (seven hours were counted before it).
  await open({ journey: { ...NEW_JOURNEY, countedSecs: 7 * 3600 }, timer: running(3 * H - 5000) })
  await advance(6000)
  expect(dialog()?.classList.contains('moment')).toBe(true)
  expect(host.textContent).not.toContain('Still studying?')
  await advance(5000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(host.querySelector('.moment')).toBeNull()
  expect(dialog()!.contains(document.activeElement)).toBe(true)
})
