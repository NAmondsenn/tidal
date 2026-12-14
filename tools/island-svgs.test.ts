import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DESIGNS } from '../src/islands/designs'
import { Canvas, D, DP, seeded } from '../src/islands/svg'
import { featureLayerFor } from '../src/islands/features'
import { drawIsland } from '../src/islands/terrain'
import islands from '../shared/islands.json'
import type { FeatureFigures } from '../src/lib/types'

// Writes the ten islands as whole-page SVGs for a side-by-side look with `python3 layout.py one N` (layout.py's one_svg frame).
// Only when ISLAND_SVG_DIR is set; the normal run writes nothing. Kept outside src/ because the page's tsconfig has no Node types.
// ISLAND_SVG_DIR=/some/dir npx vitest run --no-file-parallelism --maxWorkers=1 tools/island-svgs
describe.skipIf(!process.env.ISLAND_SVG_DIR)('island SVGs for comparison', () => {
  it('writes ts0.svg to ts9.svg', () => {
    expect(DESIGNS).toHaveLength(10)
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

// Each island finished, with its feature at a low level (one step) and a high one (the cap), as feat0-low.svg to feat9-high.svg.
const none: FeatureFigures = { totalHours: 0, bestStreak: 0, goalDays: 0, weeksActive: 0, subjectHours: [], longestSessionMins: 0, sessions: 0, months20h: 0, examsPassed: 0 }
const LOW: FeatureFigures = { totalHours: 10, bestStreak: 3, goalDays: 5, weeksActive: 2, subjectHours: [3], longestSessionMins: 30, sessions: 10, months20h: 1, examsPassed: 1 }
const HIGH: FeatureFigures = { totalHours: 130, bestStreak: 40, goalDays: 45, weeksActive: 14, subjectHours: [60, 36, 20, 12, 8, 5, 3, 2, 1, 0.4], longestSessionMins: 250, sessions: 310, months20h: 9, examsPassed: 30 }
describe.skipIf(!process.env.ISLAND_SVG_DIR)('island SVGs with their living features', () => {
  it('writes feat0-low.svg to feat9-high.svg', () => {
    const grandUnlock = islands.islands[9].unlockMins * 3600
    DESIGNS.forEach((d, k) => {
      for (const [name, f, progress] of [['low', LOW, grandUnlock + 10 * 3600], ['high', HIGH, grandUnlock + 250 * 3600]] as const) {
        const n = d.kinds.length
        const top = Math.max(...d.heights.flatMap((r) => [...r].map(Number)))
        const pad = 150
        const H = Math.trunc(n * DP + top * D + 170 + pad)
        const c = new Canvas()
        c.svgOpen(500, H)
        c.rect(0, 0, 500, H, '#0f4a7e')
        drawIsland(c, d, 250, H - (n * DP) / 2 - 60, { extras: [featureLayerFor(k, { ...none, ...f }, progress)] })
        c.svgClose()
        writeFileSync(`${process.env.ISLAND_SVG_DIR}/feat${k}-${name}.svg`, c.markup())
      }
    })
  })
})
