import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { resetStoreForTests } from '../lib/store'
import type { AdminAccount, StudyState, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00 ---------- */

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14)
const TEMPORARY = 'Zx9-temp-Qk3vLm2w'

const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const STUDY: StudyState = {
  rev: 1,
  journey: NEW_JOURNEY,
  subjects: [{ id: 's1', name: 'CSC1101', color: '#007aff' }],
  exams: [],
  sessions: [],
  timer: idle,
  settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 },
}
const account = (patch: Partial<AdminAccount>): AdminAccount => ({
  id: 'x', username: 'x', displayName: 'X', email: null, role: 'user', status: 'approved',
  createdAt: at(1, 9), approvedAt: at(1, 10), lastSeenAt: null, hasPassword: true, hasGoogle: false, totalSecs: 0, apps: [], ...patch,
})
const ACCOUNTS: AdminAccount[] = [
  account({ id: 'a0', username: 'nathaniel', displayName: 'Nathaniel', role: 'admin', createdAt: at(1, 8), lastSeenAt: at(9, 13, 30), totalSecs: 36000 }),
  account({ id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', hasGoogle: true, createdAt: at(2, 9), totalSecs: 5400, apps: ['notes', 'flashcards', 'blank'] }),
  account({ id: 'p1', username: 'ada', displayName: 'Ada Lovelace', status: 'pending', hasPassword: false, hasGoogle: true, createdAt: at(8, 9, 5), approvedAt: null }),
  account({ id: 'p2', username: 'bob.b', displayName: 'Bob Brown', status: 'pending', createdAt: at(9, 8, 40), approvedAt: null, apps: ['blank'] }),
  account({ id: 'd1', username: 'dee', displayName: 'Dee Dunne', status: 'declined', hasPassword: false, hasGoogle: true, createdAt: at(3, 9), approvedAt: null, lastSeenAt: at(5, 18, 15), apps: ['flashcards'] }),
]

/* ---------- A pretend server ---------- */

let accounts: AdminAccount[]
let limit: number
let counts: boolean
let me: User
/** Answers to give instead, by "METHOD /path": a status and the server's words. */
let refusals: Record<string, { status: number; error: string }>
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
const toUser = ({ totalSecs, apps, ...user }: AdminAccount): User => (void totalSecs, void apps, { ...user, aiKey: false })
fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'
  const path = url.replace(/^\/api/, '')
  const body = init.body ? JSON.parse(init.body as string) : {}
  const refused = refusals[`${method} ${path}`]
  if (refused) return reply(refused.status, { error: refused.error })
  if (path === '/me') return reply(200, { user: me })
  if (path.startsWith('/state')) return reply(200, STUDY)
  if (path === '/admin/accounts' && method === 'GET') return reply(200, { accounts, accountLimit: limit })
  if (path === '/admin/config' && method === 'GET') return reply(200, { accountLimit: limit, adminHandAddedCount: counts })
  if (path === '/admin/config' && method === 'PATCH') {
    if (body.accountLimit !== undefined) limit = body.accountLimit
    if (body.adminHandAddedCount !== undefined) counts = body.adminHandAddedCount
    return reply(200, { accountLimit: limit, adminHandAddedCount: counts })
  }
  const status = path.match(/^\/admin\/accounts\/([\w-]+)\/(approve|decline)$/)
  if (status && method === 'POST') {
    const next = status[2] === 'approve' ? 'approved' : 'declined'
    accounts = accounts.map((a) => (a.id === status[1] ? { ...a, status: next } : a))
    return reply(200, { account: toUser(accounts.find((a) => a.id === status[1])!) })
  }
  const resetting = path.match(/^\/admin\/accounts\/([\w-]+)\/reset-password$/)
  if (resetting && method === 'POST') return reply(200, { temporaryPassword: TEMPORARY })
  const removing = path.match(/^\/admin\/accounts\/([\w-]+)$/)
  if (removing && method === 'DELETE') {
    accounts = accounts.filter((a) => a.id !== removing[1])
    return reply(200, { ok: true })
  }
  if (path === '/logout') return reply(200, { ok: true })
  return reply(404, { error: 'Not found.' })
})

/** The changes sent to `path` (exactly), as method and body. */
const sent = (path: string, method?: string) =>
  fetchMock.mock.calls
    .filter((c) => (c[0] as string).replace(/^\/api/, '').split('?')[0] === path && (c[1]?.method ?? 'GET') !== 'GET' && (!method || c[1]?.method === method))
    .map((c) => ({ method: c[1].method as string, body: c[1].body ? JSON.parse(c[1].body as string) : null }))
