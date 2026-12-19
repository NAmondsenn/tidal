import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { resetStoreForTests, showToast } from '../lib/store'
import type { StudyState, User } from '../lib/types'
import tokensCss from '../styles/tokens.css?raw'
import appCss from '../styles/app.css?raw'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

const user = (over: Partial<User> = {}): User => ({
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: null, role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false, ...over,
})
const study = (over: Partial<StudyState> = {}): StudyState => ({
  rev: 1,
  journey: NEW_JOURNEY,
  subjects: [{ id: 's1', name: 'CSC1101', color: '#34c759' }],
  exams: [],
  sessions: [],
  timer: { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 },
  settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 5, promptEnabled: false, promptAfterMins: 20, longSessionHours: 3 },
  ...over,
})
const runningTimer = (paused = false, elapsedMs = 75_000) => ({
  active: true, paused, subjectId: 's1', startedAt: 1, elapsedMs, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000,
})

let me: User
let state: StudyState
let pending = 0

function setMedia(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('640px'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  fetchMock.mockReset()
  me = user()
  state = study()
  pending = 0
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/me') return reply(200, { user: me })
    if (url.startsWith('/api/state')) return reply(200, state)
    if (url === '/api/timer') return reply(200, state)
    if (url === '/api/admin/accounts') {
      return reply(200, { accounts: Array.from({ length: pending }, (_, i) => user({ id: `p${i}`, status: 'pending' })), accountLimit: 20 })
    }
    if (url === '/api/logout') return reply(200, { ok: true })
    void init
    return reply(200, {})
  })
  resetStoreForTests()
  window.history.replaceState(null, '', '/')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  document.title = 'Tidal'
})

async function open() {
  await act(async () => root.render(<App />))
  await flush()
  await flush()
}
const accountButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Account"]')!
const menuItems = () => [...host.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent ?? '')
// The store's own activity pings (a key press counts as activity) are not the timer being changed.
const timerCalls = () =>
  fetchMock.mock.calls.filter((c) => c[0] === '/api/timer').map((c) => JSON.parse(c[1].body as string)).filter((b) => b.action !== 'activity')
const press = async (target: Element, key = ' ') =>
  act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : key, bubbles: true, cancelable: true })) })

test('the top navigation lists the five pages and marks the one the address names', async () => {
  window.history.replaceState(null, '', '/stats')
  await open()
  const links = [...host.querySelectorAll('.topnav a')]
  expect(links.map((a) => a.textContent)).toEqual(['Summary', 'Map', 'Stats', 'Exams', 'Settings'])
  const current = host.querySelectorAll('.topnav a[aria-current="page"]')
  expect(current.length).toBe(1)
  expect(current[0].textContent).toBe('Stats')
  expect(host.querySelector('h1')?.textContent).toBe('Stats')
})

test('a click on a navigation link goes there without reloading and moves the highlight', async () => {
  await open()
  const exams = [...host.querySelectorAll<HTMLAnchorElement>('.topnav a')].find((a) => a.textContent === 'Exams')!
  await act(async () => exams.click())
  expect(window.location.pathname).toBe('/exams')
  expect(host.querySelector('.topnav a[aria-current="page"]')?.textContent).toBe('Exams')
  expect(host.querySelector('h1')?.textContent).toBe('Exams and coursework')
})

test('an unknown path goes to the Summary, and so does the admin page for someone who is not the admin', async () => {
  window.history.replaceState(null, '', '/nowhere')
  await open()
  expect(window.location.pathname).toBe('/')
  expect(host.querySelector('h1')?.textContent).toBe('Summary')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  window.history.replaceState(null, '', '/admin')
  await open()
  expect(window.location.pathname).toBe('/')
  expect(host.querySelector('h1')?.textContent).toBe('Summary')
})

test('the admin page opens for the admin', async () => {
  me = user({ role: 'admin' })
  window.history.replaceState(null, '', '/admin')
  await open()
  expect(window.location.pathname).toBe('/admin')
  expect(host.querySelector('h1')?.textContent).toBe('Admin')
})

