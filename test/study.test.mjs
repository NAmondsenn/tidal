import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  emptyState, normaliseState, addSubject, updateSubject, deleteSubject, reconcile, reconcileExams, createExam, updateExam, deleteExam,
  addManualSession, deleteSession, clearSessions, timerAction, noteActivity, pauseIfIdle, appTimerState, appTimerAction, updateSettings, publicState,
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
const STOP_FIRST = 'Stop the timer first, then add this session.'
const OVERLAP = 'That overlaps a session you already have.'
const LENGTH = 'The length must be a whole number of minutes from 1 to 1440.'
const SUBJECT_FIRST = 'Pick a subject first.'

// A new state with one subject in it, made at time 0.
function withSubject(name = 'Maths') {
  const s = emptyState(0)
  return { s, subject: addSubject(s, name, null, 0) }
}
const liveNames = (s) => s.subjects.filter((x) => !x.deletedAt).map((x) => x.name)
const liveExams = (s) => s.exams.filter((e) => !e.deletedAt)
// A session added by hand for `mins` minutes from `start`.
const hand = (s, subject, start, mins, now = NOW) => addManualSession(s, { subjectId: subject.id, startTime: start, durationMins: mins }, now)
// A started session from Notes, as the Notes app starts one.
const startFromNotes = (s, subject, at) => timerAction(s, 'start', subject.id, { source: 'notes', detail: 'Week 3' }, at)

/* ---------- State ---------- */

test('emptyState is the defaults of today, plus a goal history and the import time', () => {
  const s = emptyState(7)
  assert.equal(s.rev, 0); assert.equal(s.promptSnoozedUntil, 0); assert.equal(s.importedAt, null)
  assert.deepEqual([s.subjects, s.exams, s.sessions], [[], [], []])
  assert.deepEqual(s.links, { notes: {}, flashcards: {} }); assert.deepEqual(s.removing, { notes: [], flashcards: [] }); assert.deepEqual(s.ignored, { notes: [], flashcards: [] })
  assert.deepEqual(s.settings, { dailyGoalMins: 120, appearance: 'light', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2 })
  assert.deepEqual(s.timer, { active: false, paused: false, subjectId: null, startedAt: null, runningSince: null, accumulated: 0, source: null, detail: null, lastActivity: null, idle: false })
  assert.deepEqual(s.goalHistory, [{ at: 7, mins: 120 }])
})

test('two empty states share nothing, so one account never sees what another changes', () => {
  const a = emptyState(0), b = emptyState(0)
  a.subjects.push({}); a.exams.push({}); a.sessions.push({}); a.links.notes.x = 'y'; a.removing.notes.push('z'); a.ignored.flashcards.push('w')
  a.settings.appearance = 'dark'; a.timer.active = true; a.goalHistory.push({ at: 1, mins: 1 })
  assert.deepEqual([b.subjects, b.exams, b.sessions], [[], [], []]); assert.deepEqual(b.links, { notes: {}, flashcards: {} })
  assert.deepEqual(b.removing, { notes: [], flashcards: [] }); assert.deepEqual(b.ignored, { notes: [], flashcards: [] })
  assert.equal(b.settings.appearance, 'light'); assert.equal(b.timer.active, false); assert.equal(b.goalHistory.length, 1)
})

