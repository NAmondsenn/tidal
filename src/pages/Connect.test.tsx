import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { leave } from '../lib/connect'
import { resetStoreForTests } from '../lib/store'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import type { Preview, User } from '../lib/types'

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
const preview: Omit<Preview, 'journey'> = {
  totalSecs: 3600, todaySecs: 0, goalSecs: 7200, week: { start: '2026-12-07', days: [0, 0, 0, 0, 0, 0, 0], goalDays: 0 }, streakDays: 0, weeksActive: 0,
}
const sam: User = {
  id: 'u1', username: 'sam', displayName: ' Sam Kerr ', email: null, role: 'user', status: 'approved', createdAt: 0, approvedAt: null, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}
const study = { rev: 1, subjects: [], exams: [], sessions: [], timer: { active: false }, settings: {}, journey: NEW_JOURNEY }
const NOTES = { app: { id: 'notes', name: 'Notes' }, via: 'password', auto: false }
const SIGNED_OUT = { status: 401, body: { error: 'Sign in first.' } }
const APP_CODE = 'https://notes.example/auth/callback?code=c&state=s'

/** The server with `user` signed in (null: nobody), answering the connect request as `request`. */
function serve(user: User | null, request: unknown = NOTES) {
  routes = {
    'GET /preview': ok({ preview, journey: NEW_JOURNEY, generatedAt: NOON }),
    'GET /auth-options': ok({ google: false }),
    'GET /me': user ? ok({ user }) : SIGNED_OUT,
    'GET /state': ok(study),
    'GET /connect': request ? ok(request) : { status: 404, body: { error: 'No sign-in.' } },
    'POST /connect/approve': ok({ redirect: APP_CODE }),
    'POST /connect/cancel': ok({ redirect: 'https://notes.example/?signin=cancelled' }),
    'POST /logout': ok({ ok: true }),
  }
}

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })

async function mount(address = '/?connect=1') {
  window.history.replaceState(null, '', address)
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const field = (id: string) => host.querySelector<HTMLInputElement>(`#${id}`)!
const button = (name: string) => [...host.querySelectorAll('button, a')].find((b) => b.textContent?.trim() === name) as HTMLElement
const click = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) }); await settle() }
const text = () => host.textContent ?? ''

