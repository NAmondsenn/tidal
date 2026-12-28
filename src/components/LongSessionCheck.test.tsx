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

const subjects: Subject[] = [{ id: 's1', name: 'CSC1101', color: '#007aff' }]
const baseUser: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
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
/**
 * Ends the timer the way the server does: a session that starts when the timer did and lasts what it counted, saved with
 * countedMax (how much of it counts: up to the checked point plus the interval, unless `counted` says otherwise).
 */
function endTimer(secs: number, counted?: number) {
  const t = server.timer
  const countedMax = counted ?? Math.min(secs, Math.round((t.checkedMs + t.checkEveryMs) / 1000))
  const made: Session = {
    id: `made-${t.startedAt}`, subjectId: t.subjectId!, startTime: t.startedAt!, endTime: t.startedAt! + secs * 1000, duration: secs, source: t.source, countedMax,
  }
  server = { ...server, rev: server.rev + 1, timer: idle, sessions: [...server.sessions, made], journey: { ...server.journey, upgrades: server.journey.upgrades + stopUpgrades } }
}
/** How many upgrades the saved session adds to the island (0 unless a test says). */
let stopUpgrades = 0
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
  stopUpgrades = 0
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
  vi.restoreAllMocks()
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

test('Stop and fix the length after a session that earned pieces opens only the edit sheet, not the session moment over it', async () => {
  stopUpgrades = 3
  await open({ timer: running(3 * H + 2000) })
  await advance(1000)
  await click(button('Stop and fix the length')!)
  await settle()
  await settle()
  expect(dialogTitle()).toBe('Edit session')
  expect(q('.moment-session')).toBeNull()
  expect(host.querySelectorAll('[role="dialog"]').length).toBe(1)
})

