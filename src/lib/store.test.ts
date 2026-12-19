import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act, createElement } from 'react'
import { OfflineError } from './api'
import { boot, clearSessionMoment, elapsedSecs, mutate, resetStoreForTests, selectSubject, showToast, signOut, startLiveUpdates, timer, useApp, useNow } from './store'
import type { StudyState, Timer, User } from './types'
import { NEW_JOURNEY } from './journeyFixture'
import { writeSeen } from './seenPieces'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* ---------- A pretend server ---------- */

type Answer = { status: number; body: unknown } | 'offline'
type Handler = Answer | ((body: unknown) => Answer)
let routes: Record<string, Handler>
const fetchMock = vi.fn()

/** Answers each "METHOD /path?query" as set in `routes`; what is not set is a 404. The reply is a minimal Response (no streams to wait on). */
fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
  const handler = routes[`${init.method} ${url.replace(/^\/api/, '')}`]
  const answer = typeof handler === 'function' ? handler(init.body ? JSON.parse(init.body as string) : undefined) : handler ?? { status: 404, body: { error: 'Not found.' } }
  if (answer === 'offline') throw new TypeError('Failed to fetch')
  return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }
})
const calls = (key: string) => fetchMock.mock.calls.filter(([url, init]) => `${init.method} ${url.replace(/^\/api/, '')}` === key)

const ok = (body: unknown): Answer => ({ status: 200, body })
const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 }
const user = (status: User['status'] = 'approved'): User => ({
  id: 'u1', username: 'nat', displayName: 'Nat', email: null, role: 'user', status, createdAt: 0, approvedAt: null, lastSeenAt: null, hasPassword: true, hasGoogle: false, aiKey: false,
})
function study(rev = 1, timerPatch: Partial<Timer> = {}): StudyState {
  return {
    rev,
    journey: NEW_JOURNEY,
    subjects: [{ id: 'maths', name: 'Maths', color: '#4ea3ff' }, { id: 'hist', name: 'History', color: '#ff9f0a' }, { id: 'gone', name: 'Latin', color: '#bf5af2', deletedAt: 1 }],
    exams: [], sessions: [], timer: { ...idle, ...timerPatch },
    settings: { dailyGoalMins: 120, appearance: 'dark', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 },
  }
}
const running = (patch: Partial<Timer> = {}): Partial<Timer> => ({ active: true, subjectId: 'maths', startedAt: Date.now(), ...patch })

// Sunday 13 December 2026, 12:00 London time.
const NOON = new Date(2026, 11, 13, 12, 0, 0).getTime()

/** Lets pending promises and the timers due within `ms` run. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const get = () => {
  let latest!: ReturnType<typeof useApp>
  function Probe() { latest = useApp(); return null }
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(createElement(Probe)))
  return { app: () => latest, stop: () => act(() => root.unmount()) }
}

/** Boots into `ready` with the given state and starts the live updates. */
async function ready(s: StudyState = study()) {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(s)
  await act(async () => { await boot() })
  return startLiveUpdates()
}

let view: ReturnType<typeof get>
beforeEach(() => {
  vi.useFakeTimers({ now: NOON })
  routes = {}
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  resetStoreForTests()
  view = get()
})
afterEach(async () => {
  await view.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-theme')
})

/* ---------- Boot ---------- */

test('boot: no sign-in (401 on /me) is signedOut, with no notice', async () => {
  routes['GET /me'] = { status: 401, body: { error: 'Sign in first.' } }
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('signedOut')
  expect(view.app().notice).toBeNull()
})

test('boot: a waiting account is pending and a declined one is declined, and neither loads the study data', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('pending')
  expect(view.app().user?.displayName).toBe('Nat')
  routes['GET /me'] = ok({ user: user('declined') })
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('declined')
  expect(calls('GET /state')).toHaveLength(0)
})

test('boot: an approved account loads its state and is ready, the state stamped with when it arrived', async () => {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(study(4))
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('ready')
  expect(view.app().study?.rev).toBe(4)
  expect(view.app().study?.receivedAt).toBe(NOON)
  expect(view.app().syncedAt).toBe(NOON)
  expect(view.app().selectedSubjectId).toBe('maths')
  expect(document.documentElement.dataset.theme).toBe('dark')
})

