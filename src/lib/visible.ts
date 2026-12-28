import { useSyncExternalStore } from 'react'

const onVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}

/** Whether the page is on screen (not a hidden tab or a locked phone); a component using it draws again as soon as that changes. */
export const usePageVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState === 'visible')
