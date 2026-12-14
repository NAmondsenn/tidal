import { useEffect, useState } from 'react'
import { api } from './api'
import type { Preview, PreviewReply } from './types'

const REFRESH_MS = 30_000

/** The public numbers, read now and again every 30 seconds while the page is visible (and when it comes back). */
export function usePreview(): { preview: Preview | null; failed: boolean } {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const load = async () => {
      try {
        const reply = await api<PreviewReply>('GET', '/preview')
        if (!reply.preview) throw new Error('No preview.')
        if (live) {
          setPreview({ ...reply.preview, journey: reply.journey })
          setFailed(false)
        }
      } catch {
        // Keeps what it has; the next read tries again.
        if (live) setFailed(true)
      }
    }
    const refresh = () => {
      if (document.visibilityState === 'visible') void load()
    }
    void load()
    const id = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return { preview, failed }
}
