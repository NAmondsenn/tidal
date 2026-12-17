/**
 * Pharaoh's Sands and Frost Isle. A port of sprites_desert_frost.py from the island mockups (.superpowers/island-mockups).
 * Registered under the Python names when this module is imported.
 */
import { Canvas, K, f1, shade, sprite } from '../svg'

const STONE = '#e9c27a'
const STONE_SIDE = '#c99f58'
const STONE_DARK = '#a9854a'
const GOLD = '#f2c94c'
const GOLD_D = '#c99a1f'

export function pyramid(c: Canvas, x: number, y: number, w = 30, ht = 40): void {
  const dd = w * K
  c.poly([[x + w, y - dd], [x + w + 20, y + dd + 5], [x + w, y + dd]], '#000000', ' opacity="0.16"')
  c.roof(x, y, w, ht, STONE, STONE_SIDE, dd)
  for (let k = 1; k < 8; k++) {
    const t = k / 8
    const yy = y + dd - (dd + ht) * t
    c.line(x - w + w * t, yy, x + w - w * t, yy, shade(STONE, -0.16), 0.7)
  }
  const f = 0.2
  const yf = y - ht + f * (dd + ht)
  const yb = y - ht + f * (ht - dd)
  c.poly([[x - w * f, yf], [x - w * f, yb], [x, y - ht]], '#d9ad2c')
  c.poly([[x + w * f, yf], [x + w * f, yb], [x, y - ht]], GOLD_D)
  c.poly([[x - w * f, yf], [x + w * f, yf], [x, y - ht]], GOLD)
  c.circ(x - 1, y - ht + 3.5, 1, '#ffffff', ' opacity="0.85"')
}
sprite('pyramid', (c, x, y, o) => pyramid(c, x, y, o.w, o.ht))
sprite('pyramid_s', (c, x, y) => pyramid(c, x, y, 15, 21))

/**
 * A stepped pyramid of `n` layers (0 to 8), each a block 5.5 px tall and a little narrower than the one under it; with all
 * eight it gets its gold cap. Standing on the ground point (x, y).
 */
sprite('pyramid_layers', (c, x, y, o) => {
  const n = Math.max(0, Math.min(8, Math.trunc(Number(o.n) || 0)))
  const h = 5.5
  const w0 = 12
  if (n === 0) return
  c.shadow(x + 6, y + 2, w0 + 2, 4.5)
  for (let k = 0; k < n; k++) {
    const w = w0 - k * 1.3
    c.box(x, y - h * (k + 1), w, h, [shade(STONE, 0.12 - k * 0.01), STONE_SIDE, STONE_DARK])
  }
  if (n === 8) {
    const wt = w0 - 7 * 1.3
    const ty = y - h * 8
    c.roof(x, ty, wt * 0.7, 7, GOLD, GOLD_D, wt * 0.7 * K)
  }
})

sprite('sphinx', (c, x, y) => {
  const cols = [STONE, STONE_SIDE, STONE_DARK] as const
  c.shadow(x + 5, y + 2, 15, 4)
  c.box(x + 4, y - 5, 9, 5, cols, 5)
  c.box(x - 3, y + 2, 2.2, 2.5, cols, 3)
  c.box(x + 2, y + 2, 2.2, 2.5, cols, 3)
  c.box(x - 3, y - 12, 4.4, 9, cols, 3.2)
  for (let k = 0; k < 4; k++) {
    const col = k % 2 ? '#2f6fd6' : GOLD
    c.rect(x - 8.6, y - 13 + k * 2.2, 1.8, 1.1, col)
    c.rect(x + 1.6, y - 13 + k * 2.2, 1.8, 1.1, col)
  }
  c.rect(x - 5.4, y - 12.5, 4.8, 5, '#dcb36c')
  c.circ(x - 4.3, y - 10.6, 0.5, '#3a2a1a')
  c.circ(x - 1.7, y - 10.6, 0.5, '#3a2a1a')
  c.rect(x - 4, y - 8.6, 2.2, 0.6, '#8a6a3a')
})