test('normaliseState fills in what an old data file lacks and keeps what it has, starting the goal history with the goal it had', () => {
  // A file from before the pop-up, the exams and the goal history.
  const s = normaliseState({ rev: 3, subjects: [{ id: 's1', name: 'Maths' }], settings: { dailyGoalMins: 90, appearance: 'dark', autoPauseMins: 15 } }, 50)
  assert.equal(s.rev, 3); assert.equal(s.subjects.length, 1)
  assert.deepEqual(s.settings, { dailyGoalMins: 90, appearance: 'dark', autoPauseMins: 15, promptEnabled: true, promptAfterMins: 2 })
  assert.deepEqual(s.exams, []); assert.equal(s.promptSnoozedUntil, 0); assert.deepEqual(s.sessions, []); assert.equal(s.importedAt, null)
  assert.deepEqual(s.links, { notes: {}, flashcards: {} })
  assert.deepEqual(s.goalHistory, [{ at: 50, mins: 90 }])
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

test('createExam trims the text, takes the subject, and stamps the time', () => {
  const { s, subject } = withSubject()
  createExam(s, { name: '  Physics  ', at: NOW + DAY, location: ' Room 1 ', notes: ' n ', durationMin: 120, subjectId: subject.id }, 1234)
  const [exam] = s.exams
  assert.match(exam.id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...exam, id: undefined }, {
    id: undefined, kind: 'exam', name: 'Physics', subjectId: subject.id, at: NOW + DAY, location: 'Room 1', notes: 'n', durationMin: 120, createdAt: 1234, updatedAt: 1234, deletedAt: null,
  })
  createExam(s, { name: 'Bare', at: NOW + DAY }, 1)
  assert.deepEqual([s.exams[1].kind, s.exams[1].subjectId, s.exams[1].location, s.exams[1].notes, s.exams[1].durationMin], ['exam', null, '', '', null])
})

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

test('exam limits are inclusive, and coursework has no place or length', () => {
  const s = emptyState(0); const at = NOW + DAY
  createExam(s, { name: 'n'.repeat(200), at, location: 'l'.repeat(200), notes: 'n'.repeat(2000), durationMin: 1440 }, 1)
  createExam(s, { name: 'zero', at, durationMin: 0 }, 2)
  assert.equal(s.exams.length, 2); assert.equal(s.exams[1].durationMin, 0)
  createExam(s, { kind: 'coursework', name: 'Essay', at, location: 'Library', durationMin: 60 }, 3)
  assert.equal(s.exams[2].kind, 'coursework'); assert.equal(s.exams[2].location, ''); assert.equal(s.exams[2].durationMin, null)
})

test('an exam can only be given a subject that is still there', () => {
  const { s, subject } = withSubject(); const gone = addSubject(s, 'Gone', null, 0)
  deleteSubject(s, gone.id, 1)
  assert.throws(() => createExam(s, { name: 'x', at: NOW, subjectId: gone.id }, 1), refuse(400, 'Unknown subject.'))
  createExam(s, { name: 'Chem exam', at: NOW, subjectId: subject.id }, 1)
  const exam = s.exams[0]
  assert.equal(exam.subjectId, subject.id)
  assert.throws(() => updateExam(s, exam.id, { subjectId: 'no-such-subject' }, 2), refuse(400, 'Unknown subject.'))
  updateExam(s, exam.id, { subjectId: null }, 2)
  assert.equal(exam.subjectId, null)
})

test('an edit drops the subject of an exam when that subject has since been deleted, and keeps it otherwise', () => {
  const { s, subject } = withSubject(); const other = addSubject(s, 'Physics', null, 0)
  createExam(s, { name: 'A', at: NOW, subjectId: subject.id }, 1); createExam(s, { name: 'B', at: NOW, subjectId: other.id }, 1)
  deleteSubject(s, subject.id, 2)
  for (const exam of s.exams) updateExam(s, exam.id, { notes: 'edited' }, 3)
  assert.deepEqual(s.exams.map((e) => e.subjectId), [null, other.id])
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

test('updateExam checks the whole exam as it would be, and changes nothing when it refuses', () => {
  const s = emptyState(0); createExam(s, { name: 'Physics', at: NOW + DAY }, 1000)
  const exam = s.exams[0]
  assert.throws(() => updateExam(s, exam.id, { name: '' }, 2000), refuse(400, 'Give it a name.'))
  assert.throws(() => updateExam(s, exam.id, { at: 0 }, 2000), refuse(400, 'Give it a date and time.'))
  assert.throws(() => updateExam(s, exam.id, { notes: 'changed', kind: 'quiz' }, 2000), refuse(400, 'Kind must be exam or coursework.'))
  assert.equal(exam.name, 'Physics'); assert.equal(exam.notes, ''); assert.equal(exam.updatedAt, 1000)
  assert.throws(() => updateExam(s, 'nope', { name: 'x' }, 2000), refuse(404, 'Exam not found.'))
})

test('an exam turned into coursework loses its place and length, and they stay clear', () => {
  const s = emptyState(0); createExam(s, { name: 'Switch', at: NOW + DAY, location: 'Hall', durationMin: 30 }, 1)
  const exam = s.exams[0]
  updateExam(s, exam.id, { kind: 'coursework' }, 2)
  assert.deepEqual([exam.kind, exam.location, exam.durationMin], ['coursework', '', null])
  updateExam(s, exam.id, { location: 'Hall', durationMin: 30 }, 3)
  assert.deepEqual([exam.location, exam.durationMin], ['', null])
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

// An exam as GetFlashed sends it.
const fromApp = (over = {}) => ({
  id: 'fc-1', kind: 'exam', name: 'Maths final', subjectItemId: null, at: NOW + 30 * DAY,
  location: 'Hall A', notes: 'Bring a calculator', durationMin: 90, createdAt: 1000, updatedAt: 2000, ...over,
})

test('reconcileExams adopts a new item as it is, and finds its subject through the deck link', () => {
  const { s, subject } = withSubject('Biology')
  s.links.flashcards[subject.id] = 'deck-1'
  const { actions, changed } = reconcileExams(s, { items: [fromApp({ id: 'adopt-1', name: 'Bio exam', subjectItemId: 'deck-1', createdAt: 111, updatedAt: 222 })] }, NOW)
  assert.deepEqual(actions, noActions()); assert.equal(changed, true)
  const [stored] = s.exams
  assert.equal(stored.id, 'adopt-1'); assert.equal(stored.name, 'Bio exam'); assert.equal(stored.subjectId, subject.id)
  assert.equal(stored.createdAt, 111); assert.equal(stored.updatedAt, 222); assert.equal(stored.location, 'Hall A'); assert.equal(stored.deletedAt, null)
})

test('reconcileExams gives an exam no subject when its deck matches none, or only a deleted subject', () => {
  const { s, subject } = withSubject()
  s.links.flashcards[subject.id] = 'deck-1'
  const subjectOfExam = () => s.exams.find((e) => e.id === 'tr-1').subjectId
  reconcileExams(s, { items: [fromApp({ id: 'tr-1', subjectItemId: 'unknown-deck', updatedAt: 9000 })] }, NOW)
  assert.equal(subjectOfExam(), null)
  reconcileExams(s, { items: [fromApp({ id: 'tr-1', subjectItemId: 'deck-1', updatedAt: 9001 })] }, NOW)
  assert.equal(subjectOfExam(), subject.id)
  deleteSubject(s, subject.id, 1)
  reconcileExams(s, { items: [fromApp({ id: 'tr-1', subjectItemId: 'deck-1', updatedAt: 9002 })] }, NOW)
  assert.equal(subjectOfExam(), null)
})

test('reconcileExams offers the app an exam it lacks, with the deck id where the subject id was', () => {
  const { s, subject } = withSubject()
  s.links.flashcards[subject.id] = 'deck-1'
  createExam(s, { name: 'History exam', at: NOW + DAY, subjectId: subject.id }, 1000)
  const { actions, changed } = reconcileExams(s, { items: [] }, NOW)
  assert.equal(actions.create.length, 1); assert.deepEqual([actions.update, actions.remove], [[], []]); assert.equal(changed, false)
  const [created] = actions.create
  assert.equal(created.name, 'History exam'); assert.equal(created.subjectItemId, 'deck-1')
  assert.deepEqual(Object.keys(created).sort(), ['at', 'createdAt', 'durationMin', 'id', 'kind', 'location', 'name', 'notes', 'subjectItemId', 'updatedAt'])
})

test('reconcileExams lets the newest updatedAt win each way, and a tie changes nothing', () => {
  const s = emptyState(0); createExam(s, { name: 'Tidal first', at: NOW + DAY }, 5000)
  const [mine] = s.exams
  // The app's copy is older: Tidal's is sent back, and nothing changes here.
  let r = reconcileExams(s, { items: [fromApp({ id: mine.id, name: 'Old name', updatedAt: 4500 })] }, NOW)
  assert.equal(r.actions.update.length, 1); assert.equal(r.actions.update[0].id, mine.id); assert.equal(r.actions.update[0].name, 'Tidal first'); assert.equal(r.actions.update[0].updatedAt, 5000)
  assert.deepEqual([r.actions.create, r.actions.remove], [[], []]); assert.equal(r.changed, false); assert.equal(mine.name, 'Tidal first')
  // The app's copy is newer: Tidal takes it, keeps its own createdAt, and says nothing.
  r = reconcileExams(s, { items: [fromApp({ id: mine.id, name: 'App edit', at: NOW + 2 * DAY, updatedAt: 9000, createdAt: 1 })] }, NOW)
  assert.deepEqual(r.actions, noActions()); assert.equal(r.changed, true)
  assert.equal(mine.name, 'App edit'); assert.equal(mine.at, NOW + 2 * DAY); assert.equal(mine.updatedAt, 9000); assert.equal(mine.createdAt, 5000)
  // The same time: Tidal's copy stays and nothing is said, round after round.
  for (let round = 0; round < 2; round++) {
    r = reconcileExams(s, { items: [fromApp({ id: mine.id, name: 'Tie edit', updatedAt: 9000 })] }, NOW)
    assert.deepEqual(r.actions, noActions()); assert.equal(r.changed, false); assert.equal(mine.name, 'App edit')
  }
})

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

test('reconcileExams remembers a deletion of an exam it never saw, so that exam can not be adopted later', () => {
  const s = emptyState(0)
  reconcileExams(s, { items: [], deleted: [{ id: 'never-seen', at: 7000 }] }, 8000)
  const [tomb] = s.exams
  assert.equal(tomb.id, 'never-seen'); assert.equal(tomb.deletedAt, 7000); assert.equal(tomb.updatedAt, 7000); assert.equal(tomb.name, '')
  const again = reconcileExams(s, { items: [fromApp({ id: 'never-seen', updatedAt: 7000 })] }, 8000)
  assert.deepEqual(again.actions, { create: [], update: [], remove: ['never-seen'] }); assert.equal(liveExams(s).length, 0)
})

test('reconcileExams keeps an exam that was edited after the app deleted it, and revives one the app edits after it was deleted here', () => {
  const s = emptyState(0); createExam(s, { name: 'Edited later', at: NOW + DAY }, 4000); createExam(s, { name: 'Gone then back', at: NOW + DAY }, 4000)
  const [mine, gone] = s.exams
  const kept = reconcileExams(s, { items: [], deleted: [{ id: mine.id, at: mine.updatedAt - 1 }] }, 6000)
  assert.equal(kept.actions.create.some((c) => c.id === mine.id && c.name === 'Edited later'), true); assert.equal(mine.deletedAt, null)
  deleteExam(s, gone.id, 6000)
  const deletedAt = gone.deletedAt
  const revived = reconcileExams(s, { items: [fromApp({ id: mine.id, name: 'Edited later', updatedAt: mine.updatedAt }), fromApp({ id: gone.id, name: 'Revived', updatedAt: deletedAt + 1 })] }, 7000)
  assert.deepEqual(revived.actions, noActions())
  assert.equal(gone.deletedAt, null); assert.equal(gone.name, 'Revived'); assert.equal(gone.updatedAt, deletedAt + 1)
})

test('reconcileExams tells the app to remove an exam deleted here, until the app has', () => {
  const s = emptyState(0); createExam(s, { name: 'Remove me', at: NOW + DAY }, 1000)
  const [exam] = s.exams; const wasUpdated = exam.updatedAt
  deleteExam(s, exam.id, 3000)
  // The app's copy has the old time, or the time of the deletion: either way it is removed.
  for (const updatedAt of [wasUpdated, exam.deletedAt]) {
    assert.deepEqual(reconcileExams(s, { items: [fromApp({ id: exam.id, updatedAt })] }, 4000).actions, { create: [], update: [], remove: [exam.id] })
  }
  assert.equal(exam.deletedAt, 3000)
  assert.deepEqual(reconcileExams(s, { items: [] }, 4000).actions, noActions())
})

test('reconcileExams forgets tombstones after 90 days, counted from the time it is given', () => {
  const s = emptyState(0)
  const tomb = (id, deletedAt) => ({ id, kind: 'exam', name: 'x', subjectId: null, at: 1, location: '', notes: '', durationMin: null, createdAt: 1, updatedAt: deletedAt, deletedAt })
  s.exams = [tomb('old', NOW - 91 * DAY), tomb('edge', NOW - 90 * DAY), tomb('new', NOW - 89 * DAY)]
  const { changed } = reconcileExams(s, { items: [] }, NOW)
  assert.deepEqual(s.exams.map((e) => e.id), ['new']); assert.equal(changed, true)
})

test('reconcileExams skips what can not be an exam without stopping the round', () => {
  const s = emptyState(0)
  const bad = [
    fromApp({ id: 'bad-name', name: '   ' }), fromApp({ id: 'bad-long', name: 'x'.repeat(201) }), fromApp({ id: 'bad-at', at: 0 }), fromApp({ id: 'bad-at2', at: 'tomorrow' }),
    fromApp({ id: 'bad-kind', kind: 'quiz' }), fromApp({ id: 'bad-dur', durationMin: 5000 }), fromApp({ id: 'bad-upd', updatedAt: 0 }), fromApp({ id: 'bad-loc', location: 'l'.repeat(201) }),
    null, 'text', { name: 'no id', at: NOW + DAY, updatedAt: 5 },
  ]
  const r = reconcileExams(s, { items: [...bad, fromApp({ id: 'good-1', updatedAt: 3000 })] }, NOW)
  assert.deepEqual(r.actions, noActions()); assert.deepEqual(s.exams.map((e) => e.id), ['good-1'])
  // Entries in `deleted` that are not usable are skipped as well.
  const gone = [null, { id: 'x', at: 0 }, { id: 5, at: 5 }, { id: 'bad-del', at: Infinity }, { id: 'ok-del', at: NOW - 5 }]
  reconcileExams(s, { items: [fromApp({ id: 'good-1', updatedAt: 3000 })], deleted: gone }, NOW)
  const ids = s.exams.map((e) => e.id)
  assert.equal(ids.includes('ok-del'), true); assert.equal(ids.includes('bad-del') || ids.includes('x'), false)
})

test('reconcileExams says nothing and needs no saving when nothing differs, and copes with a body that is not what it should be', () => {
  const s = emptyState(0)
  assert.equal(reconcileExams(s, { items: [fromApp({ id: 'quiet-1', updatedAt: 4000 })] }, NOW).changed, true)
  const again = reconcileExams(s, { items: [fromApp({ id: 'quiet-1', updatedAt: 4000 })] }, NOW)
  assert.deepEqual(again.actions, noActions()); assert.equal(again.changed, false)
  for (const body of [{}, { items: 'x', deleted: 5 }, { items: null, deleted: null }]) assert.equal(reconcileExams(s, body, NOW).changed, false)
  assert.equal(s.exams.length, 1)
})

/* ---------- Sessions ---------- */

test('addManualSession adds a session that ends when its length is up', () => {
  const { s, subject } = withSubject()
  const startTime = NOW - HOUR - 45 * MIN
  hand(s, subject, startTime, 45)
  assert.equal(s.sessions.length, 1)
  assert.match(s.sessions[0].id, /^[0-9a-f-]{36}$/)
  assert.deepEqual({ ...s.sessions[0], id: undefined }, { id: undefined, subjectId: subject.id, startTime, endTime: startTime + 45 * MIN, duration: 45 * 60, source: 'manual', detail: null })
})

test('addManualSession needs a subject that is there, a start time and a length in whole minutes', () => {
  const { s, subject } = withSubject(); const ok = { subjectId: subject.id, startTime: NOW - HOUR, durationMins: 30 }
  const gone = addSubject(s, 'Gone', null, 0); deleteSubject(s, gone.id, 1)
  for (const subjectId of [undefined, null, 'nope', 5, gone.id]) assert.throws(() => addManualSession(s, { ...ok, subjectId }, NOW), refuse(400, SUBJECT_FIRST), String(subjectId))
  for (const startTime of [0, -5, 'now', null, undefined, NaN, Infinity]) assert.throws(() => addManualSession(s, { ...ok, startTime }, NOW), refuse(400, 'Give it a start time.'), String(startTime))
  for (const durationMins of [0, 1.5, '30', null, undefined, -3, 1441]) assert.throws(() => addManualSession(s, { ...ok, durationMins }, NOW), refuse(400, LENGTH), String(durationMins))
  assert.equal(s.sessions.length, 0)
})

test('a session can be 1 to 1440 minutes long', () => {
  const { s, subject } = withSubject()
  hand(s, subject, NOW - 5 * DAY, 1440); hand(s, subject, NOW - 2 * DAY, 1)
  for (const mins of [1441, 0]) assert.throws(() => hand(s, subject, NOW - 3 * DAY, mins), refuse(400, LENGTH))
  assert.equal(s.sessions.length, 2)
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

test('addManualSession refuses time that overlaps a session already recorded, but lets sessions touch', () => {
  const { s, subject } = withSubject()
  const first = NOW - 4 * HOUR                  // 4 h ago to 3 h ago
  hand(s, subject, first, 60)
  const overlapping = [[first + 10 * MIN, 10], [first - 30 * MIN, 40], [first + 50 * MIN, 30], [first - HOUR, 180], [first, 60]]
  for (const [start, mins] of overlapping) assert.throws(() => hand(s, subject, start, mins), refuse(409, OVERLAP), `${(start - first) / MIN} min for ${mins}`)
  assert.equal(s.sessions.length, 1)
  hand(s, subject, first - 30 * MIN, 30); hand(s, subject, first + 60 * MIN, 30)
  assert.equal(s.sessions.length, 3)
})

test('addManualSession fits nothing into the span of a running timer', () => {
  const { s, subject } = withSubject()
  const startedAt = NOW - 2 * HOUR
  timerAction(s, 'start', subject.id, {}, startedAt)
  assert.throws(() => hand(s, subject, startedAt + 10 * MIN, 30), refuse(409, STOP_FIRST))   // inside it
  assert.throws(() => hand(s, subject, startedAt - 30 * MIN, 45), refuse(409, STOP_FIRST))   // across its start
  hand(s, subject, startedAt - 30 * MIN, 30)                                                  // before it, even touching, is fine
  assert.equal(s.sessions.length, 1); assert.equal(s.timer.active, true)
})

test('a paused timer also has to be stopped first, and then an entry fits the time it was paused', () => {
  const { s, subject } = withSubject()
  const startedAt = NOW - 3 * HOUR
  timerAction(s, 'start', subject.id, {}, startedAt); timerAction(s, 'pause', null, {}, startedAt + HOUR)   // 1 h counted of the 3 h
  const entry = [subject, startedAt + 30 * MIN, 30]
  assert.throws(() => hand(s, ...entry), refuse(409, STOP_FIRST)); assert.equal(s.sessions.length, 0)
  timerAction(s, 'stop', null, {}, NOW)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 3600)
  hand(s, ...entry)
  assert.equal(s.sessions.length, 2)
})

// A stored timer session over `spanMs` ending an hour ago, of which `countedMs` were studied: the rest was paused.
function withTimerSession(spanMs, countedMs) {
  const { s, subject } = withSubject()
  const endTime = NOW - HOUR
  s.sessions.push({ id: 'timer-1', subjectId: subject.id, startTime: endTime - spanMs, endTime, duration: countedMs / 1000, source: null, detail: null })
  return { s, subject, timer: s.sessions[0] }
}
const totalSecs = (s) => s.sessions.reduce((sum, x) => sum + x.duration, 0)

test('an entry that fits the paused gap of a timed session is accepted, and nothing is counted twice', () => {
  const { s, subject, timer } = withTimerSession(2 * HOUR, HOUR)   // 1 h of gap
  hand(s, subject, timer.startTime + 20 * MIN, 30)
  assert.equal(totalSecs(s), 90 * 60, '1 h timed plus 30 min by hand')
  hand(s, subject, timer.startTime + 60 * MIN, 30)                 // exactly as long as what was left
  assert.equal(s.sessions.length, 3)
})

test('an entry bigger than the gap is refused, and only the part inside the timed session counts', () => {
  const { s, subject, timer } = withTimerSession(2 * HOUR, HOUR)
  assert.throws(() => hand(s, subject, timer.startTime + 10 * MIN, 61), refuse(409, OVERLAP))
  hand(s, subject, timer.startTime - 30 * MIN, 90)                 // 90 min that starts 30 min before it overlaps by 60
  assert.equal(s.sessions.length, 2)
})

test('a timed session with no pauses allows no overlap at all', () => {
  const { s, subject, timer } = withTimerSession(HOUR, HOUR)
  assert.throws(() => hand(s, subject, timer.startTime + 10 * MIN, 1), refuse(409, OVERLAP))
})

test('two entries that each fit the gap but not together: the second is refused, and entries by hand stay strict with each other', () => {
  const { s, subject, timer } = withTimerSession(2 * HOUR, HOUR)
  hand(s, subject, timer.startTime + 5 * MIN, 40)
  assert.throws(() => hand(s, subject, timer.startTime + 60 * MIN, 40), refuse(409, OVERLAP))
  assert.throws(() => hand(s, subject, timer.startTime + 30 * MIN, 5), refuse(409, OVERLAP))
  assert.equal(s.sessions.length, 2)
})

test('sessions stay in end-time order, however they arrive', () => {
  const { s, subject } = withSubject()
  for (const [start, mins] of [[NOW - 2 * HOUR, 30], [NOW - 6 * HOUR, 30], [NOW - 4 * HOUR, 30]]) hand(s, subject, start, mins)
  const ends = s.sessions.map((x) => x.endTime)
  assert.deepEqual(ends, [...ends].sort((a, b) => a - b)); assert.equal(ends[0], NOW - 6 * HOUR + 30 * MIN)
  // A hand entry may end up to a minute ahead of the clock, so a timer stopped now ends before it.
  s.sessions.push({ id: 'ahead', subjectId: subject.id, startTime: NOW - 29 * MIN, endTime: NOW + 30 * SEC, duration: 1770, source: 'manual', detail: null })
  timerAction(s, 'start', subject.id, {}, NOW - 20 * MIN); timerAction(s, 'stop', null, {}, NOW)
  assert.deepEqual(s.sessions.slice(-2).map((x) => x.source), [null, 'manual'])
})

test('only a session added by hand can be deleted', () => {
  const { s, subject } = withSubject()
  hand(s, subject, NOW - 3 * HOUR, 30)
  s.sessions.push({ id: 'timer-1', subjectId: subject.id, startTime: NOW - HOUR, endTime: NOW - 30 * MIN, duration: 1800, source: null, detail: null })
  assert.throws(() => deleteSession(s, 'timer-1'), refuse(403, 'Only sessions you added by hand can be deleted.'))
  assert.throws(() => deleteSession(s, 'nope'), refuse(404, 'Session not found.'))
  assert.equal(s.sessions.length, 2)
  deleteSession(s, s.sessions[0].id)
  assert.deepEqual(s.sessions.map((x) => x.id), ['timer-1'])
})

test('clearSessions deletes every session, timed ones too, and nothing else', () => {
  const { s, subject } = withSubject()
  hand(s, subject, NOW - 3 * HOUR, 30)
  s.sessions.push({ id: 'timer-1', subjectId: subject.id, startTime: NOW - HOUR, endTime: NOW - 30 * MIN, duration: 1800, source: null, detail: null })
  createExam(s, { name: 'Exam', at: NOW + DAY }, 1); timerAction(s, 'start', subject.id, {}, NOW - MIN)
  clearSessions(s)
  assert.deepEqual(s.sessions, []); assert.equal(s.subjects.length, 1); assert.equal(s.exams.length, 1); assert.equal(s.timer.active, true)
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
  assert.equal(noteActivity(s, 4 * MIN), false)                  // typing in an app moves the idle clock on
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

/* ---------- Settings ---------- */

test('updateSettings accepts each setting in its range and changes only what it is given', () => {
  const s = emptyState(0)
  const defaults = { ...s.settings }
  for (const dailyGoalMins of [15, 90, 720]) { updateSettings(s, { dailyGoalMins }, 1); assert.equal(s.settings.dailyGoalMins, dailyGoalMins) }
  for (const appearance of ['light', 'dark', 'auto']) { updateSettings(s, { appearance }, 1); assert.equal(s.settings.appearance, appearance) }
  for (const autoPauseMins of [0, 5, 10, 15, 20, 30, 45, 60]) { updateSettings(s, { autoPauseMins }, 1); assert.equal(s.settings.autoPauseMins, autoPauseMins) }
  for (const promptAfterMins of [1, 2, 3, 5, 10]) { updateSettings(s, { promptAfterMins }, 1); assert.equal(s.settings.promptAfterMins, promptAfterMins) }
  for (const promptEnabled of [false, true]) { updateSettings(s, { promptEnabled }, 1); assert.equal(s.settings.promptEnabled, promptEnabled) }
  updateSettings(s, { dailyGoalMins: 120, appearance: 'light', autoPauseMins: 10, promptAfterMins: 2 }, 1)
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
  assert.deepEqual(Object.keys(state), ['rev', 'subjects', 'exams', 'sessions', 'timer', 'settings'])
  assert.equal(state.rev, 7)
  assert.deepEqual(Object.keys(state.subjects[0]), ['id', 'name', 'color', 'createdAt', 'updatedAt', 'deletedAt'])
  assert.deepEqual(state.exams.map((e) => e.name), ['Live']); assert.equal(state.sessions.length, 1)
  assert.deepEqual(state.timer, { active: true, paused: false, subjectId: subject.id, elapsedMs: 30_000, source: 'flashcards', detail: 'Deck 2', idle: false })
  assert.deepEqual(state.settings, s.settings)
})

test('publicState counts a paused timer by what it had run, and an idle one as nothing', () => {
  const { s, subject } = withSubject()
  assert.deepEqual(publicState(s, 5000).timer, { active: false, paused: false, subjectId: null, elapsedMs: 0, source: null, detail: null, idle: false })
  timerAction(s, 'start', subject.id, {}, 0); timerAction(s, 'pause', null, {}, 40 * SEC)
  const { timer } = publicState(s, 500 * SEC)
  assert.deepEqual([timer.active, timer.paused, timer.elapsedMs], [true, true, 40 * SEC])
})

/* ---------- The module itself ---------- */

test('study.mjs exports the functions the server works with, and nothing else', async () => {
  const names = Object.keys(await import('../server/study.mjs')).sort()
  assert.deepEqual(names, [
    'addManualSession', 'addSubject', 'appTimerAction', 'appTimerState', 'clearSessions', 'createExam', 'deleteExam', 'deleteSession', 'deleteSubject',
    'emptyState', 'noteActivity', 'normaliseState', 'pauseIfIdle', 'publicState', 'reconcile', 'reconcileExams', 'timerAction', 'updateExam', 'updateSettings', 'updateSubject',
  ].sort())
})

test('the study logic never reads the clock: every time is passed in', () => {
  const source = fs.readFileSync(new URL('../server/study.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /Date\.now|new Date|performance\.now|hrtime/)
})
