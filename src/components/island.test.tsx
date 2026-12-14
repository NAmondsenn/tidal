import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, type ReactNode } from 'react'
import { placeAt } from '../lib/journey'
import { NEW_JOURNEY } from '../lib/journeyFixture'
import type { Journey } from '../lib/types'
import * as scenes from '../islands/scenes'
import { IslandCard } from './IslandCard'
import { IslandPicture } from './IslandPicture'
import { JourneyStrip } from './JourneyStrip'
import appCss from '../styles/app.css?raw'

// The scene builders, wrapped so a test can count how often a picture is drawn.
vi.mock('../islands/scenes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../islands/scenes')>()
  return { ...real, islandCard: vi.fn(real.islandCard), journeyStrip: vi.fn(real.journeyStrip) }
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.mocked(scenes.islandCard).mockClear()
  vi.mocked(scenes.journeyStrip).mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})
const show = (node: ReactNode) => act(async () => root.render(node))
const q = (sel: string) => host.querySelector<HTMLElement>(sel)
const text = (sel: string) => q(sel)?.textContent
const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent)
const click = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!

/** A journey at `progress` seconds, placed the page's way, with `finished` islands before it. */
function at(progress: number, over: Partial<Journey> = {}): Journey {
  const { fraction: _f, ...placed } = placeAt(progress)
  void _f
  return { ...NEW_JOURNEY, countedSecs: progress, ...placed, ...over }
}
// His account on switch-over day: Frost Isle, 20 of 50, next in 24 min.
const FROST = at((1560 + 606) * 60)
const GRAND = at((329 * 60 + 12 * 120 + 30) * 60)

test('an ordinary island: where it is, what each upgrade takes, its living feature, the upgrades and the next one', async () => {
  const onMap = vi.fn()
  const onReplay = vi.fn()
  await show(<IslandCard journey={FROST} figures={FROST.features} onMap={onMap} onReplay={onReplay} />)
  expect(text('.island-count')).toBe('Island 4 of 10')
  expect(text('.island-short')).toBe('4 of 10')
  expect(text('.island-card h2')).toBe('Frost Isle')
  expect(text('.island-line')).toBe('Every 30 minutes of study adds the next piece. Aurora: brighter for every week you study.')
  expect(text('.island-upgrades')).toBe('20 of 50 upgrades')
  expect(text('.island-next')).toBe('next in 24 min')
  expect(q('.island-bar-fill')?.style.width).toBe('40%')
  const picture = q('.island-card [role="img"]')!
  expect(picture.getAttribute('aria-label')).toBe('Frost Isle, 20 of 50 upgrades')
  expect(picture.querySelectorAll(':scope > svg')).toHaveLength(1)
  expect(buttons()).toEqual(['Open the map', 'Replay journey'])
  expect(button('Open the map').className).toContain('btn-primary')
  await click(button('Open the map'))
  await click(button('Replay journey'))
  expect(onMap).toHaveBeenCalledTimes(1)
  expect(onReplay).toHaveBeenCalledTimes(1)
})

test('the Grand Isle counts its upgrades with no total and no bar', async () => {
  await show(<IslandCard journey={GRAND} figures={GRAND.features} onMap={() => {}} />)
  expect(text('.island-count')).toBe('Island 10 of 10')
  expect(text('.island-card h2')).toBe('The Grand Isle')
  expect(text('.island-line')).toBe('Every 2 hours of study adds the next piece. Never finishes: it keeps adding villas, pools and a marina.')
  expect(text('.island-upgrades')).toBe('12 upgrades')
  expect(q('.island-bar')).toBeNull()
  expect(text('.island-next')).toBe('next in 1h 30m')
  expect(q('[role="img"]')?.getAttribute('aria-label')).toBe('The Grand Isle, 12 upgrades')
  // Replay is there on Summary even before anything is passed to it (Task 9 wires it); clicking it does nothing yet.
  await click(button('Replay journey'))
})

test('one upgrade is singular, and "next in" rounds up to whole minutes, under a minute said in words', async () => {
  await show(<IslandCard journey={at(10 * 60 + 30)} figures={NEW_JOURNEY.features} onMap={() => {}} />)
  expect(text('.island-upgrades')).toBe('1 of 18 upgrades')
  expect(text('.island-next')).toBe('next in 10 min')
  await show(<IslandCard journey={{ ...at(10 * 60 + 30), nextInSecs: 1439.5 }} figures={NEW_JOURNEY.features} onMap={() => {}} />)
  expect(text('.island-next')).toBe('next in 24 min')
  await show(<IslandCard journey={{ ...at(10 * 60 + 30), nextInSecs: 30 }} figures={NEW_JOURNEY.features} onMap={() => {}} />)
  expect(text('.island-next')).toBe('next in under a minute')
  await show(<IslandCard journey={at(0)} figures={NEW_JOURNEY.features} onMap={() => {}} />)
  expect(text('.island-upgrades')).toBe('0 of 18 upgrades')
  expect(q('.island-bar-fill')?.style.width).toBe('0%')
})

