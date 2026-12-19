/**
 * What every screen reads: who is signed in, the study data and how fresh it is. One store for the page, read with useApp().
 * It boots (who am I, then the data), keeps itself current (a poll every five seconds, on focus and when the tab comes back),
 * changes the data through mutate() (each reply is the whole new state), pings the server while the person is active, and
 * turns the ways a session can end (signed out, declined, server gone) into a phase or a toast instead of a broken screen.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError, OfflineError, SignedOutError, SOMETHING_WRONG, api } from './api'
import { liveSecs } from './stats'
import { applyAppearance } from './theme'
import { sessionGain } from './journey'
import { readSeen } from './seenPieces'
import type { AppLinkInfo, MeReply, Session, SessionMoment, StateReply, StudyState, User } from './types'

export type Phase = 'loading' | 'signedOut' | 'pending' | 'declined' | 'ready' | 'offline'

export interface AppState {
  phase: Phase
  user: User | null
  study: StudyState | null
  /** When (ms) the study data last arrived; the running timer counts on from here. */
  syncedAt: number
  toast: { id: number; text: string } | null
  /** A line for the front page, set when the page has just been signed out ("You were signed out."). */
  notice: string | null
  selectedSubjectId: string | null
  /** How many times Replay journey has been pressed: the walkthrough plays when it goes up. */
  replays: number
  /** A journey overlay (the celebration or the walkthrough) is on screen: the long-session question waits until it closes. */
  momentOpen: boolean
  /** What the session just stopped with End earned, waiting for its pop-up (JourneyMoments); null when there is nothing to show. */
  sessionMoment: SessionMoment | null
  /** When (ms) the page last became visible (0: it never was hidden). Nothing the page held before then is known to be current. */
  visibleSince: number
  /** When (ms) the server last answered with the study data (or said it was unchanged): fresh once it is not before visibleSince. */
  freshAt: number
  /** The other study apps to link to (Notes, GetFlashed, Blank), from /api/me; empty until it answers. */
  apps: AppLinkInfo[]
}

const POLL_MS = 5000
const PING_MS = 30_000
const TOAST_MS = 4000
const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart', 'scroll'] as const

const initial = (): AppState => ({
  phase: 'loading', user: null, study: null, syncedAt: 0, toast: null, notice: null, selectedSubjectId: null, replays: 0, momentOpen: false, sessionMoment: null, visibleSince: 0, freshAt: 0, apps: [],
})

let state: AppState = initial()
const listeners = new Set<() => void>()

// Working flags, not shown: they are never read by a screen, so they stay out of the state.
let outage = false // the server has been unreachable since the last good reply (one toast per outage)
let polling = false // a poll is in flight: the next one waits
let applied = 0 // counts the state replies applied: a poll that started before one of them is out of date
let sent = 0 // counts the changes and activity pings sent: a poll that started before one of them may answer with the state before it
let lastPing = -Infinity
let bootRun = 0
let toastId = 0
let toastTimer: ReturnType<typeof setTimeout> | undefined

const OFFLINE_TEXT = new OfflineError().message

