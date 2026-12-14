import { useId, useRef, type ReactNode } from 'react'
import { useModal } from './useModal'

/**
 * The frame of the overlays that tell the journey's story (the celebration, the walkthrough and the intro): a dark scrim over the
 * whole page, above sheets and the tab bar, and a modal card on it. Focus moves in and returns when it closes; Escape calls
 * `onClose`. `still` is reduced motion: the stylesheet then holds every animation at its end. `children` is given the id of the
 * heading that names the dialog.
 */
export function Moment({ className, still, onClose, children }: {
  className: string
  still: boolean
  onClose: () => void
  children: (titleId: string) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useModal(ref, onClose)
  return (
    <div className="scrim moment-scrim">
      <div className={`moment ${className}${still ? ' is-still' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        {children(titleId)}
      </div>
    </div>
  )
}
