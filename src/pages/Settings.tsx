import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRight, Hourglass, MessageCircleQuestionMark, Palette, Pause, Plus, Target } from 'lucide-react'
import { Alert } from '../components/Alert'
import { Card } from '../components/Card'
import { PageHead } from '../components/PageHead'
import { PasswordField } from '../components/PasswordField'
import { Segmented } from '../components/Segmented'
import { Sheet } from '../components/Sheet'
import { Stepper } from '../components/Stepper'
import { useGoogleOffered } from '../components/useGoogleOffered'
import { ApiError, SOMETHING_WRONG, api } from '../lib/api'
import { PASSWORD_RULE, newPasswordProblem } from '../lib/passwords'
import { fmtGoal, fmtShort } from '../lib/dates'
import { redirect } from '../lib/router'
import { subjectTotals } from '../lib/stats'
import { accountDeleted, currentState, mutate, sessionEnded, setUser, showToast, signOut, signOutEverywhere, useApp, useNow } from '../lib/store'
import { applyAppearance } from '../lib/theme'
import type { MeReply, Settings as StudySettings, StudyState, User } from '../lib/types'
import { SubjectAvatar, SubjectSheet } from '../sheets/SubjectSheet'

/* ---------- The numbers each stepper steps through (the server accepts these and no others) ---------- */

const GOAL = { min: 15, max: 720, step: 15 }
const AUTO_PAUSE_STEPS = [0, 5, 10, 15, 20, 30, 45, 60]
const PROMPT_AFTER_STEPS = [1, 2, 3, 5, 10]
const LONG_SESSION_STEPS = [1, 2, 3, 4]
const ON_OFF = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const
const APPEARANCES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Automatic' },
] as const

const GOOGLE_START = '/auth/google/start'

/* ---------- Coming back from Google ---------- */

const GOOGLE_MESSAGES: Record<string, string> = {
  linked: 'Google is linked to your account.',
  failed: "Couldn't link that Google account. It may already be linked to another account.",
  stale: 'For your security, sign in again before linking Google.',
}

/**
 * What linking Google left in the address (?google=linked, failed or stale): takes it out of the address, keeping anything else,
 * and gives its message (null when there is none). The shell shows it as a toast on Settings.
 */
export function takeGoogleReturn(): string | null {
  const url = new URL(window.location.href)
  const value = url.searchParams.get('google')
  if (value === null) return null
  url.searchParams.delete('google')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  return Object.hasOwn(GOOGLE_MESSAGES, value) ? GOOGLE_MESSAGES[value] : null
}

/* ---------- Layout ---------- */

export function Section({ title, foot, children }: { title: string; foot?: string | string[]; children: ReactNode }) {
  const id = useId()
  return (
    <section className="settings-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <Card className="settings-card">{children}</Card>
      {[foot ?? []].flat().map((line) => (
        <p key={line} className="settings-foot">
          {line}
        </p>
      ))}
    </section>
  )
}