test('on the front page the card offers "View the map" and no replay', async () => {
  const onMap = vi.fn()
  await show(<IslandCard journey={FROST} figures={FROST.features} onMap={onMap} preview />)
  expect(buttons()).toEqual(['View the map'])
  expect(button('View the map').className).toContain('btn-secondary')
  await click(button('View the map'))
  expect(onMap).toHaveBeenCalledTimes(1)
})

test('the picture is drawn once for a journey, however often the card renders, and again when an upgrade lands', async () => {
  const draw = vi.mocked(scenes.islandCard)
  const card = (j: Journey) => <IslandCard journey={j} figures={j.features} onMap={() => {}} />
  await show(card(FROST))
  for (let s = 1; s <= 5; s++) await show(card({ ...FROST, countedSecs: FROST.countedSecs + s, nextInSecs: FROST.nextInSecs! - s }))
  expect(text('.island-next')).toBe('next in 24 min')
  expect(draw).toHaveBeenCalledTimes(1)
  await show(card(at(FROST.countedSecs + 24 * 60)))
  expect(text('.island-upgrades')).toBe('21 of 50 upgrades')
  expect(draw).toHaveBeenCalledTimes(2)
  // A feature that grows (more weeks studied, past 60% of the island) is a new picture too.
  const far = at((1560 + 1200) * 60)
  await show(card(far))
  await show(card({ ...far, features: { ...far.features, weeksActive: 9 } }))
  expect(draw).toHaveBeenCalledTimes(4)
})

test('IslandPicture puts the markup in once and names it as an image', async () => {
  await show(<IslandPicture markup='<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>' label="Sandbar, 0 of 18 upgrades" />)
  const el = q('[role="img"]')!
  expect(el.getAttribute('aria-label')).toBe('Sandbar, 0 of 18 upgrades')
  expect(el.querySelectorAll('rect')).toHaveLength(1)
  const svg = el.querySelector('svg')
  await show(<IslandPicture markup='<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>' label="Sandbar, 0 of 18 upgrades" />)
  expect(el.querySelector('svg')).toBe(svg)
})

test('the journey strip: its title, how many islands are finished, and all ten drawn once per change', async () => {
  const draw = vi.mocked(scenes.journeyStrip)
  await show(<JourneyStrip journey={FROST} />)
  expect(text('.journey-card h3')).toBe('The journey')
  expect(text('.journey-count')).toBe('3 of 10 islands finished')
  const picture = q('.journey-card [role="img"]')!
  expect(picture.getAttribute('aria-label')).toBe('All ten islands in a row: 3 finished, Frost Isle being built, 6 still locked')
  await show(<JourneyStrip journey={{ ...FROST, nextInSecs: 60 }} />)
  expect(draw).toHaveBeenCalledTimes(1)
  await show(<JourneyStrip journey={GRAND} />)
  expect(text('.journey-count')).toBe('9 of 10 islands finished')
  expect(q('[role="img"]')?.getAttribute('aria-label')).toBe('All ten islands in a row: 9 finished, The Grand Isle being built')
  await show(<JourneyStrip journey={NEW_JOURNEY} />)
  expect(text('.journey-count')).toBe('0 of 10 islands finished')
  expect(draw).toHaveBeenCalledTimes(3)
})

test('a 360px phone: the card never asks for more than its width, the picture keeps a 3:2 shape, and the strip scales to fit (Review Focus 4)', () => {
  const rule = (sel: string, from = appCss) => from.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.*()]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? ''
  // The picture and the words take a column each only when both fit; a 300px column never overflows a narrower card.
  expect(rule('.island-card')).toContain('repeat(auto-fit, minmax(min(300px, 100%), 1fr))')
  expect(rule('.journey-picture svg')).toMatch(/width: 100%;[\s\S]*height: auto;/)
  // On a phone the picture keeps the board's shape at every width (236px tall at 354px wide), not one fixed height that crops
  // the island at wider phones.
  const phone = appCss.slice(appCss.indexOf('@media (max-width: 640px)'))
  const picture = rule('.island-card-waiting', phone)
  expect(picture).toContain('aspect-ratio: 3 / 2')
  expect(picture).toContain('min-height: 0')
  expect(picture).not.toMatch(/(?:^|[^-])height: \d/)
  expect(phone).toMatch(/\.island-count,\s*\.island-line \{\s*display: none;/)
})
