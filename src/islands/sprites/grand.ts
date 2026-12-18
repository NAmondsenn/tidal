/**
 * The Grand Isle: white marble, gold and blue water. A port of sprites_grand.py from the island mockups
 * (.superpowers/island-mockups). Registered under the Python names when this module is imported.
 */
import { Canvas, K, f1, rng, shade, sprite } from '../svg'

const MARBLE = ['#fbf9f4', '#e2ddd0', '#c9c3b4'] as const
const GOLD = '#f2c94c'
const GOLD_D = '#c99a1f'
const GOLD_L = '#ffe9a0'

function sparkle(c: Canvas, x: number, y: number, r = 2.2, col = '#ffe9a0'): void {
  c.path(
    `M${f1(x)} ${f1(y - r * 2)} L${f1(x + r * 0.45)} ${f1(y - r * 0.45)} L${f1(x + r * 2)} ${f1(y)} L${f1(x + r * 0.45)} ${f1(y + r * 0.45)} ` +
      `L${f1(x)} ${f1(y + r * 2)} L${f1(x - r * 0.45)} ${f1(y + r * 0.45)} L${f1(x - r * 2)} ${f1(y)} L${f1(x - r * 0.45)} ${f1(y - r * 0.45)} Z`,
    col,
  )
}

sprite('palace', (c, x, y) => {
  c.shadow(x + 12, y + 4, 34, 8, 0.25)
  c.box(x, y - 6, 22, 6, MARBLE, 12)
  for (let k = 0; k < 3; k++) c.rect(x - 8 + k * 0.0, y + 6 + k * 2 - 0.0, 16, 2, shade(MARBLE[1], -0.05 * k))
  c.box(x, y - 22, 16, 16, MARBLE, 8)
  for (let k = 0; k < 7; k++) {
    const cx = x - 13 + k * 4.33
    c.rect(cx - 1, y - 14, 2, 14, '#ffffff')
    c.rect(cx + 0.6, y - 14, 0.8, 14, '#d6d0c2')
  }
  c.rect(x - 16, y - 15.5, 32, 2, GOLD)
  c.rect(x - 2.5, y - 8, 5, 8, '#5fb8d6')
  c.cylinder(x, y - 22, 8, 6, '#fbf9f4', '#e2ddd0')
  c.dome(x, y - 28, 9.5, 12, GOLD)
  c.line(x, y - 40, x, y - 48, GOLD_D, 1.4)
  c.circ(x, y - 48.5, 1.8, GOLD_L)
  for (const dx of [-19, 19]) {
    c.cylinder(x + dx, y + 8, 4.2, 30, '#fbf9f4', '#e2ddd0')
    for (let k = 0; k < 2; k++) c.rect(x + dx - 4.2, y - 4 - k * 11, 8.4, 1.4, GOLD)
    c.cone(x + dx, y - 22, 5, 13, GOLD)
    c.line(x + dx, y - 35, x + dx, y - 43, '#e2ddd0', 0.8)
    c.poly([[x + dx, y - 43], [x + dx + 6, y - 41.5], [x + dx, y - 40]], '#3aa0dc')
  }
})

sprite('villa', (c, x, y) => {
  c.shadow(x + 5, y + 2, 13, 4)
  c.box(x, y - 9, 9, 9, MARBLE, 6)
  c.rect(x - 6.5, y - 1, 4, 4.5, '#5fb8d6')
  c.rect(x + 2.5, y - 1, 4, 4.5, '#5fb8d6')
  c.rect(x - 9, y + 3.6, 18, 1, GOLD)
  c.roof(x, y - 9, 10.5, 9, GOLD, GOLD_D, 7)
  c.circ(x - 3, y - 13, 1, '#ffffff', ' opacity="0.6"')
})

/** A small swimming pool in the lawn: a rim of marble round a blue pool with a ladder and a ring of light on the water. */
sprite('pool', (c, x, y) => {
  c.rect(x - 8.5, y - 4, 17, 9, MARBLE[1], ' rx="2"')
  c.rect(x - 7.5, y - 5, 15, 9, MARBLE[0], ' rx="2"')
  c.rect(x - 6, y - 3.6, 12, 6.2, '#3aa0dc', ' rx="1.6"')
  c.rect(x - 6, y - 3.6, 12, 2, '#5fc4f0', ' rx="1.2"')
  c.path(`M${f1(x - 3.5)} ${f1(y - 0.6)} q1.2 -1 2.4 0 t2.4 0`, { stroke: '#ffffff', sw: 0.7, extra: ' opacity="0.8"' })
  c.line(x + 4.2, y - 3.6, x + 4.2, y - 6.2, '#c9c3b4', 0.7)
})

