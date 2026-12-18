import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act } from 'react'
import { App } from '../App'
import { DeclinedCard, OfflineCard, WaitingCard } from './WaitingCard'
import { resetStoreForTests, useApp } from '../lib/store'
import type { Preview, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- A pretend server ---------- */

type Answer = { status: number; body: unknown } | 'offline'
type Handler = Answer | ((body: unknown) => Answer)
let routes: Record<string, Handler>
const fetchMock = vi.fn()
fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
  const handler = routes[`${init.method} ${url.replace(/^\/api/, '')}`]
  const answer = typeof handler === 'function' ? handler(init.body ? JSON.parse(init.body as string) : undefined) : handler ?? { status: 404, body: { error: 'Not found.' } }
  if (answer === 'offline') throw new TypeError('Failed to fetch')
  return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
})
const calls = (key: string) => fetchMock.mock.calls.filter(([url, init]) => `${init.method} ${url.replace(/^\/api/, '')}` === key)
const ok = (body: unknown): Answer => ({ status: 200, body })

const NOON = new Date(2026, 11, 13, 12, 0, 0).getTime()
const preview: Omit<Preview, 'journey'> = { totalSecs: 3600, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 1 }
const user = (status: User['status'], displayName = 'Sam'): User => ({
  id: 'u1', username: 'sam.k', displayName, email: null, role: 'user', status, createdAt: 0, approvedAt: null, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
})
const studyState = {
  rev: 1, subjects: [], exams: [], sessions: [], timer: { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 },
  settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 },
  journey: NEW_JOURNEY,
}

const WAITING_COPY =
  'Thanks for signing up, Sam. New sign-ups require admin approval. You will be signed in automatically once your account has been approved. In the meantime, you can view the example.'

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const cardButton = (name: string) => [...host.querySelectorAll('.status-card button')].find((b) => b.textContent?.trim() === name) as HTMLElement
const text = () => host.textContent ?? ''

async function mountApp() {
  await act(async () => root.render(<App />))
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  routes = { 'GET /preview': ok({ preview, journey: NEW_JOURNEY, generatedAt: NOON }), 'GET /auth-options': ok({ google: false }) }
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  resetStoreForTests()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/* ---------- Waiting ---------- */

test('a waiting account sees the front page with the waiting card, the exact copy and the display name', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await mountApp()
  expect(host.querySelector('h1')?.textContent).toBe('Tidal')
  expect(text()).toContain('Example · read only')
  expect(host.querySelector('.signin-card')).toBeNull()
  const card = host.querySelector('.status-card')!
  expect(card.querySelector('h3')?.textContent).toBe('Waiting for approval')
  expect(card.querySelector('[role="status"]')?.textContent).toBe(WAITING_COPY)
  expect(card.querySelector('svg')).not.toBeNull()
  expect(card.textContent).toContain('Signed in as sam.k')
  expect(cardButton('Sign out')).toBeTruthy()
  expect(text()).not.toContain('em dash')
  expect(text()).not.toContain('—')
})

test('a waiting account with no display name is greeted by its username', async () => {
  routes['GET /me'] = ok({ user: user('pending', '') })
  await mountApp()
  expect(host.querySelector('.status-card [role="status"]')?.textContent).toContain('Thanks for signing up, sam.k.')
})

test('a display name of spaces alone counts as none: the username greets instead', async () => {
  routes['GET /me'] = ok({ user: user('pending', '   ') })
  await mountApp()
  expect(host.querySelector('.status-card [role="status"]')?.textContent).toContain('Thanks for signing up, sam.k.')
})

test('a display name is greeted without the spaces around it', async () => {
  routes['GET /me'] = ok({ user: user('pending', '  Sam  ') })
  await mountApp()
  expect(host.querySelector('.status-card [role="status"]')?.textContent).toContain('Thanks for signing up, Sam.')
})

test('Sign out posts /logout and returns to the sign-in card with no notice', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  routes['POST /logout'] = ok({ ok: true })
  await mountApp()
  await click(cardButton('Sign out'))
  expect(calls('POST /logout')).toHaveLength(1)
  expect(host.querySelector('.status-card')).toBeNull()
  expect(text()).toContain('Track your own study')
  expect(host.querySelector('.notice-region')?.textContent).toBe('')
})

test('the header shows the waiting pill and a Sign out that signs out too', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  routes['POST /logout'] = ok({ ok: true })
  await mountApp()
  const bar = host.querySelector('.topbar')!
  expect(bar.textContent).toContain('Waiting for approval')
  await click([...bar.querySelectorAll('button')].find((b) => b.textContent === 'Sign out')!)
  expect(calls('POST /logout')).toHaveLength(1)
  expect(text()).toContain('Track your own study')
})

test('Review Focus 2: approved on the second check, Summary opens within 30 seconds of it and the screen never blanks', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  routes['GET /state'] = ok(studyState)
  await mountApp()
  expect(calls('GET /me')).toHaveLength(1)
  await advance(30_000) // first check: still waiting
  expect(calls('GET /me')).toHaveLength(2)
  expect(host.querySelector('.status-card')).not.toBeNull()
  routes['GET /me'] = ok({ user: user('approved') })
  // Watch every change to the page from here: there is never a moment with nothing on it.
  const blank: string[] = []
  const watch = new MutationObserver(() => { if (!host.querySelector('.topbar')) blank.push(host.innerHTML) })
  watch.observe(host, { childList: true, subtree: true })
  await advance(30_000) // second check: approved
  watch.disconnect()
  expect(blank).toEqual([])
  expect(calls('GET /state')).toHaveLength(1)
  expect(host.querySelector('.front')).toBeNull()
  expect(host.querySelector('.status-card')).toBeNull()
  expect(host.querySelector('.topbar')).not.toBeNull()
})

