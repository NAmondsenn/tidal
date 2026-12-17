/**
 * Plants, rocks and beach things. A port of sprites_nature.py from the island mockups (.superpowers/island-mockups). (x, y) is
 * the ground point the thing stands on. Each is registered under the name the Python used, when this module is imported; the
 * ones other sprite modules build on are exported too.
 */
import { Canvas, D, DP, K, f1, rng, shade, sprite } from '../svg'

export function palm(c: Canvas, x: number, y: number, h = 26, lean = 1): void {
  c.shadow(x + 6 * lean, y + 1, 10, 3.6)
  const tx = x + 6 * lean
  const ty = y - h
  const d = `M${f1(x)} ${f1(y)} Q${f1(x + 1 * lean)} ${f1(y - h * 0.6)} ${f1(tx)} ${f1(ty)}`
  c.path(d, { stroke: '#8a5e33', sw: 3.6 })
  c.path(d, { stroke: '#b0814c', sw: 3.6, extra: ' stroke-dasharray="1.4 2.6"' })
  const fronds: [number, string][] = [
    [200, '#2f9a4e'], [160, '#3fb35f'], [-20, '#2f9a4e'], [20, '#3fb35f'],
    [250, '#4cc26b'], [290, '#3fb35f'], [115, '#2f9a4e'], [65, '#4cc26b'],
  ]
  for (const [a, col] of fronds) c.leaf(tx, ty, a, 14, 3.2, col, 0.35)
  for (const [dx, dy] of [[-1.6, 1.4], [1.6, 1.6], [0, 2.8]]) c.circ(tx + dx, ty + dy, 1.7, '#7a4e26')
}
sprite('palm', (c, x, y, o) => palm(c, x, y, o.h, o.lean))
sprite('palml', (c, x, y) => palm(c, x, y, 24, -1))

export function tree(c: Canvas, x: number, y: number, r = 8, col: readonly [string, string, string] = ['#2f8a47', '#3fa95a', '#69cf7f']): void {
  c.shadow(x + 3, y + 1, r * 1.1, r * 0.45)
  c.rect(x - 1.7, y - 9, 3.4, 9, '#8a5c36')
  const cy = y - 8 - r * 0.75
  c.circ(x + r * 0.45, cy + r * 0.2, r * 0.7, col[0])
  c.circ(x, cy, r, col[0])
  c.circ(x - r * 0.2, cy - r * 0.2, r * 0.72, col[1])
  c.circ(x - r * 0.42, cy - r * 0.45, r * 0.32, col[2])
}
sprite('tree', (c, x, y, o) => tree(c, x, y, o.r, o.c))
sprite('jtree', (c, x, y) => tree(c, x, y, 10, ['#1f6e3a', '#2f8a47', '#4fb767']))
sprite('jtree2', (c, x, y) => tree(c, x, y, 8, ['#2f8a47', '#45a95c', '#7fd88f']))

export function pine(c: Canvas, x: number, y: number, snow = false): void {
  c.shadow(x + 3, y + 1, 7, 3)
  c.rect(x - 1.5, y - 5, 3, 5, '#7a5230')
  for (const [by, w, ht] of [[y - 4, 8.5, 9], [y - 10, 6.8, 8.5], [y - 16, 5, 8]]) {
    c.poly([[x - w, by], [x + w, by], [x, by - ht]], '#2e7d4f')
    c.poly([[x, by], [x + w, by], [x, by - ht]], '#226240')
    if (snow) {
      c.poly([[x - w * 0.55, by - ht * 0.45], [x + w * 0.55, by - ht * 0.45], [x, by - ht]], '#ffffff')
      c.path(`M${f1(x - w)} ${f1(by)} Q${f1(x)} ${f1(by - 2.5)} ${f1(x + w)} ${f1(by)}`, { stroke: '#f2f7fb', sw: 1.4 })
    }
  }
}
sprite('pine', (c, x, y, o) => pine(c, x, y, o.snow))
sprite('snowpine', (c, x, y) => pine(c, x, y, true))

