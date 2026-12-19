import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import { resetStoreForTests } from '../lib/store'
import type { Journey, Preview, StudyState, Timer, User } from '../lib/types'
import * as scenes from '../islands/scenes'
import appCss from '../styles/app.css?raw'

// The map's builder, wrapped so a test can count how often it draws.
vi.mock('../islands/scenes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../islands/scenes')>()
  return { ...real, mapScene: vi.fn(real.mapScene) }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- Wednesday 9 December 2026, 14:00 ---------- */

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14)
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const me: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/** A journey at `progress` seconds, placed the page's way, worked out today; the islands before it finished on days of their own. */
function journeyAt(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  const finished = Array.from({ length: placed.island }, (_, island) => ({ island, at: at(1 + island, 9), studySecs: (island + 2.5) * 3600 }))
  return { ...NEW_JOURNEY, day: '2026-12-09', countedSecs: progress, ...placed, finished, ...over }
}
// His account on switch-over day: Frost Isle, 12 of 60.
const FROST = journeyAt((1800 + 366) * 60)

/* ---------- A pretend server ---------- */

let server: StudyState
let signedIn = true
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
fetchMock.mockImplementation(async (url: string) => {
  if (url === '/api/me') return signedIn ? reply(200, { user: me }) : reply(401, { error: 'Not signed in.' })
  if (url === '/api/state') return reply(200, server)
  if (url.startsWith('/api/state?rev=')) return reply(200, { rev: server.rev, unchanged: true })
  if (url === '/api/preview') {
    const preview: Omit<Preview, 'journey'> = {
      totalSecs: 0, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 1,
    }
    return reply(200, { preview, journey: previewJourney, generatedAt: NOW })
  }
  if (url === '/api/auth-options') return reply(200, { google: false })
  return reply(404, { error: 'Not found.' })
})
let previewJourney: Journey = FROST

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)]
const spots = () => qa('.map-spot')
const spot = (name: string) => spots().find((b) => b.getAttribute('aria-label')?.startsWith(name + ',')) as HTMLElement
const sheetText = () => q('[role="dialog"]')?.textContent ?? ''

async function open(path = '/map', state: Partial<StudyState> = {}) {
  server = {
    rev: 1, journey: FROST, subjects: [], exams: [], sessions: [], timer: idle,
    settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 20, longSessionHours: 3 },
    ...state,
  }
  window.history.replaceState(null, '', path)
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

let scrolled: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  fetchMock.mockClear()
  vi.mocked(scenes.mapScene).mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled as unknown as typeof Element.prototype.scrollIntoView
  signedIn = true
  previewJourney = FROST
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
  window.history.replaceState(null, '', '/')
})

/* ---------- The page ---------- */

test('/map signed in is the Map page: the title, the picture of all ten islands and a button over each, the Grand Isle first', async () => {
  await open()
  expect(window.location.pathname).toBe('/map')
  expect(q('h1')?.textContent).toBe('Map')
  expect(q('.topnav a[aria-current="page"]')?.textContent).toBe('Map')
  const picture = q('.map-scene [role="img"]')!
  expect(picture.querySelectorAll(':scope > svg')).toHaveLength(1)
  expect(picture.getAttribute('aria-label')).toBe('The ten islands from the Sandbar at the bottom to the Grand Isle at the top: 3 finished, Frost Isle being built, 6 still locked')
  expect(spots().map((b) => b.getAttribute('aria-label'))).toEqual([
    'The Grand Isle, locked, unlocks at 330 h',
    'Shadow Isle, locked, unlocks at 260 h',
    'Aether Isle, locked, unlocks at 190 h',
    'Mushroom Grove, locked, unlocks at 140 h',
    'Volcano Isle, locked, unlocks at 90 h',
    'Candy Isle, locked, unlocks at 60 h',
    'Frost Isle, current island, 12 of 60 upgrades',
    "Pharaoh's Sands, finished",
    'Jungle Falls, finished',
    'Sandbar, finished',
  ])
  // Each button sits over its spot: placed in percentages of the picture, so it follows the picture's width.
  const frost = spot('Frost Isle')
  expect(frost.style.left).toMatch(/%$/)
  expect(frost.style.top).toMatch(/%$/)
  expect(frost.style.width).toMatch(/%$/)
  expect(frost.style.height).toMatch(/%$/)
  const tops = spots().map((b) => parseFloat(b.style.top))
  expect([...tops].sort((a, b) => a - b)).toEqual(tops)
  expect(host.textContent).not.toContain('Replay')
})

