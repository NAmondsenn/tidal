import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { startServer } from './helpers.mjs'

const SNOOZE = 30 * 60_000
let t
afterEach(async () => { await t.stop() })

// What an app sees: any accepted internal call replies with the timer as that app sees it.
const seenBy = async (app) => (await t.internal('/timer', { app, action: 'activity' })).body

test('defaults for an old data file', async () => {
  // A data file from before the pop-up: no prompt settings, no snooze.
  t = await startServer({ seed: { rev: 3, settings: { dailyGoalMins: 90, appearance: 'dark', autoPauseMins: 15 } } })
  const seen = await seenBy('notes')
  assert.deepEqual(seen.prompt, { enabled: true, afterMins: 2, snoozedUntil: 0 })
  const state = (await t.api('GET', '/state')).body
  assert.equal(state.settings.promptEnabled, true)
  assert.equal(state.settings.promptAfterMins, 2)
  assert.equal(state.settings.dailyGoalMins, 90, 'saved settings are kept')
})

test('invalid minutes rejected', async () => {
  t = await startServer()
  for (const promptAfterMins of [0, 4, 11, -1, 2.5, '5', null, 'soon']) {
    const res = await t.api('PATCH', '/settings', { promptAfterMins })
    assert.equal(res.status, 400, JSON.stringify(promptAfterMins))
  }
  for (const promptEnabled of ['yes', 1, 0, null, 'false']) {
    const res = await t.api('PATCH', '/settings', { promptEnabled })
    assert.equal(res.status, 400, JSON.stringify(promptEnabled))
  }
  assert.deepEqual((await seenBy('notes')).prompt, { enabled: true, afterMins: 2, snoozedUntil: 0 }, 'nothing changed')

  for (const promptAfterMins of [1, 2, 3, 5, 10]) {
    const res = await t.api('PATCH', '/settings', { promptAfterMins })
    assert.equal(res.status, 200)
    assert.equal(res.body.settings.promptAfterMins, promptAfterMins)
  }
  const off = await t.api('PATCH', '/settings', { promptEnabled: false })
  assert.equal(off.status, 200)
  assert.deepEqual((await seenBy('flashcards')).prompt, { enabled: false, afterMins: 10, snoozedUntil: 0 })
  assert.equal(t.readState().settings.promptEnabled, false, 'saved to disk')
})

test('snooze applies to both apps', async () => {
  t = await startServer()
  const before = Date.now()
  const res = await t.internal('/timer', { app: 'notes', action: 'snooze' })
  assert.equal(res.status, 200)
  const until = res.body.prompt.snoozedUntil
  assert.ok(until >= before + SNOOZE && until <= Date.now() + SNOOZE, 'about 30 minutes from now, as absolute ms')
  assert.equal((await seenBy('flashcards')).prompt.snoozedUntil, until, 'the other app sees the same time')
  assert.equal(t.readState().promptSnoozedUntil, until, 'kept on disk so it survives a restart')
})

test('snooze leaves the timer alone', async () => {
  // An idle-paused session from Notes: a snooze is not activity, so it must not resume it.
  const seed = {
    subjects: [{ id: 's1', name: 'Maths', color: '#ff0000', createdAt: 1, updatedAt: 1, deletedAt: null }],
    timer: { active: true, paused: true, idle: true, subjectId: 's1', source: 'notes', startedAt: Date.now() - 600_000, accumulated: 300_000, runningSince: null, lastActivity: 1234 },
  }
  t = await startServer({ seed })
  const timerBefore = t.readState().timer
  const res = await t.internal('/timer', { app: 'flashcards', action: 'snooze' })
  assert.equal(res.status, 200)
  assert.equal(res.body.timer.active, true)
  assert.equal(res.body.timer.paused, true)
  assert.equal(res.body.timer.idle, true)
  assert.equal(res.body.timer.elapsedMs, 300_000)
  assert.deepEqual(t.readState().timer, timerBefore, 'timer record untouched, lastActivity included')
})

test('snooze is ignored for unknown apps', async () => {
  t = await startServer()
  for (const app of ['tidal', 'other', '', undefined]) {
    const res = await t.internal('/timer', { app, action: 'snooze' })
    assert.equal(res.status, 400, String(app))
  }
  assert.equal((await seenBy('notes')).prompt.snoozedUntil, 0)
  assert.ok(!t.readState().promptSnoozedUntil)
})
