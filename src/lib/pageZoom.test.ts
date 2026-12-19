import { afterEach, expect, test } from 'vitest'
import { applyPageZoom, cardZoom, isWide, pageLayout, subscribeWide } from './pageZoom'

const root = document.documentElement
afterEach(() => {
  root.style.removeProperty('zoom')
  root.style.removeProperty('--zoom')
  root.style.removeProperty('--page-max')
  root.removeAttribute('data-wide')
})

test('phones, tablets and laptops keep their size and their three columns', () => {
  expect(pageLayout(390, 844)).toEqual({ zoom: 1, wide: false })
  expect(pageLayout(1024, 768)).toEqual({ zoom: 1, wide: false })
  expect(pageLayout(1440, 800)).toEqual({ zoom: 1, wide: false })
})

test('a wide screen gets four columns, zoomed so the Summary fills the width and still fits the height', () => {
  expect(pageLayout(2000, 1030)).toEqual({ zoom: 1.19, wide: true })
  expect(pageLayout(1920, 970)).toEqual({ zoom: 1.14, wide: true })
  expect(pageLayout(2048, 1000)).toEqual({ zoom: 1.19, wide: true })
  expect(pageLayout(2560, 1440)).toEqual({ zoom: 1.52, wide: true })
  expect(pageLayout(1600, 900)).toEqual({ zoom: 1, wide: true })
})

test('a big screen that is not wide keeps three columns and zooms only as far as the Summary fits', () => {
  expect(pageLayout(1600, 1400)).toEqual({ zoom: 1.06, wide: false })
  expect(pageLayout(1599, 900)).toEqual({ zoom: 1, wide: false })
})

test('never more than 1.6', () => {
  expect(pageLayout(3840, 2160).zoom).toBe(1.6)
})

test('applyPageZoom widens the page and sets --zoom for the Summary, without zooming the whole page, and clears them', () => {
  applyPageZoom(2000, 1030)
  expect(root.style.getPropertyValue('zoom')).toBe('')
  expect(root.style.getPropertyValue('--zoom')).toBe('1.11')
  expect(root.style.getPropertyValue('--page-max')).toBe('1856px')
  expect(root.hasAttribute('data-wide')).toBe(true)
  applyPageZoom(1600, 1400)
  expect(root.style.getPropertyValue('--zoom')).toBe('1.06')
  expect(root.style.getPropertyValue('--page-max')).toBe('1251px')
  expect(root.hasAttribute('data-wide')).toBe(false)
  applyPageZoom(1600, 900)
  expect(root.style.getPropertyValue('--zoom')).toBe('')
  expect(root.style.getPropertyValue('--page-max')).toBe('1560px')
  applyPageZoom(1440, 800)
  expect(root.style.getPropertyValue('--zoom')).toBe('')
  expect(root.style.getPropertyValue('--page-max')).toBe('')
  expect(root.hasAttribute('data-wide')).toBe(false)
})

test('on a wide screen the cards are a little smaller than the page scale (x0.94, never under 1); elsewhere they keep it', () => {
  expect(cardZoom(1.19, true)).toBe(1.11)
  expect(cardZoom(1.32, true)).toBe(1.24)
  expect(cardZoom(1.01, true)).toBe(1)
  expect(cardZoom(1, true)).toBe(1)
  expect(cardZoom(1.06, false)).toBe(1.06)
})

test('subscribers hear when the screen turns wide or narrow', () => {
  let heard = 0
  const stop = subscribeWide(() => heard++)
  applyPageZoom(2000, 1030)
  expect(isWide()).toBe(true)
  applyPageZoom(1440, 800)
  expect(isWide()).toBe(false)
  stop()
  applyPageZoom(2000, 1030)
  expect(heard).toBe(2)
})