/** One line of a card: an icon in a coloured tile, the title and a detail under it, and the control on the right. */
export function Row({ icon, tone, title, detail, children }: { icon?: ReactNode; tone?: string; title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="settings-row">
      {icon && (
        <span className={`settings-icon ${tone ?? ''}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="settings-row-text">
        <span className="settings-row-title">{title}</span>
        {detail !== undefined && <span className="settings-row-detail">{detail}</span>}
      </span>
      {children}
    </div>
  )
}

/** The words of a refusal; a sign-in that has ended goes to the front page instead (and gives null). */
function refusalOf(err: unknown): string | null {
  if (sessionEnded(err)) return null
  return err instanceof Error ? err.message : SOMETHING_WRONG
}

/** A refusal under a button, with "Sign in with Google" after it when the server wants a fresh Google sign-in. */
function FormError({ message, google }: { message: string; google?: boolean }) {
  return (
    <div className="form-error" role="alert">
      {message}
      {message && google && (
        <>
          {' '}
          <a href={GOOGLE_START}>Sign in with Google</a>
        </>
      )}
    </div>
  )
}

/** Whether a refusal asks for a fresh Google sign-in: a 403 to an account that has no password to prove itself with. */
const needsGoogle = (err: unknown, user: User) => err instanceof ApiError && err.status === 403 && !user.hasPassword

/* ---------- The study settings ---------- */

/**
 * The settings as shown: the server's, with each change made here in front of them until its reply has come in. So a second press
 * counts on from the first before the server has answered, and a refused change falls back to what the server has.
 */
function useSettingChanges(study: StudyState) {
  // The latest value sent for each setting whose reply has not come in yet (the state below is a copy, for drawing).
  const sending = useRef<Partial<StudySettings>>({})
  const [pending, setPending] = useState<Partial<StudySettings>>({})
  const shown: StudySettings = { ...study.settings, ...pending }
  const change = async <K extends keyof StudySettings>(key: K, value: StudySettings[K]) => {
    sending.current = { ...sending.current, [key]: value }
    setPending(sending.current)
    // The look changes at once, before the server has answered.
    if (key === 'appearance') applyAppearance(value as StudySettings['appearance'])
    const done = await mutate('PATCH', '/settings', { [key]: value })
    // A later change to the same setting is still on its way: that one decides.
    if (sending.current[key] !== value) return
    const rest = { ...sending.current }
    delete rest[key]
    sending.current = rest
    setPending(rest)
    if (!done && key === 'appearance') {
      const saved = currentState().study?.settings.appearance
      if (saved) applyAppearance(saved)
    }
  }
  return { shown, change }
}

/** A list stepper's neighbours. A value not in the list (from an old file) steps up to the first. */
function neighbours(steps: number[], value: number) {
  const at = steps.indexOf(value)
  return { lower: at > 0 ? steps[at - 1] : null, higher: at < steps.length - 1 ? steps[at + 1] : null }
}

/* ---------- Subjects ---------- */

function Subjects({ study, onOpen }: { study: StudyState; onOpen: (id?: string) => void }) {
  const now = useNow()
  const kept = study.subjects.filter((s) => !s.deletedAt)
  const totals = new Map(subjectTotals(study, 0, Infinity, now).map((t) => [t.subjectId, t.secs]))
  return (
    <Section title="Subjects" foot="Tap a subject to rename it, change its colour, or delete it.">
      {kept.map((s) => {
        const secs = totals.get(s.id) ?? 0
        return (
          <button key={s.id} type="button" className="settings-row subject-setting" onClick={() => onOpen(s.id)}>
            <SubjectAvatar name={s.name} color={s.color} />
            <span className="settings-row-text">
              <span className="settings-row-title">{s.name}</span>
              <span className="settings-row-detail">{secs > 0 ? fmtShort(secs) : 'No sessions'}</span>
            </span>
            <ChevronRight size={16} className="settings-chevron" aria-hidden="true" />
          </button>
        )
      })}
      <button type="button" className="add-row" onClick={() => onOpen()}>
        <Plus size={16} aria-hidden="true" /> Add subject
      </button>
    </Section>
  )
}

/* ---------- Account ---------- */

/** The display name and email address, saved together. */
function ProfileForm({ user }: { user: User }) {
  const id = useId()
  const [draft, setDraft] = useState(() => ({ displayName: user.displayName, email: user.email ?? '' }))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const changed = draft.displayName.trim() !== user.displayName || draft.email.trim() !== (user.email ?? '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !changed) return
    setBusy(true)
    try {
      const reply = await api<MeReply>('PATCH', '/me', { displayName: draft.displayName.trim(), email: draft.email.trim() })
      setUser(reply.user)
      setDraft({ displayName: reply.user.displayName, email: reply.user.email ?? '' })
      setError('')
      showToast('Your name and email are saved.')
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError(message)
    }
    setBusy(false)
  }

  return (
    <form className="settings-form profile-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={`${id}-name`}>Display name</label>
        <input
          id={`${id}-name`}
          type="text"
          maxLength={60}
          autoComplete="nickname"
          value={draft.displayName}
          onChange={(e) => setDraft((d) => ({ ...d, displayName: e.target.value }))}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-email`}>Email</label>
        <input
          id={`${id}-email`}
          type="email"
          maxLength={200}
          autoComplete="email"
          placeholder="Optional"
          value={draft.email}
          onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
        />
      </div>
      <button type="submit" className="btn btn-secondary" disabled={busy || !changed}>
        Save
      </button>
      <FormError message={error} />
    </form>
  )
}

/**
 * A new password. An account with a password gives the current one too; one with none (it signs in with Google alone) sets a
 * first one, which the server allows only within ten minutes of a Google sign-in, and says so: then this offers that sign-in.
 */
function PasswordForm({ user }: { user: User }) {
  const id = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState({ message: '', google: false })
  const [busy, setBusy] = useState(false)
  const first = !user.hasPassword
  const ready = next !== '' && (first || current !== '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !ready) return
    const problem = newPasswordProblem(next, confirm)
    if (problem) return setError({ message: problem, google: false })
    // An earlier problem of the form's own is out of date once this one passes the check.
    setError({ message: '', google: false })
    setBusy(true)
    try {
      const reply = await api<MeReply>('PATCH', '/me', first ? { newPassword: next } : { currentPassword: current, newPassword: next })
      setUser(reply.user)
      setCurrent('')
      setNext('')
      setConfirm('')
      setError({ message: '', google: false })
      showToast(first ? 'Your password has been set.' : 'Your password has been changed.')
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError({ message, google: needsGoogle(err, user) })
    }
    setBusy(false)
  }

  return (
    <form className="settings-form password-form" onSubmit={submit} noValidate>
      <h3>Password</h3>
      {first && <p className="settings-note">You sign in with Google. Set a password to sign in with your username too.</p>}
      {!first && <PasswordField id={`${id}-current`} label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />}
      <PasswordField id={`${id}-new`} label="New password" value={next} onChange={setNext} autoComplete="new-password" describedBy={`${id}-help`} />
      <span id={`${id}-help`} className="field-help field-help-after">
        {PASSWORD_RULE}
      </span>
      <PasswordField id={`${id}-confirm`} label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      <button type="submit" className="btn btn-secondary" disabled={busy || !ready}>
        {first ? 'Set a password' : 'Change password'}
      </button>
      <FormError message={error.message} google={error.google} />
    </form>
  )
}

/** Asks for the current password before taking Google off the account. */
function RemoveGoogleAlert({ onDone, onCancel }: { onDone: (user: User) => void; onCancel: () => void }) {
  const id = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])

  const confirm = async () => {
    if (busy || !password) return
    setBusy(true)
    try {
      const reply = await api<MeReply>('DELETE', '/me/google', { currentPassword: password })
      onDone(reply.user)
      return
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError(message)
    }
    setBusy(false)
  }
  // Enter in the field removes; Enter on Show or Hide only toggles the password.
  const enter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
    e.preventDefault()
    void confirm()
  }

  return (
    <Alert
      title="Remove Google?"
      message="You’ll sign in with your username and password. Your other devices are signed out."
      confirmLabel="Remove"
      danger
      confirmDisabled={busy || !password}
      onCancel={onCancel}
      onConfirm={() => void confirm()}
    >
      <div className="alert-field" onKeyDown={enter}>
        <PasswordField id={`${id}-password`} label="Current password" value={password} onChange={setPassword} autoComplete="current-password" inputRef={field} />
        <FormError message={error} />
      </div>
    </Alert>
  )
}

