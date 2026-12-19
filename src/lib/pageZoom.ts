import { useSyncExternalStore } from 'react'

/**
 * Big screens. The app is laid out for a laptop, so on a bigger screen the page gets wider and the Summary's cards are zoomed up,
 * like the browser's own zoom, by as much as the Summary can grow and still fit on one screen without scrolling. The top bar and
 * the other pages keep their size and only use the extra width.
 *
 * A wide screen (at least 1600 across and half again as wide as it is tall) also gets the wide layout (`data-wide` on the root,
 * see app.css and Summary): two halves side by side, the island over Today and This week at the left, and the timer, the totals
 * and the exams beside the subjects at the right, which makes the Summary about 1680 by 840. Its cards are a touch smaller than
 * the page (cardZoom).
 * Anything else keeps three columns, where the Summary is about 1500 by 1050.
 *
 * The zoom is never below 1 (phones, tablets and laptops keep their size) and never above 1.6. It goes in `--zoom`, which the
 * Summary's grid uses; `--page-max` is the page's width, the layout's own width times the zoom.
 */
const WIDE_MIN_W = 1600
const WIDE_RATIO = 1.5
const WIDE_ROOM = { w: 1680, h: 840 }
const ROOM = { w: 1500, h: 1050 }
const MAX = 1.6
const PAGE = { wide: 1560, narrow: 1180 }
/** On a wide screen the cards sit a little smaller than the page they fill (he found the full scale a bit big, 19 Dec). */
const WIDE_CARDS = 0.94

export function pageLayout(width: number, height: number): { zoom: number; wide: boolean } {
  const wide = width >= WIDE_MIN_W && width / height >= WIDE_RATIO
  const room = wide ? WIDE_ROOM : ROOM
  const z = Math.min(width / room.w, height / room.h, MAX)
  return { zoom: z <= 1 ? 1 : Math.floor(z * 100) / 100, wide }
}

/** The Summary cards' zoom for a page scale: a wide screen's is WIDE_CARDS of it, never under 1; any other screen's is the scale. */
export function cardZoom(scale: number, wide: boolean): number {
  return wide ? Math.max(1, Math.floor(scale * WIDE_CARDS * 100) / 100) : scale
}

/** Who wants to hear when the screen turns wide or narrow (the Summary lays itself out differently: useWide). */
const wideListeners = new Set<() => void>()

export function subscribeWide(listener: () => void): () => void {
  wideListeners.add(listener)
  return () => wideListeners.delete(listener)
}

export function isWide(): boolean {
  return document.documentElement.hasAttribute('data-wide')
}

/** True while the screen is wide (data-wide on the root, set by applyPageZoom). */
export function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, isWide, () => false)
}

export function applyPageZoom(width = window.innerWidth, height = window.innerHeight): void {
  const root = document.documentElement
  const { zoom, wide } = pageLayout(width, height)
  const was = root.hasAttribute('data-wide')
  root.toggleAttribute('data-wide', wide)
  const cards = cardZoom(zoom, wide)
  if (cards === 1) root.style.removeProperty('--zoom')
  else root.style.setProperty('--zoom', String(cards))
  if (zoom === 1 && !wide) root.style.removeProperty('--page-max')
  else root.style.setProperty('--page-max', `${Math.round((wide ? PAGE.wide : PAGE.narrow) * zoom)}px`)
  if (was !== wide) for (const listener of wideListeners) listener()
}

/** Lays out and zooms the page now and again whenever the window changes size. */
export function startPageZoom(): void {
  applyPageZoom()
  window.addEventListener('resize', () => applyPageZoom())
}
