import { afterEach, expect, test } from 'vitest'
import { applyPageZoom, pageZoom } from './pageZoom'

afterEach(() => {
  document.documentElement.style.removeProperty('zoom')
  document.documentElement.style.removeProperty('--zoom')
})

test('phones, tablets and laptops keep their size', () => {
  expect(pageZoom(390, 844)).toBe(1)
  expect(pageZoom(1024, 768)).toBe(1)
  expect(pageZoom(1440, 800)).toBe(1)
})

test('a big screen grows the page with its width and height, whichever runs out first', () => {
  expect(pageZoom(1920, 970)).toBe(1.21)
  expect(pageZoom(2048, 1000)).toBe(1.25)
  expect(pageZoom(2560, 1000)).toBe(1.25)
})

test('never more than 1.6', () => {
  expect(pageZoom(3840, 2000)).toBe(1.6)
})

test('applyPageZoom sets the zoom and --zoom on the page, and clears them at 1', () => {
  applyPageZoom(2048, 1000)
  expect(document.documentElement.style.getPropertyValue('zoom')).toBe('1.25')
  expect(document.documentElement.style.getPropertyValue('--zoom')).toBe('1.25')
  applyPageZoom(1440, 800)
  expect(document.documentElement.style.getPropertyValue('zoom')).toBe('')
  expect(document.documentElement.style.getPropertyValue('--zoom')).toBe('')
})
