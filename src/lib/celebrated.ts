/**
 * The islands each account has celebrated in this browser (an island's number, 0 for the Sandbar), kept in localStorage as
 * `{ [userId]: number[] }` so one island is celebrated once per account across reloads and polls, and a second account on a shared
 * browser starts clean. An older value (a plain list from before accounts were told apart) counts as empty. Storage can be missing
 * or blocked: reads then give nothing and writes are dropped, and the page keeps its own copy for the visit (see JourneyMoments).
 */
const KEY = 'tidal_celebrated'

function readAll(): Record<string, number[]> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!all || typeof all !== 'object' || Array.isArray(all)) return {}
    return all as Record<string, number[]>
  } catch {
    return {}
  }
}

export function readCelebrated(userId: string): number[] {
  const list = readAll()[userId]
  return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : []
}

export function writeCelebrated(userId: string, islands: Iterable<number>): void {
  try {
    const all = readAll()
    all[userId] = [...new Set(islands)].sort((a, b) => a - b)
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Blocked or full: this visit still remembers.
  }
}

/** Forgets what the account has celebrated (its data was cleared, so finishing the islands again is new). */
export function clearCelebrated(userId: string): void {
  try {
    const all = readAll()
    if (!(userId in all)) return
    delete all[userId]
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Blocked: nothing was kept, or nothing can be changed.
  }
}
