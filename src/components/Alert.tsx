import { useId, useRef, type ReactNode } from 'react'
import { useScrim } from './Sheet'
import { useModal } from './useModal'

/**
 * A question with two answers. Focus starts on Cancel, so Enter never confirms by accident; Escape and a click outside cancel.
 * `children` (a field the answer needs) go between the message and the buttons, and then the alert leaves the focus to them.
 */
export function Alert({ title, message, confirmLabel, danger, confirmDisabled, onConfirm, onCancel, children }: {
  title: string
  message?: string
  confirmLabel: string
  danger?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  children?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const messageId = useId()
  useModal(ref, onCancel)
  const scrim = useScrim(onCancel)
  return (
    <div className="scrim scrim-alert" {...scrim}>
      <div
        className="alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        tabIndex={-1}
        ref={ref}
      >
        <h2 id={titleId}>{title}</h2>
        {message && <p id={messageId}>{message}</p>}
        {children}
        <div className="alert-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus={!children}>
            Cancel
          </button>
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} disabled={confirmDisabled} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
