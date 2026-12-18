import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { APP_NAMES } from '../server/config.mjs'
import {
  emptyState, normaliseState, addSubject, updateSubject, deleteSubject, reconcile, reconcileExams, createExam, updateExam, deleteExam,
  addManualSession, updateSession, deleteSession, timerAction, noteActivity, canIdlePause, pauseIfIdle, appTimerState, appTimerAction, blankStudy, blankSubject, updateSettings, publicState,
} from '../server/study.mjs'

test('start then stop records the elapsed time', () => {
  const s = emptyState(0); const subject = addSubject(s, 'Maths', null, 0)
  timerAction(s, 'start', subject.id, {}, 1000); timerAction(s, 'stop', null, {}, 61000)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 60); assert.equal(s.sessions[0].source, null)
})
test('a session under 10 seconds is not kept', () => {
  const s = emptyState(0); const subject = addSubject(s, 'Maths', null, 0)
  timerAction(s, 'start', subject.id, {}, 0); timerAction(s, 'stop', null, {}, 9000)
  assert.equal(s.sessions.length, 0)
})
test('a goal change is recorded with its time', () => {
  const s = emptyState(0); updateSettings(s, { dailyGoalMins: 90 }, 5)
  assert.deepEqual(s.goalHistory.at(-1), { at: 5, mins: 90 })
  assert.throws(() => updateSettings(s, { dailyGoalMins: 10 }, 6), (e) => e.status === 400)
})
test('normaliseState keeps a running timer and adds goalHistory', () => {
  const s = normaliseState({ timer: { active: true, paused: false, subjectId: 'x', startedAt: 1, runningSince: 1, accumulated: 0 } }, 50)
  assert.equal(s.timer.active, true); assert.equal(s.timer.lastActivity, 50); assert.deepEqual(s.goalHistory, [{ at: 50, mins: 120 }])
})

/* ---------- Helpers ---------- */

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR
const NOW = 1_700_000_000_000   // a clock reading to work from (14 November 2023)
// What a refused request looks like: an HttpError with the status and the words the person sees.
const refuse = (status, message) => ({ name: 'HttpError', status, message })
const noActions = () => ({ create: [], update: [], remove: [] })
const LENGTH = 'The length must be a whole number of minutes from 1 to 1440.'
const SUBJECT_FIRST = 'Pick a subject first.'
// What refusing a time that is missing or not a number looks like (any other TypeError is not it).
const BAD_TIME = { name: 'TypeError', message: /^Expected a time in milliseconds, but got / }

// A new state with one subject in it, made at time 0.
function withSubject(name = 'Maths') {
  const s = emptyState(0)
  return { s, subject: addSubject(s, name, null, 0) }
}
const liveNames = (s) => s.subjects.filter((x) => !x.deletedAt).map((x) => x.name)
// A session added by hand for `mins` minutes from `start`.
const hand = (s, subject, start, mins, now = NOW) => addManualSession(s, { subjectId: subject.id, startTime: start, durationMins: mins }, now)
// A started session from Notes, as the Notes app starts one.
const startFromNotes = (s, subject, at) => timerAction(s, 'start', subject.id, { source: 'notes', detail: 'Week 3' }, at)

/* ---------- State ---------- */

test('emptyState is the defaults of today, plus a goal history and the import time; a new account follows the device (appearance auto)', () => {
  const s = emptyState(7)
  assert.equal(s.rev, 0); assert.equal(s.promptSnoozedUntil, 0); assert.equal(s.importedAt, null)
  assert.deepEqual([s.subjects, s.exams, s.sessions], [[], [], []])
  assert.deepEqual(s.links, { notes: {}, flashcards: {} }); assert.deepEqual(s.removing, { notes: [], flashcards: [] }); assert.deepEqual(s.ignored, { notes: [], flashcards: [] })
  assert.deepEqual(s.settings, { dailyGoalMins: 120, appearance: 'auto', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 })
  assert.deepEqual(s.timer, { active: false, paused: false, subjectId: null, startedAt: null, runningSince: null, accumulated: 0, source: null, detail: null, lastActivity: null, idle: false, checkedMs: 0 })
  assert.deepEqual(s.goalHistory, [{ at: 7, mins: 120 }])
})

test('two empty states share nothing, so one account never sees what another changes', () => {
  const a = emptyState(0), b = emptyState(0)
  a.subjects.push({}); a.exams.push({}); a.sessions.push({}); a.links.notes.x = 'y'; a.removing.notes.push('z'); a.ignored.flashcards.push('w')
  a.settings.appearance = 'dark'; a.timer.active = true; a.goalHistory.push({ at: 1, mins: 1 })
  assert.deepEqual([b.subjects, b.exams, b.sessions], [[], [], []]); assert.deepEqual(b.links, { notes: {}, flashcards: {} })
  assert.deepEqual(b.removing, { notes: [], flashcards: [] }); assert.deepEqual(b.ignored, { notes: [], flashcards: [] })
  assert.equal(b.settings.appearance, 'auto'); assert.equal(b.timer.active, false); assert.equal(b.goalHistory.length, 1)
})

test('normaliseState fills in what an old data file lacks and keeps what it has, starting the goal history with the goal it had', () => {
  // A file from before the pop-up, the exams and the goal history.
  const s = normaliseState({ rev: 3, subjects: [{ id: 's1', name: 'Maths' }], settings: { dailyGoalMins: 90, appearance: 'dark', autoPauseMins: 15 } }, 50)
  assert.equal(s.rev, 3); assert.equal(s.subjects.length, 1)
  assert.deepEqual(s.settings, { dailyGoalMins: 90, appearance: 'dark', autoPauseMins: 15, promptEnabled: true, promptAfterMins: 2, longSessionHours: 3 })
  assert.deepEqual(s.exams, []); assert.equal(s.promptSnoozedUntil, 0); assert.deepEqual(s.sessions, []); assert.equal(s.importedAt, null)
  assert.deepEqual(s.links, { notes: {}, flashcards: {} })
  assert.deepEqual(s.goalHistory, [{ at: 50, mins: 90 }])
})

test('an existing account keeps its appearance, and one saved before there was a setting stays light, as the old page showed it', () => {
  for (const appearance of ['light', 'dark', 'auto']) {
    assert.equal(normaliseState({ rev: 1, subjects: [], settings: { dailyGoalMins: 60, appearance } }, 1).settings.appearance, appearance)
  }
  assert.equal(normaliseState({ rev: 1, subjects: [], settings: { dailyGoalMins: 60 } }, 1).settings.appearance, 'light')
  assert.equal(normaliseState({ rev: 1, subjects: [] }, 1).settings.appearance, 'light')
})

test('the long-session check starts at 3 hours for a new or imported account; a saved Off becomes 3 hours and 6 hours becomes 4', () => {
  assert.equal(emptyState(0).settings.longSessionHours, 3)
  assert.equal(normaliseState({ rev: 1, settings: { dailyGoalMins: 60 } }, 1).settings.longSessionHours, 3)
  for (const [saved, kept] of [[0, 3], [6, 4], [1, 1], [2, 2], [3, 3], [4, 4], [5, 3], ['3', 3], [null, 3]]) {
    assert.equal(normaliseState({ rev: 1, settings: { longSessionHours: saved } }, 1).settings.longSessionHours, kept, String(saved))
  }
})

test('normaliseState adds the apps that saved links, removals or ignored items lack, and keeps the rest of what it was given', () => {
  const s = normaliseState({ links: { notes: { s1: 'nb1' } }, removing: { flashcards: ['d1'] }, ignored: {}, exams: null, somethingElse: 5 }, 0)
  assert.deepEqual(s.links, { notes: { s1: 'nb1' }, flashcards: {} })
  assert.deepEqual(s.removing, { notes: [], flashcards: ['d1'] }); assert.deepEqual(s.ignored, { notes: [], flashcards: [] })
  assert.deepEqual(s.exams, []); assert.equal(s.somethingElse, 5)
})

test('normaliseState keeps a saved goal history and import time, leaves a pause as it was, and gives an old timer record the fields it lacks', () => {
  const history = [{ at: 1, mins: 60 }, { at: 9, mins: 90 }]
  const paused = { active: true, paused: true, idle: true, subjectId: 'x', source: 'notes', startedAt: 1, accumulated: 300_000, runningSince: null, lastActivity: 1234 }
  const s = normaliseState({ goalHistory: history, importedAt: 77, timer: paused }, 50)
  assert.deepEqual(s.goalHistory, history); assert.equal(s.importedAt, 77)
  assert.equal(s.timer.lastActivity, 1234, 'only a running timer gets a fresh start on the idle clock'); assert.equal(s.timer.idle, true)
  const running = normaliseState({ timer: { active: true, paused: false, subjectId: 'x', startedAt: 1, runningSince: 1, accumulated: 0 } }, 50).timer
  assert.equal(running.source, null); assert.equal(running.detail, null); assert.equal(running.idle, false); assert.equal(running.lastActivity, 50)
  assert.equal(normaliseState({ timer: { active: false } }, 50).timer.lastActivity, null)
})

test('normaliseState of nothing is an empty state', () => {
  for (const nothing of [null, undefined]) {
    const s = normaliseState(nothing, 9)
    assert.equal(s.rev, 0); assert.equal(s.timer.active, false); assert.deepEqual(s.goalHistory, [{ at: 9, mins: 120 }]); assert.equal(s.importedAt, null)
  }
})

/* ---------- Subjects ---------- */

test('addSubject makes a subject as of the time it is given, and returns it', () => {
  const s = emptyState(0)
  const subject = addSubject(s, '  Applied   Maths ', '#AABBCC', 42)
  assert.equal(s.subjects.length, 1); assert.equal(s.subjects[0], subject)
  assert.match(subject.id, /^[0-9a-f-]{36}$/)
  assert.equal(subject.name, 'Applied Maths'); assert.equal(subject.color, '#aabbcc')
  assert.equal(subject.createdAt, 42); assert.equal(subject.updatedAt, 42); assert.equal(subject.deletedAt, null)
  assert.equal(addSubject(s, 'x'.repeat(100), null, 43).name, 'x'.repeat(80))
})

test('addSubject refuses a name that comes out empty', () => {
  const s = emptyState(0)
  for (const name of ['', '   ', '\n\t', undefined, null, 5, {}]) assert.throws(() => addSubject(s, name, null, 1), refuse(400, 'Give the subject a name.'))
  assert.equal(s.subjects.length, 0)
})

test('a colour that is not #rrggbb is replaced by the first palette colour that no subject is using', () => {
  const s = emptyState(0)
  assert.equal(addSubject(s, 'A', '#AABBCC', 1).color, '#aabbcc')
  const [b, c, d] = [['B', 'red'], ['C', '#12345'], ['D', undefined]].map(([name, color]) => addSubject(s, name, color, 2))
  assert.deepEqual([b.color, c.color, d.color], ['#007aff', '#30b0c7', '#34c759'])
})

test('the palette starts again once every colour is in use, and a deleted subject gives its colour back', () => {
  const s = emptyState(0)
  const first = Array.from({ length: 12 }, (_, i) => addSubject(s, `S${i}`, null, 1))
  assert.equal(new Set(first.map((x) => x.color)).size, 12)
  assert.equal(addSubject(s, 'S12', null, 2).color, '#007aff'); assert.equal(addSubject(s, 'S13', null, 2).color, '#30b0c7')
  deleteSubject(s, first[2].id, 3)
  assert.equal(addSubject(s, 'S14', null, 4).color, first[2].color)
})

