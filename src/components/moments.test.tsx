import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import { resetStoreForTests } from '../lib/store'
import type { Journey, StudyState, Timer, User } from '../lib/types'
import * as scenes from '../islands/scenes'
import appCss from '../styles/app.css?raw'
import { DROP_S, GAP_S } from './SessionMoment'
import { HOLD_MS, SHAKE_MS } from './Finale'

// The frame builders, wrapped so a test can count how often they draw.
vi.mock('../islands/scenes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../islands/scenes')>()
  return { ...real, islandFrame: vi.fn(real.islandFrame) }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- Wednesday 9 December 2026, 14:00 ---------- */

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14)
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const running: Timer = { active: true, paused: false, subjectId: 's1', startedAt: NOW, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/** A journey at `progress` seconds, placed the page's way; the islands before it finished on days of their own. */
function journeyAt(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  const finished = Array.from({ length: placed.island }, (_, island) => ({ island, at: at(1 + island, 9), studySecs: (island + 2.5) * 3600 }))
  return { ...NEW_JOURNEY, day: '2026-12-09', countedSecs: progress, ...placed, finished, ...over }
}
const SANDBAR_END = 600 * 60 // 60 upgrades of 10 minutes
let who: User = me
const JUNGLE = journeyAt(SANDBAR_END + 60)
const FROST = journeyAt((1800 + 366) * 60)

/* ---------- A pretend server ---------- */

let server: StudyState
/** What the server does on a timer request (End): the saved state it answers with. */
let onStop: ((s: StudyState) => StudyState) | null = null
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'
  if (url === '/api/me') return reply(200, { user: who })
  if (url === '/api/state') return reply(200, server)
  if (url.startsWith('/api/state?rev=')) return Number(url.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  if (url === '/api/journey/seen' && method === 'POST') {
    server = { ...server, rev: server.rev + 1, journey: { ...server.journey, seenAt: Date.now() } }
    return reply(200, server)
  }
  if (url === '/api/timer' || (url === '/api/sessions' && method === 'POST')) {
    if (onStop) server = onStop(server)
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})
const seenPosts = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/journey/seen').length

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
/** Time passing in slices, so each render and the timers it sets get their turn (one long advance would skip them). */
const run = async (ms: number) => { for (let t = 0; t < ms; t += 500) await advance(500) }
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const press = (key: string) => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const dialog = () => q('[role="dialog"]')
const title = () => q('.moment-title')?.textContent
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const storedFor = (id: string) => (JSON.parse(localStorage.getItem('tidal_celebrated') ?? '{}') as Record<string, number[]>)[id]
const celebrated = () => storedFor('u1') ?? []

async function open(state: Partial<StudyState> = {}) {
  server = {
    rev: 1, journey: NEW_JOURNEY, subjects: [{ id: 's1', name: 'CSC1101', color: '#007aff' }], exams: [], sessions: [], timer: idle,
    settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: false, promptAfterMins: 2, longSessionHours: 0 },
    ...state,
  }
  window.history.replaceState(null, '', '/')
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}
/** What the server holds changes (a person elsewhere, an edit): the page picks it up on its next poll. */
const serverNow = (patch: Partial<StudyState>) => void (server = { ...server, rev: server.rev + 1, ...patch })
async function closePage() {
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
}
function setReducedMotion(on: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {},
  }))
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  fetchMock.mockClear()
  onStop = null
  who = me
  vi.mocked(scenes.islandFrame).mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  setReducedMotion(false)
  localStorage.clear()
  resetStoreForTests()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
})

/* ---------- Finishing an island ---------- */

const finale = () => q('.moment-finale')
const heading = () => q('.moment h2')?.textContent
/** The pieces have landed, the island has shaken and burst: the new one is showing. */
/** Straight past the finale: Skip to the new island, then Continue. */
const passFinale = async () => { await click(button('Skip')!); await click(button('Continue')!) }
const burst = async () => { await run(12 * GAP_S * 1000 + DROP_S * 1000 + HOLD_MS + SHAKE_MS) }
let tab: DocumentVisibilityState = 'visible'
const setTab = (next: DocumentVisibilityState) => act(async () => { tab = next; document.dispatchEvent(new Event('visibilitychange')) })
const seenBy = (island: number, upgrades: number) =>
  localStorage.setItem('tidal_seen_pieces', JSON.stringify({ u1: { island, upgrades, at: NOW - 6 * 3_600_000 } }))

