import { afterEach, expect, test } from 'vitest'
import { applyPageZoom, pageLayout } from './pageZoom'

const root = document.documentElement
afterEach(() => {
  root.style.removeProperty('zoom')
  root.style.removeProperty('--zoom')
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

test('applyPageZoom sets the zoom, --zoom and data-wide on the page, and clears them', () => {
  applyPageZoom(2000, 1030)
  expect(root.style.getPropertyValue('zoom')).toBe('1.19')
  expect(root.style.getPropertyValue('--zoom')).toBe('1.19')
  expect(root.hasAttribute('data-wide')).toBe(true)
  applyPageZoom(1440, 800)
  expect(root.style.getPropertyValue('zoom')).toBe('')
  expect(root.style.getPropertyValue('--zoom')).toBe('')
  expect(root.hasAttribute('data-wide')).toBe(false)
})
