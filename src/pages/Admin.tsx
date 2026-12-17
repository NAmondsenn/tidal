import { useEffect, useRef, useState } from 'react'
import { Alert } from '../components/Alert'
import { PageHead } from '../components/PageHead'
import { Sheet } from '../components/Sheet'
import { Stepper } from '../components/Stepper'
import { SOMETHING_WRONG, api } from '../lib/api'
import type { ConnectAppId } from '../lib/connect'
import { fmtShort, fmtShortDate, fmtWhen } from '../lib/dates'
import { sessionEnded, showToast, useApp } from '../lib/store'
import type { AdminAccount, AdminAccountsReply, User } from '../lib/types'
import { onRefreshWaiting, refreshWaiting } from '../lib/waiting'
import { Row, Section } from './Settings'

/** What GET and PATCH /admin/config answer. */
interface AdminConfig {
  accountLimit: number
  adminHandAddedCount: boolean
}

const LIMIT = { min: 1, max: 1000 }
const COPY_FAILED = 'Couldn’t copy. Select the password and copy it yourself.'

/* ---------- Words for an account ---------- */

const nameOf = (a: AdminAccount) => a.displayName.trim() || a.username

/** "Password", "Google" or "Password and Google". */
function signsInWith(a: AdminAccount): string {
  if (a.hasGoogle && a.hasPassword) return 'Password and Google'
  return a.hasGoogle ? 'Google' : 'Password'
}

const APP_NAMES: Record<ConnectAppId, string> = { notes: 'Notes', flashcards: 'GetFlashed', blank: 'Blank' }

/** "Notes", "GetFlashed", "Blank", "Notes, GetFlashed, Blank" and so on, in that order, or "None": the apps with a live sign-in. */
const appsOf = (a: AdminAccount) => (a.apps.length ? a.apps.map((id) => APP_NAMES[id]).join(', ') : 'None')

const STATUS_WORDS = { pending: 'Waiting', approved: 'Approved', declined: 'Declined' } as const

/** 13 Dec 2026 */
const fmtCreated = (ms: number) => `${fmtShortDate(ms)} ${new Date(ms).getFullYear()}`

/** One more or one fewer, kept between 1 and 1000. */
const raised = (n: number) => Math.min(LIMIT.max, n + 1)
const lowered = (n: number) => Math.max(LIMIT.min, n - 1)

/** Shows the server's words for a refusal as a toast; a sign-in that has ended goes to the front page instead. */
function fail(err: unknown): void {
  if (sessionEnded(err)) return
  showToast(err instanceof Error ? err.message : SOMETHING_WRONG)
}

/* ---------- The temporary password ---------- */

/**
 * The temporary password from a reset, shown once. It lives only in this sheet's props, so closing the sheet drops it. It is never
 * logged or put in the address. It holds the only copy, so only Done closes it: Escape and a click outside do nothing (the sheet
 * still takes the focus and keeps it).
 */
function ResetSheet({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  const [note, setNote] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setNote('Copied.')
    } catch {
      setNote(COPY_FAILED)
    }
  }
  return (
    <Sheet
      title="Temporary password"
      right={
        <button type="button" className="sheet-action strong" onClick={onClose}>
          Done
        </button>
      }
      onClose={() => {}}
    >
      <div className="sheet-form">
        <p className="sheet-message">{`${name} can sign in with this now. They’re signed out everywhere.`}</p>
        <code className="temp-password">{password}</code>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void copy()}>
          Copy
        </button>
        <p className="sheet-message" aria-live="polite">
          {note}
        </p>
        <p className="sheet-message">It won’t be shown again.</p>
      </div>
    </Sheet>
  )
}

/* ---------- The lists ---------- */

/** One line of the queue: who, how they signed up and when, with Approve and Decline. */
function QueueRow({ account, busy, onChoose }: { account: AdminAccount; busy: boolean; onChoose: (a: AdminAccount, action: 'approve' | 'decline') => void }) {
  return (
    <li className="admin-row admin-queue-row">
      <div className="admin-who">
        <span className="admin-name">{nameOf(account)}</span>
        <span className="admin-user">{account.username}</span>
      </div>
      <span className="admin-fact">{`${signsInWith(account)} · ${fmtWhen(account.createdAt)}`}</span>
      <div className="admin-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onChoose(account, 'approve')}>
          Approve
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onChoose(account, 'decline')}>
          Decline
        </button>
      </div>
    </li>
  )
}