test('a timer that crosses the last upgrade: the last piece drops in, the island shakes, then the new island is there until Continue', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 30), timer: running })
  expect(dialog()).toBeNull()
  await advance(20_000)
  expect(dialog()).toBeNull()
  await advance(12_000)
  expect(finale()!.getAttribute('aria-modal')).toBe('true')
  expect(q('.moment h2')?.getAttribute('aria-label')).toBe('+1 upgrade')
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(q('.moment .piece-new, .moment .piece-grown')).not.toBeNull()
  // The next island is the surprise: nothing in the dialog names it yet.
  expect(finale()!.textContent).not.toContain('Jungle Falls')
  expect(dialog()!.contains(document.activeElement)).toBe(true)
  expect(q('.moment [style]')).toBeNull()
  expect(celebrated()).toEqual([0])
  await advance(DROP_S * 1000 + HOLD_MS + 50)
  expect(q('.finale-shake')).not.toBeNull()
  expect(heading()).toBe('Sandbar finished')
  expect(finale()!.textContent).not.toContain('Jungle Falls')
  await advance(SHAKE_MS + 50)
  expect(q('.finale-new')).not.toBeNull()
  expect(heading()).toBe('Jungle Falls')
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Jungle Falls')
  expect(q('.moment [style]')).toBeNull()
  await run(20_000)
  expect(finale()).not.toBeNull()
  await click(button('Continue')!)
  expect(dialog()).toBeNull()
})

test('Tidal opened after an island was finished elsewhere: its pieces since the last look, the burst, then the new island', async () => {
  seenBy(3, 56)
  const session = { id: 'n1', subjectId: 's1', startTime: NOW - 4 * 3_600_000, endTime: NOW, duration: 3 * 3600, source: 'notes' as const }
  await open({ journey: journeyAt((3600 + 66) * 60), sessions: [session] })
  expect(finale()).not.toBeNull()
  expect(q('.moment h2')?.getAttribute('aria-label')).toBe('+4 upgrades')
  expect(finale()!.textContent).toContain('3h on CSC1101')
  expect(finale()!.textContent).not.toContain('Candy Isle')
  await burst()
  expect(heading()).toBe('Candy Isle')
  expect(finale()!.textContent).toContain('1 of 40 upgrades')
  await click(button('Continue')!)
  await settle()
  // The finale showed all of it: no second pop-up, and the card does not drop the same piece in again.
  expect(dialog()).toBeNull()
  expect(q('.island-card .piece-new')).toBeNull()
  await closePage()
  await open({ journey: journeyAt((3600 + 66) * 60), sessions: [session] })
  expect(dialog()).toBeNull()
})

test('Tidal opened while the session that finished the island still runs, with nothing on the new island yet', async () => {
  seenBy(3, 56)
  await open({ journey: journeyAt((3600 - 30) * 60), timer: { ...running, source: 'notes', startedAt: NOW - 3_600_000, elapsedMs: 3_600_000 } })
  expect(finale()).not.toBeNull()
  await click(button('Skip')!)
  expect(heading()).toBe('Candy Isle')
  expect(finale()!.textContent).toContain('0 of 40 upgrades')
})

test('an island finished in a hidden tab waits until the page is looked at, a reload in between included', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => tab)
  await open({ journey: journeyAt(SANDBAR_END - 20), timer: running })
  await run(5000)
  await setTab('hidden')
  await run(60_000)
  expect(dialog()).toBeNull()
  await closePage()
  await open({ journey: JUNGLE })
  await run(2000)
  expect(dialog()).toBeNull()
  await setTab('visible')
  expect(finale()).not.toBeNull()
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
})

test('several islands finished since the last look: one finale, for the last of them, and none owed after it', async () => {
  seenBy(0, 40)
  await open({ journey: FROST })
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe("Pharaoh's Sands, finished")
  await click(button('Skip')!)
  expect(heading()).toBe('Frost Isle')
  await click(button('Continue')!)
  await settle()
  expect(dialog()).toBeNull()
  expect(celebrated()).toEqual([0, 1, 2])
})

test('Skip goes to the new island, Continue closes it, and focus goes back to where it was', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  const start = button('Open the map')!
  start.focus()
  await advance(5000)
  expect(dialog()).not.toBeNull()
  await click(button('Skip')!)
  await click(button('Continue')!)
  expect(dialog()).toBeNull()
  expect(document.activeElement).toBe(start)
})

