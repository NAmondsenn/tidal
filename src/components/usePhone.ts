import { useSyncExternalStore } from 'react'

/** The phone layout: one column with the tab bar at the bottom (the CSS uses the same width). */
export const PHONE_QUERY = '(max-width: 640px)'

const supported = () => typeof matchMedia === 'function'

function subscribe(listener: () => void): () => void {
  if (!supported()) return () => {}
  const list = matchMedia(PHONE_QUERY)
  list.addEventListener?.('change', listener)
  return () => list.removeEventListener?.('change', listener)
}

/** Whether the screen is phone-wide right now, and again when it turns (or the window is resized across the line). */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => supported() && matchMedia(PHONE_QUERY).matches)
}