test('it opens scrolled to the current island, once', async () => {
  await open()
  expect(scrolled).toHaveBeenCalledTimes(1)
  expect(vi.mocked(scrolled).mock.contexts[0]).toBe(spot('Frost Isle'))
  await advance(5000)
  expect(scrolled).toHaveBeenCalledTimes(1)
  // The shell's own scroll to the top on a page change must not undo it.
  expect(window.scrollTo).not.toHaveBeenCalled()
})

test('a page change to the map from Summary scrolls to the island too, and leaves it for other pages', async () => {
  await open('/')
  expect(scrolled).not.toHaveBeenCalled()
  const link = qa('.topnav a').find((a) => a.textContent === 'Map')!
  await click(link)
  expect(window.location.pathname).toBe('/map')
  expect(scrolled).toHaveBeenCalledTimes(1)
  expect(window.scrollTo).not.toHaveBeenCalled()
  await click(qa('.topnav a').find((a) => a.textContent === 'Stats')!)
  expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
})

test("a finished island's sheet: its name, living feature, when it was finished and the hours spent on it", async () => {
  await open()
  await click(spot('Jungle Falls'))
  const dialog = q('[role="dialog"]')!
  expect(dialog.querySelector('h2')?.textContent).toBe('Jungle Falls')
  expect(sheetText()).toContain('Waterfall')
  expect(sheetText()).toContain('Grows with your best streak')
  expect(sheetText()).toContain('Finished 2 Dec')
  expect(sheetText()).toContain('3.5 h studied on it')
  expect(sheetText()).not.toContain('Unlocks')
  expect(sheetText()).not.toContain('Current')
})

test("the current island's sheet says its upgrades, a locked one when it unlocks", async () => {
  await open()
  await click(spot('Frost Isle'))
  expect(q('[role="dialog"] h2')?.textContent).toBe('Frost Isle')
  expect(sheetText()).toContain('Aurora')
  expect(sheetText()).toContain('Brighter for every week you study')
  expect(sheetText()).toContain('Current: 12 of 60 upgrades')
  expect(sheetText()).not.toContain('studied on it')
  await click(qa('[role="dialog"] button').find((b) => b.textContent === 'Done')!)
  expect(q('[role="dialog"]')).toBeNull()
  await click(spot('Candy Isle'))
  expect(q('[role="dialog"] h2')?.textContent).toBe('Candy Isle')
  expect(sheetText()).toContain('Lollipops')
  expect(sheetText()).toContain('Unlocks at 60 h')
  expect(sheetText()).not.toContain('studied on it')
  await click(qa('[role="dialog"] button').find((b) => b.textContent === 'Done')!)
  await click(spot('The Grand Isle'))
  expect(sheetText()).toContain('Unlocks at 330 h')
})

test('the Grand Isle, once reached, counts upgrades with no total', async () => {
  await open('/map', { journey: journeyAt((330 * 60 + 12 * 120 + 30) * 60) })
  await click(spot('The Grand Isle'))
  expect(sheetText()).toContain('Current: 12 upgrades')
  await click(qa('[role="dialog"] button').find((b) => b.textContent === 'Done')!)
  await click(spot('Shadow Isle'))
  expect(sheetText()).toContain('Finished 9 Dec')
})

test('a finished island with no record of its finish (an edited history) says it is finished and nothing more', async () => {
  await open('/map', { journey: { ...FROST, finished: [] } })
  await click(spot('Sandbar'))
  expect(sheetText()).toContain('Finished')
  expect(sheetText()).not.toContain('studied on it')
})

/* ---------- Drawn once ---------- */

test('the map is drawn once, not for every second of a running timer, and again when an upgrade lands (Review Focus 4)', async () => {
  const draw = vi.mocked(scenes.mapScene)
  // 29 minutes into the 30 of Frost Isle's next-but-one upgrade: a running timer on top of the counted study.
  const ran = 20 * 60_000
  await open('/map', { timer: { ...idle, active: true, subjectId: 's1', startedAt: NOW - ran, elapsedMs: ran, from: NOW } as Timer })
  const first = draw.mock.calls.length
  expect(first).toBeLessThanOrEqual(2)
  await advance(10_000)
  expect(draw.mock.calls.length).toBe(first)
  // Past the next upgrade (24 min away from 20 min in): the picture is drawn again.
  await advance(5 * 60_000)
  expect(draw.mock.calls.length).toBeGreaterThan(first)
  const second = draw.mock.calls.length
  await advance(10_000)
  expect(draw.mock.calls.length).toBe(second)
})

