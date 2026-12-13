import { useEffect, useState } from 'react'

/**
 * `value` once the component has mounted (and whenever it changes after), and `before` on the first render. A screen reader announces
 * text that is put into a live region that is already on the page, not text that was there when the page arrived: this is how a
 * notice that is known at mount ("You were signed out.", a waiting account's message) is still announced.
 */
export function useAfterMount<T>(value: T, before: T): T {
  const [shown, setShown] = useState(before)
  useEffect(() => setShown(value), [value])
  return shown
}