test('Escape skips the celebration too', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(dialog()).not.toBeNull()
  await press('Escape')
  expect(dialog()).toBeNull()
})

test('the reply that saves the finished session lands on the same island: no second celebration', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment h2')).not.toBeNull()
  await passFinale()
  serverNow({ journey: journeyAt(SANDBAR_END + 40), timer: idle })
  await advance(5000)
  await advance(5000)
  expect(dialog()).toBeNull()
  expect(q('.island-card h2')?.textContent).toBe('Jungle Falls')
})

test('nothing is celebrated for the first journey the page sees, nor for the one after a reload', async () => {
  await open({ journey: JUNGLE })
  expect(dialog()).toBeNull()
  await run(10_000)
  expect(dialog()).toBeNull()
  expect(finale()).toBeNull()
})

test('a crossing is celebrated once across a reload: not when the page opens past it, not when it is crossed again', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(celebrated()).toEqual([0])
  await closePage()
  await open({ journey: JUNGLE })
  expect(dialog()).toBeNull()
  await closePage()
  // The same crossing again (an edit took the progress back in between): remembered, so not again.
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: { ...running, startedAt: Date.now() } })
  await advance(5000)
  await advance(5000)
  expect(dialog()).toBeNull()
  expect(q('.island-card h2')?.textContent).toBe('Jungle Falls')
})

test('progress that goes back never celebrates, and rising to an island that was celebrated does not either', async () => {
  await open({ journey: FROST })
  serverNow({ journey: journeyAt(SANDBAR_END + 60) }) // an edit lowered it to Jungle Falls
  await advance(5000)
  expect(q('.island-card h2')?.textContent).toBe('Jungle Falls')
  expect(dialog()).toBeNull()
  serverNow({ journey: FROST })
  await advance(5000)
  expect(q('.island-card h2')?.textContent).toBe('Frost Isle')
  expect(dialog()).toBeNull()
  expect(document.querySelector('[role="status"]')?.textContent ?? '').not.toMatch(/wrong|reach/)
})

test('a crossing that came by an edit upwards while the page was open celebrates the island it finished, once', async () => {
  await open({ journey: JUNGLE })
  serverNow({ journey: journeyAt((20 * 60 + 60) * 60) }) // forward to Pharaoh's Sands: Jungle Falls finished
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Jungle Falls, finished')
})

test('with storage blocked the page still celebrates an island once', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  await passFinale()
  serverNow({ journey: journeyAt(SANDBAR_END - 3), timer: { ...running, startedAt: Date.now() } }) // back down, then up again
  await advance(5000)
  await advance(5000)
  expect(dialog()).toBeNull()
})

test('Clear all session data forgets what was celebrated: finishing the islands afresh celebrates again', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(celebrated()).toEqual([0])
  await passFinale()
  // The data is cleared: the server's next reply has an empty journey and no timer.
  serverNow({ journey: NEW_JOURNEY, timer: idle, sessions: [] })
  await advance(5000)
  expect(q('.island-card h2')?.textContent).toBe('Sandbar')
  expect(storedFor('u1')).toBeUndefined()
  // The Sandbar is finished again: celebrated again.
  serverNow({ journey: journeyAt(SANDBAR_END - 3), timer: { ...running, startedAt: Date.now() } })
  await advance(5000)
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(celebrated()).toEqual([0])
})

test('Clear all session data leaves another account\'s celebrated list alone', async () => {
  localStorage.setItem('tidal_celebrated', JSON.stringify({ u1: [0, 1], u2: [0] }))
  await open({ journey: NEW_JOURNEY })
  expect(storedFor('u1') ?? []).toEqual([])
  expect(storedFor('u2')).toEqual([0])
})

test('reduced motion: the finale is still, the finished island and then the new one, each waiting for Continue', async () => {
  setReducedMotion(true)
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(q('.moment')!.classList.contains('is-still')).toBe(true)
  await run(20_000)
  expect(dialog()).not.toBeNull()
  expect(heading()).toBe('Sandbar finished')
  await click(button('Continue')!)
  expect(heading()).toBe('Jungle Falls')
  expect(q('.finale-flash, .finale-ring, .finale-glow')).toBeNull()
  await click(button('Continue')!)
  expect(dialog()).toBeNull()
})

