/**
 * Tidal's study logic: subjects, exams and coursework, study sessions, the timer and the settings, as functions over one
 * account's state (see State).
 *
 * Every function takes the state `s` first and changes it in place. Nothing here saves, answers a request or reads the clock:
 * the caller runs each account's changes one at a time and saves them, and the time (milliseconds since 1970) is passed in as
 * `now`. A request that has to be refused throws through fail(), with the status and the words the person sees.
 */
import crypto from 'node:crypto'
import { fail } from './errors.mjs'
import { journeyOf } from './journey.mjs'

/**
 * @typedef {object} State  everything one account keeps
 * @property {number} rev                  how many times it has changed; the store adds one on each save
 * @property {object[]} subjects           { id, name, color, createdAt, updatedAt, deletedAt }; a deleted subject stays, with deletedAt set
 * @property {object[]} exams              exams and coursework: { id, kind, name, subjectId, at, location, notes, durationMin, createdAt, updatedAt, deletedAt }
 * @property {{ notes: object, flashcards: object }} links           per app, the notebook or deck that goes with each subject (subject id to item id)
 * @property {{ notes: string[], flashcards: string[] }} removing    per app, items it was told to remove and has yet to confirm gone
 * @property {{ notes: string[], flashcards: string[] }} ignored     per app, items kept on purpose after their subject was deleted
 * @property {object[]} sessions           { id, subjectId, startTime, endTime, duration (seconds), source, detail }, in end-time order;
 *                                         a timed session changed by hand also keeps originalDuration, its length (seconds) before then,
 *                                         and one stopped since the timer checks keeps countedMax, how much of it builds islands (seconds)
 * @property {object} timer                the study timer, as idleTimer() gives it when nothing is running
 * @property {object} settings             { dailyGoalMins, appearance, autoPauseMins, promptEnabled, promptAfterMins, longSessionHours }
 * @property {number} promptSnoozedUntil   the "Are you studying?" pop-up is snoozed until this time, for every device and app
 * @property {{ at: number, mins: number }[]} goalHistory  the daily goal in force from each time on, oldest first
 * @property {number | null} importedAt    when tidal.json was brought into this account, or null
 * @property {number | null} journeySeenAt when the account last saw its island journey, or null
 */

// The apps whose notebooks or decks go with the subjects (links, removing and ignored in State). Blank has none: it reads the subjects.
const LINK_APPS = ['notes', 'flashcards']
// The apps that run the timer through /internal/timer. A timer one of them started pauses when idle (canIdlePause).
const TIMER_APPS = ['notes', 'flashcards', 'blank']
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
const AUTO_PAUSE_STEPS = [0, 5, 10, 15, 20, 30, 45, 60]
const PROMPT_AFTER_STEPS = [1, 2, 3, 5, 10]
const PROMPT_SNOOZE_MS = 30 * 60_000
// How many hours of a timer count past its checked point (see idleTimer) before the page asks whether you're still studying.
const LONG_SESSION_STEPS = [1, 2, 3, 4]
const LONG_SESSION_DEFAULT = 3
// Activity moves the checked point only once it has moved this far, so a stream of activity pings saves about once a minute.
const CHECK_SAVE_MS = 60_000

/* ---------- State ---------- */

const idleTimer = () => ({
  active: false, paused: false, subjectId: null, startedAt: null, runningSince: null, accumulated: 0,
  source: null, detail: null,
  // When someone last typed, clicked or scrolled in Tidal, Notes or GetFlashed, or in a Blank sitting on this subject; `idle` marks a pause made for them.
  lastActivity: null, idle: false,
  // The checked point: how much of the timer's time (ms, as elapsedMs counts it) the person has shown they were there for, by
  // activity or by answering "Still studying?". Time counts towards islands up to this plus the check interval.
  checkedMs: 0,
})

/**
 * The check interval in hours from `settings`: its longSessionHours when that is one of the steps, else what an older saved
 * value now means (Off, 0, is 3 hours; 6 hours is 4), else the default. A stored state is used as it was saved, so this is
 * read through here rather than trusted.
 */
function longSessionHoursOf(settings) {
  const hours = settings?.longSessionHours
  if (LONG_SESSION_STEPS.includes(hours)) return hours
  return hours === 6 ? 4 : LONG_SESSION_DEFAULT
}
const checkEveryMs = (s) => longSessionHoursOf(s.settings) * 3_600_000

/**
 * The state of a new account: nothing studied yet, the timer idle and the settings as they start. The daily goal's history
 * begins with the starting goal at `now`.
 * @returns {State}
 */
export function emptyState(now) {
  // A new account follows the device (light or dark) until the person picks one.
  const settings = { dailyGoalMins: 120, appearance: 'auto', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: LONG_SESSION_DEFAULT }
  return {
    rev: 0,
    subjects: [],
    exams: [],
    links: { notes: {}, flashcards: {} },
    removing: { notes: [], flashcards: [] },
    ignored: { notes: [], flashcards: [] },
    sessions: [],
    timer: idleTimer(),
    settings,
    // "Are you studying?" pop-up: snoozed until this time (ms), for every device and app.
    promptSnoozedUntil: 0,
    // The daily goal in force from each time on, oldest first; a change of goal adds a row (see updateSettings).
    goalHistory: [{ at: now, mins: settings.dailyGoalMins }],
    // When tidal.json was brought into this account (ms), or null for an account that started empty.
    importedAt: null,
    // When the account last saw its island journey (ms), or null; the page plays what changed since then.
    journeySeenAt: null,
  }
}