test('the account menu shows the name and username, Settings and Sign out, and Admin only for the admin', async () => {
  await open()
  expect(host.querySelector('[role="menu"]')).toBeNull()
  expect(accountButton().textContent).toBe('S')
  await act(async () => accountButton().click())
  const menu = host.querySelector('[role="menu"]')!
  expect(menu.textContent).toContain('Sam Kerr')
  expect(menu.textContent).toContain('sam.k')
  expect(menuItems()).toEqual(['Settings', 'Sign out'])
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  me = user({ role: 'admin' })
  await open()
  await act(async () => accountButton().click())
  expect(menuItems()).toEqual(['Settings', 'Admin', 'Sign out'])
})

test('the admin is asked for the waiting accounts and sees their count; a user is never asked', async () => {
  pending = 3
  await open()
  expect(fetchMock.mock.calls.some((c) => c[0] === '/api/admin/accounts')).toBe(false)
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  me = user({ role: 'admin' })
  await open()
  await act(async () => accountButton().click())
  const badge = host.querySelector('[role="menu"] .badge')
  expect(badge?.textContent).toBe('3')
})

test('with nobody waiting there is no badge', async () => {
  me = user({ role: 'admin' })
  pending = 0
  await open()
  await act(async () => accountButton().click())
  expect(host.querySelector('.badge')).toBeNull()
})

test('Escape closes the account menu and gives focus back to the button', async () => {
  await open()
  await act(async () => accountButton().click())
  await press(host.querySelector('[role="menuitem"]')!, 'Escape')
  expect(host.querySelector('[role="menu"]')).toBeNull()
  expect(document.activeElement).toBe(accountButton())
})

test('Sign out in the menu signs the account out', async () => {
  await open()
  await act(async () => accountButton().click())
  const out = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === 'Sign out')!
  await act(async () => out.click())
  await flush()
  expect(fetchMock.mock.calls.some((c) => c[0] === '/api/logout')).toBe(true)
  expect(host.querySelector('.topnav')).toBeNull()
})

test('while the timer runs the header shows it, and it links to the Summary; paused it says so', async () => {
  state = study({ timer: runningTimer(false, 75_000) })
  window.history.replaceState(null, '', '/stats')
  await open()
  const pill = host.querySelector<HTMLAnchorElement>('.live-pill')!
  expect(pill.textContent).toBe('01:15')
  expect(pill.getAttribute('href')).toBe('/')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  state = study({ timer: runningTimer(true, 75_000) })
  await open()
  expect(host.querySelector('.live-pill')?.textContent).toBe('Paused')
  expect(host.querySelector('.live-pill')?.className).toContain('paused')
})

test('no pill when the timer is off', async () => {
  await open()
  expect(host.querySelector('.live-pill')).toBeNull()
})

test('the document title follows the timer', async () => {
  await open()
  expect(document.title).toBe('Tidal')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  state = study({ timer: runningTimer(false, 75_000) })
  await open()
  expect(document.title).toBe('01:15 · Tidal')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  state = study({ timer: runningTimer(true, 75_000) })
  await open()
  expect(document.title).toBe('Paused · Tidal')
})

test('Space starts the timer on the chosen subject when nothing has focus', async () => {
  await open()
  await press(document.body)
  expect(timerCalls()).toEqual([{ action: 'start', subjectId: 's1' }])
})

test('Space pauses a running timer and resumes a paused one', async () => {
  state = study({ timer: runningTimer(false) })
  await open()
  await press(document.body)
  expect(timerCalls()).toEqual([{ action: 'pause' }])
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  fetchMock.mockClear()
  state = study({ timer: runningTimer(true) })
  await open()
  await press(document.body)
  expect(timerCalls()).toEqual([{ action: 'resume' }])
})

test('Space does nothing while something has focus, with no subject, or while a sheet is open', async () => {
  await open()
  const button = accountButton()
  button.focus()
  await press(button)
  expect(timerCalls()).toEqual([])
  button.blur()
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  state = study({ subjects: [] })
  await open()
  await press(document.body)
  expect(timerCalls()).toEqual([])
})