test("blankSubject gives back the subject not deleted with the same name, ignoring case and spaces, or makes one in the palette's first free colour", () => {
  const s = emptyState(0)
  const maths = addSubject(s, 'Maths', '#007aff', 1)
  const old = addSubject(s, 'Physics', null, 1)
  deleteSubject(s, old.id, 2)
  assert.deepEqual(blankSubject(s, '  mATHS ', 3), { subject: maths, made: false })
  assert.equal(s.subjects.length, 2, 'nothing new')
  const made = blankSubject(s, ' CSC2031   Security Programming ', 4)
  assert.equal(made.made, true)
  assert.deepEqual([made.subject.name, made.subject.color, made.subject.createdAt], ['CSC2031 Security Programming', '#30b0c7', 4])
  // A deleted subject is not the same one: a new subject is made with its name.
  const physics = blankSubject(s, 'physics', 5)
  assert.equal(physics.made, true); assert.notEqual(physics.subject.id, old.id)
})

test('blankSubject refuses a name that comes out empty, and a new subject once the account has 200, but still gives back one it has', () => {
  const s = emptyState(0)
  for (const name of ['', '   ', undefined, null, 5]) assert.throws(() => blankSubject(s, name, 1), refuse(400, 'Give the subject a name.'))
  for (let i = 0; i < 200; i++) addSubject(s, `S${i}`, null, 1)
  assert.throws(() => blankSubject(s, 'One more', 2), refuse(409, 'This account already has 200 subjects, the most it can have. Delete one in Tidal to add another.'))
  assert.equal(s.subjects.length, 200)
  assert.equal(blankSubject(s, 's7', 3).subject.name, 'S7')
  deleteSubject(s, s.subjects[0].id, 4)
  assert.equal(blankSubject(s, 'One more', 5).made, true)
})

test('updateSubject renames and recolours, keeps what is not given, and stamps the time', () => {
  const { s, subject } = withSubject()
  updateSubject(s, subject.id, { name: '  Pure   Maths ', color: '#FF0000' }, 9)
  assert.equal(subject.name, 'Pure Maths'); assert.equal(subject.color, '#ff0000'); assert.equal(subject.updatedAt, 9); assert.equal(subject.createdAt, 0)
  updateSubject(s, subject.id, { color: 'nonsense' }, 10)
  assert.equal(subject.name, 'Pure Maths'); assert.equal(subject.color, '#ff0000'); assert.equal(subject.updatedAt, 10)
})

test('updateSubject refuses an empty name, an unknown subject and a deleted one', () => {
  const { s, subject } = withSubject()
  for (const name of ['', '  ', 5, null]) assert.throws(() => updateSubject(s, subject.id, { name }, 1), refuse(400, 'Give the subject a name.'))
  assert.throws(() => updateSubject(s, 'nope', { name: 'x' }, 1), refuse(404, 'Subject not found.'))
  deleteSubject(s, subject.id, 2)
  assert.throws(() => updateSubject(s, subject.id, { name: 'x' }, 3), refuse(404, 'Subject not found.'))
  assert.equal(subject.name, 'Maths'); assert.equal(subject.updatedAt, 2)
})

test('deleteSubject marks a subject deleted as of the time, and keeps it in the list', () => {
  const { s, subject } = withSubject()
  deleteSubject(s, subject.id, 8)
  assert.equal(subject.deletedAt, 8); assert.equal(subject.updatedAt, 8); assert.equal(s.subjects.length, 1)
  assert.throws(() => deleteSubject(s, subject.id, 9), refuse(404, 'Subject not found.'))
  assert.throws(() => deleteSubject(s, 'nope', 9), refuse(404, 'Subject not found.'))
})

test('deleting the subject a timer is running on stops the timer and keeps the session, but another subject leaves it alone', () => {
  const { s, subject } = withSubject(); const other = addSubject(s, 'Physics', null, 0)
  timerAction(s, 'start', subject.id, {}, 0)
  deleteSubject(s, other.id, 20_000)
  assert.equal(s.timer.active, true); assert.equal(s.sessions.length, 0)
  deleteSubject(s, subject.id, 30_000)
  assert.equal(s.timer.active, false); assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 30); assert.equal(s.sessions[0].subjectId, subject.id)
})

/* ---------- Keeping Notes and GetFlashed in step with the subjects ---------- */

test('reconcile turns an item the app has into a subject, linked to it', () => {
  const s = emptyState(0)
  const { actions, changed } = reconcile(s, 'notes', { items: [{ id: 'nb1', name: 'Maths', color: '#2f5bd7', updatedAt: 10 }], deleted: [] }, 100)
  assert.deepEqual(actions, noActions()); assert.equal(changed, true)
  const [subject] = s.subjects
  assert.equal(subject.name, 'Maths'); assert.equal(subject.color, '#2f5bd7'); assert.equal(subject.createdAt, 10); assert.equal(s.links.notes[subject.id], 'nb1')
  // An item with no time of its own makes a subject as of the round.
  reconcile(s, 'notes', { items: [{ id: 'nb2', name: 'Physics' }] }, 100)
  const physics = s.subjects.find((x) => x.name === 'Physics')
  assert.equal(physics.createdAt, 100); assert.equal(physics.updatedAt, 100)
})

test('reconcile tidies what the app sends: the subject gets the cleaned name and a lower-case colour, and the app is told them', () => {
  const s = emptyState(0)
  const { actions } = reconcile(s, 'notes', { items: [{ id: 'nb1', name: '  Applied   Maths ', color: '#2F5BD7', updatedAt: 10 }] }, 100)
  assert.equal(s.subjects[0].name, 'Applied Maths'); assert.equal(s.subjects[0].color, '#2f5bd7')
  assert.deepEqual(actions, { create: [], update: [{ id: 'nb1', name: 'Applied Maths', color: '#2f5bd7', updatedAt: 10 }], remove: [] })
})

test('reconcile joins an unlinked item to the subject with the same name, ignoring case, and tells the app the name to use', () => {
  const { s, subject } = withSubject('Maths')
  const { actions } = reconcile(s, 'notes', { items: [{ id: 'nb1', name: 'MATHS', color: subject.color, updatedAt: 5 }] }, 100)
  assert.equal(s.subjects.length, 1); assert.equal(s.links.notes[subject.id], 'nb1')
  assert.deepEqual(actions, { create: [], update: [{ id: 'nb1', name: 'Maths', color: subject.color, updatedAt: 0 }], remove: [] })
})

test('reconcile creates a subject the app lacks under the subject id, and the next round says nothing and needs no saving', () => {
  const { s, subject } = withSubject()
  const wanted = { id: subject.id, name: 'Maths', color: subject.color, updatedAt: 0 }
  const first = reconcile(s, 'flashcards', { items: [], deleted: [] }, 100)
  assert.deepEqual(first.actions, { create: [wanted], update: [], remove: [] }); assert.equal(first.changed, true)
  assert.equal(s.links.flashcards[subject.id], subject.id)
  const second = reconcile(s, 'flashcards', { items: [wanted], deleted: [] }, 200)
  assert.deepEqual(second.actions, noActions()); assert.equal(second.changed, false)
})

test('reconcile lets the newest change win: a newer item renames the subject, an older one is sent the subject\'s name', () => {
  const { s, subject } = withSubject()
  reconcile(s, 'notes', { items: [], deleted: [] }, 1)   // links the subject to a notebook that the app makes with the subject's id
  const newer = reconcile(s, 'notes', { items: [{ id: subject.id, name: 'Pure Maths', color: '#ff0000', updatedAt: 50 }] }, 100)
  assert.deepEqual(newer.actions, noActions())
  assert.equal(subject.name, 'Pure Maths'); assert.equal(subject.color, '#ff0000'); assert.equal(subject.updatedAt, 50)
  const older = reconcile(s, 'notes', { items: [{ id: subject.id, name: 'Old name', color: '#00ff00', updatedAt: 10 }] }, 200)
  assert.deepEqual(older.actions, { create: [], update: [{ id: subject.id, name: 'Pure Maths', color: '#ff0000', updatedAt: 50 }], remove: [] })
  assert.equal(subject.name, 'Pure Maths')
})

test('reconcile deletes a subject the app deleted, as of the round, and drops the link', () => {
  const { s, subject } = withSubject()
  reconcile(s, 'notes', { items: [], deleted: [] }, 1)
  const { actions } = reconcile(s, 'notes', { items: [], deleted: [subject.id] }, 300)
  assert.equal(subject.deletedAt, 300); assert.equal(subject.updatedAt, 300); assert.deepEqual(s.links.notes, {}); assert.deepEqual(actions, noActions())
})

test('reconcile asks the app to remove a subject deleted here, and leaves alone an item that stays because it was kept on purpose', () => {
  const { s, subject } = withSubject()
  const item = { id: 'nb1', name: 'Maths', color: subject.color, updatedAt: 0 }
  reconcile(s, 'notes', { items: [item], deleted: [] }, 1)
  assert.equal(s.links.notes[subject.id], 'nb1')
  deleteSubject(s, subject.id, 2)
  const first = reconcile(s, 'notes', { items: [item], deleted: [] }, 3)
  assert.deepEqual(first.actions, { create: [], update: [], remove: [{ id: 'nb1' }] }); assert.deepEqual(s.removing.notes, ['nb1'])
  // Still there next time: it had content, so it is kept, unlinked, and never taken up again.
  const second = reconcile(s, 'notes', { items: [item], deleted: [] }, 4)
  assert.deepEqual(second.actions, noActions())
  assert.deepEqual(s.ignored.notes, ['nb1']); assert.deepEqual(s.removing.notes, []); assert.deepEqual(s.links.notes, {})
  const third = reconcile(s, 'notes', { items: [item], deleted: [] }, 5)
  assert.deepEqual(third.actions, noActions()); assert.equal(third.changed, false)
})

test('reconcile gives a subject the app lacks a kept item with the same name before making a new one', () => {
  const { s, subject } = withSubject()
  s.ignored.notes = ['old-nb']
  const { actions } = reconcile(s, 'notes', { items: [{ id: 'old-nb', name: 'maths', color: subject.color, updatedAt: 0 }], deleted: [] }, 100)
  assert.equal(s.links.notes[subject.id], 'old-nb'); assert.deepEqual(s.ignored.notes, [])
  assert.deepEqual(actions, { create: [], update: [{ id: 'old-nb', name: 'Maths', color: subject.color, updatedAt: 0 }], remove: [] })
})

test('reconcile never turns a subfolder into a subject, and a deletion it never heard of changes nothing', () => {
  const s = emptyState(0)
  const items = [
    { id: 'maths-nb', name: 'Maths', color: '#2f5bd7', updatedAt: 10 },
    { id: 'algebra-nb', name: 'Algebra', color: '#2f5bd7', updatedAt: 11, topLevel: false },
  ]
  assert.deepEqual(reconcile(s, 'notes', { items, deleted: [] }, 100).actions, noActions())
  assert.deepEqual(liveNames(s), ['Maths'])
  assert.deepEqual(reconcile(s, 'notes', { items: [items[0]], deleted: ['algebra-nb'] }, 200).actions, noActions())
  assert.deepEqual(liveNames(s), ['Maths']); assert.deepEqual(Object.values(s.links.notes), ['maths-nb'])
  assert.deepEqual(reconcile(s, 'notes', { items: [items[0]], deleted: ['never-seen'] }, 300).actions, noActions())
  assert.deepEqual(liveNames(s), ['Maths'])
})

test('reconcile copes with a body that is not what it should be', () => {
  const s = emptyState(0)
  for (const body of [{}, { items: 'x', deleted: 5 }, { items: [null, 5, 'str', {}, { id: 5 }, { id: '' }], deleted: [null, 5, {}] }, { items: [{ id: 'a' }] }]) {
    const { actions, changed } = reconcile(s, 'flashcards', body, 1)
    assert.deepEqual(actions, noActions(), JSON.stringify(body)); assert.equal(changed, false)
  }
  assert.equal(s.subjects.length, 0)
})

