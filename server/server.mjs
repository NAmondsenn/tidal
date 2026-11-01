#!/usr/bin/env node
/**
 * Tidal server.
 *
 * Serves the app, keeps study sessions, the timer and settings, and holds the
 * master list of subjects and of exams and coursework. Notes (notebooks) and
 * GetFlashed (top-level decks) keep their own lists in step with the subjects
 * through /internal/reconcile; GetFlashed does the same for exams through
 * /internal/exams/flashcards.
 * No dependencies beyond Node 18+; data is two JSON files in TIDAL_DATA: tidal.json (the study data)
 * and auth.json (the sign-in state).
 *
 * Settings (environment variables):
 *   TIDAL_PASSWORD  required; the password for signing in (8+ characters)
 *   TIDAL_SYNC_KEY  shared with the Notes and GetFlashed servers (32+ characters); syncing is off without it
 *   TIDAL_PUBLIC_URL  Tidal's public address, for "Open Tidal" links in the other apps (optional)
 *   FLASHCARDS_PUBLIC_URL  the flashcards app's public address, so Notes can link a subject to its deck (optional)
 *   TIDAL_DATA      where data is stored   (default: ../data)
 *   PORT            port to listen on      (default: 8790)
 *   HOST            address to listen on   (default: 127.0.0.1)
 */
import http from 'node:http'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const DATA = path.resolve(process.env.TIDAL_DATA ?? path.join(ROOT, 'data'))
const PORT = Number(process.env.PORT ?? 8790)
const HOST = process.env.HOST ?? '127.0.0.1'
const PASSWORD = process.env.TIDAL_PASSWORD ?? ''
const SYNC_KEY = process.env.TIDAL_SYNC_KEY ?? ''
const PUBLIC_URL = (process.env.TIDAL_PUBLIC_URL ?? '').replace(/\/+$/, '')
const FLASHCARDS_URL = (process.env.FLASHCARDS_PUBLIC_URL ?? '').replace(/\/+$/, '')

if (PASSWORD.length < 8) {
  console.error('Set TIDAL_PASSWORD to a password of at least 8 characters before starting the server.')
  process.exit(1)
}
if (SYNC_KEY && SYNC_KEY.length < 32) {
  console.error('TIDAL_SYNC_KEY must be at least 32 characters.')
  process.exit(1)
}

const STATE_FILE = path.join(DATA, 'tidal.json')
const AUTH_FILE = path.join(DATA, 'auth.json')
const APPS = ['notes', 'flashcards']
const COLORS = ['#007aff', '#30b0c7', '#34c759', '#ffcc00', '#ff9500', '#ff3b30', '#ff2d55', '#af52de', '#5856d6', '#00c7be', '#a2845e', '#8e8e93']
const MIN_SESSION_MS = 10_000
const MAX_NAME = 80
const MAX_MANUAL_MINS = 24 * 60
// A phone's clock can run a little ahead of this one.
const CLOCK_SLACK_MS = 60_000
const EXAM_KINDS = ['exam', 'coursework']
const EXAM_LIMITS = { name: 200, location: 200, notes: 2000 }
const MAX_EXAM_DURATION_MIN = 24 * 60
const TOMBSTONE_KEEP_MS = 90 * 24 * 3600 * 1000
const COOKIE = 'tidal'
const LOGIN_WINDOW = 15 * 60 * 1000
const LOGIN_SOFT_LIMIT = 5
const LOCK_CAP = 60 * 60 * 1000

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
}
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

/* ---------- Storage ---------- */

const idleTimer = () => ({
  active: false, paused: false, subjectId: null, startedAt: null, runningSince: null, accumulated: 0,
  source: null, detail: null,
  // When someone last typed, clicked or scrolled in Tidal, Notes or GetFlashed; `idle` marks a pause made for them.
  lastActivity: null, idle: false,
})
const AUTO_PAUSE_STEPS = [0, 5, 10, 15, 20, 30, 45, 60]
const PROMPT_AFTER_STEPS = [1, 2, 3, 5, 10]
const PROMPT_SNOOZE_MS = 30 * 60_000

let db = {
  rev: 0,
  subjects: [],
  exams: [],
  links: { notes: {}, flashcards: {} },
  removing: { notes: [], flashcards: [] },
  ignored: { notes: [], flashcards: [] },
  sessions: [],
  timer: idleTimer(),
  settings: { dailyGoalMins: 120, appearance: 'light', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2 },
  // "Are you studying?" pop-up: snoozed until this time (ms), for every device and app.
  promptSnoozedUntil: 0,
}
let auth = { password: null, tokens: [] }

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex')

async function writeAtomic(file, text) {
  const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    const handle = await fsp.open(tmp, 'w', 0o600)
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fsp.rename(tmp, file)
  } catch (err) {
    await fsp.rm(tmp, { force: true })
    throw err
  }
}