/**
 * Saved study data (from tidal.json, or an account's stored state) as a State: whatever an older file lacks gets today's
 * default. Data from before the goal was recorded starts its history at `now` with the goal it has. A running timer gets
 * a fresh start on the idle clock, because a restart is not inactivity.
 * @returns {State}
 */
export function normaliseState(saved, now) {
  if (!saved) return emptyState(now)
  const base = emptyState(now)
  // Data saved before there was an appearance setting showed light, so it stays light; only a new account starts on auto.
  const s = { ...base, ...saved, settings: { ...base.settings, appearance: 'light', ...saved.settings } }
  // The check interval has no Off now it guards island time, and stops at 4 hours.
  s.settings.longSessionHours = longSessionHoursOf(s.settings)
  s.exams ??= []
  // Entries saved before coursework could be done load as not done.
  for (const exam of s.exams) exam.doneAt ??= null
  for (const app of LINK_APPS) {
    s.links[app] ??= {}
    s.removing[app] ??= []
    s.ignored[app] ??= []
  }
  s.timer = { ...idleTimer(), ...s.timer }
  // A restart is not inactivity: give a running session a fresh start on the idle clock.
  if (s.timer.active && !s.timer.paused) s.timer.lastActivity = now
  s.goalHistory = saved.goalHistory ?? [{ at: now, mins: s.settings.dailyGoalMins }]
  s.journeySeenAt ??= null
  return s
}

/* ---------- Subjects ---------- */

const cleanName = (name) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '')
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase()
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
const findSubject = (s, id) => s.subjects.find((subject) => subject.id === id)
const activeSubjects = (s) => s.subjects.filter((subject) => !subject.deletedAt)

function freeColor(s) {
  const used = new Set(activeSubjects(s).map((subject) => subject.color))
  return COLORS.find((c) => !used.has(c)) ?? COLORS[activeSubjects(s).length % COLORS.length]
}

// A subject with a name that is already clean (reconcile cleans the names it is given before it gets here).
function pushSubject(s, name, color, at) {
  const subject = { id: crypto.randomUUID(), name, color: isColor(color) ? color.toLowerCase() : freeColor(s), createdAt: at, updatedAt: at, deletedAt: null }
  s.subjects.push(subject)
  return subject
}

/**
 * A new subject, made at time `at`. The name is tidied as updateSubject tidies it (spaces gathered, cut to 80 characters) and
 * must not come out empty. A colour that is not #rrggbb is replaced by the first one in the palette that no subject uses.
 * @returns {object} the subject
 */
export function addSubject(s, name, color, at) {
  const clean = cleanName(name)
  if (!clean) fail(400, 'Give the subject a name.')
  return pushSubject(s, clean, color, at)
}

// The most subjects (not deleted) an account may have for Blank to add another (blankSubject).
const MAX_SUBJECTS = 200

/**
 * The subject Blank asks for by name (POST /internal/subjects/blank): the one not deleted whose name is the same, compared
 * as reconcile compares names, or else a new one made by addSubject in the palette's first free colour. Blank keeps no
 * notebooks or decks, so a subject it adds reaches Notes and GetFlashed as any new subject does: their next reconcile is
 * told to create its notebook and its deck. A new one is refused while the account has MAX_SUBJECTS subjects.
 * @returns {{ subject: object, made: boolean }}  `made` is whether the state changed
 */
export function blankSubject(s, name, now) {
  const clean = cleanName(name)
  if (!clean) fail(400, 'Give the subject a name.')
  const same = activeSubjects(s).find((subject) => sameName(subject.name, clean))
  if (same) return { subject: same, made: false }
  if (activeSubjects(s).length >= MAX_SUBJECTS) {
    fail(409, `This account already has ${MAX_SUBJECTS} subjects, the most it can have. Delete one in Tidal to add another.`)
  }
  return { subject: addSubject(s, clean, null, now), made: true }
}

/** Changes a subject's name and/or colour, whichever `body` has. */
export function updateSubject(s, id, body, now) {
  const subject = findSubject(s, id)
  if (!subject || subject.deletedAt) fail(404, 'Subject not found.')
  const name = body.name === undefined ? subject.name : cleanName(body.name)
  if (!name) fail(400, 'Give the subject a name.')
  const color = isColor(body.color) ? body.color.toLowerCase() : subject.color
  Object.assign(subject, { name, color, updatedAt: now })
}

