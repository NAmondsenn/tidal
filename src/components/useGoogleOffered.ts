import { useEffect, useState } from 'react'
import { api } from '../lib/api'

/** Whether the server offers Google sign-in at all (it is set up), from GET /auth-options. Until it answers, or if it fails, it doesn't. */
export function useGoogleOffered(): boolean {
  const [offered, setOffered] = useState(false)
  useEffect(() => {
    let live = true
    api<{ google?: boolean }>('GET', '/auth-options')
      .then((options) => live && setOffered(options.google === true))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return offered
}
