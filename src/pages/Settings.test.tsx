import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { App } from '../App'
import { navigate } from '../lib/router'
import { resetStoreForTests } from '../lib/store'
import { applyAppearance, rememberedAppearance } from '../lib/theme'
import type { Session, Settings, StudyState, Subject, Timer, User } from '../lib/types'
import { NEW_JOURNEY } from '../lib/journeyFixture'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- The fixture: Wednesday 9 December 2026, 14:00 ---------- */

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
const NOW = at(9, 14)

const subjects: Subject[] = [
  { id: 's1', name: 'CSC1101', color: '#007aff' },
  { id: 's2', name: 'maths', color: '#30b0c7' },
  { id: 's3', name: 'Old module', color: '#34c759', deletedAt: at(1, 9) },
]
const session = (id: string, subjectId: string, startTime: number, duration: number): Session =>
  ({ id, subjectId, startTime, endTime: startTime + duration * 1000, duration, source: null })
const sessions: Session[] = [session('a', 's1', at(2, 10), 3600), session('b', 's1', at(8, 10), 1500), session('c', 's3', at(3, 9), 600)]
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const SETTINGS: Settings = { dailyGoalMins: 120, appearance: 'light', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 }
const baseUser: User = {
  id: 'u1', username: 'sam.k', displayName: 'Sam Kerr', email: 'sam@example.com', role: 'user', status: 'approved',
  createdAt: 0, approvedAt: 0, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
}

/* ---------- A pretend server ---------- */

let server: StudyState
let me: User
let googleOn: boolean
/** Answers to give instead, by "METHOD /path": a status and the server's words. */
let refusals: Record<string, { status: number; error: string }>
/** While set, PATCH /settings waits for it, so what shows before the reply can be seen. */
let gate: Promise<void> | null
/** While set, PATCH /me waits for it. */
let meGate: Promise<void> | null
const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })
const bump = (patch: Partial<StudyState>) => (server = { ...server, ...patch, rev: server.rev + 1 })
fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET'
  const path = url.replace(/^\/api/, '')
  const body = init.body ? JSON.parse(init.body as string) : {}
  const refused = refusals[`${method} ${path}`]
  if (refused) return reply(refused.status, { error: refused.error })
  if (path === '/me' && method === 'GET') return reply(200, { user: me })
  if (path === '/state') return reply(200, server)
  if (path.startsWith('/state?rev=')) return Number(path.split('=')[1]) === server.rev ? reply(200, { rev: server.rev, unchanged: true }) : reply(200, server)
  if (path === '/auth-options') return reply(200, { google: googleOn })
  if (path === '/me' && method === 'PATCH') {
    if (meGate) await meGate
    const { displayName, email, newPassword } = body
    me = { ...me, ...(displayName !== undefined && { displayName }), ...(email !== undefined && { email: email || null }), ...(newPassword && { hasPassword: true }) }
    return reply(200, { user: me })
  }
  if (path === '/me/ai-key' && method === 'PUT') {
    me = { ...me, aiKey: true }
    return { ok: true, status: 204, json: async () => { throw new Error('no body') } }
  }
  if (path === '/me/ai-key' && method === 'DELETE') {
    me = { ...me, aiKey: false }
    return { ok: true, status: 204, json: async () => { throw new Error('no body') } }
  }
  if (path === '/me' && method === 'DELETE') return reply(200, { ok: true })
  if (path === '/me/google' && method === 'DELETE') {
    me = { ...me, hasGoogle: false }
    return reply(200, { user: me })
  }
  if (path === '/logout') return reply(200, { ok: true })
  if (path === '/me/sign-out-everywhere') return reply(200, { ok: true })
  if (path === '/settings' && method === 'PATCH') {
    if (gate) await gate
    bump({ settings: { ...server.settings, ...body } })
    return reply(200, server)
  }
  if (path === '/subjects' && method === 'POST') {
    bump({ subjects: [...server.subjects, { id: 'new', deletedAt: null, ...body }] })
    return reply(200, server)
  }
  const subject = path.match(/^\/subjects\/(.+)$/)
  if (subject && method === 'PATCH') {
    bump({ subjects: server.subjects.map((s) => (s.id === subject[1] ? { ...s, ...body } : s)) })
    return reply(200, server)
  }
  if (subject && method === 'DELETE') {
    bump({ subjects: server.subjects.map((s) => (s.id === subject[1] ? { ...s, deletedAt: NOW } : s)) })
    return reply(200, server)
  }
  if (path === '/sessions' && method === 'DELETE') {
    if (body.confirm !== 'clear') return reply(400, { error: 'Confirm clearing all sessions.' })
    bump({ sessions: [] })
    return reply(200, server)
  }
  return reply(404, { error: 'Not found.' })
})

