import { useEffect, type RefObject } from 'react'

/** How far past a hidden edge a chip is brought into view, clear of the fade there (app.css). */
const CLEAR = 56

/**
 * A row of chips that scrolls sideways (the timer on a wide screen). While chips hide past an edge the row carries
 * `data-more-left` or `data-more-right` (app.css fades that edge), the mouse wheel moves it sideways until it reaches an
 * end, and the chosen chip is brought into view. A row that fits, or wraps, is left alone. `count` is how many chips it has.
 */
export function useChipRow(ref: RefObject<HTMLElement | null>, chosen: string | null, count: number): void {
  useEffect(() => {
    const row = ref.current
    if (!row) return
    const mark = () => {
      const max = row.scrollWidth - row.clientWidth
      row.toggleAttribute('data-more-left', max > 1 && row.scrollLeft > 1)
      row.toggleAttribute('data-more-right', max > 1 && row.scrollLeft < max - 1)
    }
    const wheel = (e: WheelEvent) => {
      const max = row.scrollWidth - row.clientWidth
      if (max <= 1 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      const to = Math.min(max, Math.max(0, row.scrollLeft + (e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY)))
      if (to === row.scrollLeft) return
      e.preventDefault()
      row.scrollLeft = to
      mark()
    }
    mark()
    row.addEventListener('scroll', mark, { passive: true })
    row.addEventListener('wheel', wheel, { passive: false })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(mark)
    resize?.observe(row)
    return () => {
      row.removeEventListener('scroll', mark)
      row.removeEventListener('wheel', wheel)
      resize?.disconnect()
    }
  }, [ref, count])

  useEffect(() => {
    const row = ref.current
    const chip = row?.querySelector<HTMLElement>('.chip.on')
    if (!row || !chip) return
    const max = row.scrollWidth - row.clientWidth
    if (max <= 1) return
    const start = chip.offsetLeft
    const end = start + chip.offsetWidth
    if (start < row.scrollLeft) row.scrollLeft = Math.max(0, start - CLEAR)
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.min(max, end - row.clientWidth + CLEAR)
  }, [ref, chosen, count])
}
