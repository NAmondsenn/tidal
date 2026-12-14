/**
 * Candy Isle and Volcano Isle. A port of sprites_candy_volcano.py from the island mockups (.superpowers/island-mockups).
 * Registered under the Python names when this
 * module is imported.
 */
import { Canvas, f1, rng, shade, sprite } from '../svg'
import { rock } from './nature'

const SPRINKLES = ['#ff5fa2', '#7ad7ff', '#ffe066', '#8ef0a0', '#ffffff', '#b07cf5']

export function lollipop(c: Canvas, x: number, y: number, c1 = '#ff5fa2', c2 = '#ffffff', h = 18, r = 6.5): void {
  c.shadow(x + 3, y + 1, 4, 1.6)
  c.line(x, y, x, y - h, '#f5f5f7', 1.6)
  const cx = x
  const cy = y - h - r + 1
  c.circ(cx, cy, r, c1)
  c.path(
    `M${f1(cx - r * 0.15)} ${f1(cy)} a${f1(r * 0.25)} ${f1(r * 0.25)} 0 1 1 ${f1(r * 0.5)} 0 ` +
      `a${f1(r * 0.5)} ${f1(r * 0.5)} 0 1 1 ${f1(-r)} 0 a${f1(r * 0.75)} ${f1(r * 0.75)} 0 1 1 ${f1(r * 1.5)} 0`,
    { stroke: c2, sw: 1.3 },
  )
  c.circ(cx - r * 0.45, cy - r * 0.45, r * 0.22, '#ffffff', ' opacity="0.7"')
}
sprite('lollipop', (c, x, y, o) => lollipop(c, x, y, o.c1, o.c2, o.h, o.r))
sprite('lollipop_b', (c, x, y) => lollipop(c, x, y, '#5fb8ff', '#ffffff', 14, 5.5))
sprite('lollipop_y', (c, x, y) => lollipop(c, x, y, '#ffd84f', '#ff5fa2', 22, 7.5))

sprite('cane', (c, x, y, o) => {
  const h: number = o.h ?? 22
  c.shadow(x + 4, y + 1, 4, 1.5)
  const d = `M${f1(x)} ${f1(y)} V${f1(y - h)} a4.5 4.5 0 0 1 9 0 v3`
  c.path(d, { stroke: '#ffffff', sw: 3.2 })
  c.path(d, { stroke: '#e5243b', sw: 3.2, extra: ' stroke-dasharray="2.4 2.4"' })
})

export function gumdrop(c: Canvas, x: number, y: number, col = '#7ad7ff'): void {
  c.shadow(x + 2, y + 1, 5, 1.8)
  c.path(`M${f1(x - 5)} ${f1(y + 1)} Q${f1(x - 5)} ${f1(y - 9)} ${f1(x)} ${f1(y - 9)} Q${f1(x + 5)} ${f1(y - 9)} ${f1(x + 5)} ${f1(y + 1)} Z`, col)
  c.path(`M${f1(x + 1)} ${f1(y - 9)} Q${f1(x + 5)} ${f1(y - 9)} ${f1(x + 5)} ${f1(y + 1)} L${f1(x + 2)} ${f1(y + 1)} Z`, shade(col, -0.15))
  c.circ(x - 2, y - 5.5, 1.2, '#ffffff', ' opacity="0.6"')
  const r = rng(x, y)
  for (let k = 0; k < 5; k++) c.circ(x + r.uniform(-3.5, 3.5), y + r.uniform(-7, 0), 0.4, '#ffffff', ' opacity="0.8"')
}
sprite('gumdrop', (c, x, y, o) => gumdrop(c, x, y, o.c))
sprite('gumdrops', (c, x, y) => {
  gumdrop(c, x - 5, y - 1, '#ff5fa2')
  gumdrop(c, x + 4, y - 2, '#8ef0a0')
  gumdrop(c, x, y + 2, '#ffe066')
})

