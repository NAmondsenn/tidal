import { useEffect, useRef, useState } from 'react'
import { fmtClock } from '../lib/dates'
import { usePath } from '../lib/router'
import { elapsedSecs, signOut, useApp, useNow } from '../lib/store'
import type { User } from '../lib/types'
import { AppLink } from './AppLink'
import { Brand } from './Brand'
import { NAV } from './nav'

/** The running timer in the header (by the title on a phone): the time, or "Paused". A link to the Summary, where the timer is. */
export function LivePill() {
  const { study } = useApp()
  const now = useNow()
  const timer = study?.timer
  if (!timer?.active) return null
  return (
    <AppLink to="/" className={timer.paused ? 'live-pill paused' : 'live-pill'} title={timer.paused ? 'Paused' : 'Studying'}>
      <span className="live-pill-dot" aria-hidden="true" />
      {timer.paused ? 'Paused' : fmtClock(elapsedSecs(now))}
    </AppLink>
  )
}

/** The initial of the name, opening a menu: who is signed in, Settings, Admin (for the admin) and Sign out. */
export function AccountMenu({ user, waiting }: { user: User; waiting: number }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  // A display name of only spaces counts as none: the username stands in.
  const name = user.displayName.trim() || user.username
  const initial = name.charAt(0).toUpperCase()
  const close = () => setOpen(false)
  return (
    <div className="account" ref={wrap}>
      <button
        type="button"
        ref={button}
        className="account-button"
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {initial}
      </button>
      {open && (
        <div className="account-menu card" role="menu" aria-label="Account">
          <div className="account-who" role="presentation">
            <b>{name}</b>
            <span>{user.username}</span>
          </div>
          <AppLink to="/settings" role="menuitem" className="menu-item" onNavigate={close}>
            Settings
          </AppLink>
          {user.role === 'admin' && (
            <AppLink to="/admin" role="menuitem" className="menu-item" onNavigate={close}>
              Admin
              {waiting > 0 && (
                <span className="badge" title={`${waiting} waiting for approval`}>
                  {waiting}
                </span>
              )}
            </AppLink>
          )}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close()
              void signOut()
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

/** The top bar of every signed-in page wider than a phone: the name, the pages, the timer and the account. (A phone has the tab bar, and the timer and account by the page's title: see PageHead.) */
export function Header({ user, waiting }: { user: User; waiting: number }) {
  const path = usePath()
  return (
    <header className="shell-header">
      <div className="topbar">
        <AppLink to="/" className="brand-link">
          <Brand />
        </AppLink>
        <nav className="topnav" aria-label="Pages">
          {NAV.map(({ to, label }) => (
            <AppLink key={to} to={to} current={path === to} className="topnav-link">
              {label}
            </AppLink>
          ))}
        </nav>
        <div className="top-actions">
          <LivePill />
          <AccountMenu user={user} waiting={waiting} />
        </div>
      </div>
    </header>
  )
}
