/**
 * Big screens: the page is laid out for a laptop (about 1500 by 800 of room), so on a bigger screen the whole of it is zoomed up
 * to fill it, like the browser's own zoom: by whichever of the width and the height runs out first, never below 1 (phones,
 * tablets and laptops keep their size) and never above 1.6. The zoom goes on the root element; `--zoom` carries the same number
 * for the few sizes taken from the screen (vh, vw), which a zoom would otherwise make too big.
 */
const ROOM_W = 1500
const ROOM_H = 800
const MAX = 1.6

export function pageZoom(width: number, height: number): number {
  const z = Math.min(width / ROOM_W, height / ROOM_H, MAX)
  return z <= 1 ? 1 : Math.floor(z * 100) / 100
}

export function applyPageZoom(width = window.innerWidth, height = window.innerHeight): void {
  const root = document.documentElement.style
  const z = pageZoom(width, height)
  if (z === 1) {
    root.removeProperty('zoom')
    root.removeProperty('--zoom')
    return
  }
  root.setProperty('zoom', String(z))
  root.setProperty('--zoom', String(z))
}

/** Zooms the page now and again whenever the window changes size. */
export function startPageZoom(): void {
  applyPageZoom()
  window.addEventListener('resize', () => applyPageZoom())
}