/* ---------- Exams and coursework ---------- */

test('createExam refuses what is wrong with an exam, in these words, and adds nothing', () => {
  const s = emptyState(0); const at = NOW + DAY
  const refused = [
    [{}, 'Give it a name.'], [{ name: '   ', at }, 'Give it a name.'], [{ name: 5, at }, 'The name must be text.'],
    [{ name: 'x'.repeat(201), at }, 'The name can be at most 200 characters.'],
    ...[0, -5, 'soon', null, undefined, Infinity, NaN].map((badAt) => [{ name: 'x', at: badAt }, 'Give it a date and time.']),
    [{ name: 'x', at, kind: 'quiz' }, 'Kind must be exam or coursework.'],
    [{ name: 'x', at, location: 'l'.repeat(201) }, 'The location can be at most 200 characters.'], [{ name: 'x', at, location: 5 }, 'The location must be text.'],
    [{ name: 'x', at, notes: 'n'.repeat(2001) }, 'The notes can be at most 2000 characters.'],
    ...[-1, 1441, 1.5, '90'].map((durationMin) => [{ name: 'x', at, durationMin }, 'The length must be a whole number of minutes from 0 to 1440.']),
    [{ name: 'x', at, subjectId: 'no-such-subject' }, 'Unknown subject.'],
  ]
  for (const [body, message] of refused) assert.throws(() => createExam(s, body, 1), refuse(400, message), JSON.stringify(body).slice(0, 80))
  assert.equal(s.exams.length, 0)
})

test('updateExam changes the fields given and keeps the rest, and its time only ever moves forward', () => {
  const s = emptyState(0); createExam(s, { name: 'Physics', at: NOW + DAY, notes: 'old' }, 1000)
  const exam = s.exams[0]
  updateExam(s, exam.id, { notes: 'changed' }, 1000)   // in the same millisecond: still later than before
  assert.equal(exam.notes, 'changed'); assert.equal(exam.name, 'Physics'); assert.equal(exam.updatedAt, 1001); assert.equal(exam.createdAt, 1000)
  updateExam(s, exam.id, { name: ' Chemistry ' }, 5000)
  assert.equal(exam.name, 'Chemistry'); assert.equal(exam.updatedAt, 5000)
  updateExam(s, exam.id, { notes: 'again' }, 4000)     // a clock that has gone back
  assert.equal(exam.updatedAt, 5001)
})

test('deleteExam leaves a tombstone whose time moves forward, and the exam is then gone for everything else', () => {
  const s = emptyState(0); createExam(s, { name: 'Doomed', at: NOW + DAY }, 1000); createExam(s, { name: 'Ahead', at: NOW + DAY }, 9000)
  const [doomed, ahead] = s.exams
  deleteExam(s, doomed.id, 5000)
  assert.equal(doomed.deletedAt, 5000); assert.equal(doomed.updatedAt, 5000); assert.equal(s.exams.length, 2)
  assert.throws(() => deleteExam(s, doomed.id, 6000), refuse(404, 'Exam not found.'))
  assert.throws(() => updateExam(s, doomed.id, { name: 'back' }, 6000), refuse(404, 'Exam not found.'))
  deleteExam(s, ahead.id, 100)                          // a clock that is behind the exam's own time
  assert.equal(ahead.deletedAt, 9001); assert.equal(ahead.updatedAt, 9001)
  assert.deepEqual(publicState(s, 0).exams, [])
})

/* ---------- Keeping GetFlashed's exams in step ---------- */

test('reconcileExams turns an exam the app deleted into a tombstone as of the deletion, never later than now', () => {
  const s = emptyState(0); createExam(s, { name: 'Gone', at: NOW + DAY }, 1000)
  const [mine] = s.exams
  // A deletion older than the last edit loses: the exam is kept and offered back.
  const older = reconcileExams(s, { items: [], deleted: [{ id: mine.id, at: 999 }] }, 5000)
  assert.deepEqual(older.actions.create.map((c) => c.id), [mine.id]); assert.equal(mine.deletedAt, null)
  // At or after the last edit it wins, and a time ahead of the clock is cut back to now.
  const newer = reconcileExams(s, { items: [], deleted: [{ id: mine.id, at: 9000 }] }, 5000)
  assert.deepEqual(newer.actions, noActions()); assert.equal(newer.changed, true)
  assert.equal(mine.deletedAt, 5000); assert.equal(mine.updatedAt, 5000)
  assert.deepEqual(reconcileExams(s, { items: [] }, 6000).actions, noActions())
})

test('reconcileExams forgets tombstones after 90 days, counted from the time it is given', () => {
  const s = emptyState(0)
  const tomb = (id, deletedAt) => ({ id, kind: 'exam', name: 'x', subjectId: null, at: 1, location: '', notes: '', durationMin: null, createdAt: 1, updatedAt: deletedAt, deletedAt })
  s.exams = [tomb('old', NOW - 91 * DAY), tomb('edge', NOW - 90 * DAY), tomb('new', NOW - 89 * DAY)]
  const { changed } = reconcileExams(s, { items: [] }, NOW)
  assert.deepEqual(s.exams.map((e) => e.id), ['new']); assert.equal(changed, true)
})

/* ---------- Sessions ---------- */

test('addManualSession needs a subject that is there, a start time and a length in whole minutes', () => {
  const { s, subject } = withSubject(); const ok = { subjectId: subject.id, startTime: NOW - HOUR, durationMins: 30 }
  const gone = addSubject(s, 'Gone', null, 0); deleteSubject(s, gone.id, 1)
  for (const subjectId of [undefined, null, 'nope', 5, gone.id]) assert.throws(() => addManualSession(s, { ...ok, subjectId }, NOW), refuse(400, SUBJECT_FIRST), String(subjectId))
  for (const startTime of [0, -5, 'now', null, undefined, NaN, Infinity]) assert.throws(() => addManualSession(s, { ...ok, startTime }, NOW), refuse(400, 'Give it a start time.'), String(startTime))
  for (const durationMins of [0, 1.5, '30', null, undefined, -3, 1441]) assert.throws(() => addManualSession(s, { ...ok, durationMins }, NOW), refuse(400, LENGTH), String(durationMins))
  assert.equal(s.sessions.length, 0)
})

test('a session may end up to a minute after the clock it is given, and not later', () => {
  for (const [late, allowed] of [[0, true], [1, false]]) {
    const { s, subject } = withSubject()
    const start = NOW + MIN - 30 * MIN + late    // 30 minutes long, ending one minute (plus `late` ms) ahead of now
    if (allowed) hand(s, subject, start, 30)
    else assert.throws(() => hand(s, subject, start, 30), refuse(400, 'That session ends in the future.'))
    assert.equal(s.sessions.length, allowed ? 1 : 0)
  }
})

test('any session can be deleted, timed or added by hand, and an unknown one is not found', () => {
  const { s, subject } = withSubject()
  hand(s, subject, NOW - 3 * HOUR, 30)
  s.sessions.push({ id: 'timer-1', subjectId: subject.id, startTime: NOW - HOUR, endTime: NOW - 30 * MIN, duration: 1800, source: 'notes', detail: 'Week 3' })
  assert.throws(() => deleteSession(s, 'nope'), refuse(404, 'Session not found.'))
  assert.equal(s.sessions.length, 2)
  deleteSession(s, 'timer-1')
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].source, 'manual')
  deleteSession(s, s.sessions[0].id)
  assert.deepEqual(s.sessions, [])
})

/* ---------- Changing a session ---------- */

const STOP_TO_CHANGE = 'Stop the timer first, then change this session.'
const OVERLAP = 'That overlaps a session you already have.'
// A stored timer session from `start`, over `spanMins` minutes of which `countedMins` were studied (the rest paused).
function timed(s, subject, id, start, spanMins, countedMins, source = null) {
  const session = { id, subjectId: subject.id, startTime: start, endTime: start + spanMins * MIN, duration: countedMins * 60, source, detail: source ? 'Week 3' : null }
  s.sessions.push(session)
  s.sessions.sort((a, b) => a.endTime - b.endTime)
  return session
}
const byId = (s, id) => s.sessions.find((x) => x.id === id)

test('updateSession changes the start, the length and the subject, and the session then spans exactly its length', () => {
  const { s, subject } = withSubject(); const physics = addSubject(s, 'Physics', null, 0)
  timed(s, subject, 't1', NOW - 5 * HOUR, 120, 60, 'notes')          // two hours, one of them paused
  updateSession(s, 't1', { startTime: NOW - 4 * HOUR }, NOW)
  assert.deepEqual(byId(s, 't1'), { id: 't1', subjectId: subject.id, startTime: NOW - 4 * HOUR, endTime: NOW - 3 * HOUR, duration: 3600, source: 'notes', detail: 'Week 3', originalDuration: 3600 })
  updateSession(s, 't1', { durationMins: 45 }, NOW)
  assert.deepEqual([byId(s, 't1').startTime, byId(s, 't1').endTime, byId(s, 't1').duration], [NOW - 4 * HOUR, NOW - 4 * HOUR + 45 * MIN, 2700])
  updateSession(s, 't1', { subjectId: physics.id, startTime: NOW - 6 * HOUR, durationMins: 90 }, NOW)
  const changed = byId(s, 't1')
  assert.deepEqual([changed.subjectId, changed.startTime, changed.endTime, changed.duration], [physics.id, NOW - 6 * HOUR, NOW - 6 * HOUR + 90 * MIN, 5400])
  assert.deepEqual([changed.source, changed.detail], ['notes', 'Week 3'], 'where it was timed stays')
})

test('a change of subject alone leaves the times as they were', () => {
  const { s, subject } = withSubject(); const physics = addSubject(s, 'Physics', null, 0)
  timed(s, subject, 't1', NOW - 5 * HOUR, 120, 60)
  hand(s, subject, NOW - 5 * HOUR + 30 * MIN, 20)                    // in the timed session's pause
  updateSession(s, 't1', { subjectId: physics.id }, NOW)
  const changed = byId(s, 't1')
  assert.deepEqual([changed.subjectId, changed.startTime, changed.endTime, changed.duration], [physics.id, NOW - 5 * HOUR, NOW - 3 * HOUR, 3600])
  assert.equal('originalDuration' in changed, false, 'its length is untouched, so there is nothing to remember')
  updateSession(s, 't1', {}, NOW)
  assert.equal('originalDuration' in changed, false, 'nor after a change of nothing')
})

test('a short timed session can\'t be moved to start in the future, into the running timer or not', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 'short', NOW - 2 * HOUR, 0.5, 0.5, 'notes')    // 30 seconds
  const before = JSON.stringify(s)
  // It would end within the minute's clock slack, but start after now.
  assert.throws(() => updateSession(s, 'short', { startTime: NOW + 20 * SEC }, NOW), refuse(400, 'That session ends in the future.'))
  assert.equal(JSON.stringify(s), before)
  timerAction(s, 'start', subject.id, {}, NOW - 10 * MIN)
  const running = JSON.stringify(s)
  assert.throws(() => updateSession(s, 'short', { startTime: NOW + 20 * SEC }, NOW), refuse(409, STOP_TO_CHANGE))
  assert.equal(JSON.stringify(s), running)
  assert.equal(byId(s, 'short').startTime, NOW - 2 * HOUR)
})

