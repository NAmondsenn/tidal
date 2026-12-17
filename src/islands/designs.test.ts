import { describe, expect, it } from 'vitest'
import table from '../../shared/islands.json'
import { buildList, piecesOf, stepsTotal } from './build'
import { featureLayer } from './features'
import { Canvas, hasSprite } from './svg'
import { KINDS, WATER, builtAt, drawIsland, type IslandDesign, type ObjectSpec } from './terrain'
import { DESIGNS } from './designs'
import { sameIds } from './testUtils'

const names = (d: IslandDesign) =>
  [...d.objects, ...(d.seaFront ?? []), ...(d.seaBack ?? []), ...(d.sky ?? [])].map((o) => o[0])

describe('the ten island designs', () => {
  it('are the ten of the island table, in order', () => {
    expect(DESIGNS).toHaveLength(10)
    expect(DESIGNS.map((d) => d.id)).toEqual(table.islands.map((i) => i.id))
    expect(DESIGNS.map((d) => d.name)).toEqual(table.islands.map((i) => i.name))
  })
  it('are square (12 by 12, the Grand Isle 16 by 16) with a height for every tile and only known tile kinds', () => {
    for (const d of DESIGNS) {
      const n = d.id === 'grand' ? 16 : 12
      expect(d.kinds).toHaveLength(n)
      expect(d.heights).toHaveLength(n)
      for (let j = 0; j < n; j++) {
        expect(d.kinds[j]).toHaveLength(n)
        expect(d.heights[j]).toHaveLength(n)
        for (const k of d.kinds[j]) expect(k in KINDS || k in WATER || k === '.').toBe(true)
      }
    }
  })
  it('only use sprites that are registered (the guard against a missing one)', () => {
    const missing = DESIGNS.flatMap((d) => names(d).filter((n) => !hasSprite(n)).map((n) => `${d.id}:${n}`))
    expect(missing).toEqual([])
  })
  it('have every sprite the last five islands need, and the Python ones nothing draws yet', () => {
    const wanted =
      'lavaglow smoke obsidian charred steam lavarock mushroom mush_big mush_small mush_glow mush_purple toadstools mushhouse fairyring spores fireflies crystals crystals_c portal floatisle floatisle_s runes orb castle deadtree grave cross lantern ghost bats cauldron eyes palace villa tower fountain statue hedge topiary loungers yacht fireworks goldarch sparkles'.split(
        ' ',
      )
    expect(wanted.filter((n) => !hasSprite(n))).toEqual([])
  })
  it('draw at every stage, locked too, without throwing and within 600 KB of markup', () => {
    for (const d of DESIGNS) {
      for (const o of [{ progress: 0 }, { progress: 0.5 }, { progress: 1 }, {}, { locked: true }, { locked: true, scale: 0.4 }]) {
        const c = new Canvas()
        drawIsland(c, d, 300, 250, o)
        const m = c.markup()
        expect(m.length).toBeGreaterThan(1000)
        expect(m.length).toBeLessThan(600_000)
        expect(m.includes('style=')).toBe(false)
        expect(m.includes('NaN') || m.includes('undefined')).toBe(false)
      }
    }
  })
  it('shows more of the island as progress grows', () => {
    for (const d of DESIGNS) {
      const size = (p: number) => {
        const c = new Canvas()
        drawIsland(c, d, 300, 250, { progress: p })
        return c.markup().length
      }
      expect(size(0.3), d.id).toBeLessThan(size(0.7))
      expect(size(0.7), d.id).toBeLessThan(size(1))
    }
  })
})

/** The island drawn on its own; clip ids are numbered afresh on every drawing, so they are set aside before comparing two. */
const drawn = (d: IslandDesign, opts: Parameters<typeof drawIsland>[4] = {}) => {
  const c = new Canvas()
  drawIsland(c, d, 300, 250, opts)
  return sameIds(c.markup())
}
/** Every upgrade from 0 to the whole draws something new. */
function everyUpgradeShows(d: IslandDesign) {
  const total = stepsTotal(d)
  let before = drawn(d, { progress: 0 })
  for (let u = 1; u <= total; u++) {
    const now = drawn(d, { progress: u / total })
    expect(now === before, `${d.id}: upgrade ${u} of ${total} draws the same as ${u - 1}`).toBe(false)
    before = now
  }
}

describe('every upgrade shows', () => {
  // A 12 by 12 sand island with real sprites: a rock in the middle, a hut that rises in three stages, a palm that grows in two,
  // a rock in the far corner, a boat and the gulls.
  const small: IslandDesign = {
    id: 'every-upgrade-small',
    name: 'Small',
    seed: 3,
    kinds: Array.from({ length: 12 }, () => 's'.repeat(12)),
    heights: Array.from({ length: 12 }, () => '2'.repeat(12)),
    objects: [['rock', 5, 5], ['hut', 6, 6], ['palm', 5, 7], ['bigrock', 0, 0]],
    seaFront: [['sailboat', 4, 13]],
    sky: [['gulls', 3, 1]],
  }

  it('draws something new at every upgrade of a design with pieces', () => {
    expect(stepsTotal(small)).toBe(1 + 3 + 2 + 1 + 1 + 1)
    everyUpgradeShows(small)
  })
  it('draws the whole island at the last upgrade', () => {
    for (const d of [small, ...DESIGNS]) {
      expect(buildList(d)).toHaveLength(stepsTotal(d))
      expect(drawn(d, { progress: 1 }) === drawn(d), d.id).toBe(true)
    }
  })
  it('has the sea and sky things as steps: none at upgrade 0, all once whole', () => {
    for (const d of DESIGNS.filter((x) => (x.seaBack ?? []).length + (x.seaFront ?? []).length + (x.sky ?? []).length > 0)) {
      const bare: IslandDesign = { ...d, id: `${d.id}-bare`, seaBack: [], seaFront: [], sky: [] }
      expect(drawn(d, { progress: 0 }) === drawn(bare, { progress: 0 }), d.id).toBe(true)
      expect(drawn(d).length, d.id).toBeGreaterThan(drawn(bare).length)
      // and each comes in at its own step
      const total = stepsTotal(d)
      const pieces = piecesOf(d)
      buildList(d).forEach((s, k) => {
        if (pieces[s.piece].layer === 'land') return
        expect(drawn(d, { progress: (k + 1) / total }) === drawn(d, { progress: k / total }), `${d.id} step ${k + 1}`).toBe(false)
      })
    }
  })
  it('shows a living feature from the start where its tile is built, and a floating one anywhere', () => {
    const grove = DESIGNS[6]
    const layer = featureLayer('mushrooms', 30, grove)
    const { start, size } = builtAt(grove.kinds.length, 0.02)
    const inFloe = (o: ObjectSpec) => o[1] >= start && o[1] < start + size && o[2] >= start && o[2] < start + size
    expect(layer.some((o) => !inFloe(o))).toBe(true)
    expect(drawn(grove, { progress: 0.02, extras: [layer] }) === drawn(grove, { progress: 0.02, extras: [layer.filter(inFloe)] })).toBe(true)
    const isles = featureLayer('floatingIslands', 8, DESIGNS[7])
    expect(isles.every((o) => o[3]?.air)).toBe(true)
    expect(drawn(DESIGNS[7], { progress: 0.02, extras: [isles] }).length).toBeGreaterThan(drawn(DESIGNS[7], { progress: 0.02 }).length)
  })
  // Tasks 3 and 4 fill these two islands' build lists; Task 7 turns the check on for all ten.
  it.todo('Sandbar draws something new at every one of its upgrades')
  it.todo('Frost Isle draws something new at every one of its upgrades')
})
