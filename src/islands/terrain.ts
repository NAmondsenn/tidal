/**
 * Island ground: seamless square tiles, cliff faces, water, and small scattered details, and `drawIsland` with the progress
 * rules. A port of terrain.py from the island mockups (.superpowers/island-mockups). The sprites are registered by name in
 * svg.ts (the later tasks add the real ones); terrain.py imported its sprite modules here, which the page's scene code does
 * instead.
 */
import { GROWTH, piecesOf, stagesAt, upgradesFor } from './build'
import { drawStaged } from './growth'
import { Canvas, D, DP, K, S, Rng, drawSprite, grey, pyRound, seeded, shade, type SpriteOpts } from './svg'

/** top, cliff face, lip along the top of a cliff (or null) */
export const KINDS: Record<string, readonly [string, string, string | null]> = {
  s: ['#f4dca0', '#d9b46f', null], // sand
  d: ['#f2c46e', '#cf9b4b', null], // desert sand
  t: ['#e9cd92', '#c49c58', null], // sandstone paving
  g: ['#6cc96f', '#9b6a3f', '#58b85e'], // grass
  j: ['#3e9f57', '#8a5c36', '#33904c'], // jungle floor
  r: ['#a7a7ad', '#86868d', null], // rock
  b: ['#4a4246', '#2f2a2d', null], // basalt
  n: ['#f4f8fc', '#c3d2df', '#ffffff'], // snow
  i: ['#c6ecfc', '#93cbe6', null], // ice
  k: ['#ffc6dc', '#f09bbf', '#ffffff'], // candy floor with icing drips
  f: ['#fff4f8', '#f5c9da', '#ffffff'], // frosting
  m: ['#2fae9f', '#5a3f2e', '#259486'], // glow moss
  e: ['#bba3ff', '#7d5fd1', '#d8caff'], // aether ground
  h: ['#3d3557', '#221d33', null], // shadow stone
  M: ['#f7f4ee', '#d6d0c2', null], // marble
  u: ['#7ad46f', '#9b6a3f', '#66c45e'], // lawn
  y: ['#c99a62', '#8c6538', null], // wooden decking
  p: ['#d9c7a2', '#b39d74', null], // dirt path
}

/** top, face */
export const WATER: Record<string, readonly [string, string]> = {
  w: ['#4fc3ec', '#3aa6d4'],
  o: ['#5fe0f5', '#36bdd6'],
  c: ['#7a4528', '#5e331d'],
  l: ['#ff7a1f', '#e05310'],
  q: ['#5ef2b3', '#2fc08a'],
}

const SPR = ['#ff5fa2', '#7ad7ff', '#ffe066', '#8ef0a0', '#ffffff', '#b07cf5']

/**
 * [sprite name, column, row, options]. The options go to the sprite, except z (draw row shift), dx and dy (pixel shift), stages
 * (for the build list), and for a feature layer air and over.
 */
export interface ObjOpts extends SpriteOpts {
  z?: number
  dx?: number
  dy?: number
  /** How many upgrades this one piece takes, over its sprite's usual count (build.ts). */
  stages?: number
  /** A feature sprite that does not stand on its tile (in the sky, over the sea, hovering): the tile keeps its ground detail. */
  air?: boolean
  /** A feature sprite that stands in for the design's own sprite of the same name on the same tile (its taller or bigger self). */
  over?: boolean
}
export type ObjectSpec = readonly [string, number, number, ObjOpts?]
/** A list of sprites placed on an island (the living feature): [name, i, j, opts]. */
export type FeatureLayer = readonly ObjectSpec[]

export interface IslandDesign {
  id: string
  name: string
  seed: number
  /** Rows of tile kinds, back (row 0) to front; '.' is no tile. */
  kinds: readonly string[]
  /** Rows of heights in levels, same shape as kinds. */
  heights: readonly string[]
  objects: readonly ObjectSpec[]
  seaFront?: readonly ObjectSpec[]
  seaBack?: readonly ObjectSpec[]
  sky?: readonly ObjectSpec[]
}

