import { describe, expect, it } from 'vitest'
import { GRAND_FILL } from '../lib/journey'
import {
  FEATURE_PIECES,
  GROWTH,
  UPGRADES_BY_ISLAND,
  buildList,
  piecesOf,
  stagesAt,
  stepsTotal,
  upgradesFor,
  type Step,
} from './build'
import { builtAt, type IslandDesign, type ObjectSpec } from './terrain'

const N = 12

/** A 12 by 12 sand island, all height 2: b at a corner, a in the middle, a hut (3 stages), one boat and one gull. */
function synthetic(id = 'synthetic', objects?: readonly ObjectSpec[]): IslandDesign {
  return {
    id,
    name: 'Synthetic',
    seed: 1,
    kinds: Array.from({ length: N }, () => 's'.repeat(N)),
    heights: Array.from({ length: N }, () => '2'.repeat(N)),
    objects: objects ?? [
      ['bigrock', 0, 0], // b
      ['rock', 5, 5], // a
      ['hut', 6, 6],
    ],
    seaFront: [['sailboat', 4, 11]],
    sky: [['gulls', 3, 1]],
  }
}

const [B, A, HUT, SKY] = [0, 1, 2, 4]
const inSquare = (n: number, f: number, i: number, j: number) => {
  const { start, size } = builtAt(n, f)
  return i >= start && i < start + size && j >= start && j < start + size
}

describe('the pieces of a design', () => {
  it('are the objects, then the sea at the back, the sea at the front and the sky, with their stages', () => {
    const pieces = piecesOf(synthetic())
    expect(pieces.map((p) => p.spec[0])).toEqual(['bigrock', 'rock', 'hut', 'sailboat', 'gulls'])
    expect(pieces.map((p) => p.layer)).toEqual(['land', 'land', 'land', 'seaFront', 'sky'])
    expect(pieces.map((p) => p.stages)).toEqual([1, 1, 3, 1, 1])
    expect(pieces[HUT].how).toBe('build')
    expect(pieces[A].how).toBe('grow')
  })
  it('take a stage count from an object\'s own `stages` option over the table', () => {
    const pieces = piecesOf(synthetic('over', [['rock', 5, 5, { stages: 2 }], ['hut', 6, 6, { stages: 1 }]]))
    expect(pieces.map((p) => p.stages)).toEqual([2, 1, 1, 1])
  })
  it('leave out the sprites a feature stands in for', () => {
    expect(FEATURE_PIECES.sandbar).toEqual(['lighthouse'])
    expect(FEATURE_PIECES.volcano).toEqual(['lavaglow'])
    const d = synthetic('sandbar', [['lighthouse', 5, 5], ['rock', 4, 4]])
    expect(piecesOf(d).map((p) => p.spec[0])).toEqual(['rock', 'sailboat', 'gulls'])
  })
  it('have a height for every building that goes up in stages', () => {
    for (const [name, g] of Object.entries(GROWTH)) {
      if (g.how === 'build') expect(g.height, name).toBeGreaterThan(0)
    }
  })
})

