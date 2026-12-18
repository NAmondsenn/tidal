import { describe, expect, it } from 'vitest'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import type { FeatureFigures, Journey } from '../lib/types'
import { cardKey, celebrationScene, islandCard, islandFrame, journeyStrip, mapKey, mapScene, stripKey } from './scenes'
import { sameIds } from './testUtils'
import { stagesAt } from './build'
import { DESIGNS } from './designs'

const count = (s: string, sub: string) => s.split(sub).length - 1
/** The islands drawn: each is one scaled group (drawIsland's wrapper; a growing piece's group has a class after its transform). */
const islandsIn = (m: string) => (m.match(/scale\([^)]*\) translate\([^)]*\)"(?: opacity="0\.92")?>/g) ?? []).length
const lockedIn = (m: string) => (m.match(/scale\([^)]*\) translate\([^)]*\)" opacity="0\.92"/g) ?? []).length
/** The planks of the map's built bridges (one deck each, 16 wide at the middle). */
const decks = (m: string) => (m.match(/<rect x="192\.0" [^>]*width="16\.0"[^>]*fill="#c99a62"/g) ?? []).length
const viewBox = (m: string) => (m.match(/viewBox="0 0 (\d+) (\d+)"/) ?? []).slice(1).map(Number)

/** A journey at `progress` seconds, placed the page's way. */
function at(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  return { ...NEW_JOURNEY, countedSecs: progress, ...placed, ...over }
}
// His account on switch-over day: Frost Isle, 12 of 60, next in 24 min.
const FROST = at((1800 + 366) * 60)
const GRAND = at((330 * 60 + 12 * 120) * 60)
const figures = (over: Partial<FeatureFigures> = {}): FeatureFigures => ({ ...NEW_JOURNEY.features, ...over })

describe('the island card scene', () => {
  it('is one island on the sea, with headroom for the tallest living feature and no style', () => {
    const m = islandCard(FROST, figures())
    expect(m.startsWith('<svg')).toBe(true)
    expect(islandsIn(m)).toBe(1)
    expect(lockedIn(m)).toBe(0)
    const [w, h] = viewBox(m)
    expect(w).toBe(440)
    expect(h).toBeGreaterThanOrEqual(330)
    expect(m).toContain('preserveAspectRatio="xMidYMid slice"')
    expect(m).not.toMatch(/style[=>]/)
    expect(m).not.toMatch(/<svg[^>]* width=/)
  })

  it('draws the current island as far as its upgrades have built it', () => {
    const early = islandCard(at((1800 + 30) * 60), figures())
    const later = islandCard(FROST, figures())
    expect(later.length).toBeGreaterThan(early.length)
  })

  it('grows the living feature with the figures, from the very start of the island', () => {
    const nearlyDone = at((1800 + 1770) * 60)
    expect(islandCard(nearlyDone, figures({ weeksActive: 12 })).length).toBeGreaterThan(islandCard(nearlyDone, figures({ weeksActive: 0 })).length)
    // The aurora floats over the back of Frost Isle, so it shows while the island is still a small floe.
    expect(islandFrame(3, 0.02, figures({ weeksActive: 8 })).length).toBeGreaterThan(islandFrame(3, 0.02, figures({ weeksActive: 0 })).length)
    const early = at((1800 + 30) * 60)
    expect(islandCard(early, figures({ weeksActive: 8 })).length).toBeGreaterThan(islandCard(early, figures({ weeksActive: 0 })).length)
  })

  it('draws the Grand Isle too', () => {
    const m = islandCard(GRAND, figures())
    expect(islandsIn(m)).toBe(1)
  })

  it('drops in the pieces of the steps from `fresh` on, and only while the island has steps left to show', () => {
    // a piece that comes drops in (piece-new); one that was standing and grows a stage pulses (piece-grown)
    const newPieces = (m: string) => count(m, '<g class="piece-new') + count(m, '<g class="piece-grown')
    const lastSteps = [...stagesAt(DESIGNS[3], 12).values()].map((s) => s.lastStep)
    const m = islandCard(FROST, figures(), 9)
    expect(newPieces(m)).toBe(lastSteps.filter((s) => s >= 9).length)
    expect(newPieces(m)).toBeGreaterThan(0)
    expect(count(m, '<ellipse class="piece-halo')).toBe(newPieces(m))
    expect(newPieces(islandCard(FROST, figures()))).toBe(0)
    expect(newPieces(islandCard(FROST, figures(), 12))).toBe(0)
    expect(m).not.toMatch(/style[=>]/)
    // The Grand Isle counts on past its 40 steps; the pieces of those last steps are still new, anything after them is not.
    const grand45 = at((330 * 60 + 45 * 120) * 60)
    expect(grand45.upgrades).toBe(45)
    expect(newPieces(islandCard(grand45, figures(), 40))).toBe(0)
    expect(newPieces(islandCard(grand45, figures(), 38))).toBeGreaterThan(0)
    // islandFrame takes it too (the walkthrough never passes it)
    expect(newPieces(islandFrame(3, 12 / 60, figures(), undefined, 9))).toBe(newPieces(m))
  })

  it('has a key that changes with the island, the upgrades and the feature, not with the seconds', () => {
    const k = cardKey(FROST, figures())
    expect(cardKey({ ...FROST, nextInSecs: 100, countedSecs: FROST.countedSecs + 30 }, figures())).toBe(k)
    expect(cardKey(at((1800 + 630) * 60), figures())).not.toBe(k)
    expect(cardKey(at((1800 + 1770) * 60), figures({ weeksActive: 4 }))).not.toBe(cardKey(at((1800 + 1770) * 60), figures({ weeksActive: 2 })))
    // the drop-in's fresh steps are part of what it draws
    expect(cardKey(FROST, figures(), 9)).not.toBe(k)
    expect(cardKey(FROST, figures(), 9)).not.toBe(cardKey(FROST, figures(), 10))
    expect(cardKey(FROST, figures(), undefined)).toBe(k)
  })
})