const gets = (path: string) => fetchMock.mock.calls.filter((c) => c[0] === `/api${path}` && (c[1]?.method ?? 'GET') === 'GET').length

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string, within: ParentNode = host) => [...within.querySelectorAll<HTMLElement>(sel)]
const text = (sel: string) => q(sel)?.textContent ?? ''
const toast = () => q('[role="status"]:not(.notice-region)')?.textContent ?? ''
const dialog = () => q('[role="dialog"]')
const alertDialog = () => q('[role="alertdialog"]')
const section = (title: string) => qa('.settings-section').find((s) => s.querySelector('h2')?.textContent === title)!
const button = (label: string, within: ParentNode = host) =>
  qa('button', within).find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined
/** The line in the queue or the accounts list that holds this name. */
const row = (title: string, name: string) => qa('.admin-row', section(title)).find((r) => r.querySelector('.admin-name')?.textContent === name)!
const names = (title: string) => qa('.admin-row .admin-name', section(title)).map((n) => n.textContent)

async function open(user: Partial<User> = {}, path = '/admin') {
  me = { ...toUser(ACCOUNTS[0]), ...user }
  window.history.replaceState(null, '', path)
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

const waitingBadge = async () => {
  await click(q('.account-button')!)
  const badge = q('[role="menu"] .badge')?.textContent ?? null
  await click(q('.account-button')!)
  return badge
}

let logged: string[]
const writeText = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  refusals = {}
  accounts = ACCOUNTS.map((a) => ({ ...a }))
  limit = 100
  counts = true
  fetchMock.mockClear()
  writeText.mockReset()
  writeText.mockResolvedValue(undefined)
  vi.stubGlobal('fetch', fetchMock)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  localStorage.clear()
  resetStoreForTests()
  logged = []
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')))
  }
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
})

/* ---------- The page ---------- */

test('the admin page has the three cards, the waiting queue and every account', async () => {
  await open()
  expect(text('.page-head h1')).toBe('Admin')
  expect(qa('.settings-section h2').map((h) => h.textContent)).toEqual(['Waiting for approval', 'Accounts', 'Limits'])
  // The queue: oldest first, with how they signed up and when.
  expect(names('Waiting for approval')).toEqual(['Ada Lovelace', 'Bob Brown'])
  const ada = row('Waiting for approval', 'Ada Lovelace').textContent!
  expect(ada).toContain('ada')
  expect(ada).toContain('Google')
  expect(ada).toContain('Tue 8 Dec, 09:05')
  expect(row('Waiting for approval', 'Bob Brown').textContent).toContain('Password')
  // Every account, the admin first.
  expect(names('Accounts')).toEqual(['Nathaniel', 'Sam Kerr', 'Ada Lovelace', 'Bob Brown', 'Dee Dunne'])
  const sam = row('Accounts', 'Sam Kerr').textContent!
  expect(sam).toContain('sam.k')
  expect(sam).toContain('Password and Google')
  expect(sam).toContain('Approved')
  expect(sam).toContain('never')
  expect(sam).toContain('1h 30m')
  expect(row('Accounts', 'Nathaniel').textContent).toContain('10h')
  expect(row('Accounts', 'Nathaniel').textContent).toContain('Wed 9 Dec, 13:30')
  expect(row('Accounts', 'Ada Lovelace').textContent).toContain('Waiting')
  const dee = row('Accounts', 'Dee Dunne').textContent!
  expect(dee).toContain('Declined')
  expect(dee).toContain('Sat 5 Dec, 18:15')
  expect(host.textContent).not.toContain('—')
})

test('Reset password and Delete are on every account but the admin’s own; the accounts are rows, not a table', async () => {
  await open()
  const own = row('Accounts', 'Nathaniel')
  expect(button('Reset password', own)).toBeUndefined()
  expect(button('Delete', own)).toBeUndefined()
  for (const name of ['Sam Kerr', 'Ada Lovelace', 'Bob Brown', 'Dee Dunne']) {
    expect(button('Reset password', row('Accounts', name))).toBeDefined()
    expect(button('Delete', row('Accounts', name))).toBeDefined()
  }
  expect(q('table')).toBeNull()
})

