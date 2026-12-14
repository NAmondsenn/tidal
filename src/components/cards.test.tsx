import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, type ReactNode } from 'react'
import { TodayCard } from './TodayCard'
import { WeekStrip } from './WeekStrip'
import { TotalsCard } from './TotalsCard'
import { Ring } from './Ring'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})
const show = (node: ReactNode) => act(async () => root.render(node))

test('Ring draws the share of the goal, never more than a full circle, and says the true percentage', async () => {
  await show(<Ring fraction={3.37} />)
  expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('Daily goal: 337 percent')
  expect(host.querySelector('svg text')?.textContent).toBe('337%')
  const arc = host.querySelectorAll('circle')[1]
  expect(Number(arc.getAttribute('stroke-dashoffset') ?? 0)).toBe(0)
  await show(<Ring fraction={0.25} />)
  const circumference = 2 * Math.PI * 46
  const quarter = host.querySelectorAll('circle')[1]
  expect(Number(quarter.getAttribute('stroke-dashoffset'))).toBeCloseTo(circumference * 0.75, 1)
})

test('TodayCard shows the time, the goal and the ring', async () => {
  await show(<TodayCard todaySecs={6 * 3600 + 44 * 60} goalSecs={7200} />)
  expect(host.textContent).toContain('TODAY')
  expect(host.textContent).toContain('6h 44m')
  expect(host.textContent).toContain('/ 2h')
  expect(host.textContent).toContain('337%')
})

test('TodayCard with no goal set does not divide by zero', async () => {
  await show(<TodayCard todaySecs={600} goalSecs={0} />)
  expect(host.textContent).toContain('0%')
})

test('WeekStrip marks goal days, today and the days to come, and hides Review unless it is given', async () => {
  await show(<WeekStrip days={[7200, 600, 9000, 0, 0, 0, 0]} goalSecs={7200} todayIndex={2} />)
  const cells = [...host.querySelectorAll('.week-day')]
  expect(cells).toHaveLength(7)
  expect(cells.map((c) => c.textContent)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S'])
  expect(cells.map((c) => c.classList.contains('met'))).toEqual([true, false, true, false, false, false, false])
  expect(cells.map((c) => c.classList.contains('future'))).toEqual([false, false, false, true, true, true, true])
  expect(cells[2].classList.contains('today')).toBe(true)
  expect(host.textContent).toContain('THIS WEEK')
  expect(host.textContent).toContain('4h 40m')
  expect(host.textContent).toContain('2 of 7')
  expect(host.textContent).not.toContain('Review')
})

test('WeekStrip shows Review when it has somewhere to go', async () => {
  const onReview = vi.fn()
  await show(<WeekStrip days={[0, 0, 0, 0, 0, 0, 0]} goalSecs={7200} todayIndex={0} onReview={onReview} />)
  const review = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Review')!
  await act(async () => { review.click() })
  expect(onReview).toHaveBeenCalledTimes(1)
})

test('TotalsCard shows three numbers, and the islands row only when it is given a number', async () => {
  await show(<TotalsCard totalSecs={36 * 3600 + 300} streakDays={2} weeksActive={7} />)
  expect(host.textContent).toContain('36h 5m')
  expect(host.textContent).toContain('2 days')
  expect(host.textContent).toContain('Weeks active')
  expect(host.textContent).not.toContain('Islands finished')
  await show(<TotalsCard totalSecs={0} streakDays={1} weeksActive={0} islandsFinished={3} />)
  expect(host.textContent).toContain('1 day')
  expect(host.textContent).not.toContain('1 days')
  expect(host.textContent).toContain('Islands finished')
})

test('TodayCard puts the island boost line in place of the status: earned in the accent, needing timer time muted', async () => {
  await show(<TodayCard todaySecs={3 * 3600} goalSecs={7200} showStatus boost={{ text: '+15 min island boost', earned: true }} />)
  expect(host.querySelector('.today-status')?.textContent).toBe('+15 min island boost')
  expect(host.querySelector('.today-status')?.classList.contains('met')).toBe(true)
  expect(host.textContent).not.toContain('Goal reached')
  await show(<TodayCard todaySecs={3 * 3600} goalSecs={7200} showStatus boost={{ text: 'The boost needs timer time', earned: false }} />)
  expect(host.querySelector('.today-status')?.textContent).toBe('The boost needs timer time')
  expect(host.querySelector('.today-status')?.classList.contains('met')).toBe(false)
  // Without the status (the front page) the boost line still shows; with neither, nothing does.
  await show(<TodayCard todaySecs={3 * 3600} goalSecs={7200} boost={{ text: '+15 min island boost', earned: true }} />)
  expect(host.querySelector('.today-status')?.textContent).toBe('+15 min island boost')
  await show(<TodayCard todaySecs={3 * 3600} goalSecs={7200} boost={null} />)
  expect(host.querySelector('.today-status')).toBeNull()
})
