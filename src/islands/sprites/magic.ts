/**
 * Mushroom Grove, Aether Isle and Shadow Isle. A port of sprites_magic.py from the island mockups
 * (.superpowers/island-mockups). Registered under the Python names when this module is imported.
 */
import { Canvas, K, f1, rng, shade, sprite } from '../svg'

/** An unfilled ellipse outline (`op` is its opacity). */
function ring(c: Canvas, cx: number, cy: number, rx: number, ry: number, col: string, sw = 1.2, op = 1.0): void {
  c.emit(
    `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="none" stroke="${c.col(col)}" stroke-width="${sw}" opacity="${op}"/>`,
  )
}

export function mushroom(c: Canvas, x: number, y: number, h = 16, r = 9, cap = '#e8434b', spots = true, glowc: string | null = null): void {
  c.shadow(x + 4, y + 1, r, r * 0.4)
  if (glowc) c.glow(x, y - h - r * 0.2, r * 1.7, glowc, 0.16)
  c.cylinder(x, y, r * 0.3, h, '#f2e8d5', '#e6dac2')
  c.ell(x, y - h + 0.5, r * 0.95, r * 0.35, shade(cap, -0.35))
  c.dome(x, y - h, r, r * 0.75, cap)
  if (spots) {
    const rr = rng(x, y, 2)
    for (let k = 0; k < 5; k++) {
      const a = rr.uniform(-2.6, -0.5)
      const d = rr.uniform(0.3, 0.8)
      c.circ(x + Math.cos(a) * r * d, y - h + Math.sin(a) * r * 0.6 * d - 1, r * rr.uniform(0.1, 0.16), '#fff4e8')
    }
  }
}
sprite('mushroom', (c, x, y, o) => mushroom(c, x, y, o.h, o.r, o.cap, o.spots, o.glowc))
sprite('mush_big', (c, x, y) => mushroom(c, x, y, 22, 13))
sprite('mush_small', (c, x, y) => mushroom(c, x, y, 9, 6))
sprite('mush_glow', (c, x, y) => mushroom(c, x, y, 14, 8, '#3ff0e0', true, '#7ff7ef'))
sprite('mush_purple', (c, x, y) => mushroom(c, x, y, 12, 7.5, '#a56cf0', true, '#c9a6ff'))

sprite('toadstools', (c, x, y) => {
  mushroom(c, x - 5, y - 1, 6, 4)
  mushroom(c, x + 4, y - 2, 8, 5, '#3ff0e0', false, '#7ff7ef')
  mushroom(c, x, y + 2, 5, 3.5)
})

sprite('mushhouse', (c, x, y) => {
  c.shadow(x + 6, y + 2, 16, 5)
  c.cylinder(x, y, 7.5, 17, '#f2e8d5', '#e3d6bd')
  c.path(`M${f1(x - 2.8)} ${f1(y + 3)} V${f1(y - 3)} A2.8 2.8 0 0 1 ${f1(x + 2.8)} ${f1(y - 3)} V${f1(y + 3)} Z`, '#7d5530')
  c.circ(x + 1.6, y, 0.5, '#ffe066')
  c.circ(x - 4.2, y - 9, 1.8, '#ffd97a')
  c.circ(x + 4.2, y - 11, 1.8, '#ffd97a')
  c.rect(x + 6, y - 32, 3, 8, '#9b6a3f')
  c.ell(x, y - 16.5, 15, 5, '#b8323a')
  c.dome(x, y - 17, 16, 13, '#e8434b')
  for (const [dx, dy, r] of [[-9, -22, 2.4], [-2, -27, 2], [6, -24, 2.6], [10, -19, 1.6], [-12, -18, 1.5], [2, -20, 1.5]]) {
    c.circ(x + dx, y + dy, r, '#fff4e8')
  }
  c.circ(x + 8, y - 35, 2, '#ffffff', ' opacity="0.45"')
  c.circ(x + 10, y - 39, 2.6, '#ffffff', ' opacity="0.3"')
})

sprite('fairyring', (c, x, y) => {
  c.glow(x, y - 2, 12, '#7ff7ef', 0.12)
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4
    mushroom(c, x + Math.cos(a) * 10, y + Math.sin(a) * 5.5, 4, 2.6, k % 2 ? '#e8434b' : '#3ff0e0', false)
  }
})

function spores(c: Canvas, x: number, y: number, col = '#9ffaf2'): void {
  const r = rng(x, y, 4)
  for (let k = 0; k < 6; k++) {
    const sx = x + r.uniform(-14, 14)
    const sy = y - r.uniform(10, 40)
    c.circ(sx, sy, 2.2, col, ' opacity="0.25"')
    c.circ(sx, sy, 0.8, col)
  }
}
sprite('spores', (c, x, y, o) => spores(c, x, y, o.c))
sprite('fireflies', (c, x, y) => spores(c, x, y, '#fff3a0'))