export interface DrawOpts {
  scale?: number
  locked?: boolean
  /** 0..1: how far along the island is, as a share of its upgrades. Left out, the island is drawn whole. */
  progress?: number
  /**
   * Feature layers, drawn on top of the island's own objects at any progress: a sprite on the land once its tile is built, a
   * floating (`air`) one always.
   */
  extras?: readonly FeatureLayer[]
  /**
   * The build list's steps from this index (from 0) on are new since the picture was last shown: the pieces they changed are
   * drawn for the drop-in, each in a `piece-new` group (`piece-grown` for one already standing before them) with a delay class
   * (`piece-d0` to `piece-d11`, in the order their steps came) and a `piece-halo` glow under it (not under a sky piece), which
   * the page's stylesheet animates. Only with `progress`; nothing else moves.
   */
  fresh?: number
}

export interface Placed {
  ox: number
  oy: number
  n: number
  scale: number
  cx: number
  cy: number
}

// The drop-in's delay classes (piece-d0 to piece-d11 in app.css), and the half width of the glow under a fresh piece: most of a tile.
const FRESH_DELAYS = 12
const HALO_RX = 0.7 * S

type Land = Map<string, [string, number]>
const key = (i: number, j: number) => `${i},${j}`
const f1 = (v: number) => v.toFixed(1)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function decor(c: Canvas, k: string, x: number, y: number, r: Rng): void {
  const cx = x + S / 2
  const cy = y + DP / 2
  const p = r.random()
  const ux = cx + r.uniform(-5, 5)
  const uy = cy + r.uniform(-2.5, 2.5)
  if (k === 's') {
    if (p < 0.3) {
      c.circ(ux, uy, 0.9, '#fff3dc')
      c.circ(ux + 2.4, uy + 1, 0.7, '#e8c98a')
    }
  } else if (k === 'd') {
    if (p < 0.4) c.path(`M${f1(ux - 5)} ${f1(uy)} q2.5 -1.6 5 0 t5 0`, { stroke: '#d9a95a', sw: 0.7 })
  } else if (k === 'g' || k === 'u') {
    if (p < 0.4) {
      for (const dx of [-1.6, 0, 1.6]) c.line(ux + dx, uy, ux + dx * 1.6, uy - 3, '#3f9e52', 0.8)
    } else if (p < 0.55) {
      c.circ(ux, uy, 1.1, r.choice(['#ff6b8a', '#ffd84f', '#ffffff', '#b07cf5']))
      c.circ(ux, uy, 0.4, '#fff3b0')
    }
  } else if (k === 'j') {
    if (p < 0.45) {
      for (const a of [220, 270, 320]) c.leaf(ux, uy, a, 5, 1.1, '#2a7a42', 0.1)
    } else if (p < 0.55) c.circ(ux, uy, 1.2, r.choice(['#ff4f4f', '#ffb000', '#ff6bd5']))
  } else if (k === 'r') {
    if (p < 0.25) c.path(`M${f1(ux - 3)} ${f1(uy)} l2 1 l2 -1.5 l2 1`, { stroke: '#86868d', sw: 0.7 })
  } else if (k === 'b') {
    if (p < 0.3) c.path(`M${f1(ux - 4)} ${f1(uy)} l2.5 1 l2 -1.5 l3 1`, { stroke: '#ff7a1f', sw: 1, extra: ' opacity="0.9"' })
    else if (p < 0.45) c.circ(ux, uy, 0.9, '#6a6064')
  } else if (k === 'n') {
    if (p < 0.3) c.path(`M${f1(ux)} ${f1(uy - 2)} v4 M${f1(ux - 2)} ${f1(uy)} h4`, { stroke: '#ffffff', sw: 0.8 })
    else if (p < 0.45) c.ell(ux, uy, 3, 1.3, '#dbe6f0')
  } else if (k === 'i') {
    if (p < 0.4) c.path(`M${f1(ux - 4)} ${f1(uy - 1)} l3 1.5 l2 -1 l3 2`, { stroke: '#ffffff', sw: 0.7, extra: ' opacity="0.9"' })
    else if (p < 0.55) c.ell(ux, uy, 2.4, 0.8, '#ffffff', ' opacity="0.7"')
  } else if (k === 'k') {
    for (let n = p < 0.7 ? 3 : 0; n > 0; n--) {
      const sx = cx + r.uniform(-7, 7)
      const sy = cy + r.uniform(-4, 4)
      c.line(sx, sy, sx + r.choice([-1.2, 1.2]), sy + 0.6, r.choice(SPR), 1)
    }
  } else if (k === 'f') {
    if (p < 0.5) {
      for (let n = 0; n < 3; n++) c.circ(cx + r.uniform(-7, 7), cy + r.uniform(-4, 4), 0.9, r.choice(['#ff9cc6', '#9fd8ff', '#ffe066']))
    }
  } else if (k === 'm') {
    if (p < 0.3) {
      c.circ(ux, uy, 2, '#7ff7ef', ' opacity="0.25"')
      c.circ(ux, uy, 0.7, '#b6fff8')
    } else if (p < 0.45) {
      c.line(ux, uy, ux, uy - 2.4, '#f2e8d5', 0.8)
      c.circ(ux, uy - 2.6, 1.2, '#e8434b')
    }
  } else if (k === 'e') {
    if (p < 0.35) c.path(`M${f1(ux)} ${f1(uy - 1.8)} v3.6 M${f1(ux - 1.8)} ${f1(uy)} h3.6`, { stroke: '#f3edff', sw: 0.7 })
    else if (p < 0.45) c.circ(ux, uy, 1.6, '#e6dcff', ' opacity="0.5"')
  } else if (k === 'h') {
    if (p < 0.25) c.path(`M${f1(ux - 3)} ${f1(uy)} l2 1 l2 -1.5 l2 1`, { stroke: '#1c182b', sw: 0.8 })
    else if (p < 0.33) {
      c.circ(ux, uy, 2, '#8dffb8', ' opacity="0.2"')
      c.circ(ux, uy, 0.6, '#8dffb8')
    } else if (p < 0.4) c.line(ux - 1.5, uy, ux + 1.5, uy + 0.4, '#d9d4e8', 0.9)
  } else if (k === 'M' || k === 't') {
    const seam = k === 'M' ? '#d6d0c2' : '#c9a868'
    c.rect(x + S - 0.5, y, 0.5, DP, seam, ' opacity="0.6"')
    c.rect(x, y + DP - 0.5, S, 0.5, seam, ' opacity="0.6"')
  } else if (k === 'y') {
    for (let kk = 1; kk < 4; kk++) c.rect(x, y + (kk * DP) / 4, S, 0.5, '#8c6538')
  } else if (k === 'w' || k === 'o') {
    if (p < 0.35) c.path(`M${f1(ux - 3)} ${f1(uy)} q1.5 -1.2 3 0 t3 0`, { stroke: '#ffffff', sw: 0.7, extra: ' opacity="0.6"' })
  } else if (k === 'c') {
    if (p < 0.4) c.path(`M${f1(ux - 3)} ${f1(uy)} q1.5 -1.2 3 0 t3 0`, { stroke: '#a0623a', sw: 0.9 })
  } else if (k === 'l') {
    if (p < 0.5) c.ell(ux, uy, 2.4, 1.1, '#ffd25c', ' opacity="0.9"')
  } else if (k === 'q') {
    if (p < 0.4) c.circ(ux, uy, 1, '#c9ffe9', ' opacity="0.8"')
  }
}