test('boot: a network failure is offline, and booting again recovers', async () => {
  routes['GET /me'] = 'offline'
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('offline')
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(study())
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('ready')
})

test('boot: a 403 from /state (status changed since /me) is that phase', async () => {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = { status: 403, body: { error: 'Waiting for approval.', status: 'pending' } }
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('pending')
})

test('boot again keeps the current phase while it runs (no blank screen), and the first boot starts from loading', async () => {
  expect(view.app().phase).toBe('loading')
  routes['GET /me'] = 'offline'
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('offline')
  const seen: string[] = []
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  fetchMock.mockImplementationOnce(async () => { seen.push(view.app().phase); await gate; return { ok: true, status: 200, json: async () => ({ user: user() }) } })
  routes['GET /state'] = ok(study())
  let running!: Promise<void>
  act(() => { running = boot() })
  await advance(0)
  expect(view.app().phase).toBe('offline') // still the same screen while it asks
  await act(async () => { release(); await running })
  expect(view.app().phase).toBe('ready')
  expect(seen).toEqual(['offline'])
})

test('boot again from the waiting card never passes through loading', async () => {
  routes['GET /me'] = ok({ user: user('pending') })
  await act(async () => { await boot() })
  const phases: string[] = []
  function Spy() { phases.push(useApp().phase); return null }
  const h = document.createElement('div')
  const r = createRoot(h)
  act(() => r.render(createElement(Spy)))
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(study())
  await act(async () => { await boot() })
  expect(phases).not.toContain('loading')
  expect(phases.at(-1)).toBe('ready')
  act(() => r.unmount())
})

test('boot: a 403 from /state still stores the /me user (the waiting card needs the display name)', async () => {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = { status: 403, body: { error: 'Waiting for approval.', status: 'pending' } }
  await act(async () => { await boot() })
  expect(view.app().phase).toBe('pending')
  expect(view.app().user?.displayName).toBe('Nat')
  expect(view.app().user?.status).toBe('pending')
})

/* ---------- Polling ---------- */

test('Review Focus 1: a poll that gets 401 goes to signedOut with "You were signed out.", once, with no loop', async () => {
  const stop = await ready()
  routes['GET /state?rev=1'] = { status: 401, body: { error: 'Sign in first.' } }
  await advance(5000)
  expect(view.app().phase).toBe('signedOut')
  expect(view.app().notice).toBe('You were signed out.')
  expect(view.app().study).toBeNull()
  const before = fetchMock.mock.calls.length
  await advance(20_000)
  expect(fetchMock.mock.calls.length).toBe(before)
  stop()
})

test('a poll that gets 403 declined shows the declined phase', async () => {
  const stop = await ready()
  routes['GET /state?rev=1'] = { status: 403, body: { error: 'This account was not approved.', status: 'declined' } }
  await advance(5000)
  expect(view.app().phase).toBe('declined')
  stop()
})

test('Review Focus 5: a lost connection gives one toast per outage, keeps the data, and the next good poll clears it', async () => {
  const stop = await ready(study(1, running()))
  routes['GET /state?rev=1'] = 'offline'
  await advance(5000)
  const first = view.app().toast
  expect(first?.text).toBe(new OfflineError().message)
  expect(view.app().phase).toBe('ready')
  expect(view.app().study?.rev).toBe(1)
  // Further failed polls, even after the toast has timed out, add nothing.
  await advance(5000)
  await advance(5000)
  expect(view.app().toast).toBeNull()
  await advance(5000)
  expect(view.app().toast).toBeNull()
  expect(view.app().study?.rev).toBe(1)
  // Back: the next poll answers, and the next outage would toast again.
  routes['GET /state?rev=1'] = ok({ rev: 1, unchanged: true })
  act(() => showToast(new OfflineError().message))
  await advance(5000)
  expect(view.app().toast).toBeNull()
  routes['GET /state?rev=1'] = 'offline'
  await advance(5000)
  expect(view.app().toast?.text).toBe(new OfflineError().message)
  stop()
})

test('a toast goes after four seconds, and a new one replaces the old', async () => {
  act(() => showToast('One'))
  const first = view.app().toast
  await advance(3000)
  act(() => showToast('Two'))
  expect(view.app().toast?.text).toBe('Two')
  expect(view.app().toast?.id).not.toBe(first?.id)
  await advance(3000)
  expect(view.app().toast?.text).toBe('Two')
  await advance(1500)
  expect(view.app().toast).toBeNull()
})

