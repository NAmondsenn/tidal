import { describe, expect, it } from 'vitest'
import { Canvas, D, DP, K, S, T, drawSprite, escapeText, grey, mix, rng, seeded, shade, sprite } from './svg'
import { KINDS, WATER, builtAt, decor, drawIsland, drawTile, type IslandDesign } from './terrain'
import { buildList, piecesOf, stagesAt, stepsTotal } from './build'

// Stub sprites stand in for the real ones (later tasks register those). 'test-mark' draws one rect in a known colour and
// 'test-label' prints its option, so the tests can count what was drawn and where; the three tags say which extra was drawn.
for (const tag of ['front', 'back', 'sky']) sprite(`test-${tag}`, (c, x, y) => c.text(x, y, tag))
sprite('test-mark', (c, x, y) => c.rect(x, y, 1, 1, '#ff0000'))
sprite('test-label', (c, x, y, o) => {
  c.rect(x, y, 2, 2, '#00ff00')
  c.text(x, y, String(o.label ?? ''), { size: 5 })
})

// 5x5: a water rim, a corner left empty ('.'), and cliffs: row 2 is higher than row 3.
const design: IslandDesign = {
  id: 'test',
  name: 'Test',
  seed: 7,
  kinds: ['.wwww', 'wsggw', 'wgkgw', 'wsggw', 'wwwww'],
  heights: ['22222', '23332', '24442', '22222', '22222'],
  objects: [
    ['test-mark', 1, 1],
    ['test-mark', 2, 2],
    ['test-mark', 3, 3],
    ['test-label', 2, 1, { label: 'a<b>&' }],
    ['test-mark', 0, 1],
    ['test-mark', 4, 1],
    ['test-mark', 0, 3],
    ['test-mark', 4, 3],
  ],
  seaFront: [['test-front', 2, 6]],
  seaBack: [['test-back', 2, -2]],
  sky: [['test-sky', 3, -1]],
}

const draw = (opts: Parameters<typeof drawIsland>[4] = {}, d = design) => {
  const c = new Canvas()
  drawIsland(c, d, 200, 150, opts)
  return c.markup()
}
const count = (s: string, sub: string) => s.split(sub).length - 1
// Every land tile paints one top rect of this size (water tiles too); nothing else is this size.
const TILE_TOP = `width="${(S + 0.5).toFixed(1)}" height="${(DP + 0.5).toFixed(1)}"`
const tiles = (s: string) => count(s, TILE_TOP)
const marks = (s: string) => count(s, 'fill="#ff0000"')

describe('constants and colour helpers', () => {
  it('keeps the original drawing constants', () => {
    expect([T, S, K, DP, D]).toEqual([9, 18, 0.62, 18 * 0.62, 8])
  })
  it('mixes, shades and greys', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(shade('#ffffff', -0.5)).toBe('#808080')
    expect(shade('#336699', 0)).toBe('#336699')
    expect(shade('#000000', 1)).toBe('#ffffff')
    expect(grey('#000000')).toBe('#1f3a55')
    expect(grey('#ffffff')).toBe('#7a8ca0')
  })
  it('knows every terrain kind and water kind', () => {
    expect(Object.keys(KINDS)).toHaveLength(18)
    expect(Object.keys(WATER)).toHaveLength(5)
  })
})

describe('randomness', () => {
  it('is the same for the same seed and spread over 0..1', () => {
    const a = seeded(5)
    const b = seeded(5)
    const xs = Array.from({ length: 50 }, () => a.random())
    expect(xs.every((v) => v === b.random() && v >= 0 && v < 1)).toBe(true)
    expect(new Set(xs).size).toBe(50)
    expect(seeded(6).random()).not.toBe(seeded(5).random())
  })
  it('gives uniform and choice in range', () => {
    const r = seeded(1)
    for (let k = 0; k < 100; k++) {
      const u = r.uniform(-5, 5)
      expect(u >= -5 && u < 5).toBe(true)
      expect(['a', 'b', 'c']).toContain(r.choice(['a', 'b', 'c']))
    }
  })
  it('rng depends on x, y and the salt', () => {
    expect(rng(3, 4).random()).toBe(rng(3, 4).random())
    expect(rng(3, 4).random()).not.toBe(rng(4, 3).random())
    expect(rng(3, 4, 1).random()).not.toBe(rng(3, 4).random())
  })
})

