/** The page's own paths (the server serves index.html at each of them). History only: no hash, no library. */
import { useSyncExternalStore } from 'react'

export type Path = '/' | '/stats' | '/exams' | '/settings' | '/admin' | '/map'

const PATHS: readonly string[] = ['/', '/stats', '/exams', '/settings', '/admin', '/map']
const listeners = new Set<() => void>()

/** The current path, without a trailing slash; one the page does not have counts as the Summary. */
function current(): Path {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  return (PATHS.includes(path) ? path : '/') as Path
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

export function usePath(): Path {
  return useSyncExternalStore(subscribe, current)
}

/** Goes to a path of the page, adding a history entry (the back button returns). The same path again does nothing. */
export function navigate(path: Path): void {
  if (path === current() && window.location.pathname === path) return
  window.history.pushState(null, '', path)
  listeners.forEach((l) => l())
}

/** Goes to a path of the page in place of the current entry (the back button does not return to the one left). */
export function redirect(path: Path): void {
  window.history.replaceState(null, '', path)
  listeners.forEach((l) => l())
}
