import { afterEach, beforeEach, expect, test } from 'vitest'
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useChipRow } from './useChipRow'

const IDS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']

function Row({ chosen }: { chosen: string | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useChipRow(ref, chosen, IDS.length)
  return (
    <div ref={ref} className="chips">
      {IDS.map((id) => (
        <button key={id} type="button" className={id === chosen ? 'chip on' : 'chip'} data-id={id} />
      ))}
    </div>
  )
}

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

/** Gives the row a layout jsdom does not have: `width` of chips in a box `box` wide, scrolled to `left`. */
function lay(row: HTMLElement, width: number, box: number) {
  let left = 0
  Object.defineProperty(row, 'scrollWidth', { configurable: true, get: () => width })
  Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => box })
  Object.defineProperty(row, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => { left = v } })
  row.querySelectorAll<HTMLElement>('.chip').forEach((chip, i) => {
    Object.defineProperty(chip, 'offsetLeft', { configurable: true, get: () => i * 107 })
    Object.defineProperty(chip, 'offsetWidth', { configurable: true, get: () => 99 })
  })
}

const row = () => host.querySelector<HTMLElement>('.chips')!
const scroll = () => act(async () => { row().dispatchEvent(new Event('scroll')) })

test('a row wider than its box is marked where chips hide past an edge, and not once it fits', async () => {
  await act(async () => root.render(<Row chosen="c1" />))
  lay(row(), 748, 538)
  await scroll()
  expect(row().hasAttribute('data-more-right')).toBe(true)
  expect(row().hasAttribute('data-more-left')).toBe(false)
  row().scrollLeft = 105
  await scroll()
  expect([row().hasAttribute('data-more-left'), row().hasAttribute('data-more-right')]).toEqual([true, true])
  row().scrollLeft = 210
  await scroll()
  expect([row().hasAttribute('data-more-left'), row().hasAttribute('data-more-right')]).toEqual([true, false])
  lay(row(), 538, 538)
  await scroll()
  expect([row().hasAttribute('data-more-left'), row().hasAttribute('data-more-right')]).toEqual([false, false])
})

test('the mouse wheel moves an overflowing row sideways, stopping at its ends, and leaves a row that fits alone', async () => {
  await act(async () => root.render(<Row chosen="c1" />))
  lay(row(), 748, 538)
  const wheel = (deltaY: number) => {
    const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
    row().dispatchEvent(e)
    return e.defaultPrevented
  }
  expect(wheel(100)).toBe(true)
  expect(row().scrollLeft).toBe(100)
  expect(wheel(500)).toBe(true)
  expect(row().scrollLeft).toBe(210)
  // At the end the page gets the wheel back.
  expect(wheel(100)).toBe(false)
  lay(row(), 538, 538)
  expect(wheel(100)).toBe(false)
  expect(row().scrollLeft).toBe(0)
})

test('the chosen chip is scrolled into view when it sits past an edge', async () => {
  await act(async () => root.render(<Row chosen="c1" />))
  lay(row(), 748, 538)
  // c7 starts at 642 and ends at 741, past the right edge of a 538 box: the row goes as far as it can (748 - 538).
  await act(async () => root.render(<Row chosen="c7" />))
  expect(row().scrollLeft).toBe(210)
  await act(async () => root.render(<Row chosen="c2" />))
  expect(row().scrollLeft).toBe(107 - 56)
})
