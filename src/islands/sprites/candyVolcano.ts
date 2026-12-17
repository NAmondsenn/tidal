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

// A little heap of shiny jelly beans in every colour.
sprite('jellybeans', (c, x, y) => {
  c.shadow(x + 1, y + 1, 7, 2)
  const beans = [
    [-1.5, -3, '#b07cf5', 25], [3, -3.2, '#ff8a4f', -30], [-4, 0, '#ff5fa2', -20], [1, 0.4, '#8ef0a0', 15], [5, -0.4, '#ffe066', -10],
    [0.6, -5.6, '#7ad7ff', 5],
  ] as const
  for (const [dx, dy, col, a] of beans) {
    const bx = x + dx
    const by = y + dy
    c.ell(bx, by, 2.5, 1.5, col, ` transform="rotate(${a} ${f1(bx)} ${f1(by)})"`)
    c.ell(bx - 0.6, by - 0.6, 1, 0.45, '#ffffff', ` opacity="0.7" transform="rotate(${a} ${f1(bx)} ${f1(by)})"`)
  }
})

// A short fence of striped candy sticks joined by two pink icing rails.
sprite('candyfence', (c, x, y) => {
  c.shadow(x + 2, y + 1, 11, 1.8, 0.16)
  for (const dx of [-9, 0, 9]) {
    const d = `M${f1(x + dx)} ${f1(y)} V${f1(y - 11)}`
    c.path(d, { stroke: '#ffffff', sw: 2.4 })
    c.path(d, { stroke: '#e5243b', sw: 2.4, extra: ' stroke-dasharray="1.8 1.8"' })
    c.circ(x + dx, y - 11.6, 1.5, '#ffffff')
  }
  for (const dy of [-3.5, -8]) {
    c.line(x - 10, y + dy, x + 10, y + dy, '#ff8fc0', 1.6)
    c.line(x - 10, y + dy - 0.5, x + 10, y + dy - 0.5, '#ffd1e6', 0.5)
  }
})

// A bar of chocolate half out of its red wrapper, its squares showing, lying on the ground.
sprite('chocbar', (c, x, y) => {
  c.shadow(x + 2, y + 1.5, 12, 2.6)
  c.box(x, y - 7, 10, 3, ['#8a5030', '#5e331d', '#4a2716'], 4)
  for (const dx of [-5, 0, 5]) c.line(x + dx, y - 11, x + dx, y - 3, '#6a3a20', 0.7)
  c.line(x - 10, y - 7, x + 10, y - 7, '#6a3a20', 0.7)
  for (const [dx, dy] of [[-7.5, -9], [-2.5, -9], [-7.5, -5], [-2.5, -5]] as const) c.rect(x + dx - 1.6, y + dy - 0.8, 3.2, 0.8, '#a8683f')
  c.rect(x + 2, y - 11.6, 9, 9, '#e5243b')
  c.rect(x + 2, y - 2.6, 9, 3.2, '#b81d30')
  c.rect(x + 1.2, y - 11.6, 1.2, 12.2, '#ffd84f')
  c.ell(x + 6.6, y - 7.2, 2.6, 1.8, '#ffffff', ' opacity="0.85"')
  c.ell(x + 6.6, y - 7.2, 1.2, 0.8, '#e5243b')
})

// A stack of three macarons, pink, mint and lilac, with a lemon one lying beside it.
sprite('macarons', (c, x, y) => {
  c.shadow(x + 3, y + 1, 8, 2.2)
  const macaron = (mx: number, my: number, col: string) => {
    c.ell(mx, my - 1.3, 4.4, 1.8, shade(col, -0.15))
    c.rect(mx - 4, my - 2.8, 8, 1.2, '#fff4e0')
    c.ell(mx, my - 3.6, 4.4, 1.9, col)
    c.ell(mx - 1.6, my - 4.1, 1.4, 0.5, '#ffffff', ' opacity="0.55"')
  }
  macaron(x - 1.5, y, '#ff9ec8')
  macaron(x - 1.5, y - 4.4, '#9ff0c8')
  macaron(x - 1.5, y - 8.8, '#c9a6ff')
  macaron(x + 6, y + 1.2, '#ffe680')
})

// Marshmallows bobbing in the chocolate river, white and pink.
sprite('marshmallows', (c, x, y) => {
  for (const [dx, dy, top, side] of [[3, -1, '#ffe0ec', '#ffb3d1'], [-3.5, 0, '#ffffff', '#ece1e6'], [0.5, 2, '#ffffff', '#f3e8ec']] as const) {
    c.ell(x + dx, y + dy + 0.4, 4, 1.5, '#4a2716', ' opacity="0.45"')
    c.cylinder(x + dx, y + dy, 2.6, 2.8, top, side)
  }
})

