/**
 * The island pictures the pages show, as SVG markup built only from our own data (layout.py's hero_svg and strip_svg in the
 * island mockups): the island card's current island on the sea, built as far as its upgrades go, with its living feature; and the
 * journey strip, all ten islands in a row, the finished ones in colour, the current one at its progress, the rest locked in grey,
 * joined by bridges (built up to the current island, dotted after it); and the map, all ten islands one to a row in a climb from the
 * Sandbar at the bottom to the Grand Isle at the top (layout.py's map_svg). No style attributes or <style> (the page's CSP); sizes are
 * set by the page's stylesheet, so the <svg> has a viewBox and no width or height.
 *
 * Drawing is the costly part, so each picture has a key (`cardKey`, `stripKey`) that changes exactly when the drawing would: the
 * island, its upgrades (which set how far it is built), the feature layers and the card's drop-in. The seconds of a running timer
 * do not change it.
 */
import { ISLANDS, placeAt, unlockHours, upgradesText } from '../lib/journey'
import type { FeatureFigures, Journey } from '../lib/types'
import { DESIGNS } from './designs'
import { featureLayerFor } from './features'
import { Canvas, D, DP, S, seeded } from './svg'
import { builtAt, drawIsland } from './terrain'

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

/** What the card draws, as a key: the island, its upgrades, its feature layer and the drop-in's first fresh step. */
export function cardKey(journey: Journey, figures: FeatureFigures, fresh?: number): string {
  const layer = JSON.stringify(featureLayerFor(journey.island, figures, progressOf(journey)))
  return `${journey.island}|${journey.upgrades}|${layer}${fresh === undefined ? '' : `|${fresh}`}`
}

/**
 * One island on the sea at the card's size, built to `fraction` (1 is whole), with its living feature: the picture of the island
 * card, the walkthrough's frames and the intro's. `progressSecs` is the Grand Isle's feature's measure (the other features come from
 * the figures). `fresh` is the first build step that is new since the card last showed the island: those steps' pieces drop in.
 */
export function islandFrame(index: number, fraction: number, figures: FeatureFigures, progressSecs?: number, fresh?: number): string {
  const c = new Canvas()
  open(c, CARD_W, CARD_H, ' preserveAspectRatio="xMidYMid slice"')
  sea(c, CARD_W, CARD_H, 44, 2)
  drawIsland(c, DESIGNS[index], CARD_W / 2, CARD_Y, {
    scale: index === GRAND ? 0.84 : 1.05,
    progress: fraction,
    extras: [featureLayerFor(index, figures, progressSecs)],
    fresh,
  })
  c.emit('</svg>')
  return c.markup()
}

/** The island card's picture: the current island, built as far as its upgrades, with its living feature (and its drop-in). */
export function islandCard(journey: Journey, figures: FeatureFigures, fresh?: number): string {
  return islandFrame(journey.island, fractionOf(journey), figures, progressOf(journey), fresh)
}

// The celebration: the finished island on the left, whole; the bridge; the next island on the right as a floe, a little higher.
const CELE_W = 440
const CELE_H = 300
const CELE_SCALE = 0.8
const CELE_FROM = { x: 142, y: 200 }
const CELE_TO = { x: 346, y: 128 }

/**
 * The celebration's picture: island `finished` in full, the bridge to the next and the next island as a small floe. Three groups
 * (moment-finished, moment-bridge, moment-next) so the page's stylesheet can bring them in one after the other; the markup itself
 * stands still and complete (reduced motion shows it as it is).
 */
