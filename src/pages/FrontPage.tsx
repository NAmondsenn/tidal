import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { addDays, dayKey, parseDayKey } from '../lib/dates'
import { boostLine } from '../lib/journey'
import { navigate } from '../lib/router'
import { signOut, useApp, useNow } from '../lib/store'
import type { Preview, PreviewReply } from '../lib/types'
import { Brand } from '../components/Brand'
import { IslandCard } from '../components/IslandCard'
import { JourneyStrip } from '../components/JourneyStrip'
import { TodayCard } from '../components/TodayCard'
import { TotalsCard } from '../components/TotalsCard'
import { WeekStrip } from '../components/WeekStrip'
import { SignInCard, type Mode } from './SignInCard'
import { DeclinedCard, OfflineCard, WaitingCard } from './WaitingCard'

const REFRESH_MS = 30_000

const ADDRESS_MESSAGES: Record<string, string> = {
  failed: "Google sign-in didn't work. Try again.",
  declined: 'This account was not approved.',
  closed: 'Sign-ups are closed for now.',
}

/** The line a Google sign-in left in the address (?signin=...), if any. */
function messageFromAddress(): string | null {
  const value = new URLSearchParams(window.location.search).get('signin')
  return value !== null && Object.hasOwn(ADDRESS_MESSAGES, value) ? ADDRESS_MESSAGES[value] : null
}

/** Takes ?signin= out of the address, keeping anything else in it. */
function clearAddressMessage(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('signin')) return
  url.searchParams.delete('signin')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

/** The public numbers, read now and again every 30 seconds while the page is visible (and when it comes back). */
function usePreview(): { preview: Preview | null; failed: boolean } {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const load = async () => {
      try {
        const reply = await api<PreviewReply>('GET', '/preview')
        if (!reply.preview) throw new Error('No preview.')
        if (live) {
          setPreview({ ...reply.preview, journey: reply.journey })
          setFailed(false)
        }
      } catch {
        // Keeps what it has; the next read tries again.
        if (live) setFailed(true)
      }
    }
    const refresh = () => {
      if (document.visibilityState === 'visible') void load()
    }
    void load()
    const id = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return { preview, failed }
}

/** Today's island boost, once earned. "The boost needs timer time" is advice for the owner, so the preview leaves it out. */
function earnedBoost(preview: Preview, now: number) {
  const line = boostLine(preview.journey, { todaySecs: preview.todaySecs, goalSecs: preview.goalSecs, now, counting: false })
  return line?.earned ? line : null
}

/** Which day of the preview's week is today (0 is Monday): -1 if the week has not started, 7 if it is over. */
function todayIndex(weekStart: string, now: number): number {
  const start = parseDayKey(weekStart)
  const today = dayKey(now)
  for (let i = 0; i < 7; i++) if (dayKey(addDays(start, i)) === today) return i
  return now < start ? -1 : 7
}

/** What a visitor without a session sees: the live preview of the owner's numbers, and in the card's place the sign-in card, the waiting or declined card, or "can't reach Tidal". */
export function FrontPage() {
  const { phase, user, notice } = useApp()
  const now = useNow()
  const { preview, failed } = usePreview()
  const [mode, setMode] = useState<Mode>('signin')
  const [focusRequest, setFocusRequest] = useState(0)
  const [fromAddress] = useState(messageFromAddress)

  useEffect(clearAddressMessage, [])

  const messages = [fromAddress, notice].filter((m): m is string => !!m)
  const goTo = (next: Mode) => {
    setMode(next)
    setFocusRequest((n) => n + 1)
  }

  let card
  if (phase === 'pending' && user) card = <WaitingCard user={user} />
  else if (phase === 'declined') card = <DeclinedCard />
  else if (phase === 'offline') card = <OfflineCard />
  else card = <SignInCard mode={mode} onMode={setMode} messages={messages} focusRequest={focusRequest} />

  return (
    <div className="front">
      <header className="topbar">
        <Brand />
        {phase === 'pending' || phase === 'declined' ? (
          <div className="top-actions">
            {phase === 'pending' && <span className="status-pill">Waiting for approval</span>}
            <button type="button" className="btn btn-secondary" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        ) : phase !== 'offline' ? (
          <div className="top-actions">
            <button type="button" className="btn btn-secondary" onClick={() => goTo('signin')}>
              Sign in
            </button>
            <button type="button" className="btn btn-primary" onClick={() => goTo('create')}>
              Create an account
            </button>
          </div>
        ) : null}
      </header>
      <main className="front-grid">
        <div className="front-title">
          <div className="eyebrow">
            <span className="live-dot" />
            Live preview · read only
          </div>
          <h1>Tidal</h1>
        </div>
        {/* The admin's island, from the preview's journey alone: no names, and nothing about a timer. */}
        {preview ? (
          <IslandCard className="span-2" journey={preview.journey} figures={preview.journey.features} onMap={() => navigate('/map')} preview />
        ) : (
          <section className="card island-card island-card-waiting span-2" aria-hidden="true" />
        )}
        {card}
        {preview ? (
          <>
            <TodayCard
              todaySecs={preview.todaySecs}
              goalSecs={preview.goalSecs}
              boost={earnedBoost(preview, now)}
            />
            <WeekStrip days={preview.week.days} goalSecs={preview.goalSecs} todayIndex={todayIndex(preview.week.start, now)} />
            <TotalsCard
              totalSecs={preview.totalSecs}
              streakDays={preview.streakDays}
              islandsFinished={preview.journey.island}
              weeksActive={preview.weeksActive}
            />
            <JourneyStrip journey={preview.journey} />
          </>
        ) : (
          <section className="card preview-note" aria-live="polite">
            {failed ? 'The live preview is not available right now.' : 'Loading the live preview…'}
          </section>
        )}
      </main>
    </div>
  )
}
