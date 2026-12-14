/**
 * The two island pictures the pages show, as SVG markup built only from our own data (layout.py's hero_svg and strip_svg in the
 * island mockups): the island card's current island on the sea, built as far as its upgrades go, with its living feature; and the
 * journey strip, all ten islands in a row, the finished ones in colour, the current one at its progress, the rest locked in grey,
 * joined by bridges (built up to the current island, dotted after it). No style attributes or <style> (the page's CSP); sizes are
 * set by the page's stylesheet, so the <svg> has a viewBox and no width or height.
 *
 * Drawing is the costly part, so each picture has a key (`cardKey`, `stripKey`) that changes exactly when the drawing would: the
 * island, its upgrades (which set how far it is built) and the feature layers. The seconds of a running timer do not change it.
 */
import { ISLANDS, placeAt } from '../lib/journey'
import type { FeatureFigures, Journey } from '../lib/types'
import { DESIGNS } from './designs'
import { featureLayerFor } from './features'
import { Canvas, seeded } from './svg'
import { drawIsland } from './terrain'

const SEA = '#0f4a7e'
const GRAND = ISLANDS.length - 1

// The card's picture. Taller than the mockup's 440 by 300 so the tallest living features (the lighthouse about 135 px, the
// aurora about 120 px above the island's back edge) fit above it; the page crops the sides to fill its box.
const CARD_W = 440
const CARD_H = 340
const CARD_Y = 222
// The strip: the mockup's size and places.
const STRIP_W = 1116
const STRIP_H = 190
const STRIP_Y = 112

const progressOf = (journey: Journey) => journey.countedSecs + journey.boostSecs

/** How far the current island is built, 0 to 1: from the upgrades, the same working as the server's. */
const fractionOf = (journey: Journey) => placeAt(progressOf(journey)).fraction

function open(c: Canvas, w: number, h: number, extra = ''): void {
  c.emit(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"${extra} ` +
      'font-family="Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">',
  )
}

/** The sea and its little wave marks, the same every time for the same seed. */
function sea(c: Canvas, w: number, h: number, waves: number, seed: number): void {
  c.rect(0, 0, w, h, SEA)
  const r = seeded(seed)
  for (let k = 0; k < waves; k++) {
    const x = r.uniform(-10, w)
    const y = r.uniform(0, h)
    const ww = r.uniform(6, 12)
    c.emit(
      `<path d="M${x.toFixed(1)} ${y.toFixed(1)} q${(ww / 4).toFixed(1)} -2.4 ${(ww / 2).toFixed(1)} 0 t${(ww / 2).toFixed(1)} 0" ` +
        'stroke="#3f86c0" stroke-opacity="0.7" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
    )
  }
}

/** What the card draws, as a key: the island, its upgrades and its feature layer. */
export function cardKey(journey: Journey, figures: FeatureFigures): string {
  return `${journey.island}|${journey.upgrades}|${JSON.stringify(featureLayerFor(journey.island, figures, progressOf(journey)))}`
}

/** The island card's picture: the current island, built as far as its upgrades, with its living feature. */
export function islandCard(journey: Journey, figures: FeatureFigures): string {
  const c = new Canvas()
  open(c, CARD_W, CARD_H, ' preserveAspectRatio="xMidYMid slice"')
  sea(c, CARD_W, CARD_H, 44, 2)
  const i = journey.island
  drawIsland(c, DESIGNS[i], CARD_W / 2, CARD_Y, {
    scale: i === GRAND ? 0.84 : 1.05,
    progress: fractionOf(journey),
    extras: [featureLayerFor(i, figures, progressOf(journey))],
  })
  c.emit('</svg>')
  return c.markup()
}

/** What the strip draws, as a key: the island, its upgrades and the feature layers of the islands drawn in colour. */
export function stripKey(journey: Journey): string {
  const layers = ISLANDS.slice(0, journey.island + 1).map((_, k) => featureLayerFor(k, journey.features, progressOf(journey)))
  return `${journey.island}|${journey.upgrades}|${JSON.stringify(layers)}`
}

/** The journey strip: all ten islands in a row, finished in colour, the current one at its progress, the rest locked; the bridges between. */
export function journeyStrip(journey: Journey): string {
  const c = new Canvas()
  open(c, STRIP_W, STRIP_H)
  sea(c, STRIP_W, STRIP_H, 70, 4)
  const step = STRIP_W / ISLANDS.length
  const current = journey.island
  for (let k = 0; k < ISLANDS.length; k++) {
    const x = step * k + step / 2
    const locked = k > current
    drawIsland(c, DESIGNS[k], x, STRIP_Y, {
      scale: k === GRAND ? 0.29 : 0.36,
      locked,
      progress: k === current ? fractionOf(journey) : undefined,
      extras: locked ? [] : [featureLayerFor(k, journey.features, progressOf(journey))],
    })
    if (k < GRAND) {
      const built = k + 1 <= current
      c.line(x + step * 0.36, STRIP_Y + 6, x + step * 0.64, STRIP_Y + 6, built ? '#e8d3a8' : '#ffffff', 2, built ? '' : ' stroke-dasharray="1 6" opacity="0.35"')
    }
  }
  c.emit('</svg>')
  return c.markup()
}
