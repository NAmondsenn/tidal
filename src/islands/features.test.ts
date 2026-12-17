import { describe, expect, it } from 'vitest'
import table from '../../shared/islands.json'
import type { FeatureFigures } from '../lib/types'
import { DESIGNS } from './designs'
import { FEATURE_CAPS, featureLayer, featureLayerFor, featureLevel } from './features'
import { Canvas, drawSprite, hasSprite } from './svg'
import { builtAt, drawIsland, type IslandDesign } from './terrain'

const figures = (over: Partial<FeatureFigures> = {}): FeatureFigures => ({
  totalHours: 0,
  bestStreak: 0,
  goalDays: 0,
  weeksActive: 0,
  subjectHours: [],
  longestSessionMins: 0,
  sessions: 0,
  months20h: 0,
  examsPassed: 0,
  ...over,
})

const ids = table.islands.map((i) => i.feature.id)
const design = (id: string): IslandDesign => DESIGNS[ids.indexOf(id)]

// feature id, the figure it grows from, what one step is, the most steps
const STEPS: [string, keyof FeatureFigures, number, number][] = [
  ['lighthouse', 'totalHours', 10, 12],
  ['waterfall', 'bestStreak', 3, 12],
  ['pyramid', 'goalDays', 5, 8],
  ['aurora', 'weeksActive', 2, 6],
  ['lava', 'longestSessionMins', 30, 8],
  ['mushrooms', 'sessions', 10, 30],
  ['floatingIslands', 'months20h', 1, 8],
  ['lanterns', 'examsPassed', 1, 24],
]

describe('the feature levels', () => {
  it('covers the ten features of the island table', () => {
    expect(ids).toHaveLength(10)
    expect(Object.keys(FEATURE_CAPS).sort()).toEqual([...ids].sort())
  })
  for (const [id, field, step, cap] of STEPS) {
    it(`${id}: one step per ${step} of ${field}, at most ${cap}`, () => {
      const level = (v: number) => featureLevel(id, figures({ [field]: v }))
      expect(level(0)).toBe(0)
      if (step > 1) expect(level(step - 0.01)).toBe(0)
      expect(level(step)).toBe(1)
      if (step > 1) expect(level(step * 2 - 0.01)).toBe(1)
      expect(level(step * 2)).toBe(2)
      expect(level(step * cap)).toBe(cap)
      expect(level(step * cap + step)).toBe(cap)
      expect(level(step * cap * 50)).toBe(cap)
      expect(FEATURE_CAPS[id]).toBe(cap)
    })
  }
  it('lollipops: one per subject that has hours, at most ten', () => {
    const level = (xs: number[]) => featureLevel('lollipops', figures({ subjectHours: xs }))
    expect(level([])).toBe(0)
    expect(level([0.5])).toBe(1)
    expect(level([5, 3, 1])).toBe(3)
    expect(level(Array.from({ length: 10 }, () => 2))).toBe(10)
    expect(level(Array.from({ length: 14 }, () => 2))).toBe(10)
  })
  it('the Grand Isle: one every 10 hours after it unlocks, from the second argument, at most 24', () => {
    const grand = table.islands[9]
    const at = (hoursAfter: number) => featureLevel('villas', figures(), { progressSecs: (grand.unlockMins / 60 + hoursAfter) * 3600 })
    expect(featureLevel('villas', figures())).toBe(0)
    expect(featureLevel('villas', figures(), {})).toBe(0)
    expect(at(0)).toBe(0)
    expect(at(9.99)).toBe(0)
    expect(at(10)).toBe(1)
    expect(at(25)).toBe(2)
    expect(at(240)).toBe(24)
    expect(at(1000)).toBe(24)
    // before it unlocks there is nothing
    expect(featureLevel('villas', figures(), { progressSecs: 100 * 3600 })).toBe(0)
    // the total hours alone do nothing for it
    expect(featureLevel('villas', figures({ totalHours: 900 }))).toBe(0)
  })
  it('is zero for an unknown feature or odd figures', () => {
    expect(featureLevel('nope', figures({ totalHours: 99 }))).toBe(0)
    expect(featureLevel('lighthouse', figures({ totalHours: NaN }))).toBe(0)
    expect(featureLevel('lighthouse', figures({ totalHours: -5 }))).toBe(0)
    expect(Number.isInteger(featureLevel('lighthouse', figures({ totalHours: 36.1 })))).toBe(true)
    expect(featureLevel('lighthouse', figures({ totalHours: 36.1 }))).toBe(3)
  })
  it('never depends on subject names (or any field it does not name)', () => {
    const base = figures({ totalHours: 40, sessions: 55, subjectHours: [3, 2] })
    const named = { ...base, subjectNames: ['Maths', 'Physics'] } as FeatureFigures
    for (const id of ids) expect(featureLevel(id, named), id).toBe(featureLevel(id, base))
    // and only the subject hours' count moves the lollipops
    expect(featureLevel('lollipops', figures({ subjectHours: [9, 1] }))).toBe(featureLevel('lollipops', figures({ subjectHours: [0.2, 0.1] })))
    for (const id of ids.filter((x) => x !== 'lollipops')) {
      expect(featureLevel(id, figures({ subjectHours: [1, 2, 3, 4] })), id).toBe(0)
    }
  })
})