export function celebrationScene(finished: number, figures: FeatureFigures): string {
  const c = new Canvas()
  open(c, CELE_W, CELE_H, ' preserveAspectRatio="xMidYMid slice"')
  sea(c, CELE_W, CELE_H, 40, 6)
  c.emit('<g class="moment-finished">')
  drawIsland(c, DESIGNS[finished], CELE_FROM.x, CELE_FROM.y, { scale: CELE_SCALE, extras: [featureLayerFor(finished, figures)] })
  c.emit('</g>')
  // From the finished island's front right corner to the floe's front left one: a deck with its two rails.
  const reach = (DESIGNS[finished].kinds.length * S * CELE_SCALE) / 2
  const x1 = CELE_FROM.x + reach * 0.92
  const y1 = CELE_FROM.y + 12
  const x2 = CELE_TO.x - 38
  const y2 = CELE_TO.y + 20
  c.emit('<g class="moment-bridge">')
  c.line(x1, y1, x2, y2, '#8a6236', 9, ' pathLength="1"')
  c.line(x1, y1, x2, y2, '#e8d3a8', 6, ' pathLength="1"')
  c.line(x1, y1 - 1.5, x2, y2 - 1.5, '#fff6e0', 1.2, ' opacity="0.8" pathLength="1"')
  c.emit('</g>')
  c.emit('<g class="moment-next">')
  drawIsland(c, DESIGNS[finished + 1], CELE_TO.x, CELE_TO.y, { scale: CELE_SCALE, progress: 0.02 })
  c.emit('</g>')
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

// ----- The map -----

const MAP_W = 400
const MAP_MID = MAP_W / 2
const MAP_TOP = 150
// The room between one island's front and the next one's back edge: the mockup's, with a little more for the tall living features.
const MAP_GAP = 64
const MAP_RISE = 46 + 24
const MAP_BOTTOM = 10

export interface MapSpot {
  island: number
  /** The island and its label, in the scene's own units (the viewBox's). */
  x: number
  y: number
  w: number
  h: number
}

export interface MapScene {
  markup: string
  /** The picture's height in its units; its width is 400. */
  height: number
  /** Where each island and its label are, by island number, for the buttons laid over the picture. */
  spots: MapSpot[]
}

const sizeOf = (k: number) => DESIGNS[k].kinds.length
const topHeight = (k: number) => Math.max(...DESIGNS[k].heights.flatMap((row) => [...row].map(Number)))

/** The height of the two middle tiles of a row, as built (the heights above two levels rise with `rise`). */
function edgeHeight(k: number, row: number, rise: number): number {
  const n = sizeOf(k)
  const h = Math.max(Number(DESIGNS[k].heights[row][n / 2 - 1]), Number(DESIGNS[k].heights[row][n / 2]))
  return h > 2 ? 2 + (h - 2) * rise : h
}

/** What the map draws, as a key: the island, its upgrades and the feature layers of the islands drawn in colour. */
export function mapKey(journey: Journey, figures: FeatureFigures): string {
  const layers = ISLANDS.slice(0, journey.island + 1).map((_, k) => featureLayerFor(k, figures, progressOf(journey)))
  return `${journey.island}|${journey.upgrades}|${JSON.stringify(layers)}`
}

/** A label's width: about this many units a letter, in the label's bold 12 px or its lighter 11. */
const textWidth = (s: string, per: number) => s.length * per

/** The bridge from the back edge of the island below (`lo`) up to the front edge of the one above (`up`): planks, or a dotted route. */
function bridge(c: Canvas, lo: number, loCy: number, up: number, upCy: number, built: boolean, upProgress: number | undefined): void {
  const nl = sizeOf(lo)
  const nu = sizeOf(up)
  // The upper end is the front edge of what is built of the island above: a small floe is not the full square.
  const { start, size, rise } = builtAt(nu, upProgress)
  const frontRow = start + size - 1
  const hu = edgeHeight(up, frontRow, rise)
  const hl = edgeHeight(lo, 0, 1)
  const yl = loCy - (nl * DP) / 2 - hl * D
  const yu = upCy - (nu * DP) / 2 + (frontRow + 1) * DP - hu * D
  const x = MAP_MID
  if (!built) {
    c.line(x, yu + 4, x, yl - 2, '#ffffff', 2, ' stroke-dasharray="1 7" opacity="0.25"')
    return
  }
  c.rect(x - 2, yu + 12, 16, yl - yu, '#021326', ' opacity="0.28"')
  const steps = Math.max(2, Math.trunc((yl - yu) / 15))
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    const y = yu + (yl - yu) * t
    const h = hu + (hl - hu) * t
    for (const dx of [-7, 7]) c.rect(x + dx - 1, y, 2, h * D, '#5e3f22')
  }
  c.rect(x - 8, yu - 1, 16, yl - yu + 2, '#c99a62')
  for (let k = 0; k < Math.trunc((yl - yu) / 3.2); k++) c.rect(x - 8, yu + k * 3.2, 16, 0.7, '#8c6538')
  c.rect(x - 8, yu - 1, 1.6, yl - yu + 2, '#8c6538')
  c.rect(x + 6.4, yu - 1, 1.6, yl - yu + 2, '#8c6538')
  for (const dx of [-8.6, 8.6]) {
    c.line(x + dx, yu - 6, x + dx, yl - 6, '#e8d3a8', 0.9)
    for (let k = 0; k <= steps; k++) {
      const y = yu + ((yl - yu) * k) / steps
      c.line(x + dx, y, x + dx, y - 7, '#5e3f22', 1.3)
    }
  }
}

/**
 * An island's name on a pill under its front edge, left of the bridge. A locked island says when it unlocks, with a padlock; the
 * current one has "You are here", a bar and its upgrades beside the pill. Returns how far left, right and down the label reaches.
 */
