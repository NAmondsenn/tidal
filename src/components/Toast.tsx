import { useApp } from '../lib/store'

/** The one message at a time (the store clears it after four seconds). The live region is always on the page, so a new message is read out. */
export function Toast() {
  const { toast } = useApp()
  return (
    <div className="toast-host" role="status">
      {toast && (
        <div className="toast" key={toast.id}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
