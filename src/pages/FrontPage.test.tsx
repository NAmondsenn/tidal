import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { renderToString } from 'react-dom/server'
import { FrontPage } from './FrontPage'
import { SignInCard } from './SignInCard'
import { boot, mutate, resetStoreForTests } from '../lib/store'
import type { Preview, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import { placeAt } from '../lib/journey'
import type { Journey } from '../lib/types'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The page's stylesheet as text (Vitest does not load CSS files, and the page's types do not include Node's). */
function stylesheet(): string {
  const { process } = globalThis as unknown as { process: { cwd(): string; getBuiltinModule(name: string): { readFileSync(path: string, encoding: string): string } } }
  return process.getBuiltinModule('node:fs').readFileSync(`${process.cwd()}/src/styles/app.css`, 'utf8')
}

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

// Sunday 13 December 2026, 12:00 London time; the week began on Monday 7 December.
const NOON = new Date(2026, 11, 13, 12, 0, 0).getTime()
const preview: Omit<Preview, 'journey'> = {
  totalSecs: 36 * 3600 + 5 * 60,
  todaySecs: 6 * 3600 + 44 * 60,
  goalSecs: 2 * 3600,
  week: { start: '2026-12-07', days: [3600, 7200, 7500, 0, 0, 0, 24240], goalDays: 3 },
  streakDays: 2,
  weeksActive: 7,
}
const approvedUser: User = {
  id: 'u1', username: 'nat', displayName: 'Nat', email: null, role: 'user', status: 'approved', createdAt: 0, approvedAt: null, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function mount() {
  await act(async () => root.render(<FrontPage />))
  await settle()
}

/** Types into an input the way a person does, so React sees the change. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const field = (id: string) => host.querySelector<HTMLInputElement>(`#${id}`)!
const button = (name: string) => [...host.querySelectorAll('button, a')].find((b) => b.textContent?.trim() === name) as HTMLElement
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const submit = () => click(host.querySelector('form button[type="submit"]')!)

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
  window.history.replaceState(null, '', '/')
})

/* ---------- The preview ---------- */

test('the preview numbers render from /api/preview and nothing else is read', async () => {
  await mount()
  const text = host.textContent ?? ''
  expect(host.querySelector('h1')?.textContent).toBe('Tidal')
  expect(text).toContain('Example · read only')
  expect(text).toContain('6h 44m')
  expect(text).toContain('/ 2h')
  expect(host.querySelector('[aria-label="Daily goal: 337 percent"]')).not.toBeNull()
  expect(text).toContain('36h 5m')
  expect(text).toContain('2 days')
  expect(text).toContain('Weeks active')
  // 3600 + 7200 + 7500 + 24240 = 42540 s = 11h 49m
  expect(text).toContain('11h 49m')
  expect(text).toContain('3 of 7')
  const paths = fetchMock.mock.calls.map(([url]) => url as string).sort()
  expect(paths).toEqual(['/api/auth-options', '/api/preview'])
})

test('the front page never shows subjects, exams, the timer, stats, settings or the Review link', async () => {
  await mount()
  const text = host.textContent ?? ''
  for (const word of ['Subjects', 'Exams', 'Timer', 'Stats', 'Settings', 'Review', 'Counts towards']) expect(text).not.toContain(word)
})

// An example journey as the preview sends it: Frost Isle, 12 of 60, three islands finished, subject sizes as numbers only.
const { fraction: _f, ...placed } = placeAt((1800 + 366) * 60)
void _f
const FROST: Journey = {
  ...NEW_JOURNEY,
  day: '2026-12-13',
  countedSecs: (1800 + 366) * 60,
  ...placed,
  finished: [0, 1, 2].map((island) => ({ island, at: NOON - 86_400_000, studySecs: 3600 })),
  boostsToday: { daily: true, weekly: false },
  features: { ...NEW_JOURNEY.features, subjectHours: [20, 10, 6], weeksActive: 7, totalHours: 36 },
}

test("the island card, the boost line, the islands finished and the journey strip come from the preview's journey", async () => {
  routes['GET /preview'] = ok({ preview, journey: FROST, generatedAt: NOON })
  await mount()
  const card = host.querySelector('.island-card')!
  expect(card.querySelector('h2')?.textContent).toBe('Frost Isle')
  expect(card.querySelector('.island-upgrades')?.textContent).toBe('12 of 60 upgrades')
  expect(card.querySelector('.island-next')?.textContent).toBe('next in 24 min')
  expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['View the map'])
  expect(host.querySelector('.today-card .today-status')?.textContent).toBe('+15 min island boost')
  expect(host.querySelector('.totals-card')?.textContent).toContain('3Islands finished')
  const strip = host.querySelector('.journey-card')!
  expect(strip.querySelector('h3')?.textContent).toBe('The journey')
  expect(strip.querySelector('.journey-count')?.textContent).toBe('3 of 10 islands finished')
  expect(strip.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('All ten islands in a row: 3 finished, Frost Isle being built, 6 still locked')
  // The strip comes after the second row (Today, This week, the totals).
  const order = [...host.querySelector('.front-grid')!.children].map((c) => c.className)
  expect(order.findIndex((c) => c.includes('journey-card'))).toBeGreaterThan(order.findIndex((c) => c.includes('totals-card')))
  // Read from /api/preview alone, and nothing hidden shows: no subject or exam names, no timer.
  const paths = fetchMock.mock.calls.map(([url]) => url as string).sort()
  expect(paths).toEqual(['/api/auth-options', '/api/preview'])
  const text = host.textContent ?? ''
  for (const word of ['CSC', 'Timer', 'Counts towards', 'Replay']) expect(text).not.toContain(word)
  // "Exam" alone, but not the eyebrow's "Example".
  expect(text).not.toMatch(/Exam(?!ple)/)
  expect(host.querySelectorAll('.journey-card svg text, .island-card svg text')).toHaveLength(0)
})

test('View the map goes to the map', async () => {
  routes['GET /preview'] = ok({ preview, journey: FROST, generatedAt: NOON })
  await mount()
  const push = vi.spyOn(window.history, 'pushState')
  await click(button('View the map'))
  expect(push).toHaveBeenCalledWith(null, '', '/map')
  push.mockRestore()
})

test('the card and the strip follow the preview when it is read again', async () => {
  await mount()
  expect(host.querySelector('.island-card h2')?.textContent).toBe('Sandbar')
  expect(host.querySelector('.journey-count')?.textContent).toBe('0 of 10 islands finished')
  routes['GET /preview'] = ok({ preview, journey: FROST, generatedAt: NOON + 30_000 })
  await advance(30_000)
  expect(host.querySelector('.island-card h2')?.textContent).toBe('Frost Isle')
  expect(host.querySelector('.journey-count')?.textContent).toBe('3 of 10 islands finished')
})

test('the preview is read again every 30 seconds, but not while the page is hidden', async () => {
  await mount()
  expect(calls('GET /preview')).toHaveLength(1)
  routes['GET /preview'] = ok({ preview: { ...preview, totalSecs: 40 * 3600 }, journey: NEW_JOURNEY, generatedAt: NOON + 30_000 })
  await advance(30_000)
  expect(calls('GET /preview')).toHaveLength(2)
  expect(host.textContent).toContain('40h')
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await advance(60_000)
  expect(calls('GET /preview')).toHaveLength(2)
  visibility.mockReturnValue('visible')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
  expect(calls('GET /preview')).toHaveLength(3)
  visibility.mockRestore()
})

test('a preview that cannot be read says so, and one that fails later keeps the last numbers', async () => {
  routes['GET /preview'] = 'offline'
  await mount()
  expect(host.textContent).toContain('The example is not available right now.')
  // No empty sea block beside the words.
  expect(host.querySelector('.island-card-waiting')).toBeNull()
  routes['GET /preview'] = ok({ preview, journey: NEW_JOURNEY, generatedAt: NOON })
  await advance(30_000)
  expect(host.textContent).toContain('36h 5m')
  expect(host.querySelector('.island-card-waiting')).toBeNull()
  routes['GET /preview'] = 'offline'
  await advance(30_000)
  expect(host.textContent).toContain('36h 5m')
})

/* ---------- Signing in ---------- */

test('Continue with Google appears only when the server says it is on', async () => {
  await mount()
  expect(host.textContent).not.toContain('Continue with Google')
  await act(async () => root.unmount())
  routes['GET /auth-options'] = ok({ google: true })
  root = createRoot(host)
  await mount()
  const link = button('Continue with Google') as HTMLAnchorElement
  expect(link.getAttribute('href')).toBe('/auth/google/start')
})

test('the card offers a username and a password, and signing in posts them and boots', async () => {
  routes['POST /login'] = (body) => ok({ status: 'approved', user: { ...approvedUser, body } })
  routes['GET /me'] = ok({ user: approvedUser })
  routes['GET /state'] = 'offline'
  await mount()
  expect(host.textContent).toContain('Track your own study')
  expect(host.textContent).toContain('Time your study and grow your own islands. New sign-ups require approval.')
  type(field('signin-username'), 'nat')
  type(field('signin-password'), 'correct horse')
  await submit()
  expect(calls('POST /login')).toHaveLength(1)
  expect(JSON.parse(calls('POST /login')[0][1].body as string)).toEqual({ username: 'nat', password: 'correct horse' })
  expect(calls('GET /me')).toHaveLength(1)
})

test('a refused sign-in shows the server message under the button, clears the password and focuses it', async () => {
  routes['POST /login'] = { status: 401, body: { error: 'That username or password is wrong.' } }
  await mount()
  type(field('signin-username'), 'nat')
  type(field('signin-password'), 'nope nope')
  await submit()
  const alert = host.querySelector('[role="alert"]')!
  expect(alert.textContent).toBe('That username or password is wrong.')
  expect(field('signin-password').value).toBe('')
  expect(field('signin-username').value).toBe('nat')
  expect(document.activeElement).toBe(field('signin-password'))
  // The message sits after the button.
  const signIn = host.querySelector('form button[type="submit"]')!
  expect(signIn.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(calls('GET /me')).toHaveLength(0)
})

test('"You were signed out." shows on the card after a session ends', async () => {
  routes['GET /me'] = ok({ user: approvedUser })
  routes['GET /state'] = ok({
    rev: 1, subjects: [], exams: [], sessions: [], timer: { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 },
    settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 },
  })
  routes['POST /timer'] = { status: 401, body: { error: 'Sign in first.' } }
  await act(async () => { await boot() })
  await act(async () => { await mutate('POST', '/timer', { action: 'stop' }) })
  await mount()
  expect(host.querySelector('[role="status"]')?.textContent).toBe('You were signed out.')
})

/* ---------- Creating an account ---------- */

test('"New here? Create an account" switches the card, and Create account posts the three fields and boots', async () => {
  routes['POST /signup'] = ok({ status: 'pending', user: { ...approvedUser, status: 'pending' } })
  routes['GET /me'] = ok({ user: { ...approvedUser, status: 'pending' } })
  await mount()
  await click(host.querySelector('.switch-mode button')!)
  expect(host.textContent).toContain('3 to 24 letters, digits, dots, dashes or underscores')
  expect(host.textContent).toContain('Use at least 8 characters, with a capital letter, a number and a special character.')
  expect(host.textContent).not.toContain('8 to 200 characters')
  expect(field('signup-confirm').autocomplete).toBe('new-password')
  expect(host.textContent).toContain('Display name (optional)')
  expect(host.textContent).toContain('Already have an account?')
  type(field('signup-username'), 'new.person')
  type(field('signup-display'), 'New Person')
  type(field('signup-password'), 'Long enough 1')
  type(field('signup-confirm'), 'Long enough 1')
  await submit()
  expect(JSON.parse(calls('POST /signup')[0][1].body as string)).toEqual({ username: 'new.person', displayName: 'New Person', password: 'Long enough 1' })
  expect(calls('GET /me')).toHaveLength(1)
})

test('a refused sign-up shows the message, keeps what was typed, and Sign in switches back', async () => {
  routes['POST /signup'] = { status: 400, body: { error: 'That username is taken.' } }
  await mount()
  await click(host.querySelector('.switch-mode button')!)
  type(field('signup-username'), 'nat')
  type(field('signup-password'), 'Long enough 1')
  type(field('signup-confirm'), 'Long enough 1')
  await submit()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('That username is taken.')
  expect(field('signup-username').value).toBe('nat')
  await click(host.querySelector('.switch-mode button')!)
  expect(field('signin-username')).not.toBeNull()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('')
})

test('a sign-up whose boxes differ, or whose password breaks the rule, says so under the button and sends nothing', async () => {
  routes['POST /signup'] = ok({ status: 'pending', user: { ...approvedUser, status: 'pending' } })
  routes['GET /me'] = ok({ user: { ...approvedUser, status: 'pending' } })
  await mount()
  await click(host.querySelector('.switch-mode button')!)
  type(field('signup-username'), 'new.person')
  type(field('signup-password'), 'Long enough 1')
  type(field('signup-confirm'), 'Long enough 2')
  await submit()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("The passwords don't match.")
  const rule = 'Use at least 8 characters, with a capital letter, a number and a special character.'
  for (const weak of ['long enough 1', 'Long enough x', 'Longenough11']) {
    type(field('signup-password'), weak)
    type(field('signup-confirm'), weak)
    await submit()
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(rule)
  }
  expect(calls('POST /signup')).toHaveLength(0)
  expect(field('signup-username').value).toBe('new.person')
  type(field('signup-password'), 'Long enough 1')
  type(field('signup-confirm'), 'Long enough 1')
  await submit()
  expect(calls('POST /signup')).toHaveLength(1)
})

test('the header buttons choose the form and focus its first field', async () => {
  await mount()
  await click(button('Create an account'))
  expect(field('signup-username')).not.toBeNull()
  expect(document.activeElement).toBe(field('signup-username'))
  await click(button('Sign in'))
  expect(field('signin-username')).not.toBeNull()
  expect(document.activeElement).toBe(field('signin-username'))
})

/* ---------- Messages from the address bar ---------- */

test.each([
  ['failed', "Google sign-in didn't work. Try again."],
  ['declined', 'This account was not approved.'],
  ['closed', 'Sign-ups are closed for now.'],
])('?signin=%s shows once and leaves the address', async (value, message) => {
  window.history.replaceState(null, '', `/?signin=${value}&keep=1#top`)
  await mount()
  expect(host.querySelector('[role="status"]')?.textContent).toBe(message)
  expect(window.location.search).toBe('?keep=1')
  expect(window.location.hash).toBe('#top')
  // A second visit to the front page (the address is clean now) shows nothing.
  await act(async () => root.unmount())
  root = createRoot(host)
  await mount()
  expect(host.querySelector('[role="status"]')?.textContent).toBe('')
  expect(host.querySelector('.card-notice')).toBeNull()
})

/* ---------- Carried from Task 5's review ---------- */

test('a refused sign-in with 403 clears and focuses the password too', async () => {
  routes['POST /login'] = { status: 403, body: { error: 'This account was not approved.' } }
  await mount()
  type(field('signin-username'), 'nat')
  type(field('signin-password'), 'nope nope')
  await submit()
  expect(field('signin-password').value).toBe('')
  expect(document.activeElement).toBe(field('signin-password'))
})

test('a sign-in that could not reach the server keeps the password, and does not move the cursor', async () => {
  routes['POST /login'] = 'offline'
  await mount()
  type(field('signin-username'), 'nat')
  type(field('signin-password'), 'right password')
  await submit()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Can’t reach Tidal right now.')
  expect(field('signin-password').value).toBe('right password')
  expect(document.activeElement).not.toBe(field('signin-password'))
})

test('a sign-in refused with 429 (too many tries) keeps the password', async () => {
  routes['POST /login'] = { status: 429, body: { error: 'Too many attempts. Try again later.' } }
  await mount()
  type(field('signin-username'), 'nat')
  type(field('signin-password'), 'right password')
  await submit()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('Too many attempts. Try again later.')
  expect(field('signin-password').value).toBe('right password')
  expect(document.activeElement).not.toBe(field('signin-password'))
})

test('the alert regions stay in the page but take no space when empty: nothing inside them, and a rule that drops their gap', async () => {
  await mount()
  const empty = host.querySelector('.form-error')!
  expect(empty.getAttribute('role')).toBe('alert')
  expect(empty.childNodes).toHaveLength(0)
  const notices = host.querySelector('.notice-region')!
  expect(notices.getAttribute('role')).toBe('status')
  expect(notices.childNodes).toHaveLength(0)
  await click(host.querySelector('.switch-mode button')!)
  expect(host.querySelector('.form-error')!.childNodes).toHaveLength(0)
  // The flex gap above an empty region is taken back, so the card is no taller for it.
  expect(stylesheet()).toMatch(/\.form-error:empty[^{]*\{[^}]*margin-top:\s*-12px/)
  expect(stylesheet()).toMatch(/\.notice-region:empty[^{]*\{[^}]*margin-top:\s*-12px/)
})

test('notices are put into the live region after mount, so a screen reader announces them', async () => {
  const html = renderToString(<SignInCard mode="signin" onMode={() => {}} messages={['You were signed out.']} focusRequest={0} />)
  expect(html).toContain('role="status"')
  expect(html).not.toContain('You were signed out.')
  window.history.replaceState(null, '', '/?signin=failed')
  await mount()
  expect(host.querySelector('.notice-region')?.textContent).toBe("Google sign-in didn't work. Try again.")
})

test('a notice that changes while the card is up replaces the old one in the same region', async () => {
  const el = document.createElement('div')
  const r = createRoot(el)
  await act(async () => r.render(<SignInCard mode="signin" onMode={() => {}} messages={['One.']} focusRequest={0} />))
  const region = el.querySelector('.notice-region')!
  expect(region.textContent).toBe('One.')
  await act(async () => r.render(<SignInCard mode="signin" onMode={() => {}} messages={['One.', 'Two.']} focusRequest={0} />))
  expect(el.querySelector('.notice-region')).toBe(region)
  expect([...region.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['One.', 'Two.'])
  await act(async () => r.unmount())
})