/** One account: who, how it signs in, its status, when it was made and last used, its hours, and the actions (none on the admin's own). */
function AccountRow({ account, mine, busy, onApprove, onReset, onDelete }: {
  account: AdminAccount
  mine: boolean
  busy: boolean
  onApprove: (a: AdminAccount) => void
  onReset: (a: AdminAccount) => void
  onDelete: (a: AdminAccount) => void
}) {
  return (
    <li className="admin-row admin-account">
      <div className="admin-who">
        <span className="admin-name">{nameOf(account)}</span>
        <span className="admin-user">{account.username}</span>
        {account.role === 'admin' && <span className="admin-tag">Admin</span>}
      </div>
      <span className="admin-fact" data-label="Signs in with">
        {signsInWith(account)}
      </span>
      <span className="admin-fact" data-label="Apps">
        {appsOf(account)}
      </span>
      <span className={`admin-fact admin-status ${account.status}`} data-label="Status">
        {STATUS_WORDS[account.status]}
      </span>
      <span className="admin-fact" data-label="Created">
        {fmtCreated(account.createdAt)}
      </span>
      <span className="admin-fact" data-label="Last used">
        {account.lastSeenAt === null ? 'never' : fmtWhen(account.lastSeenAt)}
      </span>
      <span className="admin-fact" data-label="Studied">
        {fmtShort(account.totalSecs)}
      </span>
      <div className="admin-actions">
        {!mine && account.status === 'declined' && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onApprove(account)}>
            Approve
          </button>
        )}
        {!mine && (
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onReset(account)}>
              Reset password
            </button>
            <button type="button" className="btn btn-secondary btn-delete" disabled={busy} onClick={() => onDelete(account)}>
              Delete
            </button>
          </>
        )}
      </div>
    </li>
  )
}

/* ---------- The page ---------- */

/** The admin panel: the sign-up queue, every account (with password resets and deletes), and the limits. For the admin only. */
export function Admin() {
  const { user } = useApp()
  if (!user || user.role !== 'admin') return null
  return <AdminPage me={user} />
}