export function cupcake(c: Canvas, x: number, y: number, s = 1.0, frost = '#ffb3d1'): void {
  c.shadow(x + 3 * s, y + 1, 8 * s, 2.6 * s)
  const w = 6.5 * s
  c.poly([[x - w, y - 9 * s], [x + w, y - 9 * s], [x + w * 0.75, y], [x - w * 0.75, y]], '#8fd4ff')
  for (let k = 0; k < 5; k++) {
    const xx = x - w * 0.8 + k * w * 0.4
    c.line(xx, y - 9 * s, x + (xx - x) * 0.75, y, '#5fb4e6', 0.8)
  }
  ;([[10, 7.6], [14, 5.8], [17.5, 3.8]] as const).forEach(([yy, rr], k) => {
    c.ell(x, y - yy * s, rr * s, rr * 0.55 * s + 1.5, shade(frost, -0.1 * (k % 2)))
  })
  c.circ(x + 0.5, y - 22 * s, 2 * s, '#e5243b')
  c.circ(x - 0.1, y - 22.6 * s, 0.6 * s, '#ffffff', ' opacity="0.7"')
  c.line(x + 0.5, y - 24 * s, x + 2.5, y - 27 * s, '#5c8f3a', 0.8)
  const r = rng(x, y, 3)
  for (let k = 0; k < 7; k++) {
    const sx = x + r.uniform(-5, 5) * s
    const sy = y - r.uniform(10, 18) * s
    c.line(sx, sy, sx + 1.2, sy + 0.5, r.choice(SPRINKLES), 0.9)
  }
}
sprite('cupcake', (c, x, y, o) => cupcake(c, x, y, o.s, o.frost))
sprite('cupcake_big', (c, x, y) => cupcake(c, x, y, 1.7, '#c9a6ff'))

sprite('icecream', (c, x, y) => {
  c.shadow(x + 3, y + 1, 5, 1.8)
  c.poly([[x - 5, y - 15], [x + 5, y - 15], [x, y]], '#e0a85a')
  for (let k = 0; k < 3; k++) {
    c.line(x - 4 + k * 3, y - 15, x - 1 + k * 1.2, y - 5, '#b9823e', 0.6)
    c.line(x + 4 - k * 3, y - 15, x + 1 - k * 1.2, y - 5, '#b9823e', 0.6)
  }
  c.circ(x, y - 18, 5.4, '#ffb3d1')
  c.circ(x + 0.6, y - 24.5, 4.4, '#9ff0c8')
  c.circ(x - 0.3, y - 30, 3.4, '#fff0d4')
  c.path(`M${f1(x - 3)} ${f1(y - 15.5)} q0 3 1.2 3 q1.2 0 1.2 -3`, '#ffb3d1')
  c.circ(x - 1.8, y - 20, 1.2, '#ffffff', ' opacity="0.6"')
  c.circ(x + 0.8, y - 33.6, 1.4, '#e5243b')
})

export function cottonCandy(c: Canvas, x: number, y: number, col: readonly [string, string] = ['#ffb3d9', '#ffd6ec']): void {
  c.shadow(x + 3, y + 1, 9, 3)
  c.line(x, y, x, y - 14, '#ffffff', 2)
  const cy = y - 20
  for (const [dx, dy, r] of [[-6, 2, 5.5], [6, 2, 5.5], [0, -3, 7], [-3, 4, 5], [4, 4, 5]]) c.circ(x + dx, cy + dy, r, col[0])
  for (const [dx, dy, r] of [[-3, -4, 3.5], [3, -2, 3]]) c.circ(x + dx, cy + dy, r, col[1])
}
sprite('cotton', (c, x, y, o) => cottonCandy(c, x, y, o.c))
sprite('cotton_b', (c, x, y) => cottonCandy(c, x, y, ['#9fd8ff', '#cdeeff']))