sprite('obelisk', (c, x, y, o) => {
  const h: number = o.h ?? 30
  c.shadow(x + 6, y + 1, 7, 2.2)
  c.box(x, y - 2, 4.5, 2, ['#d9b06a', '#b88f4a', '#9a743a'], 3)
  c.rect(x - 2.6, y - h, 5.2, h - 2, STONE)
  c.rect(x + 0.9, y - h, 1.7, h - 2, STONE_SIDE)
  c.roof(x, y - h, 2.6, 5, GOLD, GOLD_D, 1.6)
  for (let k = 0; k < 5; k++) c.rect(x - 1.4, y - h + 5 + k * 4.4, 1.6, 1.2, '#8a6a3a')
})

sprite('tent', (c, x, y, o) => {
  const col: string = o.c ?? '#f5efe0'
  const stripe: string = o.stripe ?? '#e5483e'
  c.shadow(x + 5, y + 1, 11, 3.5)
  c.poly([[x - 9, y + 3], [x, y - 11], [x, y - 18], [x - 9, y - 4]], shade(col, -0.05))
  c.poly([[x + 9, y + 3], [x, y - 11], [x, y - 18], [x + 9, y - 4]], shade(col, -0.15))
  c.poly([[x - 9, y + 3], [x + 9, y + 3], [x, y - 11]], col)
  c.poly([[x - 6.4, y - 0.6], [x + 6.4, y - 0.6], [x + 5.4, y - 2.2], [x - 5.4, y - 2.2]], stripe)
  c.poly([[x - 2.6, y + 3], [x + 2.6, y + 3], [x, y - 4]], '#6b4423')
})

sprite('camel', (c, x, y) => {
  const col = '#c99a5a'
  c.shadow(x + 2, y + 1, 9, 2.5)
  for (const dx of [-5, -2, 3, 6]) c.line(x + dx, y, x + dx, y - 7, '#a87a42', 1.4)
  c.ell(x, y - 9, 7.5, 3.6, col)
  c.ell(x - 1, y - 12, 3.4, 3, col)
  c.path(`M${f1(x + 6)} ${f1(y - 10)} Q${f1(x + 10)} ${f1(y - 12)} ${f1(x + 10)} ${f1(y - 17)}`, { stroke: col, sw: 2.4 })
  c.ell(x + 11.5, y - 17.5, 2.6, 1.6, col)
  c.circ(x + 12.5, y - 18.2, 0.4, '#3a2a1a')
  c.rect(x - 4, y - 13.5, 6, 2, '#e5483e')
})

sprite('gate', (c, x, y) => {
  c.shadow(x + 6, y + 1, 18, 4)
  c.rect(x - 4, y - 15, 8, 3, '#e6c584')
  c.rect(x - 3, y - 12, 6, 14, '#6b4a2a', ' opacity="0.55"')
  for (const dx of [-10, 10]) {
    c.poly([[x + dx - 7, y + 2], [x + dx + 7, y + 2], [x + dx + 5, y - 22], [x + dx - 5, y - 22]], '#e6c584')
    c.poly([[x + dx + 2.5, y + 2], [x + dx + 7, y + 2], [x + dx + 5, y - 22], [x + dx + 1.5, y - 22]], '#c9a15a')
    c.rect(x + dx - 5.5, y - 24.5, 11, 2.6, '#c9a15a')
    for (let k = 0; k < 3; k++) c.rect(x + dx - 4, y - 18 + k * 5, 8, 1.2, ['#2f6fd6', GOLD, '#c2362c'][k])
  }
})

// A felucca on the river: a wooden hull curving up at both ends and a tall slanted sail on its yard; `sail` is its colour.
sprite('felucca', (c, x, y, o) => {
  const sail: string = o.sail ?? '#fbf3df'
  c.ell(x, y + 2.5, 12, 2.6, '#ffffff', ' opacity="0.25"')
  c.path(`M${f1(x - 11)} ${f1(y - 4)} Q${f1(x)} ${f1(y + 5)} ${f1(x + 11)} ${f1(y - 4)} Q${f1(x)} ${f1(y)} ${f1(x - 11)} ${f1(y - 4)} Z`, '#8a5a33')
  c.path(`M${f1(x - 9)} ${f1(y - 2.4)} Q${f1(x)} ${f1(y + 1.6)} ${f1(x + 9)} ${f1(y - 2.4)}`, { stroke: '#c49a62', sw: 0.9 })
  c.line(x - 1, y - 1, x - 1, y - 17, '#6e4524', 1)
  c.poly([[x - 7, y - 4], [x + 5, y - 25], [x + 6, y - 3]], sail)
  c.poly([[x - 0.5, y - 14], [x + 5, y - 25], [x + 6, y - 3]], shade(sail, -0.1))
  c.line(x - 8, y - 3, x + 5.5, y - 26, '#8a5a33', 0.9)
})

