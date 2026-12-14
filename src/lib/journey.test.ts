// @vitest-environment node
// (The server reads shared/islands.json with fs and a file URL, which jsdom's URL does not allow; this file needs no DOM.)
import { describe, expect, test } from 'vitest'
import { ISLANDS, boostLine, justFinished, liveJourney, placeAt } from './journey'
import type { Journey, StudyState, Timer } from './types'
// The server's own placement: the page's must agree with it for the same progress. (Plain JS, so it has no types.)
// @ts-expect-error the server is not typed
import { placement } from '../../server/journey.mjs'

const HOUR = 3600
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime()
// Sunday 13 December 2026, 12:00. The journey started a month earlier.
const NOW = at(2026, 12, 13, 12)
const START = at(2026, 11, 13)

const idle: Timer = { active: false, paused: false, subjectId: null, startedAt: null, elapsedMs: 0, source: null, detail: null, idle: false }

/** A journey placed by the server's own rules at `progress` seconds (boosts are `boostSecs` of it). */
function journeyAt(progress: number, over: Partial<Journey> = {}, boostSecs = 0): Journey {
  const { fraction: _fraction, ...placed } = placement(progress)
  void _fraction
  return {
    start: START,
    day: '2026-12-13',
    countedSecs: progress - boostSecs,
    boostSecs,
    ...placed,
    finished: [],
    boostsToday: { daily: false, weekly: false },
    features: {
      totalHours: 0, bestStreak: 0, goalDays: 0, weeksActive: 1, subjectHours: [], longestSessionMins: 0, sessions: 0, months20h: 0, examsPassed: 0,
    },
    seenAt: null,
    ...over,
  }
}

/** A state holding `journey` with a timer running for `elapsedMs` as of the reply, which arrived at `receivedAt`. */
function study(journey: Journey, timer: Partial<Timer> = {}, receivedAt = NOW): StudyState {
  return {
    rev: 1,
    subjects: [{ id: 'maths', name: 'Maths', color: '#4ea3ff' }],
    exams: [],
    sessions: [],
    timer: { ...idle, active: true, subjectId: 'maths', startedAt: NOW - 60_000, elapsedMs: 60_000, ...timer },
    settings: { dailyGoalMins: 120, appearance: 'auto', autoPauseMins: 0, promptEnabled: false, promptAfterMins: 0, longSessionHours: 0 },
    journey,
    receivedAt,
  }
}

describe('the island table', () => {
  test('is the shared table: ten islands, the Grand Isle last and endless', () => {
    expect(ISLANDS).toHaveLength(10)
    expect(ISLANDS[0].name).toBe('Sandbar')
    expect(ISLANDS[9].name).toBe('The Grand Isle')
    expect(ISLANDS[9].finishMins).toBeNull()
  })
})

describe('placeAt', () => {
  const progressValues = [
    -50, 0, 1, 599, 600, 601, 35_999, 36_000, 36_001, 36.1 * HOUR, 21 * HOUR, 30 * HOUR - 1, 30 * HOUR, 60 * HOUR + 7, 90 * HOUR,
    139 * HOUR, 260 * HOUR - 1, 260 * HOUR, 330 * HOUR, 330 * HOUR + 40 * 120 * 60 + 999, 1000 * HOUR,
  ]

  test('agrees with the server for twenty-odd progress values, boundaries included', () => {
    expect(progressValues.length).toBeGreaterThanOrEqual(20)
    for (const progress of progressValues) {
      const here = placeAt(progress)
      const there = placement(progress)
      expect(here.island, `island at ${progress}`).toBe(there.island)
      expect(here.upgrades, `upgrades at ${progress}`).toBe(there.upgrades)
      expect(here.upgradesTotal, `total at ${progress}`).toBe(there.upgradesTotal)
      expect(here.nextInSecs, `next at ${progress}`).toBe(there.nextInSecs)
      expect(here.fraction, `fraction at ${progress}`).toBeCloseTo(there.fraction, 12)
    }
  })

  test('puts 36.1 hours on Frost Isle at 12 of 60', () => {
    const p = placeAt(36.1 * HOUR)
    expect(ISLANDS[p.island].name).toBe('Frost Isle')
    expect(p.upgrades).toBe(12)
    expect(p.upgradesTotal).toBe(60)
  })

  test('fills the Grand Isle over its first 40 upgrades and keeps it full', () => {
    const base = 330 * HOUR
    expect(placeAt(base + 20 * 7200).fraction).toBe(0.5)
    expect(placeAt(base + 40 * 7200).fraction).toBe(1)
    expect(placeAt(base + 90 * 7200).fraction).toBe(1)
    expect(placeAt(base + 90 * 7200).upgradesTotal).toBeNull()
  })
})