test('a timed session remembers its length from before its first change, and keeps it through later ones', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 'notes-1', NOW - 5 * HOUR, 50, 50, 'notes')
  timed(s, subject, 'cards-1', NOW - 3 * HOUR, 40, 30, 'flashcards')
  timed(s, subject, 'tidal-1', NOW - 2 * HOUR, 30, 30)
  hand(s, subject, NOW - 8 * HOUR, 30)
  updateSession(s, 'notes-1', { durationMins: 80 }, NOW)
  updateSession(s, 'notes-1', { durationMins: 20 }, NOW)
  updateSession(s, 'cards-1', { durationMins: 10 }, NOW)
  updateSession(s, 'tidal-1', { durationMins: 45 }, NOW)
  assert.deepEqual([byId(s, 'notes-1').originalDuration, byId(s, 'notes-1').duration], [3000, 1200])
  assert.deepEqual([byId(s, 'cards-1').originalDuration, byId(s, 'cards-1').duration], [1800, 600])
  assert.equal(byId(s, 'tidal-1').originalDuration, 1800)
  const manual = s.sessions.find((x) => x.source === 'manual')
  updateSession(s, manual.id, { durationMins: 40 }, NOW)
  assert.equal('originalDuration' in manual, false, 'a hand entry has no original length to keep')
  assert.equal(manual.duration, 2400)
})

test('updateSession refuses what addManualSession refuses, in the same words, and changes nothing', () => {
  const { s, subject } = withSubject()
  const gone = addSubject(s, 'Gone', null, 0); deleteSubject(s, gone.id, 1)
  timed(s, subject, 't1', NOW - 5 * HOUR, 60, 60, 'notes')
  const before = JSON.stringify(s)
  for (const subjectId of [null, 'nope', 5, gone.id]) assert.throws(() => updateSession(s, 't1', { subjectId }, NOW), refuse(400, SUBJECT_FIRST), String(subjectId))
  for (const startTime of [0, -5, 'now', null, NaN, Infinity]) assert.throws(() => updateSession(s, 't1', { startTime }, NOW), refuse(400, 'Give it a start time.'), String(startTime))
  for (const durationMins of [0, 1.5, '30', null, -3, 1441]) assert.throws(() => updateSession(s, 't1', { durationMins }, NOW), refuse(400, LENGTH), String(durationMins))
  assert.throws(() => updateSession(s, 't1', { startTime: NOW - 30 * MIN, durationMins: 32 }, NOW), refuse(400, 'That session ends in the future.'))
  assert.throws(() => updateSession(s, 'nope', { durationMins: 30 }, NOW), refuse(404, 'Session not found.'))
  assert.equal(JSON.stringify(s), before)
  updateSession(s, 't1', { startTime: NOW - 30 * MIN, durationMins: 31 }, NOW)   // a minute ahead of the clock is allowed
  assert.equal(byId(s, 't1').endTime, NOW + MIN)
})

test('a changed session may not overlap another session at all, and the running timer\'s span is not touched', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 't1', NOW - 6 * HOUR, 60, 60)
  hand(s, subject, NOW - 4 * HOUR, 30)
  timed(s, subject, 't2', NOW - 3 * HOUR, 30, 30, 'notes')
  const before = JSON.stringify(s)
  const entry = s.sessions.find((x) => x.source === 'manual')
  for (const [id, change] of [
    ['t2', { startTime: NOW - 6 * HOUR + 30 * MIN }],                 // into t1
    ['t2', { startTime: NOW - 4 * HOUR - 10 * MIN }],                 // over the hand entry's start
    [entry.id, { durationMins: 200 }],                                // the hand entry, long enough to reach into t2
  ]) {
    assert.throws(() => updateSession(s, id, change, NOW), refuse(409, OVERLAP), JSON.stringify(change))
  }
  assert.equal(JSON.stringify(s), before)
  updateSession(s, 't2', { startTime: NOW - 3 * HOUR - 30 * MIN }, NOW)  // touching the hand entry's end is fine
  // A running timer: nothing may be moved into its span.
  timerAction(s, 'start', subject.id, {}, NOW - 2 * HOUR)
  assert.throws(() => updateSession(s, 't2', { startTime: NOW - 2 * HOUR + 10 * MIN }, NOW), refuse(409, STOP_TO_CHANGE))
  assert.throws(() => updateSession(s, 't2', { durationMins: 120 }, NOW), refuse(409, STOP_TO_CHANGE))
  updateSession(s, 't2', { durationMins: 90 }, NOW)                  // ending as the timer starts is fine
  assert.equal(s.timer.active, true)
})

test('a timed session changed to span the hand entry in its old pause is refused; a hand entry in a pause may still be changed there', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 't1', NOW - 5 * HOUR, 120, 60, 'notes')         // an hour of pause
  hand(s, subject, NOW - 5 * HOUR + 70 * MIN, 30)                    // inside the pause
  const entry = s.sessions.find((x) => x.source === 'manual')
  // Edited, the timed session has no pause, so its span (5 h ago for 90 min) would hold the hand entry.
  assert.throws(() => updateSession(s, 't1', { durationMins: 90 }, NOW), refuse(409, OVERLAP))
  assert.equal(byId(s, 't1').endTime, NOW - 3 * HOUR)
  // The hand entry can still be changed within what is left of the pause, but not past it.
  updateSession(s, entry.id, { durationMins: 40 }, NOW)
  assert.equal(entry.duration, 2400)
  assert.throws(() => updateSession(s, entry.id, { startTime: NOW - 5 * HOUR + 10 * MIN, durationMins: 61 }, NOW), refuse(409, OVERLAP))
  // Shortened to an hour, the timed session ends before the entry.
  updateSession(s, 't1', { durationMins: 60 }, NOW)
  assert.equal(byId(s, 't1').endTime, NOW - 4 * HOUR)
})

test('a changed session moves to its place in end-time order', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 'a', NOW - 6 * HOUR, 30, 30)
  timed(s, subject, 'b', NOW - 4 * HOUR, 30, 30)
  updateSession(s, 'a', { startTime: NOW - 2 * HOUR }, NOW)
  assert.deepEqual(s.sessions.map((x) => x.id), ['b', 'a'])
})

test('Notes and GetFlashed are sent their sessions as before, without the remembered length', () => {
  const { s, subject } = withSubject()
  timed(s, subject, 'n1', NOW - 5 * HOUR, 60, 60, 'notes')
  updateSession(s, 'n1', { durationMins: 30 }, NOW)
  const [sent] = appTimerState(s, 'notes', { publicUrl: '', flashcardsUrl: '' }, NOW).sessions
  assert.deepEqual(Object.keys(sent).sort(), ['color', 'detail', 'duration', 'endTime', 'id', 'name', 'source', 'startTime', 'subjectId'])
})

/* ---------- The timer ---------- */

test('a timer started with an app keeps who started it and what was open there', () => {
  const { s, subject } = withSubject()
  startFromNotes(s, subject, 0)
  assert.deepEqual([s.timer.active, s.timer.subjectId, s.timer.source, s.timer.detail, s.timer.startedAt, s.timer.runningSince, s.timer.lastActivity], [true, subject.id, 'notes', 'Week 3', 0, 0, 0])
  timerAction(s, 'stop', null, {}, MIN)
  assert.equal(s.sessions[0].source, 'notes'); assert.equal(s.sessions[0].detail, 'Week 3'); assert.equal(s.sessions[0].startTime, 0); assert.equal(s.sessions[0].endTime, MIN)
  assert.equal(s.timer.active, false); assert.equal(s.timer.source, null)
})

test('only time that ran is counted: pausing stops the clock, resuming starts it again', () => {
  const { s, subject } = withSubject()
  timerAction(s, 'start', subject.id, {}, 0)
  timerAction(s, 'pause', null, {}, 40 * SEC)
  assert.deepEqual([s.timer.paused, s.timer.accumulated, s.timer.runningSince], [true, 40 * SEC, null])
  timerAction(s, 'pause', null, {}, 50 * SEC)                   // pausing again adds nothing
  assert.equal(s.timer.accumulated, 40 * SEC)
  timerAction(s, 'resume', null, {}, 100 * SEC)
  assert.deepEqual([s.timer.paused, s.timer.runningSince, s.timer.lastActivity], [false, 100 * SEC, 100 * SEC])
  timerAction(s, 'stop', null, {}, 160 * SEC)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 100); assert.equal(s.sessions[0].startTime, 0); assert.equal(s.sessions[0].endTime, 160 * SEC)
})

test('pause, resume and stop do nothing when there is nothing to pause, resume or stop', () => {
  const { s, subject } = withSubject()
  for (const action of ['pause', 'resume', 'stop']) timerAction(s, action, null, {}, 5)
  assert.equal(s.timer.active, false); assert.equal(s.sessions.length, 0); assert.equal(s.timer.paused, false)
  timerAction(s, 'start', subject.id, {}, 10)
  timerAction(s, 'resume', null, {}, 20)                        // running already
  assert.equal(s.timer.runningSince, 10); assert.equal(s.timer.lastActivity, 10)
})

test('a timer starts only on a live subject, and only when none is running', () => {
  const { s, subject } = withSubject(); const gone = addSubject(s, 'Gone', null, 0); deleteSubject(s, gone.id, 1)
  for (const subjectId of [undefined, null, 'nope', gone.id]) assert.throws(() => timerAction(s, 'start', subjectId, {}, 2), refuse(400, SUBJECT_FIRST), String(subjectId))
  timerAction(s, 'start', subject.id, {}, 3)
  assert.throws(() => timerAction(s, 'start', subject.id, {}, 4), refuse(409, 'A session is already running.'))
  assert.equal(s.timer.startedAt, 3)
})

test('a timer action with a time that is missing or not a number is refused, and changes nothing', () => {
  const { s, subject } = withSubject()
  for (const bad of [undefined, null, NaN, Infinity, '5']) assert.throws(() => timerAction(s, 'start', subject.id, {}, bad), BAD_TIME, String(bad))
  assert.equal(s.timer.active, false)
  timerAction(s, 'start', subject.id, {}, 0)
  for (const action of ['pause', 'resume', 'stop']) {
    for (const bad of [undefined, NaN]) assert.throws(() => timerAction(s, action, null, {}, bad), BAD_TIME, `${action} ${bad}`)
  }
  // Leaving out the options puts the time where they go, so the time itself is missing.
  assert.throws(() => timerAction(s, 'stop', null, MIN), BAD_TIME)
  assert.deepEqual([s.timer.active, s.timer.paused, s.timer.startedAt, s.sessions.length], [true, false, 0, 0])
})

test('an unknown timer action is refused', () => {
  const s = emptyState(0)
  for (const action of ['dance', undefined, null, '']) assert.throws(() => timerAction(s, action, null, {}, 0), refuse(400, 'Unknown timer action.'))
})

test('a session of 10 seconds is kept and one of 9.999 is not, and the length is rounded to whole seconds', () => {
  const { s, subject } = withSubject()
  for (const [ms, kept] of [[10_000, true], [9_999, false]]) {
    timerAction(s, 'start', subject.id, {}, 0); timerAction(s, 'stop', null, {}, ms)
    assert.equal(s.sessions.length, kept ? 1 : 0, String(ms))
    s.sessions.pop()
  }
  for (const [ms, secs] of [[12_400, 12], [12_500, 13], [12_600, 13]]) {
    timerAction(s, 'start', subject.id, {}, 0); timerAction(s, 'stop', null, {}, ms)
    assert.equal(s.sessions.pop().duration, secs, String(ms))
  }
})