async function readJsonFile(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

async function openStorage() {
  await fsp.mkdir(DATA, { recursive: true, mode: 0o700 })
  const saved = await readJsonFile(STATE_FILE)
  if (saved) {
    db = { ...db, ...saved, settings: { ...db.settings, ...saved.settings } }
    db.exams ??= []
    for (const app of APPS) {
      db.links[app] ??= {}
      db.removing[app] ??= []
      db.ignored[app] ??= []
    }
    db.timer = { ...idleTimer(), ...db.timer }
    // A restart is not inactivity: give a running session a fresh start on the idle clock.
    if (db.timer.active && !db.timer.paused) db.timer.lastActivity = Date.now()
  }
  auth = { ...auth, ...(await readJsonFile(AUTH_FILE)) }
  // Changing the password signs every device out.
  const salt = auth.password?.salt ?? crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(PASSWORD, salt, 32).toString('hex')
  if (auth.password?.hash !== hash) {
    if (auth.password) console.log('The password has changed: all devices will need to sign in again.')
    auth = { password: { salt, hash }, tokens: [] }
  }
  await writeAtomic(AUTH_FILE, JSON.stringify(auth, null, 2))
  await writeAtomic(STATE_FILE, JSON.stringify(db))
}

/** Changes run one at a time, and each is saved before it is answered. */
let queue = Promise.resolve()
function inTurn(fn) {
  const result = queue.then(fn)
  queue = result.catch(() => {})
  return result
}

async function commit() {
  db.rev++
  await writeAtomic(STATE_FILE, JSON.stringify(db))
}

/* ---------- Subjects ---------- */

const cleanName = (name) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '')
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase()
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
const findSubject = (id) => db.subjects.find((s) => s.id === id)
const activeSubjects = () => db.subjects.filter((s) => !s.deletedAt)

function freeColor() {
  const used = new Set(activeSubjects().map((s) => s.color))
  return COLORS.find((c) => !used.has(c)) ?? COLORS[activeSubjects().length % COLORS.length]
}

function addSubject(name, color, at = Date.now()) {
  const subject = { id: crypto.randomUUID(), name, color: isColor(color) ? color.toLowerCase() : freeColor(), createdAt: at, updatedAt: at, deletedAt: null }
  db.subjects.push(subject)
  return subject
}

/**
 * Bring one app's list in step with the master list, and say what the app must change.
 *
 * body.items:   the app's current notebooks/decks: { id, name, color, updatedAt, topLevel? }
 * body.deleted: ids the app has deleted itself
 *
 * A linked item that was changed more recently than its subject updates the subject.
 * An unlinked item joins the subject with the same name, or becomes a new subject.
 * The reply lists items to create (using the id given), update and remove. A removed
 * item that is still there next time was kept on purpose (it still had content), so it
 * is left alone from then on.
 */
function reconcile(app, body) {
  const now = Date.now()
  const links = db.links[app]
  const ignored = new Set(db.ignored[app])
  const items = (Array.isArray(body.items) ? body.items : []).filter((i) => i && typeof i.id === 'string' && i.id)
  const present = new Map(items.map((i) => [i.id, i]))
  const gone = new Set((Array.isArray(body.deleted) ? body.deleted : []).filter((id) => typeof id === 'string'))
  const subjectOf = new Map(Object.entries(links).map(([subjectId, itemId]) => [itemId, subjectId]))
  const unlink = (itemId) => {
    const subjectId = subjectOf.get(itemId)
    if (subjectId) delete links[subjectId]
    subjectOf.delete(itemId)
  }
  const before = JSON.stringify([db.subjects, links, db.removing[app], db.ignored[app]])

  for (const itemId of db.removing[app]) {
    if (present.has(itemId)) ignored.add(itemId)
    unlink(itemId)
  }
  const removing = []

  for (const itemId of gone) {
    const subject = findSubject(subjectOf.get(itemId))
    if (subject && !subject.deletedAt) {
      subject.deletedAt = now
      subject.updatedAt = now
    }
    unlink(itemId)
    ignored.delete(itemId)
  }

  for (const item of items) {
    if (ignored.has(item.id)) continue
    const name = cleanName(item.name)
    const updatedAt = Number(item.updatedAt) || 0
    const subject = findSubject(subjectOf.get(item.id))
    if (subject) {
      if (subject.deletedAt || !name || updatedAt <= subject.updatedAt) continue
      const color = isColor(item.color) ? item.color.toLowerCase() : subject.color
      if (name !== subject.name || color !== subject.color) Object.assign(subject, { name, color, updatedAt })
      continue
    }
    if (item.topLevel === false || !name) continue
    const match = activeSubjects().find((s) => !links[s.id] && sameName(s.name, name))
    const target = match ?? addSubject(name, item.color, updatedAt || now)
    links[target.id] = item.id
    subjectOf.set(item.id, target.id)
  }

  const actions = { create: [], update: [], remove: [] }
  for (const subject of db.subjects) {
    const itemId = links[subject.id]
    if (subject.deletedAt) {
      if (itemId && present.has(itemId)) {
        actions.remove.push({ id: itemId })
        removing.push(itemId)
      } else if (itemId) {
        unlink(itemId)
      }
      continue
    }
    const wanted = { name: subject.name, color: subject.color, updatedAt: subject.updatedAt }
    if (itemId && present.has(itemId)) {
      const item = present.get(itemId)
      if (item.name !== subject.name || (item.color ?? null) !== subject.color) actions.update.push({ id: itemId, ...wanted })
      continue
    }
    // Not in the app yet: take over a kept item with the same name before making a new one.
    const kept = items.find((i) => ignored.has(i.id) && !subjectOf.has(i.id) && sameName(cleanName(i.name), subject.name))
    if (kept) {
      ignored.delete(kept.id)
      links[subject.id] = kept.id
      subjectOf.set(kept.id, subject.id)
      if (kept.name !== subject.name || (kept.color ?? null) !== subject.color) actions.update.push({ id: kept.id, ...wanted })
      continue
    }
    const id = itemId ?? subject.id
    links[subject.id] = id
    subjectOf.set(id, subject.id)
    actions.create.push({ id, ...wanted })
  }

  db.removing[app] = removing
  db.ignored[app] = [...ignored]
  const changed = before !== JSON.stringify([db.subjects, links, db.removing[app], db.ignored[app]])
  return { actions, changed }
}