export function bush(c: Canvas, x: number, y: number, col: readonly [string, string] = ['#3f9e52', '#58bf6a']): void {
  c.shadow(x + 2, y + 1, 6, 2.4)
  c.circ(x - 3, y - 3, 3.6, col[0])
  c.circ(x + 3, y - 3, 3.4, col[0])
  c.circ(x, y - 5, 4, col[1])
}
sprite('bush', (c, x, y, o) => bush(c, x, y, o.c))

export function flowers(c: Canvas, x: number, y: number, col = '#ff6b8a'): void {
  const r = rng(x, y)
  for (let k = 0; k < 4; k++) {
    const fx = x + r.uniform(-6, 6)
    const fy = y + r.uniform(-3, 3)
    c.line(fx, fy, fx, fy - 4, '#3f9e52', 0.9)
    c.circ(fx, fy - 4.5, 1.6, k % 2 ? col : '#ffd84f')
    c.circ(fx, fy - 4.5, 0.6, '#ffffff')
  }
}
sprite('flowers', (c, x, y, o) => flowers(c, x, y, o.c))

export function fern(c: Canvas, x: number, y: number, col = '#2f8a47'): void {
  for (const a of [200, 230, 270, 310, 340]) c.leaf(x, y - 1, a, 8, 1.6, col, 0.1)
}
sprite('fern', (c, x, y, o) => fern(c, x, y, o.c))

sprite('reeds', (c, x, y) => {
  const r = rng(x, y)
  for (let k = 0; k < 5; k++) {
    const fx = x + r.uniform(-6, 6)
    const h = r.uniform(9, 15)
    c.line(fx, y + 1, fx + r.uniform(-1.5, 1.5), y - h, '#5c8f3a', 1)
    if (k % 2 === 0) c.ell(fx, y - h + 2, 1.2, 2.6, '#7a4e26')
  }
})

export function rock(c: Canvas, x: number, y: number, s = 1.0, col = '#9a9aa2'): void {
  c.shadow(x + 2, y + 1, 6 * s, 2.4 * s)
  c.path(
    `M${f1(x - 6 * s)} ${f1(y)} Q${f1(x - 6 * s)} ${f1(y - 6 * s)} ${f1(x - 1 * s)} ${f1(y - 7 * s)} ` +
      `Q${f1(x + 5 * s)} ${f1(y - 7 * s)} ${f1(x + 6 * s)} ${f1(y - 1 * s)} Q${f1(x + 6 * s)} ${f1(y + 1.5 * s)} ${f1(x)} ${f1(y + 1.5 * s)} ` +
      `Q${f1(x - 6 * s)} ${f1(y + 1.5 * s)} ${f1(x - 6 * s)} ${f1(y)} Z`,
    col,
  )
  c.path(`M${f1(x - 4 * s)} ${f1(y - 4 * s)} Q${f1(x - 2 * s)} ${f1(y - 6.5 * s)} ${f1(x + 2 * s)} ${f1(y - 6 * s)}`, {
    stroke: shade(col, 0.35),
    sw: 1.2 * s,
  })
  c.path(`M${f1(x + 1 * s)} ${f1(y + 1.2 * s)} Q${f1(x + 5 * s)} ${f1(y + 1 * s)} ${f1(x + 5.5 * s)} ${f1(y - 2 * s)}`, {
    stroke: shade(col, -0.25),
    sw: 1.2 * s,
  })
}
sprite('rock', (c, x, y, o) => rock(c, x, y, o.s, o.c))
sprite('bigrock', (c, x, y) => rock(c, x, y, 1.6))

sprite('umbrella', (c, x, y, o) => {
  const col = o.c ?? '#e5483e'
  c.rect(x - 11, y - 1, 13, 5, '#4fa3e0')
  c.rect(x - 11, y + 0.6, 13, 1, '#ffffff', ' opacity="0.8"')
  c.shadow(x + 4, y + 2, 11, 4, 0.18)
  c.line(x + 2, y + 2, x + 2, y - 15, '#f5f5f7', 1.2)
  const ax = x + 2
  const ay = y - 20
  c.path(
    `M${f1(ax - 12)} ${f1(ay + 6)} Q${f1(ax)} ${f1(ay - 5)} ${f1(ax + 12)} ${f1(ay + 6)} Q${f1(ax)} ${f1(ay + 9)} ${f1(ax - 12)} ${f1(ay + 6)} Z`,
    col,
  )
  for (const k of [-1, 1]) c.poly([[ax, ay - 0.5], [ax + k * 4, ay + 7.6], [ax + k * 8, ay + 7]], '#ffffff')
})

