/**
 * A piece part-way through its stages (build.ts says how many it has and how it grows). A natural thing (a tree, a bush) is
 * drawn smaller, scaled about its foot. A building rises inside a wooden scaffold: the part of it below the reveal line shows
 * (a clip path cuts off the rest), with a thin pole either side and a plank across at the line. At its last stage a piece is
 * exactly the sprite as it is drawn everywhere else.
 */
import { GROWTH, type Growth } from './build'
import { drawSprite, f1, type Canvas, type SpriteOpts } from './svg'

/** How big a growing thing is drawn at each stage before its last, by its number of stages. */
const GROW: Readonly<Record<number, readonly number[]>> = { 2: [0.55], 3: [0.45, 0.72] }
/** How much of a building's height shows at each stage before its last, by its number of stages. */
const REVEAL: Readonly<Record<number, readonly number[]>> = { 2: [0.5], 3: [0.4, 0.75] }
const POLE = '#8a6236'
const PLANK = '#c99a62'
/**
 * How far either side of a building its poles stand when its options give no half-width `w` and its GROWTH entry no `half`
 * (the wider buildings', so the poles do not cut across them).
 */
const HALF_WIDTH = 14

/**
 * Draws sprite `name` on the ground point (x, y) at `stage` of `stages` (counted from 1), growing or being built as `how` says.
 * `height` is a building's height above its ground point, in px, for its reveal line and its scaffold.
 */
export function drawStaged(
  c: Canvas,
  name: string,
  x: number,
  y: number,
  opts: SpriteOpts,
  stage: number,
  stages: number,
  how: Growth,
  height: number,
): void {
  // A stage out of range is kept to 1..stages: below the first it is the first, past the last it is the whole sprite.
  const at = Math.max(1, Math.min(stages, Math.trunc(stage) || 1)) - 1
  const scale = (how === 'grow' ? GROW : REVEAL)[stages]?.[at]
  if (scale === undefined) {
    drawSprite(c, name, x, y, opts)
    return
  }
  if (how === 'grow') {
    c.emit(`<g transform="translate(${f1(x)} ${f1(y)}) scale(${scale}) translate(${f1(-x)} ${f1(-y)})" class="grow">`)
    drawSprite(c, name, x, y, opts)
    c.emit('</g>')
    return
  }
  // The clip keeps everything below the reveal line, with room to the sides and below for a wide or overhanging sprite.
  const top = y - height * scale
  const id = c.uid('tp')
  c.emit(`<clipPath id="${id}"><rect x="${f1(x - 80)}" y="${f1(top)}" width="160" height="${f1(y - top + 80)}"/></clipPath>`)
  c.emit(`<g clip-path="url(#${id})">`)
  drawSprite(c, name, x, y, opts)
  c.emit('</g>')
  const w = Number(opts.w) > 0 ? Number(opts.w) : (GROWTH[name]?.half ?? HALF_WIDTH)
  c.emit('<g class="scaffold">')
  for (const px of [x - w, x + w]) c.line(px, y + 3, px, top - 3, POLE, 1.2)
  c.rect(x - w - 1.5, top - 0.8, 2 * w + 3, 1.6, PLANK)
  if (y - top > 14) c.rect(x - w - 1, (y + top) / 2 - 0.6, 2 * w + 2, 1.2, PLANK)
  c.emit('</g>')
}