describe('the canvas', () => {
  it('writes numbers close to the way the Python kit did (toFixed rounds exact ties differently, by at most 0.1px)', () => {
    const c = new Canvas()
    c.rect(1.25, 2, 3, 4, '#abcdef')
    c.circ(5, 6, 2, '#112233', ' opacity="0.5"')
    c.line(0, 0, 1, 1, '#000000', 2)
    c.svgOpen(100, 50)
    const m = c.markup()
    expect(m).toContain('<rect x="1.3" y="2.0" width="3.0" height="4.0" fill="#abcdef"/>')
    expect(m).toContain('<ellipse cx="5.0" cy="6.0" rx="2.0" ry="2.0" fill="#112233" opacity="0.5"/>')
    expect(m).toContain('stroke-width="2"')
    expect(m).toContain('viewBox="0 0 100 50"')
  })
  it('draws paths with a stroke and the composite shapes', () => {
    const c = new Canvas()
    c.path('M0 0 L1 1', { stroke: '#123456', sw: 3 })
    c.path('M0 0 L1 1', '#654321')
    c.box(10, 10, 5, 6, ['#111111', '#222222', '#333333'])
    c.roof(10, 10, 5, 8, '#111111', '#222222')
    c.cylinder(10, 10, 3, 9, '#111111', '#222222')
    c.cone(10, 10, 3, 9, '#444444')
    c.dome(10, 10, 3, 5, '#444444')
    c.glow(10, 10, 4, '#ffee00')
    c.leaf(10, 10, 30, 8, 2, '#00aa00')
    c.shadow(1, 2, 3)
    const m = c.markup()
    expect(m).toContain('stroke="#123456" stroke-width="3"')
    expect(m).toContain('fill="#654321"')
    expect(count(m, '<polygon')).toBe(3)
    expect(m).not.toContain('NaN')
    expect(m).not.toContain('undefined')
  })
  it('escapes text', () => {
    expect(escapeText(`<b>&"'`)).toBe('&lt;b&gt;&amp;&quot;&#39;')
    const c = new Canvas()
    c.text(1, 2, `<script>alert('x')</script> & "y"`)
    const m = c.markup()
    expect(m).not.toContain('<script')
    expect(m).toContain('&lt;script&gt;')
    expect(m).toContain('&amp;')
    expect(count(m, '<text')).toBe(1)
  })
  it('keeps two canvases apart', () => {
    const a = new Canvas()
    const b = new Canvas()
    a.filter = grey
    a.rect(0, 0, 1, 1, '#ff0000')
    b.rect(0, 0, 1, 1, '#ff0000')
    expect(a.markup()).not.toBe(b.markup())
    expect(b.markup()).toContain('#ff0000')
  })
})

describe('sprites', () => {
  it('draws a registered sprite and passes its options', () => {
    const c = new Canvas()
    drawSprite(c, 'test-label', 4, 5, { label: 'hi' })
    expect(c.markup()).toContain('>hi</text>')
  })
  it('skips an unknown name rather than throwing (the registry test is the guard)', () => {
    const c = new Canvas()
    expect(() => drawSprite(c, 'nope', 0, 0)).not.toThrow()
    expect(c.markup()).toBe('')
  })
})

describe('terrain tiles and decor', () => {
  it('draws a tile and its cliff face against lower ground', () => {
    const c = new Canvas()
    const land = new Map<string, [string, number]>([['0,0', ['g', 4]]])
    drawTile(c, 0, 0, 0, 0, 'g', 4, land)
    expect(tiles(c.markup())).toBe(1)
    expect(c.markup()).toContain('fill="#9b6a3f"') // the grass cliff face
  })
  it('scatters decor only from its random stream, the same way each time', () => {
    const run = () => {
      const c = new Canvas()
      const r = seeded(3)
      for (const k of Object.keys(KINDS).concat(Object.keys(WATER))) decor(c, k, 10, 10, r)
      return c.markup()
    }
    const a = run()
    expect(a.length).toBeGreaterThan(200)
    expect(a === run()).toBe(true)
  })
})

