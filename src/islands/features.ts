/**
 * The living features (spec 5.3): each island has one thing tied to an all-time total that keeps growing after the island is
 * finished. `featureLevel` turns the account's figures into a whole number of steps (the thresholds are below), and
 * `featureLayer` turns that level into sprites placed on the design's free tiles, to be passed to `drawIsland` as `extras`.
 *
 * Levels come from numbers only, never from subject or exam names: the front page draws these too. A layer is the same every
 * time for the same level, and a list feature (lollipops, mushrooms, floating islands, lanterns, the Grand Isle's things)
 * only ever adds to the end, so a step never moves what is already there. Where a feature is the bigger form of something the
 * design already draws (the lighthouse, the lava glow), its sprite is marked `over` and takes that one's place; at level 0 the
 * layer is empty and the design's own shows, which looks the same as a level 0 feature would.
 */
import table from '../../shared/islands.json'
import type { FeatureFigures } from '../lib/types'
import { DESIGNS } from './designs'
import { D, rng, seeded } from './svg'
import type { FeatureLayer, IslandDesign, ObjectSpec } from './terrain'

/** The most steps of each feature, by its id in shared/islands.json. */
export const FEATURE_CAPS: Readonly<Record<string, number>> = {
  lighthouse: 12, // 120 hours: a tower about 130 px tall
  waterfall: 12, // 36 days: the fall is two tiles wide
  pyramid: 8, // 40 goal days
  aurora: 6, // 12 weeks
  lollipops: 10, // ten subjects
  lava: 8, // four hours
  mushrooms: 30, // 300 sessions
  floatingIslands: 8, // eight months
  lanterns: 24, // two dozen
  villas: 24, // 240 hours on the Grand Isle: eight villas, eight pools, eight boats
}

/** What one step needs of the figure it grows from. */
const STEP = {
  lighthouse: 10, // total hours
  waterfall: 3, // days of best streak
  pyramid: 5, // goal days
  aurora: 2, // weeks active
  lava: 30, // minutes of the longest session
  mushrooms: 10, // sessions
  floatingIslands: 1, // month with 20 hours or more
  lanterns: 1, // exam or deadline passed
  villas: 10, // hours since the Grand Isle unlocked
} as const

const steps = (value: number, step: number, cap: number) => {
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.min(cap, Math.floor(value / step + 1e-9))
}

export interface FeatureExtra {
  /** The account's journey progress in seconds, boosts included (the Grand Isle counts the hours since it unlocked). */
  progressSecs?: number
}

/**
 * How far the feature `id` has grown: 0 up to its cap. The Grand Isle's counts the hours since it unlocked, so it takes the
 * journey progress as `extra.progressSecs` (without it, 0). An unknown id is 0.
 */
export function featureLevel(id: string, figures: FeatureFigures, extra: FeatureExtra = {}): number {
  const cap = FEATURE_CAPS[id]
  if (cap === undefined) return 0
  switch (id) {
    case 'lighthouse':
      return steps(figures.totalHours, STEP.lighthouse, cap)
    case 'waterfall':
      return steps(figures.bestStreak, STEP.waterfall, cap)
    case 'pyramid':
      return steps(figures.goalDays, STEP.pyramid, cap)
    case 'aurora':
      return steps(figures.weeksActive, STEP.aurora, cap)
    case 'lollipops':
      return Math.min(cap, (figures.subjectHours ?? []).filter((h) => Number.isFinite(h) && h > 0).length)
    case 'lava':
      return steps(figures.longestSessionMins, STEP.lava, cap)
    case 'mushrooms':
      return steps(figures.sessions, STEP.mushrooms, cap)
    case 'floatingIslands':
      return steps(figures.months20h, STEP.floatingIslands, cap)
    case 'lanterns':
      return steps(figures.examsPassed, STEP.lanterns, cap)
    case 'villas': {
      const unlock = table.islands.find((i) => i.feature.id === id)?.unlockMins ?? 0
      return steps(((extra.progressSecs ?? 0) / 3600) - unlock / 60, STEP.villas, cap)
    }
    default:
      return 0
  }
}

