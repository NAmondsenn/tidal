import type { Journey } from './types'

/**
 * For tests: the journey of an account that has just begun (nothing counted yet, on the Sandbar), which has already seen its
 * journey (the walkthrough and the intro play only while `seenAt` is null; the tests of those set it back to null).
 */
export const NEW_JOURNEY: Journey = {
  start: 0,
  day: '2026-12-13',
  countedSecs: 0,
  boostSecs: 0,
  island: 0,
  upgrades: 0,
  upgradesTotal: 60,
  nextInSecs: 600,
  finished: [],
  boostsToday: { daily: false, weekly: false },
  features: {
    totalHours: 0, bestStreak: 0, goalDays: 0, weeksActive: 1, subjectHours: [], longestSessionMins: 0, sessions: 0, months20h: 0, examsPassed: 0,
  },
  seenAt: 1,
}