// A market stall: a wooden counter of fruit under a striped awning on two poles; `c` is the awning's colour.
sprite('stall', (c, x, y, o) => {
  const col: string = o.c ?? '#2f6fd6'
  c.shadow(x + 4, y + 2, 12, 3.5)
  for (const dx of [-9, 9]) c.line(x + dx, y + 1, x + dx, y - 19, '#8a5a33', 1.2)
  c.box(x, y - 9, 9, 6, ['#c99a62', '#a8773f', '#8a5c36'], 3)
  for (const [dx, col2] of [[-6, '#ff9a2a'], [-3.5, '#ff9a2a'], [-1, '#8fc04a'], [2, '#7a4e26'], [4.5, '#7a4e26'], [6.5, '#ff9a2a']] as const) {
    c.circ(x + dx, y - 10.2, 1.5, col2)
  }
  c.poly([[x - 11, y - 20], [x + 11, y - 20], [x + 12.5, y - 15.5], [x - 12.5, y - 15.5]], col)
  for (const dx of [-7.5, -2.5, 2.5, 7.5]) c.poly([[x + dx - 1.2, y - 20], [x + dx + 1.2, y - 20], [x + dx * 1.13 + 1.3, y - 15.5], [x + dx * 1.13 - 1.3, y - 15.5]], '#ffffff')
  for (let k = 0; k < 5; k++) c.circ(x - 10 + k * 5, y - 15.5, 2.5, k % 2 ? '#ffffff' : col)
})

// Three clay pots of different sizes, terracotta with a dark painted band.
sprite('pots', (c, x, y) => {
  c.shadow(x + 2, y + 1.5, 9, 2.6)
  for (const [dx, dy, s] of [[-5, -1, 0.8], [4, -1.5, 0.95], [-0.5, 1.5, 1.1]] as const) {
    const px = x + dx
    const py = y + dy
    c.rect(px - 1.5 * s, py - 10 * s, 3 * s, 3 * s, '#b85a30')
    c.ell(px, py - 4.2 * s, 3.6 * s, 4.2 * s, '#c8693a')
    c.ell(px + 1.3 * s, py - 3.8 * s, 2 * s, 3.4 * s, '#a8532c')
    c.rect(px - 3.4 * s, py - 5.6 * s, 6.8 * s, 1 * s, '#3a2a1a')
    c.ell(px, py - 10 * s, 2.2 * s, 0.8 * s, '#5e2f18')
    c.ell(px - 1.4 * s, py - 6 * s, 0.8 * s, 1.4 * s, '#ffffff', ' opacity="0.3"')
  }
})

// A ruin of two sandstone columns with lotus tops and a painted stone beam across them.
sprite('columns', (c, x, y) => {
  c.shadow(x + 5, y + 1.5, 14, 3.5)
  for (const dx of [-7, 7]) {
    c.cylinder(x + dx, y, 2.8, 21, STONE, STONE_SIDE)
    for (const by of [-6, -14]) c.rect(x + dx - 2.8, y + by, 5.6, 0.8, STONE_DARK)
    c.poly([[x + dx - 2.6, y - 21], [x + dx + 2.6, y - 21], [x + dx + 4, y - 24.5], [x + dx - 4, y - 24.5]], '#e6c584')
    c.line(x + dx - 3.4, y - 23, x + dx + 3.4, y - 23, '#2f6fd6', 0.7)
  }
  c.box(x, y - 29.5, 12, 3, [shade(STONE, 0.12), STONE_SIDE, STONE_DARK], 2)
  for (let k = 0; k < 4; k++) c.rect(x - 9 + k * 5, y - 26.6, 3, 1, [GOLD, '#2f6fd6', '#c2362c', GOLD][k])
})