const STREAK: Record<string, string> = { c: '#a8693f', l: '#ffe08a', q: '#d9fff0' }

/** One tile at column i, row j of the island whose top left is (ox, oy), of kind k and height h; land holds the neighbours. */
export function drawTile(c: Canvas, ox: number, oy: number, i: number, j: number, k: string, h: number, land: Land): void {
  const x = ox + i * S
  const y = oy + j * DP - h * D
  const water = k in WATER
  const [top, face] = water ? WATER[k] : [KINDS[k][0], KINDS[k][1]]
  const lip = water ? null : KINDS[k][2]
  const fr = land.get(key(i, j + 1))
  const hf = fr ? fr[1] : 0
  if (h > hf + 0.01) {
    const fh = (h - hf) * D
    c.rect(x, y + DP - 0.3, S, fh + 0.6, face)
    if (water) {
      const streak = STREAK[k] ?? '#ffffff'
      for (const fx of [0.25, 0.55, 0.8]) c.line(x + S * fx, y + DP, x + S * fx, y + DP + fh, streak, 0.9, ' opacity="0.6"')
      if (hf === 0) c.ell(x + S / 2, y + DP + fh, S * 0.6, 2.2, k === 'w' || k === 'o' ? '#ffffff' : streak, ' opacity="0.7"')
    } else {
      for (let kk = 1; kk <= Math.floor(fh / D); kk++) {
        if (kk * D < fh - 1.5) c.rect(x, y + DP + kk * D - 0.5, S, 1, shade(face, -0.14))
      }
      c.rect(x, y + DP + fh - 1.2, S, 1.2, shade(face, -0.25))
      if (lip) {
        c.rect(x, y + DP - 0.3, S, Math.min(2.6, fh), lip)
        if (k === 'k' || k === 'f') {
          const r = seeded(i * 31 + j * 17)
          for (let n = 0; n < 2; n++) {
            const dl = r.uniform(2, Math.min(7, fh))
            c.rect(x + r.uniform(1, S - 3), y + DP, 2.2, dl, '#ffffff', ' rx="1.1"')
          }
        }
      }
    }
  }
  c.rect(x - 0.25, y - 0.25, S + 0.5, DP + 0.5, top)
  const bk = land.get(key(i, j - 1))
  if (bk !== undefined && bk[1] > h + 0.01) {
    c.rect(x, y, S, 3.2, '#000000', ' opacity="0.13"')
    c.rect(x, y, S, 1.4, '#000000', ' opacity="0.1"')
  }
  const sides: [number, number][] = [[-1, x], [1, x + S - 2.6]]
  for (const [di, xx] of sides) {
    const sd = land.get(key(i + di, j))
    if (sd !== undefined && sd[1] > h + 0.01) c.rect(xx, y, 2.6, DP, '#000000', ' opacity="0.1"')
  }
  if (!water) {
    if (bk === undefined || bk[1] < h - 0.01) c.rect(x, y, S, 1.1, shade(top, 0.22))
    const edges: [number, number][] = [[-1, x], [1, x + S - 1]]
    for (const [di, xx] of edges) {
      const sd = land.get(key(i + di, j))
      if (sd === undefined || sd[1] < h - 0.01) c.rect(xx, y, 1, DP, shade(top, -0.12))
    }
  }
}