sprite('sandcastle', (c, x, y) => {
  c.shadow(x + 3, y + 1, 10, 3.5)
  c.box(x, y - 5, 8, 5, ['#f0cf8a', '#d2a95e', '#b88f4a'], 4)
  c.cylinder(x, y - 6, 3.2, 10, '#f0cf8a', '#d8b06a')
  for (const dx of [-6, 6]) c.cylinder(x + dx, y + 1, 2.6, 9, '#f0cf8a', '#d8b06a')
  c.line(x, y - 16, x, y - 22, '#7d5530', 0.8)
  c.poly([[x, y - 22], [x + 4.5, y - 20.6], [x, y - 19.2]], '#e5483e')
})

sprite('crab', (c, x, y) => {
  c.shadow(x, y + 1, 4, 1.5)
  for (const k of [-1, 1]) {
    c.path(`M${f1(x + 2.5 * k)} ${f1(y)} l${f1(2.6 * k)} 1.6 M${f1(x + 2 * k)} ${f1(y + 0.8)} l${f1(2.2 * k)} 2.2`, { stroke: '#c2362c', sw: 0.9 })
    c.circ(x + 4.4 * k, y - 2.2, 1.4, '#e5483e')
  }
  c.ell(x, y - 0.6, 3.4, 2.2, '#e5483e')
  c.ell(x - 0.8, y - 1.4, 1.4, 0.7, '#ff8a7a')
  for (const k of [-1, 1]) c.circ(x + 1.1 * k, y - 3, 0.6, '#1d1d1f')
})

sprite('starfish', (c, x, y, o) => {
  const p: [number, number][] = []
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const r = k % 2 === 0 ? 4 : 1.7
    p.push([x + Math.cos(a) * r, y + Math.sin(a) * r * 0.62])
  }
  c.poly(p, o.c ?? '#ff8a4c')
})

sprite('shells', (c, x, y) => {
  c.ell(x - 2, y, 1.8, 1.1, '#fff1e6')
  c.ell(x + 3, y + 1.5, 1.4, 0.9, '#ffc9b0')
  c.ell(x + 1, y - 2, 1.1, 0.7, '#f7e0c8')
})

// A beach towel laid flat on the sand, with white stripes; `c` is its colour.
sprite('towel', (c, x, y, o) => {
  const col = o.c ?? '#ff6b8a'
  c.rect(x - 7, y - 3, 14, 6, col, ' rx="1"')
  for (const dx of [-3.5, 0, 3.5]) c.rect(x + dx - 0.6, y - 3, 1.2, 6, '#ffffff', ' opacity="0.85"')
  c.rect(x - 7, y + 2.4, 14, 0.8, shade(col, -0.2))
})

// A deckchair facing the front: a wooden frame and a striped canvas back; `c` is the canvas colour.
sprite('deckchair', (c, x, y, o) => {
  const col = o.c ?? '#4fa3e0'
  c.shadow(x + 2, y + 1, 7, 2.4)
  for (const k of [-1, 1]) c.line(x + 5 * k, y + 1, x + 3.4 * k, y - 11, '#8c6538', 1.2)
  c.poly([[x - 3.6, y - 11], [x + 3.6, y - 11], [x + 4.8, y - 3.5], [x - 4.8, y - 3.5]], col)
  c.poly([[x - 1, y - 11], [x + 1, y - 11], [x + 1.3, y - 3.5], [x - 1.3, y - 3.5]], '#ffffff')
  c.rect(x - 4, y - 11.8, 8, 1.2, '#a67a45')
  c.rect(x - 5.6, y - 4, 11.2, 1.3, '#a67a45')
  for (const k of [-1, 1]) c.line(x + 5.4 * k, y - 3, x + 5.8 * k, y + 1.5, '#8c6538', 1.2)
})