export function crystals(c: Canvas, x: number, y: number, col: readonly [string, string, string] = ['#d6b3ff', '#a37cf2', '#7f56d9']): void {
  c.glow(x, y - 10, 16, col[0], 0.14)
  c.shadow(x + 3, y + 1, 8, 2.6, 0.18)
  for (const [dx, h, w, tilt] of [[-6, 12, 2.6, -2], [5, 15, 2.8, 2], [0, 22, 3.4, 0], [-2, 8, 2, -1]]) {
    const bx = x + dx
    const tx = bx + tilt
    c.poly([[bx - w, y], [tx - w, y - h + w], [tx, y - h - w * 0.8], [tx + w, y - h + w], [bx + w, y]], col[0])
    c.poly([[bx, y + 0.5], [tx, y - h - w * 0.8], [tx + w, y - h + w], [bx + w, y]], col[1])
    c.line(bx - w * 0.45, y - 1.5, tx - w * 0.45, y - h + w + 1, '#ffffff', 0.7, ' opacity="0.75"')
  }
}
sprite('crystals', (c, x, y, o) => crystals(c, x, y, o.c))
sprite('crystals_c', (c, x, y) => crystals(c, x, y, ['#b6f6ff', '#5ccbe0', '#3aa6bd']))

sprite('portal', (c, x, y) => {
  c.shadow(x + 6, y + 2, 17, 4.5)
  c.glow(x, y - 17, 24, '#b48cff', 0.16)
  c.ell(x, y - 17, 8.5, 13, '#7cf0ff', ' opacity="0.35"')
  for (const [rx, ry, col] of [[7, 11, '#b48cff'], [5, 8, '#d6c6ff'], [3, 5, '#ffffff']] as const) ring(c, x, y - 17, rx, ry, col, 1.6, 0.85)
  c.path(`M${f1(x - 11)} ${f1(y - 26)} Q${f1(x)} ${f1(y - 44)} ${f1(x + 11)} ${f1(y - 26)}`, { stroke: '#7d5fd1', sw: 5 })
  c.path(`M${f1(x - 11)} ${f1(y - 27)} Q${f1(x)} ${f1(y - 45)} ${f1(x + 11)} ${f1(y - 27)}`, { stroke: '#b9a0ff', sw: 1.6 })
  for (const dx of [-11, 11]) {
    c.box(x + dx, y - 26, 3.4, 26, ['#b9a0ff', '#8f72e0', '#6447b3'], 2.4)
    for (let k = 0; k < 3; k++) c.rect(x + dx - 1, y - 20 + k * 7, 2, 2.6, '#7cf0ff')
  }
})

export function floatIsle(c: Canvas, x: number, y: number, h = 42, w = 11): void {
  c.shadow(x + 2, y + 1, w * 0.9, w * 0.3, 0.14)
  const by = y - h
  const bottom = by + w * K + 3
  c.poly([[x - w, bottom], [x + w, bottom], [x + w * 0.2, bottom + w * 1.5]], '#6447b3')
  c.poly([[x + w * 0.2, bottom], [x + w, bottom], [x + w * 0.2, bottom + w * 1.5]], '#4f378f')
  c.glow(x + w * 0.2, bottom + w * 1.5, 4, '#c9b3ff', 0.45)
  c.box(x, by, w, 3, ['#b9a0ff', '#8f72e0', '#7457c4'])
  crystals(c, x - 2, by + 2, ['#b6f6ff', '#5ccbe0', '#3aa6bd'])
}
sprite('floatisle', (c, x, y, o) => floatIsle(c, x, y, o.h, o.w))
sprite('floatisle_s', (c, x, y) => floatIsle(c, x, y, 30, 7))

sprite('runes', (c, x, y) => {
  ring(c, x, y, 12, 7.4, '#c9b3ff', 3.4, 0.3)
  ring(c, x, y, 10, 6.2, '#e6dcff', 1.1, 0.95)
  ring(c, x, y, 6, 3.7, '#e6dcff', 0.8, 0.7)
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3
    const cx = x + Math.cos(a) * 8
    const cy = y + Math.sin(a) * 4.9
    c.line(cx - 1, cy - 0.6, cx + 1, cy + 0.6, '#ffffff', 0.9)
  }
})

