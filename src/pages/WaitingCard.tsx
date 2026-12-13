import { useEffect } from 'react'
import { Ban, Clock, WifiOff } from 'lucide-react'
import { api } from '../lib/api'
import { boot, sessionEnded, signOut } from '../lib/store'
import type { MeReply, User } from '../lib/types'
import { useAfterMount } from '../components/useAfterMount'

const CHECK_MS = 30_000

/**
 * While the account waits: asks the server who this is every 30 seconds while the page is visible (and when it comes back), and
 * once the answer is anything but "pending" boots the page again, which opens Summary (approved), the declined card, or the sign-in
 * card (the session ended). A check that fails for any other reason just waits for the next one.
 */
function useApprovalChecks(): void {
  useEffect(() => {
    let live = true
    let checking = false
    const check = async () => {
      if (checking || document.visibilityState !== 'visible') return
      checking = true
      try {
        const { user } = await api<MeReply>('GET', '/me')
        if (live && user.status !== 'pending') void boot()
      } catch (err) {
        // A 401 means the session is over: to the sign-in card, with the line saying so.
        if (live) sessionEnded(err)
      } finally {
        checking = false
      }
    }
    const id = setInterval(() => void check(), CHECK_MS)
    const onVisible = () => void check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
}

/** The card's text, put in after mount so the live region announces it. */
function Announced({ children }: { children: React.ReactNode }) {
  const shown = useAfterMount(true, false)
  return (
    <div className="status-copy" role="status">
      {shown && children}
    </div>
  )
}

/** The front page's card for an account that is waiting for approval. */
export function WaitingCard({ user }: { user: User }) {
  useApprovalChecks()
  const name = user.displayName?.trim() || user.username
  return (
    <section className="card status-card" aria-labelledby="waiting-title">
      <div className="status-icon">
        <Clock size={24} aria-hidden="true" />
      </div>
      <h3 id="waiting-title">Waiting for approval</h3>
      <Announced>
        <p className="status-lead">Thanks for signing up, {name}.</p>{' '}
        <p className="status-body">
          New sign-ups require admin approval. You will be signed in automatically once your account has been approved. In the meantime, you can view the live preview.
        </p>
      </Announced>
      <div className="status-foot">
        <span>Signed in as {user.username}</span>
        <button type="button" className="link-button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </section>
  )
}

/** The front page's card for an account the owner did not approve. */
export function DeclinedCard() {
  return (
    <section className="card status-card" aria-label="Account not approved">
      <div className="status-icon">
        <Ban size={24} aria-hidden="true" />
      </div>
      <Announced>
        <p className="status-title">This account was not approved.</p>
      </Announced>
      <div className="status-foot">
        <span />
        <button type="button" className="link-button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </section>
  )
}

/** The front page's card when the server cannot be reached while the page is starting. */
export function OfflineCard() {
  return (
    <section className="card status-card" aria-label="Connection lost">
      <div className="status-icon">
        <WifiOff size={24} aria-hidden="true" />
      </div>
      <Announced>
        <p className="status-title">Can’t reach Tidal right now.</p>
      </Announced>
      <button type="button" className="btn btn-primary btn-block" onClick={() => void boot()}>
        Try again
      </button>
    </section>
  )
}
