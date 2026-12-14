import { useEffect, useRef, useState } from 'react'
import { fmtShort } from '../lib/dates'
import { currentState, elapsedSecs, showToast, timer as timerAction, useApp, useNow } from '../lib/store'
import { SessionSheet } from '../sheets/SessionSheet'
import { Sheet } from './Sheet'

/** Which timer runs have been answered (Keep going, Stop now, Stop and fix) and which have had their toast, each by when the run started. */
const CHECKED_KEY = 'tidal_long_checked'
const TOASTED_KEY = 'tidal_long_toasted'

function remembered(key: string, startedAt: number): boolean {
  try {
    return localStorage.getItem(key) === String(startedAt)
  } catch {
    return false
  }
}

function remember(key: string, startedAt: number | null): void {
  try {
    if (startedAt === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(startedAt))
  } catch {
    // Storage can be blocked: this visit still remembers it (see `answered` and `toasted` below).
  }
}

/**
 * The guard against a forgotten timer, mounted once for every signed-in page. When the running timer (whoever started it) has counted
 * as long as Settings says, it asks whether you are still studying, once per run: Keep going, Stop now, or Stop and fix the length
 * (which stops it and opens the saved session's edit sheet). Nothing stops unless you press a button. If a celebration or the
 * walkthrough is showing, the question waits until it closes. If such a run ends some other way before it was answered (End, Space,
 * Notes, GetFlashed), this page says once, in a toast, how long the session was.
 */
export function LongSessionCheck() {
  const { study, momentOpen } = useApp()
  const now = useNow()
  const timer = study?.timer
  const hours = study?.settings.longSessionHours ?? 0
  const startedAt = timer?.active ? timer.startedAt : null
  const secs = elapsedSecs(now)
  const over = startedAt !== null && hours > 0 && secs >= hours * 3600

  // The run the question is open for, the run to open the edit sheet for once it is saved, and the session being edited.
  const [asking, setAsking] = useState<number | null>(null)
  // The run whose question is on screen: it waits for a celebration or the walkthrough to close, and once on screen stays.
  const [opened, setOpened] = useState<number | null>(null)
  const [fixing, setFixing] = useState<number | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // What this visit knows, so a blocked storage still asks and tells only once.
  const answered = useRef<number | null>(null)
  const toasted = useRef<number | null>(null)
  // The run this page has seen past the setting, and the last run it saw going (with how long it had counted).
  const sawLong = useRef<number | null>(null)
  const last = useRef<{ startedAt: number; secs: number } | null>(null)

  const isAnswered = (run: number) => answered.current === run || remembered(CHECKED_KEY, run)
  const markAnswered = (run: number) => {
    answered.current = run
    remember(CHECKED_KEY, run)
  }

  // Past the setting: ask, unless this run was answered already.
  useEffect(() => {
    if (!over || startedAt === null) return
    sawLong.current = startedAt
    if (!isAnswered(startedAt)) setAsking(startedAt)
  }, [over, startedAt])

  useEffect(() => {
    if (asking === null) setOpened(null)
    else if (!momentOpen) setOpened(asking)
  }, [asking, momentOpen])

  // The run that was going has ended, for any reason: if this page saw it past the setting and nobody answered, say how long it was, once.
  useEffect(() => {
    if (!study) return
    const prev = last.current
    if (prev && prev.startedAt !== startedAt) {
      const run = prev.startedAt
      if (sawLong.current === run && !isAnswered(run) && toasted.current !== run && !remembered(TOASTED_KEY, run)) {
        toasted.current = run
        remember(TOASTED_KEY, run)
        const saved = study.sessions.filter((s) => s.startTime === run).sort((a, b) => b.endTime - a.endTime)[0]
        showToast(`That session was ${fmtShort(saved ? saved.duration : prev.secs)}. You can fix its length in Stats.`)
      }
    }
    last.current = startedAt === null ? null : { startedAt, secs }
  })

  // Stopped with "fix the length": open the edit sheet for the session as soon as the state holds it (the newest with that start).
  useEffect(() => {
    if (fixing === null || !study) return
    const saved = study.sessions.filter((s) => s.startTime === fixing).sort((a, b) => b.endTime - a.endTime)[0]
    if (!saved) return
    setFixing(null)
    setEditing(saved.id)
  }, [fixing, study])

  const answer = async (stop: boolean, fix: boolean) => {
    if (busy || asking === null) return
    const run = asking
    if (!stop) {
      markAnswered(run)
      setAsking(null)
      return
    }
    // Marked first: the stop is the person's answer, so it must not read as a stop nobody answered.
    markAnswered(run)
    setBusy(true)
    await timerAction('stop')
    setBusy(false)
    const after = currentState().study?.timer
    if (after?.active && after.startedAt === run) {
      // Refused (a toast says why): the question stays and can be answered again.
      answered.current = null
      remember(CHECKED_KEY, null)
      return
    }
    setAsking(null)
    if (fix) setFixing(run)
  }

  return (
    <>
      {asking !== null && asking === startedAt && opened === asking && (
        <Sheet title="Still studying?" onClose={() => void answer(false, false)}>
          <div className="sheet-form">
            <p className="sheet-message">{`This timer has been running for ${fmtShort(secs)}.`}</p>
            <div className="long-check-actions">
              <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void answer(false, false)}>
                Keep going
              </button>
              <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void answer(true, false)}>
                Stop now
              </button>
              <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void answer(true, true)}>
                Stop and fix the length
              </button>
            </div>
          </div>
        </Sheet>
      )}
      {editing !== null && <SessionSheet sessionId={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