test('Space does nothing while a dialog is open', async () => {
  await open()
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  document.body.append(dialog)
  await press(document.body)
  dialog.remove()
  expect(timerCalls()).toEqual([])
  await press(document.body)
  expect(timerCalls().length).toBe(1)
})

test('Space leaves a held key alone and a modifier combination to the browser', async () => {
  await open()
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', repeat: true, bubbles: true })) })
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true })) })
  expect(timerCalls()).toEqual([])
})

test('on a phone the page has a tab bar (Summary, Map, Stats, Exams, Settings) with the current page marked', async () => {
  setMedia(true)
  window.history.replaceState(null, '', '/exams')
  await open()
  const bar = host.querySelector('nav.tabbar')!
  expect(bar).not.toBeNull()
  expect([...bar.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Summary', 'Map', 'Stats', 'Exams', 'Settings'])
  expect(bar.querySelectorAll('a svg').length).toBe(5)
  expect(bar.querySelector('a[aria-current="page"]')?.textContent).toBe('Exams')
  expect(host.querySelector('.shell')?.className).toContain('is-phone')
})

test('wider than a phone there is no tab bar', async () => {
  setMedia(false)
  await open()
  expect(host.querySelector('.tabbar')).toBeNull()
  expect(host.querySelector('.shell')?.className).not.toContain('is-phone')
  expect(host.querySelector('.topnav')).not.toBeNull()
})

test('a toast shows on the signed-in page and, being at App level, on the front page too', async () => {
  await open()
  await act(async () => showToast('Saved.'))
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Saved.')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  me = user()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/me') return reply(401, { error: 'Sign in first.' })
    if (url === '/api/preview') return reply(200, { preview: { totalSecs: 0, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 0 }, journey: NEW_JOURNEY, generatedAt: 0 })
    return reply(200, { google: false })
  })
  await open()
  await act(async () => showToast('Hello there.'))
  const texts = [...host.querySelectorAll('[role="status"]')].map((e) => e.textContent)
  expect(texts).toContain('Hello there.')
})

/* ---------- Carried from the shell's review ---------- */

test('on a phone there is no brand bar: the page title leads, with the account button and the running timer beside it', async () => {
  setMedia(true)
  state = study({ timer: runningTimer(false, 75_000) })
  await open()
  expect(host.querySelector('.shell-header')).toBeNull()
  expect(host.querySelector('.brand')).toBeNull()
  const head = host.querySelector('.page-head')!
  expect(head.querySelector('h1')?.textContent).toBe('Summary')
  expect(head.querySelector('button[aria-label="Account"]')).not.toBeNull()
  expect(head.querySelector('.live-pill')?.textContent).toBe('01:15')
  // Every page has the same head, with its own title.
  await act(async () => [...host.querySelectorAll<HTMLAnchorElement>('.tabbar a')].find((a) => a.textContent === 'Stats')!.click())
  const stats = host.querySelector('.page-head')!
  expect(stats.querySelector('h1')?.textContent).toBe('Stats')
  expect(stats.querySelector('button[aria-label="Account"]')).not.toBeNull()
  expect(host.querySelectorAll('button[aria-label="Account"]')).toHaveLength(1)
})

test('wider than a phone the account button and the timer stay in the top bar, not by the title', async () => {
  setMedia(false)
  state = study({ timer: runningTimer(false, 75_000) })
  await open()
  expect(host.querySelector('.shell-header button[aria-label="Account"]')).not.toBeNull()
  expect(host.querySelector('.shell-header .live-pill')).not.toBeNull()
  expect(host.querySelector('.page-head button[aria-label="Account"]')).toBeNull()
  expect(host.querySelector('.page-head .live-pill')).toBeNull()
})

test('a 401 on the admin’s waiting count signs the page out with the notice', async () => {
  me = user({ role: 'admin' })
  const normal = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/accounts') return reply(401, { error: 'Sign in first.' })
    if (url === '/api/preview') return reply(200, { preview: { totalSecs: 0, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 0 }, journey: NEW_JOURNEY, generatedAt: 0 })
    if (url === '/api/auth-options') return reply(200, { google: false })
    return normal(url, init)
  })
  await open()
  await flush()
  expect(host.querySelector('.topnav')).toBeNull()
  expect(host.textContent).toContain('You were signed out.')
})