/** Google: Link Google when it isn't linked, Remove Google when it is. Not there when the server has no Google sign-in. */
function GoogleRow({ user }: { user: User }) {
  const offered = useGoogleOffered()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  if (!offered) return null

  const removed = (next: User) => {
    setUser(next)
    setAsking(false)
    setError('')
    showToast('Google is no longer linked.')
  }
  const remove = async () => {
    setError('')
    if (user.hasPassword) return setAsking(true)
    // With no password there is nothing to ask for: the server says what to do first.
    try {
      removed((await api<MeReply>('DELETE', '/me/google')).user)
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError(message)
    }
  }

  return (
    <div className="google-row">
      <Row title="Google" detail={user.hasGoogle ? 'Linked' : 'Not linked'}>
        {user.hasGoogle ? (
          <button type="button" className="btn btn-secondary" onClick={() => void remove()}>
            Remove Google
          </button>
        ) : (
          <a className="btn btn-secondary" href={`${GOOGLE_START}?link=1`}>
            Link Google
          </a>
        )}
      </Row>
      <FormError message={error} />
      {asking && <RemoveGoogleAlert onDone={removed} onCancel={() => setAsking(false)} />}
    </div>
  )
}

function Account({ user }: { user: User }) {
  const [asking, setAsking] = useState(false)
  return (
    <Section title="Account" foot="Subjects stay in sync with your Notes notebooks and GetFlashed decks. Blank reads them too.">
      <Row title="Username" detail={user.username} />
      <ProfileForm user={user} />
      {/* Keyed on whether there is a password, so the form starts afresh when a first one is set. */}
      <PasswordForm key={String(user.hasPassword)} user={user} />
      <GoogleRow user={user} />
      <div className="settings-actions">
        <button type="button" className="btn btn-secondary" onClick={() => void signOut()}>
          Sign out
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>
          Sign out everywhere
        </button>
      </div>
      {asking && (
        <Alert
          title="Sign out everywhere?"
          message="This signs you out of Tidal, Notes, GetFlashed and Blank on every device, this one too."
          confirmLabel="Sign out everywhere"
          danger
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            void signOutEverywhere()
          }}
        />
      )}
    </Section>
  )
}

