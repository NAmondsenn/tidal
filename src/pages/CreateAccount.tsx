import { useState, type FormEvent } from 'react'
import { SOMETHING_WRONG, api } from '../lib/api'
import { PASSWORD_RULE, newPasswordProblem } from '../lib/passwords'
import { boot } from '../lib/store'
import { PasswordField } from '../components/PasswordField'

/** The create-an-account form. The account waits for approval; boot() then finds out which state it is in. */
export function CreateAccount() {
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const problem = newPasswordProblem(password, confirm)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      await api('POST', '/signup', { username: username.trim(), displayName: displayName.trim(), password })
    } catch (err) {
      setError(err instanceof Error ? err.message : SOMETHING_WRONG)
      setBusy(false)
      return
    }
    setBusy(false)
    void boot()
  }

  return (
    <form className="auth-form" onSubmit={submit} aria-label="Create an account">
      <div className="field">
        <label htmlFor="signup-username">Username</label>
        <input
          id="signup-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="signup-username-help"
          required
        />
        <span id="signup-username-help" className="field-help">
          3 to 24 letters, digits, dots, dashes or underscores
        </span>
      </div>
      <div className="field">
        <label htmlFor="signup-display">Display name (optional)</label>
        <input id="signup-display" type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="nickname" maxLength={60} />
      </div>
      <PasswordField id="signup-password" label="Password" value={password} onChange={setPassword} autoComplete="new-password" describedBy="signup-password-help" />
      <span id="signup-password-help" className="field-help field-help-after">
        {PASSWORD_RULE}
      </span>
      <PasswordField id="signup-confirm" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        Create account
      </button>
      <div className="form-error" role="alert">
        {error}
      </div>
    </form>
  )
}