test('what is celebrated is kept for each account: a second account in the same browser is celebrated for islands the first passed', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: running })
  await advance(5000)
  expect(q('.moment h2')).not.toBeNull()
  expect(storedFor('u1')).toEqual([0])
  await closePage()
  // Another account signs in on this browser: new, on the Sandbar, and finishes it.
  who = { ...me, id: 'u2', username: 'ali.b' }
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: { ...running, startedAt: Date.now() } })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
  expect(storedFor('u2')).toEqual([0])
  expect(storedFor('u1')).toEqual([0])
  // The first account's own record is unchanged by the second, and an old list-shaped value counts as nothing.
  await closePage()
  localStorage.setItem('tidal_celebrated', '[0,1,2]')
  who = me
  await open({ journey: journeyAt(SANDBAR_END - 3), timer: { ...running, startedAt: Date.now() } })
  await advance(5000)
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('Sandbar, finished')
})

/* ---------- The walkthrough ---------- */

test('the first time, with islands finished, each island comes in turn from the Sandbar and it ends on the current one, then the server is told once', async () => {
  await open({ journey: { ...FROST, seenAt: null } })
  expect(dialog()).not.toBeNull()
  expect(dialog()!.contains(document.activeElement)).toBe(true)
  expect(title()).toBe('Sandbar')
  expect(q('.moment')!.textContent).toContain('Island 1 of 10')
  expect(button('Skip')).toBeDefined()
  expect(seenPosts()).toBe(0)
  await advance(1500)
  expect(title()).toBe('Jungle Falls')
  await advance(1500)
  expect(title()).toBe("Pharaoh's Sands")
  await advance(1500)
  expect(title()).toBe('Frost Isle')
  expect(q('.moment')!.textContent).toContain('12 of 60 upgrades')
  // One dot for each frame played (Sandbar to Frost Isle is four), the last one the current.
  expect(document.querySelectorAll('.moment-dots li')).toHaveLength(4)
  expect(document.querySelectorAll('.moment-dots li.is-done')).toHaveLength(3)
  expect(document.querySelectorAll('.moment-dots li.is-now')).toHaveLength(1)
  expect(seenPosts()).toBe(0)
  await run(5000)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
  await run(15_000)
  expect(seenPosts()).toBe(1)
  expect(dialog()).toBeNull()
  // Each island's picture was built once: four frames, however the ticks went.
  expect(scenes.islandFrame).toHaveBeenCalledTimes(4)
  expect(vi.mocked(scenes.islandFrame).mock.calls.map((c) => c[0])).toEqual([0, 1, 2, 3])
  expect(vi.mocked(scenes.islandFrame).mock.calls.map((c) => c[1])).toEqual([1, 1, 1, placeAt(FROST.countedSecs).fraction])
})

test('Skip ends it and tells the server once; it does not start again after a reload', async () => {
  await open({ journey: { ...FROST, seenAt: null } })
  await advance(1500)
  await click(button('Skip')!)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
  await advance(20_000)
  expect(seenPosts()).toBe(1)
  expect(q('.island-card')).not.toBeNull()
  await closePage()
  await open({ journey: server.journey })
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
})

test('Escape ends the walkthrough like Skip', async () => {
  await open({ journey: { ...FROST, seenAt: null } })
  await press('Escape')
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
})

test('a new account gets the intro: the Sandbar rising from a floe and its two lines', async () => {
  await open({ journey: { ...NEW_JOURNEY, seenAt: null } })
  expect(dialog()).not.toBeNull()
  expect(title()).toBe('Sandbar')
  const lines = [...document.querySelectorAll('.moment-line')].map((p) => p.textContent)
  expect(lines).toEqual(['Every bit of timed study adds a piece to your island.', 'Finish it to build a bridge to the next one.'])
  // A floe first, then the island built up.
  await run(4600)
  const fractions = vi.mocked(scenes.islandFrame).mock.calls.map((c) => c[1])
  expect(fractions.every((f, k) => k === 0 || f > fractions[k - 1])).toBe(true)
  expect(fractions[0]).toBeLessThan(0.1)
  expect(fractions[fractions.length - 1]).toBe(1)
  expect(vi.mocked(scenes.islandFrame).mock.calls.every((c) => c[0] === 0)).toBe(true)
  expect(seenPosts()).toBe(0)
  await run(5000)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
})