/** A raised flower bed: a marble planter with a gold band, full of pink, white and pale gold flowers. */
sprite('flowerbed', (c, x, y) => {
  c.shadow(x + 3, y + 2, 9, 2.4)
  c.box(x, y - 4, 7, 4, MARBLE, 2.5)
  c.rect(x - 7, y - 0.6, 14, 0.9, GOLD)
  for (const [dx, dy] of [[-4.5, -7], [0, -7.8], [4.5, -7], [-2.4, -5.6], [2.4, -5.6]] as const) c.circ(x + dx, y + dy, 2.4, '#2f8a47')
  for (const [dx, dy] of [[-3.6, -8], [1, -8.8], [4.8, -7.8]] as const) c.circ(x + dx, y + dy, 1.4, '#45a95c')
  const flowers = [[-5, -8.6, '#ff8fc0'], [-1.8, -9.8, '#ffffff'], [1.6, -8.6, '#ff8fc0'], [5, -9, '#ffffff'], [-3, -6.4, GOLD_L], [3.4, -6.6, '#ff5fa2']] as const
  for (const [dx, dy, col] of flowers) c.circ(x + dx, y + dy, 1.1, col)
})

sprite('tower', (c, x, y) => {
  c.shadow(x + 7, y + 2, 9, 3)
  c.cylinder(x, y, 6, 44, '#fbf9f4', '#e2ddd0')
  for (let k = 0; k < 4; k++) c.rect(x - 6, y - 8 - k * 10, 12, 1.4, GOLD)
  for (let k = 0; k < 4; k++) c.rect(x - 1.2, y - 14 - k * 10, 2.4, 3.6, '#5fb8d6')
  c.ell(x, y - 44, 7.5, 7.5 * K, GOLD_D)
  c.cone(x, y - 45, 6.5, 20, GOLD)
  c.glow(x, y - 66, 6, GOLD_L, 0.4)
  sparkle(c, x, y - 66, 1.8, '#ffffff')
})

sprite('fountain', (c, x, y) => {
  c.shadow(x + 3, y + 2, 13, 4.5)
  c.cylinder(x, y + 1, 11, 3.5, '#f7f4ee', '#e2ddd0')
  c.ell(x, y - 2.5, 9.5, 9.5 * K - 0.5, '#55dcf2')
  c.ell(x - 3, y - 3.5, 3, 1, '#ffffff', ' opacity="0.6"')
  c.cylinder(x, y - 2, 1.6, 9, '#f7f4ee', '#e2ddd0')
  c.cylinder(x, y - 10, 5, 1.6, '#f7f4ee', '#e2ddd0')
  c.ell(x, y - 11.6, 4.2, 2.2, '#55dcf2')
  for (const k of [-1, 1]) c.path(`M${f1(x)} ${f1(y - 13)} q${f1(k * 5)} -7 ${f1(k * 9)} 8`, { stroke: '#b6f6ff', sw: 1.1 })
  c.path(`M${f1(x)} ${f1(y - 12)} v-8`, { stroke: '#d9fbff', sw: 1.3 })
  c.circ(x, y - 21, 1.2, '#d9fbff')
})

sprite('statue', (c, x, y) => {
  c.shadow(x + 3, y + 1, 5, 1.8)
  c.box(x, y - 5, 3.8, 5, MARBLE, 2.6)
  c.path(`M${f1(x - 2)} ${f1(y - 5)} L${f1(x - 1.4)} ${f1(y - 14)} L${f1(x + 1.4)} ${f1(y - 14)} L${f1(x + 2)} ${f1(y - 5)} Z`, GOLD)
  c.circ(x, y - 15.6, 1.8, GOLD)
  c.line(x + 1.2, y - 13, x + 4, y - 18, GOLD, 1.1)
  c.circ(x + 4.2, y - 18.6, 1.1, GOLD_L)
})

sprite('hedge', (c, x, y) => {
  c.shadow(x + 3, y + 1, 9, 2.6)
  c.rect(x - 8, y - 5, 16, 5.5, '#2f8a47', ' rx="2.5"')
  c.rect(x - 8, y - 6.2, 16, 3, '#45a95c', ' rx="1.5"')
  for (const dx of [-5, 0, 5]) c.circ(x + dx, y - 5, 1, '#ff8fc0')
})

