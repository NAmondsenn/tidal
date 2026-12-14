import { describe, expect, it } from 'vitest'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import type { FeatureFigures, Journey } from '../lib/types'
import { cardKey, islandCard, journeyStrip, stripKey } from './scenes'

const count = (s: string, sub: string) => s.split(sub).length - 1
/** The islands drawn: each is one scaled group (drawIsland's wrapper). */
const islandsIn = (m: string) => count(m, 'scale(')
const lockedIn = (m: string) => (m.match(/scale\([^)]*\) translate\([^)]*\)" opacity="0\.92"/g) ?? []).length
const viewBox = (m: string) => (m.match(/viewBox="0 0 (\d+) (\d+)"/) ?? []).slice(1).map(Number)

/** A journey at `progress` seconds, placed the page's way. */
function at(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  return { ...NEW_JOURNEY, countedSecs: progress, ...placed, ...over }
}
// His account on switch-over day: Frost Isle, 20 of 50, next in 24 min.
const FROST = at((1560 + 606) * 60)
const GRAND = at((329 * 60 + 12 * 120) * 60)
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
    const early = islandCard(at((1560 + 30) * 60), figures())
    const later = islandCard(FROST, figures())
    expect(later.length).toBeGreaterThan(early.length)
  })

  it('grows the living feature with the figures once the island is far enough along', () => {
    const nearlyDone = at((1560 + 1470) * 60)
    expect(islandCard(nearlyDone, figures({ weeksActive: 12 })).length).toBeGreaterThan(islandCard(nearlyDone, figures({ weeksActive: 0 })).length)
  })

  it('draws the Grand Isle too', () => {
    const m = islandCard(GRAND, figures())
    expect(islandsIn(m)).toBe(1)
  })

  it('has a key that changes with the island, the upgrades and the feature, not with the seconds', () => {
    const k = cardKey(FROST, figures())
    expect(cardKey({ ...FROST, nextInSecs: 100, countedSecs: FROST.countedSecs + 30 }, figures())).toBe(k)
    expect(cardKey(at((1560 + 630) * 60), figures())).not.toBe(k)
    expect(cardKey(at((1560 + 1470) * 60), figures({ weeksActive: 4 }))).not.toBe(cardKey(at((1560 + 1470) * 60), figures({ weeksActive: 2 })))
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
    expect(stripKey(at((1560 + 630) * 60))).not.toBe(k)
    expect(stripKey({ ...FROST, features: figures({ totalHours: 50 }) })).not.toBe(k)
  })
})