// A sacred scarab on a sandstone plinth: a lapis-blue beetle edged in gold, holding up a gold sun.
sprite('scarab', (c, x, y) => {
  c.shadow(x + 3, y + 1, 8, 2.6)
  c.box(x, y - 6.5, 6, 4, [shade(STONE, 0.1), STONE_SIDE, STONE_DARK], 2.5)
  const by = y - 8.5
  for (const k of [-1, 1]) for (const dy of [-1, -3]) c.line(x + 2.4 * k, by + dy, x + 5 * k, by + dy + 1.2, '#173c86', 0.7)
  c.ell(x, by - 3, 4.4, 3.2, GOLD_D)
  c.ell(x, by - 3, 3.8, 2.7, '#1f4fae')
  c.line(x, by - 5.6, x, by - 0.4, GOLD, 0.6)
  c.ell(x, by - 6.4, 2, 1.3, '#173c86')
  c.circ(x, by - 10, 2.6, GOLD)
  c.circ(x - 0.8, by - 10.8, 0.8, '#ffffff', ' opacity="0.6"')
  c.ell(x - 1.6, by - 4, 1, 0.6, '#ffffff', ' opacity="0.35"')
})

sprite('igloo', (c, x, y, o) => {
  const r: number = o.r ?? 11
  c.shadow(x + 4, y + 2, r + 3, 4)
  c.dome(x, y, r, r * 0.95, '#f4f8fc', false)
  for (const k of [1, 2]) {
    const hy = y - (r * 0.95 * k) / 3
    const hw = r * Math.sqrt(1 - (k / 3) ** 2)
    c.path(`M${f1(x - hw)} ${f1(hy)} Q${f1(x)} ${f1(hy + 2.2)} ${f1(x + hw)} ${f1(hy)}`, { stroke: '#c3d2df', sw: 0.7 })
  }
  for (const dx of [-5, 0, 5]) c.line(x + dx, y - r * 0.3, x + dx + 1, y - r * 0.6, '#c3d2df', 0.6)
  c.path(`M${f1(x - 4.5)} ${f1(y + 4)} L${f1(x - 4.5)} ${f1(y)} A4.5 4.5 0 0 1 ${f1(x + 4.5)} ${f1(y)} L${f1(x + 4.5)} ${f1(y + 4)} Z`, '#e7eef5')
  c.path(`M${f1(x - 2.6)} ${f1(y + 4)} L${f1(x - 2.6)} ${f1(y + 1)} A2.6 2.6 0 0 1 ${f1(x + 2.6)} ${f1(y + 1)} L${f1(x + 2.6)} ${f1(y + 4)} Z`, '#4a5d70')
})

sprite('snowman', (c, x, y) => {
  c.shadow(x + 3, y + 1, 7, 2.6)
  for (const [cy, r] of [[y - 4.5, 5], [y - 12, 3.8], [y - 18, 2.8]]) {
    c.circ(x, cy, r, '#ffffff')
    c.circ(x + r * 0.35, cy + r * 0.25, r * 0.7, '#e3ecf4', ' opacity="0.8"')
  }
  c.path(`M${f1(x - 3.5)} ${f1(y - 14.6)} Q${f1(x)} ${f1(y - 13)} ${f1(x + 3.5)} ${f1(y - 14.6)}`, { stroke: '#e5483e', sw: 1.8 })
  c.line(x + 2.6, y - 14, x + 3.4, y - 10, '#e5483e', 1.6)
  c.rect(x - 2.6, y - 23.5, 5.2, 3.5, '#26262b')
  c.rect(x - 3.8, y - 20.4, 7.6, 1.1, '#26262b')
  c.poly([[x + 0.6, y - 18.2], [x + 5, y - 17.4], [x + 0.6, y - 16.8]], '#ff8a2a')
  c.circ(x - 1, y - 18.8, 0.45, '#26262b')
  c.circ(x + 1, y - 18.8, 0.45, '#26262b')
  for (const dy of [-11, -13.5]) c.circ(x, y + dy, 0.5, '#26262b')
  c.line(x - 3.6, y - 12, x - 9, y - 15, '#7a5230', 0.9)
  c.line(x + 3.6, y - 12, x + 9, y - 16, '#7a5230', 0.9)
})

export function penguin(c: Canvas, x: number, y: number): void {
  c.shadow(x + 1, y + 0.5, 3.4, 1.2)
  c.ell(x, y - 4.5, 3, 4.5, '#1f2430')
  c.ell(x + 0.5, y - 4, 1.9, 3.3, '#ffffff')
  c.poly([[x + 1.5, y - 7.2], [x + 4, y - 6.6], [x + 1.5, y - 6]], '#ff9a2a')
  c.circ(x + 1, y - 7.8, 0.5, '#ffffff')
  c.circ(x + 1.1, y - 7.8, 0.25, '#1f2430')
  c.ell(x - 1, y + 0.2, 1.2, 0.5, '#ff9a2a')
  c.ell(x + 1.6, y + 0.2, 1.2, 0.5, '#ff9a2a')
}
sprite('penguin', (c, x, y) => penguin(c, x, y))