// A bucket and spade: a small bucket with its handle up, and a spade stuck in the sand beside it; `c` is the bucket's colour.
sprite('bucket', (c, x, y, o) => {
  const col = o.c ?? '#2f9fe0'
  c.shadow(x + 1, y + 1, 6, 2)
  c.path(`M${f1(x - 4.3)} ${f1(y - 6)} Q${f1(x - 1.5)} ${f1(y - 10.5)} ${f1(x + 1.3)} ${f1(y - 6)}`, { stroke: shade(col, -0.3), sw: 0.7 })
  c.poly([[x - 4.5, y - 6], [x + 1.5, y - 6], [x + 0.8, y], [x - 3.8, y]], col)
  c.ell(x - 1.5, y - 6, 3, 1, shade(col, -0.3))
  c.rect(x - 4.3, y - 4, 5.6, 0.8, '#ffffff', ' opacity="0.7"')
  c.line(x + 4.5, y - 10, x + 4.5, y - 2, '#8c6538', 0.9)
  c.rect(x + 3.4, y - 10.6, 2.2, 1.1, '#e5483e')
  c.poly([[x + 3, y - 2.6], [x + 6, y - 2.6], [x + 4.5, y + 1]], '#ffd84f')
})

// A beach ball on the sand: red, white and blue panels, a yellow cap and a shine.
sprite('beachball', (c, x, y) => {
  const r = 3.8
  const cy = y - r
  c.shadow(x + 1.5, y + 0.6, 4, 1.4)
  c.circ(x, cy, r, '#ffffff')
  c.path(`M${f1(x)} ${f1(cy - r)} A${r} ${r} 0 0 0 ${f1(x)} ${f1(cy + r)} Q${f1(x - r * 0.55)} ${f1(cy)} ${f1(x)} ${f1(cy - r)} Z`, '#e5483e')
  c.path(`M${f1(x)} ${f1(cy - r)} A${r} ${r} 0 0 1 ${f1(x)} ${f1(cy + r)} Q${f1(x + r * 0.55)} ${f1(cy)} ${f1(x)} ${f1(cy - r)} Z`, '#2f6fd6')
  c.ell(x, cy - r * 0.8, 1.3, 0.7, '#ffd84f')
  c.ell(x - 1.6, cy - 1.4, 0.9, 0.6, '#ffffff', ' opacity="0.6"')
})

// A rubber ring floating on the water, pink with white patches; `c` is its colour.
sprite('ring', (c, x, y, o) => {
  const col = o.c ?? '#ff6b8a'
  c.ell(x, y + 0.8, 8, 2.4, '#ffffff', ' opacity="0.3"')
  c.ell(x, y - 1, 5.6, 3.2, col)
  for (const k of [-1, 1]) c.ell(x + 3.9 * k, y - 1, 1.3, 2.3, '#ffffff')
  c.ell(x, y - 1.3, 2.4, 1.2, '#4fc3ec')
  c.ell(x - 1.8, y - 3.2, 1.6, 0.5, '#ffffff', ' opacity="0.55"')
})

// A red and white marker buoy bobbing on the sea, a little lamp on its mast.
sprite('buoy', (c, x, y) => {
  c.ell(x, y + 2, 7.5, 2, '#ffffff', ' opacity="0.25"')
  c.path(`M${f1(x - 4.5)} ${f1(y + 1)} Q${f1(x)} ${f1(y + 4)} ${f1(x + 4.5)} ${f1(y + 1)} L${f1(x + 3)} ${f1(y - 6)} L${f1(x - 3)} ${f1(y - 6)} Z`, '#e5483e')
  c.poly([[x - 3.9, y - 1.8], [x + 3.9, y - 1.8], [x + 3.5, y - 3.8], [x - 3.5, y - 3.8]], '#ffffff')
  c.rect(x + 1.2, y - 6, 1.6, 7, '#000000', ' opacity="0.12"')
  c.ell(x, y - 6, 3, 0.9, '#c2362c')
  c.line(x, y - 6, x, y - 11, '#3a3a40', 1)
  c.circ(x, y - 11.6, 1.4, '#ffd84f')
})