// ----- Where things go -----

const key = (i: number, j: number) => `${i},${j}`

/**
 * Free tiles of the given kinds, in a fixed order that spreads them out: a seeded shuffle, then the tiles three or more away
 * from all those already picked, then two, then any. The design's own objects' tiles and the bridge ends are left out. The
 * order depends on the design only, so the first n are always the same n.
 */
const slotCache = new Map<string, (readonly [number, number])[]>()
function slots(design: IslandDesign, kinds: string, salt: number): readonly (readonly [number, number])[] {
  const cacheKey = `${design.id}/${kinds}/${salt}`
  const cached = slotCache.get(cacheKey)
  if (cached) return cached
  const n = design.kinds.length
  const used = new Set(design.objects.map((o) => key(o[1], o[2])))
  const free: [number, number][] = []
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!kinds.includes(design.kinds[j][i]) || used.has(key(i, j))) continue
      if ((j === 0 || j === n - 1) && Math.abs(i - (n - 1) / 2) <= 1) continue // where the bridges meet the island
      free.push([i, j])
    }
  }
  const r = seeded(design.seed * 7919 + salt)
  for (let k = free.length - 1; k > 0; k--) {
    const m = Math.floor(r.random() * (k + 1))
    ;[free[k], free[m]] = [free[m], free[k]]
  }
  const picked: [number, number][] = []
  for (const gap of [3, 2, 1]) {
    for (const t of free) {
      if (picked.includes(t)) continue
      if (picked.every((p) => Math.max(Math.abs(p[0] - t[0]), Math.abs(p[1] - t[1])) >= gap)) picked.push(t)
    }
  }
  slotCache.set(cacheKey, picked)
  return picked
}

/** The design's own sprite `name`, as a feature sprite that takes its place with these options added; none if it has no such. */
function inPlaceOf(design: IslandDesign, name: string, opts: Record<string, unknown>): ObjectSpec[] {
  const own = design.objects.find((o) => o[0] === name)
  return own ? [[name, own[1], own[2], { ...own[3], ...opts, over: true }]] : []
}

const clampLevel = (level: number, cap: number) => (Number.isFinite(level) ? Math.max(0, Math.min(cap, Math.floor(level))) : 0)

// ----- The ten layers -----

const LOLLIPOP_COLOURS: readonly (readonly [string, string])[] = [
  ['#ff5fa2', '#ffffff'], ['#5fb8ff', '#ffffff'], ['#ffd84f', '#ff5fa2'], ['#8ef0a0', '#ffffff'], ['#b07cf5', '#ffe066'],
  ['#ff8a4f', '#ffffff'], ['#7ad7ff', '#ff5fa2'], ['#ff6b6b', '#ffe066'], ['#c9a6ff', '#ffffff'], ['#6fe0c0', '#ff5fa2'],
]
const MUSHROOM_CAPS = ['#e8434b', '#ffb347', '#a56cf0', '#ff7ab8', '#3ff0e0', '#e8434b']
const BOATS: readonly (readonly [string, number, number, number, Record<string, unknown>])[] = [
  // sprite, column (0 or 15), row, pixels out to sea, options
  ['yacht', 15, 4, 34, {}],
  ['sailboat', 0, 6, -34, { hull: '#3a8fd6' }],
  ['rowboat', 15, 7, 30, {}],
  ['yacht', 0, 9, -34, {}],
  ['sailboat', 15, 10, 32, { hull: '#f2c94c' }],
  ['rowboat', 0, 3, -30, {}],
  ['yacht', 15, 1, 34, {}],
  ['sailboat', 0, 1, -32, { hull: '#58bf6a' }],
]

/** A lollipop's radius from the hours of its subject: 4 for a first hour or less, up to 10 from 36 hours. */
const lollipopRadius = (hours: number | undefined) =>
  hours === undefined || !Number.isFinite(hours) ? 6.5 : Math.min(10, 4 + Math.sqrt(Math.max(0, hours)))