sprite('penguins', (c, x, y) => {
  penguin(c, x - 5, y - 1)
  penguin(c, x + 1, y + 1.5)
  penguin(c, x + 6, y - 2)
})

sprite('icecrystal', (c, x, y) => {
  c.shadow(x + 3, y + 1, 8, 2.5, 0.15)
  for (const [dx, h, w] of [[-4, 12, 2.4], [3, 17, 2.8], [0, 22, 3.2], [6, 10, 2]]) {
    c.poly([[x + dx - w, y], [x + dx - w, y - h + w], [x + dx, y - h], [x + dx + w, y - h + w], [x + dx + w, y]], '#c9f1ff', ' opacity="0.95"')
    c.poly([[x + dx, y], [x + dx, y - h], [x + dx + w, y - h + w], [x + dx + w, y]], '#8fd3ee', ' opacity="0.95"')
    c.line(x + dx - w * 0.5, y - 2, x + dx - w * 0.5, y - h + w + 1, '#ffffff', 0.7, ' opacity="0.8"')
  }
})

sprite('cabin', (c, x, y) => {
  c.shadow(x + 6, y + 2, 15, 4.5)
  c.box(x, y - 10, 11, 10, ['#8a5a33', '#9b6a3f', '#6e4524'], 6)
  for (let k = 0; k < 4; k++) c.rect(x - 11, y - 3.6 + k * 2.5, 22, 0.8, '#6e4524')
  c.rect(x - 2.2, y + 0.5, 4.4, 5.5, '#4a2f18')
  c.rect(x + 4, y - 2, 4, 3.4, '#ffd97a')
  c.rect(x - 8, y - 2, 4, 3.4, '#ffd97a')
  c.roof(x, y - 10, 13, 12, '#ffffff', '#dfe8f0', 7.5)
  c.rect(x + 6, y - 27, 3.2, 9, '#7d7d85')
  c.rect(x + 5.6, y - 28, 4, 1.6, '#ffffff')
  ;([[8, -31, 2.4], [10, -36, 3], [13, -42, 3.6]] as const).forEach(([dx, dy, r], k) => {
    c.circ(x + dx, y + dy, r, '#ffffff', ` opacity="${(0.6 - k * 0.15).toFixed(2)}"`)
  })
})

// A wooden sled with curled red runners and a rope to pull it by.
sprite('sled', (c, x, y) => {
  c.shadow(x + 1, y + 1, 10, 2.2, 0.16)
  for (const [dx, dy] of [[2, -2], [0, 0]] as const) {
    c.path(`M${f1(x - 9 + dx)} ${f1(y + dy)} L${f1(x + 7 + dx)} ${f1(y + dy)} Q${f1(x + 10.5 + dx)} ${f1(y + dy)} ${f1(x + 10 + dx)} ${f1(y + dy - 3.5)}`, {
      stroke: '#c2362c',
      sw: 1.2,
    })
    for (const sx of [-6, 4]) c.line(x + sx + dx, y + dy, x + sx + dx, y + dy - 3, '#8c6538', 0.9)
  }
  c.poly([[x - 8, y - 3], [x + 7, y - 3], [x + 9.5, y - 5.5], [x - 5.5, y - 5.5]], '#c99a62')
  for (const sx of [-3, 1, 5]) c.line(x + sx, y - 3, x + sx + 2.3, y - 5.5, '#8c6538', 0.6)
  c.path(`M${f1(x + 10)} ${f1(y - 3.5)} Q${f1(x + 14)} ${f1(y - 3)} ${f1(x + 13)} ${f1(y + 1.5)}`, { stroke: '#e6d3a8', sw: 0.7 })
})