describe('the journey strip scene', () => {
  it('is all ten islands in a row: finished in colour, the current one, the rest locked', () => {
    const m = journeyStrip(FROST)
    expect(islandsIn(m)).toBe(10)
    expect(lockedIn(m)).toBe(6)
    expect(viewBox(m)).toEqual([1116, 190])
    expect(m).not.toMatch(/style[=>]/)
  })

  it('builds the bridges up to the current island and dots the rest', () => {
    const m = journeyStrip(FROST)
    expect(count(m, 'stroke="#e8d3a8"')).toBe(3)
    expect(count(m, 'stroke-dasharray="1 6"')).toBe(6)
    const fresh = journeyStrip(NEW_JOURNEY)
    expect(lockedIn(fresh)).toBe(9)
    expect(count(fresh, 'stroke-dasharray="1 6"')).toBe(9)
    const end = journeyStrip(GRAND)
    expect(lockedIn(end)).toBe(0)
    expect(count(end, 'stroke="#e8d3a8"')).toBe(9)
  })

  it('has a key that changes with the island, the upgrades and the features, not with the seconds', () => {
    const k = stripKey(FROST)
    expect(stripKey({ ...FROST, nextInSecs: 5 })).toBe(k)
    expect(stripKey(at((1800 + 630) * 60))).not.toBe(k)
    expect(stripKey({ ...FROST, features: figures({ totalHours: 50 }) })).not.toBe(k)
  })
})