sprite('orb', (c, x, y) => {
  c.shadow(x + 3, y + 1, 6, 2)
  c.cylinder(x, y, 4, 7, '#d6c6ff', '#8f72e0')
  c.glow(x, y - 17, 10, '#b6f6ff', 0.3)
  c.circ(x, y - 17, 4.5, '#d9fbff')
  c.circ(x - 1.5, y - 18.5, 1.4, '#ffffff')
})

sprite('castle', (c, x, y) => {
  c.shadow(x + 9, y + 3, 26, 6, 0.3)
  c.glow(x, y - 30, 34, '#8dffb8', 0.07)
  c.box(x, y - 14, 12, 14, ['#3b3352', '#2a2440', '#1c182b'], 7)
  for (const dx of [-8, -2, 4]) c.rect(x + dx, y - 1, 3, 4, '#8dffb8')
  c.cylinder(x, y - 12, 6, 30, '#3b3352', '#2f2847')
  c.rect(x - 1.2, y - 34, 2.4, 4, '#8dffb8')
  c.glow(x, y - 32, 5, '#8dffb8', 0.3)
  c.cone(x, y - 42, 8, 24, '#241e33')
  c.line(x, y - 66, x, y - 74, '#1c182b', 1)
  c.poly([[x, y - 74], [x + 7, y - 72.5], [x + 4, y - 71], [x + 7, y - 69.5], [x, y - 69]], '#4fd18b')
  for (const dx of [-14, 14]) {
    c.cylinder(x + dx, y + 3, 4.6, 22, '#3b3352', '#2f2847')
    c.rect(x + dx - 1, y - 12, 2, 3.4, '#8dffb8')
    c.cone(x + dx, y - 19, 6, 16, '#2a2238')
  }
})

sprite('deadtree', (c, x, y, o) => {
  const col: string = o.c ?? '#2a2433'
  c.shadow(x + 3, y + 1, 6, 2)
  c.path(`M${f1(x)} ${f1(y)} Q${f1(x + 2)} ${f1(y - 8)} ${f1(x - 1)} ${f1(y - 18)}`, { stroke: col, sw: 2.6 })
  c.path(
    `M${f1(x + 0.5)} ${f1(y - 7)} q4 -2 7 -8 q1 -2 3 -2 M${f1(x - 0.5)} ${f1(y - 12)} q-4 -1 -7 -7 ` +
      `M${f1(x - 1)} ${f1(y - 16)} q2 -4 5 -5 M${f1(x - 5)} ${f1(y - 15)} q-2 -2 -2 -5`,
    { stroke: col, sw: 1.3 },
  )
})

function grave(c: Canvas, x: number, y: number, cross = false): void {
  c.shadow(x + 3, y + 1, 5, 1.8)
  c.ell(x, y + 1, 5, 2, '#2a2433')
  if (cross) {
    c.rect(x - 1, y - 12, 2.2, 12, '#8f8a9c')
    c.rect(x - 4, y - 9, 8.2, 2.2, '#8f8a9c')
    c.rect(x + 0.6, y - 12, 0.6, 12, '#6e6a7c')
  } else {
    c.path(`M${f1(x - 4)} ${f1(y)} V${f1(y - 7)} A4 4 0 0 1 ${f1(x + 4)} ${f1(y - 7)} V${f1(y)} Z`, '#8f8a9c')
    c.path(`M${f1(x + 1.5)} ${f1(y)} V${f1(y - 10.4)} A4 4 0 0 1 ${f1(x + 4)} ${f1(y - 7)} V${f1(y)} Z`, '#6e6a7c')
    c.line(x - 2, y - 6, x + 1, y - 6, '#5a566a', 0.7)
    c.line(x - 2, y - 4, x + 1, y - 4, '#5a566a', 0.7)
  }
}
sprite('grave', (c, x, y, o) => grave(c, x, y, o.cross))
sprite('cross', (c, x, y) => grave(c, x, y, true))

sprite('lantern', (c, x, y) => {
  c.shadow(x + 3, y + 1, 4, 1.4)
  c.line(x, y, x, y - 18, '#1c182b', 1.4)
  c.line(x, y - 18, x + 5, y - 18, '#1c182b', 1.2)
  c.glow(x + 5, y - 13, 9, '#8dffb8', 0.25)
  c.rect(x + 3, y - 16, 4, 5, '#8dffb8')
  c.rect(x + 2.5, y - 16.6, 5, 1, '#1c182b')
  c.rect(x + 2.5, y - 11, 5, 1, '#1c182b')
})