// Two pairs of skis and their poles leaning on a wooden rack in the snow.
sprite('skirack', (c, x, y) => {
  c.shadow(x + 3, y + 1, 9, 2.4, 0.16)
  for (const dx of [-8, 8]) c.line(x + dx, y + 0.5, x + dx, y - 11, '#7a5230', 1.4)
  c.line(x - 9.5, y - 10, x + 9.5, y - 10, '#8a5a33', 1.4)
  for (const [dx, col] of [[-5.5, '#e5483e'], [-3.5, '#e5483e'], [1.5, '#2f6fd6'], [3.5, '#2f6fd6']] as const) {
    c.line(x + dx, y + 1, x + dx + 1.6, y - 17, col, 1.5)
    c.line(x + dx + 1.6, y - 17, x + dx + 2.6, y - 18, col, 1.5)
  }
  for (const dx of [6, 7.5]) {
    c.line(x + dx, y + 1, x + dx - 1, y - 15, '#3a3a40', 0.6)
    c.ell(x + dx - 0.1, y - 1, 1.2, 0.5, '#3a3a40')
  }
})

// A snow fort: a wall of packed snow blocks with a red flag, and a pile of snowballs in front.
sprite('snowfort', (c, x, y) => {
  c.shadow(x + 3, y + 2, 13, 3.5, 0.14)
  c.box(x, y - 11, 11, 8, ['#ffffff', '#eef4f9', '#c3d2df'], 3)
  for (const bx of [-10, -3.5, 3, 9.5]) {
    c.rect(x + bx - 1.8, y - 17.5, 3.6, 3.5, '#ffffff')
    c.rect(x + bx + 0.9, y - 17.5, 0.9, 3.5, '#dfe8f0')
  }
  c.line(x - 11, y - 4, x + 11, y - 4, '#c3d2df', 0.6)
  for (const bx of [-7, 0, 7]) c.line(x + bx, y - 8, x + bx, y - 4, '#c3d2df', 0.6)
  for (const bx of [-3.5, 3.5]) c.line(x + bx, y - 4, x + bx, y, '#c3d2df', 0.6)
  c.line(x + 9.5, y - 17.5, x + 9.5, y - 27, '#7a5230', 0.9)
  c.poly([[x + 9.5, y - 27], [x + 15, y - 25], [x + 9.5, y - 23]], '#e5483e')
  for (const [dx, dy] of [[-8, 3], [-5.4, 3.2], [-6.7, 1.3]] as const) {
    c.circ(x + dx, y + dy, 1.5, '#ffffff')
    c.circ(x + dx + 0.5, y + dy + 0.4, 0.9, '#dfe8f0')
  }
})

// A fishing hole cut in the ice: dark water in a rim of snow, a rod propped over it and a fish caught beside it.
sprite('fishhole', (c, x, y) => {
  c.ell(x, y, 6.5, 3.6, '#eef8fd')
  c.ell(x, y + 0.2, 5, 2.6, '#1f5f8a')
  c.ell(x - 1.2, y - 0.5, 2.6, 0.8, '#4fa3d0', ' opacity="0.6"')
  c.line(x + 6.5, y + 1.5, x + 5.5, y - 5, '#7a5230', 0.9)
  c.line(x + 9.5, y + 1.2, x - 0.5, y - 12, '#7a5230', 0.9)
  c.line(x - 0.5, y - 12, x - 0.5, y, '#ffffff', 0.5, ' opacity="0.85"')
  c.poly([[x - 11.5, y + 2.3], [x - 13.5, y + 0.8], [x - 13.5, y + 3.8]], '#6f97b0')
  c.ell(x - 8.8, y + 2.3, 3, 1.2, '#8fb3c9')
  c.circ(x - 7, y + 2, 0.35, '#26262b')
})

// A polar bear ambling along, cream-white with a black nose and eye.
sprite('polarbear', (c, x, y) => {
  const fur = '#f6efdc'
  const far = '#d8ccae'
  c.shadow(x + 1, y + 1, 12, 2.6, 0.18)
  for (const dx of [-5, 5]) c.rect(x + dx, y - 5, 2.8, 5.4, far)
  c.ell(x - 1, y - 7.5, 9, 4.8, far)
  c.ell(x - 1, y - 7.8, 8.5, 4.4, fur)
  c.ell(x + 4.5, y - 8.6, 4.2, 4.2, fur)
  for (const dx of [-8, 2.5]) {
    c.rect(x + dx, y - 5.5, 3.2, 6, fur)
    c.rect(x + dx, y - 0.4, 3.2, 0.9, far)
  }
  c.ell(x - 1, y - 4.6, 6.5, 1.2, far, ' opacity="0.5"')
  c.circ(x + 8.4, y - 10.4, 1.2, far)
  c.ell(x + 10, y - 7.8, 3.8, 2.8, fur)
  c.ell(x + 13, y - 7, 2, 1.5, fur)
  c.circ(x + 14.6, y - 7.3, 0.8, '#26262b')
  c.circ(x + 10.8, y - 8.8, 0.55, '#26262b')
})