test('the intro can be skipped too', async () => {
  await open({ journey: { ...NEW_JOURNEY, seenAt: null } })
  await click(button('Skip')!)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
})

test('Replay journey plays it again with no post, and focus returns to the button', async () => {
  await open({ journey: FROST })
  expect(dialog()).toBeNull()
  const replay = button('Replay journey')!
  replay.focus()
  await click(replay)
  expect(title()).toBe('Sandbar')
  await run(1500 * 3 + 5000)
  expect(dialog()).toBeNull()
  expect(document.activeElement).toBe(replay)
  expect(seenPosts()).toBe(0)
  // Again, ended with Skip.
  await click(replay)
  await click(button('Skip')!)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(0)
})

test('Replay on the Sandbar plays the intro', async () => {
  await open({ journey: { ...NEW_JOURNEY, upgrades: 3 } })
  await click(button('Replay journey')!)
  expect([...document.querySelectorAll('.moment-line')]).toHaveLength(2)
  await click(button('Skip')!)
  expect(seenPosts()).toBe(0)
})

test('reduced motion: the walkthrough shows its last frame and its text at once, with nothing moving, until Done', async () => {
  setReducedMotion(true)
  await open({ journey: { ...FROST, seenAt: null } })
  expect(title()).toBe('Frost Isle')
  expect(q('.moment')!.classList.contains('is-still')).toBe(true)
  expect(q('.moment')!.textContent).toContain('12 of 60 upgrades')
  expect(scenes.islandFrame).toHaveBeenCalledTimes(1)
  await advance(20_000)
  expect(dialog()).not.toBeNull()
  expect(title()).toBe('Frost Isle')
  expect(seenPosts()).toBe(0)
  await click(button('Done')!)
  expect(dialog()).toBeNull()
  expect(seenPosts()).toBe(1)
})

test('reduced motion: the intro shows both lines and the whole island at once', async () => {
  setReducedMotion(true)
  await open({ journey: { ...NEW_JOURNEY, seenAt: null } })
  expect([...document.querySelectorAll('.moment-line')]).toHaveLength(2)
  expect(vi.mocked(scenes.islandFrame).mock.calls.map((c) => c[1])).toEqual([1])
  await click(button('Done')!)
  expect(seenPosts()).toBe(1)
})

test('an island finished while the walkthrough is playing is not celebrated', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 3, { seenAt: null }), timer: running })
  await advance(5000)
  expect(q('.moment-line')).not.toBeNull() // still the intro
  expect(finale()).toBeNull()
  await run(10_000)
  expect(dialog()).toBeNull()
  expect(finale()).toBeNull()
})