/** How far an island of n by n tiles is built at `progress` (left out: whole): the square's first tile and side, and how far the heights have risen, 0 to 1. */
export function builtAt(n: number, progress?: number): { start: number; size: number; rise: number } {
  if (progress === undefined) return { start: 0, size: n, rise: 1 }
  const size = Math.max(3, Math.min(n, pyRound(3 + (n - 3) * Math.min(1, progress / 0.2))))
  return { start: Math.floor((n - size) / 2), size, rise: clamp01((progress - 0.1) / 0.3) }
}

/**
 * Draws an island centred on (cx, cy). With `progress` it is built up as it goes: a 3x3 floe growing to the whole footprint by
 * 20%, the heights rising from 10% to 40%, and the pieces (the objects, the sea and sky things) going up one step an upgrade
 * in the order of the build list (build.ts), a big one over two or three steps. A piece on the land waits for its tile. The
 * sprites a living feature stands in for and the feature layers show from the start, once their tile is built (a floating one
 * always). `locked` draws it in greys with the sea ring left off.
 */
export function drawIsland(c: Canvas, design: IslandDesign, cx: number, cy: number, opts: DrawOpts = {}): Placed {
  const before = c.filter
  c.filter = opts.locked ? grey : null
  try {
    return drawIslandBody(c, design, cx, cy, opts)
  } finally {
    c.filter = before
  }
}

