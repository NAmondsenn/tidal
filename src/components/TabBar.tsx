import { usePath } from '../lib/router'
import { AppLink } from './AppLink'
import { NAV } from './nav'

/** The phone's bottom navigation (Summary, Map, Stats, Exams, Settings), padded for the home bar. */
export function TabBar() {
  const path = usePath()
  return (
    <nav className="tabbar" aria-label="Pages">
      {NAV.map(({ to, label, Icon }) => (
        <AppLink key={to} to={to} current={path === to} className="tab">
          <Icon size={22} strokeWidth={2} aria-hidden="true" />
          {label}
        </AppLink>
      ))}
    </nav>
  )
}
