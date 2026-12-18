import { describe, expect, it } from 'vitest'
import table from '../../shared/islands.json'
import { UPGRADES_BY_ISLAND, buildList, piecesOf, stepsTotal } from './build'
import { FEATURE_CAPS, featureLayer } from './features'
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

/** The features that are a list of sprites, one a level; the others are one sprite that grows. */
const LIST_FEATURES = ['lollipops', 'mushrooms', 'floatingIslands', 'lanterns', 'villas']
/**
 * The pieces that belong on the water and may stand on a water tile: mist, a rubber ring, stepping stones, a lily pad, a boat on
 * the Nile, marshmallows in the chocolate river.
 */
const ON_WATER = new Set(['steam', 'ring', 'stones', 'lilypad', 'felucca', 'marshmallows'])

/**
 * The rules a filled island keeps: its build list is exactly its upgrades long and skips none (each land piece's step lands on
 * a tile built by that upgrade), no two land pieces or feature sprites (the feature at its cap) share a tile, the tiles where the
 * bridges meet (the middle of the front and back rows) stay clear, a land piece stands on land unless it belongs on the water,
 * and the feature at its cap still has all its sprites.
 */
function keepsTheRules(d: IslandDesign) {
  const upgrades = UPGRADES_BY_ISLAND[d.id]
  const n = d.kinds.length
  const list = buildList(d)
  expect(stepsTotal(d), d.id).toBe(upgrades)
  expect(list, d.id).toHaveLength(upgrades)
  const pieces = piecesOf(d)
  list.forEach((s, k) => {
    const [name, i, j] = pieces[s.piece].spec
    if (pieces[s.piece].layer !== 'land') return
    const { start, size } = builtAt(n, (k + 1) / upgrades)
    const inside = i >= start && i < start + size && j >= start && j < start + size
    expect(inside, `${d.id}: step ${k + 1}, ${name} at ${i},${j}, comes before its tile`).toBe(true)
  })
  const feature = table.islands.find((x) => x.id === d.id)!.feature.id
  const layer = featureLayer(feature, FEATURE_CAPS[feature], d)
  expect(layer.length, d.id).toBe(LIST_FEATURES.includes(feature) ? FEATURE_CAPS[feature] : 1)
  const standing = [...pieces.filter((p) => p.layer === 'land').map((p) => p.spec), ...layer.filter((o) => !o[3]?.air)]
  const seen = new Map<string, string>()
  for (const [name, i, j] of standing) {
    const at = `${i},${j}`
    expect(seen.get(at), `${d.id}: ${name} and ${seen.get(at)} both at ${at}`).toBeUndefined()
    seen.set(at, name)
    const bridge = (j === 0 || j === n - 1) && Math.abs(i - (n - 1) / 2) <= 1
    expect(bridge, `${d.id}: ${name} at ${at} is where a bridge meets the island`).toBe(false)
  }
  for (const p of pieces.filter((x) => x.layer === 'land')) {
    const [name, i, j] = p.spec
    const water = d.kinds[j]?.[i] in WATER
    expect(water && !ON_WATER.has(name), `${d.id}: ${name} at ${i},${j} stands in the water`).toBe(false)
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
  // Each island's build list, one test each (Tasks 3 to 7), then the exact counts of all ten together.
  it('Sandbar has a step for each of its 60 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'sandbar')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Jungle Falls has a step for each of its 40 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'jungle')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it("Pharaoh's Sands has a step for each of its 30 upgrades, and each draws something new", () => {
    const d = DESIGNS.find((x) => x.id === 'pharaoh')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Frost Isle has a step for each of its 60 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'frost')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Candy Isle has a step for each of its 40 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'candy')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Volcano Isle has a step for each of its 50 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'volcano')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Mushroom Grove has a step for each of its 40 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'mushroom')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Aether Isle has a step for each of its 40 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'aether')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('Shadow Isle has a step for each of its 35 upgrades, and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'shadow')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('the Grand Isle has a step for each of its 40 upgrades (its fill), and each draws something new', () => {
    const d = DESIGNS.find((x) => x.id === 'grand')!
    keepsTheRules(d)
    everyUpgradeShows(d)
  })
  it('every island has exactly its upgrades in steps', () => {
    for (const d of DESIGNS) {
      expect(stepsTotal(d), d.id).toBe(UPGRADES_BY_ISLAND[d.id])
      expect(buildList(d), d.id).toHaveLength(UPGRADES_BY_ISLAND[d.id])
    }
  })
})