sprite('ghost', (c, x, y) => {
  const gy = y - 24
  c.glow(x, gy, 12, '#e6fff4', 0.12)
  c.path(
    `M${f1(x - 6)} ${f1(gy + 8)} V${f1(gy)} A6 6 0 0 1 ${f1(x + 6)} ${f1(gy)} V${f1(gy + 8)} q-2 -2 -3 0 q-1.5 2 -3 0 q-1.5 -2 -3 0 q-1 2 -3 0 Z`,
    { fill: '#f2fff8', extra: ' opacity="0.85"' },
  )
  c.ell(x - 2.2, gy - 0.5, 1.1, 1.6, '#1c182b')
  c.ell(x + 2.2, gy - 0.5, 1.1, 1.6, '#1c182b')
  c.shadow(x, y, 5, 1.6, 0.12)
})

sprite('bats', (c, x, y) => {
  for (const [dx, dy, s] of [[-10, -46, 1], [8, -52, 0.8], [16, -40, 0.7]]) {
    const bx = x + dx
    const by = y + dy
    c.path(
      `M${f1(bx)} ${f1(by)} q${f1(-3 * s)} ${f1(-3 * s)} ${f1(-7 * s)} ${f1(-1 * s)} q${f1(2 * s)} ${f1(1 * s)} ${f1(2 * s)} ${f1(3 * s)} ` +
        `q${f1(2 * s)} ${f1(-1 * s)} ${f1(5 * s)} ${f1(-2 * s)} q${f1(3 * s)} ${f1(1 * s)} ${f1(5 * s)} ${f1(2 * s)} q0 ${f1(-2 * s)} ${f1(2 * s)} ${f1(-3 * s)} ` +
        `q${f1(-4 * s)} ${f1(-2 * s)} ${f1(-7 * s)} ${f1(1 * s)} Z`,
      '#1c182b',
    )
  }
})

sprite('cauldron', (c, x, y) => {
  c.shadow(x + 3, y + 1, 7, 2.4)
  c.glow(x, y - 9, 10, '#8dffb8', 0.25)
  c.path(`M${f1(x - 7)} ${f1(y - 8)} Q${f1(x - 7)} ${f1(y + 1)} ${f1(x)} ${f1(y + 1)} Q${f1(x + 7)} ${f1(y + 1)} ${f1(x + 7)} ${f1(y - 8)} Z`, '#1f1a28')
  c.ell(x, y - 8, 7, 2.6, '#5ef2b3')
  c.ell(x, y - 8, 7.6, 2.9, 'none')
  for (const [dx, dy, r] of [[-2, -11, 1.4], [2, -13, 1], [0, -16, 1.6]]) c.circ(x + dx, y + dy, r, '#8dffb8', ' opacity="0.7"')
})

sprite('eyes', (c, x, y) => {
  c.circ(x - 3, y - 4, 5, '#1c182b')
  c.circ(x + 3, y - 4, 4.6, '#1c182b')
  c.circ(x, y - 7, 4.8, '#241e33')
  for (const dx of [-2, 2]) c.ell(x + dx, y - 6, 1, 0.6, '#8dffb8')
})

// ----- Mushroom Grove's new pieces -----

// A glow snail: a pale body under a teal shell whose spiral glows.
sprite('glowsnail', (c, x, y) => {
  c.shadow(x + 1, y + 1, 6, 1.8)
  c.path(`M${f1(x - 6.5)} ${f1(y)} Q${f1(x - 7)} ${f1(y - 3.6)} ${f1(x - 4.6)} ${f1(y - 3.4)} L${f1(x + 4)} ${f1(y - 1.8)} Q${f1(x + 6.4)} ${f1(y - 1)} ${f1(x + 5)} ${f1(y + 0.4)} Z`, '#c8d6b4')
  for (const dx of [-6.2, -4.6]) {
    c.line(x + dx + 0.6, y - 3, x + dx - 0.6, y - 6.6, '#c8d6b4', 0.7)
    c.circ(x + dx - 0.6, y - 6.8, 0.6, '#3d3557')
  }
  c.glow(x + 0.6, y - 5.4, 6.5, '#7ff7ef', 0.18)
  c.circ(x + 0.6, y - 5.2, 4.4, '#1f9e93')
  c.circ(x + 0.9, y - 5.5, 3.5, '#2fcfc0')
  c.path(`M${f1(x + 0.9)} ${f1(y - 5.5)} m-1.2 0 a1.2 1.2 0 1 1 2.4 0 a2.2 2.2 0 1 1 -4.2 -0.4`, { stroke: '#b6fff8', sw: 0.8 })
  c.circ(x - 0.8, y - 7.4, 0.8, '#ffffff', ' opacity="0.6"')
})