/** The changes sent to `path` (exactly, or starting with it), as method and body. */
const sent = (path: string, method?: string) =>
  fetchMock.mock.calls
    .filter((c) => (c[0] as string).replace(/^\/api/, '').split('?')[0] === path && (c[1]?.method ?? 'GET') !== 'GET' && (!method || c[1]?.method === method))
    .map((c) => ({ method: c[1].method as string, body: c[1].body ? JSON.parse(c[1].body as string) : null }))

/* ---------- Helpers ---------- */

let host: HTMLDivElement
let root: Root
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)
const qa = (sel: string, within: ParentNode = host) => [...within.querySelectorAll<HTMLElement>(sel)]
const text = (sel: string) => q(sel)?.textContent ?? ''
const toast = () => q('[role="status"]:not(.notice-region)')?.textContent ?? ''
const dialog = () => q('[role="dialog"]')
const alertDialog = () => q('[role="alertdialog"]')
/** The settings section with this heading. */
const section = (title: string) => qa('.settings-section').find((s) => s.querySelector('h2')?.textContent === title)
const button = (label: string, within: ParentNode = host) =>
  qa('button', within).find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement | undefined
const link = (label: string, within: ParentNode = host) => qa('a', within).find((a) => a.textContent?.trim() === label) as HTMLAnchorElement | undefined
const field = <T extends HTMLElement = HTMLInputElement>(label: string, within: ParentNode = host) => {
  const l = qa('label', within).find((x) => x.textContent?.trim() === label) as HTMLLabelElement | undefined
  return (l?.htmlFor ? document.getElementById(l.htmlFor) : null) as T
}
const detail = (title: string) =>
  qa('.settings-row').find((r) => r.querySelector('.settings-row-title')?.textContent === title)?.querySelector('.settings-row-detail')?.textContent

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  await act(async () => { el.dispatchEvent(new Event('input', { bubbles: true })) })
}

async function open(state: Partial<StudyState> = {}, user: Partial<User> = {}, path = '/settings') {
  server = { rev: 1, journey: NEW_JOURNEY, subjects, exams: [], sessions, timer: idle, settings: SETTINGS, ...state }
  me = { ...baseUser, ...user }
  window.history.replaceState(null, '', path)
  await act(async () => root.render(<App />))
  await settle()
  await settle()
}

/** Takes the page down and forgets what was sent, for a second visit in the same test. */
async function closePage() {
  await act(async () => root.unmount())
  root = createRoot(host)
  resetStoreForTests()
  fetchMock.mockClear()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  refusals = {}
  gate = null
  meGate = null
  googleOn = true
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  localStorage.clear()
  delete document.documentElement.dataset.theme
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

/* ---------- The page ---------- */

test('Settings has its sections in order, each with its footer, British "colour" and no em dashes', async () => {
  await open()
  expect(text('.page-head h1')).toBe('Settings')
  expect(qa('.settings-section h2').map((h) => h.textContent)).toEqual([
    'Daily goal', 'Auto-pause', 'Study question', 'Appearance', 'Subjects', 'Account', 'AI', 'Data', 'Delete account',
  ])
  expect(section('Daily goal')!.querySelector('.settings-foot')?.textContent).toBe('Meet your goal on more days each week to grow a bigger island.')
  expect(section('Auto-pause')!.querySelector('.settings-foot')?.textContent).toBe(
    'A session started in Notes, GetFlashed or Blank pauses when there’s been no typing, clicking or scrolling in Notes, GetFlashed or Tidal, or in a Blank sitting on that subject, for this long. The idle time isn’t counted, and it carries on by itself when you’re back. Sessions you start here never pause on their own, so you can study away from the screen.',
  )
  expect(section('Study question')!.querySelector('.settings-foot')?.textContent).toBe(
    'When the timer is off but you’ve been working steadily in Notes or GetFlashed for this long, a small question offers to start it. Saying Not now stops it asking for 30 minutes.',
  )
  expect(section('Subjects')!.querySelector('.settings-foot')?.textContent).toBe('Tap a subject to rename it, change its colour, or delete it.')
  expect(section('Data')!.querySelector('.settings-foot')?.textContent).toBe('Your subjects and settings are kept. Your island progress starts again.')
  expect(section('Account')!.querySelector('.settings-foot')?.textContent).toBe('Subjects stay in sync with your Notes notebooks and GetFlashed decks. Blank reads them too.')
  expect(host.textContent).not.toContain('—')
  expect(host.textContent).not.toMatch(/\bcolor\b/)
})

/* ---------- Steppers ---------- */

test('the daily goal steps by 15 minutes from 15 minutes to 12 hours, sending each step', async () => {
  await open()
  expect(detail('Study goal')).toBe('2 hr')
  await click(button('Increase goal')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { dailyGoalMins: 135 } }])
  expect(detail('Study goal')).toBe('2 hr 15 min')
  await click(button('Decrease goal')!)
  expect(sent('/settings')[1].body).toEqual({ dailyGoalMins: 120 })
  await closePage()
  await open({ settings: { ...SETTINGS, dailyGoalMins: 15 } })
  expect(detail('Study goal')).toBe('15 min')
  expect(button('Decrease goal')!.disabled).toBe(true)
  expect(button('Increase goal')!.disabled).toBe(false)
  await closePage()
  await open({ settings: { ...SETTINGS, dailyGoalMins: 720 } })
  expect(detail('Study goal')).toBe('12 hr')
  expect(button('Increase goal')!.disabled).toBe(true)
  expect(button('Decrease goal')!.disabled).toBe(false)
})