/* ---------- Exams and coursework ---------- */

const validTime = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0
const examIdOk = (id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id)
const liveSubject = (id) => {
  const subject = typeof id === 'string' ? findSubject(id) : null
  return subject && !subject.deletedAt ? subject : null
}

function examText(value, label, max, required = false) {
  if (value === undefined || value === null) value = ''
  if (typeof value !== 'string') fail(400, `${label} must be text.`)
  const text = value.trim()
  if (required && !text) fail(400, 'Give it a name.')
  if (text.length > max) fail(400, `${label} can be at most ${max} characters.`)
  return text
}

/**
 * The fields of an exam from a request body, with anything missing taken from `existing`.
 * Too-long text is refused, never cut. Coursework has no place or length.
 */
function validateExam(body, existing = null) {
  const pick = (key) => (body[key] === undefined ? existing?.[key] : body[key])
  const kind = pick('kind') ?? 'exam'
  if (!EXAM_KINDS.includes(kind)) fail(400, 'Kind must be exam or coursework.')
  const name = examText(pick('name'), 'The name', EXAM_LIMITS.name, true)
  const at = pick('at')
  if (!validTime(at)) fail(400, 'Give it a date and time.')
  const notes = examText(pick('notes'), 'The notes', EXAM_LIMITS.notes)
  let location = examText(pick('location'), 'The location', EXAM_LIMITS.location)
  let durationMin = pick('durationMin') ?? null
  if (durationMin !== null && (!Number.isInteger(durationMin) || durationMin < 0 || durationMin > MAX_EXAM_DURATION_MIN)) {
    fail(400, 'The length must be a whole number of minutes from 0 to 1440.')
  }
  if (kind === 'coursework') {
    location = ''
    durationMin = null
  }
  // An existing subject that has since been deleted is simply dropped.
  let subjectId = body.subjectId === undefined ? (liveSubject(existing?.subjectId)?.id ?? null) : body.subjectId
  if (subjectId !== null && !liveSubject(subjectId)) fail(400, 'Unknown subject.')
  return { kind, name, subjectId, at, location, notes, durationMin }
}

const liveExam = (id) => db.exams.find((e) => e.id === id && !e.deletedAt)

/** An exam as GetFlashed holds it: the subject is that app's deck id. */
function examForApp(entry) {
  const { id, kind, name, at, location, notes, durationMin, createdAt, updatedAt } = entry
  const subject = liveSubject(entry.subjectId)
  return { id, kind, name, subjectItemId: (subject && db.links.flashcards[subject.id]) || null, at, location, notes, durationMin, createdAt, updatedAt }
}

/** An item from GetFlashed as an exam, or null when it can't be one (one bad row must not stop the sync). */
function examFromApp(item) {
  if (!validTime(item.updatedAt)) return null
  try {
    const subject = subjectForItem('flashcards', item.subjectItemId)
    const fields = validateExam({ ...item, subjectId: subject?.id ?? null })
    return { ...fields, updatedAt: item.updatedAt, createdAt: validTime(item.createdAt) ? item.createdAt : item.updatedAt }
  } catch (err) {
    if (err.status === 400) return null
    throw err
  }
}