const layerAt = (id: string, level: number, f?: FeatureFigures) => featureLayer(id, level, design(id), f)
const tileKey = (o: readonly [string, number, number, ...unknown[]]) => `${o[1]},${o[2]}`

describe('the feature layers', () => {
  it('are empty at level 0, and for an unknown feature', () => {
    for (const id of ids) expect(layerAt(id, 0), id).toEqual([])
    expect(featureLayer('nope', 5, DESIGNS[0])).toEqual([])
  })
  it('only use registered sprites, tiles of the island, and tiles the design leaves free', () => {
    for (const id of ids) {
      const d = design(id)
      const taken = new Map<string, string[]>()
      for (const o of d.objects) taken.set(`${o[1]},${o[2]}`, [...(taken.get(`${o[1]},${o[2]}`) ?? []), o[0]])
      const cap = FEATURE_CAPS[id]
      for (const level of [1, Math.ceil(cap / 2), cap]) {
        const f = figures({ subjectHours: Array.from({ length: 12 }, (_, k) => 40 - k * 3) })
        const used = new Set<string>()
        for (const o of layerAt(id, level, f)) {
          const here = `${id} level ${level} ${o[0]}@${o[1]},${o[2]}`
          expect(hasSprite(o[0]), here).toBe(true)
          expect(Number.isInteger(o[1]) && Number.isInteger(o[2]), here).toBe(true)
          expect(d.kinds[o[2]]?.[o[1]] ?? '.', here).not.toBe('.')
          const own = taken.get(tileKey(o))
          if (o[3]?.over) expect(own, `${here} replaces its own`).toContain(o[0])
          else expect(own, `${here} is free`).toBeUndefined()
          expect(used.has(tileKey(o)), `${here} is the only one on its tile`).toBe(false)
          used.add(tileKey(o))
        }
      }
    }
  })
  it('keep the middle of the front and back edges clear for the bridges', () => {
    for (const id of ids) {
      const d = design(id)
      const n = d.kinds.length
      const f = figures({ subjectHours: Array.from({ length: 10 }, () => 5) })
      for (const o of layerAt(id, FEATURE_CAPS[id], f)) {
        if (o[3]?.air) continue
        const nearMiddle = Math.abs(o[1] - (n - 1) / 2) <= 1
        expect(nearMiddle && (o[2] === 0 || o[2] === n - 1), `${id} ${o[0]}@${o[1]},${o[2]}`).toBe(false)
      }
    }
  })
  it('are the same every time, and the lists only ever add (a level never moves what is there)', () => {
    for (const id of ids) {
      const f = figures({ subjectHours: [30, 20, 12, 8, 5, 3, 2, 1, 0.6, 0.2] })
      const cap = FEATURE_CAPS[id]
      expect(JSON.stringify(layerAt(id, cap, f)), id).toBe(JSON.stringify(layerAt(id, cap, f)))
    }
    for (const id of ['lollipops', 'mushrooms', 'floatingIslands', 'lanterns', 'villas']) {
      const f = figures({ subjectHours: [30, 20, 12, 8, 5, 3, 2, 1, 0.6, 0.2] })
      for (let level = 1; level <= FEATURE_CAPS[id]; level++) {
        const a = layerAt(id, level - 1, f).map((o) => JSON.stringify(o))
        const b = layerAt(id, level, f).map((o) => JSON.stringify(o))
        expect(b.length, `${id} ${level}`).toBe(level)
        expect(b.slice(0, a.length), `${id} ${level}`).toEqual(a)
      }
    }
  })
  it('clamp the level they are given', () => {
    expect(layerAt('lanterns', 99)).toHaveLength(24)
    expect(layerAt('lanterns', -3)).toEqual([])
    expect(layerAt('lanterns', 2.9)).toHaveLength(2)
    expect(layerAt('lanterns', NaN)).toEqual([])
  })

  it('lighthouse: the Sandbar one gets taller with each step, in place of the design one', () => {
    const l = layerAt('lighthouse', 4)
    expect(l).toHaveLength(1)
    expect(l[0][0]).toBe('lighthouse')
    expect(l[0][3]?.over).toBe(true)
    expect(l[0][3]?.extra).toBe(4)
    expect(layerAt('lighthouse', 99)[0][3]?.extra).toBe(12)
  })
  it('waterfall: sits under the river drop and widens with each step', () => {
    const w = (n: number) => layerAt('waterfall', n)[0][3]?.w as number
    expect(layerAt('waterfall', 1)[0][0]).toBe('fall')
    expect(w(1)).toBeGreaterThan(0)
    for (let n = 2; n <= 12; n++) expect(w(n), `${n}`).toBeGreaterThan(w(n - 1))
    expect(w(12)).toBeLessThanOrEqual(36) // two tiles
    expect(layerAt('waterfall', 3)[0][3]?.h).toBe(32) // the river drops four levels there
  })
  it('pyramid: one layer per level in a single stepped pyramid', () => {
    for (const n of [1, 5, 8]) {
      const l = layerAt('pyramid', n)
      expect(l).toHaveLength(1)
      expect(l[0][3]?.n).toBe(n)
    }
  })
  it('aurora: one more band for each step, in the sky', () => {
    for (const n of [1, 3, 6]) {
      const l = layerAt('aurora', n)
      expect(l).toHaveLength(1)
      expect(l[0][3]?.bands).toBe(n)
      expect(l[0][3]?.air).toBe(true)
    }
  })
  it('lava: the glow grows with each step, in place of the design one', () => {
    const r = (n: number) => layerAt('lava', n)[0][3]?.r as number
    expect(layerAt('lava', 1)[0][3]?.over).toBe(true)
    expect(r(1)).toBeGreaterThan(22) // the design's own glow is 22
    for (let n = 2; n <= 8; n++) expect(r(n)).toBeGreaterThan(r(n - 1))
  })
  it('lollipops: one per subject, a radius from its hours (never over 10) and no names', () => {
    const f = figures({ subjectHours: [40, 20, 10, 5, 2, 1, 0.5, 0.1] })
    const l = layerAt('lollipops', 8, f)
    expect(l).toHaveLength(8)
    expect(l.every((o) => o[0] === 'lollipop')).toBe(true)
    const radii = l.map((o) => o[3]?.r as number)
    for (let k = 1; k < radii.length; k++) expect(radii[k], `${k}`).toBeLessThanOrEqual(radii[k - 1])
    expect(Math.max(...radii)).toBeLessThanOrEqual(10)
    expect(Math.min(...radii)).toBeGreaterThan(2)
    expect(radii[0]).toBeGreaterThan(radii[7])
    // a huge subject is still capped
    expect(layerAt('lollipops', 1, figures({ subjectHours: [5000] }))[0][3]?.r).toBeLessThanOrEqual(10)
    // without the hours they are still drawn, at a middling size
    const bare = layerAt('lollipops', 3)
    expect(bare).toHaveLength(3)
    expect(bare.every((o) => Number.isFinite(o[3]?.r as number))).toBe(true)
    // no text of any kind goes in
    expect(JSON.stringify(l)).not.toMatch(/name|label|text/i)
  })
  it('mushrooms: ground tiles of the Grove only', () => {
    const d = design('mushrooms')
    const l = layerAt('mushrooms', 30)
    expect(l).toHaveLength(30)
    for (const o of l) expect(d.kinds[o[2]][o[1]]).toBe('m')
  })
  it('floating islands: hover over free tiles at different heights', () => {
    const l = layerAt('floatingIslands', 8)
    expect(l).toHaveLength(8)
    expect(l.every((o) => o[0] === 'floatisle' && o[3]?.air === true)).toBe(true)
    expect(new Set(l.map((o) => o[3]?.h)).size).toBeGreaterThan(2)
  })
  it('lanterns: stone tiles of the Shadow Isle only', () => {
    const d = design('lanterns')
    const l = layerAt('lanterns', 24)
    expect(l).toHaveLength(24)
    for (const o of l) {
      expect(o[0]).toBe('lantern')
      expect(d.kinds[o[2]][o[1]]).toBe('h')
    }
  })
  it('Grand Isle: villa, then pool, then boat, in turn', () => {
    const l = layerAt('villas', 7)
    expect(l.map((o) => o[0])).toEqual(['villa', 'pool', 'yacht', 'villa', 'pool', 'sailboat', 'villa'])
    const all = layerAt('villas', 24).map((o) => o[0])
    expect(all.filter((n) => n === 'villa')).toHaveLength(8)
    expect(all.filter((n) => n === 'pool')).toHaveLength(8)
    expect(all.filter((n) => ['yacht', 'sailboat', 'rowboat'].includes(n))).toHaveLength(8)
    for (const o of l.filter((x) => x[0] === 'villa' || x[0] === 'pool')) expect(design('villas').kinds[o[2]][o[1]]).toBe('u')
    for (const o of l.filter((x) => x[0] !== 'villa' && x[0] !== 'pool')) expect(o[3]?.air).toBe(true)
  })
  it('featureLayerFor: picks the island, its level and its design', () => {
    const f = figures({ sessions: 25, totalHours: 36.1 })
    expect(featureLayerFor(6, f)).toHaveLength(2)
    expect(featureLayerFor(0, f)[0][0]).toBe('lighthouse')
    const grand = table.islands[9].unlockMins * 60
    expect(featureLayerFor(9, f, grand + 25 * 3600)).toHaveLength(2)
    expect(featureLayerFor(9, f, 0)).toEqual([])
    expect(featureLayerFor(12, f)).toEqual([])
    expect(featureLayerFor(-1, f)).toEqual([])
  })
})

