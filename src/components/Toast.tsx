import { useApp } from '../lib/store'
import { usePhone } from './usePhone'

/**
 * The one message at a time (the store clears it after four seconds). The live region is always on the page, so a new message is
 * read out. It sits above the tab bar where there is one: signed in, on a phone.
 */
export function Toast() {
  const { toast, phase } = useApp()
  const phone = usePhone()
  return (
    <div className={phase === 'ready' && phone ? 'toast-host above-tabbar' : 'toast-host'} role="status">
      {toast && (
        <div className="toast" key={toast.id}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
