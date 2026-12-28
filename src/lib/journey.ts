/**
 * Where the account is on the ten islands, as the page shows it. The server works the journey out from the stored history
 * (server/journey.mjs) and sends it with the state; while a timer runs, the page adds the timer's counted seconds and places the
 * progress again, with the same rules (placeAt agrees with the server's `placement`; the test checks it). Boosts are the server's:
 * they change only on the next reply.
 */
import table from '../../shared/islands.json'
import { dayKey, fmtShort } from './dates'
import { liveSecs } from './stats'
import type { Journey, StudyState, Timer } from './types'

export interface IslandFeature {
  id: string
  title: string
  line: string
}

export interface Island {
  id: string
  name: string
  /** Minutes of progress that finish it, or null for the Grand Isle, which never finishes. */
  finishMins: number | null
  /** Minutes of progress for each upgrade. */
  upgradeMins: number
  /** Minutes of progress at which it unlocks (the islands before it, finished). */
  unlockMins: number
  feature: IslandFeature
}

/** The ten islands, in order, from shared/islands.json (the server reads the same file). */
export const ISLANDS: readonly Island[] = table.islands

// The Grand Isle never finishes; its drawing fills over its first this-many upgrades and then stays full (as on the server).
export const GRAND_FILL = 40

export interface Placement {
  island: number
  upgrades: number
  upgradesTotal: number | null
  nextInSecs: number
  /** How far its drawing is built, 0 to 1. */
  fraction: number
}

/** Where `progressSecs` of progress puts an account: the same working as `placement` in server/journey.mjs. */
export function placeAt(progressSecs: number): Placement {
  const progress = Math.max(0, progressSecs)
  let i = ISLANDS.length - 1
  while (i > 0 && progress < ISLANDS[i].unlockMins * 60) i--
  const island = ISLANDS[i]
  const step = island.upgradeMins * 60
  const within = progress - island.unlockMins * 60
  const upgradesTotal = island.finishMins === null ? null : island.finishMins / island.upgradeMins
  let upgrades = Math.floor(within / step)
  if (upgradesTotal !== null) upgrades = Math.min(upgrades, upgradesTotal)
  return {
    island: i,
    upgrades,
    upgradesTotal,
    nextInSecs: step - (within - upgrades * step),
    fraction: upgradesTotal === null ? Math.min(1, upgrades / GRAND_FILL) : upgrades / upgradesTotal,
  }
}

/**
 * The most the running timer has counted by the time its elapsed time reaches `elapsedSecs`: up to its checked point plus the
 * check interval (both from the server, in ms), the same figure the server saves with the session when it stops.
 */
function limitSecs(timer: Timer): number {
  return Math.round((timer.checkedMs + timer.checkEveryMs) / 1000)
}

/**
 * The seconds the running timer adds to the journey as of `now`: all it has counted (the server's counted study leaves a running
 * timer out), up to its checked point plus the check interval, and nothing for a timer that is not running or does not count
 * (a timer is never 'manual', but the same rule is kept).
 */
function timerSecs(study: StudyState, now: number): number {
  const { timer } = study
  if (!timerCounts(study)) return 0
  return Math.min(liveSecs(study, now), limitSecs(timer))
}

/**
 * The journey with the running timer added and placed again: its island, upgrades, next-in and counted study move on as the
 * timer runs. The boosts, the finished islands and the features stay as the server sent them (a finish that happens mid-session
 * shows in `island`; see justFinished). The journey given is not changed.
 */
export function liveJourney(journey: Journey, study: StudyState, now: number): Journey {
  const live = timerSecs(study, now)
  if (live <= 0) return journey
  const countedSecs = journey.countedSecs + live
  const { island, upgrades, upgradesTotal, nextInSecs } = placeAt(countedSecs + journey.boostSecs)
  return { ...journey, countedSecs, island, upgrades, upgradesTotal, nextInSecs }
}

/**
 * The island finished between two journeys (the last one, when more than one), or null: for a journey that has gone on to a later
 * island. A first journey (nothing before it), a drop (a session edited or deleted lowers progress) or no change give null.
 * Live journeys count too: the server's reply that saves the timer's session lands on the island the live one already reached.
 */