test('a re-run boot from the waiting card never shows the loading screen', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  routes['GET /state'] = ok(studyState)
  const phases: string[] = []
  function Spy() { phases.push(useApp().phase); return null }
  const probeHost = document.createElement('div')
  const probe = createRoot(probeHost)
  await act(async () => probe.render(<Spy />))
  await mountApp()
  routes['GET /me'] = ok({ user: user('approved') })
  await advance(30_000)
  expect([...new Set(phases)]).toEqual(['loading', 'pending', 'ready']) // loading only before the first answer; then pending until ready
  await act(async () => probe.unmount())
})

test('Review Focus 2: declined on a check switches to the declined card, and the checks stop', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await mountApp()
  routes['GET /me'] = ok({ user: user('declined') })
  await advance(30_000)
  const card = host.querySelector('.status-card')!
  expect(card.querySelector('[role="status"]')?.textContent).toBe('This account was not approved.')
  expect(card.textContent).not.toContain('Thanks for signing up')
  expect(cardButton('Sign out')).toBeTruthy()
  expect(host.querySelector('.topbar')?.textContent).not.toContain('Waiting for approval')
  const before = calls('GET /me').length
  await advance(120_000)
  expect(calls('GET /me')).toHaveLength(before)
})

test('a declined account sees the declined card straight away, with Sign out', async () => {
  routes['GET /me'] = ok({ user: user('declined') })
  routes['POST /logout'] = ok({ ok: true })
  await mountApp()
  expect(host.querySelector('.signin-card')).toBeNull()
  expect(host.querySelector('.status-card [role="status"]')?.textContent).toBe('This account was not approved.')
  await click(cardButton('Sign out'))
  expect(calls('POST /logout')).toHaveLength(1)
  expect(text()).toContain('Track your own study')
})

test('the checks wait for a visible page and run when it comes back', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await mountApp()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await advance(90_000)
  expect(calls('GET /me')).toHaveLength(1)
  visibility.mockReturnValue('visible')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
  expect(calls('GET /me')).toHaveLength(2)
  visibility.mockRestore()
})

test('a check that fails keeps the card and tries again at the next one', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await mountApp()
  routes['GET /me'] = 'offline'
  await advance(30_000)
  expect(host.querySelector('.status-card h3')?.textContent).toBe('Waiting for approval')
  routes['GET /me'] = ok({ user: user('pending') })
  await advance(30_000)
  expect(calls('GET /me')).toHaveLength(3)
  expect(host.querySelector('.status-card h3')?.textContent).toBe('Waiting for approval')
})

test('a check that finds the session over goes back to the sign-in card', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await mountApp()
  routes['GET /me'] = { status: 401, body: { error: 'Sign in first.' } }
  await advance(30_000)
  expect(host.querySelector('.status-card')).toBeNull()
  expect(text()).toContain('Track your own study')
  expect(host.querySelector('.notice-region')?.textContent).toBe('You were signed out.')
  expect(calls('GET /me')).toHaveLength(2) // no boot, no loop
})

test('the checks stop when the page is signed out', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  routes['POST /logout'] = ok({ ok: true })
  await mountApp()
  await click(cardButton('Sign out'))
  const before = calls('GET /me').length
  await advance(120_000)
  expect(calls('GET /me')).toHaveLength(before)
})

/* ---------- Offline ---------- */

test('offline, the front page shows "Can’t reach Tidal right now." and Try again boots again, with no blank screen', async () => {
  routes['GET /me'] = 'offline'
  await mountApp()
  const card = host.querySelector('.status-card')!
  expect(host.querySelector('.signin-card')).toBeNull()
  expect(host.querySelector('h1')?.textContent).toBe('Tidal')
  expect(card.querySelector('[role="status"]')?.textContent).toBe('Can’t reach Tidal right now.')
  expect(host.querySelector('.topbar')?.textContent).not.toContain('Create an account')
  routes['GET /me'] = ok({ user: user('approved') })
  routes['GET /state'] = ok(studyState)
  const blank: string[] = []
  const watch = new MutationObserver(() => { if (!host.querySelector('.topbar')) blank.push(host.innerHTML) })
  watch.observe(host, { childList: true, subtree: true })
  await click(cardButton('Try again'))
  watch.disconnect()
  expect(calls('GET /me')).toHaveLength(2)
  expect(blank).toEqual([])
  expect(host.querySelector('.front')).toBeNull()
})

test('Try again with the server still gone stays on the offline card', async () => {
  routes['GET /me'] = 'offline'
  await mountApp()
  await click(cardButton('Try again'))
  expect(calls('GET /me')).toHaveLength(2)
  expect(cardButton('Try again')).toBeTruthy()
  expect(host.querySelector('.status-card [role="status"]')?.textContent).toBe('Can’t reach Tidal right now.')
})

/* ---------- Announced after mount ---------- */

test('the text is put into the live region after mount, so it is announced', () => {
  // Rendering to a string runs no effects: what it shows is what the page shows at the moment it mounts.
  const waiting = renderToString(<WaitingCard user={user('pending')} />)
  const declined = renderToString(<DeclinedCard />)
  const offline = renderToString(<OfflineCard />)
  for (const html of [waiting, declined, offline]) {
    expect(html).toContain('role="status"')
    expect(html).not.toContain('Thanks for signing up')
    expect(html).not.toContain('not approved.</')
    expect(html).not.toContain('Can’t reach')
  }
})