test('{unchanged: true} changes nothing, and a new rev is applied and stamped', async () => {
  const stop = await ready()
  const held = view.app().study
  routes['GET /state?rev=1'] = ok({ rev: 1, unchanged: true })
  await advance(5000)
  expect(view.app().study).toBe(held)
  expect(view.app().syncedAt).toBe(NOON)
  routes['GET /state?rev=1'] = ok(study(2))
  await advance(5000)
  expect(view.app().study?.rev).toBe(2)
  expect(view.app().study).not.toBe(held)
  expect(view.app().syncedAt).toBe(NOON + 10_000)
  expect(view.app().study?.receivedAt).toBe(NOON + 10_000)
  // The next poll asks about the new rev.
  routes['GET /state?rev=2'] = ok({ rev: 2, unchanged: true })
  await advance(5000)
  expect(calls('GET /state?rev=2')).toHaveLength(1)
  stop()
})

test('Review Focus 3: a timer started in Notes shows on the page within one poll, and counts on from the reply', async () => {
  const stop = await ready()
  expect(view.app().study?.timer.active).toBe(false)
  routes['GET /state?rev=1'] = ok(study(2, running({ source: 'notes', startedAt: NOON + 2000, elapsedMs: 3000 })))
  await advance(5000)
  const t = view.app().study?.timer
  expect(t?.active).toBe(true)
  expect(t?.source).toBe('notes')
  expect(view.app().selectedSubjectId).toBe('maths')
  const arrived = Date.now()
  expect(elapsedSecs(arrived)).toBe(3)
  expect(elapsedSecs(arrived + 4000)).toBe(7)
  stop()
})

test('polls wait for a visible tab, and run on focus and when the tab comes back', async () => {
  const stop = await ready()
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await advance(10_000)
  expect(calls('GET /state?rev=1')).toHaveLength(0)
  hidden.mockReturnValue('visible')
  routes['GET /state?rev=1'] = ok({ rev: 1, unchanged: true })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(calls('GET /state?rev=1')).toHaveLength(1)
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(calls('GET /state?rev=1')).toHaveLength(2)
  hidden.mockRestore()
  stop()
})

test('nothing polls before boot has made the page ready, or after the updates are stopped', async () => {
  const stop = startLiveUpdates()
  await advance(10_000)
  expect(fetchMock).not.toHaveBeenCalled()
  stop()
  const stop2 = await ready()
  stop2()
  const before = fetchMock.mock.calls.length
  await advance(10_000)
  expect(fetchMock.mock.calls.length).toBe(before)
})

test('a poll whose state has a lower rev than the page holds (a restored database) still applies', async () => {
  const stop = await ready(study(9))
  routes['GET /state?rev=9'] = ok(study(3, running()))
  await advance(5000)
  expect(view.app().study?.rev).toBe(3)
  expect(view.app().study?.timer.active).toBe(true)
  stop()
})

test('a poll that was on its way when a change was made does not overwrite it', async () => {
  const stop = await ready()
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  fetchMock.mockImplementationOnce(async () => { await gate; return { ok: true, status: 200, json: async () => study(1, { active: false }) } })
  await advance(5000) // the poll starts and waits
  routes['POST /timer'] = ok(study(2, running()))
  await act(async () => { await timer('start', 'maths') })
  expect(view.app().study?.rev).toBe(2)
  await act(async () => { release(); await vi.advanceTimersByTimeAsync(0) })
  expect(view.app().study?.rev).toBe(2)
  expect(view.app().study?.timer.active).toBe(true)
  stop()
})