// A toucan perched on a mossy stump: black, a white throat and a big orange beak.
sprite('toucan', (c, x, y) => {
  c.shadow(x + 2, y + 1, 5, 2)
  c.rect(x - 2.6, y - 7, 5.2, 7, '#8a5c36')
  c.rect(x + 0.9, y - 7, 1.7, 7, '#6e4524')
  c.ell(x, y - 7, 2.6, 1, '#c49a62')
  c.ell(x - 1.4, y - 6.6, 1.5, 0.7, '#4fb767')
  c.poly([[x - 1.6, y - 8.5], [x - 3.6, y - 5.8], [x - 0.4, y - 8]], '#1d1d1f')
  c.ell(x, y - 11, 2.6, 3.8, '#1d1d1f')
  c.ell(x + 0.9, y - 12.2, 1.4, 1.7, '#ffffff')
  c.circ(x + 0.4, y - 15, 2.1, '#1d1d1f')
  c.path(`M${f1(x + 2)} ${f1(y - 16)} Q${f1(x + 7.5)} ${f1(y - 16.2)} ${f1(x + 7.4)} ${f1(y - 14)} Q${f1(x + 4.5)} ${f1(y - 13.4)} ${f1(x + 2)} ${f1(y - 14)} Z`, '#ff8a1f')
  c.line(x + 2.4, y - 15.2, x + 6.6, y - 15.4, '#ffd84f', 0.6)
  c.circ(x + 1, y - 15.5, 0.55, '#ffffff')
})

// Lily pads on still water, one with a pink flower.
sprite('lilypad', (c, x, y) => {
  for (const [dx, dy, r] of [[-4, 0.5, 3.4], [3.6, -1, 2.8], [0.6, 2.2, 2.2]]) {
    c.ell(x + dx, y + dy, r, r * 0.55, '#3fa95a')
    c.poly([[x + dx, y + dy], [x + dx + r, y + dy - r * 0.25], [x + dx + r, y + dy + r * 0.2]], '#4fc3ec')
  }
  c.circ(x - 4.6, y - 0.4, 1.5, '#ff6bd5')
  c.circ(x - 4.6, y - 0.6, 0.6, '#ffd84f')
})

// Stepping stones across a river: four flat grey stones, a ripple round each.
sprite('stones', (c, x, y) => {
  for (const [dx, dy] of [[-11, 1], [-4, -1], [3.5, 1.2], [10.5, -0.6]]) {
    c.ell(x + dx, y + dy + 1, 4, 1.6, '#ffffff', ' opacity="0.35"')
    c.ell(x + dx, y + dy, 3.2, 1.8, '#9a9aa2')
    c.ell(x + dx - 0.6, y + dy - 0.5, 2, 0.9, '#b9b9c0')
  }
})

// A banana plant: broad drooping leaves on a short stem, a yellow bunch hanging under them.
sprite('banana', (c, x, y) => {
  c.shadow(x + 3, y + 1, 8, 3)
  c.rect(x - 1.4, y - 10, 2.8, 10, '#5c8f3a')
  const leaves: [number, string][] = [[200, '#2f8a47'], [340, '#2f8a47'], [235, '#4fb767'], [305, '#4fb767'], [270, '#3fa95a']]
  for (const [a, col] of leaves) c.leaf(x, y - 10, a, 12, 3.4, col, 0.25)
  for (let k = 0; k < 3; k++) c.ell(x + 2.4, y - 8 + k * 1.4, 1.7, 0.8, '#ffd84f')
})

