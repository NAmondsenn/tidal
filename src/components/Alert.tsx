import { useId, useRef } from 'react'
import { useScrim } from './Sheet'
import { useModal } from './useModal'

/** A question with two answers. Focus starts on Cancel, so Enter never confirms by accident; Escape and a click outside cancel. */
export function Alert({ title, message, confirmLabel, danger, onConfirm, onCancel }: {
  title: string
  message?: string
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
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
        <div className="alert-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