test('a poll that began before a change was sent is dropped even when it answers before the change does, so nothing flashes back', async () => {
  const stop = await ready()
  const gated = (body: StudyState) => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    fetchMock.mockImplementationOnce(async () => { await gate; return { ok: true, status: 200, json: async () => body } })
    return () => release()
  }
  // The poll left first, and its answer is the state from before the change (changed meanwhile in Notes, so not {unchanged}).
  const releasePoll = gated({ ...study(2), settings: { ...study().settings, appearance: 'dark' } })
  const releaseChange = gated({ ...study(3, running()), settings: { ...study().settings, appearance: 'light' } })
  await advance(5000) // the poll starts and waits
  const sent = mutate('PATCH', '/settings', { appearance: 'light' })
  document.documentElement.dataset.theme = 'light' // as Settings does at once
  await act(async () => { releasePoll(); await vi.advanceTimersByTimeAsync(0) })
  expect(view.app().study?.rev).toBe(1)
  expect(document.documentElement.dataset.theme).toBe('light')
  releaseChange()
  await act(async () => { await sent })
  expect(view.app().study?.rev).toBe(3)
  expect(view.app().study?.timer.active).toBe(true)
  // The next poll is not held back.
  routes['GET /state?rev=3'] = ok(study(4, running()))
  await advance(5000)
  expect(view.app().study?.rev).toBe(4)
  stop()
})

test('a poll that began before an activity ping was sent is dropped too', async () => {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(study(1, running()))
  await act(async () => { await boot() })
  const stop = startLiveUpdates()
  let releasePoll!: () => void
  const pollGate = new Promise<void>((r) => { releasePoll = r })
  fetchMock.mockImplementationOnce(async () => { await pollGate; return { ok: true, status: 200, json: async () => study(2, { active: false }) } })
  await advance(5000) // the poll starts and waits
  routes['POST /timer'] = ok(study(3, running()))
  let releasePing!: () => void
  const pingGate = new Promise<void>((r) => { releasePing = r })
  fetchMock.mockImplementationOnce(async () => { await pingGate; return { ok: true, status: 200, json: async () => study(3, running()) } })
  await act(async () => { document.dispatchEvent(new Event('keydown')) })
  await act(async () => { releasePoll(); await vi.advanceTimersByTimeAsync(0) })
  expect(view.app().study?.rev).toBe(1)
  expect(view.app().study?.timer.active).toBe(true)
  await act(async () => { releasePing(); await vi.advanceTimersByTimeAsync(0) })
  expect(view.app().study?.rev).toBe(3)
  stop()
})

test('a late reply to a change that is older than the state already held is not applied', async () => {
  const stop = await ready()
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  fetchMock.mockImplementationOnce(async () => { await gate; return { ok: true, status: 200, json: async () => study(2, { active: false }) } })
  const sent = mutate('POST', '/subjects', { name: 'Latin', color: '#fff' })
  routes['GET /state?rev=1'] = ok(study(3, running()))
  await advance(5000) // a poll brings in rev 3 while the change is still on its way
  expect(view.app().study?.rev).toBe(3)
  release()
  await act(async () => { await sent })
  expect(view.app().study?.rev).toBe(3)
  expect(view.app().study?.timer.active).toBe(true)
  stop()
})

/* ---------- Activity pings ---------- */

const touch = () => act(async () => { document.dispatchEvent(new Event('keydown')); await vi.advanceTimersByTimeAsync(0) })

test('a late activity-ping reply older than the state already held is not applied, and a newer one is', async () => {
  routes['GET /me'] = ok({ user: user() })
  routes['GET /state'] = ok(study(1, running()))
  await act(async () => { await boot() })
  const stop = startLiveUpdates()
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  fetchMock.mockImplementationOnce(async () => { await gate; return { ok: true, status: 200, json: async () => study(2, running()) } })
  await touch() // the ping goes out and waits
  routes['GET /state?rev=1'] = ok(study(4, running()))
  await advance(5000)
  expect(view.app().study?.rev).toBe(4)
  await act(async () => { release(); await vi.advanceTimersByTimeAsync(0) })
  expect(view.app().study?.rev).toBe(4)
  routes['POST /timer'] = ok(study(5, running()))
  await advance(30_000)
  await touch()
  expect(view.app().study?.rev).toBe(5)
  stop()
})

test('activity pings go at most once every 30 seconds, while the timer runs', async () => {
  routes['POST /timer'] = ok(study(1, running()))
  const stop = await ready(study(1, running()))
  await touch()
  await touch()
  await act(async () => { document.dispatchEvent(new Event('pointermove')); window.dispatchEvent(new Event('scroll')) })
  expect(calls('POST /timer')).toHaveLength(1)
  expect(JSON.parse(calls('POST /timer')[0][1].body)).toEqual({ action: 'activity' })
  await advance(29_000)
  await touch()
  expect(calls('POST /timer')).toHaveLength(1)
  await advance(1000)
  await touch()
  expect(calls('POST /timer')).toHaveLength(2)
  stop()
})