describe('the sprites the features use', () => {
  const sprite = (name: string, opts = {}) => {
    const c = new Canvas()
    drawSprite(c, name, 100, 100, opts)
    return c.markup()
  }
  const count = (s: string, sub: string) => s.split(sub).length - 1
  it('keep their usual look when given no feature options', () => {
    expect(sprite('lighthouse', { extra: 0 }) === sprite('lighthouse')).toBe(true)
    expect(sprite('aurora')).toContain('opacity="0.35"')
    expect(count(sprite('aurora'), '<path')).toBe(3)
    expect(sprite('lavaglow')).toContain('rx="22.0"')
  })
  it('the lighthouse is taller with every step, and the aurora has a band more', () => {
    const lens = [0, 1, 4, 12].map((n) => sprite('lighthouse', { extra: n }).length)
    for (let k = 1; k < lens.length; k++) expect(lens[k]).toBeGreaterThan(lens[k - 1])
    for (const n of [1, 2, 6]) expect(count(sprite('aurora', { bands: n }), '<path')).toBe(n)
    expect(count(sprite('aurora', { bands: 9 }), '<path')).toBe(6)
    expect(sprite('aurora', { bands: 0 })).toBe('')
  })
  it('the stepped pyramid has a layer per level, a cap at eight, and nothing at none', () => {
    expect(sprite('pyramid_layers', { n: 0 })).toBe('')
    const rects = (n: number) => count(sprite('pyramid_layers', { n }), '<rect')
    expect(rects(2) - rects(1)).toBe(rects(3) - rects(2))
    expect(rects(1)).toBeGreaterThan(0)
    expect(sprite('pyramid_layers', { n: 8 })).toContain('<polygon')
    expect(sprite('pyramid_layers', { n: 7 })).not.toContain('#f2c94c')
    expect(sprite('pyramid_layers', { n: 8 })).toContain('#f2c94c')
  })
  it('the waterfall and the pool draw cleanly', () => {
    for (const m of [sprite('fall', { w: 4, h: 32 }), sprite('fall', { w: 34, h: 32 }), sprite('fall'), sprite('pool')]) {
      expect(m.length).toBeGreaterThan(100)
      expect(m.includes('NaN') || m.includes('undefined') || m.includes('style=')).toBe(false)
    }
  })
})