/** Fills the card's form in and presses its button, as a person signing in. */
async function signInHere() {
  type(field('signin-username'), 'sam')
  type(field('signin-password'), 'a long enough password')
  await click(host.querySelector('form button[type="submit"]')!)
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  leave.to = vi.fn()
  resetStoreForTests()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  serve(null)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

/* ---------- Signed out ---------- */

test('signed out: the card is headed "Sign in to continue to Notes" and says Notes uses your Tidal account', async () => {
  await mount()
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
  expect(text()).toContain('Notes uses your Tidal account.')
  expect(text()).not.toContain('Track your own study')
  expect(text()).not.toContain('Example · read only')
  expect(calls('POST /connect/approve')).toHaveLength(0)
})

test('via=signup opens Create an account first', async () => {
  serve(null, { ...NOTES, via: 'signup' })
  await mount()
  expect(host.querySelector('form')?.getAttribute('aria-label')).toBe('Create an account')
  await click(button('Sign in'))
  expect(host.querySelector('form')?.getAttribute('aria-label')).toBe('Sign in')
})

test('via=signup: the card is headed "Create a Tidal account to continue to Notes" while the sign-up form shows, and follows the switch', async () => {
  serve(null, { ...NOTES, via: 'signup' })
  await mount()
  const title = () => host.querySelector('#signin-title')?.textContent
  expect(host.querySelector('form')?.getAttribute('aria-label')).toBe('Create an account')
  expect(title()).toBe('Create a Tidal account to continue to Notes')
  expect(text()).toContain('Notes uses your Tidal account.')
  await click(button('Sign in'))
  expect(host.querySelector('form')?.getAttribute('aria-label')).toBe('Sign in')
  expect(title()).toBe('Sign in to continue to Notes')
  await click(button('Create an account'))
  expect(host.querySelector('form')?.getAttribute('aria-label')).toBe('Create an account')
  expect(title()).toBe('Create a Tidal account to continue to Notes')
})

test('via=google goes straight to Google when Google is offered, and shows the card when it is not', async () => {
  serve(null, { ...NOTES, via: 'google' })
  routes['GET /auth-options'] = ok({ google: true })
  await mount()
  expect(leave.to).toHaveBeenCalledTimes(1)
  expect(leave.to).toHaveBeenCalledWith('/auth/google/start')
})

test('via=google, signed in already: Use another account shows the sign-in card and does not go to Google', async () => {
  serve(sam, { ...NOTES, via: 'google' })
  routes['GET /auth-options'] = ok({ google: true })
  await mount()
  expect(text()).toContain('Continue to Notes as Sam Kerr')
  let signedIn = true
  routes['POST /logout'] = () => { signedIn = false; return ok({ ok: true }) }
  routes['GET /me'] = () => (signedIn ? ok({ user: sam }) : SIGNED_OUT)
  await click(button('Use another account'))
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
  expect(leave.to).not.toHaveBeenCalled()
})

test('via=google with Google not offered shows the card and does not leave', async () => {
  serve(null, { ...NOTES, via: 'google' })
  await mount()
  expect(leave.to).not.toHaveBeenCalled()
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
})

test('a Google sign-in that failed shows its message and does not start Google again', async () => {
  serve(null, { ...NOTES, via: 'google' })
  routes['GET /auth-options'] = ok({ google: true })
  await mount('/?signin=failed&connect=1')
  expect(leave.to).not.toHaveBeenCalled()
  expect(text()).toContain("Google sign-in didn't work. Try again.")
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
  expect(window.location.search).toBe('?connect=1')
})

test('signing in on the card asks for the code at once and goes to the app', async () => {
  await mount()
  let signedIn = false
  routes['GET /me'] = () => (signedIn ? ok({ user: sam }) : SIGNED_OUT)
  routes['GET /connect'] = () => ok({ ...NOTES, auto: signedIn })
  routes['POST /login'] = () => { signedIn = true; return ok({ status: 'approved', user: sam }) }
  await signInHere()
  expect(calls('GET /connect').length).toBeGreaterThanOrEqual(2)
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
  expect(text()).toContain('Taking you to Notes')
})

test('a sign-in the server does not vouch for (auto false) shows the continue card instead', async () => {
  await mount()
  let signedIn = false
  routes['GET /me'] = () => (signedIn ? ok({ user: sam }) : SIGNED_OUT)
  routes['POST /login'] = () => { signedIn = true; return ok({ status: 'approved', user: sam }) }
  await signInHere()
  expect(host.querySelector('h3')?.textContent).toBe('Continue to Notes as Sam Kerr')
  expect(calls('POST /connect/approve')).toHaveLength(0)
  expect(leave.to).not.toHaveBeenCalled()
})

test('creating an account on the card goes on to the app as a waiting account', async () => {
  serve(null, { ...NOTES, via: 'signup' })
  await mount()
  let signedUp = false
  const waiting: User = { ...sam, status: 'pending' }
  routes['GET /me'] = () => (signedUp ? ok({ user: waiting }) : SIGNED_OUT)
  routes['GET /state'] = { status: 403, body: { error: 'Waiting.', status: 'pending' } }
  routes['GET /connect'] = () => ok({ ...NOTES, via: 'signup', auto: signedUp })
  routes['POST /signup'] = () => { signedUp = true; return ok({ status: 'pending', user: waiting }) }
  type(field('signup-username'), 'sam')
  type(field('signup-password'), 'Long enough 1')
  type(field('signup-confirm'), 'Long enough 1')
  await click(host.querySelector('form button[type="submit"]')!)
  await settle()
  expect(calls('POST /signup')).toHaveLength(1)
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

/* ---------- Signed in ---------- */

test('signed in already: "Continue to Notes as Sam Kerr", and nothing is asked until Continue is pressed', async () => {
  serve(sam)
  await mount()
  expect(host.querySelector('h3')?.textContent).toBe('Continue to Notes as Sam Kerr')
  expect(calls('POST /connect/approve')).toHaveLength(0)
  expect(leave.to).not.toHaveBeenCalled()
  await click(button('Continue'))
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

test('the username stands in when there is no display name', async () => {
  serve({ ...sam, displayName: '  ' })
  await mount()
  expect(host.querySelector('h3')?.textContent).toBe('Continue to Notes as sam')
})

test('an approved account on a connect address sees the continue card, not the app', async () => {
  serve(sam)
  await mount()
  expect(text()).not.toContain('Summary')
  expect(text()).toContain('Continue to Notes as Sam Kerr')
})

test('Use another account signs out and shows the sign-in card, and signing in then goes straight on', async () => {
  serve(sam)
  await mount()
  let signedIn = true
  routes['POST /logout'] = () => { signedIn = false; return ok({ ok: true }) }
  routes['GET /me'] = () => (signedIn ? ok({ user: sam }) : SIGNED_OUT)
  routes['GET /connect'] = () => ok({ ...NOTES, auto: false })
  await click(button('Use another account'))
  expect(calls('POST /logout')).toHaveLength(1)
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
  routes['POST /login'] = () => { signedIn = true; return ok({ status: 'approved', user: sam }) }
  routes['GET /connect'] = () => ok({ ...NOTES, auto: signedIn })
  await signInHere()
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

test('a declined account sees "This account was not approved." and no code is asked for', async () => {
  routes['GET /me'] = ok({ user: { ...sam, status: 'declined' } })
  routes['GET /state'] = { status: 403, body: { error: 'No.', status: 'declined' } }
  routes['GET /connect'] = ok({ ...NOTES, auto: true })
  await mount()
  expect(text()).toContain('This account was not approved.')
  expect(button('Use another account')).toBeDefined()
  expect(button('Cancel')).toBeDefined()
  expect(calls('POST /connect/approve')).toHaveLength(0)
  expect(leave.to).not.toHaveBeenCalled()
})

test('coming back from Google with ?connect=resume and auto true asks for the code without a tap', async () => {
  serve(sam, { ...NOTES, via: 'google', auto: true })
  await mount('/?connect=resume')
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

test('?connect=resume with auto false shows the continue card and posts nothing until Continue is pressed', async () => {
  serve(sam, { ...NOTES, via: 'google', auto: false })
  await mount('/?connect=resume')
  expect(text()).toContain('Continue to Notes as Sam Kerr')
  expect(calls('POST /connect/approve')).toHaveLength(0)
  await click(button('Continue'))
  expect(calls('POST /connect/approve')).toHaveLength(1)
})

/* ---------- Cancel, expired and failing ---------- */

test('Cancel posts the cancel and goes where the server says', async () => {
  serve(sam)
  await mount()
  await click(button('Cancel'))
  expect(calls('POST /connect/cancel')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith('https://notes.example/?signin=cancelled')
})

test('Cancel on the signed-out card works too', async () => {
  await mount()
  await click(button('Cancel'))
  expect(calls('POST /connect/cancel')).toHaveLength(1)
  expect(leave.to).toHaveBeenCalledWith('https://notes.example/?signin=cancelled')
})

test('?connect=invalid says the link has expired, and Open Tidal shows the front page', async () => {
  await mount('/?connect=invalid')
  expect(text()).toContain('This sign-in link has expired')
  expect(text()).toContain('Go back to the app and sign in again.')
  expect(calls('GET /connect')).toHaveLength(0)
  await click(button('Open Tidal'))
  expect(text()).toContain('Example · read only')
  expect(window.location.search).not.toContain('connect')
})

test('no request on the server says the link has expired too', async () => {
  serve(sam, null)
  await mount()
  expect(text()).toContain('This sign-in link has expired')
  await click(button('Open Tidal'))
  expect(window.location.search).not.toContain('connect')
  expect(text()).toContain('Summary')
})

test('an approve that finds no request any more shows the expired card', async () => {
  serve(sam)
  routes['POST /connect/approve'] = { status: 404, body: { error: 'No sign-in.' } }
  await mount()
  await click(button('Continue'))
  expect(text()).toContain('This sign-in link has expired')
  expect(leave.to).not.toHaveBeenCalled()
})

test('any other failure of Continue keeps the card and says so', async () => {
  serve(sam)
  routes['POST /connect/approve'] = 'offline'
  await mount()
  await click(button('Continue'))
  expect(text()).toContain("That didn't work. Try again.")
  expect(host.querySelector('h3')?.textContent).toBe('Continue to Notes as Sam Kerr')
  routes['POST /connect/approve'] = ok({ redirect: APP_CODE })
  await click(button('Continue'))
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

test('a failed automatic approve falls back to the continue card', async () => {
  serve(sam, { ...NOTES, auto: true })
  routes['POST /connect/approve'] = 'offline'
  await mount('/?connect=resume')
  expect(calls('POST /connect/approve')).toHaveLength(1)
  expect(text()).toContain("That didn't work. Try again.")
  expect(button('Continue')).toBeDefined()
})

test('a session that ended during Continue goes to the sign-in card', async () => {
  serve(sam)
  routes['POST /connect/approve'] = SIGNED_OUT
  await mount()
  await click(button('Continue'))
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Notes')
})

test('the server being unreachable shows the connection card', async () => {
  routes['GET /me'] = 'offline'
  await mount()
  expect(text()).toContain('Can’t reach Tidal right now.')
})

test('GetFlashed is named as GetFlashed', async () => {
  serve(sam, { app: { id: 'flashcards', name: 'GetFlashed' }, via: 'password', auto: false })
  await mount()
  expect(host.querySelector('h3')?.textContent).toBe('Continue to GetFlashed as Sam Kerr')
})

test('Blank is named as Blank, with its own icon', async () => {
  serve(sam, { app: { id: 'blank', name: 'Blank' }, via: 'password', auto: false })
  await mount()
  expect(host.querySelector('h3')?.textContent).toBe('Continue to Blank as Sam Kerr')
  expect(host.querySelector('.connect-app-name')?.textContent).toBe('Blank')
  expect(host.querySelector('.connect-app-icon svg')?.classList.contains('lucide-sparkles')).toBe(true)
  await click(button('Continue'))
  expect(leave.to).toHaveBeenCalledWith(APP_CODE)
})

test('each app has its own icon: Notes, GetFlashed and Blank', async () => {
  const icons: [string, string, string][] = [['notes', 'Notes', 'lucide-notebook-pen'], ['flashcards', 'GetFlashed', 'lucide-layers'], ['blank', 'Blank', 'lucide-sparkles']]
  for (const [id, name, icon] of icons) {
    serve(sam, { app: { id, name }, via: 'password', auto: false })
    await mount()
    expect(host.querySelector('.connect-app-icon svg')?.classList.contains(icon), `${name}: ${icon}`).toBe(true)
    expect(host.querySelectorAll('.connect-app-icon svg'), name).toHaveLength(1)
    await act(async () => root.unmount())
    resetStoreForTests()
    root = createRoot(host)
  }
})

test('signed out, Blank gets the sign-in card headed "Sign in to continue to Blank"', async () => {
  serve(null, { app: { id: 'blank', name: 'Blank' }, via: 'password', auto: false })
  await mount()
  expect(host.querySelector('#signin-title')?.textContent).toBe('Sign in to continue to Blank')
  expect(text()).toContain('Blank uses your Tidal account.')
  expect(host.querySelector('.connect-app-icon svg')?.classList.contains('lucide-sparkles')).toBe(true)
})

test('an app Tidal does not know is no sign-in: the link-expired card', async () => {
  serve(sam, { app: { id: 'tidal', name: 'Tidal' }, via: 'password', auto: false })
  await mount()
  expect(text()).toContain('This sign-in link has expired')
  expect(host.querySelector('.connect-app')).toBeNull()
})