test('every one of the six activity events counts', async () => {
  routes['POST /timer'] = ok(study(1, running()))
  const stop = await ready(study(1, running()))
  for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'scroll']) {
    await act(async () => { document.dispatchEvent(new Event(name)); await vi.advanceTimersByTimeAsync(0) })
    const pings = calls('POST /timer').length
    expect(pings).toBeGreaterThan(0)
    await advance(30_000)
    expect(calls('POST /timer').length).toBe(pings) // none came from the wait itself
  }
  expect(calls('POST /timer').length).toBe(6)
  stop()
})

test('no activity ping with no timer, or with a timer the person paused; one for a timer paused for being idle', async () => {
  routes['POST /timer'] = ok(study(4, running({ paused: false, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 })))
  const stop = await ready(study(1))
  await touch()
  expect(calls('POST /timer')).toHaveLength(0)
  routes['GET /state?rev=1'] = ok(study(2, running({ paused: true, idle: false, checkedMs: 0, checkEveryMs: 10_800_000 })))
  await advance(5000)
  await touch()
  expect(calls('POST /timer')).toHaveLength(0)
  routes['GET /state?rev=2'] = ok(study(3, running({ paused: true, idle: true })))
  await advance(5000)
  await touch()
  expect(calls('POST /timer')).toHaveLength(1)
  // The reply (running again) is applied.
  expect(view.app().study?.timer.paused).toBe(false)
  stop()
})

test('no activity ping before the page is ready or after the updates are stopped', async () => {
  routes['POST /timer'] = ok(study(1, running()))
  const stop = startLiveUpdates()
  await touch()
  expect(calls('POST /timer')).toHaveLength(0)
  stop()
  const stop2 = await ready(study(1, running()))
  stop2()
  await touch()
  expect(calls('POST /timer')).toHaveLength(0)
})

test('a ping that gets 401 signs the page out', async () => {
  routes['POST /timer'] = { status: 401, body: { error: 'Sign in first.' } }
  const stop = await ready(study(1, running()))
  await touch()
  expect(view.app().phase).toBe('signedOut')
  expect(view.app().notice).toBe('You were signed out.')
  stop()
})

/* ---------- elapsedSecs ---------- */

test('elapsedSecs counts on from when the state arrived, and does not grow while paused', async () => {
  await ready(study(1, running({ elapsedMs: 61_500 })))
  expect(elapsedSecs(NOON)).toBe(61)
  expect(elapsedSecs(NOON + 10_000)).toBe(71)
  routes['POST /timer'] = ok(study(2, running({ paused: true, elapsedMs: 70_000 })))
  await act(async () => { await timer('pause') })
  const paused = elapsedSecs(Date.now())
  expect(paused).toBe(70)
  expect(elapsedSecs(Date.now() + 60_000)).toBe(paused)
})

test('elapsedSecs is 0 with no timer or no state', async () => {
  expect(elapsedSecs(NOON)).toBe(0)
  await ready()
  expect(elapsedSecs(NOON + 99_000)).toBe(0)
})

/* ---------- Changes ---------- */

test('mutate applies the whole state it gets back and returns true', async () => {
  await ready()
  routes['POST /subjects'] = ok({ ...study(2), subjects: [{ id: 'new', name: 'Latin', color: '#fff' }] })
  expect(await mutate('POST', '/subjects', { name: 'Latin', color: '#fff' })).toBe(true)
  expect(view.app().study?.subjects.map((s) => s.id)).toEqual(['new'])
  expect(view.app().study?.receivedAt).toBe(Date.now())
  expect(view.app().selectedSubjectId).toBe('new') // the chosen subject was no longer there
})

test('mutate shows the server\'s message as a toast and returns false when it fails; the data is kept', async () => {
  await ready()
  routes['POST /exams'] = { status: 400, body: { error: 'Give the exam a name.' } }
  expect(await mutate('POST', '/exams', {})).toBe(false)
  expect(view.app().toast?.text).toBe('Give the exam a name.')
  expect(view.app().study?.rev).toBe(1)
  routes['POST /exams'] = 'offline'
  expect(await mutate('POST', '/exams', {})).toBe(false)
  expect(view.app().toast?.text).toBe(new OfflineError().message)
  expect(view.app().phase).toBe('ready')
})

