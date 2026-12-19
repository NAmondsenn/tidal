import { useRef, useState, type CSSProperties } from 'react'
import { APP_NAMES } from '../lib/connect'
import { fmtClock } from '../lib/dates'
import { timerCounts, timerCountsNow } from '../lib/journey'
import { elapsedSecs, isFresh, selectSubject, timer as timerAction, useApp } from '../lib/store'
import { Card } from './Card'
import { useChipRow } from './useChipRow'
import { usePhone } from './usePhone'

/** Where a timer started elsewhere runs, as the note says it ("Studying · in Notes"). Tidal's own timer adds nothing. */
const SOURCES: Record<string, string> = Object.fromEntries(Object.entries(APP_NAMES).map(([id, name]) => [id, `in ${name}`]))

/**
 * The timer: what it is doing ("Counts towards" the island named `island` while idle or counting), the time, the subject
 * chips (fixed while it runs), End and Start, Pause or Resume, the Space hint (not on a phone) and "Add a session". `now` comes
 * from the page, which re-reads it every second while the timer runs.
 */
export function TimerCard({ now, onAddSession, island }: { now: number; onAddSession: () => void; island?: string }) {
  const app = useApp()
  const { study, selectedSubjectId } = app
  const phone = usePhone()
  const [busy, setBusy] = useState(false)
  // On a wide screen the chips are one row that scrolls sideways (app.css); this keeps the hidden ones in sight.
  const chipsRef = useRef<HTMLDivElement>(null)
  useChipRow(chipsRef, selectedSubjectId ?? null, study?.subjects.filter((s) => !s.deletedAt).length ?? 0)
  if (!study) return null
  const t = study.timer
  const kept = study.subjects.filter((s) => !s.deletedAt)

  // Where the time goes (boards summaryC and p1): idle with a subject chosen, and running while the timer still counts. Past
  // its checked point plus the check interval the time stops counting, and the card says so until the person confirms.
  const counts = `Counts towards ${island}`
  // Judged only on a reply received since the tab last became visible: a hidden tab's state can be behind the server's checked point.
  const fresh = isFresh(app)
  const notCounting = t.active && timerCounts(study) && fresh && !timerCountsNow(study, now)
  const running = island && (timerCountsNow(study, now) || !fresh) ? counts : 'Studying'
  const note = !t.active
    ? island && selectedSubjectId ? counts : ''
    : notCounting ? (t.paused ? 'Paused · not counting' : 'Not counting: are you still studying?')
    : t.idle ? 'Paused · no activity' : [t.paused ? 'Paused' : running, SOURCES[t.source ?? '']].filter(Boolean).join(' · ')
  const next = !t.active ? 'start' : t.paused ? 'resume' : 'pause'

  const run = async (action: 'start' | 'pause' | 'resume' | 'stop' | 'confirm') => {
    setBusy(true)
    try {
      await timerAction(action)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="timer-card">
      <div className="card-title-row">
        <h3>Timer</h3>
        <span className="timer-note">{note}</span>
      </div>
      <div className={t.active && t.paused ? 'timer-digits paused' : 'timer-digits'}>{fmtClock(elapsedSecs(now))}</div>
      {notCounting && (
        <button type="button" className="timer-confirm" disabled={busy} onClick={() => void run('confirm')}>
          I’m still studying
        </button>
      )}
      {kept.length > 0 ? (
        <div className="chips" ref={chipsRef}>
          {kept.map((s) => {
            const on = s.id === selectedSubjectId
            return (
              <button
                key={s.id}
                type="button"
                className={on ? 'chip on' : 'chip'}
                aria-pressed={on}
                disabled={t.active}
                style={{ '--chip-color': s.color } as CSSProperties}
                onClick={() => selectSubject(s.id)}
              >
                <span className="dot" aria-hidden="true" />
                {s.name}
              </button>
            )
          })}
        </div>
      ) : (
        <p className="timer-empty">Add a subject in Settings to start tracking.</p>
      )}
      <div className="timer-actions">
        <button type="button" className={t.active ? 'timer-button danger' : 'timer-button off'} disabled={!t.active || busy} onClick={() => void run('stop')}>
          End
        </button>
        {!t.active ? (
          <button type="button" className="timer-button go" disabled={!selectedSubjectId || busy} onClick={() => void run('start')}>
            Start
          </button>
        ) : t.paused ? (
          <button type="button" className="timer-button go" disabled={busy} onClick={() => void run('resume')}>
            Resume
          </button>
        ) : (
          <button type="button" className="timer-button pause" disabled={busy} onClick={() => void run('pause')}>
            Pause
          </button>
        )}
      </div>
      <div className="timer-foot">
        {!phone && (
          <span className="timer-hint">
            Press <kbd>Space</kbd> to {next}
          </span>
        )}
        <button type="button" className="link-button" onClick={onAddSession}>
          Add a session
        </button>
      </div>
    </Card>
  )
}