/**
 * The account's Anthropic key. It is only ever sent to Tidal, which checks it with Anthropic before keeping it, and nothing
 * of it is shown again: a saved key reads "Saved", with Replace and Remove.
 */
function AiSection({ user }: { user: User }) {
  const id = useId()
  const [replacing, setReplacing] = useState(false)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const entering = !user.aiKey || replacing

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || key.trim() === '') return
    setBusy(true)
    try {
      await api('PUT', '/me/ai-key', { key })
      setUser({ ...user, aiKey: true })
      setKey('')
      setReplacing(false)
      setError('')
      showToast('Your AI key is saved.')
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError(message)
    }
    setBusy(false)
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await api('DELETE', '/me/ai-key')
      setUser({ ...user, aiKey: false })
      setError('')
      showToast('Your AI key is removed.')
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError(message)
    }
    setBusy(false)
  }

  return (
    <Section title="AI" foot="Used for Notes summaries and GetFlashed cards. Billed to your Anthropic account.">
      {entering ? (
        <form className="settings-form" onSubmit={save} noValidate>
          <div className="field">
            <label htmlFor={`${id}-key`}>Anthropic key</label>
            <input
              id={`${id}-key`}
              type="password"
              name="anthropic-api-key"
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="sk-ant-..."
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <div className="settings-actions">
            <button type="submit" className="btn btn-secondary" disabled={busy || key.trim() === ''}>
              Save
            </button>
            {replacing && (
              <button type="button" className="btn btn-secondary" onClick={() => { setReplacing(false); setKey(''); setError('') }}>
                Cancel
              </button>
            )}
          </div>
          <FormError message={error} />
        </form>
      ) : (
        <>
          <Row title="AI key" detail="Saved" />
          <div className="settings-actions">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setError(''); setReplacing(true) }}>
              Replace
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void remove()}>
              Remove
            </button>
          </div>
          <FormError message={error} />
        </>
      )}
    </Section>
  )
}

/* ---------- Data and deleting the account ---------- */

function ClearSessionsSheet({ onClose }: { onClose: () => void }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = typed.trim().toLowerCase() === 'clear'
  const clear = async () => {
    if (busy || !ready) return
    setBusy(true)
    if (await mutate('DELETE', '/sessions', { confirm: 'clear' })) onClose()
    else setBusy(false)
  }
  return (
    <Sheet
      title="Clear all sessions"
      left={
        <button type="button" className="sheet-action" onClick={onClose}>
          Cancel
        </button>
      }
      onClose={onClose}
    >
      <div className="sheet-form">
        <p className="sheet-message">Every recorded study session will be permanently removed. This can’t be undone.</p>
        <div className="field">
          <label htmlFor={`${id}-confirm`}>Type “clear” to confirm</label>
          <input
            id={`${id}-confirm`}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void clear()
              }
            }}
          />
        </div>
        <button type="button" className="btn btn-danger btn-block" disabled={busy || !ready} onClick={() => void clear()}>
          Clear
        </button>
      </div>
    </Sheet>
  )
}