test('a reply that is not a state (such as {ok: true}) counts as done and changes nothing', async () => {
  await ready()
  const held = view.app().study
  routes['POST /somewhere'] = ok({ ok: true })
  expect(await mutate('POST', '/somewhere')).toBe(true)
  expect(view.app().study).toBe(held)
})

test('a change that gets 401 goes to the front page with the notice, and returns false', async () => {
  await ready()
  routes['PATCH /settings'] = { status: 401, body: { error: 'Sign in first.' } }
  expect(await mutate('PATCH', '/settings', { dailyGoalMins: 60 })).toBe(false)
  expect(view.app().phase).toBe('signedOut')
  expect(view.app().notice).toBe('You were signed out.')
  expect(view.app().toast).toBeNull()
})

test('the appearance in an applied state is applied to the page', async () => {
  await ready()
  expect(document.documentElement.dataset.theme).toBe('dark')
  routes['PATCH /settings'] = ok({ ...study(2), settings: { ...study().settings, appearance: 'light' } })
  await mutate('PATCH', '/settings', { appearance: 'light' })
  expect(document.documentElement.dataset.theme).toBe('light')
})

test('timer: start sends the chosen subject; stop keeps the subject that ran chosen', async () => {
  await ready()
  routes['POST /timer'] = (body) => ok(study(2, (body as { action: string }).action === 'start' ? running({ subjectId: 'hist' }) : {}))
  selectSubject('hist')
  await timer('start')
  expect(JSON.parse(calls('POST /timer')[0][1].body)).toEqual({ action: 'start', subjectId: 'hist' })
  expect(view.app().study?.timer.subjectId).toBe('hist')
  await timer('stop')
  expect(JSON.parse(calls('POST /timer')[1][1].body)).toEqual({ action: 'stop' })
  expect(view.app().study?.timer.active).toBe(false)
  expect(view.app().selectedSubjectId).toBe('hist')
})

test('timer: start with no subject sends nothing', async () => {
  await ready({ ...study(), subjects: [] })
  await timer('start')
  expect(calls('POST /timer')).toHaveLength(0)
})

test('signOut posts /logout and goes to the front page without a notice', async () => {
  await ready()
  routes['POST /logout'] = ok({ ok: true })
  await act(async () => { await signOut() })
  expect(calls('POST /logout')).toHaveLength(1)
  expect(view.app().phase).toBe('signedOut')
  expect(view.app().notice).toBeNull()
  expect(view.app().user).toBeNull()
  expect(view.app().study).toBeNull()
})

test('signOut with the server unreachable stays signed in and says so', async () => {
  await ready()
  routes['POST /logout'] = 'offline'
  await act(async () => { await signOut() })
  expect(view.app().phase).toBe('ready')
  expect(view.app().toast?.text).toBe(new OfflineError().message)
})

/* ---------- useNow ---------- */

function Clock({ every = 1000, always = false }: { every?: number; always?: boolean }) {
  return createElement('p', null, useNow(every, always))
}
async function mountClock(props: { every?: number; always?: boolean } = {}) {
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(createElement(Clock, props)))
  return { text: () => Number(host.textContent), unmount: () => act(() => root.unmount()) }
}

test('useNow ticks every interval while the timer runs, and not while it is paused', async () => {
  await ready(study(1, running()))
  const clock = await mountClock()
  expect(clock.text()).toBe(NOON)
  await advance(3000)
  expect(clock.text()).toBe(NOON + 3000)
  routes['POST /timer'] = ok(study(2, running({ paused: true })))
  await act(async () => { await timer('pause') })
  const then = clock.text()
  await advance(5000)
  expect(clock.text()).toBe(then)
  await clock.unmount()
})

test('useNow with no timer stays still, but wakes at midnight so "today" turns over without a reload', async () => {
  await ready()
  const clock = await mountClock()
  await advance(60 * 60 * 1000)
  expect(clock.text()).toBe(NOON)
  await advance(11 * 60 * 60 * 1000 - 1000) // 12:00 plus 12 hours is midnight: this lands a second short of it
  expect(clock.text()).toBe(NOON)
  await advance(2000)
  expect(new Date(clock.text()).getDate()).toBe(14)
  await clock.unmount()
})