// A flat ice floe drifting on the sea; with `seal` a grey seal lies on it.
sprite('icefloe', (c, x, y, o) => {
  const s: number = o.s ?? 1
  const top: [number, number][] = [[-12, -1], [-7, -4.5], [4, -5], [12, -2], [9, 1.5], [-6, 2]]
  c.ell(x, y + 2.5 * s, 14 * s, 3.6 * s, '#ffffff', ' opacity="0.25"')
  c.poly(top.map(([a, b]) => [x + a * s, y + b * s + 2.2]), '#9cc9e2')
  c.poly(top.map(([a, b]) => [x + a * s, y + b * s]), '#f4fbff')
  c.ell(x - 3 * s, y - 2.5 * s, 4 * s, 1 * s, '#ffffff')
  if (o.seal) {
    c.poly([[x - 6, y - 2.5], [x - 9, y - 4.5], [x - 9, y - 1]], '#5f6b78')
    c.ell(x, y - 3.4, 6.5, 2.5, '#7d8a96')
    c.ell(x, y - 2.6, 5, 1.2, '#a7b2bc')
    c.circ(x + 6.2, y - 5.4, 2.3, '#7d8a96')
    c.circ(x + 7, y - 6, 0.45, '#26262b')
    c.circ(x + 8.4, y - 5, 0.45, '#26262b')
    c.ell(x + 2.5, y - 1.4, 1.6, 0.7, '#5f6b78')
  }
})

// A lamp post with a warm lantern, a cap of snow on its top.
sprite('snowlamp', (c, x, y) => {
  c.shadow(x + 2, y + 1, 4, 1.6, 0.16)
  c.glow(x, y - 20, 7, '#ffd97a', 0.22)
  c.rect(x - 0.9, y - 17, 1.8, 17, '#2f3640')
  c.rect(x - 2, y - 1.4, 4, 1.4, '#2f3640')
  c.rect(x - 2.6, y - 23, 5.2, 6, '#2f3640')
  c.rect(x - 1.8, y - 22.2, 3.6, 4.4, '#ffd97a')
  c.poly([[x - 3.6, y - 23], [x + 3.6, y - 23], [x, y - 26.5]], '#2f3640')
  c.ell(x, y - 25.4, 3, 1.3, '#ffffff')
})

const AURORA_BANDS: readonly (readonly [string, number])[] = [
  ['#5cf2b0', 5], ['#b48cff', 4], ['#7cf0ff', 3], ['#ff9ad5', 3.5], ['#ffe66b', 3], ['#7aa8ff', 4],
]

/**
 * Three bands of northern light across the sky. With `bands` it draws that many more (up to 6) above where the three are,
 * and not the three again: the island's own aurora stays, and each of its steps adds one.
 */
sprite('aurora', (c, x, y, o) => {
  if (o.bands === undefined) {
    for (const [dy, col, w, op] of [[0, '#5cf2b0', 7, 0.35], [8, '#b48cff', 5, 0.3], [-7, '#7cf0ff', 3, 0.3]] as const) {
      c.path(`M${f1(x - 80)} ${f1(y + dy)} q20 -14 40 -4 t40 -6 t40 2 t40 -8`, { stroke: col, sw: w, extra: ` opacity="${op}"` })
    }
    return
  }
  const n = Math.max(0, Math.min(6, Math.trunc(Number(o.bands) || 0)))
  for (let k = 0; k < n; k++) {
    const [col, w] = AURORA_BANDS[k]
    const dy = -14 - 7 * k
    const s = k % 2 === 0 ? 1 : -1
    c.path(`M${f1(x - 80)} ${f1(y + dy)} q20 ${14 * s} 40 ${-4 * s} t40 ${-6 * s} t40 ${2 * s} t40 ${-8 * s}`, { stroke: col, sw: w, extra: ' opacity="0.32"' })
  }
})
