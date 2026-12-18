import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../lib/api'
import { approveConnect, cancelConnect, leave, readConnect, type ConnectAppId, type ConnectMark, type ConnectRequest } from '../lib/connect'
import { sessionEnded, signOut, useApp, type Phase } from '../lib/store'
import { Brand } from '../components/Brand'
import { useAfterMount } from '../components/useAfterMount'
import { useGoogleOffered } from '../components/useGoogleOffered'
import { clearAddressMessage, messageFromAddress } from './FrontPage'
import { SignInCard, type Mode } from './SignInCard'
import { OfflineCard } from './WaitingCard'
import blankIcon from '../assets/apps/blank.svg'
import flashcardsIcon from '../assets/apps/flashcards.svg'
import notesIcon from '../assets/apps/notes.svg'

const FAILED = "That didn't work. Try again."

/** What GET /api/connect answered while the page was in `phase`: the answer is only good for that phase (a sign-in changes what `auto` means). */
type Read = { phase: Phase; request: ConnectRequest | null } | { phase: Phase; failed: true }

/** Each app's own icon (the same as its site's), so that the card shows which app is asking. */
const APP_ICONS: Record<ConnectAppId, string> = { notes: notesIcon, flashcards: flashcardsIcon, blank: blankIcon }

function AppRow({ app }: { app: ConnectRequest['app'] }) {
  return (
    <div className="connect-app">
      <img className="connect-app-icon" src={APP_ICONS[app.id]} alt="" width={40} height={40} data-app={app.id} />
      <span className="connect-app-name">{app.name}</span>
    </div>
  )
}

/** A card with one line of words and what can be done next. */
function Message({ label, children, action }: { label: string; children: React.ReactNode; action?: React.ReactNode }) {
  const shown = useAfterMount(true, false)
  return (
    <section className="card status-card" aria-label={label}>
      <div className="status-copy" role="status">
        {shown && children}
      </div>
      {action}
    </section>
  )
}

function Frame({ children }: { children?: React.ReactNode }) {
  return (
    <div className="front connect">
      <header className="topbar">
        <Brand />
      </header>
      <main className="connect-main">{children}</main>
    </div>
  )
}

/**
 * What the browser shows while an app (Notes, GetFlashed, Blank) is signing in through Tidal: a card for what the person needs next,
 * in the front page's place. The server decides when the code goes to the app without a tap (`auto`); the page only follows it.
 */