function drawIslandBody(c: Canvas, design: IslandDesign, cx: number, cy: number, opts: DrawOpts): Placed {
  const { scale = 1, locked = false, progress, extras = [] } = opts
  const { kinds, heights } = design
  const n = kinds.length
  c.emit(
    `<g transform="translate(${f1(cx)} ${f1(cy)}) scale(${scale}) translate(${f1(-cx)} ${f1(-cy)})"${locked ? ' opacity="0.92"' : ''}>`,
  )
  const { start, size, rise } = builtAt(n, progress)
  const ox = cx - (n * S) / 2
  const oy = cy - (n * DP) / 2
  // A tile's height as built: water sits a little low, and above two levels the heights rise with `rise`.
  const heightAt = (i: number, j: number) => {
    let h = Number(heights[j][i]) - (kinds[j][i] in WATER ? 0.35 : 0)
    if (progress !== undefined && h > 2) h = 2 + (h - 2) * rise
    return h
  }
  const land: Land = new Map()
  for (let j = start; j < start + size; j++) {
    for (let i = start; i < start + size; i++) {
      const k = kinds[j][i]
      if (k === '.') continue
      land.set(key(i, j), [k, heightAt(i, j)])
    }
  }
  const x0 = ox + start * S
  const y0 = oy + start * DP
  const w = size * S
  const hh = size * DP
  c.rect(x0 + 6, y0 + 6, w, hh + D, '#021326', ' opacity="0.3" rx="6"')
  if (locked) {
    c.rect(x0 - 0.8 * S, y0 - 0.8 * DP - 3 * D, w + 1.6 * S, hh + 1.6 * DP + 4 * D, '#7d93a8', ' opacity="0.12" rx="8"')
  } else {
    for (const [m, col, o] of [[1.2, '#3aa0dc', 0.28], [0.6, '#62c4f0', 0.42]] as const) {
      c.rect(x0 - m * S, y0 - m * DP - 3 * D, w + 2 * m * S, hh + 2 * m * DP + 4 * D, col, ` opacity="${o}" rx="8"`)
    }
    c.emit(
      `<rect x="${f1(x0 - 3)}" y="${f1(y0 - 3)}" width="${f1(w + 6)}" height="${f1(hh + 6)}" rx="3" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.6"/>`,
    )
    c.emit(
      `<rect x="${f1(x0 - 10)}" y="${f1(y0 - 3 * D)}" width="${f1(w + 20)}" height="${f1(hh + 3 * D + 12)}" rx="8" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="1" stroke-dasharray="6 7"/>`,
    )
  }
  // The height a thing at (i, j) stands at: its tile's; a floating thing over a tile not built yet takes the height that tile will
  // have, so it does not move when the tile comes; off the tiles (or over a '.') two levels.
  const standAt = (i: number, j: number) => {
    const t = land.get(key(i, j))
    if (t) return t[1]
    const onGrid = Number.isInteger(i) && Number.isInteger(j) && i >= 0 && j >= 0 && i < n && j < n && kinds[j][i] !== '.'
    return onGrid ? heightAt(i, j) : 2
  }
  // The ground point of a thing at (i, j): on the tile's top (or at height h if given), moved by its dx and dy.
  const at = (i: number, j: number, h?: number, o?: ObjOpts): [number, number] => [
    ox + i * S + S / 2 + (o?.dx ?? 0),
    oy + j * DP + DP / 2 - (h === undefined ? standAt(i, j) : h) * D + (o?.dy ?? 0),
  ]
  // How far each piece of the build list has got: its stage, 0 before its first step. Drawn whole, every piece is finished.
  const pieces = piecesOf(design)
  const pieceOf = new Map(pieces.map((p, k) => [p.spec, k]))
  const reached = progress === undefined ? null : stagesAt(design, upgradesFor(design, progress))
  const stageOf = (k: number) => (reached ? (reached.get(k)?.stage ?? 0) : pieces[k].stages)
  // The drop-in: each piece a fresh step changed, by its delay, the order of its last step among them (the last few share one).
  // A piece already standing before the fresh steps has grown, not come: it stays and pulses rather than dropping in again.
  const delayOf = new Map<number, number>()
  let grown = new Set<number>()
  if (reached && opts.fresh !== undefined) {
    const fresh = [...reached].filter(([, s]) => s.lastStep >= opts.fresh!).sort((a, b) => a[1].lastStep - b[1].lastStep)
    fresh.forEach(([k], m) => delayOf.set(k, Math.min(m, FRESH_DELAYS - 1)))
    const before = stagesAt(design, opts.fresh)
    grown = new Set([...delayOf.keys()].filter((k) => (before.get(k)?.stage ?? 0) > 0))
  }
  const built = (o: ObjectSpec) => land.has(key(o[1], o[2]))
  const layers = extras.flat().filter((o) => o[3]?.air || built(o))
  // The design's objects standing: a piece once its first step has come, a sprite a feature stands in for (not a piece) at
  // once; either only on a built tile.
  let objs = design.objects.filter((o) => built(o) && (!pieceOf.has(o) || stageOf(pieceOf.get(o)!) > 0))
  // a feature sprite marked `over` takes the place of the design's own of the same name on the same tile
  const designShown = objs
  const stoodIn = new Set(layers.filter((o) => o[3]?.over).map((o) => `${o[0]}@${key(o[1], o[2])}`))
  if (stoodIn.size > 0) objs = objs.filter((o) => !stoodIn.has(`${o[0]}@${key(o[1], o[2])}`))
  const shown = [...objs, ...layers]
  // One thing drawn: a piece of the build list at the stage it has got to, anything else as it is. The options that are not
  // the sprite's (z, dx, dy, air, over, stages) stay out of what the sprite is given.
  const put = (o: ObjectSpec, h?: number, halo = true) => {
    const opt = o[3] ?? {}
    const { z: _z, dx: _dx, dy: _dy, air: _air, over: _over, stages: _stages, ...args } = opt
    const [x, y] = at(o[1], o[2], h, opt)
    const k = pieceOf.get(o)
    if (k === undefined) {
      drawSprite(c, o[0], x, y, args)
      return
    }
    const delay = delayOf.get(k)
    // A fresh piece: a warm glow on the ground under it (not under a thing in the sky), then the piece in a group of its own
    // (piece-new, or piece-grown for one that was already there), both with its delay. The group has no transform attribute,
    // so the stylesheet's movement (a CSS transform) takes the place of nothing.
    if (delay !== undefined) {
      if (halo) c.emit(`<ellipse class="piece-halo piece-d${delay}" cx="${f1(x)}" cy="${f1(y)}" rx="${f1(HALO_RX)}" ry="${f1(HALO_RX * K)}" fill="#fff2b0" fill-opacity="0.8"/>`)
      c.emit(`<g class="${grown.has(k) ? 'piece-grown' : 'piece-new'} piece-d${delay}">`)
    }
    drawStaged(c, o[0], x, y, args, stageOf(k), pieces[k].stages, pieces[k].how, GROWTH[o[0]]?.height ?? 0)
    if (delay !== undefined) c.emit('</g>')
  }
  const sea = (list: readonly ObjectSpec[] | undefined, halo = true) => {
    for (const o of list ?? []) if (pieceOf.has(o) && stageOf(pieceOf.get(o)!) > 0) put(o, 0, halo)
  }
  sea(design.seaBack)
  const rows = new Map<number, ObjectSpec[]>()
  for (const o of shown) {
    const row = o[2] + (o[3]?.z ?? 0)
    if (!rows.has(row)) rows.set(row, [])
    rows.get(row)!.push(o)
  }
  // The ground detail goes only from the tiles nothing stands on: not those of a piece (at any stage) or of a feature sprite,
  // but still those a floating sprite is anchored to. The detail of a covered tile is still worked out (and thrown away), so
  // the random stream stays in step and the detail everywhere else is the same whatever stands where: each new piece or
  // feature step would otherwise shuffle the specks on the whole island.
  const covered = new Set([
    ...designShown.map((o) => key(o[1], o[2])),
    ...layers.filter((o) => !o[3]?.air).map((o) => key(o[1], o[2])),
  ])
  const quiet = new Canvas()
  const r = seeded(design.seed ?? 1)
  // The rows run over the built square and three more in front (for z), and further for a floating sprite beyond it.
  const rowKeys = [...rows.keys()]
  const jFrom = Math.floor(Math.min(start, ...rowKeys))
  const jTo = Math.max(start + size + 3, ...rowKeys.map((row) => row + 1))
  for (let j = jFrom; j < jTo; j++) {
    for (let i = start; i < start + size; i++) {
      const t = land.get(key(i, j))
      if (t) drawTile(c, ox, oy, i, j, t[0], t[1], land)
    }
    for (let i = start; i < start + size; i++) {
      const t = land.get(key(i, j))
      if (t) decor(covered.has(key(i, j)) ? quiet : c, t[0], ox + i * S, oy + j * DP - t[1] * D, r)
    }
    for (const o of [...(rows.get(j) ?? [])].sort((a, b) => a[1] - b[1])) put(o)
  }
  sea(design.seaFront)
  sea(design.sky, false)
  c.emit('</g>')
  return { ox, oy, n, scale, cx, cy }
}
