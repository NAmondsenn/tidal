/**
 * The island and upgrades the island card last showed each account in this browser, kept in localStorage as
 * `{ [userId]: { island, upgrades } }`, so the card can drop in the pieces that are new since (see IslandCard). A second account on
 * a shared browser keeps its own. Storage can be missing or blocked, or hold something else: reads then give nothing and writes are
 * dropped, so the card simply shows no drop-in.
 */
const KEY = 'tidal_seen_pieces'

export interface SeenPieces {
  island: number
  upgrades: number
  /** When (ms) it was written; missing in records from before it was kept. The session moment counts the sessions since. */
  at?: number
  /** The journey's counted study (seconds) it showed, so the session moment can say how much of the time since counted. */
  counted?: number
}

function readAll(): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!all || typeof all !== 'object' || Array.isArray(all)) return {}
    return all as Record<string, unknown>
  } catch {
    return {}
  }
}

export function readSeen(userId: string): SeenPieces | null {
  const seen = readAll()[userId] as Partial<SeenPieces> | undefined
  if (!seen || typeof seen !== 'object' || !Number.isInteger(seen.island) || !Number.isInteger(seen.upgrades)) return null
  const kept: SeenPieces = { island: seen.island!, upgrades: seen.upgrades! }
  if (typeof seen.at === 'number') kept.at = seen.at
  if (typeof seen.counted === 'number' && Number.isFinite(seen.counted)) kept.counted = seen.counted
  return kept
}

export function writeSeen(userId: string, seen: SeenPieces): void {
  try {
    const all = readAll()
    all[userId] = { island: seen.island, upgrades: seen.upgrades, at: Date.now(), ...(seen.counted === undefined ? {} : { counted: seen.counted }) }
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Blocked or full: the next visit shows no drop-in.
  }
}

/** Forgets what the card last showed the account. */
export function clearSeen(userId: string): void {
  try {
    const all = readAll()
    if (!(userId in all)) return
    delete all[userId]
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Blocked: nothing was kept, or nothing can be changed.
  }
}