test('pausing by hand turns an idle pause into a deliberate one, which no activity carries on', () => {
  const { s, subject } = withSubject()
  startFromNotes(s, subject, 0)
  assert.equal(pauseIfIdle(s, 10 * MIN), true); assert.equal(s.timer.idle, true)
  timerAction(s, 'pause', null, {}, 11 * MIN)
  assert.equal(s.timer.idle, false); assert.equal(s.timer.accumulated, 0)
  assert.equal(noteActivity(s, 12 * MIN), false); assert.equal(s.timer.paused, true)
  timerAction(s, 'resume', null, {}, 13 * MIN)
  assert.equal(s.timer.paused, false)
})

/* ---------- Pausing when idle ---------- */

test('pauseIfIdle pauses a session from an app once it is quiet for long enough, as of the last activity, and activity carries it on', () => {
  const { s, subject } = withSubject()
  startFromNotes(s, subject, 0)                                  // autoPauseMins is 10
  assert.equal(pauseIfIdle(s, 10 * MIN - 1), false)
  assert.equal(noteActivity(s, 4 * MIN), true)                   // typing in an app moves the idle clock on (and the checked point, so it saves)
  assert.equal(pauseIfIdle(s, 14 * MIN - 1), false)
  assert.equal(pauseIfIdle(s, 14 * MIN), true)
  assert.deepEqual([s.timer.paused, s.timer.idle, s.timer.runningSince, s.timer.accumulated], [true, true, null, 4 * MIN])
  assert.equal(pauseIfIdle(s, 20 * MIN), false, 'already paused')
  assert.equal(noteActivity(s, 20 * MIN), true)
  assert.deepEqual([s.timer.paused, s.timer.idle, s.timer.runningSince], [false, false, 20 * MIN])
  timerAction(s, 'stop', null, {}, 21 * MIN)
  assert.equal(s.sessions[0].duration, 5 * 60, '4 minutes before the pause and 1 after; the idle minutes are not counted')
})

test('pauseIfIdle follows the setting, and never pauses a session started in Tidal or a timer that is off', () => {
  const { s, subject } = withSubject()
  assert.equal(pauseIfIdle(s, HOUR), false, 'no timer')
  timerAction(s, 'start', subject.id, {}, 0)
  assert.equal(pauseIfIdle(s, 5 * HOUR), false, 'started in Tidal: study away from the screen'); assert.equal(s.timer.paused, false)
  timerAction(s, 'stop', null, {}, 5 * HOUR)
  updateSettings(s, { autoPauseMins: 0 }, 5 * HOUR)
  startFromNotes(s, subject, 5 * HOUR)
  assert.equal(pauseIfIdle(s, 9 * HOUR), false, 'switched off')
  timerAction(s, 'stop', null, {}, 9 * HOUR)
  updateSettings(s, { autoPauseMins: 5 }, 9 * HOUR)
  timerAction(s, 'start', subject.id, { source: 'flashcards' }, 9 * HOUR)
  assert.equal(pauseIfIdle(s, 9 * HOUR + 5 * MIN - 1), false); assert.equal(pauseIfIdle(s, 9 * HOUR + 5 * MIN), true)
})

test('canIdlePause is true only for a running timer from an app with pausing when idle switched on, and a state without a timer is simply skipped', () => {
  const { s, subject } = withSubject()
  assert.equal(canIdlePause(s), false, 'no timer')
  timerAction(s, 'start', subject.id, {}, 0)
  assert.equal(canIdlePause(s), false, 'started in Tidal: study away from the screen')
  timerAction(s, 'stop', null, {}, 0)
  startFromNotes(s, subject, 0)
  assert.equal(canIdlePause(s), true)
  timerAction(s, 'pause', null, {}, MIN); assert.equal(canIdlePause(s), false, 'paused')
  timerAction(s, 'resume', null, {}, 2 * MIN); assert.equal(canIdlePause(s), true)
  updateSettings(s, { autoPauseMins: 0 }, 3 * MIN); assert.equal(canIdlePause(s), false, 'switched off')
  updateSettings(s, { autoPauseMins: 5 }, 4 * MIN)
  timerAction(s, 'stop', null, {}, 5 * MIN)
  timerAction(s, 'start', subject.id, { source: 'flashcards' }, 6 * MIN); assert.equal(canIdlePause(s), true)
  // A saved state is used as it was saved, so one may lack its timer or its settings (or be nothing at all): the sweep skips it
  // instead of crashing, and so does pauseIfIdle.
  const noTimer = emptyState(0); delete noTimer.timer
  const noSettings = emptyState(0); delete noSettings.settings; noSettings.timer = { active: true, paused: false, source: 'notes', runningSince: 0 }
  for (const corrupt of [noTimer, noSettings, { ...emptyState(0), timer: null }, { ...emptyState(0), timer: 'running' }, {}, null, undefined]) {
    assert.equal(canIdlePause(corrupt), false, JSON.stringify(corrupt)); assert.equal(pauseIfIdle(corrupt, HOUR), false, JSON.stringify(corrupt))
  }
})

test('a timer Blank started pauses when idle like one from Notes: as of the last activity, activity moves the clock on and carries it on', () => {
  const { s, subject } = withSubject()
  appTimerAction(s, 'blank', { action: 'start', subjectId: subject.id }, 0)   // autoPauseMins is 10
  assert.equal(canIdlePause(s), true)
  assert.equal(pauseIfIdle(s, 10 * MIN - 1), false)
  assert.equal(noteActivity(s, 4 * MIN), true)                   // Blank passing activity on moves the idle clock (and the checked point)
  assert.equal(pauseIfIdle(s, 14 * MIN - 1), false)
  assert.equal(pauseIfIdle(s, 14 * MIN), true)
  assert.deepEqual([s.timer.paused, s.timer.idle, s.timer.runningSince, s.timer.accumulated, s.timer.source], [true, true, null, 4 * MIN, 'blank'])
  assert.equal(canIdlePause(s), false, 'already paused')
  assert.equal(noteActivity(s, 20 * MIN), true)
  assert.deepEqual([s.timer.paused, s.timer.idle, s.timer.runningSince], [false, false, 20 * MIN])
  appTimerAction(s, 'blank', { action: 'stop' }, 21 * MIN)
  assert.equal(s.sessions[0].duration, 5 * 60, '4 minutes before the pause and 1 after; the idle minutes are not counted')
  assert.equal(s.sessions[0].source, 'blank')
  updateSettings(s, { autoPauseMins: 0 }, 22 * MIN)
  appTimerAction(s, 'blank', { action: 'start', subjectId: subject.id }, 22 * MIN)
  assert.equal(canIdlePause(s), false, 'switched off'); assert.equal(pauseIfIdle(s, 9 * HOUR), false)
})

test('canIdlePause is true for every app that signs in through Tidal and runs the timer, and for no other source', () => {
  const running = (source) => {
    const s = emptyState(0)
    Object.assign(s.timer, { active: true, paused: false, runningSince: 0, source })
    return s
  }
  // The apps are config.mjs's list, so a fourth app that signs in has to be added to the timer's list in study.mjs too.
  assert.deepEqual(Object.keys(APP_NAMES), ['notes', 'flashcards', 'blank'])
  for (const source of Object.keys(APP_NAMES)) assert.equal(canIdlePause(running(source)), true, source)
  for (const source of [null, undefined, '', 'manual', 'tidal', 'mail', 'Blank', 'BLANK', 5]) assert.equal(canIdlePause(running(source)), false, String(source))
})

test('noteActivity does nothing without a timer, and only ends a pause that was made for idleness', () => {
  const { s, subject } = withSubject()
  assert.equal(noteActivity(s, 5), false); assert.equal(s.timer.lastActivity, null)
  startFromNotes(s, subject, 0)
  assert.equal(noteActivity(s, 30 * SEC), false); assert.equal(s.timer.lastActivity, 30 * SEC)
  timerAction(s, 'pause', null, {}, MIN)                         // paused by hand
  assert.equal(noteActivity(s, 2 * MIN), false); assert.equal(s.timer.paused, true); assert.equal(s.timer.lastActivity, 2 * MIN)
})

/* ---------- The timer as Notes and GetFlashed see it ---------- */

// Maths and Physics, both with a notebook, and Maths with a deck too.
function linked() {
  const s = emptyState(0)
  const maths = addSubject(s, 'Maths', '#007aff', 0), physics = addSubject(s, 'Physics', '#34c759', 0)
  s.links.notes = { [maths.id]: 'nb-maths', [physics.id]: 'nb-physics' }; s.links.flashcards = { [maths.id]: 'deck-maths' }
  return { s, maths, physics }
}
const URLS = { publicUrl: 'https://tidal.example.test', flashcardsUrl: 'https://flashcards.example.test' }
const NO_URLS = { publicUrl: '', flashcardsUrl: '' }

test('appTimerState gives each app its own ids, and the deck behind each subject to Notes only', () => {
  const { s, maths, physics } = linked()
  const notes = appTimerState(s, 'notes', URLS, 0), flashcards = appTimerState(s, 'flashcards', URLS, 0)
  assert.deepEqual(notes.subjects, [
    { id: maths.id, name: 'Maths', color: '#007aff', itemId: 'nb-maths', deckId: 'deck-maths' },
    { id: physics.id, name: 'Physics', color: '#34c759', itemId: 'nb-physics', deckId: null },
  ])
  assert.deepEqual(flashcards.subjects, [
    { id: maths.id, name: 'Maths', color: '#007aff', itemId: 'deck-maths' },
    { id: physics.id, name: 'Physics', color: '#34c759', itemId: null },
  ])
  assert.equal(notes.url, URLS.publicUrl); assert.equal(flashcards.url, URLS.publicUrl)
  assert.equal(notes.flashcardsUrl, URLS.flashcardsUrl); assert.equal('flashcardsUrl' in flashcards, false)
  deleteSubject(s, physics.id, 1)
  assert.deepEqual(appTimerState(s, 'notes', URLS, 0).subjects.map((x) => x.name), ['Maths'])
})

test('appTimerState passes the addresses on as null when they are not set', () => {
  const s = emptyState(0)
  const notes = appTimerState(s, 'notes', NO_URLS, 0)
  assert.equal(notes.url, null); assert.equal(notes.flashcardsUrl, null); assert.equal(appTimerState(s, 'flashcards', NO_URLS, 0).url, null)
})

test('appTimerState shows the goal, the pop-up settings and the timer as it stands at the time given', () => {
  const { s, maths } = linked()
  updateSettings(s, { dailyGoalMins: 90, promptAfterMins: 5 }, 1)
  const idle = appTimerState(s, 'notes', NO_URLS, 5000)
  assert.deepEqual(idle.timer, { active: false, paused: false, idle: false, elapsedMs: 0, source: null, detail: null, subject: null })
  startFromNotes(s, maths, 10_000)
  const seen = appTimerState(s, 'notes', NO_URLS, 70_000)
  assert.equal(seen.goalSecs, 5400); assert.deepEqual(seen.prompt, { enabled: true, afterMins: 5, snoozedUntil: 0 })
  assert.deepEqual(seen.timer, { active: true, paused: false, idle: false, elapsedMs: 60_000, source: 'notes', detail: 'Week 3', subject: { id: maths.id, name: 'Maths', color: '#007aff', itemId: 'nb-maths' } })
  assert.equal(appTimerState(s, 'flashcards', NO_URLS, 70_000).timer.subject.itemId, 'deck-maths')
})

test('appTimerState lists the last 40 sessions with the name and colour of their subject', () => {
  const { s, maths } = linked()
  for (let i = 0; i < 45; i++) s.sessions.push({ id: `x${i}`, subjectId: i === 44 ? 'ghost' : maths.id, startTime: i, endTime: i + 1, duration: 60, source: null, detail: null })
  const { sessions } = appTimerState(s, 'notes', NO_URLS, 0)
  assert.equal(sessions.length, 40); assert.equal(sessions[0].id, 'x5'); assert.equal(sessions[0].duration, 60)
  assert.deepEqual([sessions[0].name, sessions[0].color], ['Maths', '#007aff'])
  assert.deepEqual([sessions[39].name, sessions[39].color], ['Deleted subject', '#8e8e93'])
})

