/**
 * The islands this browser has celebrated (an island's number, 0 for the Sandbar), kept in localStorage so one island is celebrated
 * once across reloads, polls and edits. Storage can be missing or blocked: reads then give nothing and writes are dropped, and the
 * page keeps its own copy for the visit (see JourneyMoments).
 */
const KEY = 'tidal_celebrated'

export function readCelebrated(): number[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : []
  } catch {
    return []
  }
}

export function writeCelebrated(islands: Iterable<number>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set(islands)].sort((a, b) => a - b)))
  } catch {
    // Blocked or full: this visit still remembers.
  }
}
