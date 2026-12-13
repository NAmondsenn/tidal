/**
 * The admin's waiting count lives in the shell, which asks for it when the shell opens, on each page change and when the window
 * is back. A page that changes who is waiting (the admin page, on Approve, Decline and Delete) calls `refreshWaiting` so that
 * the header's badge follows at once.
 */
const listeners = new Set<() => void>()

/** The shell listens here; returns the way to stop. */
export function onRefreshWaiting(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Asks the shell to read the waiting count again now. */
export function refreshWaiting(): void {
  listeners.forEach((listener) => listener())
}