test('starting from an app picks the subject linked to its notebook or deck, with what was open there', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths', detail: '  Week   3 ' }, 1000)
  assert.deepEqual([s.timer.active, s.timer.subjectId, s.timer.source, s.timer.detail, s.timer.startedAt], [true, maths.id, 'notes', 'Week 3', 1000])
  appTimerAction(s, 'flashcards', { action: 'stop' }, 61_000)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 60)
  appTimerAction(s, 'flashcards', { action: 'start', itemId: 'deck-maths' }, 70_000)
  assert.deepEqual([s.timer.subjectId, s.timer.source, s.timer.detail], [maths.id, 'flashcards', null])
})

test('starting on an item that is no subject here is refused, in the words the apps show', () => {
  const { s, physics } = linked()
  const words = 'That isn’t a subject in Tidal yet. Try again in a few seconds.'
  assert.throws(() => appTimerAction(s, 'notes', { action: 'start', itemId: 'nope' }, 0), refuse(404, words))
  assert.throws(() => appTimerAction(s, 'notes', { action: 'start' }, 0), refuse(404, words))
  assert.throws(() => appTimerAction(s, 'flashcards', { action: 'start', itemId: 'nb-maths' }, 0), refuse(404, words), 'another app\'s id')
  deleteSubject(s, physics.id, 1)
  assert.throws(() => appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-physics' }, 2), refuse(404, words))
  assert.equal(s.timer.active, false)
})

test('starting the same subject again carries on, and a different subject ends the running session first', () => {
  const { s, maths, physics } = linked()
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 0)
  appTimerAction(s, 'notes', { action: 'pause' }, 30 * SEC)
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 40 * SEC)             // resumes: no new session
  assert.deepEqual([s.timer.paused, s.timer.startedAt, s.timer.runningSince, s.sessions.length], [false, 0, 40 * SEC, 0])
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 50 * SEC)             // already running: nothing changes
  assert.equal(s.timer.runningSince, 40 * SEC)
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-physics' }, 100 * SEC)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].subjectId, maths.id); assert.equal(s.sessions[0].duration, 90)
  assert.deepEqual([s.timer.subjectId, s.timer.startedAt], [physics.id, 100 * SEC])
})

test('pause, resume and stop from an app act on the timer', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 0)
  appTimerAction(s, 'flashcards', { action: 'pause' }, 20 * SEC); assert.equal(s.timer.paused, true)
  appTimerAction(s, 'flashcards', { action: 'resume' }, 30 * SEC); assert.equal(s.timer.paused, false)
  appTimerAction(s, 'notes', { action: 'stop' }, 50 * SEC)
  assert.equal(s.timer.active, false); assert.equal(s.sessions[0].duration, 40); assert.equal(s.sessions[0].subjectId, maths.id)
})

test('a snooze only records the pop-up answer, 30 minutes on, and leaves the timer and its idle clock alone', () => {
  const { s, maths } = linked()
  startFromNotes(s, maths, 0)
  assert.equal(pauseIfIdle(s, 10 * MIN), true)
  const before = { ...s.timer }
  appTimerAction(s, 'flashcards', { action: 'snooze' }, 11 * MIN)
  assert.equal(s.promptSnoozedUntil, 11 * MIN + 30 * MIN); assert.deepEqual(s.timer, before)
  assert.equal(appTimerState(s, 'notes', NO_URLS, 12 * MIN).prompt.snoozedUntil, 41 * MIN)
})

test('an unknown action from an app is refused', () => {
  const { s } = linked()
  for (const action of ['dance', undefined, null, 'activity']) assert.throws(() => appTimerAction(s, 'notes', { action }, 0), refuse(400, 'Unknown timer action.'), String(action))
})

test('what was open in the app is tidied, cut to 120 characters, and null when there is none', () => {
  const { s } = linked()
  for (const [detail, expected] of [['  Week   3 ', 'Week 3'], ['x'.repeat(200), 'x'.repeat(120)], ['   ', null], ['', null], [5, null], [undefined, null], [null, null]]) {
    appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths', detail }, 0)
    assert.equal(s.timer.detail, expected, String(detail).slice(0, 20))
    appTimerAction(s, 'notes', { action: 'stop' }, 0)
  }
})

test('what was open is cut to 120 characters by code points, so an emoji at the cut is kept whole or left out, for every app', () => {
  const { s, maths } = linked()
  const kept = (app, detail) => {
    const start = app === 'blank' ? { subjectId: maths.id } : { itemId: app === 'notes' ? 'nb-maths' : 'deck-maths' }
    appTimerAction(s, app, { action: 'start', ...start, detail }, 0)
    const { detail: saved } = s.timer
    appTimerAction(s, app, { action: 'stop' }, 0)
    return saved
  }
  for (const app of ['notes', 'flashcards', 'blank']) {
    const across = kept(app, `${'x'.repeat(119)}😀tail`)                  // the emoji is the 120th character
    assert.equal(across, `${'x'.repeat(119)}😀`, app); assert.equal(across.isWellFormed(), true, app); assert.equal([...across].length, 120, app)
    assert.equal(kept(app, `${'x'.repeat(120)}😀`), 'x'.repeat(120), `${app}: the cut falls just before it`)
    const many = kept(app, '😀'.repeat(200))
    assert.equal(many, '😀'.repeat(120), app); assert.equal(many.isWellFormed(), true, app)
    assert.equal(kept(app, `  ${'y'.repeat(150)}`), 'y'.repeat(120), `${app}: the spaces go first, then the cut`)
  }
})

/* ---------- The timer as Blank sees it ---------- */

// Blank has no notebooks or decks, so it names a subject by Tidal's own id and is sent nothing of the other apps' links.
const NO_SUBJECT = 'That isn’t a subject in Tidal yet. Try again in a few seconds.'
const fingerprint = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex')

test('appTimerState gives Blank its subjects as id, name and colour: no notebook, no deck, no Flashcards address, and otherwise the same answer as GetFlashed\'s', () => {
  const { s, maths, physics } = linked()
  const blank = appTimerState(s, 'blank', URLS, 0)
  assert.deepEqual(blank.subjects, [
    { id: maths.id, name: 'Maths', color: '#007aff' },
    { id: physics.id, name: 'Physics', color: '#34c759' },
  ])
  assert.equal(blank.url, URLS.publicUrl); assert.equal('flashcardsUrl' in blank, false)
  assert.equal(appTimerState(s, 'blank', NO_URLS, 0).url, null)
  assert.deepEqual(Object.keys(blank), Object.keys(appTimerState(s, 'flashcards', URLS, 0)), 'the same answer as GetFlashed\'s, apart from the ids')
  deleteSubject(s, physics.id, 1)
  assert.deepEqual(appTimerState(s, 'blank', URLS, 0).subjects.map((x) => x.name), ['Maths'])
})

test('appTimerState shows a timer Blank started on its subject as id, name and colour, with who started it and what it was doing', () => {
  const { s, maths } = linked()
  assert.deepEqual(appTimerState(s, 'blank', NO_URLS, 5000).timer, { active: false, paused: false, idle: false, elapsedMs: 0, source: null, detail: null, subject: null })
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id, detail: ' Topic  one ' }, 10_000)
  const seen = appTimerState(s, 'blank', NO_URLS, 70_000)
  assert.deepEqual(seen.timer, { active: true, paused: false, idle: false, elapsedMs: 60_000, source: 'blank', detail: 'Topic one', subject: { id: maths.id, name: 'Maths', color: '#007aff' } })
  assert.deepEqual(Object.keys(seen.timer), ['active', 'paused', 'idle', 'elapsedMs', 'source', 'detail', 'subject'])
  // The same timer is Blank's to Notes and GetFlashed too, on their own ids.
  const notes = appTimerState(s, 'notes', NO_URLS, 70_000).timer
  assert.deepEqual([notes.source, notes.subject.id, notes.subject.itemId], ['blank', maths.id, 'nb-maths'])
  assert.equal(appTimerState(s, 'flashcards', NO_URLS, 70_000).timer.subject.itemId, 'deck-maths')
})

test('Blank starts the timer by the subject id Tidal gave it, with what it was doing', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id, detail: '  Week   3 ' }, 1000)
  assert.deepEqual([s.timer.active, s.timer.subjectId, s.timer.source, s.timer.detail, s.timer.startedAt], [true, maths.id, 'blank', 'Week 3', 1000])
  appTimerAction(s, 'blank', { action: 'stop' }, 61_000)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 60)
  assert.deepEqual([s.sessions[0].source, s.sessions[0].detail, s.sessions[0].subjectId], ['blank', 'Week 3', maths.id])
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 70_000)
  assert.deepEqual([s.timer.source, s.timer.detail], ['blank', null])
  // What is sent back of the sessions is as for the others: the name and colour added, what only Tidal keeps left out.
  for (const sent of appTimerState(s, 'blank', NO_URLS, 80_000).sessions) assert.deepEqual(Object.keys(sent).sort(), ['color', 'detail', 'duration', 'endTime', 'id', 'name', 'source', 'startTime', 'subjectId'])
  assert.equal(appTimerState(s, 'blank', NO_URLS, 80_000).sessions[0].name, 'Maths')
})

test('Blank starting on a subject that is missing, deleted or no subject id is refused in the words the apps show, and nothing changes', () => {
  const { s, maths, physics } = linked()
  deleteSubject(s, physics.id, 1)
  for (const running of [false, true]) {
    if (running) appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 2)
    const before = fingerprint(s)
    for (const subjectId of ['nope', physics.id, undefined, null, '', 7, {}, ['x'], 'nb-maths', 'deck-maths']) {
      assert.throws(() => appTimerAction(s, 'blank', { action: 'start', subjectId }, 3), refuse(404, NO_SUBJECT), `${running ? 'running: ' : ''}${JSON.stringify(subjectId)}`)
    }
    assert.equal(fingerprint(s), before)
    // Another app's way of naming a subject means nothing to Blank, and Blank's way nothing to them.
    assert.throws(() => appTimerAction(s, 'blank', { action: 'start', itemId: 'nb-maths' }, 3), refuse(404, NO_SUBJECT))
    assert.throws(() => appTimerAction(s, 'notes', { action: 'start', subjectId: maths.id }, 3), refuse(404, NO_SUBJECT))
    assert.throws(() => appTimerAction(s, 'flashcards', { action: 'start', subjectId: maths.id }, 3), refuse(404, NO_SUBJECT))
    assert.equal(fingerprint(s), before)
  }
  assert.deepEqual([s.timer.active, s.timer.subjectId, s.timer.startedAt], [true, maths.id, 2])
})

test('Blank starting the same subject again carries on (resuming if paused), and a different subject ends the running session first', () => {
  const { s, maths, physics } = linked()
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 0)
  appTimerAction(s, 'blank', { action: 'pause' }, 30 * SEC)
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 40 * SEC)             // resumes: no new session
  assert.deepEqual([s.timer.paused, s.timer.startedAt, s.timer.runningSince, s.sessions.length], [false, 0, 40 * SEC, 0])
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id, detail: 'Other' }, 50 * SEC)   // already running: nothing changes
  assert.deepEqual([s.timer.runningSince, s.timer.detail], [40 * SEC, null])
  appTimerAction(s, 'blank', { action: 'start', subjectId: physics.id, detail: 'Waves' }, 100 * SEC)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].subjectId, maths.id); assert.equal(s.sessions[0].duration, 90); assert.equal(s.sessions[0].source, 'blank')
  assert.deepEqual([s.timer.subjectId, s.timer.startedAt, s.timer.source, s.timer.detail], [physics.id, 100 * SEC, 'blank', 'Waves'])
})

