import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stepsTotal } from '../src/islands/build'
import { DESIGNS } from '../src/islands/designs'
import { islandFrame } from '../src/islands/scenes'
import type { FeatureFigures } from '../src/lib/types'

// Island shots: an island at chosen upgrade counts, as the card draws it, for looking at by eye. Each count is one SVG,
// <dir>/<id>-<u>.svg (440 by 340); tools/shoot.sh turns them into PNGs. Writes nothing unless ISLAND_SHOTS_DIR is set.
// Kept outside src/ because the page's tsconfig has no Node types. From the repo root:
//
//   export PATH=$HOME/tools/node/bin:$PATH
//   DIR=.superpowers/sdd/2026-12-17-tidal-every-upgrade-visible/shots
//   ISLAND_SHOTS_DIR=$DIR ISLAND_SHOTS=frost:0,15,30,45,60 nice -n 19 timeout 600 npx vitest run --no-file-parallelism --maxWorkers=1 tools/island-shots
//   tools/shoot.sh $DIR
//
// ISLAND_SHOTS is the island id, a colon, then the upgrade counts (comma separated) or `all`; several islands go space
// separated ("frost:all sandbar:0,60"). A count past the island's steps is drawn as its last step; one that is not a number
// stops the run with an error, and a count given twice is drawn once.
// ISLAND_SHOTS_SHEET=1 writes one contact sheet per island instead, <dir>/<id>-sheet.svg: every count asked for (use `all`)
// in a grid six across, each 220 by 170 with its count in the corner, so one PNG shows them all.
// ISLAND_SHOTS_FIGURES is the living features' figures as JSON over zeros (say '{"weeksActive":8}'); ISLAND_SHOTS_SECS the
// journey progress in seconds the Grand Isle's feature counts from.

const ZERO: FeatureFigures = {
  totalHours: 0, bestStreak: 0, goalDays: 0, weeksActive: 0, subjectHours: [], longestSessionMins: 0, sessions: 0, months20h: 0, examsPassed: 0,
}
const ACROSS = 6
const CELL_W = 220
const CELL_H = 170

function asked(spec: string): { index: number; id: string; counts: number[] }[] {
  return spec
    .split(/[\s;]+/)
    .filter(Boolean)
    .map((part) => {
      const [id, list = 'all'] = part.split(':')
      const index = DESIGNS.findIndex((d) => d.id === id)
      if (index < 0) throw new Error(`No island "${id}": one of ${DESIGNS.map((d) => d.id).join(', ')}`)
      const total = stepsTotal(DESIGNS[index])
      const counts =
        list === 'all'
          ? Array.from({ length: total + 1 }, (_, u) => u)
          : list.split(',').map((u) => {
              const v = Number(u)
              if (u.trim() === '' || !Number.isFinite(v)) throw new Error(`"${u}" in "${part}" is not an upgrade count`)
              return Math.max(0, Math.min(total, Math.trunc(v)))
            })
      // A count asked for twice (or two past the end) is drawn once.
      return { index, id, counts: [...new Set(counts)] }
    })
}

describe.skipIf(!process.env.ISLAND_SHOTS_DIR)('island shots', () => {
  it('writes the SVGs asked for', () => {
    const dir = process.env.ISLAND_SHOTS_DIR!
    mkdirSync(dir, { recursive: true })
    const figures: FeatureFigures = { ...ZERO, ...JSON.parse(process.env.ISLAND_SHOTS_FIGURES || '{}') }
    const secs = process.env.ISLAND_SHOTS_SECS ? Number(process.env.ISLAND_SHOTS_SECS) : undefined
    const islands = asked(process.env.ISLAND_SHOTS || 'frost:all')
    expect(islands.length).toBeGreaterThan(0)
    for (const { index, id, counts } of islands) {
      const total = stepsTotal(DESIGNS[index])
      const frame = (u: number) => islandFrame(index, total > 0 ? u / total : 1, figures, secs)
      if (process.env.ISLAND_SHOTS_SHEET) {
        const rows = Math.ceil(counts.length / ACROSS)
        const w = ACROSS * CELL_W
        const h = rows * CELL_H
        const cells = counts.map((u, k) => {
          const x = (k % ACROSS) * CELL_W
          const y = Math.floor(k / ACROSS) * CELL_H
          const inner = frame(u).replace('<svg ', `<svg x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" `)
          return `${inner}<rect x="${x + 4}" y="${y + 4}" width="40" height="17" rx="4" fill="#000000" fill-opacity="0.55"/>` +
            `<text x="${x + 24}" y="${y + 16.5}" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">${u}</text>`
        })
        writeFileSync(
          `${dir}/${id}-sheet.svg`,
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="sans-serif">` +
            `<rect width="${w}" height="${h}" fill="#0f4a7e"/>${cells.join('')}</svg>`,
        )
      } else {
        for (const u of counts) writeFileSync(`${dir}/${id}-${u}.svg`, frame(u))
      }
    }
  })
})