// Puffballs: three round cream fungi in the moss, the biggest puffing a little cloud of spores.
sprite('puffballs', (c, x, y) => {
  c.shadow(x + 3, y + 1, 9, 2.6)
  for (const [dx, dy, r] of [[0.5, -1.2, 4.6], [-4.6, 0.6, 3.3], [4, 1, 2.6]] as const) {
    const bx = x + dx
    const by = y + dy - r * 0.85
    c.circ(bx, by, r, '#efe4cc')
    c.path(`M${f1(bx + r * 0.2)} ${f1(by - r * 0.98)} A${f1(r)} ${f1(r)} 0 0 1 ${f1(bx + r * 0.3)} ${f1(by + r * 0.95)} A${f1(r)} ${f1(r * 0.55)} 0 0 0 ${f1(bx + r)} ${f1(by)} Z`, '#d9caa8')
    c.circ(bx - r * 0.4, by - r * 0.4, r * 0.28, '#ffffff', ' opacity="0.55"')
    c.circ(bx + r * 0.15, by + r * 0.2, 0.45, '#b39d74')
    c.circ(bx - r * 0.3, by + r * 0.35, 0.4, '#b39d74')
  }
  for (const [dx, dy, r, op] of [[1, -11.5, 1.5, 0.55], [2.6, -14.5, 2, 0.4], [1.2, -18, 2.5, 0.25]] as const) {
    c.circ(x + dx, y + dy, r, '#f2e8d5', ` opacity="${op}"`)
  }
})

// A fallen log furred with glow moss on its back, two tiny mushrooms growing out of it.
sprite('mosslog', (c, x, y) => {
  c.shadow(x + 3, y + 1.5, 12, 2.8)
  c.rect(x - 10, y - 7.5, 19, 7.5, '#7a5238', ' rx="3.2"')
  c.rect(x - 10, y - 3, 19, 3, '#5a3f2e', ' rx="1.5"')
  c.line(x - 7, y - 4.6, x + 4, y - 4.6, '#5a3f2e', 0.6)
  c.ell(x + 9, y - 3.75, 2.6, 3.75, '#c99a62')
  ring(c, x + 9, y - 3.75, 1.5, 2.1, '#a07548', 0.6)
  for (const [dx, rx, col] of [[-6, 4.6, '#2fae9f'], [0, 4.2, '#38c2b1'], [5, 3.8, '#2fae9f']] as const) c.ell(x + dx, y - 7.4, rx, 1.9, col)
  for (const dx of [-7.5, -1.5, 4]) c.circ(x + dx, y - 8, 0.6, '#b6fff8')
  mushroom(c, x - 3, y - 8, 4.5, 2.6, '#e8434b', false)
  mushroom(c, x + 2.5, y - 8.4, 3.4, 2.1, '#3ff0e0', false, '#7ff7ef')
})

// An old stump with shelf fungi stepping up its sides, orange and teal, and a pad of moss on top.
sprite('stump', (c, x, y) => {
  c.shadow(x + 3, y + 1, 8, 2.4)
  for (const k of [-1, 1]) c.path(`M${f1(x + 4.2 * k)} ${f1(y - 3)} q${f1(2 * k)} 2 ${f1(3.6 * k)} 2.6`, { stroke: '#5a3f2e', sw: 1.6 })
  c.cylinder(x, y, 5.2, 11, '#c99a62', '#7a5238')
  ring(c, x, y - 11, 3, 1.9, '#a07548', 0.6, 0.8)
  c.ell(x - 1.4, y - 11.2, 2.4, 1, '#2fae9f')
  for (const [dx, dy, rx, col] of [[5.6, -3.4, 3.4, '#ff9f45'], [6, -7.6, 2.6, '#ffb86b'], [-4.8, -6, 2.6, '#3ff0e0']] as const) {
    c.ell(x + dx, y + dy, rx, 1.3, shade(col, -0.25))
    c.ell(x + dx, y + dy - 0.5, rx * 0.9, 0.9, col)
  }
  c.glow(x - 4.8, y - 6.4, 3.6, '#7ff7ef', 0.16)
})

