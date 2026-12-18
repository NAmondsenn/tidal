/**
 * The build list: the order an island's pieces go up in, one upgrade at a time. Every piece of a design (the objects on the
 * land, then the sea and sky things) is a step, and the bigger ones (a house, a pyramid, a palm) take two or three steps to go
 * from a sapling or a scaffold to the finished thing. The list depends only on the design, so the same number of upgrades always
 * gives the same picture, and a later step never moves a piece that already stands. The sprites are drawn elsewhere.
 */
import table from '../../shared/islands.json'
import { GRAND_FILL } from '../lib/journey'
import { builtAt, type IslandDesign, type ObjectSpec } from './terrain'

export type PieceLayer = 'land' | 'seaBack' | 'seaFront' | 'sky'
/** `grow`: it is drawn smaller and scales up (a tree, a bush); `build`: a scaffold goes up and then the thing is revealed. */
export type Growth = 'grow' | 'build'

export interface Piece {
  spec: ObjectSpec
  layer: PieceLayer
  /** How many upgrades it takes to finish. */
  stages: 1 | 2 | 3
  how: Growth
}

/** One upgrade: which piece (an index into `piecesOf`) and which stage of it, counted from 1. */
export interface Step {
  piece: number
  stage: number
}

/**
 * The sprites that take more than one stage, by name (any other sprite is one stage). `height` is how tall a `build` sprite is
 * above its ground point, in px, for its scaffold and its reveal; measured from the drawing, the top of its tallest solid part
 * (a chimney's smoke or a faint glow is left out), rounded up.
 * `half` is how far either side of a building its scaffold poles stand, in px, where 14 would cut across its walls or stand
 * well clear of them.
 * An object's own `stages` option overrides the stage count for that one piece. That option is for this list only: it must
 * not go to the sprite as a drawing option (drawing strips it, as it does z, dx and dy).
 */
export const GROWTH: Record<string, { stages: 2 | 3; how: Growth; height?: number; half?: number }> = {}
const grow2 = 'palm palml tree jtree jtree2 pine snowpine bush fern reeds mush_big mush_purple crystals crystals_c deadtree cotton cotton_b lollipop lollipop_b lollipop_y snowman topiary icecrystal banana basalt cindercone ashtree sulphur mush_glow pumpkins'
for (const name of grow2.split(' ')) GROWTH[name] = { stages: 2, how: 'grow' }
const build3: Record<string, number> = {
  cabin: 28, igloo: 21, hut: 20, sandcastle: 22, pyramid: 40, pyramid_s: 21, sphinx: 16, candycastle: 59, gingerbread: 31,
  mushhouse: 32, castle: 74, palace: 52, tower: 72, villa: 18, portal: 38,
}
for (const [name, height] of Object.entries(build3)) GROWTH[name] = { stages: 3, how: 'build', height }
const build2: Record<string, number> = { jetty: 2, gate: 25, tent: 18, obelisk: 35, fountain: 23, goldarch: 33, cupcake_big: 46, starpillar: 31 }
for (const [name, height] of Object.entries(build2)) GROWTH[name] = { stages: 2, how: 'build', height }
// The buildings much wider or narrower than 28 px: their poles just outside their walls (from their drawings).
const halves: Record<string, number> = {
  castle: 20, candycastle: 20, palace: 25, pyramid: 31, pyramid_s: 16, mushhouse: 17, sandcastle: 11, starpillar: 8,
}
for (const [name, half] of Object.entries(halves)) GROWTH[name].half = half

/**
 * By island id, the design sprites the island's living feature stands in for. They are not steps: they always show once their
 * tile is built, and the feature draws its own bigger version over them.
 */
export const FEATURE_PIECES: Record<string, readonly string[]> = {
  sandbar: ['lighthouse'],
  volcano: ['lavaglow'],
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)

function stagesOfSpec(spec: ObjectSpec): 1 | 2 | 3 {
  const own = Math.trunc(Number(spec[3]?.stages))
  if (own >= 1 && own <= 3) return own as 1 | 2 | 3
  return GROWTH[spec[0]]?.stages ?? 1
}

/** The design's pieces in list order: the objects (less the feature's own), then the sea at the back, the sea at the front, the sky. */
export function piecesOf(design: IslandDesign): Piece[] {
  const feature = new Set(FEATURE_PIECES[design.id] ?? [])
  const make = (spec: ObjectSpec, layer: PieceLayer): Piece => ({
    spec,
    layer,
    stages: stagesOfSpec(spec),
    how: GROWTH[spec[0]]?.how ?? 'grow',
  })
  return [
    ...design.objects.filter((o) => !feature.has(o[0])).map((o) => make(o, 'land')),
    ...(design.seaBack ?? []).map((o) => make(o, 'seaBack')),
    ...(design.seaFront ?? []).map((o) => make(o, 'seaFront')),
    ...(design.sky ?? []).map((o) => make(o, 'sky')),
  ]
}