test('useNow crossing midnight with the timer running moves to the new day within a second', async () => {
  vi.setSystemTime(new Date(2026, 11, 13, 23, 59, 58))
  resetStoreForTests()
  await ready(study(1, running({ startedAt: Date.now() - 60_000, elapsedMs: 60_000 })))
  const clock = await mountClock()
  expect(new Date(clock.text()).getDate()).toBe(13)
  await advance(3000)
  expect(new Date(clock.text()).getDate()).toBe(14)
  await clock.unmount()
})

test('useNow with always keeps ticking with no timer, and stops when unmounted', async () => {
  const stop = await ready()
  const clock = await mountClock({ every: 30_000, always: true })
  await advance(30_000)
  expect(clock.text()).toBe(NOON + 30_000)
  await clock.unmount()
  stop()
  expect(vi.getTimerCount()).toBe(0)
})

/* ---------- The session moment ---------- */

describe('the session moment', () => {
  beforeEach(() => localStorage.clear())
  const at = (upgrades: number, island = NEW_JOURNEY.island) => ({ ...NEW_JOURNEY, island, upgrades })
  const START = NOON - 4_800_000
  // The saved state, its journey's counted study grown by the sessions' time, as the server counts a timer that stayed in its check.
  const saved = (journey: StudyState['journey'], sessions: StudyState['sessions'] = [{ id: 's1', subjectId: 'maths', startTime: START, endTime: NOON, duration: 4800 }]) =>
    ({ ...study(2), journey: { ...journey, countedSecs: journey.countedSecs + sessions.reduce((t, x) => t + x.duration, 0) }, sessions })

  test('End after a session of which only part counted: the moment keeps how much did', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    const reply = saved(at(5))
    routes['POST /timer'] = ok({ ...reply, journey: { ...reply.journey, countedSecs: NEW_JOURNEY.countedSecs + 3000 } })
    await act(async () => { await timer('stop') })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 3, to: 5, secs: 4800, counted: 3000, subjectId: 'maths' })
    stop()
  })

  test('End after a session that earned pieces sets the moment: island, from, to, time and subject', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    routes['POST /timer'] = ok(saved(at(5)))
    await act(async () => { await timer('stop') })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 3, to: 5, secs: 4800, subjectId: 'maths' })
    stop()
  })

  test('End after a session that earned nothing leaves it empty', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    routes['POST /timer'] = ok(saved(at(3)))
    await act(async () => { await timer('stop') })
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('a stop that fails leaves it empty', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    routes['POST /timer'] = { status: 500, body: { error: 'Something went wrong.' } }
    await act(async () => { await timer('stop') })
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('a session ended in Notes while the page is open sets the moment when the poll sees it saved', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START, source: 'notes' })), journey: at(3) })
    routes['GET /state?rev=1'] = ok(saved(at(6), [{ id: 's1', subjectId: 'maths', startTime: START, endTime: NOON, duration: 4800, source: 'notes' }]))
    await advance(5000)
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 3, to: 6, secs: 4800, subjectId: 'maths' })
    stop()
  })

  test('a session ended in Blank sets the moment the same way', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START, source: 'blank' })), journey: at(3) })
    routes['GET /state?rev=1'] = ok(saved(at(4), [{ id: 's1', subjectId: 'hist', startTime: START, endTime: NOON, duration: 4800, source: 'blank' }]))
    await advance(5000)
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 3, to: 4, secs: 4800, subjectId: 'hist' })
    stop()
  })

  test('a session added by hand that earned pieces sets the moment', async () => {
    const stop = await ready({ ...study(1), journey: at(3) })
    routes['POST /sessions'] = ok(saved(at(5), [{ id: 'm1', subjectId: 'hist', startTime: START, endTime: NOON, duration: 4800, source: 'manual' }]))
    await act(async () => { await mutate('POST', '/sessions', { subjectId: 'hist', startTime: START, durationMins: 80 }) })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 3, to: 5, secs: 4800, subjectId: 'hist' })
    stop()
  })

  test('a session added by hand that earned nothing (it does not count, or too short) sets nothing', async () => {
    const stop = await ready({ ...study(1), journey: at(3) })
    routes['POST /sessions'] = ok(saved(at(3), [{ id: 'm1', subjectId: 'hist', startTime: START, endTime: NOON, duration: 4800, source: 'manual' }]))
    await act(async () => { await mutate('POST', '/sessions', { subjectId: 'hist', startTime: START, durationMins: 80 }) })
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('a poll while the timer still runs, or one that saved nothing for it, sets nothing', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START, source: 'notes' })), journey: at(3) })
    routes['GET /state?rev=1'] = ok({ ...study(2, running({ startedAt: START, source: 'notes' })), journey: at(3) })
    await advance(5000)
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('opening the page after sessions elsewhere: the moment from what this browser last showed, with the time since', async () => {
    writeSeen('u1', { island: NEW_JOURNEY.island, upgrades: 2 })
    const seenAt = Date.now()
    vi.setSystemTime(NOON + 3 * 3_600_000)
    const sessions = [
      { id: 'old', subjectId: 'maths', startTime: seenAt - 7_200_000, endTime: seenAt - 3_600_000, duration: 3600 },
      { id: 'n1', subjectId: 'maths', startTime: seenAt + 600_000, endTime: seenAt + 2_400_000, duration: 1800, source: 'notes' },
      { id: 'n2', subjectId: 'maths', startTime: seenAt + 3_000_000, endTime: seenAt + 6_000_000, duration: 3000, source: 'flashcards' },
    ]
    const stop = await ready({ ...study(1), journey: at(5), sessions })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 2, to: 5, secs: 4800, subjectId: 'maths' })
    stop()
  })

  test('opening the page with a record of the counted study shown: the moment keeps how much of the time since counted, when less', async () => {
    writeSeen('u1', { island: NEW_JOURNEY.island, upgrades: 2, counted: 1000 })
    const seenAt = Date.now()
    vi.setSystemTime(NOON + 3 * 3_600_000)
    const sessions = [{ id: 'n1', subjectId: 'maths', startTime: seenAt + 600_000, endTime: seenAt + 5_400_000, duration: 4800, source: 'notes' }]
    const stop = await ready({ ...study(1), journey: { ...at(5), countedSecs: 1000 + 3000 }, sessions })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 2, to: 5, secs: 4800, counted: 3000, subjectId: 'maths' })
    stop()
  })

  test('opening the page: several subjects give no subject, and nothing new or no record sets nothing', async () => {
    writeSeen('u1', { island: NEW_JOURNEY.island, upgrades: 2 })
    const seenAt = Date.now()
    vi.setSystemTime(NOON + 3 * 3_600_000)
    const sessions = [
      { id: 'n1', subjectId: 'maths', startTime: seenAt + 600_000, endTime: seenAt + 2_400_000, duration: 1800 },
      { id: 'n2', subjectId: 'hist', startTime: seenAt + 3_000_000, endTime: seenAt + 6_000_000, duration: 3000 },
    ]
    let stop = await ready({ ...study(1), journey: at(5), sessions })
    expect(view.app().sessionMoment).toEqual({ userId: 'u1', island: NEW_JOURNEY.island, from: 2, to: 5, secs: 4800, subjectId: null })
    stop()
    resetStoreForTests()
    stop = await ready({ ...study(1), journey: at(2), sessions })
    expect(view.app().sessionMoment).toBeNull()
    stop()
    resetStoreForTests()
    localStorage.clear()
    stop = await ready({ ...study(1), journey: at(5), sessions })
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('a stop with moment: false (Stop and fix the length) sets nothing', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    routes['POST /timer'] = ok(saved(at(5)))
    await act(async () => { await timer('stop', undefined, { moment: false }) })
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })

  test('pause and resume never set it, and clearSessionMoment empties it', async () => {
    const stop = await ready({ ...study(1, running({ startedAt: START })), journey: at(3) })
    routes['POST /timer'] = ok({ ...study(2, running({ startedAt: START, paused: true })), journey: at(3) })
    await act(async () => { await timer('pause') })
    expect(view.app().sessionMoment).toBeNull()
    routes['POST /timer'] = ok(saved(at(5)))
    await act(async () => { await timer('stop') })
    expect(view.app().sessionMoment).not.toBeNull()
    act(() => clearSessionMoment())
    expect(view.app().sessionMoment).toBeNull()
    stop()
  })
})
