import { describe, expect, it } from 'vitest'
import './sprites'
import { GROWTH } from './build'
import { drawStaged } from './growth'
import { Canvas, drawSprite, f1, grey } from './svg'

const X = 120
const Y = 90
const plain = (name: string, opts = {}) => {
  const c = new Canvas()
  drawSprite(c, name, X, Y, opts)
  return c.markup()
}
const staged = (name: string, stage: number, stages: number, how: 'grow' | 'build', height = 28, opts = {}) => {
  const c = new Canvas()
  drawStaged(c, name, X, Y, opts, stage, stages, how, height)
  return c.markup()
}
const clipId = (m: string) => m.match(/<clipPath id="([^"]+)"/)?.[1]
/** The top of the clip's rect: where the reveal line is. */
const clipTop = (m: string) => Number(m.match(/<clipPath id="[^"]+"><rect x="[-0-9.]+" y="([-0-9.]+)"/)?.[1])

describe('a piece that grows', () => {
  it('is drawn smaller about its ground point until its last stage', () => {
    const m = staged('bush', 1, 2, 'grow')
    expect(m.startsWith('<g transform=')).toBe(true)
    expect(m).toContain(`translate(${f1(X)} ${f1(Y)}) scale(0.55) translate(${f1(-X)} ${f1(-Y)})`)
    expect(m).toContain(plain('bush'))
    expect(m.endsWith('</g>')).toBe(true)
  })
  it('takes three steps in three stages', () => {
    expect(staged('pine', 1, 3, 'grow')).toContain('scale(0.45)')
    expect(staged('pine', 2, 3, 'grow')).toContain('scale(0.72)')
  })
  it('is exactly the sprite at its last stage', () => {
    expect(staged('bush', 2, 2, 'grow')).toBe(plain('bush'))
    expect(staged('pine', 3, 3, 'grow')).toBe(plain('pine'))
  })
})

describe('a piece that is built', () => {
  it('rises inside a scaffold: the part below the reveal line, cut by a clip, with poles and a plank', () => {
    for (const [stage, f] of [[1, 0.4], [2, 0.75]] as const) {
      const m = staged('cabin', stage, 3, 'build', 28)
      const id = clipId(m)
      expect(id).toBeTruthy()
      expect(m).toContain(`clip-path="url(#${id})"`)
      expect(clipTop(m)).toBeCloseTo(Y - 28 * f, 1)
      expect(m).toContain('<g class="scaffold">')
      expect(m).toContain('#8a6236')
      expect(m).toContain('#c99a62')
      expect(m).toContain(plain('cabin'))
    }
  })
  it('stands its poles either side: at the half-width given, else 14 px out (a wide building\'s own)', () => {
    const poles = (m: string) =>
      [...m.matchAll(/<line x1="([-0-9.]+)"[^>]*stroke="#8a6236"/g)].map((p) => Number(p[1]))
    const wide = poles(staged('cabin', 1, 3, 'build', 28))
    expect(Math.min(...wide)).toBeCloseTo(X - 14, 1)
    expect(Math.max(...wide)).toBeCloseTo(X + 14, 1)
    const narrow = poles(staged('cabin', 1, 3, 'build', 28, { w: 9 }))
    expect(Math.min(...narrow)).toBeCloseTo(X - 9, 1)
    expect(Math.max(...narrow)).toBeCloseTo(X + 9, 1)
    const castle = poles(staged('castle', 1, 3, 'build', 74))
    expect(GROWTH.castle.half).toBe(20)
    expect(Math.min(...castle)).toBeCloseTo(X - GROWTH.castle.half!, 1)
    expect(wide.length).toBeGreaterThanOrEqual(2)
    expect(wide.length).toBeLessThanOrEqual(3)
  })
  it('is the plain sprite at its last stage, with no clip and no scaffold', () => {
    const m = staged('cabin', 3, 3, 'build', 28)
    expect(m).toBe(plain('cabin'))
    expect(m).not.toContain('clipPath')
    expect(m).not.toContain('scaffold')
  })
  it('halves a two-stage building', () => {
    expect(clipTop(staged('tent', 1, 2, 'build', 18))).toBeCloseTo(Y - 9, 1)
    expect(staged('tent', 2, 2, 'build', 18)).toBe(plain('tent'))
  })
  it('gives every clip its own id', () => {
    const a = clipId(staged('cabin', 1, 3, 'build'))
    const b = clipId(staged('cabin', 1, 3, 'build'))
    expect(a).not.toBe(b)
    const c = new Canvas()
    expect(c.uid('tp')).not.toBe(c.uid('tp'))
    expect(c.uid('tp3')).toMatch(/^tp3-\d+$/)
  })
  it('greys the scaffold on a locked island', () => {
    const c = new Canvas()
    c.filter = grey
    drawStaged(c, 'cabin', X, Y, {}, 1, 3, 'build', 28)
    expect(c.markup()).not.toContain('#8a6236')
    expect(c.markup()).not.toContain('#c99a62')
  })
})

describe('any stage', () => {
  it('is kept in range: below the first is the first, past the last is the whole sprite', () => {
    expect(staged('bush', 0, 2, 'grow')).toBe(staged('bush', 1, 2, 'grow'))
    expect(staged('bush', -3, 2, 'grow')).toBe(staged('bush', 1, 2, 'grow'))
    expect(staged('bush', 5, 2, 'grow')).toBe(plain('bush'))
    expect(staged('cabin', 4, 3, 'build')).toBe(plain('cabin'))
  })
  it('never writes style', () => {
    for (const how of ['grow', 'build'] as const) {
      for (let s = 1; s <= 3; s++) expect(staged('cabin', s, 3, how)).not.toMatch(/style[=>]/)
    }
  })
})