test('with nobody waiting the queue says so', async () => {
  accounts = accounts.filter((a) => a.status !== 'pending')
  await open()
  expect(section('Waiting for approval').textContent).toContain('No one is waiting.')
  expect(names('Waiting for approval')).toEqual([])
})

test('the lists ask again when the window is back, so a sign-up made meanwhile joins the queue', async () => {
  accounts = accounts.filter((a) => a.status !== 'pending')
  await open()
  expect(section('Waiting for approval').textContent).toContain('No one is waiting.')
  accounts = [...accounts, account({ id: 'p3', username: 'cy', displayName: 'Cy Young', status: 'pending', createdAt: at(9, 13), approvedAt: null })]
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await settle()
  expect(names('Waiting for approval')).toEqual(['Cy Young'])
  accounts = [...accounts, account({ id: 'p4', username: 'di', displayName: 'Di Dee', status: 'pending', createdAt: at(9, 13, 30), approvedAt: null })]
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
  expect(names('Waiting for approval')).toEqual(['Cy Young', 'Di Dee'])
  expect(await waitingBadge()).toBe('2')
})

test('a person who is not the admin cannot reach the page, and the admin routes are never asked', async () => {
  await open({ role: 'user' })
  expect(window.location.pathname).toBe('/')
  expect(q('.admin-row')).toBeNull()
  expect(gets('/admin/accounts')).toBe(0)
  expect(gets('/admin/config')).toBe(0)
})

test('a 401 while loading signs the page out; another failure offers Try again', async () => {
  refusals['GET /admin/config'] = { status: 401, error: 'Sign in first.' }
  await open()
  expect(host.textContent).toContain('You were signed out.')
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  refusals = { 'GET /admin/config': { status: 400, error: 'Not now.' } }
  await open()
  expect(host.textContent).toContain('Not now.')
  refusals = {}
  await click(button('Try again')!)
  await settle()
  expect(names('Accounts')).toContain('Sam Kerr')
})

/* ---------- Approve and decline ---------- */

test('Approve takes an account out of the queue, shows it approved, and the header’s waiting count follows at once', async () => {
  await open()
  expect(await waitingBadge()).toBe('2')
  const before = gets('/admin/accounts')
  await click(button('Approve', row('Waiting for approval', 'Ada Lovelace'))!)
  await settle()
  expect(sent('/admin/accounts/p1/approve')).toEqual([{ method: 'POST', body: {} }])
  expect(names('Waiting for approval')).toEqual(['Bob Brown'])
  expect(row('Accounts', 'Ada Lovelace').textContent).toContain('Approved')
  expect(toast()).toContain('Ada Lovelace')
  // The shell asked again straight away, without a page change or the window coming back.
  expect(gets('/admin/accounts')).toBeGreaterThan(before)
  expect(await waitingBadge()).toBe('1')
})

test('Decline takes an account out of the queue and keeps it, declined, in the list', async () => {
  await open()
  await click(button('Decline', row('Waiting for approval', 'Bob Brown'))!)
  await settle()
  expect(sent('/admin/accounts/p2/decline')).toHaveLength(1)
  expect(names('Waiting for approval')).toEqual(['Ada Lovelace'])
  expect(row('Accounts', 'Bob Brown').textContent).toContain('Declined')
  expect(await waitingBadge()).toBe('1')
})

test('a declined account can be approved later from the list', async () => {
  await open()
  await click(button('Approve', row('Accounts', 'Dee Dunne'))!)
  await settle()
  expect(sent('/admin/accounts/d1/approve')).toHaveLength(1)
  expect(row('Accounts', 'Dee Dunne').textContent).toContain('Approved')
  expect(button('Approve', row('Accounts', 'Dee Dunne'))).toBeUndefined()
})

test('a refused approval shows the server’s words and leaves the queue as it was', async () => {
  refusals['POST /admin/accounts/p1/approve'] = { status: 400, error: 'Sign-ups are closed for now.' }
  await open()
  await click(button('Approve', row('Waiting for approval', 'Ada Lovelace'))!)
  await settle()
  expect(toast()).toBe('Sign-ups are closed for now.')
  expect(names('Waiting for approval')).toEqual(['Ada Lovelace', 'Bob Brown'])
})

/* ---------- Reset password ---------- */