describe('liveJourney', () => {
  test('adds nothing without a running timer, whatever the time', () => {
    const j = journeyAt(5 * HOUR)
    const out = liveJourney(j, study(j, { active: false, startedAt: null, elapsedMs: 0 }), NOW + 3 * HOUR * 1000)
    expect(out.countedSecs).toBe(j.countedSecs)
    expect(out.island).toBe(j.island)
    expect(out.upgrades).toBe(j.upgrades)
    expect(out.nextInSecs).toBe(j.nextInSecs)
  })

  test('counts the whole elapsed time of the timer, not only the time since the reply', () => {
    const j = journeyAt(15 * HOUR) // Jungle Falls: 15 minute upgrades from 10 h
    const s = study(j, { elapsedMs: 10 * 60_000, startedAt: NOW - 10 * 60_000 })
    const out = liveJourney(j, s, NOW + 60_000) // 11 minutes in
    expect(out.countedSecs).toBe(j.countedSecs + 11 * 60)
    expect(out.nextInSecs).toBe(j.nextInSecs! - 11 * 60 + 15 * 60 * (out.upgrades - j.upgrades))
  })

  test('moves nextInSecs down while the timer runs', () => {
    const j = journeyAt(5 * HOUR + 120) // 2 minutes into an upgrade
    const s = study(j, { elapsedMs: 0, startedAt: NOW })
    const a = liveJourney(j, s, NOW + 60_000)
    const b = liveJourney(j, s, NOW + 120_000)
    expect(a.nextInSecs).toBe(j.nextInSecs! - 60)
    expect(b.nextInSecs).toBe(j.nextInSecs! - 120)
    expect(a.upgrades).toBe(j.upgrades)
  })

  test('crossing an upgrade adds one and restarts the countdown', () => {
    const j = journeyAt(15 * HOUR + 14 * 60) // 14 minutes into a 15 minute upgrade
    const s = study(j, { elapsedMs: 0, startedAt: NOW })
    const before = liveJourney(j, s, NOW + 30_000)
    const after = liveJourney(j, s, NOW + 90_000)
    expect(before.upgrades).toBe(j.upgrades)
    expect(after.upgrades).toBe(j.upgrades + 1)
    expect(after.nextInSecs).toBeCloseTo(15 * 60 - 30, 5)
  })

  test('crossing an island moves it on', () => {
    const j = journeyAt(20 * HOUR - 60) // a minute short of Pharaoh's Sands
    const s = study(j, { elapsedMs: 0, startedAt: NOW })
    const out = liveJourney(j, s, NOW + 120_000)
    expect(ISLANDS[j.island].name).toBe('Jungle Falls')
    expect(ISLANDS[out.island].name).toBe("Pharaoh's Sands")
    expect(out.upgrades).toBe(0)
  })

  test('keeps the boosts, the finished list and everything else as the server sent them', () => {
    const j = journeyAt(5 * HOUR, { finished: [{ island: 0, at: START + 1000, studySecs: 10_000 }], boostsToday: { daily: true, weekly: false } }, 600)
    const out = liveJourney(j, study(j), NOW + 5 * 60_000)
    expect(out.boostSecs).toBe(600)
    expect(out.finished).toBe(j.finished)
    expect(out.boostsToday).toBe(j.boostsToday)
    expect(out.features).toBe(j.features)
    expect(out.start).toBe(j.start)
    expect(out.seenAt).toBeNull()
  })

  test('does not change the journey it was given', () => {
    const j = journeyAt(5 * HOUR)
    const copy = JSON.stringify(j)
    liveJourney(j, study(j), NOW + 600_000)
    expect(JSON.stringify(j)).toBe(copy)
  })

  test('a paused timer does not grow with the clock', () => {
    const j = journeyAt(5 * HOUR)
    const s = study(j, { paused: true, elapsedMs: 5 * 60_000 })
    expect(liveJourney(j, s, NOW + 3_600_000).countedSecs).toBe(j.countedSecs + 5 * 60)
  })

  test('a timer that does not count (source manual) adds nothing', () => {
    const j = journeyAt(5 * HOUR)
    const out = liveJourney(j, study(j, { source: 'manual', elapsedMs: 30 * 60_000 }), NOW)
    expect(out.countedSecs).toBe(j.countedSecs)
    expect(out.nextInSecs).toBe(j.nextInSecs)
  })

  test('timers from Notes and flashcards count', () => {
    const j = journeyAt(5 * HOUR)
    for (const source of ['notes', 'flashcards', null]) {
      expect(liveJourney(j, study(j, { source, elapsedMs: 20 * 60_000 }), NOW).countedSecs).toBe(j.countedSecs + 20 * 60)
    }
  })

  describe('the cap', () => {
    test('stops live growth at 240 minutes for a timer started after the journey began', () => {
      const j = journeyAt(5 * HOUR)
      const s = study(j, { startedAt: NOW - 3 * HOUR * 1000, elapsedMs: 3 * HOUR * 1000 })
      const four = liveJourney(j, s, NOW + HOUR * 1000) // 4 h exactly
      const five = liveJourney(j, s, NOW + 2 * HOUR * 1000) // 5 h
      const ten = liveJourney(j, s, NOW + 7 * HOUR * 1000)
      expect(four.countedSecs).toBe(j.countedSecs + 240 * 60)
      expect(five.countedSecs).toBe(four.countedSecs)
      expect(ten.countedSecs).toBe(four.countedSecs)
      expect(ten.nextInSecs).toBe(four.nextInSecs)
      expect(ten.upgrades).toBe(four.upgrades)
    })

    test('does not stop a timer that started before the journey began (history counts in full)', () => {
      const j = journeyAt(5 * HOUR, { start: NOW + 1000 })
      const s = study(j, { startedAt: NOW - 6 * HOUR * 1000, elapsedMs: 6 * HOUR * 1000 })
      expect(liveJourney(j, s, NOW).countedSecs).toBe(j.countedSecs + 6 * HOUR)
    })

    test('counts a timer that started exactly at the journey start under the cap', () => {
      const j = journeyAt(5 * HOUR, { start: NOW - 6 * HOUR * 1000 })
      const s = study(j, { startedAt: NOW - 6 * HOUR * 1000, elapsedMs: 6 * HOUR * 1000 })
      expect(liveJourney(j, s, NOW).countedSecs).toBe(j.countedSecs + 240 * 60)
    })
  })

  test('works with a reply that has no receivedAt (the elapsed time as sent)', () => {
    const j = journeyAt(5 * HOUR)
    const s = { ...study(j, { elapsedMs: 9 * 60_000 }), receivedAt: undefined }
    expect(liveJourney(j, s, NOW + 999_999).countedSecs).toBe(j.countedSecs + 9 * 60)
  })

  test('agrees with the server placing the same progress', () => {
    const j = journeyAt(7 * HOUR + 123, {}, 900)
    const s = study(j, { elapsedMs: 47 * 60_000, startedAt: NOW - 47 * 60_000 })
    const out = liveJourney(j, s, NOW)
    const there = placement(j.countedSecs + j.boostSecs + 47 * 60)
    expect(out.island).toBe(there.island)
    expect(out.upgrades).toBe(there.upgrades)
    expect(out.nextInSecs).toBe(there.nextInSecs)
  })
})

