import { useEffect, useRef, type RefObject } from 'react'

// The dialogs that are open, the newest last: only the newest answers Escape, so an alert over a sheet closes alone.
const open: symbol[] = []

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * What every dialog does: Escape closes the newest one, focus moves into it (unless something inside already took it, such as an
 * autofocused field) and goes back to what had it when it closes, and Tab stays inside it.
 */
export function useModal(ref: RefObject<HTMLElement | null>, onClose: () => void): void {
  const close = useRef(onClose)
  close.current = onClose
  // Read while rendering, before the dialog's own fields (autofocus) have taken focus from what opened it.
  const openerRef = useRef<HTMLElement | null | undefined>(undefined)
  if (openerRef.current === undefined) openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  useEffect(() => {
    const id = Symbol('dialog')
    const opener = openerRef.current
    open.push(id)
    const node = ref.current
    if (node && !node.contains(document.activeElement)) node.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close.current()
      } else if (e.key === 'Tab' && node) {
        const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
        if (items.length === 0) {
          e.preventDefault()
          return
        }
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        if (e.shiftKey && (active === first || active === node)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const at = open.indexOf(id)
      if (at >= 0) open.splice(at, 1)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [ref])
}