// A dugout canoe pulled up on the sand, a paddle lying across it.
sprite('canoe', (c, x, y) => {
  c.shadow(x + 1, y + 1.5, 12, 2.6)
  c.path(`M${f1(x - 12)} ${f1(y - 2)} Q${f1(x)} ${f1(y - 4.5)} ${f1(x + 12)} ${f1(y - 2)} Q${f1(x)} ${f1(y + 0.5)} ${f1(x - 12)} ${f1(y - 2)} Z`, '#5e3f22')
  c.path(`M${f1(x - 12)} ${f1(y - 2)} Q${f1(x)} ${f1(y + 0.5)} ${f1(x + 12)} ${f1(y - 2)} Q${f1(x)} ${f1(y + 5.5)} ${f1(x - 12)} ${f1(y - 2)} Z`, '#8a5c36')
  c.path(`M${f1(x - 9)} ${f1(y - 0.6)} Q${f1(x)} ${f1(y + 1.4)} ${f1(x + 9)} ${f1(y - 0.6)}`, { stroke: '#b0814c', sw: 0.8 })
  c.line(x - 7, y - 4, x + 5, y + 1, '#c49a62', 1.1)
  c.ell(x + 6.6, y + 1.7, 2.2, 1, '#c49a62')
})

// Two parrots flying over the trees, one red and one blue, wings up.
sprite('parrots', (c, x, y) => {
  const birds: [number, number, string, number][] = [[-7, -40, '#ff4f4f', 1.35], [9, -47, '#2f9fe0', 1.15]]
  for (const [dx, dy, col, s] of birds) {
    const bx = x + dx
    const by = y + dy
    c.poly([[bx - 2.4 * s, by], [bx - 7 * s, by + 2 * s], [bx - 6 * s, by - 0.2 * s]], shade(col, -0.25))
    c.ell(bx, by, 3 * s, 1.4 * s, col)
    c.poly([[bx - 1 * s, by], [bx - 4 * s, by - 4.5 * s], [bx + 1.5 * s, by - 0.5 * s]], shade(col, -0.15))
    c.poly([[bx + 2.8 * s, by - 0.7 * s], [bx + 4.8 * s, by], [bx + 2.8 * s, by + 0.7 * s]], '#ffd84f')
  }
})

sprite('gulls', (c, x, y) => {
  for (const [dx, dy, s] of [[-8, -34, 1], [4, -40, 0.8], [12, -30, 0.7]]) {
    c.path(`M${f1(x + dx - 4 * s)} ${f1(y + dy)} q${f1(2 * s)} ${f1(-2.5 * s)} ${f1(4 * s)} 0 q${f1(2 * s)} ${f1(-2.5 * s)} ${f1(4 * s)} 0`, {
      stroke: '#ffffff',
      sw: 1.2,
    })
  }
})

sprite('rowboat', (c, x, y) => {
  c.ell(x, y + 3, 14, 3.5, '#ffffff', ' opacity="0.25"')
  c.path(`M${f1(x - 13)} ${f1(y - 2)} Q${f1(x)} ${f1(y + 7)} ${f1(x + 13)} ${f1(y - 2)} Z`, '#8c5a2e')
  c.path(`M${f1(x - 10)} ${f1(y - 2)} Q${f1(x)} ${f1(y + 4)} ${f1(x + 10)} ${f1(y - 2)} Z`, '#c49a62')
  c.rect(x - 10, y - 3, 20, 1.6, '#6e4524')
  c.line(x - 3, y - 1, x - 12, y + 5, '#d9b88a', 1.1)
  c.line(x + 3, y - 1, x + 12, y + 5, '#d9b88a', 1.1)
})

sprite('sailboat', (c, x, y, o) => {
  const sail = o.sail ?? '#ffffff'
  const hull = o.hull ?? '#e5483e'
  c.ell(x, y + 3, 15, 3.5, '#ffffff', ' opacity="0.25"')
  c.path(`M${f1(x - 13)} ${f1(y - 1)} L${f1(x + 13)} ${f1(y - 1)} L${f1(x + 9)} ${f1(y + 5)} L${f1(x - 9)} ${f1(y + 5)} Z`, hull)
  c.line(x, y - 1, x, y - 26, '#e5e5ea', 1.2)
  c.poly([[x + 1, y - 25], [x + 1, y - 3], [x + 13, y - 3]], sail)
  c.poly([[x - 1, y - 21], [x - 1, y - 3], [x - 10, y - 3]], shade(sail, -0.08))
})