// A glow fern: arching fronds of teal leaflets, the young ones still curled and glowing at their tips.
sprite('glowfern', (c, x, y) => {
  for (const [a, L] of [[200, 11], [228, 13], [262, 14], [296, 13], [330, 11]] as const) {
    const rad = (a * Math.PI) / 180
    const ex = x + Math.cos(rad) * L
    const ey = y - 1 + Math.sin(rad) * L * 0.75 + L * 0.25
    const mx = x + Math.cos(rad) * L * 0.5
    const my = y - 1 + Math.sin(rad) * L * 0.5
    c.path(`M${f1(x)} ${f1(y)} Q${f1(mx)} ${f1(my - 2)} ${f1(ex)} ${f1(ey)}`, { stroke: '#1d7a63', sw: 0.9 })
    for (let k = 1; k <= 4; k++) {
      const t = k / 5
      const px = x + (ex - x) * t
      const py = y + (ey - y) * t - 2 * t * (1 - t) * 2
      for (const s of [-1, 1]) c.leaf(px, py, a + s * 55, 3.2 * (1 - t * 0.5), 0.9, k % 2 ? '#28a080' : '#1f8a6e', 0.05)
    }
  }
  for (const dx of [-2.5, 2]) {
    c.path(`M${f1(x + dx * 0.4)} ${f1(y)} Q${f1(x + dx)} ${f1(y - 8)} ${f1(x + dx * 1.6)} ${f1(y - 10)}`, { stroke: '#28a080', sw: 0.9 })
    c.circ(x + dx * 1.6 + 0.6, y - 10.4, 1.2, '#7ff7ef')
    c.circ(x + dx * 1.6 + 0.6, y - 10.4, 2.6, '#7ff7ef', ' opacity="0.25"')
  }
})

// Glow bells: arching stems hung with little bell flowers that glow lilac and teal.
sprite('glowbells', (c, x, y) => {
  for (const a of [215, 325]) c.leaf(x, y, a, 6, 1.4, '#1d7a63', 0.05)
  for (const [dx, h, lean, col] of [[-3, 13, -5, '#c9a6ff'], [1, 16, 5, '#7ff7ef'], [3.5, 10, 5.5, '#c9a6ff']] as const) {
    const bx = x + dx
    const tx = bx + lean
    c.path(`M${f1(bx)} ${f1(y)} Q${f1(bx + lean * 0.2)} ${f1(y - h - 3)} ${f1(tx)} ${f1(y - h + 2)}`, { stroke: '#1d7a63', sw: 1 })
    for (const [t, s] of [[1, 1], [0.62, 0.8]] as const) {
      const fx = bx + lean * t * t
      const fy = y - h + 2 + (1 - t) * -1.5 + (t < 1 ? 1.4 : 0)
      c.glow(fx, fy + 1.6, 3.4 * s, col, 0.2)
      c.path(`M${f1(fx - 1.5 * s)} ${f1(fy + 2.8 * s)} Q${f1(fx - 1.5 * s)} ${f1(fy)} ${f1(fx)} ${f1(fy)} Q${f1(fx + 1.5 * s)} ${f1(fy)} ${f1(fx + 1.5 * s)} ${f1(fy + 2.8 * s)} Z`, col)
    }
  }
})

// ----- Aether Isle's new pieces -----

// A rune stone: a standing slab of violet stone with a rune glowing pale blue on its face.
sprite('runestone', (c, x, y) => {
  c.shadow(x + 3, y + 1, 6.5, 2)
  c.glow(x, y - 8, 8, '#7cf0ff', 0.14)
  c.poly([[x - 4.4, y], [x - 4.8, y - 13], [x - 1.6, y - 16.4], [x + 2.6, y - 15.2], [x + 2.6, y + 0.4]], '#8f72e0')
  c.poly([[x + 2.6, y + 0.4], [x + 2.6, y - 15.2], [x + 4.6, y - 13.4], [x + 4.6, y - 0.4]], '#6447b3')
  c.path(`M${f1(x - 4.8)} ${f1(y - 13)} L${f1(x - 1.6)} ${f1(y - 16.4)} L${f1(x + 2.6)} ${f1(y - 15.2)}`, { stroke: '#b9a0ff', sw: 0.9 })
  c.path(
    `M${f1(x - 1.4)} ${f1(y - 3)} V${f1(y - 12)} M${f1(x - 1.4)} ${f1(y - 9.5)} L${f1(x + 1.4)} ${f1(y - 12)} M${f1(x - 1.4)} ${f1(y - 7)} L${f1(x + 1.4)} ${f1(y - 4.4)}`,
    { stroke: '#b6f6ff', sw: 1.1 },
  )
})

// A star pillar: a slim pale column on a round step, a gold star glowing on its top.
sprite('starpillar', (c, x, y) => {
  c.shadow(x + 3, y + 1, 6, 2)
  c.cylinder(x, y, 4.8, 2.4, '#e6dcff', '#b9a0ff')
  c.cylinder(x, y - 2.4, 2.4, 17, '#e6dcff', '#b9a0ff')
  c.cylinder(x, y - 19.4, 3.6, 1.8, '#f3edff', '#c9b3ff')
  const sy = y - 26.5
  c.glow(x, sy, 8, '#fff3a0', 0.24)
  const star: [number, number][] = []
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const r = k % 2 ? 1.9 : 4.4
    star.push([x + Math.cos(a) * r, sy + Math.sin(a) * r])
  }
  c.poly(star, '#ffd84f')
  c.circ(x, sy, 1.5, '#fffbe0')
})

