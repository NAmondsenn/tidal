import type { MouseEvent, ReactNode } from 'react'
import { navigate, type Path } from '../lib/router'

/** A link to a path of the page: a real address (so it opens in a new tab or copies), but a plain click moves without a reload. */
export function AppLink({ to, current, className, title, role, onNavigate, children }: {
  to: Path
  current?: boolean
  className?: string
  title?: string
  role?: string
  onNavigate?: () => void
  children: ReactNode
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to)
    onNavigate?.()
  }
  return (
    <a href={to} className={className} title={title} role={role} aria-current={current ? 'page' : undefined} onClick={onClick}>
      {children}
    </a>
  )
}