function label(c: Canvas, k: number, current: number, cy: number, journey: Journey): { x0: number; x1: number; y1: number } {
  const name = ISLANDS[k].name
  const locked = k > current
  const grand = k === ISLANDS.length - 1
  const ly = cy + (sizeOf(k) * DP) / 2 + 30
  const right = MAP_MID - 14
  let x0: number
  let y1 = ly + 14
  if (locked) {
    const unlock = `Unlocks at ${unlockHours(k)}`
    const w = Math.max(textWidth(name, 7.2), textWidth(unlock, 6.2)) + 48
    x0 = right - w
    c.emit(`<rect x="${x0.toFixed(1)}" y="${(ly - 11).toFixed(1)}" width="${w.toFixed(1)}" height="38" rx="14" fill="#06121f" fill-opacity="0.82"${grand ? ' stroke="#f2c94c" stroke-opacity="0.8"' : ''}/>`)
    const kx = x0 + 15
    c.rect(kx - 3.5, ly + 6.5, 7, 6, '#9fb0c2', ' rx="1.2"')
    c.path(`M${(kx - 2).toFixed(1)} ${(ly + 6.5).toFixed(1)} v-2 a2 2 0 0 1 4 0 v2`, { stroke: '#9fb0c2', sw: 1.3 })
    c.text(kx + 11, ly + 4, name, { size: 12, fill: grand ? '#e8c877' : '#c7d0da', weight: 700, anchor: 'start' })
    c.text(kx + 11, ly + 19, unlock, { size: 11, fill: '#9fb0c2', weight: 500, anchor: 'start' })
    y1 = ly + 27
  } else {
    const w = textWidth(name, 7.2) + 24
    x0 = right - w
    const stroke = grand ? ' stroke="#f2c94c" stroke-opacity="0.8"' : k === current ? ' stroke="#4fc3ff"' : ''
    c.emit(`<rect x="${x0.toFixed(1)}" y="${(ly - 11).toFixed(1)}" width="${w.toFixed(1)}" height="22" rx="11" fill="#06121f" fill-opacity="0.82"${stroke}/>`)
    c.text(x0 + w / 2, ly + 4, name, { size: 12, fill: grand ? '#e8c877' : '#ffffff', weight: 700 })
  }
  let x1 = right
  if (k === current) {
    const px = MAP_MID + 14
    c.emit(`<rect x="${px}" y="${(ly - 11).toFixed(1)}" width="86" height="22" rx="11" fill="#0a84ff"/>`)
    c.text(px + 43, ly + 4, 'You are here', { size: 11.5, fill: '#ffffff', weight: 700 })
    c.rect(px, ly + 18, 150, 5, '#ffffff', ' rx="2.5" fill-opacity="0.18"')
    c.rect(px, ly + 18, 150 * fractionOf(journey), 5, '#4fc3ff', ' rx="2.5"')
    c.text(px, ly + 37, upgradesText(journey.upgrades, journey.upgradesTotal), { size: 11.5, fill: '#d6e8f7', anchor: 'start' })
    x1 = px + 150
    y1 = ly + 42
  }
  return { x0, x1, y1 }
}

/**
 * The map: one island to a row, the Sandbar at the bottom and the Grand Isle at the top, a straight bridge between each pair
 * (planks once the island below is finished, a dotted route before). Finished islands are in colour with their living features,
 * the current one at its progress, the rest grey with no features and the hours they unlock at. It is tall (about 3000 units),
 * so callers keep the markup until `mapKey` changes.
 */
export function mapScene(journey: Journey, figures: FeatureFigures): MapScene {
  const current = journey.island
  // Rows from the top: where each island's middle falls.
  const cys: number[] = []
  let y = MAP_TOP
  for (let k = ISLANDS.length - 1; k >= 0; k--) {
    if (k !== ISLANDS.length - 1) y += topHeight(k) * D + MAP_RISE
    cys[k] = y + (sizeOf(k) * DP) / 2
    y = cys[k] + (sizeOf(k) * DP) / 2 + MAP_GAP
  }
  const height = Math.trunc(y + MAP_BOTTOM)

  const c = new Canvas()
  open(c, MAP_W, height)
  sea(c, MAP_W, height, Math.trunc(height / 6), 7)
  const progress = progressOf(journey)
  for (let k = ISLANDS.length - 1; k >= 0; k--) {
    const locked = k > current
    drawIsland(c, DESIGNS[k], MAP_MID, cys[k], {
      locked,
      progress: k === current ? fractionOf(journey) : undefined,
      extras: locked ? [] : [featureLayerFor(k, figures, progress)],
    })
    if (k > 0) bridge(c, k - 1, cys[k - 1], k, cys[k], k <= current, k === current ? fractionOf(journey) : undefined)
  }
  const spots: MapSpot[] = []
  for (let k = 0; k < ISLANDS.length; k++) {
    const n = sizeOf(k)
    const half = (n * S) / 2
    const l = label(c, k, current, cys[k], journey)
    const x0 = Math.max(0, Math.min(MAP_MID - half, l.x0))
    const x1 = Math.min(MAP_W, Math.max(MAP_MID + half, l.x1))
    const top = Math.max(0, cys[k] - (n * DP) / 2 - topHeight(k) * D)
    spots.push({ island: k, x: x0, y: top, w: x1 - x0, h: Math.min(height, l.y1 + 4) - top })
  }
  c.emit('</svg>')
  return { markup: c.markup(), height, spots }
}