/**
 * Deleting the account: the username typed (in any case, as the server checks it) and the current password, or for an account
 * with no password, a recent Google sign-in, which the server asks for and this then offers. Then the front page, saying so.
 */
function DeleteAccountSheet({ user, onClose }: { user: User; onClose: () => void }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState({ message: '', google: false })
  const [busy, setBusy] = useState(false)
  const ready = typed.trim().toLowerCase() === user.username.toLowerCase() && (!user.hasPassword || password !== '')

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || !ready) return
    setBusy(true)
    try {
      await api('DELETE', '/me', user.hasPassword ? { confirm: typed.trim(), currentPassword: password } : { confirm: typed.trim() })
    } catch (err) {
      const message = refusalOf(err)
      if (message !== null) setError({ message, google: needsGoogle(err, user) })
      setBusy(false)
      return
    }
    accountDeleted()
    redirect('/')
  }

  return (
    <Sheet
      title="Delete account"
      left={
        <button type="button" className="sheet-action" onClick={onClose}>
          Cancel
        </button>
      }
      onClose={onClose}
    >
      <form className="sheet-form" onSubmit={submit} noValidate>
        <p className="sheet-message">Your subjects, sessions, exams and settings are deleted with it, and you’re signed out. This can’t be undone.</p>
        {/* The password comes first and the confirm box carries every manager's "leave me alone" mark: a username box just before a
            password box is a sign-in form to a password manager, which would fill both and ready the delete as the sheet opens. */}
        {user.hasPassword && <PasswordField id={`${id}-password`} label="Current password" value={password} onChange={setPassword} autoComplete="current-password" />}
        <div className="field">
          <label htmlFor={`${id}-username`}>{`Type your username, ${user.username}, to confirm`}</label>
          <input
            id={`${id}-username`}
            name="delete-confirm"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            data-1p-ignore=""
            data-lpignore="true"
            data-bwignore=""
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-danger btn-block" disabled={busy || !ready}>
          Delete account
        </button>
        <FormError message={error.message} google={error.google} />
      </form>
    </Sheet>
  )
}

/* ---------- The page ---------- */

/**
 * Settings: the daily goal, auto-pause, the study question and the appearance (each sent as it changes); the subjects; the
 * account (name and email, password, Google, signing out); clearing the sessions; and deleting the account.
 */
export function Settings() {
  const { study, user } = useApp()
  if (!study || !user) return null
  return <SettingsPage study={study} user={user} />
}

