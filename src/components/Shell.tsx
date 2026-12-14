import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { fmtClock } from '../lib/dates'
import { redirect, usePath, type Path } from '../lib/router'
import { elapsedSecs, sessionEnded, showToast, startLiveUpdates, timer as timerAction, useApp, useNow } from '../lib/store'
import { applyAppearance } from '../lib/theme'
import type { AdminAccountsReply, StudyState } from '../lib/types'
import { onRefreshWaiting } from '../lib/waiting'
import { Header } from './Header'
import { JourneyMoments } from './JourneyMoments'
import { LongSessionCheck } from './LongSessionCheck'
import { ShellContext } from './PageHead'
import { Admin } from '../pages/Admin'
import { Exams } from '../pages/Exams'
import { MapPage } from '../pages/MapPage'
import { Settings, takeGoogleReturn } from '../pages/Settings'
import { Stats } from '../pages/Stats'
import { Summary } from '../pages/Summary'
import { TabBar } from './TabBar'
import { usePhone } from './usePhone'

/** The page for each path the shell shows. */
const PAGES: Record<Path, () => ReactNode> = { '/': Summary, '/map': MapPage, '/stats': Stats, '/exams': Exams, '/settings': Settings, '/admin': Admin }

/** "Tidal", or the time on the clock first while the timer is on ("12:05 · Tidal", "Paused · Tidal"). */
function DocumentTitle() {
  const { study } = useApp()
  const now = useNow()
  const t = study?.timer
  const title = !t?.active ? 'Tidal' : `${t.paused ? 'Paused' : fmtClock(elapsedSecs(now))} · Tidal`
  useEffect(() => {
    document.title = title
  }, [title])
  useEffect(() => () => void (document.title = 'Tidal'), [])
  return null
}

/** Space starts, pauses or resumes the timer, but only when nothing has focus (a focused button keeps its own Space) and no dialog is open. */
function useSpaceKey(study: StudyState | null): void {
  const latest = useRef(study)
  latest.current = study
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (e.target !== document.body || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const t = latest.current?.timer
      if (!t) return
      e.preventDefault()
      void timerAction(!t.active ? 'start' : t.paused ? 'resume' : 'pause')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}

/** For the admin: how many accounts are waiting for approval. Read when the shell opens, on each page change, when the window is back and when a page asks (see waiting.ts). */
function useWaitingCount(enabled: boolean, path: Path): number {
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    const load = async () => {
      try {
        const reply = await api<AdminAccountsReply>('GET', '/admin/accounts')
        if (live) setWaiting(reply.accounts.filter((a) => a.status === 'pending').length)
      } catch (err) {
        // A sign-in that has ended goes to the front page as anywhere else; any other failure keeps the badge's last number.
        if (live) sessionEnded(err)
      }
    }
    const onBack = () => {
      if (document.visibilityState === 'visible') void load()
    }
    void load()
    window.addEventListener('focus', onBack)
    document.addEventListener('visibilitychange', onBack)
    const stopAsking = onRefreshWaiting(() => void load())
    return () => {
      live = false
      stopAsking()
      window.removeEventListener('focus', onBack)
      document.removeEventListener('visibilitychange', onBack)
    }
  }, [enabled, path])
  return enabled ? waiting : 0
}

/**
 * The frame of every signed-in page: the top bar (wider than a phone), the page for the address, and on a phone the tab bar.
 */
export function Shell() {
  const { user, study } = useApp()
  const path = usePath()
  const phone = usePhone()
  const isAdmin = user?.role === 'admin'
  const waiting = useWaitingCount(isAdmin, path)

  // A path the page does not have, and the admin page for anyone else, is the Summary.
  const shown: Path = path === '/admin' && !isAdmin ? '/' : path
  useEffect(() => {
    const raw = window.location.pathname.replace(/\/+$/, '') || '/'
    if (raw !== shown) redirect(shown)
  }, [shown, path])

  // Back from linking Google (?google=...): its message, once, on Settings, where the link was pressed.
  useEffect(() => {
    const message = takeGoogleReturn()
    if (message === null) return
    showToast(message)
    redirect('/settings')
  }, [])

  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    // The map opens scrolled to the current island by itself, which the top of the page would undo (the shell's effect runs last).
    else if (shown !== '/map') window.scrollTo(0, 0)
  }, [shown])

  const appearance = study?.settings.appearance
  useEffect(() => {
    if (appearance) applyAppearance(appearance)
  }, [appearance])

  useEffect(() => startLiveUpdates(), [])
  useSpaceKey(study)

  if (!user || !study) return null
  const Page = PAGES[shown]
  return (
    <ShellContext.Provider value={{ user, waiting, phone }}>
      <div className={phone ? 'shell is-phone' : 'shell'}>
        <DocumentTitle />
        {!phone && <Header user={user} waiting={waiting} />}
        <main className="page">
          <Page />
        </main>
        {phone && <TabBar />}
        {/* After the page, so its question is drawn over any sheet the page has open (both sit at the same z-index). */}
        <LongSessionCheck />
        {/* The journey's overlays (a finished island, the walkthrough): above the page, the tab bar and any sheet. */}
        <JourneyMoments key={user.id} />
      </div>
    </ShellContext.Provider>
  )
}