// Crystal shards: a few loose shards in the ground, leaning every way, catching the light.
sprite('shards', (c, x, y, o) => {
  const col: readonly [string, string] = o.c ?? ['#f0c6ff', '#c98af0']
  c.shadow(x + 2, y + 1, 8, 2, 0.15)
  for (const [dx, dy, h, w, tilt] of [[-5, 0.4, 6, 1.7, -2.6], [0.5, -0.6, 9.5, 2.1, 1.2], [5.2, 1, 5, 1.5, 2.6], [2.4, 1.8, 3.6, 1.3, -1]] as const) {
    const bx = x + dx
    const by = y + dy
    const tx = bx + tilt
    c.poly([[bx - w, by], [tx - w * 0.6, by - h + w], [tx, by - h - w * 0.6], [bx + w, by]], col[0])
    c.poly([[bx, by + 0.4], [tx, by - h - w * 0.6], [bx + w, by]], col[1])
  }
  for (const [dx, dy] of [[1.6, -11], [-6.6, -6.5]] as const) {
    c.line(x + dx - 1.6, y + dy, x + dx + 1.6, y + dy, '#ffffff', 0.6)
    c.line(x + dx, y + dy - 1.6, x + dx, y + dy + 1.6, '#ffffff', 0.6)
  }
})

// A wisp: a little flame of light hovering over the ground, its tail trailing behind it (`c` its colour).
sprite('wisp', (c, x, y, o) => {
  const col: string = o.c ?? '#b6f6ff'
  const wy = y - 15
  c.shadow(x, y, 4, 1.4, 0.12)
  c.glow(x, wy, 9, col, 0.22)
  c.path(`M${f1(x - 2.4)} ${f1(wy - 1.6)} Q${f1(x - 5.5)} ${f1(wy + 2)} ${f1(x - 8)} ${f1(wy + 1)} Q${f1(x - 4.6)} ${f1(wy + 5.4)} ${f1(x + 1.6)} ${f1(wy + 2.2)} Z`, { fill: col, extra: ' opacity="0.6"' })
  c.circ(x, wy, 2.8, col)
  c.circ(x - 0.7, wy - 0.7, 1.3, '#ffffff')
})

// Moon blooms: pale star-petalled flowers on slim stems, their hearts glowing gold.
sprite('moonbloom', (c, x, y) => {
  for (const a of [210, 330, 250]) c.leaf(x, y, a, 5, 1.3, '#5c9fd1', 0.05)
  for (const [dx, dy, h] of [[-4, 0.5, 6], [3, -0.5, 8.5], [0.5, 1.5, 4.5], [6, 1.2, 5]] as const) {
    const fx = x + dx
    const fy = y + dy - h
    c.line(fx, y + dy, fx, fy, '#7d9fd9', 0.8)
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5
      c.ell(fx + Math.cos(a) * 1.4, fy + Math.sin(a) * 1, 1.2, 0.9, '#f3edff')
    }
    c.circ(fx, fy, 0.9, '#ffe98a')
  }
})

// ----- Shadow Isle's new pieces -----

/** A pumpkin sitting at (x, y), `r` its half-width; with a face it is a jack-o'-lantern lit from inside. */
function pumpkin(c: Canvas, x: number, y: number, r = 5, face = true): void {
  c.shadow(x + 2, y + 1, r + 1.5, r * 0.45)
  const cy = y - r * 0.8
  if (face) c.glow(x, cy, r * 1.5, '#ffb347', 0.13)
  c.ell(x - r * 0.48, cy, r * 0.6, r * 0.8, '#d9682a')
  c.ell(x + r * 0.48, cy, r * 0.6, r * 0.8, '#b8521f')
  c.ell(x, cy, r * 0.55, r * 0.86, '#f07f33')
  c.rect(x - 0.7, cy - r * 0.86 - 2, 1.4, 2.4, '#3d5a2a')
  if (!face) return
  for (const k of [-1, 1]) c.poly([[x + k * r * 0.42, cy - r * 0.05], [x + k * r * 0.12, cy - r * 0.05], [x + k * r * 0.27, cy - r * 0.38]], '#ffd36b')
  c.poly(
    [[x - r * 0.45, cy + r * 0.2], [x + r * 0.45, cy + r * 0.2], [x + r * 0.3, cy + r * 0.48], [x + r * 0.1, cy + r * 0.34], [x - r * 0.1, cy + r * 0.5], [x - r * 0.3, cy + r * 0.34]],
    '#ffd36b',
  )
}
// A single jack-o'-lantern, its carved face lit.
sprite('pumpkin', (c, x, y) => pumpkin(c, x, y, 5.4))
// A pumpkin patch: two jack-o'-lanterns and a small plain pumpkin on a curling vine.
sprite('pumpkins', (c, x, y) => {
  c.path(`M${f1(x - 9)} ${f1(y + 1)} Q${f1(x - 4)} ${f1(y - 4)} ${f1(x)} ${f1(y - 1)} T${f1(x + 9)} ${f1(y - 1)}`, { stroke: '#3d5a2a', sw: 1 })
  for (const [dx, dy] of [[-8, 0], [8, -1.5]] as const) c.leaf(x + dx, y + dy, dx < 0 ? 200 : 330, 4, 1.5, '#4a6e33', 0.05)
  pumpkin(c, x + 1, y - 2.4, 3, false)
  pumpkin(c, x - 4.5, y + 0.4, 4.4)
  pumpkin(c, x + 4.5, y + 1.2, 3.8)
})