// A gumball machine: a glass globe full of gumballs on a red stand.
sprite('gumball', (c, x, y) => {
  c.shadow(x + 3, y + 1, 6, 2)
  c.poly([[x - 4, y], [x + 4, y], [x + 3, y - 9], [x - 3, y - 9]], '#e5243b')
  c.poly([[x + 1.2, y], [x + 4, y], [x + 3, y - 9], [x + 1.2, y - 9]], '#b81d30')
  c.rect(x - 1.8, y - 6.4, 3.2, 2.8, '#d5dae2')
  c.rect(x - 0.6, y - 5.6, 1, 1.2, '#5a6068')
  c.rect(x - 4.2, y - 11, 8.4, 2, '#b81d30')
  const cy = y - 17
  c.circ(x, cy, 6.6, '#eaf7ff', ' opacity="0.6"')
  const r = rng(x, y, 7)
  const balls = ['#ff5fa2', '#7ad7ff', '#ffe066', '#8ef0a0', '#b07cf5', '#ff8a4f']
  for (let gy = 4; gy >= -4; gy -= 2.4) {
    for (let gx = -5; gx <= 5; gx += 2.5) {
      const ox = gx + (Math.round(gy / 2.4) % 2 ? 1.2 : 0)
      if (Math.hypot(ox, gy) > 5.1) continue
      c.circ(x + ox, cy + gy, 1.25, r.choice(balls))
    }
  }
  c.path(`M${f1(x - 6.6)} ${f1(cy)} a6.6 6.6 0 1 1 13.2 0 a6.6 6.6 0 1 1 -13.2 0`, { stroke: '#ffffff', sw: 0.7, extra: ' opacity="0.7"' })
  c.ell(x - 2.8, cy - 2.8, 1.4, 2.4, '#ffffff', ` opacity="0.75" transform="rotate(35 ${f1(x - 2.8)} ${f1(cy - 2.8)})"`)
  c.rect(x - 2.6, cy - 7.8, 5.2, 1.6, '#e5243b')
  c.circ(x, cy - 8.4, 1.3, '#e5243b')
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

// Basalt columns: a cluster of six-sided stone pillars of different heights.
sprite('basalt', (c, x, y) => {
  c.shadow(x + 3, y + 1, 10, 2.8)
  for (const [dx, dy, h] of [[1, -2.5, 18], [-5, -1.5, 12], [6, -1, 10], [-1.5, 1, 7], [4, 1.5, 5]] as const) {
    const bx = x + dx
    const by = y + dy
    const w = 2.7
    c.rect(bx - w, by - h, w, h, '#4a4246')
    c.rect(bx, by - h, w, h, '#2f2a2d')
    c.line(bx, by - h, bx, by, '#5a5155', 0.4)
    const top = by - h
    const hex: [number, number][] = [[-w, 0], [-w / 2, -1.5], [w / 2, -1.5], [w, 0], [w / 2, 1.5], [-w / 2, 1.5]]
    c.poly(hex.map(([a, b]) => [bx + a, top + b]), '#6e6569')
  }
})

// A steam vent: a low crusted mound, yellow with sulphur round its mouth, breathing white steam.
sprite('vent', (c, x, y) => {
  c.shadow(x + 2, y + 1, 8, 2.4)
  c.dome(x, y, 7.5, 5, '#5a5155', false)
  c.ell(x, y - 4.6, 4, 1.6, '#e8c93a')
  c.ell(x, y - 4.6, 2.2, 0.9, '#1f1a1d')
  for (const [dx, dy] of [[-5, -1.6], [4.6, -2.2], [-2.6, -3.4]] as const) c.circ(x + dx, y + dy, 0.9, '#f2dc5a')
  ;([[0, -8, 2.6], [1.6, -12.5, 3.4], [-0.6, -17.5, 4], [1.8, -23, 4.4]] as const).forEach(([dx, dy, r], k) => {
    c.circ(x + dx, y + dy, r, '#ffffff', ` opacity="${(0.7 - k * 0.14).toFixed(2)}"`)
  })
})

// A pile of embers: dark coals glowing orange between them, a few sparks above.
sprite('embers', (c, x, y) => {
  c.ell(x, y - 2, 10, 5, '#ff6a1a', ' opacity="0.22"')
  for (const [dx, dy, r] of [[-2, -2.8, 2.4], [2.2, -3, 2.5], [0, -5.2, 2.2], [-4.2, 0, 2.6], [0, 0.4, 2.8], [4.2, 0, 2.4]] as const) {
    c.circ(x + dx, y + dy + 0.5, r, '#ff7a1f')
    c.circ(x + dx - 0.3, y + dy - 0.3, r * 0.85, '#2a2226')
    c.circ(x + dx - r * 0.35, y + dy - r * 0.4, r * 0.25, '#4a3f44')
  }
  for (const [dx, dy] of [[-1.5, -9], [2.5, -12], [-3, -14.5]] as const) c.circ(x + dx, y + dy, 0.8, '#ffb347')
})

// A small pool of magma in a ring of dark rocks, glowing at its heart.
sprite('magmapool', (c, x, y) => {
  c.ell(x, y - 3, 11, 5, '#ff6a1a', ' opacity="0.16"')
  c.ell(x, y, 9, 4.2, '#2a2427')
  c.ell(x, y - 0.4, 7, 3, '#e05310')
  c.ell(x, y - 0.6, 5.4, 2.2, '#ff7a1f')
  c.ell(x - 0.8, y - 0.9, 2.6, 1, '#ffd36b')
  for (let k = 0; k < 9; k++) {
    const a = (k * 2 * Math.PI) / 9 + 0.3
    const sx = x + Math.cos(a) * 8.2
    const sy = y + Math.sin(a) * 3.7
    c.circ(sx, sy, 1.7, '#4a4246')
    c.circ(sx - 0.4, sy - 0.5, 0.7, '#6e6569')
  }
})

// A cinder cone: a small black volcano of its own, glowing in its crater, a wisp of smoke over it.
sprite('cindercone', (c, x, y) => {
  c.shadow(x + 4, y + 1, 13, 3.4)
  c.poly([[x - 12, y], [x - 3.5, y - 13], [x + 3.5, y - 13], [x + 12, y]], '#3a3337')
  c.poly([[x + 1, y], [x + 3.5, y - 13], [x + 12, y]], '#2a2427')
  c.ell(x, y, 12, 2.4, '#2a2427')
  c.ell(x, y - 13, 3.6, 1.3, '#ff7a1f')
  c.ell(x, y - 13.2, 2, 0.6, '#ffd36b')
  c.ell(x, y - 14, 6, 3, '#ff6a1a', ' opacity="0.25"')
  c.path(`M${f1(x - 1.5)} ${f1(y - 12.6)} l-2.4 5 l1.4 3`, { stroke: '#ff7a1f', sw: 0.9 })
  for (const [dx, dy, r, op] of [[1, -18, 2.6, 0.55], [3, -23, 3.4, 0.4], [1.5, -29, 4, 0.28]] as const) {
    c.circ(x + dx, y + dy, r, '#8a8489', ` opacity="${op}"`)
  }
})

// A hardy tree on the ash: a crooked dark trunk with tufts of dusty grey-green leaves.
sprite('ashtree', (c, x, y) => {
  c.shadow(x + 3, y + 1, 7, 2.2)
  c.path(`M${f1(x)} ${f1(y)} Q${f1(x + 2)} ${f1(y - 8)} ${f1(x - 1)} ${f1(y - 15)}`, { stroke: '#2a2226', sw: 2.4 })
  c.path(`M${f1(x + 0.6)} ${f1(y - 9)} q3 -2 5 -6 M${f1(x - 0.5)} ${f1(y - 12)} q-3 -1 -5 -4`, { stroke: '#2a2226', sw: 1.3 })
  for (const [dx, dy, r, col] of [
    [-5.5, -16, 3.6, '#6f7564'], [5.5, -15.5, 3.4, '#6f7564'], [-1, -19, 4.4, '#7f8573'], [3, -20.5, 3.2, '#8f9582'], [-4, -20, 2.8, '#8f9582'],
  ] as const) c.circ(x + dx, y + dy, r, col)
  for (const [dx, dy] of [[-2.5, -21.5], [2, -17.5], [-6, -17.5]] as const) c.circ(x + dx, y + dy, 0.8, '#b9b6ad', ' opacity="0.8"')
})

// Sulphur: a pale yellow crust on the rock with stubby bright crystals growing out of it.
sprite('sulphur', (c, x, y) => {
  c.ell(x, y, 8.5, 3.2, '#b9a24a', ' opacity="0.6"')
  c.ell(x - 1, y - 0.3, 6.5, 2.3, '#e8d36a', ' opacity="0.75"')
  for (const [dx, h, w] of [[0, 11, 2.4], [3.6, 8, 2], [-4.4, 6, 1.8], [-1.8, 4.5, 1.5], [5.8, 4, 1.4]] as const) {
    const bx = x + dx
    c.poly([[bx - w, y], [bx - w, y - h + w], [bx, y - h], [bx + w, y - h + w], [bx + w, y]], '#ffe14a')
    c.poly([[bx, y], [bx, y - h], [bx + w, y - h + w], [bx + w, y]], '#d9b322')
    c.line(bx - w * 0.5, y - 1, bx - w * 0.5, y - h + w + 0.5, '#fff7b8', 0.6)
  }
})
