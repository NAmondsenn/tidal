import { useId, useRef, type MouseEvent, type ReactNode } from 'react'
import { useModal } from './useModal'

/** The dark scrim behind a dialog: a click on the scrim itself (not one that began inside the dialog and ended on it) closes. */
export function useScrim(onClose: () => void) {
  const startedInside = useRef(false)
  return {
    onMouseDown: (e: MouseEvent<HTMLElement>) => {
      startedInside.current = e.target !== e.currentTarget
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const inside = startedInside.current
      startedInside.current = false
      if (e.target === e.currentTarget && !inside) onClose()
    },
  }
}

/** A sheet: a centred card (560px at most), a bottom sheet on a phone. `left` and `right` are the actions in its bar. */
export function Sheet({ title, left, right, onClose, children }: {
  title: string
  left?: ReactNode
  right?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useModal(ref, onClose)
  const scrim = useScrim(onClose)
  return (
    <div className="scrim" {...scrim}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <div className="sheet-bar">
          <div className="sheet-side">{left}</div>
          <h2 id={titleId}>{title}</h2>
          <div className="sheet-side sheet-side-right">{right}</div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}