export function ConnectPage({ mark, onDone }: { mark: ConnectMark; onDone: () => void }) {
  const { phase, user, notice } = useApp()
  const google = useGoogleOffered()
  const [read, setRead] = useState<Read | null>(null)
  const [retry, setRetry] = useState(0)
  const [modeChoice, setModeChoice] = useState<Mode | null>(null)
  const [fromAddress] = useState(messageFromAddress)
  const [expired, setExpired] = useState(false)
  const [handing, setHanding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const startedGoogle = useRef(false)
  const triedAuto = useRef<ConnectRequest | null>(null)

  useEffect(clearAddressMessage, [])

  // The request is read again whenever the phase changes: a sign-in made here re-signs the server's cookie, and `auto` is read from the new one.
  useEffect(() => {
    if (mark === 'invalid' || phase === 'offline' || phase === 'loading') return
    let live = true
    readConnect().then(
      (request) => live && setRead({ phase, request }),
      () => live && setRead({ phase, failed: true }),
    )
    return () => {
      live = false
    }
  }, [mark, phase, retry])

  const current = read && read.phase === phase ? read : null
  const request = current && 'request' in current ? current.request : null
  const messages = [fromAddress, notice].filter((m): m is string => !!m)

  /** Runs an approve or cancel: a 404 means the request is gone, a 401 ends the session, anything else keeps the card. */
  async function go(action: () => Promise<void>, automatic = false) {
    setBusy(true)
    setHanding(automatic)
    setError('')
    try {
      await action()
    } catch (err) {
      setHanding(false)
      setBusy(false)
      if (err instanceof ApiError && err.status === 404) setExpired(true)
      else if (!sessionEnded(err)) setError(FAILED)
    }
  }

  // Signed in, and the server says this sign-in was made for this request: the code goes to the app without a tap, once per answer.
  useEffect(() => {
    if (!request?.auto || (phase !== 'pending' && phase !== 'ready')) return
    if (triedAuto.current === request) return
    triedAuto.current = request
    void go(approveConnect, true)
  }, [request, phase])

  // An app that asked for Google goes straight there, unless the person has just come back from a Google failure or a signed-out notice.
  useEffect(() => {
    // Once this page has shown a signed-in card, signing out (Use another account) is a choice: it shows the sign-in card, not Google.
    if (phase !== 'signedOut' && phase !== 'loading') startedGoogle.current = true
    if (startedGoogle.current || phase !== 'signedOut' || mark !== 'pending' || request?.via !== 'google' || !google || messages.length > 0) return
    startedGoogle.current = true
    leave.to('/auth/google/start')
  })

  if (mark === 'invalid' || expired || (current && 'request' in current && request === null)) {
    return (
      <Frame>
        <Message
          label="Link expired"
          action={
            <button type="button" className="btn btn-primary btn-block" onClick={onDone}>
              Open Tidal
            </button>
          }
        >
          <h3 className="status-title">This sign-in link has expired</h3>
          <p className="status-body">Go back to the app and sign in again.</p>
        </Message>
      </Frame>
    )
  }
  if (phase === 'offline') {
    return (
      <Frame>
        <OfflineCard />
      </Frame>
    )
  }
  if (current && 'failed' in current) {
    return (
      <Frame>
        <Message
          label="Could not read the sign-in"
          action={
            <button type="button" className="btn btn-primary btn-block" onClick={() => setRetry((n) => n + 1)}>
              Try again
            </button>
          }
        >
          <p className="status-title">{FAILED}</p>
        </Message>
      </Frame>
    )
  }
  if (!request) {
    return (
      <Frame>
        <section className="card status-card" aria-hidden="true" />
      </Frame>
    )
  }

  const name = request.app.name
  const cancel = (
    <button type="button" className="link-button" disabled={busy} onClick={() => void go(cancelConnect)}>
      Cancel
    </button>
  )
  const failure = (
    <div className="form-error" role="alert">
      {error}
    </div>
  )

  if (phase === 'signedOut') {
    const mode = modeChoice ?? (request.via === 'signup' ? 'create' : 'signin')
    return (
      <Frame>
        <AppRow app={request.app} />
        <SignInCard
          mode={mode}
          onMode={setModeChoice}
          messages={messages}
          focusRequest={0}
          title={mode === 'create' ? `Create a Tidal account to continue to ${name}` : `Sign in to continue to ${name}`}
          intro={`${name} uses your Tidal account.`}
        />
        <div className="connect-foot">
          {cancel}
          {failure}
        </div>
      </Frame>
    )
  }

  if (phase === 'declined') {
    return (
      <Frame>
        <AppRow app={request.app} />
        <Message
          label="Account not approved"
          action={
            <div className="connect-actions">
              <button type="button" className="btn btn-primary btn-block" onClick={() => void signOut()}>
                Use another account
              </button>
              {cancel}
              {failure}
            </div>
          }
        >
          <p className="status-title">This account was not approved.</p>
        </Message>
      </Frame>
    )
  }

  if (handing) {
    return (
      <Frame>
        <AppRow app={request.app} />
        <Message label={`Going to ${name}`}>
          <p className="status-title">Taking you to {name}…</p>
        </Message>
      </Frame>
    )
  }

  const who = user?.displayName?.trim() || user?.username || ''
  return (
    <Frame>
      <AppRow app={request.app} />
      <section className="card status-card" aria-labelledby="connect-title">
        <h3 id="connect-title">
          Continue to {name} as {who}
        </h3>
        <div className="connect-actions">
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void go(approveConnect)}>
            Continue
          </button>
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void signOut()}>
            Use another account
          </button>
          {cancel}
          {failure}
        </div>
      </section>
    </Frame>
  )
}