sprite('topiary', (c, x, y) => {
  c.shadow(x + 2, y + 1, 4, 1.4)
  c.box(x, y - 3, 2.8, 3, ['#c99a62', '#a87b48', '#8c6538'], 1.8)
  c.line(x, y - 4, x, y - 9, '#7a5230', 1)
  c.circ(x, y - 12.5, 4.5, '#2f8a47')
  c.circ(x - 1.4, y - 14, 2.2, '#58bf6a')
})

sprite('loungers', (c, x, y) => {
  for (const dx of [-6, 5]) {
    c.shadow(x + dx + 2, y + 2, 4, 1.4, 0.15)
    c.poly([[x + dx - 3, y + 3], [x + dx + 3, y + 3], [x + dx + 3, y - 3], [x + dx - 3, y - 3]], '#ffffff')
    c.poly([[x + dx - 3, y - 3], [x + dx + 3, y - 3], [x + dx + 2.4, y - 7], [x + dx - 2.4, y - 7]], '#f2f2f2')
    c.rect(x + dx - 2.4, y - 1.5, 4.8, 3.5, '#3aa0dc')
  }
  c.line(x, y + 2, x, y - 15, '#f5f5f7', 1)
  c.path(`M${f1(x - 9)} ${f1(y - 13)} Q${f1(x)} ${f1(y - 21)} ${f1(x + 9)} ${f1(y - 13)} Z`, GOLD)
  c.path(`M${f1(x - 9)} ${f1(y - 13)} Q${f1(x - 4)} ${f1(y - 18)} ${f1(x)} ${f1(y - 17.5)} L${f1(x)} ${f1(y - 13)} Z`, '#ffffff')
})

sprite('yacht', (c, x, y) => {
  c.ell(x, y + 4, 26, 4, '#ffffff', ' opacity="0.3"')
  c.path(`M${f1(x - 24)} ${f1(y - 2)} L${f1(x + 26)} ${f1(y - 2)} L${f1(x + 18)} ${f1(y + 6)} L${f1(x - 20)} ${f1(y + 6)} Z`, '#ffffff')
  c.rect(x - 21, y + 1, 41, 1.6, '#1f4f8a')
  c.path(`M${f1(x - 14)} ${f1(y - 2)} L${f1(x + 14)} ${f1(y - 2)} L${f1(x + 10)} ${f1(y - 8)} L${f1(x - 12)} ${f1(y - 8)} Z`, '#f2f2f2')
  for (let k = 0; k < 5; k++) c.rect(x - 9 + k * 4.2, y - 6.6, 2.6, 2, '#2b4a6e')
  c.path(`M${f1(x - 7)} ${f1(y - 8)} L${f1(x + 6)} ${f1(y - 8)} L${f1(x + 4)} ${f1(y - 12)} L${f1(x - 5)} ${f1(y - 12)} Z`, '#e8e8ec')
  c.line(x - 1, y - 12, x - 1, y - 18, '#c9c3b4', 0.8)
  c.line(x - 22, y - 1, x + 24, y - 1, GOLD, 0.8)
})

sprite('fireworks', (c, x, y) => {
  for (const [fx, fy, col, r] of [[x - 30, y - 60, GOLD_L, 12], [x + 26, y - 72, '#ff8fc0', 10], [x + 4, y - 84, '#9fd8ff', 8]] as const) {
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6
      c.line(fx + Math.cos(a) * r * 0.35, fy + Math.sin(a) * r * 0.35, fx + Math.cos(a) * r, fy + Math.sin(a) * r, col, 1.1, ' opacity="0.85"')
    }
    c.circ(fx, fy, 1.4, '#ffffff')
  }
})

sprite('goldarch', (c, x, y) => {
  c.shadow(x + 5, y + 2, 13, 3.5)
  for (const dx of [-9, 9]) c.box(x + dx, y - 18, 2.4, 18, [GOLD_L, GOLD, GOLD_D], 1.8)
  c.path(`M${f1(x - 9)} ${f1(y - 18)} Q${f1(x)} ${f1(y - 30)} ${f1(x + 9)} ${f1(y - 18)}`, { stroke: GOLD, sw: 4 })
  c.path(`M${f1(x - 9)} ${f1(y - 19)} Q${f1(x)} ${f1(y - 31)} ${f1(x + 9)} ${f1(y - 19)}`, { stroke: GOLD_L, sw: 1.2 })
  sparkle(c, x, y - 29, 1.6, '#ffffff')
})

sprite('sparkles', (c, x, y) => {
  const r = rng(x, y, 8)
  for (let k = 0; k < 4; k++) sparkle(c, x + r.uniform(-14, 14), y - r.uniform(10, 40), r.uniform(1.2, 2.2))
})