/* ---------- The tab bar and the top navigation ---------- */

test('Map follows Summary in the top navigation and in the phone tab bar', async () => {
  await open('/')
  expect(qa('.topnav a').map((a) => a.textContent)).toEqual(['Summary', 'Map', 'Stats', 'Exams', 'Settings'])
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('640px'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  await open('/map')
  const bar = q('nav.tabbar')!
  expect([...bar.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Summary', 'Map', 'Stats', 'Exams', 'Settings'])
  expect(bar.querySelector('a[aria-current="page"]')?.textContent).toBe('Map')
})

/* ---------- A phone, 360px wide (Review Focus 4) ---------- */

test('the picture is as wide as its box and as tall as its shape, so the map scrolls up and down only', () => {
  const rule = (selector: string) => {
    const at = appCss.indexOf(`\n${selector} {`)
    return at < 0 ? '' : appCss.slice(at, appCss.indexOf('}', at))
  }
  expect(rule('.map-picture svg')).toMatch(/width: 100%/)
  expect(rule('.map-picture svg')).toMatch(/height: auto/)
  expect(rule('.map-scene')).toMatch(/position: relative/)
  expect(rule('.map-scene')).toMatch(/max-width: \d+px/)
  expect(rule('.map-card')).toMatch(/overflow: hidden/)
  expect(rule('.map-spot')).toMatch(/position: absolute/)
})

test('the hover tint on an island is only for a pointer that can hover, so it never sticks after a touch', () => {
  expect(appCss).toMatch(/@media \(hover: hover\) \{\s*\.map-spot:hover \{[^}]*background/)
  // No other .map-spot:hover rule sits outside that media query.
  expect(appCss.match(/\.map-spot:hover/g)).toHaveLength(1)
})

/* ---------- Signed out ---------- */

test('signed out, /map is the same page read-only from the preview alone: no Replay, the same sheets, nothing else read', async () => {
  signedIn = false
  await open('/map')
  expect(window.location.pathname).toBe('/map')
  expect(q('h1')?.textContent).toBe('Map')
  expect(q('.topnav')).toBeNull()
  expect(q('.tabbar')).toBeNull()
  expect(spots()).toHaveLength(10)
  expect(host.textContent).not.toContain('Replay')
  expect(scrolled).toHaveBeenCalledTimes(1)
  expect(vi.mocked(scrolled).mock.contexts[0]).toBe(spot('Frost Isle'))
  await click(spot('Jungle Falls'))
  expect(sheetText()).toContain('Finished 2 Dec')
  await click(qa('[role="dialog"] button').find((b) => b.textContent === 'Done')!)
  await click(spot('Frost Isle'))
  expect(sheetText()).toContain('Current: 12 of 60 upgrades')
  const paths = [...new Set(fetchMock.mock.calls.map(([url]) => url as string))].sort()
  expect(paths).toEqual(['/api/me', '/api/preview'])
})

test('signed out, the map follows the preview when it is read again, and Back returns to the front page', async () => {
  signedIn = false
  previewJourney = NEW_JOURNEY
  await open('/map')
  expect(spot('Sandbar').getAttribute('aria-label')).toBe('Sandbar, current island, 0 of 60 upgrades')
  previewJourney = FROST
  await advance(30_000)
  expect(spot('Frost Isle').getAttribute('aria-label')).toBe('Frost Isle, current island, 12 of 60 upgrades')
  const back = qa('button, a').find((b) => b.textContent === 'Back')!
  await click(back)
  expect(window.location.pathname).toBe('/')
  expect(q('.front h1')?.textContent).toBe('Tidal')
})

test('signed out with no preview yet, it says it is loading, and when the preview cannot be read, that it is not available', async () => {
  signedIn = false
  fetchMock.mockImplementationOnce(async () => reply(401, { error: 'Not signed in.' }))
  const real = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => (url === '/api/preview' ? reply(503, { error: 'Down.' }) : real(url, init)))
  await open('/map')
  expect(spots()).toHaveLength(0)
  expect(q('.preview-note')?.textContent).toBe('The example is not available right now.')
  fetchMock.mockImplementation(real)
})
