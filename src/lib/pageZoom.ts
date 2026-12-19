/**
 * Big screens. The app is laid out for a laptop, so on a bigger screen the page gets wider and the Summary's cards are zoomed up,
 * like the browser's own zoom, by as much as the Summary can grow and still fit on one screen without scrolling. The top bar and
 * the other pages keep their size and only use the extra width.
 *
 * A wide screen (at least 1600 across and half again as wide as it is tall) also gets the wide layout: four columns, with the
 * exams and subjects stacked at the right (`data-wide` on the root, see app.css), which makes the Summary about 1680 by 840.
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

export function pageLayout(width: number, height: number): { zoom: number; wide: boolean } {
  const wide = width >= WIDE_MIN_W && width / height >= WIDE_RATIO
  const room = wide ? WIDE_ROOM : ROOM
  const z = Math.min(width / room.w, height / room.h, MAX)
  return { zoom: z <= 1 ? 1 : Math.floor(z * 100) / 100, wide }
}

export function applyPageZoom(width = window.innerWidth, height = window.innerHeight): void {
  const root = document.documentElement
  const { zoom, wide } = pageLayout(width, height)
  root.toggleAttribute('data-wide', wide)
  if (zoom === 1) root.style.removeProperty('--zoom')
  else root.style.setProperty('--zoom', String(zoom))
  if (zoom === 1 && !wide) root.style.removeProperty('--page-max')
  else root.style.setProperty('--page-max', `${Math.round((wide ? PAGE.wide : PAGE.narrow) * zoom)}px`)
}

/** Lays out and zooms the page now and again whenever the window changes size. */
export function startPageZoom(): void {
  applyPageZoom()
  window.addEventListener('resize', () => applyPageZoom())
}