// A broken fence: three crooked dark posts, one rail still nailed on and one hanging loose.
sprite('brokenfence', (c, x, y) => {
  c.shadow(x + 2, y + 1, 11, 2)
  c.line(x - 7.5, y - 6.5, x + 0.5, y - 5.6, '#7a7090', 1.6)
  c.line(x + 0.5, y - 3, x + 6.5, y - 0.4, '#7a7090', 1.6)
  for (const [dx, h, lean] of [[-8, 10, -0.8], [0, 7, 0.6], [7.5, 11, 1.2]] as const) {
    const bx = x + dx
    c.poly([[bx - 1.2, y + 0.5], [bx - 1.2 + lean, y - h], [bx + 0.2 + lean, y - h - 1.4], [bx + 1.2 + lean, y - h + 0.4], [bx + 1.2, y + 0.5]], '#6a6080')
    c.line(bx + 0.6, y + 0.5, bx + 0.6 + lean, y - h, '#4a4060', 0.8)
  }
  c.line(x - 7.5, y - 3.2, x + 0.5, y - 2.6, '#7a7090', 1.6)
  c.circ(x - 7.6, y - 6.5, 0.4, '#8f8a9c')
})

// A raven hunched on an old post, one green eye catching the light.
sprite('raven', (c, x, y) => {
  c.shadow(x + 2, y + 1, 4, 1.4)
  c.rect(x - 1.7, y - 8, 3.4, 8, '#5a5070')
  c.rect(x + 0.5, y - 8, 1.2, 8, '#4a4060')
  c.ell(x, y - 8, 1.7, 0.7, '#7a7090')
  c.poly([[x + 2, y - 10.5], [x + 6.5, y - 6.6], [x + 5, y - 6], [x + 1, y - 9]], '#14111c')
  c.ell(x + 0.4, y - 11.6, 3.2, 3.6, '#1c182b')
  c.path(`M${f1(x - 1.4)} ${f1(y - 13)} Q${f1(x + 2)} ${f1(y - 13.6)} ${f1(x + 3)} ${f1(y - 9.6)}`, { stroke: '#3b3352', sw: 0.8 })
  c.circ(x - 1.4, y - 15.4, 2.2, '#1c182b')
  c.poly([[x - 3.2, y - 15.9], [x - 6.2, y - 15.2], [x - 3.2, y - 14.4]], '#3b3352')
  c.circ(x - 2, y - 15.9, 0.55, '#8dffb8')
})

// A row of old tombstones, leaning every which way.
sprite('tombs', (c, x, y) => {
  c.shadow(x + 3, y + 1, 11, 2.2)
  for (const [dx, dy, h, lean] of [[-6.5, -0.6, 6, -1.4], [0, -1, 8, 0.6], [6.5, -0.4, 5.5, 1.6]] as const) {
    const bx = x + dx
    const by = y + dy
    c.ell(bx, by + 0.8, 3.8, 1.4, '#2a2433')
    c.path(`M${f1(bx - 2.8)} ${f1(by)} L${f1(bx - 2.8 + lean)} ${f1(by - h)} A2.8 2.8 0 0 1 ${f1(bx + 2.8 + lean)} ${f1(by - h)} L${f1(bx + 2.8)} ${f1(by)} Z`, '#8f8a9c')
    c.path(`M${f1(bx + 1)} ${f1(by)} L${f1(bx + 1 + lean)} ${f1(by - h - 2.4)} A2.8 2.8 0 0 1 ${f1(bx + 2.8 + lean)} ${f1(by - h)} L${f1(bx + 2.8)} ${f1(by)} Z`, '#6e6a7c')
    c.line(bx - 1.4 + lean * 0.6, by - h * 0.6, bx + 0.6 + lean * 0.6, by - h * 0.6, '#5a566a', 0.6)
  }
})