/** How many upgrades the whole design takes: one for each stage of each piece. */
export function stepsTotal(design: IslandDesign): number {
  return piecesOf(design).reduce((sum, p) => sum + p.stages, 0)
}

const MEMO = new Map<string, { design: IslandDesign; steps: readonly Step[] }>()

/**
 * The order the steps go in. At upgrade u of the total the island is built to `builtAt(n, u / total)`, and the step is, first
 * that applies:
 *  1. a started piece whose next stage is due (two upgrades after its last), the earliest due and then the earliest in the list;
 *  2. else the next sea or sky piece if one is due: with S of them, the k-th (from 0) is due at upgrade round(total * (k + 1) /
 *     (S + 1)), so they come spread through the build rather than all at the end (one that meets a growth stage comes next);
 *  3. else the first piece on the land (list order) not yet placed whose tile is inside the built square;
 *  4. else the first sea or sky piece not yet placed (ahead of its turn);
 *  5. else the started piece with the earliest due, whatever its due.
 * If none applies (land pieces are left but none of their tiles is built yet) that upgrade is skipped and the walk goes on, past
 * the total if it must (by then the whole square is built), so every stage of every piece is in the list once. Only a design
 * with too few pieces near its middle skips; its later steps then wait for their tiles when drawn. It is kept per design id (and
 * worked out again if the design given is not the one kept).
 */
export function buildList(design: IslandDesign): readonly Step[] {
  const hit = MEMO.get(design.id)
  if (hit && hit.design === design) return hit.steps
  const pieces = piecesOf(design)
  const total = pieces.reduce((sum, p) => sum + p.stages, 0)
  const n = design.kinds.length
  const placed = new Set<number>()
  const pending: { piece: number; next: number; due: number }[] = []
  const steps: Step[] = []
  const byDue = (a: { piece: number; due: number }, b: { piece: number; due: number }) => a.due - b.due || a.piece - b.piece
  const seaCount = pieces.filter((p) => p.layer !== 'land').length
  const seaDue = Array.from({ length: seaCount }, (_, k) => Math.round((total * (k + 1)) / (seaCount + 1)))
  let seaPlaced = 0
  for (let u = 1; steps.length < total; u++) {
    const { start, size } = builtAt(n, Math.min(1, u / total))
    // From the last upgrade on the island is whole: every piece is ready (one placed off the tiles too, so the walk ends).
    const ready = (p: Piece) => {
      const [, i, j] = p.spec
      return u >= total || (i >= start && i < start + size && j >= start && j < start + size)
    }
    let piece = -1
    let stage = 1
    const due = pending.filter((q) => q.due <= u).sort(byDue)[0]
    if (due) {
      piece = due.piece
      stage = due.next
    } else {
      // how many sea and sky pieces should be in by now
      const seaWanted = seaDue.filter((at) => at <= u).length
      if (seaPlaced < seaWanted) piece = pieces.findIndex((p, i) => !placed.has(i) && p.layer !== 'land')
      if (piece < 0) piece = pieces.findIndex((p, i) => !placed.has(i) && p.layer === 'land' && ready(p))
      if (piece < 0) piece = pieces.findIndex((p, i) => !placed.has(i) && p.layer !== 'land')
      if (piece < 0) {
        const late = [...pending].sort(byDue)[0]
        if (late) {
          piece = late.piece
          stage = late.next
        }
      }
    }
    if (piece < 0) continue
    steps.push({ piece, stage })
    if (stage === 1 && pieces[piece].layer !== 'land') seaPlaced += 1
    placed.add(piece)
    const at = pending.findIndex((q) => q.piece === piece)
    if (at >= 0) pending.splice(at, 1)
    if (stage < pieces[piece].stages) pending.push({ piece, next: stage + 1, due: u + 2 })
  }
  MEMO.set(design.id, { design, steps })
  return steps
}

/**
 * After the first `upgrades` steps: each piece that stands, with its stage and the index (in the build list, from 0) of the step
 * that last changed it. A piece not yet started is left out.
 */
export function stagesAt(design: IslandDesign, upgrades: number): Map<number, { stage: number; lastStep: number }> {
  const out = new Map<number, { stage: number; lastStep: number }>()
  const list = buildList(design)
  const count = Math.max(0, Math.min(list.length, Math.trunc(upgrades) || 0))
  for (let k = 0; k < count; k++) out.set(list[k].piece, { stage: list[k].stage, lastStep: k })
  return out
}

/** How many upgrades a drawing at `fraction` (0 to 1) of the island stands at. */
export function upgradesFor(design: IslandDesign, fraction: number): number {
  return Math.round(clamp01(fraction) * stepsTotal(design))
}

/** The upgrades each island has (finish minutes over minutes per upgrade; the Grand Isle never finishes, so its fill). */
export const UPGRADES_BY_ISLAND: Readonly<Record<string, number>> = Object.fromEntries(
  table.islands.map((i) => [i.id, i.finishMins === null ? GRAND_FILL : i.finishMins / i.upgradeMins]),
)