/**
 * What feature `id` adds to `design` at `level`. Lollipops take their sizes from `figures.subjectHours` (numbers only, most
 * hours first, matching the lollipops in order); without it they are all middling. An unknown id, or level 0, is empty.
 */
export function featureLayer(id: string, level: number, design: IslandDesign, figures?: FeatureFigures): FeatureLayer {
  const cap = FEATURE_CAPS[id]
  if (cap === undefined) return []
  const n = clampLevel(level, cap)
  if (n === 0) return []
  switch (id) {
    case 'lighthouse':
      return inPlaceOf(design, 'lighthouse', { extra: n })
    case 'lava':
      return inPlaceOf(design, 'lavaglow', { r: 22 + 2.5 * n })
    case 'waterfall': {
      // the river's drop: the face of the tile above (7, 4), three levels of cliff
      const [i, j] = [7, 4]
      const drop = Number(design.heights[j - 1]?.[i]) - Number(design.heights[j]?.[i])
      return [['fall', i, j, { w: 4 + 2.5 * n, h: Math.max(8, drop * D), dx: 9 }]]
    }
    case 'pyramid':
      return [['pyramid_layers', 1, 2, { n }]]
    case 'aurora':
      return [['aurora', 6, 0, { bands: n, dy: -54, air: true }]]
    case 'lollipops': {
      const hours = figures?.subjectHours ?? []
      return slots(design, 'kf', 1).slice(0, n).map(([i, j], k): ObjectSpec => {
        const r = lollipopRadius(hours[k])
        const [c1, c2] = LOLLIPOP_COLOURS[k % LOLLIPOP_COLOURS.length]
        return ['lollipop', i, j, { c1, c2, r, h: Math.round(8 + 1.6 * r) }]
      })
    }
    case 'mushrooms':
      return slots(design, 'm', 2).slice(0, n).map(([i, j], k): ObjectSpec => {
        const r = rng(k, 7, 31)
        const cap = MUSHROOM_CAPS[k % MUSHROOM_CAPS.length]
        const glows = cap === '#3ff0e0' || cap === '#a56cf0'
        return ['mushroom', i, j, { h: Math.round(8 + r.random() * 6), r: Math.round((5 + r.random() * 2.5) * 10) / 10, cap, spots: true, glowc: glows ? '#c9a6ff' : null }]
      })
    case 'floatingIslands':
      return slots(design, 'e', 3).slice(0, n).map(([i, j], k): ObjectSpec => ['floatisle', i, j, { h: 38 + ((k * 3) % 5) * 8, w: 7 + (k % 3) * 2, air: true }])
    case 'lanterns':
      return slots(design, 'h', 4).slice(0, n).map(([i, j]): ObjectSpec => ['lantern', i, j])
    case 'villas': {
      const lawn = slots(design, 'u', 5)
      return Array.from({ length: n }, (_, k): ObjectSpec => {
        const v = Math.floor(k / 3)
        if (k % 3 === 0) return ['villa', lawn[2 * v][0], lawn[2 * v][1]]
        if (k % 3 === 1) return ['pool', lawn[2 * v + 1][0], lawn[2 * v + 1][1]]
        const [name, i, j, out, opts] = BOATS[v]
        return [name, i, j, { ...opts, dx: out, dy: Number(design.heights[j][i]) * D, air: true }]
      })
    }
    default:
      return []
  }
}

/**
 * The layer for island number `index` (0 to 9, the order of shared/islands.json): its feature's level worked out from
 * `figures` (and `progressSecs` for the Grand Isle) and drawn on its design. Out of range, empty.
 */
export function featureLayerFor(index: number, figures: FeatureFigures, progressSecs?: number): FeatureLayer {
  const island = table.islands[index]
  const design = DESIGNS[index]
  if (!island || !design) return []
  const id = island.feature.id
  return featureLayer(id, featureLevel(id, figures, { progressSecs }), design, figures)
}