describe('drawIsland', () => {
  it('is the same markup for the same input, and independent of other drawings', () => {
    const a = draw({ scale: 0.8, progress: 0.5 })
    const other = new Canvas()
    drawIsland(other, design, 50, 50, { locked: true })
    const b = draw({ scale: 0.8, progress: 0.5 })
    expect(a.length).toBe(b.length)
    expect(a === b).toBe(true)
  })
  it('returns where it drew', () => {
    const c = new Canvas()
    const p = drawIsland(c, design, 200, 150, { scale: 0.5 })
    expect(p).toEqual({ ox: 200 - (5 * S) / 2, oy: 150 - (5 * DP) / 2, n: 5, scale: 0.5, cx: 200, cy: 150 })
  })
  it('draws every land tile at full size, skipping "."', () => {
    expect(tiles(draw())).toBe(24)
    expect(tiles(draw({ progress: 1 }))).toBe(24)
  })
  it('starts as a 3x3 floe and is whole by 20%', () => {
    expect(tiles(draw({ progress: 0 }))).toBe(9)
    expect(tiles(draw({ progress: 0.2 }))).toBe(24)
    expect(tiles(draw({ progress: 0.9 }))).toBe(24)
    // in between the floe grows: 3 + 2 * (0.1 / 0.2) = 4 across, 4x4 minus the empty corner is outside it (start 0 or 1)
    const mid = tiles(draw({ progress: 0.1 }))
    expect(mid).toBeGreaterThan(9)
    expect(mid).toBeLessThan(24)
  })
  it('lets the heights rise from 10% to 40%', () => {
    // the cliff faces are taller the more it has risen: the markup grows with progress, then stops at 40%
    const len = (p: number) => draw({ progress: p }).length
    expect(len(0.1)).toBeLessThan(len(0.4))
    expect(draw({ progress: 0.4 }).includes('fill="#9b6a3f"')).toBe(true)
    const a = draw({ progress: 0.4, locked: false })
    const b = draw({ progress: 0.4 })
    expect(a === b).toBe(true)
  })
  it('adds one piece an upgrade, in the order of its build list', () => {
    // the 8 objects (7 marks and 1 label) and the three sea and sky things are 11 steps of one stage each
    const total = stepsTotal(design)
    expect(total).toBe(11)
    const pieces = piecesOf(design)
    expect(marks(draw({ progress: 0 }))).toBe(0)
    for (let u = 0; u <= total; u++) {
      const { start, size } = builtAt(5, u / total)
      const standing = [...stagesAt(design, u).keys()].map((k) => pieces[k].spec)
      const onLand = standing.filter((o) => o[0] === 'test-mark' && o[1] >= start && o[1] < start + size && o[2] >= start && o[2] < start + size)
      expect(marks(draw({ progress: u / total })), `upgrade ${u}`).toBe(onLand.length)
    }
    const full = draw({ progress: 1 })
    expect(marks(full)).toBe(7)
    expect(count(full, '<text')).toBe(4) // the label plus the three sea and sky things
    expect(marks(draw())).toBe(7)
  })
  it('wraps the pieces of the fresh steps for the drop-in, each with a glow under it, and moves nothing', () => {
    const total = stepsTotal(design)
    const m = draw({ progress: 1, fresh: 8 })
    // steps 8, 9 and 10 each brought one piece: three groups, delayed d0, d1 and d2
    expect([...stagesAt(design, total).values()].filter((s) => s.lastStep >= 8)).toHaveLength(3)
    expect(count(m, '<g class="piece-new piece-d')).toBe(3)
    for (const d of [0, 1, 2]) expect(count(m, `<g class="piece-new piece-d${d}">`)).toBe(1)
    // each halo comes just before its piece's group, with the same delay, so the glow sits under the piece (none in the sky)
    const inner = (d: number) => m.split(`<g class="piece-new piece-d${d}">`)[1].split('</g>')[0]
    const sky = [0, 1, 2].filter((d) => inner(d).includes('>sky<'))
    expect(count(m, '<ellipse class="piece-halo')).toBe(3 - sky.length)
    for (const d of [0, 1, 2].filter((d) => !sky.includes(d))) expect(m).toMatch(new RegExp(`<ellipse class="piece-halo piece-d${d}"[^>]*/><g class="piece-new piece-d${d}">`))
    // the drop-in only wraps: take away the groups and the halos and the drawing is the plain one
    const bare = (s: string) => s.replace(/<ellipse class="piece-halo[^>]*\/>/g, '').replace(/<\/?g[^>]*>/g, '')
    const plain = draw({ progress: 1 })
    expect(bare(m).length).toBe(bare(plain).length)
    expect(bare(m) === bare(plain)).toBe(true)
    expect(count(m, '</g>') - count(plain, '</g>')).toBe(3)
    expect(m).not.toContain('style')
  })
  it('gives the delays in the order the steps came, capped at the twelfth', () => {
    // 14 labelled pieces, so each group says which piece it holds
    const d: IslandDesign = {
      ...design,
      id: 'many',
      objects: Array.from({ length: 14 }, (_, k) => ['test-label', 1 + (k % 3), 1 + Math.trunc(k / 5), { label: `p${k}` }] as const),
      seaFront: [],
      seaBack: [],
      sky: [],
    }
    expect(stepsTotal(d)).toBe(14)
    const labelOf = (step: number) => String(piecesOf(d)[buildList(d)[step].piece].spec[3]?.label)
    const groups = (m: string) => [...m.matchAll(/<g class="piece-new piece-d(\d+)">.*?>(p\d+)<\/text>/g)].map((x) => [Number(x[1]), x[2]] as const)
    const all = groups(draw({ progress: 1, fresh: 0 }, d))
    expect(all).toHaveLength(14)
    for (let k = 0; k < 11; k++) expect(all.filter(([dd]) => dd === k).map(([, l]) => l), `d${k}`).toEqual([labelOf(k)])
    expect(all.filter(([dd]) => dd === 11).map(([, l]) => l).sort()).toEqual([labelOf(11), labelOf(12), labelOf(13)].sort())
    expect(all.some(([dd]) => dd > 11)).toBe(false)
    // part way: only the steps from `fresh` up to the upgrades drawn are new, counted from d0 again
    const part = groups(draw({ progress: 10 / 14, fresh: 7 }, d))
    expect(part.map(([dd]) => dd).sort()).toEqual([0, 1, 2])
    expect(part.find(([dd]) => dd === 0)?.[1]).toBe(labelOf(7))
    expect(part.find(([dd]) => dd === 2)?.[1]).toBe(labelOf(9))
  })
  it('lets a piece already standing grow in place (piece-grown) rather than drop in again', () => {
    // a two-stage labelled piece: its first stage before `fresh`, its second after
    const d: IslandDesign = { ...design, id: 'grown', objects: [...design.objects, ['test-label', 3, 2, { label: 'tall', stages: 2 }]] }
    const tall = piecesOf(d).findIndex((p) => p.spec[3]?.label === 'tall')
    const steps = buildList(d).flatMap((s, k) => (s.piece === tall ? [k] : []))
    expect(steps).toHaveLength(2)
    const groups = (m: string) => [...m.matchAll(/<g class="(piece-new|piece-grown) piece-d\d+">.*?>(\w+)<\/text>/g)].map((x) => [x[1], x[2]] as const)
    const total = stepsTotal(d)
    // fresh from its second stage: it was standing, so it grows; the steps after it bring new pieces
    const later = groups(draw({ progress: 1, fresh: steps[1] }, d))
    expect(later.filter(([, l]) => l === 'tall')).toEqual([['piece-grown', 'tall']])
    expect(later.filter(([cls]) => cls === 'piece-grown')).toHaveLength(1)
    // fresh from its first stage: it was not there before, so both stages are one drop-in
    const both = groups(draw({ progress: 1, fresh: steps[0] }, d))
    expect(both.filter(([, l]) => l === 'tall')).toEqual([['piece-new', 'tall']])
    expect(both.some(([cls]) => cls === 'piece-grown')).toBe(false)
    // the grown piece has its glow too
    const m = draw({ progress: 1, fresh: steps[1] }, d)
    expect(m).toMatch(/<ellipse class="piece-halo (piece-d\d+)"[^>]*\/><g class="piece-grown \1">/)
    expect(total).toBe(stepsTotal(design) + 2)
  })
  it('puts no glow under a sky piece; the sea pieces keep theirs', () => {
    const m = draw({ progress: 1, fresh: 0 })
    const groups = count(m, '<g class="piece-new')
    expect(groups).toBe(stepsTotal(design))
    expect(count(m, '<ellipse class="piece-halo')).toBe(groups - 1)
    // the sky thing's group follows no halo; the sea at the front and back are each just after one
    expect(m).toMatch(/<g class="piece-new piece-d\d+"><text[^>]*>sky</)
    expect(m).not.toMatch(/<ellipse class="piece-halo[^>]*\/><g class="piece-new piece-d\d+"><text[^>]*>sky</)
    expect(m).toMatch(/<ellipse class="piece-halo[^>]*\/><g class="piece-new piece-d\d+"><text[^>]*>front</)
    expect(m).toMatch(/<ellipse class="piece-halo[^>]*\/><g class="piece-new piece-d\d+"><text[^>]*>back</)
  })
  it('has no drop-in without `fresh`, with `fresh` at or past the upgrades drawn, or for an island drawn whole', () => {
    const total = stepsTotal(design)
    for (const opts of [{ progress: 1 }, { progress: 1, fresh: total }, { progress: 1, fresh: total + 5 }, { progress: 0.5, fresh: Math.round(total / 2) }, { fresh: 0 }]) {
      const m = draw(opts)
      expect(m, JSON.stringify(opts)).not.toContain('piece-new')
      expect(m, JSON.stringify(opts)).not.toContain('piece-halo')
    }
    expect(count(draw({ progress: 0.5, fresh: 0 }), '<g class="piece-new')).toBeGreaterThan(0)
  })
  it('draws a piece only once its tile is built, even when its step has come', () => {
    // 14 marks on the far corner: none is ready at the first two upgrades (the floe is four tiles wide), so all go up later,
    // and the first steps' marks wait for their tile
    const d: IslandDesign = { ...design, id: 'corner', objects: Array.from({ length: 14 }, () => ['test-mark', 4, 4] as const), seaFront: [], seaBack: [], sky: [] }
    expect(buildList(d)).toHaveLength(14)
    expect(builtAt(5, 1 / 14).size).toBe(4)
    expect(marks(draw({ progress: 1 / 14 }, d))).toBe(0)
    expect(marks(draw({ progress: 3 / 14 }, d))).toBe(3)
    expect(marks(draw({ progress: 1 }, d))).toBe(14)
  })
  it('brings each sea and sky thing in at its own step', () => {
    const extras = (s: string) => ['>front<', '>back<', '>sky<'].map((t) => count(s, t))
    const total = stepsTotal(design)
    const pieces = piecesOf(design)
    const tag = { seaFront: 0, seaBack: 1, sky: 2, land: -1 }
    expect(extras(draw({ progress: 0 }))).toEqual([0, 0, 0])
    const seen = [0, 0, 0]
    buildList(design).forEach((s, k) => {
      const t = tag[pieces[s.piece].layer]
      if (t >= 0) seen[t] = 1
      expect(extras(draw({ progress: (k + 1) / total })), `step ${k + 1}`).toEqual(seen)
    })
    expect(extras(draw({ progress: 1 }))).toEqual([1, 1, 1])
    expect(extras(draw())).toEqual([1, 1, 1])
  })
  it('keeps the ground detail the same as pieces go up: only the specks of the new piece\'s tile go', () => {
    const els = (m: string) => m.split('/>')
    const total = stepsTotal(design)
    // from 40% the floe is whole and the heights have risen, so only the pieces change
    for (let u = Math.ceil(total * 0.4); u < total; u++) {
      const seen = new Map<string, number>()
      for (const e of els(draw({ progress: (u + 1) / total }))) seen.set(e, (seen.get(e) ?? 0) + 1)
      let missing = 0
      for (const e of els(draw({ progress: u / total }))) {
        const n = seen.get(e) ?? 0
        if (n === 0) missing++
        else seen.set(e, n - 1)
      }
      expect(missing, `upgrade ${u} to ${u + 1}`).toBeLessThanOrEqual(6)
    }
  })
  it('shifts and orders objects with dx, dy and z, and keeps those out of the sprite options', () => {
    const d: IslandDesign = {
      ...design,
      seaFront: [],
      seaBack: [],
      sky: [],
      objects: [
        ['test-label', 2, 2, { label: 'plain' }],
        ['test-label', 2, 2, { label: 'moved', dx: 10, dy: -4, z: 1 }],
      ],
    }
    const m = draw({}, d)
    const x = (label: string) => {
      const mt = m.match(new RegExp(`<text x="([-0-9.]+)" y="([-0-9.]+)"[^>]*>${label}<`))
      return mt ? [Number(mt[1]), Number(mt[2])] : [NaN, NaN]
    }
    const [px, py] = x('plain')
    const [mx, my] = x('moved')
    expect(mx - px).toBeCloseTo(10, 5)
    expect(my - py).toBeCloseTo(-4, 5)
    expect(m).not.toContain('dx=')
  })
  it('draws feature layers over the island from the start, where their tile is built (a floating one anywhere)', () => {
    const base = draw()
    const extras = [[['test-mark', 2, 3]], [['test-mark', 3, 2], ['test-mark', 1, 3]]] as const
    const withExtras = draw({ extras })
    expect(marks(withExtras)).toBe(marks(base) + 3)
    // the three stand on the 3x3 floe, so they show at 0 already
    expect(marks(draw({ progress: 0, extras }))).toBe(3)
    expect(marks(draw({ progress: 0.5, extras }))).toBe(marks(draw({ progress: 0.5 })) + 3)
    expect(marks(draw({ progress: 1, extras }))).toBe(marks(base) + 3)
    // one on the far corner waits for its tile; floating, it shows at once
    expect(marks(draw({ progress: 0, extras: [[['test-mark', 4, 4]]] }))).toBe(0)
    expect(marks(draw({ progress: 0, extras: [[['test-mark', 4, 4, { air: true }]]] }))).toBe(1)
    expect(marks(draw({ progress: 1, extras: [[['test-mark', 4, 4]]] }))).toBe(marks(base) + 1)
  })
  it('lets a feature sprite float: only a sprite that takes its tile hides the ground detail there', () => {
    const tilesOf = (kind: string) => Array.from({ length: 5 }, (_, j) => Array.from({ length: 5 }, (_, i) => [i, j] as const)).flat().filter(([i, j]) => design.kinds[j][i] === kind)
    const onGround = tilesOf('g').concat(tilesOf('s')).filter(([i, j]) => !design.objects.some((o) => o[1] === i && o[2] === j))
    const spec = (air: boolean) => [onGround.map(([i, j]) => ['test-mark', i, j, air ? { air: true } : {}] as const)]
    // seed 4: the random stream gives those free tiles some detail (with the design's own seed 7 they happen to have none)
    const d: IslandDesign = { ...design, seed: 4 }
    const base = draw({ extras: [[]] }, d)
    const taking = draw({ extras: spec(false) }, d)
    const floating = draw({ extras: spec(true) }, d)
    // same marks either way, and the floating ones leave the grass and sand detail alone
    expect(marks(floating)).toBe(marks(taking))
    expect(marks(floating)).toBe(marks(base) + onGround.length)
    expect(floating.length).toBeGreaterThan(taking.length)
    expect(floating.length).toBeGreaterThan(base.length)
    expect(floating).not.toContain('air=')
    expect(floating).not.toContain('over=')
  })
  it('keeps the ground detail of every other tile the same whatever a feature stands on', () => {
    const els = (m: string) => m.split('/>')
    const base = els(draw())
    const seen = new Map<string, number>()
    for (const e of els(draw({ extras: [[['test-mark', 1, 2], ['test-mark', 3, 2]]] }))) seen.set(e, (seen.get(e) ?? 0) + 1)
    let missing = 0
    for (const e of base) {
      const n = seen.get(e) ?? 0
      if (n === 0) missing++
      else seen.set(e, n - 1)
    }
    // only the specks of the two tiles the marks stand on go; had the random stream moved on, most of the island would differ
    expect(missing).toBeLessThanOrEqual(10)
    expect(base.length).toBeGreaterThan(60)
  })
  it('lets a feature sprite stand in for the design one of the same name on the same tile', () => {
    const base = marks(draw())
    expect(marks(draw({ extras: [[['test-mark', 2, 2, { over: true }]]] }))).toBe(base)
    expect(marks(draw({ extras: [[['test-mark', 2, 3, { over: true }]]] }))).toBe(base + 1)
    // another name on that tile stands in for nothing
    const other = draw({ extras: [[['test-label', 2, 2, { over: true }]]] })
    expect(marks(other)).toBe(base)
    expect(count(other, 'fill="#00ff00"')).toBe(2)
    expect(draw({ extras: [[['test-mark', 2, 2, { over: true }]]] })).not.toContain('over=')
  })
  it('wraps the island in a scaled group', () => {
    const m = draw({ scale: 0.62 })
    expect(m.startsWith('<g transform="translate(200.0 150.0) scale(0.62) translate(-200.0 -150.0)"')).toBe(true)
    expect(m.endsWith('</g>')).toBe(true)
  })
  it('greys every colour when locked', () => {
    const open = draw()
    const locked = draw({ locked: true })
    expect(open).toContain('#ff0000')
    expect(open).toContain('#4fc3ec')
    expect(locked).not.toContain('#ff0000')
    expect(locked).not.toContain('#00ff00')
    expect(locked).not.toContain('#4fc3ec')
    expect(locked).toContain('opacity="0.92"')
    expect(open).not.toContain('opacity="0.92"')
    // Every colour is on the grey ramp from #1f3a55 to #7a8ca0, except the black of the soft shadows
    const hexes = [...locked.matchAll(/#([0-9a-f]{6})/g)].map((m) => m[1]).filter((h) => h !== '000000')
    expect(hexes.length).toBeGreaterThan(50)
    const bad = hexes.filter((h) => {
      const r = parseInt(h.slice(0, 2), 16)
      const g = parseInt(h.slice(2, 4), 16)
      const b = parseInt(h.slice(4, 6), 16)
      return r < 0x1f || r > 0x7a || g < 0x3a || g > 0x8c || b < 0x55 || b > 0xa0
    })
    expect(bad).toEqual([])
  })
  it('puts the filter back even when a sprite throws', () => {
    sprite('test-boom', () => {
      throw new Error('boom')
    })
    const c = new Canvas()
    const d: IslandDesign = { ...design, objects: [['test-boom', 2, 2]] }
    expect(() => drawIsland(c, d, 200, 150, { locked: true })).toThrow(/boom/)
    expect(c.filter).toBeNull()
    c.filter = grey
    expect(() => drawIsland(c, d, 200, 150)).toThrow(/boom/)
    expect(c.filter).toBe(grey)
  })
  it('does not leave the grey filter on after a locked island', () => {
    const c = new Canvas()
    drawIsland(c, design, 0, 0, { locked: true })
    expect(c.filter).toBeNull()
    c.rect(0, 0, 1, 1, '#ff0000')
    expect(c.markup().endsWith('fill="#ff0000"/>')).toBe(true)
  })
  it('escapes text from objects and never writes style', () => {
    for (const opts of [{}, { locked: true }, { progress: 0 }, { progress: 0.5 }, { progress: 1 }]) {
      const m = draw(opts)
      expect(m).not.toContain('style=')
      expect(m).not.toContain('<style')
      expect(m).not.toContain('NaN')
      expect(m).not.toContain('undefined')
    }
    const m = draw()
    expect(m).toContain('a&lt;b&gt;&amp;')
    expect(m).not.toContain('a<b>')
  })
})