/** Deletes a subject (it stays in the list with deletedAt set, so the other apps hear of it). A timer running on it is stopped first. */
export function deleteSubject(s, id, now) {
  const subject = findSubject(s, id)
  if (!subject || subject.deletedAt) fail(404, 'Subject not found.')
  if (s.timer.active && s.timer.subjectId === subject.id) timerAction(s, 'stop', null, {}, now)
  subject.deletedAt = subject.updatedAt = now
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
 *
 * @returns {{ actions: { create: object[], update: object[], remove: object[] }, changed: boolean }}  `changed` is whether the state needs saving
 */
export function reconcile(s, app, body, now) {
  const links = s.links[app]
  const ignored = new Set(s.ignored[app])
  const items = (Array.isArray(body.items) ? body.items : []).filter((i) => i && typeof i.id === 'string' && i.id)
  const present = new Map(items.map((i) => [i.id, i]))
  const gone = new Set((Array.isArray(body.deleted) ? body.deleted : []).filter((id) => typeof id === 'string'))
  const subjectOf = new Map(Object.entries(links).map(([subjectId, itemId]) => [itemId, subjectId]))
  const unlink = (itemId) => {
    const subjectId = subjectOf.get(itemId)
    if (subjectId) delete links[subjectId]
    subjectOf.delete(itemId)
  }
  const before = JSON.stringify([s.subjects, links, s.removing[app], s.ignored[app]])

  for (const itemId of s.removing[app]) {
    if (present.has(itemId)) ignored.add(itemId)
    unlink(itemId)
  }
  const removing = []

  for (const itemId of gone) {
    const subject = findSubject(s, subjectOf.get(itemId))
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
    const subject = findSubject(s, subjectOf.get(item.id))
    if (subject) {
      if (subject.deletedAt || !name || updatedAt <= subject.updatedAt) continue
      const color = isColor(item.color) ? item.color.toLowerCase() : subject.color
      if (name !== subject.name || color !== subject.color) Object.assign(subject, { name, color, updatedAt })
      continue
    }
    if (item.topLevel === false || !name) continue
    const match = activeSubjects(s).find((candidate) => !links[candidate.id] && sameName(candidate.name, name))
    const target = match ?? pushSubject(s, name, item.color, updatedAt || now)
    links[target.id] = item.id
    subjectOf.set(item.id, target.id)
  }

  const actions = { create: [], update: [], remove: [] }
  for (const subject of s.subjects) {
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

  s.removing[app] = removing
  s.ignored[app] = [...ignored]
  const changed = before !== JSON.stringify([s.subjects, links, s.removing[app], s.ignored[app]])
  return { actions, changed }
}

/* ---------- Exams and coursework ---------- */

const validTime = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0
const examIdOk = (id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id)
const liveSubject = (s, id) => {
  const subject = typeof id === 'string' ? findSubject(s, id) : null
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
 * Too-long text is refused, never cut. Coursework has no place or length. Only coursework can be done: `body.done` stamps
 * `now` as doneAt (an existing time stays) or clears it, and an exam always has none.
 */
function validateExam(s, body, existing, now) {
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
  let doneAt = existing?.doneAt ?? null
  if (body.done !== undefined) {
    if (typeof body.done !== 'boolean') fail(400, 'Done must be true or false.')
    if (body.done && kind !== 'coursework') fail(400, 'Only coursework can be marked done.')
    doneAt = body.done ? (doneAt ?? now) : null
  }
  if (kind !== 'coursework') doneAt = null
  // An existing subject that has since been deleted is simply dropped.
  let subjectId = body.subjectId === undefined ? (liveSubject(s, existing?.subjectId)?.id ?? null) : body.subjectId
  if (subjectId !== null && !liveSubject(s, subjectId)) fail(400, 'Unknown subject.')
  return { kind, name, subjectId, at, location, notes, durationMin, doneAt }
}

const liveExam = (s, id) => s.exams.find((e) => e.id === id && !e.deletedAt)

/** Adds an exam or a piece of coursework (never done: a `done` in the body is ignored); every field is checked first, so a refusal adds nothing. */
export function createExam(s, body, now) {
  s.exams.push({ id: crypto.randomUUID(), ...validateExam(s, { ...body, done: undefined }, null, now), createdAt: now, updatedAt: now, deletedAt: null })
}

/** Changes the fields `body` has, keeping the rest. */
export function updateExam(s, id, body, now) {
  const exam = liveExam(s, id)
  if (!exam) fail(404, 'Exam not found.')
  const fields = validateExam(s, body, exam, now)
  // Always moves forward, so a sync never mistakes a newer edit for an older one.
  Object.assign(exam, fields, { updatedAt: Math.max(now, exam.updatedAt + 1) })
}

/** Deletes an exam: it stays in the list with deletedAt set, so GetFlashed hears of it. */
export function deleteExam(s, id, now) {
  const exam = liveExam(s, id)
  if (!exam) fail(404, 'Exam not found.')
  exam.deletedAt = exam.updatedAt = Math.max(now, exam.updatedAt + 1)
}

/** An exam as GetFlashed holds it: the subject is that app's deck id. */
function examForApp(s, entry) {
  const { id, kind, name, at, location, notes, durationMin, createdAt, updatedAt } = entry
  const doneAt = entry.doneAt ?? null // an entry saved before coursework could be done has none
  const subject = liveSubject(s, entry.subjectId)
  return { id, kind, name, subjectItemId: (subject && s.links.flashcards[subject.id]) || null, at, location, notes, durationMin, doneAt, createdAt, updatedAt }
}

/**
 * An item from GetFlashed as an exam, or null when it can't be one (one bad row must not stop the sync).
 * An item without a doneAt key says nothing about it, so the result leaves doneAt out and Tidal's stays (unless the
 * item is an exam, which is never done); one with the key says null or the time, and anything else is a bad row.
 */
function examFromApp(s, item) {
  if (!validTime(item.updatedAt)) return null
  if ('doneAt' in item && item.doneAt !== null && !validTime(item.doneAt)) return null
  try {
    const subject = subjectForItem(s, 'flashcards', item.subjectItemId)
    // `done` is a request from Tidal's page, not a field of the app's item.
    const fields = validateExam(s, { ...item, done: undefined, subjectId: subject?.id ?? null }, null, null)
    if ('doneAt' in item) fields.doneAt = fields.kind === 'coursework' ? item.doneAt : null
    else if (fields.kind === 'coursework') delete fields.doneAt
    return { ...fields, updatedAt: item.updatedAt, createdAt: validTime(item.createdAt) ? item.createdAt : item.updatedAt }
  } catch (err) {
    if (err.status === 400) return null
    throw err
  }
}

/**
 * Bring GetFlashed's exams in step with the master list, and say what it must change.
 *
 * body.items:   its current exams: { id, kind, name, subjectItemId, at, location, notes, durationMin, doneAt?, createdAt, updatedAt }
 * body.deleted: exams it has deleted itself: { id, at }
 *
 * Per exam the newest updatedAt wins; a tie keeps Tidal's copy and says nothing, so once
 * both sides hold the same updatedAt, further rounds change nothing. The one exception is a
 * tie whose item carries a doneAt that differs from Tidal's: an app that took Tidal's stamp
 * without the tick (one from before coursework could be done) gets Tidal's copy back as an
 * update, which it takes at the equal stamp, and the next round is quiet. Deleted exams stay
 * as tombstones (for 90 days) so a sync can't bring them back. An exam that is newer than
 * the app's deletion of it is kept and sent back as a create.
 *
 * @returns {{ actions: { create: object[], update: object[], remove: string[] }, changed: boolean }}  `changed` is whether the state needs saving
 */
export function reconcileExams(s, body, now) {
  const before = JSON.stringify(s.exams)
  s.exams = s.exams.filter((e) => !e.deletedAt || e.deletedAt > now - TOMBSTONE_KEEP_MS)
  const byId = new Map(s.exams.map((e) => [e.id, e]))
  const actions = { create: [], update: [], remove: [] }

  for (const gone of Array.isArray(body.deleted) ? body.deleted : []) {
    if (!gone || !examIdOk(gone.id) || !validTime(gone.at)) continue
    const entry = byId.get(gone.id)
    const deletedAt = Math.min(gone.at, now)
    if (!entry) {
      // Never seen here: remember the deletion so the id can't be adopted later.
      const tomb = { id: gone.id, kind: 'exam', name: '', subjectId: null, at: deletedAt, location: '', notes: '', durationMin: null, doneAt: null, createdAt: deletedAt, updatedAt: deletedAt, deletedAt }
      s.exams.push(tomb)
      byId.set(tomb.id, tomb)
    } else if (!entry.deletedAt && gone.at >= entry.updatedAt) {
      Object.assign(entry, { deletedAt, updatedAt: deletedAt })
    }
  }

  const seen = new Set() // every id the app still holds, so a bad row is never offered back as a create
  for (const item of Array.isArray(body.items) ? body.items : []) {
    if (!item || typeof item !== 'object' || !examIdOk(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    const incoming = examFromApp(s, item)
    if (!incoming) continue
    const { createdAt, ...fields } = incoming
    const entry = byId.get(item.id)
    if (!entry) {
      const adopted = { id: item.id, doneAt: null, ...incoming, deletedAt: null }
      s.exams.push(adopted)
      byId.set(adopted.id, adopted)
    } else if (entry.deletedAt) {
      if (incoming.updatedAt > entry.deletedAt) Object.assign(entry, fields, { deletedAt: null })
      else actions.remove.push(item.id)
    } else if (incoming.updatedAt > entry.updatedAt) {
      Object.assign(entry, fields)
    } else if (incoming.updatedAt < entry.updatedAt) {
      actions.update.push(examForApp(s, entry))
    } else if ('doneAt' in item && (incoming.doneAt ?? null) !== (entry.doneAt ?? null)) {
      // Same stamp, different tick: the app missed it, so Tidal's copy settles it.
      actions.update.push(examForApp(s, entry))
    }
  }

  for (const entry of s.exams) {
    if (!entry.deletedAt && !seen.has(entry.id)) actions.create.push(examForApp(s, entry))
  }
  return { actions, changed: before !== JSON.stringify(s.exams) }
}

/* ---------- Timer & sessions ---------- */

function elapsedMs(t, now) {
  if (!t.active) return 0
  return t.accumulated + (t.paused ? 0 : now - t.runningSince)
}

/** Keeps `sessions` in end-time order (the other apps read the last 40), however it arrived. */
function insertSession(s, session) {
  s.sessions.splice(s.sessions.findLastIndex((other) => other.endTime <= session.endTime) + 1, 0, session)
}

const OVERLAP_MESSAGE = 'That overlaps a session you already have.'
/** How much of start..end lies inside the session's span, in ms. */
const overlapMs = (start, end, session) => Math.max(0, Math.min(end, session.endTime) - Math.max(start, session.startTime))

/**
 * Refuses a span of time that the session `editing` (null for a new one) can't take: one in the running timer's span, whose
 * pauses aren't known until it is stopped, or one over time already recorded. A hand entry takes a clear stretch, though
 * it may sit in a timed session's pauses, shared between everything added there. A changed timed session has no pauses
 * of its own any more, so nothing may overlap it.
 */
function checkSpan(s, startTime, endTime, now, editing, stopFirst) {
  const t = s.timer
  if (t.active && endTime > t.startedAt) fail(409, stopFirst)
  const hand = editing === null || editing.source === 'manual'
  for (const session of s.sessions) {
    if (session === editing) continue
    const overlap = overlapMs(startTime, endTime, session)
    if (!overlap) continue
    if (!hand || session.source === 'manual') fail(409, OVERLAP_MESSAGE)
    const gap = Math.max(0, session.endTime - session.startTime - session.duration * 1000)
    const used = s.sessions.filter((m) => m.source === 'manual' && m !== editing).reduce((sum, m) => sum + overlapMs(m.startTime, m.endTime, session), 0)
    if (overlap + used > gap) fail(409, OVERLAP_MESSAGE)
  }
}

// The checks a new or changed session's subject, start and length go through, with the words the page shows.
function checkSubject(s, subjectId) {
  const subject = findSubject(s, subjectId)
  if (!subject || subject.deletedAt) fail(400, 'Pick a subject first.')
}
function checkStart(startTime) {
  if (typeof startTime !== 'number' || !Number.isFinite(startTime) || startTime <= 0) fail(400, 'Give it a start time.')
}
function checkLength(durationMins) {
  if (!Number.isInteger(durationMins) || durationMins < 1 || durationMins > MAX_MANUAL_MINS) {
    fail(400, 'The length must be a whole number of minutes from 1 to 1440.')
  }
}
function checkEnd(endTime, now) {
  if (endTime > now + CLOCK_SLACK_MS) fail(400, 'That session ends in the future.')
}

/** A session added by hand for revision that wasn't timed. Refuses anything that overlaps time already recorded. */
export function addManualSession(s, { subjectId, startTime, durationMins }, now) {
  checkSubject(s, subjectId)
  checkStart(startTime)
  checkLength(durationMins)
  const endTime = startTime + durationMins * 60_000
  checkEnd(endTime, now)
  checkSpan(s, startTime, endTime, now, null, 'Stop the timer first, then add this session.')
  insertSession(s, { id: crypto.randomUUID(), subjectId, startTime, endTime, duration: durationMins * 60, source: 'manual', detail: null })
}

/**
 * Changes any session's subject, start and/or length, whichever `body` has, checked as addManualSession checks a new one.
 * A new start or length makes the session span exactly its length from its start, with no pauses (a length not given stays
 * as it was, to the second); a new subject alone leaves its times as they were. Where it was timed (source, detail) stays.
 * A session that wasn't added by hand keeps its length from before its first change of times as originalDuration.
 */
export function updateSession(s, id, body, now) {
  const session = s.sessions.find((other) => other.id === id)
  if (!session) fail(404, 'Session not found.')
  const subjectId = body.subjectId === undefined ? session.subjectId : body.subjectId
  if (body.subjectId !== undefined) checkSubject(s, subjectId)
  const changing = { subjectId }
  if (body.startTime !== undefined || body.durationMins !== undefined) {
    const startTime = body.startTime === undefined ? session.startTime : body.startTime
    checkStart(startTime)
    if (body.durationMins !== undefined) checkLength(body.durationMins)
    const duration = body.durationMins === undefined ? session.duration : body.durationMins * 60
    const endTime = startTime + duration * 1000
    checkEnd(endTime, now)
    checkSpan(s, startTime, endTime, now, session, 'Stop the timer first, then change this session.')
    // A timed session can be under a minute long, so its end alone doesn't keep its start out of the future.
    if (startTime > now) fail(400, 'That session ends in the future.')
    Object.assign(changing, { startTime, endTime, duration })
    if (session.source !== 'manual' && session.originalDuration === undefined) session.originalDuration = session.duration
  }
  Object.assign(session, changing)
  s.sessions = s.sessions.filter((other) => other !== session)
  insertSession(s, session)
}

/** Deletes one session, timed or added by hand. */
export function deleteSession(s, id) {
  const session = s.sessions.find((other) => other.id === id)
  if (!session) fail(404, 'Session not found.')
  s.sessions = s.sessions.filter((other) => other !== session)
}

/** Deletes every session. */
export function clearSessions(s) {
  s.sessions = []
}

/**
 * Starts, pauses, resumes or stops the timer, or confirms it (the answer to "Still studying?": the checked point moves up to
 * now). Pausing and resuming keep the checked point. Stopping saves the session with countedMax, the time it counted up to:
 * its checked point plus the check interval, and never more than its length.
 * `source` is the app that started the session ('notes', 'flashcards', 'blank'; null for Tidal), `detail` what was open there.
 */
export function timerAction(s, action, subjectId, { source = null, detail = null } = {}, now) {
  // A missing time (as when the options are left out and the time takes their place) would start a session at no time at
  // all, or end one with a length of NaN, so it is refused before anything changes.
  if (!Number.isFinite(now)) throw new TypeError(`Expected a time in milliseconds, but got ${String(now)}.`)
  const t = s.timer
  if (action === 'start') {
    if (t.active) fail(409, 'A session is already running.')
    const subject = findSubject(s, subjectId)
    if (!subject || subject.deletedAt) fail(400, 'Pick a subject first.')
    s.timer = { ...idleTimer(), active: true, subjectId, startedAt: now, runningSince: now, source, detail, lastActivity: now }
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
      // The interval in force at the stop, whatever it was while the timer ran.
      const countedMax = Math.round(Math.min(elapsed, (t.checkedMs ?? 0) + checkEveryMs(s)) / 1000)
      insertSession(s, {
        id: crypto.randomUUID(), subjectId: t.subjectId, startTime: t.startedAt, endTime: now, duration: Math.round(elapsed / 1000),
        source: t.source ?? null, detail: t.detail ?? null, countedMax,
      })
    }
    s.timer = idleTimer()
  } else if (action === 'confirm') {
    if (!t.active) return
    t.checkedMs = Math.max(t.checkedMs ?? 0, elapsedMs(t, now))
  } else {
    fail(400, 'Unknown timer action.')
  }
}

/**
 * The state as the page is sent it after every change: the lists, the timer as it stands at `now` (with its checked point and
 * the check interval, both in ms, so the page can tell how much of it counts), the settings, and the
 * island journey (journey.mjs), worked out with `journeyOptions` ({ countsManual, timeZone }; hand-added sessions don't count
 * unless countsManual is true). The timer carries `startedAt`, the start time the session it becomes will have (null when it
 * is not running), so the page can count its seconds on the day they began.
 */
export function publicState(s, now, journeyOptions = {}) {
  const t = s.timer
  return {
    rev: s.rev,
    subjects: s.subjects.map(({ id, name, color, createdAt, updatedAt, deletedAt }) => ({ id, name, color, createdAt, updatedAt, deletedAt })),
    // Entries saved before coursework could be done have no doneAt: they read as not done.
    exams: s.exams.filter((e) => !e.deletedAt).map((e) => ({ ...e, doneAt: e.doneAt ?? null })),
    sessions: s.sessions,
    timer: {
      active: t.active, paused: t.paused, subjectId: t.subjectId, startedAt: t.active ? (t.startedAt ?? null) : null,
      elapsedMs: elapsedMs(t, now), source: t.source ?? null, detail: t.detail ?? null, idle: Boolean(t.idle),
      checkedMs: t.active ? (t.checkedMs ?? 0) : 0, checkEveryMs: checkEveryMs(s),
    },
    // An older saved interval (Off, or 6 hours) is shown as what it now means.
    settings: { ...s.settings, longSessionHours: longSessionHoursOf(s.settings) },
    journey: journeyOf(s, { countsManual: false, ...journeyOptions, now }),
  }
}

/* ---------- Pausing when idle ---------- */

/*
 * A session started in Notes, GetFlashed or Blank pauses once nobody has typed, clicked or
 * scrolled in Tidal, Notes or GetFlashed, or in a Blank sitting on that subject (Blank passes
 * activity on only for the subject it is timing), for settings.autoPauseMins. It pauses as of
 * the last activity, so the idle minutes aren't counted, and carries on by itself at the next
 * activity. Sessions started in Tidal never pause on their own (study away from the screen).
 */

/**
 * Someone just did something in one of the apps: the idle clock starts again, an idle pause ends, and a running timer's
 * checked point moves up to now while the timer is still counting (elapsed no further than the checked point plus the
 * interval). Past that, only an answer to "Still studying?" (confirm) moves it, so coming back to a forgotten timer doesn't
 * count the hours it sat. A timer paused by hand keeps its checked point, so a break spent in the apps adds nothing to it.
 * Returns true when the state needs saving: when it ended an idle pause, or moved the checked point a minute or more. A
 * smaller move is left until it adds up to a minute, so the checked point in memory is always the saved one.
 */
export function noteActivity(s, now) {
  const t = s.timer
  if (!t.active) return false
  t.lastActivity = now
  let woke = false
  if (t.paused && t.idle) {
    Object.assign(t, { paused: false, idle: false, runningSince: now })
    woke = true
  }
  if (t.paused) return false
  const checked = t.checkedMs ?? 0
  const elapsed = elapsedMs(t, now)
  if (elapsed > checked + checkEveryMs(s)) return woke
  if (!woke && elapsed - checked < CHECK_SAVE_MS) return false
  t.checkedMs = Math.max(checked, elapsed)
  return true
}

/**
 * Whether the state has a timer that pauseIfIdle could pause: one that is running, was started from Notes, GetFlashed or Blank,
 * and has pausing when idle switched on. Anything else is skipped, and so is a state that has no timer or no settings, which
 * is not an error here: a state is used as it was saved.
 */
export function canIdlePause(s) {
  const t = s?.timer
  return Boolean(t?.active && !t.paused && s.settings?.autoPauseMins && TIMER_APPS.includes(t.source))
}

/** Pauses the timer if it has been idle for long enough. Returns true when it did, so the state needs saving. */
export function pauseIfIdle(s, now) {
  if (!canIdlePause(s)) return false
  const t = s.timer
  const last = Math.max(t.lastActivity ?? 0, t.runningSince)
  if (now - last < s.settings.autoPauseMins * 60_000) return false
  t.accumulated += Math.max(0, last - t.runningSince)
  Object.assign(t, { paused: true, idle: true, runningSince: null })
  return true
}

/* ---------- Timer for Notes, GetFlashed and Blank, and what Blank reads ---------- */

// Cut by code points, so that an emoji at the cut is kept whole or left out and never half of a surrogate pair.
const cleanDetail = (d) => (typeof d === 'string' ? [...d.replace(/\s+/g, ' ').trim()].slice(0, 120).join('') || null : null)

function subjectForItem(s, app, itemId) {
  for (const [subjectId, linked] of Object.entries(s.links[app] ?? {})) {
    if (linked === itemId) {
      const subject = findSubject(s, subjectId)
      if (subject && !subject.deletedAt) return subject
    }
  }
  return null
}

/**
 * The timer as another app sees it: Notes' and GetFlashed's subjects carry that app's own ids (notebook or deck). Blank has
 * none, so its subjects are only { id, name, color }, and it is told nothing of the others' links.
 * `publicUrl` and `flashcardsUrl` are the addresses of Tidal and of GetFlashed, empty when not set; `apps` is config.apps, for
 * Blank's address (Notes' blankUrl).
 */
export function appTimerState(s, app, { publicUrl, flashcardsUrl, apps }, now) {
  const t = s.timer
  const hasItems = LINK_APPS.includes(app)
  const itemOf = (subjectId) => s.links[app]?.[subjectId] ?? null
  // A subject as the app sees it.
  const listed = (each) => ({ id: each.id, name: each.name, color: each.color, ...(hasItems && { itemId: itemOf(each.id) }) })
  const subject = t.active ? findSubject(s, t.subjectId) : null
  const named = (subjectId) => {
    const found = findSubject(s, subjectId)
    return { name: found?.name ?? 'Deleted subject', color: found?.color ?? '#8e8e93' }
  }
  return {
    timer: {
      active: t.active,
      paused: t.paused,
      idle: Boolean(t.idle),
      elapsedMs: elapsedMs(t, now),
      source: t.source ?? null,
      detail: t.detail ?? null,
      subject: subject ? listed(subject) : null,
    },
    goalSecs: s.settings.dailyGoalMins * 60,
    prompt: { enabled: s.settings.promptEnabled, afterMins: s.settings.promptAfterMins, snoozedUntil: s.promptSnoozedUntil },
    // Notes shows a Flashcards row per subject, so it also needs the deck behind each one.
    subjects: activeSubjects(s).map((each) => ({
      ...listed(each),
      ...(app === 'notes' && { deckId: s.links.flashcards?.[each.id] ?? null }),
    })),
    // As they always were: what Tidal keeps about a session's length (changed by hand, or counted) is its own.
    sessions: s.sessions.slice(-40).map(({ originalDuration, countedMax, ...session }) => ({ ...session, ...named(session.subjectId) })),
    url: publicUrl || null,
    ...(app === 'notes' && { flashcardsUrl: flashcardsUrl || null }),
    // Notes offers "Test me on this" only when Blank is set up here (its address and its key), so the field is there only then.
    ...(app === 'notes' && apps?.blank?.url && apps.blank.key && { blankUrl: apps.blank.url }),
  }
}

/**
 * Starting from another app picks the subject. Notes and GetFlashed name it by the notebook or deck linked to it (`itemId`);
 * Blank has none, so it names it by Tidal's own id (`subjectId`), which must be one of this account's subjects that is not
 * deleted. Anything else is refused, and nothing changes. The same subject carries on (resuming if paused); a different one
 * ends the running session first, so switching subjects never loses time.
 */
export function appTimerAction(s, app, body, now) {
  const t = s.timer
  const action = body.action
  if (action === 'start') {
    const subject = LINK_APPS.includes(app) ? subjectForItem(s, app, body.itemId) : liveSubject(s, body.subjectId)
    if (!subject) fail(404, 'That isn’t a subject in Tidal yet. Try again in a few seconds.')
    if (t.active && t.subjectId === subject.id) {
      if (t.paused) timerAction(s, 'resume', null, {}, now)
      return
    }
    if (t.active) timerAction(s, 'stop', null, {}, now)
    timerAction(s, 'start', subject.id, { source: app, detail: cleanDetail(body.detail) }, now)
  } else if (['pause', 'resume', 'stop'].includes(action)) {
    timerAction(s, action, null, {}, now)
  } else if (action === 'snooze') {
    // Only the pop-up's answer: the timer and its idle clock stay as they are.
    s.promptSnoozedUntil = now + PROMPT_SNOOZE_MS
  } else {
    fail(400, 'Unknown timer action.')
  }
}

/**
 * What Blank reads of an account: its subjects and its exams and coursework, the ones that are not deleted or done. Blank has no
 * notebooks or decks, so a subject is only its Tidal id, name and colour, and an exam leaves out what only Tidal keeps (when it
 * was made and last changed). An exam on a subject that has since been deleted is on none, as the page shows it. `at` is as Tidal
 * stores it, in milliseconds since 1970.
 */
export function blankStudy(s) {
  return {
    subjects: activeSubjects(s).map(({ id, name, color }) => ({ id, name, color })),
    // Coursework marked done is left out, so Blank stops pointing at it (an entry without doneAt is not done).
    exams: s.exams.filter((e) => !e.deletedAt && !e.doneAt).map(({ id, kind, name, subjectId, at, location, notes, durationMin }) => ({
      id, kind, name, subjectId: liveSubject(s, subjectId)?.id ?? null, at, location, notes, durationMin,
    })),
  }
}

/* ---------- Blank's notes and cards, passed through Tidal ---------- */

// Blank's own limits on a card and on how many it sends at once.
const CARDS_AT_ONCE = 50
const FRONT_MAX = 1000
const BACK_MAX = 4000

/**
 * Which subject each Notes notebook goes with: links.notes the other way round, notebook id to subject id. A link to a subject
 * that has been deleted is left out (until the next reconcile drops it), so its notebook is on no subject.
 * @returns {Map<string, string>}
 */
export function noteSubjects(s) {
  const subjectOf = new Map()
  for (const [subjectId, notebookId] of Object.entries(s.links.notes ?? {})) {
    if (typeof notebookId === 'string' && liveSubject(s, subjectId)) subjectOf.set(notebookId, subjectId)
  }
  return subjectOf
}

// A card's side: text, trimmed, not empty and not over `max` characters, as Blank checks it.
function cardSide(value, max) {
  if (typeof value !== 'string') fail(400, 'A card could not be read.')
  const text = value.trim()
  if (!text || text.length > max) fail(400, 'A card is empty or too long.')
  return text
}

/**
 * What Tidal sends GetFlashed for Blank's POST /internal/cards { subjectId, cards: [{ front, back }] }: the deck linked to the
 * subject and the cards, each side trimmed. 1 to 50 cards, a front up to 1000 characters and a back up to 4000. The subject must
 * be one of the account's that is not deleted; one with no deck yet is 409 no_deck. Nothing changes.
 * @returns {{ deckId: string, cards: { front: string, back: string }[] }}
 */
export function cardsForDeck(s, body) {
  const given = body?.cards
  if (!Array.isArray(given) || !given.length) fail(400, 'There are no cards to send.')
  if (given.length > CARDS_AT_ONCE) fail(400, `Up to ${CARDS_AT_ONCE} cards can be sent at once.`)
  const cards = given.map((card) => {
    if (!card || typeof card !== 'object' || Array.isArray(card)) fail(400, 'A card could not be read.')
    return { front: cardSide(card.front, FRONT_MAX), back: cardSide(card.back, BACK_MAX) }
  })
  const subject = liveSubject(s, body.subjectId)
  if (!subject) fail(404, 'Subject not found.')
  const deckId = s.links.flashcards?.[subject.id]
  if (typeof deckId !== 'string' || !deckId) fail(409, 'This subject has no GetFlashed deck yet.', { code: 'no_deck' })
  return { deckId, cards }
}

/* ---------- Settings ---------- */

/** Changes the settings `body` has. A new daily goal is also added to the goal history, as of `now`. */
export function updateSettings(s, body, now) {
  const mins = Number(body.dailyGoalMins)
  if (body.dailyGoalMins !== undefined) {
    if (!Number.isInteger(mins) || mins < 15 || mins > 720) fail(400, 'The goal must be between 15 minutes and 12 hours.')
    if (mins !== s.settings.dailyGoalMins) s.goalHistory.push({ at: now, mins })
    s.settings.dailyGoalMins = mins
  }
  if (body.appearance !== undefined) {
    if (!['light', 'dark', 'auto'].includes(body.appearance)) fail(400, 'Unknown appearance.')
    s.settings.appearance = body.appearance
  }
  if (body.autoPauseMins !== undefined) {
    if (!AUTO_PAUSE_STEPS.includes(body.autoPauseMins)) fail(400, 'Pick one of the auto-pause times.')
    s.settings.autoPauseMins = body.autoPauseMins
  }
  if (body.promptEnabled !== undefined) {
    if (typeof body.promptEnabled !== 'boolean') fail(400, 'Turn the study question on or off.')
    s.settings.promptEnabled = body.promptEnabled
  }
  if (body.promptAfterMins !== undefined) {
    if (!PROMPT_AFTER_STEPS.includes(body.promptAfterMins)) fail(400, 'Pick one of the study question times.')
    s.settings.promptAfterMins = body.promptAfterMins
  }
  if (body.longSessionHours !== undefined) {
    if (!LONG_SESSION_STEPS.includes(body.longSessionHours)) fail(400, 'Pick one of the long session times.')
    s.settings.longSessionHours = body.longSessionHours
  }
}