sprite('donut', (c, x, y) => {
  c.shadow(x + 2, y + 2, 9, 3.2)
  c.ell(x, y - 1, 9, 5.4, '#d9954f')
  c.ell(x, y - 2.2, 8.2, 4.6, '#ff8fc0')
  c.ell(x, y - 2.2, 3, 1.8, '#c97d3d')
  c.ell(x, y - 1.9, 2.4, 1.3, '#f0a9c6')
  const r = rng(x, y, 5)
  for (let k = 0; k < 10; k++) {
    const a = r.uniform(0, 6.28)
    const rr = r.uniform(4.2, 7.2)
    const sx = x + Math.cos(a) * rr
    const sy = y - 2.2 + Math.sin(a) * rr * 0.55
    c.line(sx, sy, sx + 1.2, sy + 0.4, r.choice(SPRINKLES), 0.9)
  }
})

sprite('gingerbread', (c, x, y) => {
  c.shadow(x + 7, y + 2, 17, 5)
  c.box(x, y - 12, 12, 12, ['#c98a52', '#b5743c', '#8f5a2c'], 7)
  c.path(`M${f1(x - 12)} ${f1(y - 4.6)}` + ' q2 2 4 0'.repeat(6), { stroke: '#ffffff', sw: 1.3 })
  c.rect(x - 3, y - 0.5, 6, 7.5, '#e5243b')
  c.circ(x, y - 0.5, 3, '#e5243b')
  c.circ(x + 1.8, y + 3, 0.6, '#ffe066')
  for (const dx of [-8.5, 4.5]) {
    c.rect(x + dx, y - 1.5, 4, 4, '#fff3b0')
    c.line(x + dx + 2, y - 1.5, x + dx + 2, y + 2.5, '#ffffff', 0.7)
    c.line(x + dx, y + 0.5, x + dx + 4, y + 0.5, '#ffffff', 0.7)
  }
  c.rect(x + 6, y - 31, 3.6, 10, '#e5243b')
  c.rect(x + 6, y - 31, 3.6, 1.6, '#ffffff')
  c.roof(x, y - 12, 14.5, 14, '#ff8fc0', '#e76fa5', 9)
  c.path(`M${f1(x - 14.5)} ${f1(y - 3)}` + ' q1.8 2.2 3.6 0'.repeat(8), { stroke: '#ffffff', sw: 1.6 })
  for (const [dx, col] of [[-6, '#8ef0a0'], [0, '#ffe066'], [6, '#7ad7ff']] as const) c.circ(x + dx, y - 9 - (6 - Math.abs(dx)) * 0.9, 1.6, col)
})

sprite('candycastle', (c, x, y) => {
  c.shadow(x + 9, y + 3, 24, 6)
  c.box(x, y - 14, 11, 14, ['#fff4f8', '#ffb3d1', '#f08fb8'], 6)
  c.cylinder(x, y - 12, 6.5, 26, '#fff4f8', '#ffd1ea')
  for (let k = 0; k < 5; k++) c.path(`M${f1(x - 5.5 + k * 2.75)} ${f1(y - 38)} v${f1(2 + (k % 3) * 1.6)}`, { stroke: '#ffffff', sw: 1.8 })
  c.cone(x, y - 38, 8, 18, '#b07cf5')
  c.circ(x, y - 57, 2, '#ffe066')
  for (const dx of [-14, 14]) {
    c.cylinder(x + dx, y + 3, 5, 22, '#fff4f8', '#ffc6dc')
    for (let k = 0; k < 3; k++) c.path(`M${f1(x + dx - 3.5 + k * 3.5)} ${f1(y - 19)} v${f1(1.8 + (k % 2) * 1.4)}`, { stroke: '#ffffff', sw: 1.6 })
    c.cone(x + dx, y - 19, 6.5, 13, '#ff5fa2')
    c.circ(x + dx, y - 33, 1.6, '#e5243b')
  }
  c.rect(x - 3, y - 1, 6, 7, '#a0522d')
  c.circ(x, y - 1, 3, '#a0522d')
})