function AdminPage({ me }: { me: User }) {
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null)
  const [limit, setLimit] = useState(0)
  const [counts, setCounts] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState<string[]>([])
  const [asking, setAsking] = useState<AdminAccount | null>(null)
  const [reset, setReset] = useState<{ name: string; password: string } | null>(null)
  const [deleting, setDeleting] = useState<AdminAccount | null>(null)

  // The last values the server confirmed, which a refused change goes back to; and a count of the changes sent, so that only the
  // latest one's reply decides what is shown.
  const savedLimit = useRef(0)
  const savedCounts = useRef(true)
  const limitSent = useRef(0)
  const countsSent = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  const load = async () => {
    setLoadError('')
    // A limit or switch change sent while this was on its way decides what those show, not this older read.
    const limitAt = limitSent.current
    const countsAt = countsSent.current
    try {
      const [list, config] = await Promise.all([api<AdminAccountsReply>('GET', '/admin/accounts'), api<AdminConfig>('GET', '/admin/config')])
      if (!alive.current) return
      setAccounts(list.accounts)
      if (limitAt === limitSent.current) {
        savedLimit.current = config.accountLimit
        setLimit(config.accountLimit)
      }
      if (countsAt === countsSent.current) {
        savedCounts.current = config.adminHandAddedCount
        setCounts(config.adminHandAddedCount)
      }
    } catch (err) {
      if (alive.current && !sessionEnded(err)) setLoadError(err instanceof Error ? err.message : SOMETHING_WRONG)
    }
  }
  // The lists ask again whenever the header's waiting count does: when the window is back and when a change here asks it to, so a
  // sign-up made while the page is open joins the queue.
  useEffect(() => {
    void load()
    const onBack = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', onBack)
    document.addEventListener('visibilitychange', onBack)
    const stopAsking = onRefreshWaiting(() => void load())
    return () => {
      stopAsking()
      window.removeEventListener('focus', onBack)
      document.removeEventListener('visibilitychange', onBack)
    }
  }, [])

  /** Runs one request for an account, with that account's buttons off meanwhile. */
  const working = async (id: string, run: () => Promise<void>) => {
    if (busy.includes(id)) return
    setBusy((b) => [...b, id])
    try {
      await run()
    } catch (err) {
      fail(err)
    }
    setBusy((b) => b.filter((x) => x !== id))
  }

  const choose = (account: AdminAccount, action: 'approve' | 'decline') =>
    working(account.id, async () => {
      const reply = await api<{ account: User }>('POST', `/admin/accounts/${account.id}/${action}`)
      setAccounts((list) => list && list.map((a) => (a.id === account.id ? { ...a, ...reply.account } : a)))
      showToast(`${nameOf(account)} ${action === 'approve' ? 'approved' : 'declined'}.`)
      refreshWaiting()
    })

  const confirmReset = () => {
    const account = asking
    setAsking(null)
    if (!account) return
    void working(account.id, async () => {
      const reply = await api<{ temporaryPassword: string }>('POST', `/admin/accounts/${account.id}/reset-password`)
      // A Google-only account has a password now.
      setAccounts((list) => list && list.map((a) => (a.id === account.id ? { ...a, hasPassword: true } : a)))
      setReset({ name: nameOf(account), password: reply.temporaryPassword })
    })
  }

  const confirmDelete = () => {
    const account = deleting
    setDeleting(null)
    if (!account) return
    void working(account.id, async () => {
      await api('DELETE', `/admin/accounts/${account.id}`)
      setAccounts((list) => list && list.filter((a) => a.id !== account.id))
      showToast(`${nameOf(account)}’s account is deleted.`)
      refreshWaiting()
    })
  }

  const changeLimit = async (next: number) => {
    const mine = ++limitSent.current
    setLimit(next)
    try {
      const reply = await api<AdminConfig>('PATCH', '/admin/config', { accountLimit: next })
      savedLimit.current = reply.accountLimit
      if (alive.current && mine === limitSent.current) setLimit(reply.accountLimit)
    } catch (err) {
      if (alive.current && mine === limitSent.current) setLimit(savedLimit.current)
      fail(err)
    }
  }

  const changeCounts = async (next: boolean) => {
    const mine = ++countsSent.current
    setCounts(next)
    try {
      const reply = await api<AdminConfig>('PATCH', '/admin/config', { adminHandAddedCount: next })
      savedCounts.current = reply.adminHandAddedCount
      if (alive.current && mine === countsSent.current) setCounts(reply.adminHandAddedCount)
    } catch (err) {
      if (alive.current && mine === countsSent.current) setCounts(savedCounts.current)
      fail(err)
    }
  }

  if (accounts === null) {
    return (
      <div className="settings-page admin-page">
        <PageHead title="Admin" />
        {loadError && (
          <div className="admin-load-error">
            <p className="card-empty" role="alert">
              {loadError}
            </p>
            <button type="button" className="btn btn-secondary" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
      </div>
    )
  }

  const waiting = accounts.filter((a) => a.status === 'pending').sort((a, b) => a.createdAt - b.createdAt)
  // The server counts the accounts that are waiting or approved, the admin's own included.
  const inUse = accounts.filter((a) => a.status !== 'declined').length

  return (
    <>
      <div className="settings-page admin-page">
        <PageHead title="Admin" />
        <Section title="Waiting for approval">
          {waiting.length === 0 ? (
            <p className="card-empty">No one is waiting.</p>
          ) : (
            <ul className="admin-list">
              {waiting.map((a) => (
                <QueueRow key={a.id} account={a} busy={busy.includes(a.id)} onChoose={(acc, action) => void choose(acc, action)} />
              ))}
            </ul>
          )}
        </Section>
        <Section title="Accounts">
          <div className="admin-head" aria-hidden="true">
            <span>Account</span>
            <span>Signs in with</span>
            <span>Apps</span>
            <span>Status</span>
            <span>Created</span>
            <span>Last used</span>
            <span>Studied</span>
            <span />
          </div>
          <ul className="admin-list">
            {accounts.map((a) => (
              <AccountRow
                key={a.id}
                account={a}
                mine={a.id === me.id}
                busy={busy.includes(a.id)}
                onApprove={(acc) => void choose(acc, 'approve')}
                onReset={setAsking}
                onDelete={setDeleting}
              />
            ))}
          </ul>
        </Section>
        <Section title="Limits" foot="Accounts that are waiting or approved count towards the limit.">
          <Row title="Account limit" detail={`${inUse} of ${limit} in use`}>
            <Stepper
              decreaseLabel="Lower the limit"
              increaseLabel="Raise the limit"
              canDecrease={limit > LIMIT.min}
              canIncrease={limit < LIMIT.max}
              onDecrease={() => void changeLimit(lowered(limit))}
              onIncrease={() => void changeLimit(raised(limit))}
            />
          </Row>
          <Row title="Count my hand-added sessions towards my islands">
            <button
              type="button"
              role="switch"
              className="switch"
              aria-checked={counts}
              aria-label="Count my hand-added sessions towards my islands"
              onClick={() => void changeCounts(!counts)}
            >
              <span className="switch-knob" aria-hidden="true" />
            </button>
          </Row>
        </Section>
      </div>
      {asking && (
        <Alert
          title={`Reset ${nameOf(asking)}’s password?`}
          message="They’ll be signed out everywhere and need the temporary password to sign in."
          confirmLabel="Reset"
          onCancel={() => setAsking(null)}
          onConfirm={confirmReset}
        />
      )}
      {reset && <ResetSheet name={reset.name} password={reset.password} onClose={() => setReset(null)} />}
      {deleting && (
        <Alert
          title={`Delete ${nameOf(deleting)}?`}
          message="Their study data goes too. This can’t be undone."
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </>
  )
}
