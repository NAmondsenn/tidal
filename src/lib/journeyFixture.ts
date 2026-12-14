import type { Journey } from './types'

/** For tests: the journey of an account that has just begun (nothing counted yet, on the Sandbar). */
export const NEW_JOURNEY: Journey = {
  start: 0,
  day: '2026-12-13',
  countedSecs: 0,
  boostSecs: 0,
  island: 0,
  upgrades: 0,
  upgradesTotal: 18,
  nextInSecs: 600,
  finished: [],
  boostsToday: { daily: false, weekly: false },
  features: {
    totalHours: 0, bestStreak: 0, goalDays: 0, weeksActive: 1, subjectHours: [], longestSessionMins: 0, sessions: 0, months20h: 0, examsPassed: 0,
  },
  seenAt: null,
}