describe('justFinished', () => {
  test('is null with no earlier journey (a page just loaded)', () => {
    expect(justFinished(null, journeyAt(20 * HOUR))).toBeNull()
  })

  test('is null when nothing moved', () => {
    expect(justFinished(journeyAt(5 * HOUR), journeyAt(5 * HOUR + 300))).toBeNull()
  })

  test('names the island finished when the next journey is on a later one', () => {
    const prev = journeyAt(20 * HOUR - 60)
    const next = journeyAt(20 * HOUR + 60)
    expect(ISLANDS[justFinished(prev, next)!].name).toBe('Jungle Falls')
  })

  test('names the last island finished when a jump passes more than one', () => {
    expect(justFinished(journeyAt(2 * HOUR), journeyAt(30 * HOUR))).toBe(2) // Pharaoh's Sands was the last one finished; Frost Isle (3) is being built
  })

  test('is null for a drop (a session edited or deleted lowers progress)', () => {
    expect(justFinished(journeyAt(30 * HOUR), journeyAt(2 * HOUR))).toBeNull()
  })

  test('is null once the live journey and the server catch up on the same island', () => {
    const server = journeyAt(20 * HOUR - 60)
    const s = study(server, { elapsedMs: 0, startedAt: NOW })
    const live = liveJourney(server, s, NOW + 120_000)
    const reply = journeyAt(20 * HOUR + 120) // the session saved
    expect(justFinished(server, live)).toBe(1) // Jungle Falls, finished mid-session
    expect(justFinished(live, reply)).toBeNull()
  })
})

describe('boostLine (the line under Today)', () => {
  const GOAL = 2 * HOUR
  const line = (boosts: Partial<Journey['boostsToday']>, todaySecs: number, over: Partial<Journey> = {}, counting = false, goalSecs = GOAL) =>
    boostLine(journeyAt(30 * HOUR, { boostsToday: { daily: false, weekly: false, ...boosts }, ...over }), { todaySecs, goalSecs, now: NOW, counting })

  test("names today's daily boost, an eighth of the goal", () => {
    expect(line({ daily: true }, 3 * HOUR)).toEqual({ text: '+15 min island boost', earned: true })
    expect(line({ daily: true }, 3 * HOUR, {}, false, 90 * 60)).toEqual({ text: '+11 min island boost', earned: true })
  })

  test('adds the weekly boost, half the goal, on the day it lands', () => {
    expect(line({ daily: true, weekly: true }, 3 * HOUR)?.text).toBe('+1h 15m island boost')
  })

  test('says the boost needs timer time when the ring is full but the counted time is not', () => {
    expect(line({}, 2 * HOUR)).toEqual({ text: 'The boost needs timer time', earned: false })
  })

  test("takes a journey worked out on another day as no boost today (it would be yesterday's)", () => {
    expect(line({ daily: true }, 3 * HOUR, { day: '2026-12-12' })).toEqual({ text: 'The boost needs timer time', earned: false })
  })

  test('says nothing below the goal, with a goal too small for boosts, or while a counting timer may still earn it', () => {
    expect(line({}, GOAL - 1)).toBeNull()
    expect(line({}, HOUR, {}, false, 45 * 60)).toBeNull()
    expect(line({}, 3 * HOUR, {}, true)).toBeNull()
  })
})