test('the overlays sit above sheets, the tab bar and the page, and nothing in them is drawn with a style attribute', async () => {
  const z = (sel: string) => Number(new RegExp(`${sel.replace('.', '\\.')}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(appCss)?.[1])
  expect(z('.moment-scrim')).toBeGreaterThan(z('.scrim'))
  expect(z('.moment-scrim')).toBeGreaterThan(z('.tabbar'))
  await open({ journey: { ...FROST, seenAt: null } })
  expect(q('.moment [style]')).toBeNull()
  expect(q('.moment-scrim')).not.toBeNull()
})

/* ---------- The session moment (after End) ---------- */

const MINS_80 = 80 * 60
/** A session on CSC1101 that started 80 minutes ago, running now, with the island's saved progress at `progress` seconds. */
const studying = (progress: number) => ({
  journey: journeyAt(progress),
  timer: { ...running, startedAt: NOW - MINS_80 * 1000, elapsedMs: MINS_80 * 1000 },
})
/** End saves the session: the timer stops and the journey moves on by its 80 minutes. */
const endSaves = (progress: number) => {
  onStop = (s) => ({
    ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(progress + MINS_80),
    sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - MINS_80 * 1000, endTime: NOW, duration: MINS_80 }],
  })
}
const sessionDialog = () => q('.moment-session:not(.moment-finale)')
const cardPieces = () => host.querySelectorAll('.island-card .piece-new').length

test('End after a session that earned pieces opens the session moment, which stays until Continue', async () => {
  const before = journeyAt(FROST.countedSecs)
  const after = journeyAt(FROST.countedSecs + MINS_80)
  const gained = after.upgrades - before.upgrades
  expect(gained).toBeGreaterThan(1)
  await open(studying(FROST.countedSecs))
  await run(4000)
  endSaves(FROST.countedSecs)
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  expect(dialog()!.getAttribute('aria-modal')).toBe('true')
  // Named with the final count from the start; the count on screen goes up as the pieces land.
  expect(q('.moment h2')?.getAttribute('aria-label')).toBe(`+${gained} upgrades`)
  expect(q('.moment h2')?.textContent).toBe('+0 upgrades')
  expect(sessionDialog()!.textContent).toContain('1h 20m on CSC1101')
  expect(sessionDialog()!.textContent).toContain(`Frost Isle: ${after.upgrades} of ${after.upgradesTotal} upgrades`)
  expect(q('.moment .piece-new')).not.toBeNull()
  expect(q('.moment [style]')).toBeNull()
  expect(button('Continue')).toBeDefined()
  await run(3000)
  expect(q('.moment h2')?.textContent).toBe(`+${gained} upgrades`)
  await run(60_000)
  expect(sessionDialog()).not.toBeNull()
  await click(button('Continue')!)
  expect(sessionDialog()).toBeNull()
})

test('Continue and Escape close the session moment', async () => {
  await open(studying(FROST.countedSecs))
  endSaves(FROST.countedSecs)
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  await click(button('Continue')!)
  expect(sessionDialog()).toBeNull()
  await closePage()
  await open(studying(FROST.countedSecs))
  endSaves(FROST.countedSecs)
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  await press('Escape')
  expect(sessionDialog()).toBeNull()
})

test('End after a session that earned nothing opens nothing', async () => {
  await open({ ...studying(FROST.countedSecs), timer: { ...running, startedAt: NOW - 60_000, elapsedMs: 60_000 } })
  onStop = (s) => ({ ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(FROST.countedSecs + 60), sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - 60_000, endTime: NOW, duration: 60 }] })
  await click(button('End')!)
  await settle()
  expect(dialog()).toBeNull()
})

test('a session that crossed an island: the celebration first, then the moment on the new island from its start', async () => {
  // 30 minutes in, three seconds short of finishing the Sandbar: it is crossed while the page is open.
  await open({ journey: journeyAt(SANDBAR_END - 30 * 60 - 3), timer: { ...running, startedAt: NOW - 30 * 60_000, elapsedMs: 30 * 60_000 } })
  await advance(5000)
  expect(q('.moment-finale')).not.toBeNull()
  onStop = (s) => ({ ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(SANDBAR_END + 25 * 60), sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - 30 * 60_000, endTime: NOW, duration: 55 * 60 }] })
  await passFinale()
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  expect(sessionDialog()!.textContent).toContain('Jungle Falls:')
})

test('the session moment waits for a celebration that is showing', async () => {
  await open({ journey: journeyAt(SANDBAR_END - 30 * 60 - 3), timer: { ...running, startedAt: NOW - 30 * 60_000, elapsedMs: 30 * 60_000 } })
  await advance(5000)
  expect(q('.moment-finale')).not.toBeNull()
  onStop = (s) => ({ ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(SANDBAR_END + 25 * 60), sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - 30 * 60_000, endTime: NOW, duration: 55 * 60 }] })
  const { timer } = await import('../lib/store')
  await act(async () => { await timer('stop') })
  await settle()
  expect(q('.moment-finale')).not.toBeNull()
  expect(sessionDialog()).toBeNull()
  await passFinale()
  await settle()
  expect(sessionDialog()).not.toBeNull()
})

test('reduced motion: the session moment is still and waits for Continue', async () => {
  setReducedMotion(true)
  await open(studying(FROST.countedSecs))
  endSaves(FROST.countedSecs)
  await click(button('End')!)
  await settle()
  expect(q('.moment-session.is-still')).not.toBeNull()
  await run(15_000)
  expect(sessionDialog()).not.toBeNull()
  await click(button('Continue')!)
  expect(sessionDialog()).toBeNull()
})

test('after the session moment the island card does not drop the same pieces again', async () => {
  // The saved session counts for more than the card showed live (the page's count of the timer was behind), so the reply brings
  // pieces the card has not shown: the moment shows them, and the card behind it does not drop them in again afterwards.
  await open(studying(FROST.countedSecs))
  await run(4000)
  onStop = (s) => ({
    ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(FROST.countedSecs + MINS_80 + 3600),
    sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - MINS_80 * 1000, endTime: NOW, duration: MINS_80 + 3600 }],
  })
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  await click(button('Continue')!)
  await settle()
  expect(cardPieces()).toBe(0)
  expect(q('.pieces-tag > span')).toBeNull()
})

test('a poll that moves the island while the session moment is up: the card then drops in only what the moment did not show', async () => {
  // The card is behind the saved session (as above), and another app's session lands while the moment is up: one upgrade more.
  await open(studying(FROST.countedSecs))
  await run(4000)
  onStop = (s) => ({
    ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(FROST.countedSecs + MINS_80 + 3600),
    sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - MINS_80 * 1000, endTime: NOW, duration: MINS_80 + 3600 }],
  })
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  serverNow({ journey: journeyAt(FROST.countedSecs + MINS_80 + 3600 + 30 * 60) })
  await run(6000)
  await click(button('Continue')!)
  await settle()
  expect(q('.pieces-tag > span')?.textContent).toBe('+1 piece')
})

test('when not all of the session counted, the time line says how much did', async () => {
  await open(studying(FROST.countedSecs))
  await run(4000)
  // The server counts 50 of its 80 minutes (the timer ran past its check).
  onStop = (s) => ({
    ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(FROST.countedSecs + 50 * 60),
    sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - MINS_80 * 1000, endTime: NOW, duration: MINS_80, countedMax: 50 * 60 }],
  })
  await click(button('End')!)
  await settle()
  expect(sessionDialog()!.textContent).toContain('1h 20m on CSC1101 (50m counted)')
})

test('on the Grand Isle past its fill nothing new is drawn: the count is there at once, over the island as it stands', async () => {
  // 40 upgrades and ten minutes into the Grand Isle (unlocked at 19,800 minutes, an upgrade every 120), then four hours more.
  const far = (19_800 + 40 * 120 + 10) * 60
  const FOUR_H = 4 * 3600
  await open({ journey: journeyAt(far), timer: { ...running, startedAt: NOW - FOUR_H * 1000, elapsedMs: FOUR_H * 1000 } })
  await run(4000)
  onStop = (s) => ({
    ...s, rev: s.rev + 1, timer: idle, journey: journeyAt(far + FOUR_H),
    sessions: [{ id: 'x1', subjectId: 's1', startTime: NOW - FOUR_H * 1000, endTime: NOW, duration: FOUR_H }],
  })
  await click(button('End')!)
  await settle()
  expect(sessionDialog()).not.toBeNull()
  expect(q('.moment h2')?.textContent).toBe('+2 upgrades')
  expect(q('.moment .piece-new')).toBeNull()
  expect(q('.moment-picture')?.getAttribute('aria-label')).toBe('The Grand Isle')
})

test('the count keeps step with the drops: each .moment-session .piece-dN waits N gaps, and a drop lasts DROP_S', () => {
  const delays = [...appCss.matchAll(/\.moment-session \.piece-d(\d+) \{\s*animation-delay: ([\d.]+)s;/g)]
  expect(delays.length).toBeGreaterThan(5)
  for (const [, n, secs] of delays) expect(Number(secs)).toBeCloseTo(Number(n) * GAP_S, 5)
  expect(Number(/\.moment-session \.piece-new \{[^}]*animation-duration: ([\d.]+)s/.exec(appCss)?.[1])).toBe(DROP_S)
})

test('a session added by hand that earned pieces: the sheet closes and the session moment opens, with focus in it', async () => {
  await open({ journey: journeyAt(FROST.countedSecs) })
  onStop = (s) => ({
    ...s, rev: s.rev + 1, journey: journeyAt(FROST.countedSecs + 3600),
    sessions: [{ id: 'm1', subjectId: 's1', startTime: NOW - 3_600_000, endTime: NOW, duration: 3600, source: 'manual' }],
  })
  await click(button('Add a session')!)
  await settle()
  expect(q('[role="dialog"] h2')?.textContent).toBe('Add session')
  await click(button('Add')!)
  await settle()
  await settle()
  expect(sessionDialog()).not.toBeNull()
  expect(host.querySelectorAll('[role="dialog"]').length).toBe(1)
  expect(sessionDialog()!.textContent).toContain('1h on CSC1101')
  expect(sessionDialog()!.contains(document.activeElement)).toBe(true)
})