describe('the map scene', () => {
  const scene = mapScene(FROST, figures())

  it('is ten islands in one tall picture, 400 wide, with no style', () => {
    expect(islandsIn(scene.markup)).toBe(10)
    expect(lockedIn(scene.markup)).toBe(6)
    const [w, h] = viewBox(scene.markup)
    expect(w).toBe(400)
    expect(h).toBe(scene.height)
    expect(scene.height).toBeGreaterThan(2000)
    expect(scene.markup).not.toMatch(/style[=>]/)
    expect(scene.markup).not.toMatch(/<svg[^>]* width=/)
  })

  it('climbs: one spot per island, the Sandbar at the bottom and the Grand Isle at the top, none overlapping and all inside the picture', () => {
    expect(scene.spots.map((s) => s.island)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    for (let k = 1; k < 10; k++) {
      const below = scene.spots[k - 1]
      const above = scene.spots[k]
      expect(above.y + above.h).toBeLessThan(below.y)
    }
    for (const s of scene.spots) {
      expect(s.x).toBeGreaterThanOrEqual(0)
      expect(s.x + s.w).toBeLessThanOrEqual(400)
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.y + s.h).toBeLessThanOrEqual(scene.height)
      expect(s.w).toBeGreaterThan(100)
      expect(s.h).toBeGreaterThan(100)
    }
  })

  it('builds the bridges up to the current island and dots the route after it', () => {
    expect(decks(scene.markup)).toBe(3)
    expect(count(scene.markup, 'stroke-dasharray="1 7"')).toBe(6)
    const end = mapScene(GRAND, figures())
    expect(decks(end.markup)).toBe(9)
    expect(count(end.markup, 'stroke-dasharray="1 7"')).toBe(0)
    expect(lockedIn(end.markup)).toBe(0)
    const fresh = mapScene(NEW_JOURNEY, figures())
    expect(decks(fresh.markup)).toBe(0)
    expect(count(fresh.markup, 'stroke-dasharray="1 7"')).toBe(9)
  })

  it('reaches a new island that is still a small floe', () => {
    // The first upgrade of Frost Isle: the floe is three tiles wide, far from the full square's front edge, and the bridge goes to it.
    const floe = mapScene(at((1800 + 1) * 60), figures())
    const whole = mapScene(at((1800 + 1770) * 60), figures())
    expect(decks(floe.markup)).toBe(3)
    expect(floe.markup).not.toBe(whole.markup)
    expect(floe.height).toBe(whole.height)
  })

  it('says where each island is: its name, "Unlocks at N h" for locked ones, and "You are here" with the upgrades on the current one', () => {
    const t = (m: string) => (m.match(/<text[^>]*>[^<]*(?:<tspan[^>]*>[^<]*<\/tspan>)?/g) ?? []).join('|').replace(/<[^>]+>/g, '')
    const words = t(scene.markup)
    expect(words).toContain('You are here')
    expect(words).toContain('12 of 60 upgrades')
    expect(words).toContain('Unlocks at 60 h')
    expect(words).toContain('Unlocks at 90 h')
    expect(words).toContain('Unlocks at 330 h')
    expect(words).not.toContain('Unlocks at 30 h')
    expect(words).toContain('Sandbar')
    // Text goes into the picture escaped.
    expect(scene.markup).toContain('Pharaoh&#39;s Sands')
    expect(scene.markup).not.toContain("Pharaoh's")
  })

  it('draws no feature on a locked island and the features of the others', () => {
    const base = mapScene(FROST, figures()).markup
    // Shadow Isle (lanterns) is locked here: its exams change nothing; Sandbar (the lighthouse) is finished: its hours do.
    expect(sameIds(mapScene(FROST, figures({ examsPassed: 10 })).markup) === sameIds(base)).toBe(true)
    expect(mapScene(FROST, figures({ totalHours: 100 })).markup.length).toBeGreaterThan(base.length)
  })

  it('has a key that changes with the island, the upgrades and the features, not with the seconds', () => {
    const k = mapKey(FROST, figures())
    expect(mapKey({ ...FROST, nextInSecs: 5, countedSecs: FROST.countedSecs + 30 }, figures())).toBe(k)
    expect(mapKey(at((1800 + 630) * 60), figures())).not.toBe(k)
    expect(mapKey(FROST, figures({ totalHours: 50 }))).not.toBe(k)
    // A feature of an island that is still locked cannot change the picture, so it does not change the key.
    expect(mapKey(FROST, figures({ examsPassed: 10 }))).toBe(k)
  })
})

describe('the walkthrough and celebration scenes', () => {
  it('islandFrame draws one island on the sea, built to the fraction, the same size as the card', () => {
    const half = islandFrame(3, 0.5, figures())
    const whole = islandFrame(3, 1, figures())
    expect(half.startsWith('<svg')).toBe(true)
    expect(islandsIn(half)).toBe(1)
    expect(viewBox(half)).toEqual([440, 340])
    expect(whole.length).toBeGreaterThan(half.length)
    expect(whole).not.toMatch(/style[=>]/)
  })

  it('the card scene is the frame of the current island at its fraction', () => {
    const frame = islandFrame(3, placeAt(FROST.countedSecs).fraction, figures(), FROST.countedSecs)
    expect(sameIds(islandCard(FROST, figures())) === sameIds(frame)).toBe(true)
  })

  it('the celebration has the finished island, the bridge and the next island as a floe, in groups the page can animate', () => {
    const m = celebrationScene(2, figures())
    expect(m.startsWith('<svg')).toBe(true)
    expect(islandsIn(m)).toBe(2)
    expect(lockedIn(m)).toBe(0)
    expect(count(m, 'class="moment-finished"')).toBe(1)
    expect(count(m, 'class="moment-bridge"')).toBe(1)
    expect(count(m, 'class="moment-next"')).toBe(1)
    expect(m).not.toMatch(/style[=>]/)
    expect(m).not.toMatch(/<svg[^>]* width=/)
    // No element names an attribute twice (the markup must parse as XML).
    for (const tag of m.match(/<[a-z][^>]*>/g) ?? []) {
      const names = [...tag.matchAll(/\s([a-z-]+)="/g)].map((a) => a[1])
      expect(new Set(names).size, tag.slice(0, 80)).toBe(names.length)
    }
    // The next island is only a floe: far less drawn than a finished one.
    expect(celebrationScene(2, figures()).length).toBeLessThan(islandFrame(2, 1, figures()).length * 2)
  })

  it('draws a celebration for every island that can finish', () => {
    for (let k = 0; k < 9; k++) expect(islandsIn(celebrationScene(k, figures()))).toBe(2)
  })
})