test('Stop now after a session that earned pieces shows the session moment, as End does', async () => {
  stopUpgrades = 3
  await open({ timer: running(3 * H + 2000) })
  await advance(1000)
  await click(button('Stop now')!)
  await settle()
  await settle()
  expect(q('.moment-session')).not.toBeNull()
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

/* ---------- A stop that left time uncounted ---------- */

const TOASTED = 'tidal_long_toasted'
const saved = (id: string, over: Partial<Session> = {}): Session => ({
  id, subjectId: 's1', startTime: NOW - 4 * H, endTime: NOW - H, duration: 10_800 + 60, source: null, countedMax: 10_800, ...over,
})

test('a long timer stopped elsewhere before the question was answered gives one toast, with its length and what counted', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  // Stopped in Notes: a 3 h 1 min session, 3 h of it counted. The page finds out on its next poll.
  endTimer(3 * 3600 + 60)
  await advance(5000)
  expect(dialog()).toBeNull()
  expect(toast()).toBe('That session was 3h 1m; 3h counted towards your islands. You can fix its length in Stats.')
  expect(JSON.parse(localStorage.getItem(TOASTED)!)).toEqual([`made-${STARTED}`])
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
  expect(toast()).toBe('That session was 4h; 3h counted towards your islands. You can fix its length in Stats.')
})

test('a stop this page never saw past its limit still says so once the state arrives (the toast follows the saved session)', async () => {
  await open({ timer: running(H, { startedAt: STARTED + 1 }) })
  await advance(2000)
  expect(dialog()).toBeNull()
  endTimer(4 * 3600)
  await advance(5000)
  expect(toast()).toBe('That session was 4h; 3h counted towards your islands. You can fix its length in Stats.')
})

test('no toast when the question was answered, or when all of the session counted', async () => {
  // Answered with Keep going, then stopped elsewhere: the confirm moved the checked point, so everything counted.
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  await click(button('Keep going')!)
  await settle()
  endTimer(3 * 3600 + 120)
  await advance(5000)
  expect(toast()).toBe('')
  await closePage()
  // Stopped elsewhere with all of it counted (Notes kept the checked point up).
  await open({ timer: running(H, { startedAt: STARTED + 1 }) })
  await advance(2000)
  endTimer(4 * 3600, 4 * 3600)
  await advance(5000)
  expect(toast()).toBe('')
})

test('only one toast per session, even if the same stop is seen again or the page is loaded again', async () => {
  await open({ timer: running(3 * H + 1000) })
  await advance(1000)
  endTimer(3 * 3600 + 60)
  await advance(5000)
  expect(toast()).toContain('That session was 3h 1m;')
  await advance(5000)
  // Another change (a rev bump) brings the same session again: nothing more to say.
  server = { ...server, rev: server.rev + 1 }
  await advance(5000)
  expect(toast()).toBe('')
  const kept = server
  await closePage()
  await open(kept)
  expect(toast()).toBe('')
})

test('a session that ended before the page loaded is told if it ended in the last 24 hours, and not if it is older', async () => {
  await open({ sessions: [saved('recent')] })
  expect(toast()).toBe('That session was 3h 1m; 3h counted towards your islands. You can fix its length in Stats.')
  await closePage()
  localStorage.clear()
  await open({ sessions: [saved('old', { startTime: NOW - 30 * H, endTime: NOW - 26 * H })] })
  expect(toast()).toBe('')
})

test('only the newest timer session is told, hand-added ones and edited ones never are, and a session with nothing left over is not', async () => {
  await open({ sessions: [saved('hand', { source: 'manual', countedMax: undefined, endTime: NOW - 10 * 60_000 })] })
  expect(toast()).toBe('')
  await closePage()
  await open({ sessions: [saved('edited', { originalDuration: 10_000 })] })
  expect(toast()).toBe('')
  await closePage()
  await open({ sessions: [saved('whole', { countedMax: 10_860 })] })
  expect(toast()).toBe('')
  await closePage()
  await open({ sessions: [saved('before', { endTime: NOW - 3 * H }), saved('newest', { endTime: NOW - H, duration: 7200 + 600, countedMax: 7200 })] })
  expect(toast()).toBe('That session was 2h 10m; 2h counted towards your islands. You can fix its length in Stats.')
  expect(JSON.parse(localStorage.getItem(TOASTED)!)).toEqual(['newest'])
})

test('the list of told sessions keeps the last 20, and a blocked storage still tells only once in a visit', async () => {
  localStorage.setItem(TOASTED, JSON.stringify(Array.from({ length: 20 }, (_, i) => `old${i}`)))
  await open({ sessions: [saved('new')] })
  const list = JSON.parse(localStorage.getItem(TOASTED)!) as string[]
  expect(list).toHaveLength(20)
  expect(list[19]).toBe('new')
  expect(list).not.toContain('old0')
  await closePage()
  const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  await open({ sessions: [saved('again')] })
  expect(toast()).toContain('That session was 3h 1m;')
  await advance(5000)
  server = { ...server, rev: server.rev + 1 }
  await advance(5000)
  expect(toast()).toBe('')
  blocked.mockRestore()
  vi.restoreAllMocks()
})

/* ---------- Coming back to a hidden tab ---------- */

type Tab = { mockReturnValue(value: 'visible' | 'hidden'): unknown }
const hideTab = (tab: Tab) => act(async () => { tab.mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange')) })
// Shown again without waiting for the reply the page asks for, so what the page does with the old state shows.
const showTab = (tab: Tab) => act(() => { tab.mockReturnValue('visible'); document.dispatchEvent(new Event('visibilitychange')) })
const note = () => q('.timer-note')?.textContent

test('coming back to a hidden tab asks nothing and shows no "not counting" until the server has answered again', async () => {
  const tab = vi.spyOn(document, 'visibilityState', 'get')
  tab.mockReturnValue('visible')
  await open({ timer: running(H) })
  await hideTab(tab)
  await advance(4 * H)
  // Meanwhile Notes keeps the checked point moving, which this page does not hear about while hidden.
  setServerTimer(running(5 * H, { checkedMs: 5 * H - 60_000 }))
  showTab(tab)
  expect(dialog()).toBeNull()
  expect(note()).not.toContain('Not counting')
  await settle()
  await settle()
  expect(dialog()).toBeNull()
  expect(note()).not.toContain('Not counting')
  expect(toast()).toBe('')
})

test('coming back to a hidden tab where the timer really is past its limit asks as soon as the reply (even "unchanged") arrives', async () => {
  const tab = vi.spyOn(document, 'visibilityState', 'get')
  tab.mockReturnValue('visible')
  await open({ timer: running(H) })
  await hideTab(tab)
  await advance(4 * H)
  showTab(tab)
  expect(dialog()).toBeNull()
  expect(note()).not.toContain('Not counting')
  await settle()
  await settle()
  expect(dialogTitle()).toBe('Still studying?')
  expect(note()).toBe('Not counting: are you still studying?')
})

test('a timer stopped elsewhere while the tab was hidden, with everything counted, gives no toast and no question', async () => {
  const tab = vi.spyOn(document, 'visibilityState', 'get')
  tab.mockReturnValue('visible')
  await open({ timer: running(H) })
  await hideTab(tab)
  await advance(4 * H)
  endTimer(5 * 3600, 5 * 3600)
  showTab(tab)
  await settle()
  await settle()
  expect(dialog()).toBeNull()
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
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  // The key press counts as activity, and this pretend server answers it with the timer as it was at the start: five seconds again.
  for (let i = 0; i < 7; i++) await advance(1000)
  expect(dialogTitle()).toBe('Still studying?')
  expect(host.querySelector('.moment')).toBeNull()
  expect(dialog()!.contains(document.activeElement)).toBe(true)
})