/**
 * Bring GetFlashed's exams in step with the master list, and say what it must change.
 *
 * body.items:   its current exams: { id, kind, name, subjectItemId, at, location, notes, durationMin, createdAt, updatedAt }
 * body.deleted: exams it has deleted itself: { id, at }
 *
 * Per exam the newest updatedAt wins; a tie keeps Tidal's copy and says nothing, so once
 * both sides hold the same updatedAt, further rounds change nothing. Deleted exams stay
 * as tombstones (for 90 days) so a sync can't bring them back. An exam that is newer than
 * the app's deletion of it is kept and sent back as a create.
 */
function reconcileExams(body) {
  const now = Date.now()
  const before = JSON.stringify(db.exams)
  db.exams = db.exams.filter((e) => !e.deletedAt || e.deletedAt > now - TOMBSTONE_KEEP_MS)
  const byId = new Map(db.exams.map((e) => [e.id, e]))
  const actions = { create: [], update: [], remove: [] }

  for (const gone of Array.isArray(body.deleted) ? body.deleted : []) {
    if (!gone || !examIdOk(gone.id) || !validTime(gone.at)) continue
    const entry = byId.get(gone.id)
    const deletedAt = Math.min(gone.at, now)
    if (!entry) {
      // Never seen here: remember the deletion so the id can't be adopted later.
      const tomb = { id: gone.id, kind: 'exam', name: '', subjectId: null, at: deletedAt, location: '', notes: '', durationMin: null, createdAt: deletedAt, updatedAt: deletedAt, deletedAt }
      db.exams.push(tomb)
      byId.set(tomb.id, tomb)
    } else if (!entry.deletedAt && gone.at >= entry.updatedAt) {
      Object.assign(entry, { deletedAt, updatedAt: deletedAt })
    }
  }

  const seen = new Set() // every id the app still holds, so a bad row is never offered back as a create
  for (const item of Array.isArray(body.items) ? body.items : []) {
    if (!item || typeof item !== 'object' || !examIdOk(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    const incoming = examFromApp(item)
    if (!incoming) continue
    const { createdAt, ...fields } = incoming
    const entry = byId.get(item.id)
    if (!entry) {
      const adopted = { id: item.id, ...incoming, deletedAt: null }
      db.exams.push(adopted)
      byId.set(adopted.id, adopted)
    } else if (entry.deletedAt) {
      if (incoming.updatedAt > entry.deletedAt) Object.assign(entry, fields, { deletedAt: null })
      else actions.remove.push(item.id)
    } else if (incoming.updatedAt > entry.updatedAt) {
      Object.assign(entry, fields)
    } else if (incoming.updatedAt < entry.updatedAt) {
      actions.update.push(examForApp(entry))
    }
  }

  for (const entry of db.exams) {
    if (!entry.deletedAt && !seen.has(entry.id)) actions.create.push(examForApp(entry))
  }
  return { actions, changed: before !== JSON.stringify(db.exams) }
}

/* ---------- Timer & sessions ---------- */

function elapsedMs(t, now = Date.now()) {
  if (!t.active) return 0
  return t.accumulated + (t.paused ? 0 : now - t.runningSince)
}

/** Keeps `sessions` in end-time order (the other apps read the last 40), however it arrived. */
function insertSession(session) {
  db.sessions.splice(db.sessions.findLastIndex((s) => s.endTime <= session.endTime) + 1, 0, session)
}

const OVERLAP_MESSAGE = 'That overlaps a session you already have.'
/** How much of start..end lies inside the session's span, in ms. */
const overlapMs = (start, end, s) => Math.max(0, Math.min(end, s.endTime) - Math.max(start, s.startTime))

/** A session added by hand for revision that wasn't timed. Refuses anything that overlaps time already recorded. */
function addManualSession({ subjectId, startTime, durationMins }) {
  const subject = findSubject(subjectId)
  if (!subject || subject.deletedAt) fail(400, 'Pick a subject first.')
  if (typeof startTime !== 'number' || !Number.isFinite(startTime) || startTime <= 0) fail(400, 'Give it a start time.')
  if (!Number.isInteger(durationMins) || durationMins < 1 || durationMins > MAX_MANUAL_MINS) {
    fail(400, 'The length must be a whole number of minutes from 1 to 1440.')
  }
  const endTime = startTime + durationMins * 60_000
  if (endTime > Date.now() + CLOCK_SLACK_MS) fail(400, 'That session ends in the future.')
  const t = db.timer
  // Until it is stopped, a timer's pauses aren't known, so nothing can be fitted into its span.
  if (t.active && startTime < Date.now() && endTime > t.startedAt) fail(409, 'Stop the timer first, then add this session.')
  for (const s of db.sessions) {
    const overlap = overlapMs(startTime, endTime, s)
    if (!overlap) continue
    // A hand entry takes a clear stretch. A timed session spans its pauses too, and may take
    // entries up to the time it was paused, shared between everything added there.
    if (s.source === 'manual') fail(409, OVERLAP_MESSAGE)
    const gap = Math.max(0, s.endTime - s.startTime - s.duration * 1000)
    const used = db.sessions.filter((m) => m.source === 'manual').reduce((sum, m) => sum + overlapMs(m.startTime, m.endTime, s), 0)
    if (overlap + used > gap) fail(409, OVERLAP_MESSAGE)
  }
  insertSession({ id: crypto.randomUUID(), subjectId, startTime, endTime, duration: durationMins * 60, source: 'manual', detail: null })
}

/** `source` is the app that started the session ('notes', 'flashcards'; null for Tidal), `detail` what was open there. */
function timerAction(action, subjectId, { source = null, detail = null } = {}) {
  const t = db.timer
  const now = Date.now()
  if (action === 'start') {
    if (t.active) fail(409, 'A session is already running.')
    const subject = findSubject(subjectId)
    if (!subject || subject.deletedAt) fail(400, 'Pick a subject first.')
    db.timer = { ...idleTimer(), active: true, subjectId, startedAt: now, runningSince: now, source, detail, lastActivity: now }
  } else if (action === 'pause') {
    if (!t.active) return
    // Pausing by hand also turns an idle pause into a deliberate one, which never carries on by itself.
    if (!t.paused) t.accumulated += now - t.runningSince
    Object.assign(t, { paused: true, runningSince: null, idle: false })
  } else if (action === 'resume') {
    if (!t.active || !t.paused) return
    Object.assign(t, { paused: false, runningSince: now, idle: false, lastActivity: now })
  } else if (action === 'stop') {
    if (!t.active) return
    const elapsed = elapsedMs(t, now)
    if (elapsed >= MIN_SESSION_MS) {
      insertSession({
        id: crypto.randomUUID(), subjectId: t.subjectId, startTime: t.startedAt, endTime: now, duration: Math.round(elapsed / 1000),
        source: t.source ?? null, detail: t.detail ?? null,
      })
    }
    db.timer = idleTimer()
  } else {
    fail(400, 'Unknown timer action.')
  }
}

function publicState() {
  const t = db.timer
  return {
    rev: db.rev,
    subjects: db.subjects.map(({ id, name, color, createdAt, updatedAt, deletedAt }) => ({ id, name, color, createdAt, updatedAt, deletedAt })),
    exams: db.exams.filter((e) => !e.deletedAt),
    sessions: db.sessions,
    timer: {
      active: t.active, paused: t.paused, subjectId: t.subjectId, elapsedMs: elapsedMs(t),
      source: t.source ?? null, detail: t.detail ?? null, idle: Boolean(t.idle),
    },
    settings: db.settings,
  }
}

/* ---------- Pausing when idle ---------- */

/*
 * A session started in Notes or GetFlashed pauses once nobody has typed, clicked or
 * scrolled in any of the three apps for settings.autoPauseMins. It pauses as of the last
 * activity, so the idle minutes aren't counted, and carries on by itself at the next
 * activity. Sessions started in Tidal never pause on their own (study away from the screen).
 */
function noteActivity() {
  const t = db.timer
  if (!t.active) return false
  const now = Date.now()
  t.lastActivity = now
  if (t.paused && t.idle) {
    Object.assign(t, { paused: false, idle: false, runningSince: now })
    return true
  }
  return false
}

function pauseIfIdle() {
  const t = db.timer
  const mins = db.settings.autoPauseMins
  if (!t.active || t.paused || !mins || !APPS.includes(t.source)) return false
  const last = Math.max(t.lastActivity ?? 0, t.runningSince)
  if (Date.now() - last < mins * 60_000) return false
  t.accumulated += Math.max(0, last - t.runningSince)
  Object.assign(t, { paused: true, idle: true, runningSince: null })
  return true
}

setInterval(() => {
  inTurn(async () => {
    if (pauseIfIdle()) {
      await commit()
      console.log(`Paused the timer after ${db.settings.autoPauseMins} min without activity.`)
    }
  }).catch((err) => console.error(err))
}, 20_000).unref()

/** Activity changes nothing on disk unless it ends an idle pause. */
async function activity() {
  await inTurn(async () => {
    if (noteActivity()) await commit()
  })
}

/* ---------- Timer for Notes and GetFlashed ---------- */

const cleanDetail = (d) => (typeof d === 'string' ? d.replace(/\s+/g, ' ').trim().slice(0, 120) || null : null)

function subjectForItem(app, itemId) {
  for (const [subjectId, linked] of Object.entries(db.links[app] ?? {})) {
    if (linked === itemId) {
      const subject = findSubject(subjectId)
      if (subject && !subject.deletedAt) return subject
    }
  }
  return null
}

/** The timer as another app sees it: subjects carry that app's own ids (notebook or deck). */
function appTimerState(app) {
  const t = db.timer
  const itemOf = (subjectId) => db.links[app]?.[subjectId] ?? null
  const subject = t.active ? findSubject(t.subjectId) : null
  const named = (subjectId) => {
    const s = findSubject(subjectId)
    return { name: s?.name ?? 'Deleted subject', color: s?.color ?? '#8e8e93' }
  }
  return {
    timer: {
      active: t.active,
      paused: t.paused,
      idle: Boolean(t.idle),
      elapsedMs: elapsedMs(t),
      source: t.source ?? null,
      detail: t.detail ?? null,
      subject: subject ? { id: subject.id, name: subject.name, color: subject.color, itemId: itemOf(subject.id) } : null,
    },
    goalSecs: db.settings.dailyGoalMins * 60,
    prompt: { enabled: db.settings.promptEnabled, afterMins: db.settings.promptAfterMins, snoozedUntil: db.promptSnoozedUntil },
    // Notes shows a Flashcards row per subject, so it also needs the deck behind each one.
    subjects: activeSubjects().map((s) => ({
      id: s.id, name: s.name, color: s.color, itemId: itemOf(s.id),
      ...(app === 'notes' && { deckId: db.links.flashcards?.[s.id] ?? null }),
    })),
    sessions: db.sessions.slice(-40).map((s) => ({ ...s, ...named(s.subjectId) })),
    url: PUBLIC_URL || null,
    ...(app === 'notes' && { flashcardsUrl: FLASHCARDS_URL || null }),
  }
}

/**
 * Starting from another app picks the subject linked to that app's notebook or deck.
 * The same subject carries on (resuming if paused); a different one ends the running
 * session first, so switching subjects never loses time.
 */
function appTimerAction(app, body) {
  const t = db.timer
  const action = body.action
  if (action === 'start') {
    const subject = subjectForItem(app, body.itemId)
    if (!subject) fail(404, 'That isn’t a subject in Tidal yet. Try again in a few seconds.')
    if (t.active && t.subjectId === subject.id) {
      if (t.paused) timerAction('resume')
      return
    }
    if (t.active) timerAction('stop')
    timerAction('start', subject.id, { source: app, detail: cleanDetail(body.detail) })
  } else if (['pause', 'resume', 'stop'].includes(action)) {
    timerAction(action)
  } else if (action === 'snooze') {
    // Only the pop-up's answer: the timer and its idle clock stay as they are.
    db.promptSnoozedUntil = Date.now() + PROMPT_SNOOZE_MS
  } else {
    fail(400, 'Unknown timer action.')
  }
}

/* ---------- Signing in ---------- */

const failures = new Map()

function recentFailures(key) {
  const cutoff = Date.now() - LOGIN_WINDOW
  const times = (failures.get(key) ?? []).filter((t) => t > cutoff)
  if (times.length) failures.set(key, times)
  else failures.delete(key)
  return times
}

function lockRemaining(key) {
  const times = recentFailures(key)
  if (times.length < LOGIN_SOFT_LIMIT) return 0
  const wait = Math.min(LOCK_CAP, 60_000 * 2 ** (times.length - LOGIN_SOFT_LIMIT))
  return Math.max(0, times[times.length - 1] + wait - Date.now())
}

setInterval(() => {
  for (const key of failures.keys()) recentFailures(key)
}, LOGIN_WINDOW).unref()

const addressOf = (req) => String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? 'unknown')

function sameSecret(given, secret) {
  const a = crypto.createHash('sha256').update(String(given)).digest()
  const b = crypto.createHash('sha256').update(secret).digest()
  return crypto.timingSafeEqual(a, b)
}

function cookieToken(req) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === COOKIE) return rest.join('=')
  }
  return ''
}

