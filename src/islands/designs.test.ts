import { describe, expect, it } from 'vitest'
import table from '../../shared/islands.json'
import { Canvas, hasSprite } from './svg'
import { KINDS, WATER, drawIsland, type IslandDesign } from './terrain'
import { DESIGNS } from './designs'

const names = (d: IslandDesign) =>
  [...d.objects, ...(d.seaFront ?? []), ...(d.seaBack ?? []), ...(d.sky ?? [])].map((o) => o[0])

describe('the first five island designs', () => {
  it('are the first five of the island table, in order', () => {
    expect(DESIGNS).toHaveLength(5)
    expect(DESIGNS.map((d) => d.id)).toEqual(table.islands.slice(0, 5).map((i) => i.id))
    expect(DESIGNS.map((d) => d.name)).toEqual(table.islands.slice(0, 5).map((i) => i.name))
  })
  it('are 12 by 12 with a height for every tile and only known tile kinds', () => {
    for (const d of DESIGNS) {
      expect(d.kinds).toHaveLength(12)
      expect(d.heights).toHaveLength(12)
      for (let j = 0; j < 12; j++) {
        expect(d.kinds[j]).toHaveLength(12)
        expect(d.heights[j]).toHaveLength(12)
        for (const k of d.kinds[j]) expect(k in KINDS || k in WATER || k === '.').toBe(true)
      }
    }
  })
  it('only use sprites that are registered (the guard against a missing one)', () => {
    const missing = DESIGNS.flatMap((d) => names(d).filter((n) => !hasSprite(n)).map((n) => `${d.id}:${n}`))
    expect(missing).toEqual([])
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
    const size = (p: number) => {
      const c = new Canvas()
      drawIsland(c, DESIGNS[0], 300, 250, { progress: p })
      return c.markup().length
    }
    expect(size(0.3)).toBeLessThan(size(0.7))
    expect(size(0.7)).toBeLessThan(size(1))
  })
})