test('two quick presses count from the first, before the server has answered', async () => {
  await open()
  let release!: () => void
  gate = new Promise((r) => (release = r))
  await click(button('Increase goal')!)
  await click(button('Increase goal')!)
  expect(detail('Study goal')).toBe('2 hr 30 min')
  release()
  gate = null
  await settle()
  expect(sent('/settings').map((c) => c.body.dailyGoalMins)).toEqual([135, 150])
  expect(detail('Study goal')).toBe('2 hr 30 min')
})

test('auto-pause steps through Off, 5, 10, 15, 20, 30, 45 and 60 minutes', async () => {
  await open()
  expect(detail('Pause when idle')).toBe('after 10 min')
  await click(button('Pause sooner')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { autoPauseMins: 5 } }])
  await click(button('Pause sooner')!)
  expect(sent('/settings')[1].body).toEqual({ autoPauseMins: 0 })
  expect(detail('Pause when idle')).toBe('Off')
  expect(button('Pause sooner')!.disabled).toBe(true)
  await closePage()
  await open({ settings: { ...SETTINGS, autoPauseMins: 45 } })
  await click(button('Pause later')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { autoPauseMins: 60 } }])
  expect(detail('Pause when idle')).toBe('after 60 min')
  expect(button('Pause later')!.disabled).toBe(true)
})

test('Check long sessions steps through 1, 2, 3 and 4 hours (no Off), and says what it does under the section', async () => {
  await open()
  expect(qa('.settings-foot', section('Auto-pause')!).map((p) => p.textContent).at(-1)).toBe(
    'When a timer has run this long with no typing, clicking or scrolling in Tidal, Notes or GetFlashed, or in a Blank sitting on that subject, Tidal asks whether you’re still studying. Until you answer, the time after that doesn’t count towards your islands.',
  )
  expect(detail('Check long sessions')).toBe('3 h')
  await click(button('Check later')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { longSessionHours: 4 } }])
  expect(detail('Check long sessions')).toBe('4 h')
  expect(button('Check later')!.disabled).toBe(true)
  await click(button('Check sooner')!)
  await click(button('Check sooner')!)
  expect(sent('/settings').slice(1).map((c) => c.body)).toEqual([{ longSessionHours: 3 }, { longSessionHours: 2 }])
  await closePage()
  await open({ settings: { ...SETTINGS, longSessionHours: 2 } })
  expect(detail('Check long sessions')).toBe('2 h')
  await click(button('Check sooner')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { longSessionHours: 1 } }])
  expect(detail('Check long sessions')).toBe('1 h')
  expect(button('Check sooner')!.disabled).toBe(true)
})

test('the study question turns on and off, and while on its time steps through 1, 2, 3, 5 and 10 minutes', async () => {
  await open()
  const onOff = section('Study question')!.querySelector('[role="radiogroup"]')!
  expect(qa('[role="radio"]', onOff).map((r) => `${r.textContent}:${r.getAttribute('aria-checked')}`)).toEqual(['On:true', 'Off:false'])
  expect(detail('Ask after')).toBe('2 min')
  await click(button('Ask sooner')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { promptAfterMins: 1 } }])
  expect(button('Ask sooner')!.disabled).toBe(true)
  await click(qa('[role="radio"]', onOff)[1])
  expect(sent('/settings')[1].body).toEqual({ promptEnabled: false })
  expect(detail('Ask after')).toBeUndefined()
  await closePage()
  await open({ settings: { ...SETTINGS, promptAfterMins: 5 } })
  await click(button('Ask later')!)
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { promptAfterMins: 10 } }])
  expect(button('Ask later')!.disabled).toBe(true)
})

test('a refused setting goes back to what the server has, with its message as a toast', async () => {
  await open()
  refusals['PATCH /settings'] = { status: 400, error: 'The goal must be between 15 minutes and 12 hours.' }
  await click(button('Increase goal')!)
  expect(detail('Study goal')).toBe('2 hr')
  expect(toast()).toBe('The goal must be between 15 minutes and 12 hours.')
})

/* ---------- Appearance ---------- */

