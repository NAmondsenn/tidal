import { createContext, useContext } from 'react'
import type { User } from '../lib/types'
import { AccountMenu, LivePill } from './Header'

/** What the shell knows that a page's head needs on a phone: who is signed in, the admin's waiting count, and whether it is a phone. */
export const ShellContext = createContext<{ user: User; waiting: number; phone: boolean } | null>(null)

/**
 * The top of every signed-in page: a date or other line above (optional) and the title. On a phone, where there is no top bar,
 * the running timer and the account button sit to the right of the title.
 */
export function PageHead({ eyebrow, title }: { eyebrow?: string; title: string }) {
  const shell = useContext(ShellContext)
  return (
    <header className="page-head">
      <div className="page-head-text">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
      </div>
      {shell?.phone && (
        <div className="page-head-actions">
          <LivePill />
          <AccountMenu user={shell.user} waiting={shell.waiting} withApps />
        </div>
      )}
    </header>
  )
}
