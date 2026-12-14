import { describe, expect, it } from 'vitest'
import table from '../../shared/islands.json'
import { Canvas, hasSprite } from './svg'
import { KINDS, WATER, drawIsland, type IslandDesign } from './terrain'
import { DESIGNS } from './designs'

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