function SettingsPage({ study, user }: { study: StudyState; user: User }) {
  const [sheet, setSheet] = useState<{ kind: 'subject'; id?: string } | { kind: 'clear' } | { kind: 'delete' } | null>(null)
  const { shown, change } = useSettingChanges(study)
  const pause = neighbours(AUTO_PAUSE_STEPS, shown.autoPauseMins)
  const ask = neighbours(PROMPT_AFTER_STEPS, shown.promptAfterMins)
  const long = neighbours(LONG_SESSION_STEPS, shown.longSessionHours)
  const close = () => setSheet(null)

  return (
    <>
      <div className="settings-page">
        <PageHead title="Settings" />
        <Section title="Daily goal" foot="Meet your goal on more days each week to grow a bigger island.">
          <Row icon={<Target size={16} />} tone="red" title="Study goal" detail={fmtGoal(shown.dailyGoalMins)}>
            <Stepper
              decreaseLabel="Decrease goal"
              increaseLabel="Increase goal"
              canDecrease={shown.dailyGoalMins > GOAL.min}
              canIncrease={shown.dailyGoalMins < GOAL.max}
              onDecrease={() => void change('dailyGoalMins', Math.max(GOAL.min, shown.dailyGoalMins - GOAL.step))}
              onIncrease={() => void change('dailyGoalMins', Math.min(GOAL.max, shown.dailyGoalMins + GOAL.step))}
            />
          </Row>
        </Section>
        <Section
          title="Auto-pause"
          foot={[
            'A session started in Notes, GetFlashed or Blank pauses when there’s been no typing, clicking or scrolling in Notes, GetFlashed or Tidal, or in a Blank sitting on that subject, for this long. The idle time isn’t counted, and it carries on by itself when you’re back. Sessions you start here never pause on their own, so you can study away from the screen.',
            'When a timer has run this long with no typing, clicking or scrolling in Tidal, Notes or GetFlashed, or in a Blank sitting on that subject, Tidal asks whether you’re still studying. Until you answer, the time after that doesn’t count towards your islands.',
          ]}
        >
          <Row icon={<Pause size={16} />} tone="orange" title="Pause when idle" detail={shown.autoPauseMins === 0 ? 'Off' : `after ${shown.autoPauseMins} min`}>
            <Stepper
              decreaseLabel="Pause sooner"
              increaseLabel="Pause later"
              canDecrease={pause.lower !== null}
              canIncrease={pause.higher !== null}
              onDecrease={() => pause.lower !== null && void change('autoPauseMins', pause.lower)}
              onIncrease={() => pause.higher !== null && void change('autoPauseMins', pause.higher)}
            />
          </Row>
          <Row icon={<Hourglass size={16} />} tone="orange" title="Check long sessions" detail={`${shown.longSessionHours} h`}>
            <Stepper
              decreaseLabel="Check sooner"
              increaseLabel="Check later"
              canDecrease={long.lower !== null}
              canIncrease={long.higher !== null}
              onDecrease={() => long.lower !== null && void change('longSessionHours', long.lower)}
              onIncrease={() => long.higher !== null && void change('longSessionHours', long.higher)}
            />
          </Row>
        </Section>
        <Section
          title="Study question"
          foot="When the timer is off but you’ve been working steadily in Notes or GetFlashed for this long, a small question offers to start it. Saying Not now stops it asking for 30 minutes."
        >
          <Row icon={<MessageCircleQuestionMark size={16} />} tone="blue" title="Ask if I’m studying">
            <Segmented label="Ask if I’m studying" value={shown.promptEnabled ? 'on' : 'off'} options={ON_OFF} onChange={(v) => void change('promptEnabled', v === 'on')} />
          </Row>
          {shown.promptEnabled && (
            <Row icon={<Pause size={16} />} tone="blue" title="Ask after" detail={`${shown.promptAfterMins} min`}>
              <Stepper
                decreaseLabel="Ask sooner"
                increaseLabel="Ask later"
                canDecrease={ask.lower !== null}
                canIncrease={ask.higher !== null}
                onDecrease={() => ask.lower !== null && void change('promptAfterMins', ask.lower)}
                onIncrease={() => ask.higher !== null && void change('promptAfterMins', ask.higher)}
              />
            </Row>
          )}
        </Section>
        <Section title="Appearance">
          <Row icon={<Palette size={16} />} tone="indigo" title="Theme">
            <Segmented label="Theme" value={shown.appearance} options={APPEARANCES} onChange={(v) => void change('appearance', v)} />
          </Row>
        </Section>
        <Subjects study={study} onOpen={(id) => setSheet({ kind: 'subject', id })} />
        <Account user={user} />
        <AiSection user={user} />
        <Section title="Data" foot="Your subjects and settings are kept. Your island progress starts again.">
          <button type="button" className="danger-row" onClick={() => setSheet({ kind: 'clear' })}>
            Clear all session data
          </button>
        </Section>
        {/* The server never deletes the admin's account, so it isn't offered. */}
        {user.role !== 'admin' && (
          <Section title="Delete account" foot="Your account and everything in it are deleted for good.">
            <button type="button" className="danger-row" onClick={() => setSheet({ kind: 'delete' })}>
              Delete account
            </button>
          </Section>
        )}
      </div>
      {sheet?.kind === 'subject' && <SubjectSheet subjectId={sheet.id} onClose={close} />}
      {sheet?.kind === 'clear' && <ClearSessionsSheet onClose={close} />}
      {sheet?.kind === 'delete' && <DeleteAccountSheet user={user} onClose={close} />}
    </>
  )
}
