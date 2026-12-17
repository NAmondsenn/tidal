import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import { readSeen, writeSeen } from '../lib/seenPieces'
import type { Journey } from '../lib/types'
import * as scenes from '../islands/scenes'
import { IslandCard } from './IslandCard'

// The card's scene builder, wrapped so a test can count how often the picture is drawn.
vi.mock('../islands/scenes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../islands/scenes')>()
  return { ...real, islandCard: vi.fn(real.islandCard) }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  vi.mocked(scenes.islandCard).mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
})

/** A journey at `progress` seconds, placed the page's way. */
function at(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  return { ...NEW_JOURNEY, countedSecs: progress, ...placed, ...over }
}
// Frost Isle (island 3) at `u` upgrades of 60, a minute into the next one.
const frost = (u: number) => at((1800 + 30 * u + 1) * 60)
const grand = (u: number) => at((330 * 60 + 120 * u + 1) * 60)

const card = (j: Journey, userId?: string) => <IslandCard journey={j} figures={j.features} onMap={() => {}} userId={userId} />
const mount = (j: Journey, userId?: string) => act(async () => root.render(card(j, userId)))
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })
/** Renders the card and lets the tick after mounting pass (the tag's pill waits for it). */
const show = async (j: Journey, userId?: string) => {
  await mount(j, userId)
  await wait(0)
}
const tag = () => host.querySelector('.pieces-tag')?.textContent ?? ''
const picture = () => host.querySelector('.island-picture')!.innerHTML
const draws = () => vi.mocked(scenes.islandCard).mock.calls.length

test('new upgrades since the card was last shown drop in, say "+N pieces", then are remembered', async () => {
  expect(frost(12).upgrades).toBe(12)
  writeSeen('u1', { island: 3, upgrades: 9 })
  await mount(frost(12), 'u1')
  // The live region is there, empty, as the card opens; the pill comes a tick later so a screen reader says it.
  expect(host.querySelector('.pieces-tag')).not.toBeNull()
  expect(tag()).toBe('')
  await wait(0)
  expect(tag()).toBe('+3 pieces')
  expect(host.querySelector('.pieces-tag')?.getAttribute('aria-live')).toBe('polite')
  expect(picture()).toMatch(/piece-(new|grown)/)
  expect(picture()).toContain('piece-halo')
  // Still playing just before the end: nothing written yet.
  await wait(3400)
  expect(tag()).toBe('+3 pieces')
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 9 })
  await wait(100)
  expect(tag()).toBe('')
  expect(picture()).not.toMatch(/piece-(new|grown)/)
  expect(picture()).not.toContain('piece-halo')
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 12 })
})

test('one new upgrade is "+1 piece"', async () => {
  writeSeen('u1', { island: 3, upgrades: 11 })
  await show(frost(12), 'u1')
  expect(tag()).toBe('+1 piece')
})

test('no record yet: no drop-in, and the count is remembered', async () => {
  await show(frost(12), 'u1')
  expect(tag()).toBe('')
  expect(picture()).not.toMatch(/piece-(new|grown)/)
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 12 })
})

test('a new island since last time: everything built on it so far drops in', async () => {
  writeSeen('u1', { island: 2, upgrades: 40 })
  await show(frost(5), 'u1')
  expect(tag()).toBe('+5 pieces')
  expect(picture()).toMatch(/piece-(new|grown)/)
  await wait(3500)
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 5 })
})

test('a new island with nothing built yet: no drop-in, the island remembered', async () => {
  writeSeen('u1', { island: 2, upgrades: 40 })
  await show(frost(0), 'u1')
  expect(tag()).toBe('')
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 0 })
})

test('fewer upgrades than last time (the data was cleared): no drop-in, the record set down', async () => {
  writeSeen('u1', { island: 3, upgrades: 20 })
  await show(frost(12), 'u1')
  expect(tag()).toBe('')
  expect(picture()).not.toMatch(/piece-(new|grown)/)
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 12 })
  writeSeen('u2', { island: 6, upgrades: 3 })
  await show(frost(12), 'u2')
  expect(tag()).toBe('')
  expect(readSeen('u2')).toEqual({ island: 3, upgrades: 12 })
})

test('no account (the front page): no drop-in and nothing written', async () => {
  writeSeen('u1', { island: 3, upgrades: 9 })
  const before = localStorage.getItem('tidal_seen_pieces')
  await show(frost(12))
  expect(tag()).toBe('')
  expect(picture()).not.toMatch(/piece-(new|grown)/)
  await wait(3500)
  expect(localStorage.getItem('tidal_seen_pieces')).toBe(before)
})

test('the seconds of a running timer do not draw it again; an upgrade landing drops in live', async () => {
  writeSeen('u1', { island: 3, upgrades: 9 })
  const j = frost(12)
  await show(j, 'u1')
  expect(draws()).toBe(1)
  for (let s = 1; s <= 3; s++) await show({ ...j, countedSecs: j.countedSecs + s, nextInSecs: j.nextInSecs! - s }, 'u1')
  expect(draws()).toBe(1)
  expect(tag()).toBe('+3 pieces')
  await wait(3500)
  expect(draws()).toBe(2)
  await show({ ...j, countedSecs: j.countedSecs + 10 }, 'u1')
  expect(draws()).toBe(2)
  // The timer reaches the next upgrade.
  await show(frost(13), 'u1')
  expect(tag()).toBe('+1 piece')
  expect(picture()).toMatch(/piece-(new|grown)/)
  expect(draws()).toBe(3)
  await wait(3500)
  expect(tag()).toBe('')
  expect(draws()).toBe(4)
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 13 })
})

test('an upgrade landing while pieces are still dropping in: only the newest drops in next', async () => {
  writeSeen('u1', { island: 3, upgrades: 9 })
  await show(frost(12), 'u1')
  expect(tag()).toBe('+3 pieces')
  await wait(2000)
  await show(frost(13), 'u1')
  expect(tag()).toBe('+1 piece')
  await wait(3500)
  expect(tag()).toBe('')
  expect(readSeen('u1')).toEqual({ island: 3, upgrades: 13 })
})

test('the Grand Isle past its 40 steps: nothing new to show, so no drop-in, the count remembered', async () => {
  writeSeen('u1', { island: 9, upgrades: 44 })
  await show(grand(45), 'u1')
  expect(tag()).toBe('')
  expect(readSeen('u1')).toEqual({ island: 9, upgrades: 45 })
  // Just before the end of its steps, only those that show count.
  writeSeen('u2', { island: 9, upgrades: 38 })
  await show(grand(45), 'u2')
  expect(tag()).toBe('+2 pieces')
})