describe('the islands drawn with their features', () => {
  const full = figures({
    totalHours: 500, bestStreak: 80, goalDays: 200, weeksActive: 60, longestSessionMins: 600, sessions: 900,
    months20h: 40, examsPassed: 60, subjectHours: [90, 60, 40, 30, 20, 12, 8, 5, 2, 1, 0.5],
  })
  const draw = (k: number, extras: ReturnType<typeof featureLayerFor>[], progress?: number) => {
    const c = new Canvas()
    drawIsland(c, DESIGNS[k], 300, 280, { progress, extras })
    // clip ids are numbered afresh on every drawing
    return c.markup().replace(/(id="|url\(#)[^")]+/g, '$1clip')
  }
  it('draw more with a feature than without, cleanly, at every island and level', () => {
    const grand = table.islands[9].unlockMins * 60 + 1000 * 3600
    DESIGNS.forEach((_, k) => {
      const base = draw(k, [])
      for (const f of [figures({ ...full, totalHours: 10, bestStreak: 3, goalDays: 5, weeksActive: 2, longestSessionMins: 30, sessions: 10, months20h: 1, examsPassed: 1, subjectHours: [3] }), full]) {
        const m = draw(k, [featureLayerFor(k, f, grand)])
        expect(m === base, `island ${k} is drawn differently`).toBe(false)
        if (k !== 5) expect(m.length, `island ${k} has more in it`).toBeGreaterThan(base.length) // the lava glow only grows
        expect(m.length).toBeLessThan(600_000)
        expect(m.includes('style=')).toBe(false)
        expect(m.includes('NaN') || m.includes('undefined')).toBe(false)
      }
    })
  })
  it('show from the start: each sprite once its tile is built, a floating one at once', () => {
    const layer = featureLayerFor(6, full)
    const { start, size } = builtAt(DESIGNS[6].kinds.length, 0.1)
    const built = layer.filter((o) => o[1] >= start && o[1] < start + size && o[2] >= start && o[2] < start + size)
    expect(built.length).toBeGreaterThan(0)
    expect(built.length).toBeLessThan(layer.length)
    expect(draw(6, [layer], 0.1) === draw(6, [built], 0.1)).toBe(true)
    expect(draw(6, [layer], 0.1).length).toBeGreaterThan(draw(6, [], 0.1).length)
    expect(draw(6, [layer]).length).toBeGreaterThan(draw(6, []).length)
    // the floating islands hover, so they all show over a small floe
    expect(draw(7, [featureLayerFor(7, full)], 0.02).length).toBeGreaterThan(draw(7, [], 0.02).length)
  })
})