test('Blank starting the subject a timer from another app is on carries that timer on as the other app\'s, so Blank never takes it over', () => {
  const { s, maths, physics } = linked()
  startFromNotes(s, maths, 0)
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id, detail: 'Topic' }, 10 * SEC)
  assert.deepEqual([s.timer.source, s.timer.detail, s.timer.startedAt, s.sessions.length], ['notes', 'Week 3', 0, 0])
  appTimerAction(s, 'blank', { action: 'pause' }, 20 * SEC)
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 30 * SEC)
  assert.deepEqual([s.timer.paused, s.timer.source], [false, 'notes'])
  // On another subject it ends that session first, and the new one is Blank's.
  appTimerAction(s, 'blank', { action: 'start', subjectId: physics.id }, 60 * SEC)
  assert.deepEqual([s.sessions.length, s.sessions[0].source], [1, 'notes']); assert.equal(s.timer.source, 'blank')
})

test('pause, resume, stop and snooze from Blank act on the timer as they do from the others, and an unknown action is refused', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 0)
  appTimerAction(s, 'blank', { action: 'pause' }, 20 * SEC); assert.equal(s.timer.paused, true)
  appTimerAction(s, 'blank', { action: 'resume' }, 30 * SEC); assert.equal(s.timer.paused, false)
  appTimerAction(s, 'blank', { action: 'snooze' }, 35 * SEC)
  assert.equal(s.promptSnoozedUntil, 35 * SEC + 30 * MIN); assert.deepEqual([s.timer.active, s.timer.paused], [true, false])
  appTimerAction(s, 'blank', { action: 'stop' }, 50 * SEC)
  assert.equal(s.timer.active, false); assert.equal(s.sessions[0].duration, 40); assert.equal(s.sessions[0].subjectId, maths.id)
  for (const action of ['dance', undefined, null, 'activity']) assert.throws(() => appTimerAction(s, 'blank', { action }, 0), refuse(400, 'Unknown timer action.'), String(action))
})

test('Blank has no links: a state keeps links, removals and ignored items for Notes and GetFlashed alone', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'blank', { action: 'start', subjectId: maths.id }, 0)
  for (const field of [s.links, s.removing, s.ignored]) assert.deepEqual(Object.keys(field), ['notes', 'flashcards'])
  const loaded = normaliseState(JSON.parse(JSON.stringify(s)), 0)
  for (const field of [loaded.links, loaded.removing, loaded.ignored]) assert.deepEqual(Object.keys(field), ['notes', 'flashcards'])
})

/* ---------- What Blank reads ---------- */

test('blankStudy gives Blank the subjects and the exams that are not deleted, with the time as Tidal stores it', () => {
  const { s, maths, physics } = linked()
  const gone = addSubject(s, 'Gone', '#ff3b30', 0)
  const at = NOW + 3 * DAY + 123                                 // not a whole number of seconds
  createExam(s, { kind: 'exam', name: 'Maths final', subjectId: maths.id, at, location: 'Hall A', notes: 'Bring a calculator', durationMin: 90 }, 1)
  createExam(s, { kind: 'coursework', name: 'Essay', subjectId: physics.id, at: at + DAY, notes: 'Draft' }, 2)
  createExam(s, { name: 'No subject', at: at + 2 * DAY }, 3)
  createExam(s, { name: 'Dead', at }, 4); deleteExam(s, s.exams[3].id, 5)
  deleteSubject(s, gone.id, 6)
  const before = fingerprint(s)
  const study = blankStudy(s)
  assert.deepEqual(Object.keys(study), ['subjects', 'exams'])
  assert.deepEqual(study.subjects, [{ id: maths.id, name: 'Maths', color: '#007aff' }, { id: physics.id, name: 'Physics', color: '#34c759' }])
  assert.deepEqual(study.exams.map((e) => e.name), ['Maths final', 'Essay', 'No subject'])
  assert.deepEqual(study.exams[0], { id: s.exams[0].id, kind: 'exam', name: 'Maths final', subjectId: maths.id, at, location: 'Hall A', notes: 'Bring a calculator', durationMin: 90 })
  assert.deepEqual(study.exams[1], { id: s.exams[1].id, kind: 'coursework', name: 'Essay', subjectId: physics.id, at: at + DAY, location: '', notes: 'Draft', durationMin: null })
  assert.deepEqual(study.exams[2], { id: s.exams[2].id, kind: 'exam', name: 'No subject', subjectId: null, at: at + 2 * DAY, location: '', notes: '', durationMin: null })
  for (const exam of study.exams) assert.deepEqual(Object.keys(exam).sort(), ['at', 'durationMin', 'id', 'kind', 'location', 'name', 'notes', 'subjectId'])
  for (const subject of study.subjects) assert.deepEqual(Object.keys(subject).sort(), ['color', 'id', 'name'])
  assert.equal(study.exams[0].at, at)
  // A read: it changes nothing, and what it gives is a copy that changing leaves Tidal's own state alone.
  assert.equal(fingerprint(s), before)
  study.subjects[0].name = 'Changed'; study.exams[0].name = 'Changed'
  assert.equal(fingerprint(s), before)
})

test('blankStudy leaves out coursework marked done, and an entry saved before doneAt existed counts as not done', () => {
  const { s, maths } = linked()
  createExam(s, { kind: 'coursework', name: 'Handed in', subjectId: maths.id, at: NOW + DAY }, 1)
  createExam(s, { kind: 'coursework', name: 'Still to do', subjectId: maths.id, at: NOW + 2 * DAY }, 2)
  s.exams[0].doneAt = NOW
  delete s.exams[1].doneAt
  assert.deepEqual(blankStudy(s).exams.map((e) => e.name), ['Still to do'])
})

test('blankStudy gives an exam whose subject has since been deleted no subject, as the page does, and an empty state nothing', () => {
  const { s, maths, physics } = linked()
  createExam(s, { name: 'Maths final', subjectId: maths.id, at: NOW + DAY }, 1)
  createExam(s, { name: 'Physics paper', subjectId: physics.id, at: NOW + 2 * DAY }, 2)
  deleteSubject(s, physics.id, 3)
  assert.deepEqual(blankStudy(s).exams.map((e) => [e.name, e.subjectId]), [['Maths final', maths.id], ['Physics paper', null]])
  assert.equal(s.exams[1].subjectId, physics.id, 'Tidal keeps what it stored')
  assert.deepEqual(blankStudy(emptyState(0)), { subjects: [], exams: [] })
})

/* ---------- Settings ---------- */

test('updateSettings accepts each setting in its range and changes only what it is given', () => {
  const s = emptyState(0)
  const defaults = { ...s.settings }
  for (const dailyGoalMins of [15, 90, 720]) { updateSettings(s, { dailyGoalMins }, 1); assert.equal(s.settings.dailyGoalMins, dailyGoalMins) }
  for (const appearance of ['light', 'dark', 'auto']) { updateSettings(s, { appearance }, 1); assert.equal(s.settings.appearance, appearance) }
  for (const autoPauseMins of [0, 5, 10, 15, 20, 30, 45, 60]) { updateSettings(s, { autoPauseMins }, 1); assert.equal(s.settings.autoPauseMins, autoPauseMins) }
  for (const promptAfterMins of [1, 2, 3, 5, 10]) { updateSettings(s, { promptAfterMins }, 1); assert.equal(s.settings.promptAfterMins, promptAfterMins) }
  for (const promptEnabled of [false, true]) { updateSettings(s, { promptEnabled }, 1); assert.equal(s.settings.promptEnabled, promptEnabled) }
  for (const longSessionHours of [1, 2, 3, 4]) { updateSettings(s, { longSessionHours }, 1); assert.equal(s.settings.longSessionHours, longSessionHours) }
  updateSettings(s, { dailyGoalMins: 120, appearance: 'auto', autoPauseMins: 10, promptAfterMins: 2, longSessionHours: 3 }, 1)
  assert.deepEqual(s.settings, defaults)
  updateSettings(s, {}, 2)
  assert.deepEqual(s.settings, defaults)
})

test('updateSettings refuses what is not allowed, in these words, and changes nothing', () => {
  const s = emptyState(0)
  const defaults = { ...s.settings }
  const refused = [
    ['dailyGoalMins', [14, 721, 90.5, 'x', null, true, '', NaN, 0], 'The goal must be between 15 minutes and 12 hours.'],
    ['appearance', ['blue', 5, null, ''], 'Unknown appearance.'],
    ['autoPauseMins', [7, '5', null, -1, 61], 'Pick one of the auto-pause times.'],
    ['promptEnabled', ['yes', 1, 0, null, 'false'], 'Turn the study question on or off.'],
    ['promptAfterMins', [0, 4, 11, -1, 2.5, '5', null, 'soon'], 'Pick one of the study question times.'],
    ['longSessionHours', [0, 5, 6, 8, -2, 2.5, '3', null, true], 'Pick one of the long session times.'],
  ]
  for (const [key, values, message] of refused) {
    for (const value of values) assert.throws(() => updateSettings(s, { [key]: value }, 1), refuse(400, message), `${key} ${String(value)}`)
  }
  assert.deepEqual(s.settings, defaults); assert.equal(s.goalHistory.length, 1)
})

test('the goal history gains a row only when the goal really changes', () => {
  const s = emptyState(0)
  updateSettings(s, { dailyGoalMins: 120 }, 1)                   // the goal it already is
  updateSettings(s, { appearance: 'dark' }, 2)                   // another setting
  assert.deepEqual(s.goalHistory, [{ at: 0, mins: 120 }])
  updateSettings(s, { dailyGoalMins: 90 }, 3); updateSettings(s, { dailyGoalMins: 60, appearance: 'auto' }, 4); updateSettings(s, { dailyGoalMins: 120 }, 5)
  assert.deepEqual(s.goalHistory, [{ at: 0, mins: 120 }, { at: 3, mins: 90 }, { at: 4, mins: 60 }, { at: 5, mins: 120 }])
  assert.throws(() => updateSettings(s, { dailyGoalMins: 14 }, 6), refuse(400, 'The goal must be between 15 minutes and 12 hours.'))
  assert.equal(s.goalHistory.length, 4); assert.equal(s.settings.dailyGoalMins, 120)
})

/* ---------- What the page is sent ---------- */

test('publicState is what the page gets: the lists, the timer as it stands, and the settings', () => {
  const { s, subject } = withSubject()
  s.rev = 7
  createExam(s, { name: 'Live', at: NOW + DAY }, 1); createExam(s, { name: 'Dead', at: NOW + DAY }, 1); deleteExam(s, s.exams[1].id, 2)
  hand(s, subject, NOW - 3 * HOUR, 30)
  timerAction(s, 'start', subject.id, { source: 'flashcards', detail: 'Deck 2' }, 1000)
  const state = publicState(s, 31_000)
  assert.deepEqual(Object.keys(state), ['rev', 'subjects', 'exams', 'sessions', 'timer', 'settings', 'journey'])
  assert.equal(state.rev, 7)
  assert.deepEqual(Object.keys(state.subjects[0]), ['id', 'name', 'color', 'createdAt', 'updatedAt', 'deletedAt'])
  assert.deepEqual(state.exams.map((e) => e.name), ['Live']); assert.equal(state.sessions.length, 1)
  assert.deepEqual(state.timer, {
    active: true, paused: false, subjectId: subject.id, startedAt: 1000, elapsedMs: 30_000, source: 'flashcards', detail: 'Deck 2', idle: false,
    checkedMs: 0, checkEveryMs: 3 * HOUR,
  })
  assert.deepEqual(state.settings, s.settings); assert.equal(state.settings.longSessionHours, 3)
})