test('a display name of only spaces gives the username’s initial', async () => {
  me = user({ displayName: '   ' })
  await open()
  expect(accountButton().textContent).toBe('S')
})

test('the toast sits above the tab bar only where there is one', async () => {
  setMedia(true)
  await open()
  expect(host.querySelector('.toast-host')?.classList.contains('above-tabbar')).toBe(true)
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/me') return reply(401, { error: 'Sign in first.' })
    if (url === '/api/preview') return reply(200, { preview: { totalSecs: 0, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 0 }, journey: NEW_JOURNEY, generatedAt: 0 })
    return reply(200, { google: false })
  })
  await open()
  expect(host.querySelector('.tabbar')).toBeNull()
  expect(host.querySelector('.toast-host')?.classList.contains('above-tabbar')).toBe(false)
})

test('the board’s colours: the tab bar and the account initial, and a page that does not shift when a sheet opens', () => {
  const dark = tokensCss.slice(tokensCss.indexOf(":root[data-theme='dark']"), tokensCss.indexOf(":root[data-theme='light']"))
  expect(dark).toMatch(/--tabbar:\s*#12151b/)
  expect(dark).toMatch(/--account-bg:\s*#2b3a55/)
  expect(dark).toMatch(/--account-text:\s*#cfe2ff/)
  const light = tokensCss.slice(tokensCss.indexOf(":root[data-theme='light']"))
  expect(light.match(/--tabbar:/g)).toHaveLength(2) // the light set and the automatic one
  expect(light.match(/--account-text:/g)).toHaveLength(2)
  expect(appCss).toMatch(/\.tabbar\s*{[^}]*background:\s*var\(--tabbar\)/)
  expect(appCss).toMatch(/\.account-button\s*{[^}]*background:\s*var\(--account-bg\)[^}]*color:\s*var\(--account-text\)/)
  expect(appCss).toMatch(/html\s*{[^}]*scrollbar-gutter:\s*stable/)
})

const APPS = [
  { id: 'notes', name: 'Notes', url: 'https://notes.example' },
  { id: 'flashcards', name: 'GetFlashed', url: 'https://getflashed.example' },
  { id: 'blank', name: 'Blank', url: 'https://blank.example' },
]
const meWithApps = (apps: unknown) =>
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/me') return reply(200, { user: me, apps })
    if (url.startsWith('/api/state')) return reply(200, state)
    return reply(200, {})
  })

test('wider than a phone the top bar links to Notes, GetFlashed and Blank, each in a new tab', async () => {
  setMedia(false)
  meWithApps(APPS)
  await open()
  const links = [...host.querySelectorAll<HTMLAnchorElement>('.shell-header .app-links a')]
  expect(links.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href'), a.target])).toEqual([
    ['Notes', 'https://notes.example', '_blank'],
    ['GetFlashed', 'https://getflashed.example', '_blank'],
    ['Blank', 'https://blank.example', '_blank'],
  ])
  expect(links.every((a) => a.rel.includes('noopener'))).toBe(true)
  expect(links.every((a) => a.querySelector('img'))).toBe(true)
})

test('with no app addresses (or an older server) there are no app links', async () => {
  setMedia(false)
  meWithApps(undefined)
  await open()
  expect(host.querySelector('.app-links')).toBeNull()
})

test('on a phone the apps are in the account menu, after Settings', async () => {
  setMedia(true)
  meWithApps(APPS)
  await open()
  expect(host.querySelector('.app-links')).toBeNull()
  await act(async () => accountButton().click())
  expect(menuItems()).toEqual(['Settings', 'Notes', 'GetFlashed', 'Blank', 'Sign out'])
  const notes = [...host.querySelectorAll<HTMLAnchorElement>('[role="menu"] a')].find((a) => a.textContent === 'Notes')!
  expect(notes.href).toBe('https://notes.example/')
  expect(notes.target).toBe('_blank')
})