/** A wooden pier from this tile forward into the sea, n tiles long. */
sprite('jetty', (c, x, y, o) => {
  const n: number = o.n ?? 3
  const L = n * DP + 6
  for (let k = 0; k <= n; k++) for (const dx of [-6, 6]) c.rect(x + dx - 1, y + 4 + k * DP, 2, 2 * D + 2, '#5e3f22')
  c.rect(x - 7, y - 2, 14, L, '#c99a62')
  for (let k = 0; k < Math.trunc(L / 3); k++) c.rect(x - 7, y - 2 + k * 3, 14, 0.7, '#8c6538')
  c.rect(x - 7, y - 2 + L, 14, 2.4, '#8c6538')
})

/**
 * `extra` more sections of tower (8 px each) make it taller, the lamp room on top as ever; with none it is the original. The
 * tower keeps its original top width, and widens at the foot a little with the height, so a tall one still stands.
 */
sprite('lighthouse', (c, x, y, o) => {
  const extra = Math.max(0, Math.trunc(Number(o.extra) || 0))
  const n = 4 + extra
  const foot = 5.2 + Math.min(extra, 10) * 0.3
  const topR = 5.2 - 3 * 0.35
  c.shadow(x + 6, y + 1, 10 + Math.min(extra, 10) * 0.6, 3.5)
  c.cylinder(x, y, foot + 1.8, 4, '#b9b9c0', '#8e8e96')
  for (let k = 0; k < n; k++) {
    const col = k % 2 === 0 ? '#f5f5f7' : '#e5483e'
    c.cylinder(x, y - 4 - 8 * k, foot - (foot - topR) * (k / (n - 1)), 8, col, col)
  }
  const top = y - 4 - 8 * n
  c.ell(x, top, 6.4, 6.4 * K, '#3a3a40')
  c.cylinder(x, top, 3.6, 6, '#fff3b0', '#ffd84f')
  c.cone(x, top - 6, 4.6, 7, '#e5483e')
  c.poly([[x + 3, top - 3], [x + 46, top - 14], [x + 46, top + 6]], '#fff3b0', ' opacity="0.18"')
  c.rect(x - 1.6, y - 6.5, 3.2, 5, '#5c3a19')
})

/**
 * A waterfall down a cliff face of `h` px (what the river drops) and `w` px wide, standing on the ground point of the tile at
 * its foot, in front of the cliff, with mist where it lands.
 */
sprite('fall', (c, x, y, o) => {
  const w: number = o.w ?? 8
  const h: number = o.h ?? 24
  const base = y - DP / 2
  const top = base - h
  c.rect(x - w / 2, top, w, h, '#e9f9ff', ' opacity="0.92"')
  c.rect(x - w / 2, top, w * 0.28, h, '#ffffff', ' opacity="0.7"')
  c.rect(x + w * 0.2, top, w * 0.3, h, '#8fd8f2', ' opacity="0.55"')
  const streaks = Math.max(1, Math.floor(w / 6))
  for (let k = 0; k < streaks; k++) c.line(x - w / 2 + ((k + 0.5) * w) / streaks, top, x - w / 2 + ((k + 0.5) * w) / streaks, base, '#ffffff', 0.9, ' opacity="0.8"')
  c.ell(x, top, w / 2 + 1, 1.8, '#ffffff', ' opacity="0.9"')
  c.ell(x, base + 1, w * 0.7 + 3, 3, '#ffffff', ' opacity="0.55"')
  c.ell(x, base + 1, w * 0.4 + 1.5, 1.6, '#ffffff', ' opacity="0.8"')
})

sprite('hut', (c, x, y) => {
  c.shadow(x + 4, y + 1, 11, 4)
  c.box(x, y - 8, 8, 8, ['#e3bb7f', '#c4955a', '#a67a45'], 5)
  for (let k = 0; k < 3; k++) c.rect(x - 8, y - 2 + k * 2.6, 16, 0.6, '#a67a45')
  c.rect(x - 2, y + 0.5, 4, 5.5, '#6b4423')
  c.roof(x, y - 8, 10.5, 12, '#d9b25c', '#b8913f', 6.5)
  for (let k = 0; k < 5; k++) c.line(x, y - 20, x - 10.5 + k * 5.25, y - 1.5, '#b8913f', 0.6)
})
