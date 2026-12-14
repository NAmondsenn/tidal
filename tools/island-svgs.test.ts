import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DESIGNS } from '../src/islands/designs'
import { Canvas, D, DP, seeded } from '../src/islands/svg'
import { drawIsland } from '../src/islands/terrain'

// Writes the five islands as whole-page SVGs for a side-by-side look with `python3 layout.py one N` (layout.py's one_svg frame).
// Only when ISLAND_SVG_DIR is set; the normal run writes nothing. Kept outside src/ because the page's tsconfig has no Node types.
// ISLAND_SVG_DIR=/some/dir npx vitest run --no-file-parallelism --maxWorkers=1 tools/island-svgs
describe.skipIf(!process.env.ISLAND_SVG_DIR)('island SVGs for comparison', () => {
  it('writes ts0.svg to ts4.svg', () => {
    expect(DESIGNS).toHaveLength(5)
    DESIGNS.forEach((d, k) => {
      const n = d.kinds.length
      const top = Math.max(...d.heights.flatMap((r) => [...r].map(Number)))
      const H = Math.trunc(n * DP + top * D + 170)
      const c = new Canvas()
      c.svgOpen(400, H)
      c.rect(0, 0, 400, H, '#0f4a7e')
      const r = seeded(5)
      for (let w = 0; w < Math.trunc(H / 5); w++) {
        const x = r.uniform(-10, 400)
        const y = r.uniform(0, H)
        const ww = r.uniform(6, 12)
        c.emit(
          `<path d="M${x.toFixed(1)} ${y.toFixed(1)} q${(ww / 4).toFixed(1)} -2.4 ${(ww / 2).toFixed(1)} 0 t${(ww / 2).toFixed(1)} 0" stroke="#3f86c0" stroke-opacity="${r.uniform(0.45, 0.85).toFixed(2)}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
        )
      }
      drawIsland(c, d, 200, H - (n * DP) / 2 - 60)
      c.svgClose()
      writeFileSync(`${process.env.ISLAND_SVG_DIR}/ts${k}.svg`, c.markup())
    })
  })
})
