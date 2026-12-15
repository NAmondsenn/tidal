import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, SOMETHING_WRONG, api } from '../lib/api'
import { boot } from '../lib/store'
import { PasswordField } from '../components/PasswordField'
import { useAfterMount } from '../components/useAfterMount'
import { useGoogleOffered } from '../components/useGoogleOffered'
import { CreateAccount } from './CreateAccount'

export type Mode = 'signin' | 'create'

interface Props {
  mode: Mode
  onMode: (mode: Mode) => void
  /** Lines to show above the form (why the person is here: signed out, a Google sign-in that did not work). */
  messages: string[]
  /** Counts up each time the header asks for the card; the first field is focused and the card scrolled into view. */
  focusRequest: number
  /** The card's heading; the front page's own by default. */
  title?: string
  /** The line under the heading; the front page's own by default. */
  intro?: string
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285f4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.5z" />
      <path fill="#34a853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3A11.5 11.5 0 0 0 12 23.5z" />
      <path fill="#fbbc05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4l3.8-3z" />
      <path fill="#ea4335" d="M12 4.6c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 6.8l3.8 3c.9-2.8 3.4-5.2 6.4-5.2z" />
    </svg>
  )
}

/** The username and password form. A refused sign-in shows the server's message, clears the password and puts the cursor back in it; a failure that is not a refusal (no connection, too many tries) keeps the password. */
function SignInForm() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const passwordInput = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('POST', '/login', { username: username.trim(), password })
    } catch (err) {
      setError(err instanceof Error ? err.message : SOMETHING_WRONG)
      setBusy(false)
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setPassword('')
        passwordInput.current?.focus()
      }
      return
    }
    setBusy(false)
    void boot()
  }

  return (
    <form className="auth-form" onSubmit={submit} aria-label="Sign in">
      <div className="field">
        <label htmlFor="signin-username">Username</label>
        <input
          id="signin-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </div>
      <PasswordField id="signin-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" inputRef={passwordInput} />
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        Sign in
      </button>
      <div className="form-error" role="alert">
        {error}
      </div>
    </form>
  )
}

/** The front page's sign-in card: Google when the server offers it, then a username and password, or creating an account. */
export function SignInCard({ mode, onMode, messages, focusRequest, title = 'Track your own study', intro = 'Time your study and grow your own islands. New accounts are approved by hand.' }: Props) {
  const card = useRef<HTMLElement>(null)
  const google = useGoogleOffered()
  // The notices go into the live region after it is on the page, so they are announced.
  const shown = useAfterMount(messages.join('\n'), '')

  useEffect(() => {
    if (focusRequest === 0) return
    card.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    card.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [focusRequest])

  return (
    <section className="card signin-card" ref={card} aria-labelledby="signin-title">
      <h3 id="signin-title">{title}</h3>
      <p className="signin-intro">{intro}</p>
      <div className="notice-region" role="status">
        {shown !== '' &&
          shown.split('\n').map((message) => (
            <p key={message} className="card-notice">
              {message}
            </p>
          ))}
      </div>
      {google && (
        <a className="google-button" href="/auth/google/start">
          <GoogleMark />
          Continue with Google
        </a>
      )}
      {google && (
        <div className="or-divider">
          <span />
          or
          <span />
        </div>
      )}
      {mode === 'signin' ? <SignInForm key="signin" /> : <CreateAccount key="create" />}
      <div className="switch-mode">
        {mode === 'signin' ? 'New here? ' : 'Already have an account? '}
        <button type="button" className="link-button" onClick={() => onMode(mode === 'signin' ? 'create' : 'signin')}>
          {mode === 'signin' ? 'Create an account' : 'Sign in'}
        </button>
      </div>
    </section>
  )
}