export function justFinished(prev: Pick<Journey, 'island'> | null, next: Pick<Journey, 'island'>): number | null {
  if (!prev || next.island <= prev.island) return null
  return next.island - 1
}

/** A whole number of minutes as the island lines say it: "24 min" under an hour, else "1h 30m" or "2h". */
export function fmtIslandMins(mins: number): string {
  const m = Math.max(0, Math.round(mins))
  return m < 60 ? `${m} min` : fmtShort(m * 60)
}

/** "12 of 60 upgrades", or on the Grand Isle, which never finishes, "12 upgrades" (and "1 upgrade"). */
export function upgradesText(upgrades: number, total: number | null): string {
  if (total !== null) return `${upgrades} of ${total} upgrades`
  return upgrades === 1 ? '1 upgrade' : `${upgrades} upgrades`
}

/** The hours an island unlocks at, as the pages say it: "60 h" (a part of an hour keeps one decimal). */
export function unlockHours(island: number): string {
  return `${Number((ISLANDS[island].unlockMins / 60).toFixed(1))} h`
}

/**
 * When the next upgrade lands, for "next in ...": rounded up to whole minutes ("24 min"), and "under a minute" for less than
 * one. Progress seconds can be halves (a boost is an eighth of the goal), hence the rounding.
 */
export function fmtNextIn(secs: number): string {
  return secs < 60 ? 'under a minute' : fmtIslandMins(Math.ceil(secs / 60 - 1e-9))
}

export interface BoostLine {
  text: string
  /** True for a boost earned today (shown in the accent); false for "The boost needs timer time". */
  earned: boolean
}

/**
 * The island line under Today, or null: "+15 min island boost" once today has earned the daily boost (an eighth of the goal,
 * plus half the goal when the weekly one lands today too), or "The boost needs timer time" when the ring is full but the
 * counted study is not (time added by hand fills the ring and earns no boost). The journey's boosts are for `journey.day`, so a
 * journey worked out on another day than the browser's today counts as no boost. A goal under the boost minimum never earns
 * one, so it says nothing; neither does it while a counting timer runs (the boost may land with the next reply).
 */
export function boostLine(
  journey: Journey,
  { todaySecs, goalSecs, now, counting }: { todaySecs: number; goalSecs: number; now: number; counting: boolean },
): BoostLine | null {
  const today = journey.day === dayKey(now)
  const daily = today && journey.boostsToday.daily
  const weekly = today && journey.boostsToday.weekly
  const goalMins = goalSecs / 60
  if (daily || weekly) {
    const mins = (daily ? goalMins / table.boost.dailyDivisor : 0) + (weekly ? goalMins / table.boost.weeklyDivisor : 0)
    return { text: `+${fmtIslandMins(mins)} island boost`, earned: true }
  }
  if (goalMins >= table.boost.minGoalMins && todaySecs >= goalSecs && !counting) return { text: 'The boost needs timer time', earned: false }
  return null
}

/** Whether the running timer adds to the journey: it runs (paused or not) and is not one added by hand. */
export function timerCounts(study: StudyState): boolean {
  return study.timer.active && study.timer.source !== 'manual'
}

/**
 * Whether the running timer still adds to the journey as of `now`: it counts (timerCounts) and has not run past its checked
 * point plus the check interval. Past that, its time counts again only once the person says they are still studying (confirm).
 */
export function timerCountsNow(study: StudyState, now: number): boolean {
  return timerCounts(study) && liveSecs(study, now) <= limitSecs(study.timer)
}

/**
 * What a stopped session earned on the island it ended on: the upgrades it stood at before (`from`), or null when it earned none
 * there. Crossing to a later island counts the new island from nothing; progress that went back (data cleared) earns nothing.
 */
export function sessionGain(before: Pick<Journey, 'island' | 'upgrades'>, after: Pick<Journey, 'island' | 'upgrades'>): { from: number } | null {
  if (after.island < before.island) return null
  const from = after.island === before.island ? before.upgrades : 0
  return after.upgrades > from ? { from } : null
}