test('the appearance applies at once, before the server answers, and is remembered for the next visit', async () => {
  await open()
  const group = section('Appearance')!.querySelector('[role="radiogroup"]')!
  expect(qa('[role="radio"]', group).map((r) => r.textContent)).toEqual(['Light', 'Dark', 'Automatic'])
  expect(document.documentElement.dataset.theme).toBe('light')
  let release!: () => void
  gate = new Promise((r) => (release = r))
  await click(qa('[role="radio"]', group)[1])
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(qa('[role="radio"]', group)[1].getAttribute('aria-checked')).toBe('true')
  expect(localStorage.getItem('tidal_appearance')).toBe('dark')
  release()
  gate = null
  await settle()
  expect(sent('/settings')).toEqual([{ method: 'PATCH', body: { appearance: 'dark' } }])
  expect(document.documentElement.dataset.theme).toBe('dark')

  // A reload: the first paint uses what was remembered, before the server has answered.
  await act(async () => root.unmount())
  delete document.documentElement.dataset.theme
  applyAppearance(rememberedAppearance() ?? 'auto')
  expect(document.documentElement.dataset.theme).toBe('dark')
  root = createRoot(host)
  resetStoreForTests()
  await act(async () => root.render(<App />))
  await settle()
  await settle()
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(section('Appearance')!.querySelectorAll('[role="radio"]')[1].getAttribute('aria-checked')).toBe('true')
})

test('a refused appearance goes back to the one the server has', async () => {
  await open()
  refusals['PATCH /settings'] = { status: 400, error: 'Unknown appearance.' }
  await click(qa('[role="radio"]', section('Appearance')!)[2])
  expect(document.documentElement.dataset.theme).toBe('light')
  expect(qa('[role="radio"]', section('Appearance')!)[0].getAttribute('aria-checked')).toBe('true')
})

/* ---------- Subjects ---------- */

test('Subjects lists the kept subjects with their initial, colour and time in all, then Add subject', async () => {
  await open()
  const rows = qa('.subject-setting', section('Subjects')!)
  expect(rows.map((r) => r.querySelector('.settings-row-title')?.textContent)).toEqual(['CSC1101', 'maths'])
  expect(rows.map((r) => r.querySelector('.subject-avatar')?.textContent)).toEqual(['C', 'M'])
  expect(rows.map((r) => r.querySelector('.settings-row-detail')?.textContent)).toEqual(['1h 25m', 'No sessions'])
  expect((rows[0].querySelector('.subject-avatar') as HTMLElement).style.background).toBe('rgb(0, 122, 255)')
  expect(button('Add subject', section('Subjects')!)).toBeTruthy()
})

test('a new subject: the first free colour, Add off while the name is blank, then POST with the name and colour, and it is chosen', async () => {
  await open()
  await click(button('Add subject')!)
  expect(text('[role="dialog"] h2')).toBe('New subject')
  const add = button('Add', dialog()!)!
  expect(add.disabled).toBe(true)
  const swatches = qa('.swatch', dialog()!)
  expect(swatches).toHaveLength(12)
  expect(swatches[0].getAttribute('aria-label')).toBe('Colour #007aff')
  // The first two are taken by kept subjects; the deleted one's colour is free again.
  expect(swatches.map((s) => s.getAttribute('aria-pressed')).indexOf('true')).toBe(2)
  expect(q('[role="dialog"] .subject-avatar svg')).toBeTruthy()
  const name = field('Name', dialog()!)
  expect(name.placeholder).toBe('Subject name')
  expect(name.maxLength).toBe(40)
  await advance(100)
  expect(document.activeElement).toBe(name)
  await type(name, '  physics ')
  expect(text('[role="dialog"] .subject-avatar')).toBe('P')
  await click(swatches[5])
  expect(add.disabled).toBe(false)
  await click(add)
  expect(sent('/subjects')).toEqual([{ method: 'POST', body: { name: 'physics', color: '#ff3b30' } }])
  expect(dialog()).toBeNull()
  expect(qa('.subject-setting .settings-row-title').map((t) => t.textContent)).toEqual(['CSC1101', 'maths', 'physics'])
  await act(async () => navigate('/'))
  expect(text('.timer-card .chip.on')).toBe('physics')
})

