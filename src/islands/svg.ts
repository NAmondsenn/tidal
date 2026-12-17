/**
 * The island drawing kit: squares seen from above with a slight tilt. A port of core.py from the island mockups
 * (.superpowers/island-mockups). Every drawing is SVG markup built only from our own numbers and colours; any text placed
 * into it is escaped. No `style` attribute and no `<style>` element is ever written (the page's CSP forbids both), so colours
 * and opacity are attributes.
 *
 * The Python kit kept its markup and its grey filter in module-level variables. Here they live on a `Canvas` that is passed
 * around, so two drawings cannot interfere.
 */

export const T = 9 // half a tile's width
export const S = 2 * T // a tile's width
export const K = 0.62 // how squashed a tile's top is: 1 is straight down
export const DP = S * K // a tile's depth on screen
export const D = 8 // height of one level

type Rgb = [number, number, number]

/** Python's round(): halves go to the even number (the mockups' colours were worked out with it). */
export function pyRound(v: number): number {
  const f = Math.floor(v)
  const d = v - f
  if (d < 0.5) return f
  if (d > 0.5) return f + 1
  return f % 2 === 0 ? f : f + 1
}

function hexrgb(c: string): Rgb {
  const h = c.replace(/^#/, '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function rgbhex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, pyRound(v))).toString(16).padStart(2, '0')).join('')
}

/** a blended towards b by f (0 is a, 1 is b). */
export function mix(a: string, b: string, f: number): string {
  const [ar, ag, ab] = hexrgb(a)
  const [br, bg, bb] = hexrgb(b)
  return rgbhex(ar + (br - ar) * f, ag + (bg - ag) * f, ab + (bb - ab) * f)
}

/** Lighter for a positive f (towards white), darker for a negative one (towards black). */
export function shade(c: string, f: number): string {
  return f > 0 ? mix(c, '#ffffff', f) : mix(c, '#000000', -f)
}

/** The locked look: a colour's brightness on a blue-grey ramp. */
export function grey(c: string): string {
  const [r, g, b] = hexrgb(c)
  const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255
  return mix('#1f3a55', '#7a8ca0', lum)
}

/** Text safe to put between tags or inside a double-quoted attribute. */
export function escapeText(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// ----- Randomness -----

/** A seeded random stream (mulberry32). The mockups used Python's generator; ours looks the same but is not pixel-identical. */
export class Rng {
  private a: number
  constructor(seed: number) {
    this.a = seed >>> 0
  }
  /** The next number in 0..1 (never 1). */
  random(): number {
    this.a = (this.a + 0x6d2b79f5) | 0
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  uniform(a: number, b: number): number {
    return a + (b - a) * this.random()
  }
  choice<V>(xs: readonly V[]): V {
    return xs[Math.floor(this.random() * xs.length)]
  }
}

export function seeded(seed: number): Rng {
  return new Rng(Number.isFinite(seed) ? Math.trunc(seed) : 0)
}

/** A stream tied to a spot, so a thing drawn there always has the same irregularities. */
export function rng(x: number, y: number, salt = 0): Rng {
  return seeded(Math.trunc(x * 131 + y * 977 + salt))
}

// ----- Sprites -----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SpriteOpts = Record<string, any>
/** (x, y) is the ground point the thing stands on. */
export type SpriteFn = (c: Canvas, x: number, y: number, opts: SpriteOpts) => void

const SPRITES = new Map<string, SpriteFn>()

/** Registers a drawing by name (the later tasks register the real ones); returns it. */
export function sprite(name: string, fn: SpriteFn): SpriteFn {
  SPRITES.set(name, fn)
  return fn
}

export function hasSprite(name: string): boolean {
  return SPRITES.has(name)
}

export function spriteNames(): string[] {
  return [...SPRITES.keys()]
}

export function drawSprite(c: Canvas, name: string, x: number, y: number, opts: SpriteOpts = {}): void {
  // An unknown name is skipped, so one missing sprite cannot blank the page; designs.test.ts checks every name is registered.
  SPRITES.get(name)?.(c, x, y, opts)
}

// ----- The canvas -----

export const f1 = (v: number) => v.toFixed(1)

export interface PathOpts {
  fill?: string
  stroke?: string | null
  sw?: number
  extra?: string
}

export interface TextOpts {
  size?: number
  fill?: string
  weight?: number
  anchor?: string
  extra?: string
}

// Counts the ids handed out by `Canvas.uid`, for the whole page session.
let uids = 0

export class Canvas {
  /** The markup so far, one element per entry. */
  readonly out: string[] = []
  /** While set, every `#rrggbb` colour is passed through it (the locked island). */
  filter: ((c: string) => string) | null = null

  emit(s: string): void {
    this.out.push(s)
  }

  markup(): string {
    return this.out.join('')
  }

  /**
   * An id no other drawing in this page session has (`tp3-7` for prefix `tp3`): several pictures sit in one page, and an id
   * (a clip path's) must name one element only. Ids are the one part of the markup that differs between two drawings of the
   * same thing.
   */
  uid(prefix: string): string {
    uids += 1
    return `${prefix}-${uids}`
  }

  /** A colour as drawn: through the filter if there is one (names such as 'none' pass unchanged). */
  col(c: string): string {
    return this.filter && c.startsWith('#') ? this.filter(c) : c
  }

  svgOpen(w: number, h: number): void {
    this.emit(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" ` +
        'font-family="Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">',
    )
  }

  svgClose(): void {
    this.emit('</svg>')
  }

  poly(p: readonly (readonly [number, number])[], fill: string, extra = ''): void {
    const pts = p.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ')
    this.emit(`<polygon points="${pts}" fill="${this.col(fill)}"${extra}/>`)
  }

  rect(x: number, y: number, w: number, h: number, fill: string, extra = ''): void {
    this.emit(`<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${this.col(fill)}"${extra}/>`)
  }

  ell(cx: number, cy: number, rx: number, ry: number, fill: string, extra = ''): void {
    this.emit(`<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${this.col(fill)}"${extra}/>`)
  }

  circ(cx: number, cy: number, r: number, fill: string, extra = ''): void {
    this.ell(cx, cy, r, r, fill, extra)
  }

  /** `o` is the fill colour, or { fill, stroke, sw, extra } (fill 'none' and sw 1 unless given). */
  path(d: string, o: string | PathOpts = {}): void {
    const { fill = 'none', stroke = null, sw = 1, extra = '' } = typeof o === 'string' ? { fill: o } : o
    const s = stroke ? ` stroke="${this.col(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"` : ''
    const f = fill !== 'none' ? this.col(fill) : 'none'
    this.emit(`<path d="${d}" fill="${f}"${s}${extra}/>`)
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: string, sw = 1, extra = ''): void {
    this.emit(
      `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${this.col(stroke)}" stroke-width="${sw}" stroke-linecap="round"${extra}/>`,
    )
  }

  text(x: number, y: number, s: string, o: TextOpts = {}): void {
    const { size = 12, fill = '#ffffff', weight = 400, anchor = 'middle', extra = '' } = o
    this.emit(
      `<text x="${f1(x)}" y="${f1(y)}" font-size="${size}" font-weight="${weight}" fill="${escapeText(this.col(fill))}" text-anchor="${escapeText(anchor)}"${extra}>${escapeText(s)}</text>`,
    )
  }

  /** A soft dark ellipse on the ground. Black, drawn as it is on a locked island too. */
  shadow(x: number, y: number, rx: number, ry?: number, op = 0.22): void {
    this.emit(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry || rx * 0.42)}" fill="#000000" opacity="${op}"/>`)
  }

  /** A block whose top is centred on (cx, cy): half-width w, front face h tall. cols = [top, front, edge]. */
  box(cx: number, cy: number, w: number, h: number, cols: readonly [string, string, string], depth?: number): void {
    const [top, front, edge] = cols
    const dd = depth ?? w * K
    this.rect(cx - w, cy + dd, 2 * w, h, front)
    if (h > 2) this.rect(cx - w, cy + dd + h - 1.2, 2 * w, 1.2, edge)
    this.rect(cx - w, cy - dd, 2 * w, 2 * dd, top)
  }

  /** A pyramid on a block top centred on (cx, cy). */
  roof(cx: number, cy: number, w: number, ht: number, front: string, side: string, depth?: number): void {
    const dd = depth ?? w * K
    this.poly([[cx - w, cy - dd], [cx - w, cy + dd], [cx, cy - ht]], side)
    this.poly([[cx + w, cy - dd], [cx + w, cy + dd], [cx, cy - ht]], shade(side, -0.12))
    this.poly([[cx - w, cy + dd], [cx + w, cy + dd], [cx, cy - ht]], front)
  }

  /** A round tower standing on (cx, base). */
  cylinder(cx: number, base: number, r: number, h: number, top: string, side: string): void {
    const ry = r * K
    this.ell(cx, base, r, ry, shade(side, -0.15))
    this.rect(cx - r, base - h, 2 * r, h, side)
    this.rect(cx + r * 0.35, base - h, r * 0.65, h, shade(side, -0.12))
    this.rect(cx - r, base - h, r * 0.3, h, shade(side, 0.12))
    this.ell(cx, base - h, r, ry, top)
  }

  cone(cx: number, base: number, r: number, h: number, c: string): void {
    const ry = r * K
    this.path(`M${f1(cx - r)} ${f1(base)} L${f1(cx)} ${f1(base - h)} L${f1(cx + r)} ${f1(base)} A${f1(r)} ${f1(ry)} 0 0 1 ${f1(cx - r)} ${f1(base)} Z`, c)
    this.path(
      `M${f1(cx)} ${f1(base - h)} L${f1(cx + r)} ${f1(base)} A${f1(r)} ${f1(ry)} 0 0 1 ${f1(cx + r * 0.2)} ${f1(base + ry * 0.98)} Z`,
      shade(c, -0.15),
    )
  }

  dome(cx: number, base: number, r: number, h: number, c: string, shine = true): void {
    const ry = r * K
    this.path(`M${f1(cx - r)} ${f1(base)} A${f1(r)} ${f1(h)} 0 0 1 ${f1(cx + r)} ${f1(base)} A${f1(r)} ${f1(ry)} 0 0 1 ${f1(cx - r)} ${f1(base)} Z`, c)
    this.path(
      `M${f1(cx + r * 0.25)} ${f1(base - h * 0.97)} A${f1(r)} ${f1(h)} 0 0 1 ${f1(cx + r)} ${f1(base)} A${f1(r)} ${f1(ry)} 0 0 1 ${f1(cx + r * 0.3)} ${f1(base + ry * 0.95)} Z`,
      shade(c, -0.13),
    )
    if (shine) this.ell(cx - r * 0.38, base - h * 0.6, r * 0.2, h * 0.15, '#ffffff', ' opacity="0.4"')
  }

  glow(x: number, y: number, r: number, c: string, op = 0.28): void {
    this.ell(x, y, r, r, c, ` opacity="${op}"`)
    this.ell(x, y, r * 0.45, r * 0.45, c, ` opacity="${Math.min(1, op * 2).toFixed(2)}"`)
    this.ell(x, y, r * 0.18, r * 0.18, '#ffffff', ' opacity="0.9"')
  }

  /** One leaf from (tx, ty) at angle a (degrees on screen), length L, half-width w. */
  leaf(tx: number, ty: number, a: number, L: number, w: number, c: string, droop = 0.3): void {
    const rad = (a * Math.PI) / 180
    const ca = Math.cos(rad)
    const sa = Math.sin(rad)
    const ex = tx + ca * L
    const ey = ty + sa * L * 0.65 + L * droop
    const mx = (tx + ex) / 2
    const my = (ty + ey) / 2 - L * 0.15
    const nx = -sa * w
    const ny = ca * w
    this.path(`M${f1(tx)} ${f1(ty)} Q${f1(mx + nx)} ${f1(my + ny)} ${f1(ex)} ${f1(ey)} Q${f1(mx - nx)} ${f1(my - ny)} ${f1(tx)} ${f1(ty)} Z`, c)
  }
}