function set(patch: Partial<AppState>): void {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

/**
 * Whether the study data was confirmed by the server since the page last became visible. While a tab is hidden the polls stop but
 * the timer's checked point can move (Notes, GetFlashed, Blank), so on coming back what the page holds may be behind: anything that
 * would act on "the timer is past its limit" waits for a fresh reply.
 */
export function isFresh(app: AppState): boolean {
  return app.freshAt >= app.visibleSince
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** The store's state, re-read by the component whenever it changes. */
export function useApp(): AppState {
  return useSyncExternalStore(subscribe, () => state)
}

/** The store's state as it is now, for code that runs after a change (not while rendering: use useApp there). */
export function currentState(): AppState {
  return state
}

/** Back to a fresh store. For tests only. */
export function resetStoreForTests(): void {
  bootRun++
  clearTimeout(toastTimer)
  outage = false
  polling = false
  applied = 0
  sent = 0
  lastPing = -Infinity
  toastId = 0
  state = initial()
  listeners.forEach((l) => l())
}

/* ---------- Toasts ---------- */

export function showToast(text: string): void {
  clearTimeout(toastTimer)
  set({ toast: { id: ++toastId, text } })
  const id = toastId
  toastTimer = setTimeout(() => {
    if (state.toast?.id === id) set({ toast: null })
  }, TOAST_MS)
}

function clearToast(): void {
  clearTimeout(toastTimer)
  if (state.toast) set({ toast: null })
}

/* ---------- Taking in the server's answers ---------- */

/** Whether a reply is the study state (and not, say, {ok: true} or {rev, unchanged}). */
function isState(value: unknown): value is StudyState {
  const v = value as Partial<StudyState> | null
  return !!v && typeof v === 'object' && Array.isArray(v.subjects) && Array.isArray(v.sessions) && !!v.timer && typeof v.rev === 'number'
}

/** The subject the timer's chips show as chosen: the running timer's, else the one chosen if it is still kept, else the first. */
function chooseSubject(study: StudyState, wanted: string | null): string | null {
  if (study.timer.active && study.timer.subjectId) return study.timer.subjectId
  const kept = study.subjects.filter((s) => !s.deletedAt)
  return kept.some((s) => s.id === wanted) ? wanted : (kept[0]?.id ?? null)
}

/** Whether a state reply is at least as new as what the page holds: the server's revisions only grow, so an older one arrived late. */
const notOlder = (reply: StudyState) => !state.study || reply.rev >= state.study.rev

/** Takes in a state reply: stamps when it arrived (the timer counts on from there) and applies the appearance it holds. */
function applyStudy(reply: StudyState, extra: Partial<AppState> = {}): void {
  const now = Date.now()
  applied++
  const earned = momentFor(state.study, reply, extra.user ?? state.user)
  set({ study: { ...reply, receivedAt: now }, syncedAt: now, freshAt: now, selectedSubjectId: chooseSubject(reply, state.selectedSubjectId), ...extra, ...(earned ? { sessionMoment: earned } : {}) })
  if (reply.settings?.appearance) applyAppearance(reply.settings.appearance)
}

function goSignedOut(notice: string | null): void {
  outage = false
  clearTimeout(toastTimer)
  set({ phase: 'signedOut', user: null, study: null, toast: null, notice, selectedSubjectId: null })
}

/**
 * The errors that change where the person is, whatever asked: a 401 means signed out (to the front page, with a line saying so),
 * a 403 from the study data means the account is waiting or was declined. Returns whether it was one of those.
 */
export function sessionEnded(err: unknown): boolean {
  if (err instanceof SignedOutError) {
    goSignedOut('You were signed out.')
    return true
  }
  if (err instanceof ApiError && err.accountStatus) {
    set({ phase: err.accountStatus, study: null, toast: null, user: state.user && { ...state.user, status: err.accountStatus } })
    return true
  }
  return false
}

/** The server was unreachable after boot: one toast for the outage, the last data kept. */
function lostContact(): void {
  if (outage) return
  outage = true
  showToast(OFFLINE_TEXT)
}

function regainedContact(): void {
  if (!outage) return
  outage = false
  if (state.toast?.text === OFFLINE_TEXT) clearToast()
}

/* ---------- Boot ---------- */

/**
 * Finds out who is signed in and what state the account is in, then loads the study data. Safe to call again (after signing in,
 * on approval, or "try again"): a second run keeps the screen that is showing until it has an answer, so nothing blanks. Only the
 * very first boot starts from 'loading'.
 */
export async function boot(): Promise<void> {
  const run = ++bootRun
  outage = false
  try {
    const { user, apps } = await api<MeReply>('GET', '/me')
    if (run !== bootRun) return
    set({ apps: Array.isArray(apps) ? apps : [] })
    if (user.status === 'pending' || user.status === 'declined') {
      set({ phase: user.status, user, study: null, notice: null })
      return
    }
    // Kept before the study data is asked for: if that answers 403, the waiting card still needs the name.
    set({ user })
    const reply = await api<unknown>('GET', '/state')
    if (run !== bootRun) return
    if (!isState(reply)) throw new OfflineError()
    applyStudy(reply, { phase: 'ready', user, notice: null })
  } catch (err) {
    if (run !== bootRun) return
    if (err instanceof SignedOutError) set({ phase: 'signedOut', user: null, study: null })
    else if (err instanceof ApiError && err.accountStatus) {
      set({ phase: err.accountStatus, study: null, notice: null, user: state.user && { ...state.user, status: err.accountStatus } })
    } else set({ phase: 'offline' })
  }
}

/* ---------- Changes ---------- */

/**
 * Sends a change and takes in the whole state the server answers with. A reply that is not a state (the few routes that answer
 * something else) just counts as done. Returns false when it failed, after showing why in a toast (or, if the sign-in has ended,
 * after going to the front page).
 */
export async function mutate(method: string, path: string, body?: unknown): Promise<boolean> {
  sent++
  try {
    const reply = await api<unknown>(method, path, body)
    if (state.phase === 'ready' && isState(reply) && notOlder(reply)) applyStudy(reply)
    return true
  } catch (err) {
    if (sessionEnded(err)) return false
    showToast(err instanceof Error ? err.message : SOMETHING_WRONG)
    return false
  }
}

/** Replay journey was pressed (on the island card): the journey's overlay plays the walkthrough again, without telling the server. */
export function replayJourney(): void {
  set({ replays: state.replays + 1 })
}

/** The journey's overlay says whether it is on screen, so the long-session question does not open over it. */
export function setMomentOpen(momentOpen: boolean): void {
  if (state.momentOpen !== momentOpen) set({ momentOpen })
}

/** The first walkthrough has been seen (it ended or was skipped): the server remembers, so it is not shown again. */
export async function markJourneySeen(): Promise<void> {
  await mutate('POST', '/journey/seen')
}

/**
 * Start (on `subjectId`, else the chosen subject), pause, resume or stop the timer, or confirm it: "I'm still studying", which
 * moves the timer's checked point up to now so the time since it counts towards the islands again. A stop that saved a session
 * which earned pieces sets the session moment (the pop-up after End), unless `opts.moment` is false.
 */
export async function timer(action: 'start' | 'pause' | 'resume' | 'stop' | 'confirm', subjectId?: string, opts: { moment?: boolean } = {}): Promise<void> {
  if (action === 'start') {
    const id = subjectId ?? state.selectedSubjectId
    if (!id) return
    selectSubject(id)
    await mutate('POST', '/timer', { action, subjectId: id })
    return
  }
  // The subject that was running stays chosen after it stops, so the next start is on the same one.
  const running = state.study?.timer.subjectId
  if (action === 'stop' && running) selectSubject(running)
  // A stop that goes straight on to something else (the long-session question's "fix the length") shows no session moment.
  quietStop = action === 'stop' && opts.moment === false ? (state.study?.timer.startedAt ?? null) : null
  try {
    await mutate('POST', '/timer', { action })
  } finally {
    quietStop = null
  }
}

/** The start of a timer whose stop is to show no session moment, while that stop is being saved. */
let quietStop: number | null = null

/**
 * The session moment a new reply brings, if any (see SessionMoment in types). Two ways:
 * - the reply saved sessions the page did not have (a timer stopped here, in Notes, GetFlashed or Blank, or one added by hand):
 *   the pieces from where the saved journey stood before (which leaves a running timer out, so it is where the session started);
 * - the page's first state: the pieces beyond what this browser last showed the account (the island card's record), with the
 *   sessions that ended since then (their time, and their subject if they share one).
 * Either way only when it earned a piece on the island it ends on.
 */
function momentFor(before: StudyState | null, reply: StudyState, user: User | null): SessionMoment | null {
  if (!user || !reply.journey) return null
  const { island, upgrades } = reply.journey
  if (before) {
    // The sessions this reply saved: a timer's (stopped here, in Notes, GetFlashed or Blank) or one added by hand.
    const known = new Set(before.sessions.map((x) => x.id))
    const saved = reply.sessions.filter((x) => !known.has(x.id) && x.startTime !== quietStop)
    const gain = saved.length ? sessionGain(before.journey, reply.journey) : null
    return gain ? momentOf(user.id, island, gain.from, upgrades, saved, reply.journey.countedSecs - before.journey.countedSecs) : null
  }
  const seen = readSeen(user.id)
  const gain = seen ? sessionGain(seen, reply.journey) : null
  if (!seen || !gain) return null
  const sessions = seen.at === undefined ? [] : reply.sessions.filter((x) => x.endTime > seen.at!)
  return momentOf(user.id, island, gain.from, upgrades, sessions, seen.counted === undefined ? undefined : reply.journey.countedSecs - seen.counted)
}

/**
 * A session moment over `sessions`: their time added up, and their subject when they share one. `counted` is how much the
 * journey's counted study grew meanwhile, when known: kept only when it is less than their time (never below nothing).
 */
function momentOf(userId: string, island: number, from: number, to: number, sessions: Session[], counted?: number): SessionMoment {
  const subjects = new Set(sessions.map((x) => x.subjectId))
  const secs = sessions.reduce((sum, x) => sum + x.duration, 0)
  const moment: SessionMoment = { userId, island, from, to, secs, subjectId: subjects.size === 1 ? [...subjects][0] : null }
  return counted !== undefined && counted < secs ? { ...moment, counted: Math.max(0, counted) } : moment
}

/** The session moment has played (or been closed): nothing waits any more. */
export function clearSessionMoment(): void {
  if (state.sessionMoment) set({ sessionMoment: null })
}

export function selectSubject(id: string | null): void {
  if (state.selectedSubjectId !== id) set({ selectedSubjectId: id })
}

export async function signOut(): Promise<void> {
  try {
    await api('POST', '/logout')
  } catch (err) {
    // Not signed in already counts as done; any other failure leaves the person signed in, and says so.
    if (!(err instanceof SignedOutError)) {
      showToast(err instanceof Error ? err.message : SOMETHING_WRONG)
      return
    }
  }
  goSignedOut(null)
}

/** Ends every Tidal session and app grant of the account, this device too; a failure leaves the person signed in, and says so. */
export async function signOutEverywhere(): Promise<void> {
  try {
    await api('POST', '/me/sign-out-everywhere')
  } catch (err) {
    // Not signed in already counts as done, as in signOut.
    if (!(err instanceof SignedOutError)) {
      showToast(err instanceof Error ? err.message : SOMETHING_WRONG)
      return
    }
  }
  goSignedOut('You were signed out on every device.')
}

/** Takes in the account as an account route answered it ({user}), so the menu and Settings show the change at once. */
export function setUser(user: User): void {
  if (state.phase === 'ready' && state.user?.id === user.id) set({ user })
}

/** The account was deleted (the server has cleared the sign-in): to the front page, saying so. */
export function accountDeleted(): void {
  goSignedOut(null)
  showToast('Your account has been deleted.')
}

/** Seconds on the timer as of `now`: what it had counted when the state arrived, plus the time since unless paused. */
export function elapsedSecs(now: number): number {
  return state.study ? liveSecs(state.study, now) : 0
}

/* ---------- Staying current ---------- */

const visible = () => document.visibilityState === 'visible'

async function poll(): Promise<void> {
  if (polling || state.phase !== 'ready' || !state.study || !visible()) return
  polling = true
  const before = applied
  const sentBefore = sent
  try {
    const reply = await api<StateReply>('GET', `/state?rev=${state.study.rev}`)
    if (state.phase !== 'ready') return
    regainedContact()
    // A change sent or applied while this was on its way is newer than this reply, even when its own reply has not come in yet
    // (applying this would flash the state from before it): the next poll catches up.
    if (applied === before && sent === sentBefore) {
      if (isState(reply)) applyStudy(reply)
      // "Unchanged" still confirms what the page holds (set only when it was waiting for that: it would redraw every screen).
      else if (state.freshAt < state.visibleSince) set({ freshAt: Date.now() })
    }
  } catch (err) {
    if (state.phase !== 'ready') return
    if (sessionEnded(err)) return
    if (err instanceof OfflineError) lostContact()
    // Any other failure (a 500 with a message) is left for the next poll.
  } finally {
    polling = false
  }
}

/** Tells the server the person is here, so a session from Notes, GetFlashed or Blank does not pause, and an idle one carries on. */
async function activity(): Promise<void> {
  const t = state.study?.timer
  if (state.phase !== 'ready' || !t?.active || (t.paused && !t.idle)) return
  const now = Date.now()
  if (now - lastPing < PING_MS) return
  lastPing = now
  sent++
  try {
    const reply = await api<unknown>('POST', '/timer', { action: 'activity' })
    if (state.phase !== 'ready') return
    regainedContact()
    if (isState(reply) && notOlder(reply)) applyStudy(reply)
  } catch (err) {
    if (state.phase !== 'ready') return
    if (sessionEnded(err)) return
    if (err instanceof OfflineError) lostContact()
  }
}

/** Starts the polling and the activity pings; call the function it returns to stop them. */
export function startLiveUpdates(): () => void {
  const onPoll = () => void poll()
  const onActivity = () => void activity()
  const onVisible = () => visible() && set({ visibleSince: Date.now() })
  const every = setInterval(onPoll, POLL_MS)
  window.addEventListener('focus', onPoll)
  document.addEventListener('visibilitychange', onVisible)
  document.addEventListener('visibilitychange', onPoll)
  for (const name of ACTIVITY_EVENTS) document.addEventListener(name, onActivity, { capture: true, passive: true })
  return () => {
    clearInterval(every)
    window.removeEventListener('focus', onPoll)
    document.removeEventListener('visibilitychange', onVisible)
    document.removeEventListener('visibilitychange', onPoll)
    for (const name of ACTIVITY_EVENTS) document.removeEventListener(name, onActivity, { capture: true })
  }
}

/* ---------- The clock ---------- */

/** The next local midnight after `now`. */
function nextMidnight(now: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
}

/**
 * The current time, re-read for the screen that asks. It ticks every `intervalMs` only while the timer is running (that is when the
 * seconds move), or all the time with `always` (for a countdown that must keep moving). Otherwise it wakes once a day, at midnight,
 * so "today" turns over without a reload. It also re-reads when the tab comes back.
 */
export function useNow(intervalMs = 1000, always = false): number {
  const running = useSyncExternalStore(subscribe, () => state.phase === 'ready' && !!state.study?.timer.active && !state.study.timer.paused)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const onVisible = () => visible() && tick()
    document.addEventListener('visibilitychange', onVisible)
    let stop: () => void
    if (running || always) {
      const id = setInterval(() => visible() && tick(), intervalMs)
      stop = () => clearInterval(id)
    } else {
      let id: ReturnType<typeof setTimeout>
      const arm = () => {
        id = setTimeout(() => {
          tick()
          arm()
        }, nextMidnight(Date.now()) - Date.now() + 50)
      }
      arm()
      stop = () => clearTimeout(id)
    }
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [running, always, intervalMs])
  return now
}