// ----- Volcano Isle (Jungle Falls uses the steam too) -----

sprite('lavaglow', (c, x, y, o) => {
  const r: number = o.r ?? 22
  c.ell(x, y, r, r * 0.6, '#ff6a1a', ' opacity="0.25"')
  c.ell(x, y, r * 0.5, r * 0.3, '#ffb347', ' opacity="0.5"')
  c.ell(x, y, r * 0.25, r * 0.15, '#fff1a8', ' opacity="0.9"')
})

sprite('smoke', (c, x, y) => {
  const r = rng(x, y, 9)
  for (let k = 0; k < 7; k++) {
    const cx = x + k * 3.2 + r.uniform(-2, 2)
    const cy = y - 10 - k * 9
    const rr = 5 + k * 1.6
    c.circ(cx, cy, rr, k < 3 ? '#5a5357' : '#8a8489', ` opacity="${(0.7 - k * 0.07).toFixed(2)}"`)
    c.circ(cx - rr * 0.3, cy - rr * 0.3, rr * 0.55, '#9a949a', ` opacity="${(0.5 - k * 0.05).toFixed(2)}"`)
  }
  for (let k = 0; k < 7; k++) c.circ(x + r.uniform(-12, 16), y - r.uniform(8, 44), 0.9, '#ffb347')
})

sprite('obsidian', (c, x, y, o) => {
  const s: number = o.s ?? 1.0
  c.shadow(x + 3, y + 1, 7 * s, 2.4 * s)
  for (const [dx, h, w] of [[-4, 12, 3], [2, 18, 3.6], [7, 10, 2.6]]) {
    const bx = x + dx * s
    c.poly([[bx - w * s, y], [bx - w * 0.3 * s, y - h * s], [bx + w * s, y]], '#2a2233')
    c.poly([[bx - w * 0.3 * s, y - h * s], [bx + w * s, y], [bx + w * 0.2 * s, y]], '#4a3a5c')
    c.line(bx - w * 0.5 * s, y - 1, bx - w * 0.35 * s, y - h * s * 0.8, '#b48cff', 0.6, ' opacity="0.7"')
  }
})

sprite('charred', (c, x, y) => {
  c.shadow(x + 3, y + 1, 6, 2)
  const col = '#1f1a1d'
  c.path(`M${f1(x)} ${f1(y)} Q${f1(x - 1)} ${f1(y - 9)} ${f1(x + 1)} ${f1(y - 16)}`, { stroke: col, sw: 2.6 })
  c.path(
    `M${f1(x)} ${f1(y - 8)} q-4 -2 -7 -7 M${f1(x + 0.6)} ${f1(y - 12)} q4 -2 6 -8 M${f1(x - 3.5)} ${f1(y - 11.5)} q-1 -3 0 -5`,
    { stroke: col, sw: 1.4 },
  )
  for (const [dx, dy] of [[-7, -15], [6, -20], [1, -16.5]]) {
    c.circ(x + dx, y + dy, 2.4, '#ff8a2a', ' opacity="0.3"')
    c.circ(x + dx, y + dy, 1, '#ffb347')
  }
})

sprite('steam', (c, x, y) => {
  ;([[0, -4, 4], [3, -10, 5.5], [-2, -17, 6.5], [4, -25, 7]] as const).forEach(([dx, dy, r], k) => {
    c.circ(x + dx, y + dy, r, '#ffffff', ` opacity="${(0.55 - k * 0.11).toFixed(2)}"`)
  })
})

sprite('lavarock', (c, x, y) => {
  rock(c, x, y, 1.2, '#3d3539')
  c.path(`M${f1(x - 4)} ${f1(y - 3)} l3 -2 l2 1.5 l3 -2`, { stroke: '#ff7a1f', sw: 0.9 })
})