test('Enter in the name adds; a refused subject keeps what was typed and says why', async () => {
  await open()
  await click(button('Add subject')!)
  refusals['POST /subjects'] = { status: 400, error: 'Give the subject a name.' }
  const name = field('Name', dialog()!)
  await type(name, 'Biology')
  await act(async () => { name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await settle()
  expect(sent('/subjects')).toHaveLength(1)
  expect(toast()).toBe('Give the subject a name.')
  expect(field('Name', dialog()!).value).toBe('Biology')
  expect(button('Add', dialog()!)!.disabled).toBe(false)
})

test('editing a subject: prefilled, Done sends PATCH with the name and colour', async () => {
  await open()
  await click(qa('.subject-setting')[1])
  expect(text('[role="dialog"] h2')).toBe('Edit subject')
  const name = field('Name', dialog()!)
  expect(name.value).toBe('maths')
  expect(qa('.swatch', dialog()!).findIndex((s) => s.getAttribute('aria-pressed') === 'true')).toBe(1)
  await type(name, 'Maths')
  await click(qa('.swatch', dialog()!)[7])
  await click(button('Done', dialog()!)!)
  expect(sent('/subjects/s2')).toEqual([{ method: 'PATCH', body: { name: 'Maths', color: '#af52de' } }])
  expect(dialog()).toBeNull()
})

test('Delete subject asks first, with the copy kept, and Cancel goes back to the sheet', async () => {
  await open()
  await click(qa('.subject-setting')[0])
  await click(button('Delete subject', dialog()!)!)
  expect(text('[role="alertdialog"] h2')).toBe('Delete “CSC1101”?')
  expect(text('[role="alertdialog"] p')).toBe(
    'It’s removed from Notes, GetFlashed and Blank too. Its notes go to the Trash in Notes, a flashcard deck that still has cards is kept, and Blank keeps the stars it has. Past sessions stay in your stats.',
  )
  await click(button('Cancel', alertDialog()!)!)
  expect(alertDialog()).toBeNull()
  expect(dialog()).toBeTruthy()
  await click(button('Delete subject', dialog()!)!)
  await click(button('Delete', alertDialog()!)!)
  await settle()
  expect(sent('/subjects/s1')).toEqual([{ method: 'DELETE', body: {} }])
  expect(dialog()).toBeNull()
  expect(qa('.subject-setting .settings-row-title').map((t) => t.textContent)).toEqual(['maths'])
})

/* ---------- Account: name and email ---------- */

test('the display name and email save with PATCH /me, and a refusal shows the server’s words under Save', async () => {
  await open()
  const account = section('Account')!
  expect(field('Display name', account).value).toBe('Sam Kerr')
  expect(field('Email', account).value).toBe('sam@example.com')
  expect(account.textContent).toContain('sam.k')
  const save = button('Save', account)!
  expect(save.disabled).toBe(true)
  refusals['PATCH /me'] = { status: 400, error: "That isn't a valid email address." }
  await type(field('Email', account), 'not an email')
  await click(save)
  expect(sent('/me')).toEqual([{ method: 'PATCH', body: { displayName: 'Sam Kerr', email: 'not an email' } }])
  expect(account.querySelector('.profile-form [role="alert"]')?.textContent).toBe("That isn't a valid email address.")
  delete refusals['PATCH /me']
  await type(field('Display name', account), 'Sam K')
  await type(field('Email', account), '')
  await click(save)
  expect(sent('/me')[1].body).toEqual({ displayName: 'Sam K', email: '' })
  expect(account.querySelector('.profile-form [role="alert"]')?.textContent).toBe('')
  expect(toast()).toBe('Your name and email are saved.')
  // The menu's name follows.
  expect(me.displayName).toBe('Sam K')
  expect(button('Save', account)!.disabled).toBe(true)
})

/* ---------- Account: password ---------- */

test('changing the password sends the current and new ones, shows a refusal under the button, and empties the fields when done', async () => {
  await open()
  const account = section('Account')!
  const current = field('Current password', account)
  const next = field('New password', account)
  expect(current.type).toBe('password')
  expect(button('Show password', account)).toBeTruthy()
  refusals['PATCH /me'] = { status: 403, error: "That isn't your current password." }
  await type(current, 'wrong one')
  await type(next, 'A new password 1')
  await type(field('Confirm password', account), 'A new password 1')
  await click(button('Change password', account)!)
  expect(sent('/me')).toEqual([{ method: 'PATCH', body: { currentPassword: 'wrong one', newPassword: 'A new password 1' } }])
  expect(account.querySelector('.password-form [role="alert"]')?.textContent).toBe("That isn't your current password.")
  expect(link('Sign in with Google', account)).toBeUndefined()
  delete refusals['PATCH /me']
  await type(current, 'right one')
  await click(button('Change password', account)!)
  expect(sent('/me')[1].body).toEqual({ currentPassword: 'right one', newPassword: 'A new password 1' })
  expect(account.querySelector('.password-form [role="alert"]')?.textContent).toBe('')
  expect(field('Current password', account).value).toBe('')
  expect(field('New password', account).value).toBe('')
  expect(field('Confirm password', account).value).toBe('')
  expect(toast()).toBe('Your password has been changed.')
})

test('a new password shows the rule, asks for it twice, and a mismatch or a broken rule is shown under the button without a request', async () => {
  await open()
  const account = section('Account')!
  const rule = 'Use at least 8 characters, with a capital letter, a number and a special character.'
  expect(account.textContent).toContain(rule)
  expect(account.textContent).not.toContain('8 to 200 characters')
  const confirm = field('Confirm password', account)
  expect(confirm.type).toBe('password')
  expect(confirm.autocomplete).toBe('new-password')
  const alertText = () => account.querySelector('.password-form [role="alert"]')?.textContent
  await type(field('Current password', account), 'right one')
  await type(field('New password', account), 'A new password 1')
  await type(confirm, 'A new password 2')
  await click(button('Change password', account)!)
  expect(alertText()).toBe("The passwords don't match.")
  for (const weak of ['a new password 1', 'A new password x', 'Anewpassword11']) {
    await type(field('New password', account), weak)
    await type(confirm, weak)
    await click(button('Change password', account)!)
    expect(alertText()).toBe(rule)
  }
  expect(sent('/me')).toEqual([])
  await type(field('New password', account), 'A new password 1')
  await type(confirm, 'A new password 1')
  await click(button('Change password', account)!)
  expect(sent('/me')).toHaveLength(1)
  expect(alertText()).toBe('')
})

test('a local problem under the password form goes as soon as the next submit passes the check', async () => {
  await open()
  const account = section('Account')!
  const alertText = () => account.querySelector('.password-form [role="alert"]')?.textContent
  await type(field('Current password', account), 'right one')
  await type(field('New password', account), 'A new password 1')
  await type(field('Confirm password', account), 'A new password 2')
  await click(button('Change password', account)!)
  expect(alertText()).toBe("The passwords don't match.")
  // The next submit passes the check but the server is slow: the old message must not stand while the request is out.
  let release!: () => void
  meGate = new Promise<void>((r) => (release = r))
  await type(field('Confirm password', account), 'A new password 1')
  await click(button('Change password', account)!)
  expect(sent('/me')).toHaveLength(1)
  expect(alertText()).toBe('')
  await act(async () => release())
  await settle()
  expect(toast()).toBe('Your password has been changed.')
})

test('a Google-only account sets a first password; told to sign in with Google again, it shows that with the link', async () => {
  await open({}, { hasPassword: false, hasGoogle: true })
  const account = section('Account')!
  expect(field('Current password', account)).toBeNull()
  refusals['PATCH /me'] = { status: 403, error: 'Sign in with Google again to set a password.' }
  await type(field('New password', account), 'First password 1')
  await type(field('Confirm password', account), 'First password 1')
  await click(button('Set a password', account)!)
  expect(sent('/me')).toEqual([{ method: 'PATCH', body: { newPassword: 'First password 1' } }])
  expect(account.querySelector('.password-form [role="alert"]')?.textContent).toContain('Sign in with Google again to set a password.')
  expect(link('Sign in with Google', account)!.getAttribute('href')).toBe('/auth/google/start')
  delete refusals['PATCH /me']
  await click(button('Set a password', account)!)
  expect(link('Sign in with Google', account)).toBeUndefined()
  // Now it has a password, so the form asks for the current one.
  expect(field('Current password', section('Account')!)).toBeTruthy()
  expect(button('Change password', section('Account')!)).toBeTruthy()
})

/* ---------- Account: Google ---------- */

test('Link Google goes to the link flow when Google is not linked; hidden when Google is not set up', async () => {
  await open()
  expect(link('Link Google', section('Account')!)!.getAttribute('href')).toBe('/auth/google/start?link=1')
  expect(button('Remove Google')).toBeUndefined()
  await closePage()
  googleOn = false
  await open({}, { hasGoogle: true })
  expect(link('Link Google')).toBeUndefined()
  expect(button('Remove Google')).toBeUndefined()
})

test('Remove Google asks for the current password and sends it; a refusal shows in the alert', async () => {
  await open({}, { hasGoogle: true })
  await click(button('Remove Google', section('Account')!)!)
  const box = alertDialog()!
  expect(text('[role="alertdialog"] h2')).toBe('Remove Google?')
  const confirm = button('Remove', box)!
  expect(confirm.disabled).toBe(true)
  refusals['DELETE /me/google'] = { status: 403, error: "That isn't your current password." }
  await type(field('Current password', box), 'wrong')
  await click(confirm)
  expect(sent('/me/google')).toEqual([{ method: 'DELETE', body: { currentPassword: 'wrong' } }])
  expect(box.querySelector('[role="alert"]')?.textContent).toBe("That isn't your current password.")
  delete refusals['DELETE /me/google']
  await type(field('Current password', box), 'right')
  await click(button('Remove', box)!)
  expect(sent('/me/google')[1].body).toEqual({ currentPassword: 'right' })
  expect(alertDialog()).toBeNull()
  expect(toast()).toBe('Google is no longer linked.')
  expect(link('Link Google', section('Account')!)).toBeTruthy()
})

test('Enter on Show or Hide in the Remove Google alert toggles the password, never removing; Enter in the field removes', async () => {
  await open({}, { hasGoogle: true })
  await click(button('Remove Google', section('Account')!)!)
  const box = alertDialog()!
  await type(field('Current password', box), 'right')
  const toggle = button('Show password', box)!
  await act(async () => { toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await settle()
  expect(sent('/me/google')).toEqual([])
  expect(alertDialog()).toBeTruthy()
  await act(async () => { field('Current password', box).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
  await settle()
  expect(sent('/me/google')).toEqual([{ method: 'DELETE', body: { currentPassword: 'right' } }])
})

test('Remove Google on an account with no password shows the server’s answer', async () => {
  await open({}, { hasGoogle: true, hasPassword: false })
  refusals['DELETE /me/google'] = { status: 400, error: 'Set a password first, so you can still sign in.' }
  await click(button('Remove Google', section('Account')!)!)
  expect(alertDialog()).toBeNull()
  expect(sent('/me/google')).toEqual([{ method: 'DELETE', body: {} }])
  expect(section('Account')!.querySelector('.google-row [role="alert"]')?.textContent).toBe('Set a password first, so you can still sign in.')
})

test('?google=linked, failed and stale show once as a toast and leave the address', async () => {
  await open({}, { hasGoogle: true }, '/?google=linked')
  expect(window.location.pathname).toBe('/settings')
  expect(window.location.search).toBe('')
  expect(text('.page-head h1')).toBe('Settings')
  expect(toast()).toBe('Google is linked to your account.')
  for (const [value, words] of [
    ['failed', "Couldn't link that Google account. It may already be linked to another account."],
    ['stale', 'For your security, sign in again before linking Google.'],
  ]) {
    await act(async () => root.unmount())
    root = createRoot(host)
    resetStoreForTests()
    await open({}, {}, `/settings?google=${value}`)
    expect(window.location.search).toBe('')
    expect(toast()).toBe(words)
  }
})

test('Sign out signs out', async () => {
  await open()
  await click(button('Sign out', section('Account')!)!)
  await settle()
  expect(sent('/logout')).toHaveLength(1)
  expect(q('.shell')).toBeNull()
})

test('Sign out everywhere asks first, then posts and shows the front page with the notice', async () => {
  await open()
  await click(button('Sign out everywhere', section('Account')!)!)
  expect(text('[role="alertdialog"] h2')).toBe('Sign out everywhere?')
  expect(text('[role="alertdialog"] p')).toBe('This signs you out of Tidal, Notes, GetFlashed and Blank on every device, this one too.')
  expect(sent('/me/sign-out-everywhere')).toHaveLength(0)
  await click(button('Sign out everywhere', alertDialog()!)!)
  await settle()
  expect(sent('/me/sign-out-everywhere')).toHaveLength(1)
  expect(q('.shell')).toBeNull()
  expect(host.textContent).toContain('You were signed out on every device.')
})

test('Cancel in the question sends nothing and stays in Settings', async () => {
  await open()
  await click(button('Sign out everywhere', section('Account')!)!)
  await click(button('Cancel', alertDialog()!)!)
  await settle()
  expect(alertDialog()).toBeNull()
  expect(sent('/me/sign-out-everywhere')).toHaveLength(0)
  expect(q('.shell')).not.toBeNull()
  expect(section('Account')).toBeTruthy()
})

test('a Sign out everywhere that fails keeps the person signed in and shows the message as a toast', async () => {
  await open()
  refusals['POST /me/sign-out-everywhere'] = { status: 500, error: 'Something broke on the server.' }
  await click(button('Sign out everywhere', section('Account')!)!)
  await click(button('Sign out everywhere', alertDialog()!)!)
  await settle()
  expect(sent('/me/sign-out-everywhere')).toHaveLength(1)
  expect(q('.shell')).not.toBeNull()
  expect(toast()).toBe('Something broke on the server.')
})

/* ---------- Data ---------- */

test('Clear all session data needs "clear" typed, then sends {confirm: "clear"}', async () => {
  await open()
  await click(button('Clear all session data', section('Data')!)!)
  const box = dialog()!
  expect(text('[role="dialog"] h2')).toBe('Clear all sessions')
  expect(box.textContent).toContain('Every recorded study session will be permanently removed. This can’t be undone.')
  const confirm = button('Clear', box)!
  expect(confirm.disabled).toBe(true)
  await type(field('Type “clear” to confirm', box), 'clea')
  expect(confirm.disabled).toBe(true)
  await type(field('Type “clear” to confirm', box), 'clear')
  expect(confirm.disabled).toBe(false)
  await click(confirm)
  expect(sent('/sessions')).toEqual([{ method: 'DELETE', body: { confirm: 'clear' } }])
  expect(dialog()).toBeNull()
  expect(qa('.subject-setting .settings-row-detail').map((d) => d.textContent)).toEqual(['No sessions', 'No sessions'])
})

/* ---------- Deleting the account ---------- */

test('Delete account needs the username and the current password, sends both, and lands on the front page with a toast', async () => {
  await open()
  await click(button('Delete account', section('Delete account')!)!)
  const box = dialog()!
  expect(text('[role="dialog"] h2')).toBe('Delete account')
  const confirm = button('Delete account', box)!
  expect(confirm.disabled).toBe(true)
  await type(field('Type your username, sam.k, to confirm', box), 'SAM.K')
  expect(confirm.disabled).toBe(true)
  await type(field('Current password', box), 'my password')
  expect(confirm.disabled).toBe(false)
  refusals['DELETE /me'] = { status: 403, error: "That isn't your current password." }
  await click(confirm)
  expect(box.querySelector('[role="alert"]')?.textContent).toBe("That isn't your current password.")
  expect(q('.shell')).toBeTruthy()
  delete refusals['DELETE /me']
  await click(button('Delete account', dialog()!)!)
  await settle()
  expect(sent('/me')).toEqual([
    { method: 'DELETE', body: { confirm: 'SAM.K', currentPassword: 'my password' } },
    { method: 'DELETE', body: { confirm: 'SAM.K', currentPassword: 'my password' } },
  ])
  expect(q('.shell')).toBeNull()
  expect(window.location.pathname).toBe('/')
  expect(text('.front-title h1')).toBe('Tidal')
  expect(toast()).toBe('Your account has been deleted.')
})

test('Delete account asks for the password first and keeps password managers out of the username box', async () => {
  await open()
  await click(button('Delete account', section('Delete account')!)!)
  const box = dialog()!
  const inputs = qa('input', box)
  const password = field('Current password', box)
  const confirm = field('Type your username, sam.k, to confirm', box)
  expect(inputs.indexOf(password)).toBe(0)
  expect(inputs.indexOf(confirm)).toBe(1)
  expect(confirm.getAttribute('name')).toBe('delete-confirm')
  expect(confirm.getAttribute('autocomplete')).toBe('off')
  expect(confirm.hasAttribute('data-1p-ignore')).toBe(true)
  expect(confirm.getAttribute('data-lpignore')).toBe('true')
  expect(confirm.hasAttribute('data-bwignore')).toBe(true)
})

test('a Google-only account deletes with the username alone; told to sign in again, it shows the link', async () => {
  await open({}, { hasPassword: false, hasGoogle: true })
  await click(button('Delete account', section('Delete account')!)!)
  const box = dialog()!
  expect(field('Current password', box)).toBeNull()
  refusals['DELETE /me'] = { status: 403, error: 'Sign in with Google again to delete your account.' }
  await type(field('Type your username, sam.k, to confirm', box), 'sam.k')
  await click(button('Delete account', box)!)
  expect(sent('/me')).toEqual([{ method: 'DELETE', body: { confirm: 'sam.k' } }])
  expect(box.querySelector('[role="alert"]')?.textContent).toContain('Sign in with Google again to delete your account.')
  expect(link('Sign in with Google', box)!.getAttribute('href')).toBe('/auth/google/start')
})

test('the admin account has no Delete account (the server refuses it)', async () => {
  await open({}, { role: 'admin' })
  expect(section('Delete account')).toBeUndefined()
})

/* ---------- The AI key ---------- */

test('the AI section shows Save when there is no key, and Saved with Replace and Remove when there is', async () => {
  await open()
  const none = section('AI')!
  expect(none.querySelector('.settings-foot')?.textContent).toBe('Used for Notes summaries and GetFlashed cards. Billed to your Anthropic account.')
  expect(field('Anthropic key', none).type).toBe('password')
  expect(button('Save', none)).toBeTruthy()
  expect(button('Remove', none)).toBeUndefined()
  await closePage()
  await open({}, { aiKey: true })
  const saved = section('AI')!
  expect(saved.textContent).toContain('Saved')
  expect(button('Replace', saved)).toBeTruthy()
  expect(button('Remove', saved)).toBeTruthy()
  expect(qa('input', saved).length).toBe(0)
})

test('saving sends PUT /me/ai-key with the typed key, clears the field and then shows Saved', async () => {
  await open()
  await type(field('Anthropic key', section('AI')!), 'sk-ant-typed-123')
  await click(button('Save', section('AI')!)!)
  await settle()
  expect(sent('/me/ai-key', 'PUT')).toEqual([{ method: 'PUT', body: { key: 'sk-ant-typed-123' } }])
  expect(section('AI')!.textContent).toContain('Saved')
  expect(host.textContent).not.toContain('sk-ant')
  await click(button('Remove', section('AI')!)!)
  await settle()
  expect(sent('/me/ai-key', 'DELETE').length).toBe(1)
  expect(button('Save', section('AI')!)).toBeTruthy()
  expect(field('Anthropic key', section('AI')!).value).toBe('')
})

test('an error from the server is shown under the field, and the key stays to be fixed', async () => {
  refusals['PUT /me/ai-key'] = { status: 400, error: 'Anthropic refused that key.' }
  await open()
  await type(field('Anthropic key', section('AI')!), 'sk-ant-nope')
  await click(button('Save', section('AI')!)!)
  await settle()
  expect(section('AI')!.querySelector('.form-error')?.textContent).toBe('Anthropic refused that key.')
  expect(button('Save', section('AI')!)).toBeTruthy()
  expect(field('Anthropic key', section('AI')!).value).toBe('sk-ant-nope')
})