test('publicState counts a paused timer by what it had run, and an idle one as nothing', () => {
  const { s, subject } = withSubject()
  assert.deepEqual(publicState(s, 5000).timer, {
    active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false, checkedMs: 0, checkEveryMs: 3 * HOUR,
  })
  timerAction(s, 'start', subject.id, {}, 7 * SEC); timerAction(s, 'pause', null, {}, 47 * SEC)
  const { timer } = publicState(s, 500 * SEC)
  assert.deepEqual([timer.active, timer.paused, timer.elapsedMs, timer.startedAt], [true, true, 40 * SEC, 7 * SEC])
  timerAction(s, 'stop', null, {}, 60 * SEC)
  assert.equal(publicState(s, 70 * SEC).timer.startedAt, null)
})

/* ---------- The checked point ---------- */

// A timer started in Tidal at 0 on a fresh account (checks every 3 hours unless `hours` is given).
function running(hours = 3) {
  const { s, subject } = withSubject()
  if (hours !== 3) updateSettings(s, { longSessionHours: hours }, 0)
  timerAction(s, 'start', subject.id, {}, 0)
  return { s, subject }
}

test('a timer starts with nothing checked, and activity moves the checked point up to now once it has moved a minute or more', () => {
  const { s } = running()
  assert.equal(s.timer.checkedMs, 0)
  assert.equal(noteActivity(s, 59 * SEC), false, 'under a minute: nothing to save'); assert.equal(s.timer.checkedMs, 0)
  assert.equal(noteActivity(s, MIN), true, 'a minute: saved'); assert.equal(s.timer.checkedMs, MIN)
  assert.equal(noteActivity(s, MIN + 30 * SEC), false); assert.equal(s.timer.checkedMs, MIN)
  assert.equal(noteActivity(s, 2 * HOUR), true); assert.equal(s.timer.checkedMs, 2 * HOUR)
})

test('activity that wakes an idle pause moves the checked point and is saved, however little it moved', () => {
  const { s, subject } = withSubject()
  startFromNotes(s, subject, 0)
  assert.equal(noteActivity(s, 9 * MIN + 30 * SEC), true); assert.equal(s.timer.checkedMs, 9 * MIN + 30 * SEC)
  assert.equal(pauseIfIdle(s, 19 * MIN + 30 * SEC), true)           // paused as of 9.5 minutes
  assert.equal(noteActivity(s, 25 * MIN), true, 'woke it'); assert.equal(s.timer.paused, false)
  assert.equal(s.timer.checkedMs, 9 * MIN + 30 * SEC, 'the idle minutes are not counted, so there is nothing new to check')
})

test('confirm moves the checked point up to now, does nothing without a timer, and a paused timer checks what it ran', () => {
  const { s, subject } = withSubject()
  timerAction(s, 'confirm', null, {}, HOUR)
  assert.equal(s.timer.active, false); assert.equal(s.timer.checkedMs, 0)
  timerAction(s, 'start', subject.id, {}, 0)
  timerAction(s, 'confirm', null, {}, 5 * HOUR + 10 * SEC)
  assert.equal(s.timer.checkedMs, 5 * HOUR + 10 * SEC, 'to the millisecond: an answer is always saved')
  timerAction(s, 'pause', null, {}, 6 * HOUR)
  timerAction(s, 'confirm', null, {}, 8 * HOUR)
  assert.equal(s.timer.checkedMs, 6 * HOUR)
})

test('pausing and resuming keep the checked point, and a paused timer never creeps past its limit', () => {
  const { s } = running()
  timerAction(s, 'confirm', null, {}, HOUR)
  timerAction(s, 'pause', null, {}, 5 * HOUR)
  assert.equal(s.timer.checkedMs, HOUR)
  assert.equal(noteActivity(s, 6 * HOUR), false, 'a break spent in the apps moves nothing'); assert.equal(s.timer.checkedMs, HOUR)
  timerAction(s, 'resume', null, {}, 20 * HOUR)
  assert.equal(s.timer.checkedMs, HOUR, 'resume keeps it')
  timerAction(s, 'stop', null, {}, 20 * HOUR + MIN)
  assert.equal(s.sessions[0].duration, 5 * 3600 + 60); assert.equal(s.sessions[0].countedMax, 4 * 3600, 'checked 1 h, plus the 3 h interval')
})

test('a forgotten 9-hour timer checking every 3 hours counts 3 hours; answered Keep going at hour 9, all 9 count', () => {
  const forgotten = running().s
  timerAction(forgotten, 'stop', null, {}, 9 * HOUR)
  assert.equal(forgotten.sessions[0].duration, 9 * 3600); assert.equal(forgotten.sessions[0].countedMax, 3 * 3600)
  const answered = running().s
  timerAction(answered, 'confirm', null, {}, 9 * HOUR)
  timerAction(answered, 'stop', null, {}, 9 * HOUR + 20 * SEC)
  assert.equal(answered.sessions[0].countedMax, 9 * 3600 + 20)
})

test('activity after a forgotten timer has passed its limit moves nothing; only an answer counts the hours it sat', () => {
  const touched = running().s
  assert.equal(noteActivity(touched, 9 * HOUR), false, 'nothing to save'); assert.equal(touched.timer.checkedMs, 0)
  timerAction(touched, 'stop', null, {}, 9 * HOUR + MIN)
  assert.equal(touched.sessions[0].countedMax, 3 * 3600)
  const answered = running().s
  noteActivity(answered, 9 * HOUR)
  timerAction(answered, 'confirm', null, {}, 9 * HOUR + 10 * SEC)
  timerAction(answered, 'stop', null, {}, 9 * HOUR + 10 * SEC)
  assert.equal(answered.sessions[0].countedMax, 9 * 3600 + 10)
  const edge = running().s
  assert.equal(noteActivity(edge, 3 * HOUR), true, 'exactly at the limit it still counts'); assert.equal(edge.timer.checkedMs, 3 * HOUR)
  assert.equal(noteActivity(running().s, 3 * HOUR + 1), false, 'a millisecond past it does not')
})

test('waking an idle pause still works when the time before the pause is past the limit, and moves nothing', () => {
  const { s, subject } = withSubject()
  updateSettings(s, { longSessionHours: 1 }, 0)
  startFromNotes(s, subject, 0)
  s.timer.lastActivity = 2 * HOUR                                  // as if the idle clock had been kept going without a check
  assert.equal(pauseIfIdle(s, 2 * HOUR + 10 * MIN), true)
  assert.equal(noteActivity(s, 3 * HOUR), true, 'woke it, so it saves'); assert.equal(s.timer.paused, false); assert.equal(s.timer.checkedMs, 0)
})

test('six hours in Notes with steady typing all count, and the time never passes the checked point and the interval', () => {
  const { s, subject } = withSubject()
  updateSettings(s, { longSessionHours: 1 }, 0)
  startFromNotes(s, subject, 0)
  for (let at = 20 * SEC; at <= 6 * HOUR; at += 20 * SEC) {
    noteActivity(s, at)
    assert.ok(at < s.timer.checkedMs + HOUR, `limit passed at ${at / MIN} min`)
  }
  timerAction(s, 'stop', null, {}, 6 * HOUR)
  assert.equal(s.sessions[0].countedMax, 6 * 3600)
})

test('countedMax follows the interval set when the timer stops, rounded to whole seconds like the length', () => {
  for (const hours of [1, 2, 3, 4]) {
    const { s } = running(hours)
    timerAction(s, 'stop', null, {}, 10 * HOUR)
    assert.equal(s.sessions[0].countedMax, hours * 3600, String(hours))
  }
  const { s } = running()
  timerAction(s, 'stop', null, {}, 2 * HOUR + 1500)
  assert.deepEqual([s.sessions[0].duration, s.sessions[0].countedMax], [7202, 7202])
})

test('a saved Off or 6 hours that was never normalised checks as 3 and 4 hours, and the page is shown those', () => {
  for (const [saved, hours] of [[0, 3], [6, 4], [undefined, 3]]) {
    const { s, subject } = withSubject()
    s.settings.longSessionHours = saved
    timerAction(s, 'start', subject.id, {}, 0)
    const state = publicState(s, HOUR)
    assert.equal(state.timer.checkEveryMs, hours * HOUR, String(saved)); assert.equal(state.settings.longSessionHours, hours, String(saved))
    timerAction(s, 'stop', null, {}, 10 * HOUR)
    assert.equal(s.sessions[0].countedMax, hours * 3600, String(saved))
  }
})

test('publicState shows the checked point of the running timer and the interval', () => {
  const { s } = running(2)
  timerAction(s, 'confirm', null, {}, 90 * MIN)
  const { timer } = publicState(s, 2 * HOUR)
  assert.deepEqual([timer.checkedMs, timer.checkEveryMs], [90 * MIN, 2 * HOUR])
})

test('an app stopping the timer, or switching subjects, saves countedMax too, and the apps are never sent it', () => {
  const { s, maths } = linked()
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 0)
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-physics' }, 5 * HOUR)
  appTimerAction(s, 'flashcards', { action: 'stop' }, 10 * HOUR)
  assert.deepEqual(s.sessions.map((x) => x.countedMax), [3 * 3600, 3 * 3600]); assert.equal(s.sessions[0].subjectId, maths.id)
  const reply = appTimerState(s, 'notes', NO_URLS, 10 * HOUR)
  for (const sent of reply.sessions) assert.deepEqual(Object.keys(sent).sort(), ['color', 'detail', 'duration', 'endTime', 'id', 'name', 'source', 'startTime', 'subjectId'])
  appTimerAction(s, 'notes', { action: 'start', itemId: 'nb-maths' }, 11 * HOUR)
  assert.deepEqual(Object.keys(appTimerState(s, 'notes', NO_URLS, 12 * HOUR).timer), ['active', 'paused', 'idle', 'elapsedMs', 'source', 'detail', 'subject'])
})

test('normaliseState gives a timer saved before the checks nothing checked, and keeps a saved checked point', () => {
  const old = normaliseState({ timer: { active: true, paused: false, subjectId: 'x', startedAt: 1, runningSince: 1, accumulated: 0 } }, 50)
  assert.equal(old.timer.checkedMs, 0)
  const kept = normaliseState({ timer: { active: true, paused: true, subjectId: 'x', startedAt: 1, runningSince: null, accumulated: HOUR, checkedMs: 30 * MIN } }, 50)
  assert.equal(kept.timer.checkedMs, 30 * MIN)
})

/* ---------- The module itself ---------- */

test('study.mjs exports the functions the server works with, and nothing else', async () => {
  const names = Object.keys(await import('../server/study.mjs')).sort()
  assert.deepEqual(names, [
    'addManualSession', 'addSubject', 'appTimerAction', 'appTimerState', 'blankStudy', 'blankSubject', 'canIdlePause', 'cardsForDeck', 'clearSessions', 'createExam', 'deleteExam', 'deleteSession',
    'deleteSubject', 'emptyState', 'noteActivity', 'noteSubjects', 'normaliseState', 'pauseIfIdle', 'publicState', 'reconcile', 'reconcileExams', 'timerAction', 'updateExam',
    'updateSession', 'updateSettings', 'updateSubject',
  ].sort())
})

test('the study logic never reads the clock: every time is passed in', () => {
  const source = fs.readFileSync(new URL('../server/study.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /Date\.now|new Date|performance\.now|hrtime/)
})