const signedIn = (req) => {
  const token = cookieToken(req)
  return token !== '' && auth.tokens.some((t) => t.hash === sha(token))
}

function isHttps(req) {
  return req.headers['x-forwarded-proto'] === 'https' || String(req.headers['cf-visitor'] ?? '').includes('https')
}

function sessionCookie(req, token, maxAge) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`
}

async function login(req, res) {
  const address = addressOf(req)
  const locked = lockRemaining(address)
  if (locked > 0) {
    return send(res, 429, { error: `Too many wrong attempts. Try again in ${Math.ceil(locked / 60_000)} min.` })
  }
  const body = await readJson(req, 10_000)
  if (typeof body?.password !== 'string' || !sameSecret(body.password, PASSWORD)) {
    failures.set(address, [...recentFailures(address), Date.now()])
    console.log(`Sign-in failed from ${address}`)
    await new Promise((resolve) => setTimeout(resolve, 400))
    return send(res, 401, { error: 'Wrong password.' })
  }
  failures.delete(address)
  const token = crypto.randomBytes(32).toString('base64url')
  await inTurn(async () => {
    auth.tokens = [...auth.tokens, { hash: sha(token), created: new Date().toISOString() }].slice(-50)
    await writeAtomic(AUTH_FILE, JSON.stringify(auth, null, 2))
  })
  send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, 400 * 24 * 3600) })
}

async function logout(req, res) {
  const hash = sha(cookieToken(req))
  await inTurn(async () => {
    auth.tokens = auth.tokens.filter((t) => t.hash !== hash)
    await writeAtomic(AUTH_FILE, JSON.stringify(auth, null, 2))
  })
  send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) })
}

/* ---------- HTTP ---------- */

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!size) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('Not valid JSON'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** Every change replies with the whole state, so the app simply shows what it gets back. */
async function change(req, res, fn) {
  const body = await readJson(req, 100_000)
  await inTurn(async () => {
    await fn(body ?? {})
    await commit()
  })
  send(res, 200, publicState())
}

async function api(req, res, route) {
  const method = req.method
  if (route === '/login' && method === 'POST') return login(req, res)
  if (!signedIn(req)) return send(res, 401, { error: 'Sign in first.' })
  if (method !== 'GET' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    return send(res, 415, { error: 'Send JSON.' })
  }

  if (route === '/logout' && method === 'POST') return logout(req, res)
  if (route === '/state' && method === 'GET') {
    const known = new URL(req.url, 'http://tidal').searchParams.get('rev')
    if (known !== null && Number(known) === db.rev) return send(res, 200, { rev: db.rev, unchanged: true })
    return send(res, 200, publicState())
  }
  if (route === '/subjects' && method === 'POST') {
    return change(req, res, (body) => {
      const name = cleanName(body.name)
      if (!name) fail(400, 'Give the subject a name.')
      addSubject(name, body.color)
    })
  }
  const subjectRoute = route.match(/^\/subjects\/([\w-]{1,100})$/)
  if (subjectRoute && method === 'PATCH') {
    return change(req, res, (body) => {
      const subject = findSubject(subjectRoute[1])
      if (!subject || subject.deletedAt) fail(404, 'Subject not found.')
      const name = body.name === undefined ? subject.name : cleanName(body.name)
      if (!name) fail(400, 'Give the subject a name.')
      const color = isColor(body.color) ? body.color.toLowerCase() : subject.color
      Object.assign(subject, { name, color, updatedAt: Date.now() })
    })
  }
  if (subjectRoute && method === 'DELETE') {
    return change(req, res, () => {
      const subject = findSubject(subjectRoute[1])
      if (!subject || subject.deletedAt) fail(404, 'Subject not found.')
      if (db.timer.active && db.timer.subjectId === subject.id) timerAction('stop')
      subject.deletedAt = subject.updatedAt = Date.now()
    })
  }
  if (route === '/exams' && method === 'POST') {
    return change(req, res, (body) => {
      const now = Date.now()
      db.exams.push({ id: crypto.randomUUID(), ...validateExam(body), createdAt: now, updatedAt: now, deletedAt: null })
    })
  }
  const examRoute = route.match(/^\/exams\/([\w-]{1,100})$/)
  if (examRoute && method === 'PATCH') {
    return change(req, res, (body) => {
      const exam = liveExam(examRoute[1])
      if (!exam) fail(404, 'Exam not found.')
      const fields = validateExam(body, exam)
      // Always moves forward, so a sync never mistakes a newer edit for an older one.
      Object.assign(exam, fields, { updatedAt: Math.max(Date.now(), exam.updatedAt + 1) })
    })
  }
  if (examRoute && method === 'DELETE') {
    return change(req, res, () => {
      const exam = liveExam(examRoute[1])
      if (!exam) fail(404, 'Exam not found.')
      exam.deletedAt = exam.updatedAt = Math.max(Date.now(), exam.updatedAt + 1)
    })
  }
  if (route === '/timer' && method === 'POST') {
    const body = (await readJson(req, 10_000)) ?? {}
    if (body.action === 'activity') {
      await activity()
      return send(res, 200, publicState())
    }
    await inTurn(async () => {
      timerAction(body.action, body.subjectId)
      await commit()
    })
    return send(res, 200, publicState())
  }
  if (route === '/settings' && method === 'PATCH') {
    return change(req, res, (body) => {
      const mins = Number(body.dailyGoalMins)
      if (body.dailyGoalMins !== undefined) {
        if (!Number.isInteger(mins) || mins < 15 || mins > 720) fail(400, 'The goal must be between 15 minutes and 12 hours.')
        db.settings.dailyGoalMins = mins
      }
      if (body.appearance !== undefined) {
        if (!['light', 'dark', 'auto'].includes(body.appearance)) fail(400, 'Unknown appearance.')
        db.settings.appearance = body.appearance
      }
      if (body.autoPauseMins !== undefined) {
        if (!AUTO_PAUSE_STEPS.includes(body.autoPauseMins)) fail(400, 'Pick one of the auto-pause times.')
        db.settings.autoPauseMins = body.autoPauseMins
      }
      if (body.promptEnabled !== undefined) {
        if (typeof body.promptEnabled !== 'boolean') fail(400, 'Turn the study question on or off.')
        db.settings.promptEnabled = body.promptEnabled
      }
      if (body.promptAfterMins !== undefined) {
        if (!PROMPT_AFTER_STEPS.includes(body.promptAfterMins)) fail(400, 'Pick one of the study question times.')
        db.settings.promptAfterMins = body.promptAfterMins
      }
    })
  }
  if (route === '/sessions' && method === 'POST') {
    return change(req, res, (body) => addManualSession(body))
  }
  const sessionRoute = route.match(/^\/sessions\/([\w-]{1,100})$/)
  if (sessionRoute && method === 'DELETE') {
    return change(req, res, () => {
      const session = db.sessions.find((s) => s.id === sessionRoute[1])
      if (!session) fail(404, 'Session not found.')
      // Timed sessions are the record of real study; only ones added by hand can be taken back.
      if (session.source !== 'manual') fail(403, 'Only sessions you added by hand can be deleted.')
      db.sessions = db.sessions.filter((s) => s !== session)
    })
  }
  if (route === '/sessions' && method === 'DELETE') {
    return change(req, res, () => {
      db.sessions = []
    })
  }
  send(res, 404, { error: 'Not found.' })
}

async function internal(req, res, route) {
  const header = String(req.headers.authorization ?? '')
  if (!SYNC_KEY) return send(res, 503, { error: 'Syncing is not set up on this server.' })
  if (!header.startsWith('Bearer ') || !sameSecret(header.slice(7), SYNC_KEY)) return send(res, 401, { error: 'Wrong sync key.' })
  if (route === '/timer') {
    const app = req.method === 'GET' ? new URL(req.url, 'http://tidal').searchParams.get('app') : null
    if (req.method === 'GET') {
      if (!APPS.includes(app)) return send(res, 400, { error: 'Unknown app.' })
      return send(res, 200, appTimerState(app))
    }
    if (req.method === 'POST') {
      const body = (await readJson(req, 10_000)) ?? {}
      if (!APPS.includes(body.app)) return send(res, 400, { error: 'Unknown app.' })
      if (body.action === 'activity') {
        await activity()
        return send(res, 200, appTimerState(body.app))
      }
      await inTurn(async () => {
        appTimerAction(body.app, body)
        await commit()
      })
      return send(res, 200, appTimerState(body.app))
    }
  }
  const match = route.match(/^\/reconcile\/(notes|flashcards)$/)
  if (match && req.method === 'POST') {
    const body = await readJson(req, 2_000_000)
    const reply = await inTurn(async () => {
      const { actions, changed } = reconcile(match[1], body ?? {})
      if (changed) await commit()
      return actions
    })
    return send(res, 200, { actions: reply })
  }
  if (route === '/exams/flashcards' && req.method === 'POST') {
    const body = await readJson(req, 2_000_000)
    const reply = await inTurn(async () => {
      const { actions, changed } = reconcileExams(body ?? {})
      if (changed) await commit()
      return actions
    })
    return send(res, 200, { actions: reply })
  }
  send(res, 404, { error: 'Not found.' })
}

async function serveApp(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' })
  if (pathname === '/icon.svg' || pathname === '/favicon.svg') {
    const svg = await fsp.readFile(path.join(ROOT, 'icon.svg'))
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Length': svg.length, 'Cache-Control': 'public, max-age=86400', ...SECURITY_HEADERS })
    return res.end(req.method === 'HEAD' ? undefined : svg)
  }
  if (pathname !== '/' && pathname !== '/index.html') return send(res, 404, { error: 'Not found.' })
  const html = await fsp.readFile(path.join(ROOT, 'index.html'))
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': html.length,
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    ...SECURITY_HEADERS,
  })
  res.end(req.method === 'HEAD' ? undefined : html)
}

async function handle(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://tidal')
  if (pathname.startsWith('/api/')) return api(req, res, pathname.slice(4))
  if (pathname.startsWith('/internal/')) return internal(req, res, pathname.slice(9))
  return serveApp(req, res, pathname)
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = Number.isInteger(err?.status) ? err.status : 500
    if (status === 500) console.error(err)
    if (res.headersSent) res.destroy()
    else send(res, status, { error: status === 500 ? 'Something went wrong on the server.' : err.message })
  })
})

await openStorage()

server.listen(PORT, HOST, () => {
  console.log(`Tidal is running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  console.log(`Data is stored in ${DATA}${SYNC_KEY ? '' : ' (subject syncing is off: TIDAL_SYNC_KEY is not set)'}`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close()
    inTurn(() => {}).finally(() => process.exit(0))
  })
}