describe('the build list', () => {
  const design = synthetic()
  const list = buildList(design)
  const total = stepsTotal(design)

  it('has one step per stage, and each piece\'s stages come in order 1..k, once each', () => {
    expect(total).toBe(1 + 1 + 3 + 1 + 1)
    expect(list).toHaveLength(total)
    const pieces = piecesOf(design)
    pieces.forEach((p, i) => {
      expect(list.filter((s) => s.piece === i).map((s) => s.stage)).toEqual(Array.from({ length: p.stages }, (_, k) => k + 1))
    })
  })
  it('only builds a land piece once its tile is inside the built square at that upgrade', () => {
    const pieces = piecesOf(design)
    list.forEach((s, k) => {
      const p = pieces[s.piece]
      if (p.layer === 'land') expect(inSquare(N, (k + 1) / total, p.spec[1], p.spec[2]), `step ${k + 1}`).toBe(true)
    })
  })
  it('puts the centre first and the corner only once the corner is built, in list order otherwise', () => {
    expect(list[0]).toEqual({ piece: A, stage: 1 })
    expect(inSquare(N, 1 / total, 0, 0)).toBe(false)
    const at = list.findIndex((s) => s.piece === B)
    expect(at).toBeGreaterThan(0)
    expect(inSquare(N, (at + 1) / total, 0, 0)).toBe(true)
    // the boat's turn comes at upgrade 2 (of 7, two sea and sky pieces: due at 2 and 5)
    expect(list[1]).toEqual({ piece: 3, stage: 1 })
    expect(list[2]).toEqual({ piece: B, stage: 1 })
    expect(list[3]).toEqual({ piece: HUT, stage: 1 })
  })
  it('leaves a gap of at least two steps before a later stage, unless nothing else could go', () => {
    const last = new Map<number, number>()
    const placed = new Set<number>()
    list.forEach((s, k) => {
      if (s.stage > 1) {
        const gap = k - last.get(s.piece)!
        if (gap < 2) expect(placed.size, `step ${k + 1}`).toBe(piecesOf(design).length)
      }
      last.set(s.piece, k)
      placed.add(s.piece)
    })
    // the hut's second stage is two steps after its first, with the gulls taken in between
    expect(list.map((s) => `${s.piece}.${s.stage}`)).toEqual(['1.1', '3.1', '0.1', '2.1', '4.1', '2.2', '2.3'])
  })
  it('goes straight on with the next stage when nothing else is left', () => {
    const lone = synthetic('lone', [['hut', 6, 6]])
    const only: readonly Step[] = buildList({ ...lone, seaFront: [], sky: [] })
    expect(only).toEqual([{ piece: 0, stage: 1 }, { piece: 0, stage: 2 }, { piece: 0, stage: 3 }])
  })
  it('spreads the sea and sky pieces through the build, each at its turn', () => {
    // twelve rocks in the middle (built from the first upgrade) and three boats: 15 upgrades, boats due at 4, 8 and 11
    const middle: ObjectSpec[] = []
    for (let j = 4; j < 7; j++) for (let i = 4; i < 8; i++) middle.push(['rock', i, j])
    const boats: ObjectSpec[] = [['sailboat', 2, 13], ['rowboat', 6, 13], ['sailboat', 9, 13]]
    const spread: IslandDesign = { ...synthetic('spread', middle), seaFront: boats, sky: [] }
    const steps = buildList(spread)
    expect(steps).toHaveLength(15)
    const at = steps.flatMap((s, k) => (s.piece >= 12 ? [k + 1] : []))
    expect(at).toEqual([4, 8, 11])
    expect(steps.filter((s) => s.piece >= 12).map((s) => s.piece)).toEqual([12, 13, 14])
  })
  it('lets a due growth stage go first and takes the sea piece at the next upgrade', () => {
    // 7 upgrades and one sky piece, due at round(7 / 2) = 4; the palm planted at 2 is due its second stage at 4 too
    const objects: ObjectSpec[] = [['rock', 6, 6], ['palm', 5, 5], ['rock', 4, 4], ['rock', 7, 7], ['rock', 5, 6]]
    const d: IslandDesign = { ...synthetic('clash', objects), seaFront: [] }
    expect(stepsTotal(d)).toBe(7)
    expect(buildList(d).map((s) => `${s.piece}.${s.stage}`)).toEqual(['0.1', '1.1', '2.1', '1.2', '5.1', '3.1', '4.1'])
  })
  it('otherwise takes the sea and the sky only when no land piece is ready', () => {
    const pieces = piecesOf(design)
    const seaDue = [2, 5]
    const placed = new Set<number>()
    let sea = 0
    list.forEach((s, k) => {
      const p = pieces[s.piece]
      if (s.stage === 1 && p.layer !== 'land') {
        sea += 1
        const ready = pieces.some(
          (q, i) => q.layer === 'land' && !placed.has(i) && inSquare(N, (k + 1) / total, q.spec[1], q.spec[2]),
        )
        if (k + 1 < seaDue[sea - 1]) expect(ready, `step ${k + 1}`).toBe(false)
      }
      if (s.stage === 1) placed.add(s.piece)
    })
  })
  it('skips an upgrade at which nothing is ready, and still takes every piece', () => {
    // ten rocks on the far corner and no sea or sky: at the first upgrade the floe is 8 wide and the corner not yet built
    const corner = { ...synthetic('corners', Array.from({ length: 10 }, (): ObjectSpec => ['rock', 0, 0])), seaFront: [], sky: [] }
    expect(inSquare(N, 1 / 10, 0, 0)).toBe(false)
    const steps = buildList(corner)
    expect(steps).toHaveLength(10)
    expect(new Set(steps.map((s) => s.piece)).size).toBe(10)
  })
  it('is the same on two calls and for a fresh copy of the design', () => {
    expect(buildList(design)).toEqual(list)
    expect(buildList(synthetic())).toEqual(list)
  })
})

describe('where a count of upgrades has got to', () => {
  const design = synthetic()
  const total = stepsTotal(design)
  const pieces = piecesOf(design)

  it('is empty at none, and has every piece at its last stage at the full count', () => {
    expect(stagesAt(design, 0).size).toBe(0)
    const all = stagesAt(design, total)
    expect(all.size).toBe(pieces.length)
    pieces.forEach((p, i) => expect(all.get(i)?.stage).toBe(p.stages))
  })
  it('gives each piece its stage and the index of the step that last changed it', () => {
    const list = buildList(design)
    const part = stagesAt(design, 4)
    expect(part.get(HUT)).toEqual({ stage: 1, lastStep: 3 })
    expect(part.get(A)).toEqual({ stage: 1, lastStep: 0 })
    expect(part.has(SKY)).toBe(false)
    expect(stagesAt(design, 6).get(HUT)).toEqual({ stage: 2, lastStep: 5 })
    expect(list[5]).toEqual({ piece: HUT, stage: 2 })
  })
  it('clamps a count past the end or below nothing', () => {
    expect(stagesAt(design, total + 9)).toEqual(stagesAt(design, total))
    expect(stagesAt(design, -3).size).toBe(0)
  })
  it('turns a fraction into a count: rounded, clamped', () => {
    expect(upgradesFor(design, 0)).toBe(0)
    expect(upgradesFor(design, 1)).toBe(total)
    expect(upgradesFor(design, 0.5)).toBe(Math.round(total / 2))
    expect(upgradesFor(design, 1.7)).toBe(total)
    expect(upgradesFor(design, -1)).toBe(0)
    expect(upgradesFor(design, Number.NaN)).toBe(0)
  })
})

describe('the upgrades each island has', () => {
  it('are the steps its build list must have', () => {
    expect(UPGRADES_BY_ISLAND).toEqual({
      sandbar: 60,
      jungle: 40,
      pharaoh: 30,
      frost: 60,
      candy: 40,
      volcano: 50,
      mushroom: 40,
      aether: 40,
      shadow: 35,
      grand: 40,
    })
    expect(UPGRADES_BY_ISLAND.grand).toBe(GRAND_FILL)
  })
})