test('Reset password shows the temporary password once, with Copy, and never keeps it', async () => {
  await open()
  await click(button('Reset password', row('Accounts', 'Sam Kerr'))!)
  expect(sent('/admin/accounts/u1/reset-password')).toEqual([])
  await click(button('Reset', alertDialog()!)!)
  await settle()
  expect(alertDialog()).toBeNull()
  expect(sent('/admin/accounts/u1/reset-password')).toEqual([{ method: 'POST', body: {} }])
  const sheet = dialog()!
  expect(sheet.textContent).toContain(TEMPORARY)
  expect(sheet.textContent).toContain('Sam Kerr')
  expect(sheet.textContent).toContain('It won’t be shown again.')
  expect(sheet.textContent).toContain('They’re signed out everywhere.')
  expect(sheet.textContent).not.toContain('everywhere else')
  await click(button('Copy', sheet)!)
  expect(writeText).toHaveBeenCalledWith(TEMPORARY)
  expect(sheet.textContent).toContain('Copied')
  // Closing it takes the password off the page for good.
  await click(button('Done', sheet)!)
  expect(dialog()).toBeNull()
  expect(document.body.textContent).not.toContain(TEMPORARY)
  expect(window.location.href).not.toContain(TEMPORARY)
  expect(logged.join('\n')).not.toContain(TEMPORARY)
  expect(sent('/admin/accounts/u1/reset-password')).toHaveLength(1)
})

test('each account shows the apps it has signed in to, or None', async () => {
  await open()
  const apps = (name: string) => row('Accounts', name).querySelector('[data-label="Apps"]')?.textContent
  expect(apps('Sam Kerr')).toBe('Notes, GetFlashed, Blank')
  expect(apps('Dee Dunne')).toBe('GetFlashed')
  expect(apps('Bob Brown')).toBe('Blank')
  expect(apps('Nathaniel')).toBe('None')
  expect(qa('.admin-head span', section('Accounts')).map((s) => s.textContent)).toContain('Apps')
})

test('after resetting a Google-only account its row says it signs in with a password too', async () => {
  await open()
  expect(row('Accounts', 'Dee Dunne').querySelector('[data-label="Signs in with"]')?.textContent).toBe('Google')
  await click(button('Reset password', row('Accounts', 'Dee Dunne'))!)
  await click(button('Reset', alertDialog()!)!)
  await settle()
  await click(button('Done', dialog()!)!)
  expect(row('Accounts', 'Dee Dunne').querySelector('[data-label="Signs in with"]')?.textContent).toBe('Password and Google')
})

test('Reset password asks first, naming the account, and Cancel sends nothing', async () => {
  await open()
  await click(button('Reset password', row('Accounts', 'Sam Kerr'))!)
  const ask = alertDialog()!
  expect(ask.textContent).toContain('Reset Sam Kerr’s password?')
  expect(ask.textContent).toContain('They’ll be signed out everywhere and need the temporary password to sign in.')
  await click(button('Cancel', ask)!)
  expect(alertDialog()).toBeNull()
  expect(dialog()).toBeNull()
  expect(sent('/admin/accounts/u1/reset-password')).toEqual([])
})

test('the password sheet stays open on Escape and on a click outside it; only Done closes it', async () => {
  await open()
  await click(button('Reset password', row('Accounts', 'Sam Kerr'))!)
  await click(button('Reset', alertDialog()!)!)
  await settle()
  await act(async () => { dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  expect(dialog()?.textContent).toContain(TEMPORARY)
  const scrim = q('.scrim')!
  await act(async () => {
    scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    scrim.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  expect(dialog()?.textContent).toContain(TEMPORARY)
  await click(button('Done', dialog()!)!)
  expect(dialog()).toBeNull()
  expect(document.body.textContent).not.toContain(TEMPORARY)
})

test('when the clipboard refuses, the sheet says to copy it by hand and the password stays', async () => {
  writeText.mockRejectedValue(new Error('denied'))
  await open()
  await click(button('Reset password', row('Accounts', 'Sam Kerr'))!)
  await click(button('Reset', alertDialog()!)!)
  await settle()
  await click(button('Copy', dialog()!)!)
  expect(dialog()!.textContent).toContain('Couldn’t copy. Select the password and copy it yourself.')
  expect(dialog()!.textContent).toContain(TEMPORARY)
})

test('a refused reset shows the server’s words and no sheet', async () => {
  refusals['POST /admin/accounts/u1/reset-password'] = { status: 404, error: 'Account not found.' }
  await open()
  await click(button('Reset password', row('Accounts', 'Sam Kerr'))!)
  await click(button('Reset', alertDialog()!)!)
  await settle()
  expect(dialog()).toBeNull()
  expect(toast()).toBe('Account not found.')
})

/* ---------- Delete ---------- */

test('Delete asks first, naming the account, and Cancel changes nothing', async () => {
  await open()
  await click(button('Delete', row('Accounts', 'Sam Kerr'))!)
  const ask = alertDialog()!
  expect(ask.textContent).toContain('Sam Kerr')
  expect(ask.textContent).toContain('Their study data goes too.')
  await click(button('Cancel', ask)!)
  expect(alertDialog()).toBeNull()
  expect(sent('/admin/accounts/u1')).toEqual([])
  expect(names('Accounts')).toContain('Sam Kerr')
})

test('confirming the delete removes the account and its row', async () => {
  await open()
  await click(button('Delete', row('Accounts', 'Sam Kerr'))!)
  await click(button('Delete', alertDialog()!)!)
  await settle()
  expect(sent('/admin/accounts/u1', 'DELETE')).toEqual([{ method: 'DELETE', body: {} }])
  expect(alertDialog()).toBeNull()
  expect(names('Accounts')).not.toContain('Sam Kerr')
  expect(toast()).toContain('Sam Kerr')
})

test('deleting a waiting account brings the header’s waiting count down', async () => {
  await open()
  await click(button('Delete', row('Accounts', 'Bob Brown'))!)
  await click(button('Delete', alertDialog()!)!)
  await settle()
  expect(names('Waiting for approval')).toEqual(['Ada Lovelace'])
  expect(await waitingBadge()).toBe('1')
})

/* ---------- Limits ---------- */

test('the account limit steps by one from 1 to 1000, shows the count in use, and sends PATCH /admin/config', async () => {
  await open()
  const limits = section('Limits')
  // The admin, Sam, Ada and Bob are waiting or approved: Dee is declined.
  expect(limits.textContent).toContain('4 of 100 in use')
  await click(button('Raise the limit', limits)!)
  await settle()
  expect(sent('/admin/config')).toEqual([{ method: 'PATCH', body: { accountLimit: 101 } }])
  expect(limits.textContent).toContain('4 of 101 in use')
  await click(button('Lower the limit', limits)!)
  await click(button('Lower the limit', limits)!)
  await settle()
  expect(sent('/admin/config').map((s) => s.body)).toEqual([{ accountLimit: 101 }, { accountLimit: 100 }, { accountLimit: 99 }])
  expect(limits.textContent).toContain('4 of 99 in use')
})

test('the limit stops at 1 and at 1000', async () => {
  limit = 1000
  await open()
  expect(button('Raise the limit', section('Limits'))!.disabled).toBe(true)
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  limit = 3
  await open()
  await click(button('Lower the limit', section('Limits'))!)
  await click(button('Lower the limit', section('Limits'))!)
  await settle()
  expect(sent('/admin/config').map((s) => s.body)).toEqual([{ accountLimit: 2 }, { accountLimit: 1 }])
  expect(button('Lower the limit', section('Limits'))!.disabled).toBe(true)
})

test('a refused limit goes back to what the server has and shows its words', async () => {
  refusals['PATCH /admin/config'] = { status: 400, error: 'Use a whole number from 1 to 1000.' }
  await open()
  await click(button('Raise the limit', section('Limits'))!)
  await settle()
  expect(toast()).toBe('Use a whole number from 1 to 1000.')
  expect(section('Limits').textContent).toContain('4 of 100 in use')
})

test('the hand-added switch shows the server’s setting and sends PATCH /admin/config', async () => {
  await open()
  const toggle = qa('[role="switch"]', section('Limits'))[0] as HTMLButtonElement
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(section('Limits').textContent).toContain('Count my hand-added sessions towards my islands')
  await click(toggle)
  await settle()
  expect(sent('/admin/config')).toEqual([{ method: 'PATCH', body: { adminHandAddedCount: false } }])
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  await click(toggle)
  await settle()
  expect(sent('/admin/config')[1].body).toEqual({ adminHandAddedCount: true })
  expect(toggle.getAttribute('aria-checked')).toBe('true')
})

test('a refused switch goes back and shows the server’s words', async () => {
  refusals['PATCH /admin/config'] = { status: 400, error: 'Turn counting hand-added sessions on or off.' }
  await open()
  const toggle = qa('[role="switch"]', section('Limits'))[0]
  await click(toggle)
  await settle()
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(toast()).toBe('Turn counting hand-added sessions on or off.')
})
