import { useEffect, useRef, useState } from 'react'
import { fmtShort } from '../lib/dates'
import { timerCounts, timerCountsNow } from '../lib/journey'
import { currentState, elapsedSecs, showToast, timer as timerAction, useApp, useNow } from '../lib/store'
import { SessionSheet } from '../sheets/SessionSheet'
import { Sheet } from './Sheet'

/** Which timer runs have had their toast, each by when the run started (so a stop seen twice says it once). */
const TOASTED_KEY = 'tidal_long_toasted'

function toastedBefore(startedAt: number): boolean {
  try {
    return localStorage.getItem(TOASTED_KEY) === String(startedAt)
  } catch {
    return false
  }
}

function rememberToasted(startedAt: number): void {
  try {
    localStorage.setItem(TOASTED_KEY, String(startedAt))
  } catch {
    // Storage can be blocked: this visit still remembers it (see `toasted` below).
  }
}

/**
 * The guard against a forgotten timer, mounted once for every signed-in page. A timer's time counts towards the islands up to its
 * checked point plus the check interval (Settings). When the running timer (whoever started it) passes that, this asks whether you
 * are still studying: Keep going (which confirms, so the time counts again and the question comes back after another interval),
 * Stop now, or Stop and fix the length (which stops it and opens the saved session's edit sheet). Nothing stops unless you press
 * a button. Closing it with Escape or by tapping outside confirms nothing: it comes back when the next interval passes, or when the
 * page is loaded again. If a celebration or the walkthrough is showing, the question waits until it closes. If such a run ends some
 * other way while it was not counting and nobody answered (End, Space, Notes, GetFlashed), this page says once, in a toast, how
 * long the session was.
 */
export function LongSessionCheck() {
  const { study, momentOpen } = useApp()
  const now = useNow()
  const timer = study?.timer
  const startedAt = timer?.active ? timer.startedAt : null
  const secs = elapsedSecs(now)
  // Past the checked point plus the interval and not confirmed. `round` counts the intervals the timer has gone past it: 1 for the
  // first, 2 for the next, and so on, so a question closed unanswered stays closed until the round moves on.
  const over = !!study && !!timer && startedAt !== null && timerCounts(study) && !timerCountsNow(study, now)
  const round = over ? Math.max(1, Math.floor((secs * 1000 - timer.checkedMs) / Math.max(1, timer.checkEveryMs))) : 0
  const due = over ? `${startedAt}:${timer.checkedMs}:${round}` : null

  // The question closed without an answer (by `due`), the question on screen, the run to open the edit sheet for once it is
  // saved, and the session being edited. Nothing here is saved: a reloaded page asks again.
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  const [opened, setOpened] = useState(false)
  const [fixing, setFixing] = useState<number | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const wanted = due !== null && dismissed !== due
  const asking = wanted && asked
  // What this visit knows, so a blocked storage still tells only once.
  const toasted = useRef<number | null>(null)
  // The run this page pressed Stop on (an answer, so no toast), and the last run it saw going (with how long it had counted, and
  // whether it was past its limit).
  const stopped = useRef<number | null>(null)
  const last = useRef<{ startedAt: number; secs: number; over: boolean } | null>(null)

  // Past the limit and not closed: ask (one render later, so a celebration or the walkthrough that starts with it is already known).
  useEffect(() => setAsked(wanted), [wanted])

  // The question waits for a celebration or the walkthrough to close, and once on screen stays.
  useEffect(() => {
    if (!asking) setOpened(false)
    else if (!momentOpen) setOpened(true)
  }, [asking, momentOpen])

  // The run that was going has ended, for any reason: if this page saw it past its limit and nobody answered, say how long it was, once.
  useEffect(() => {
    if (!study) return
    const prev = last.current
    if (prev && prev.startedAt !== startedAt) {
      const run = prev.startedAt
      if (prev.over && stopped.current !== run && toasted.current !== run && !toastedBefore(run)) {
        toasted.current = run
        rememberToasted(run)
        const saved = study.sessions.filter((s) => s.startTime === run).sort((a, b) => b.endTime - a.endTime)[0]
        showToast(`That session was ${fmtShort(saved ? saved.duration : prev.secs)}. You can fix its length in Stats.`)
      }
    }
    last.current = startedAt === null ? null : { startedAt, secs, over }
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
    if (busy || !asking || startedAt === null) return
    const run = startedAt
    setBusy(true)
    if (!stop) {
      // The server moves the checked point to the elapsed time; its reply ends the question. Refused (a toast says why), it stays.
      await timerAction('confirm')
      setBusy(false)
      return
    }
    // Marked first: the stop is the person's answer, so it must not read as a stop nobody answered.
    stopped.current = run
    await timerAction('stop')
    setBusy(false)
    const after = currentState().study?.timer
    if (after?.active && after.startedAt === run) {
      // Refused (a toast says why): the question stays and can be answered again.
      stopped.current = null
      return
    }
    if (fix) setFixing(run)
  }

  return (
    <>
      {asking && opened && timer && (
        <Sheet title="Still studying?" onClose={() => setDismissed(due)}>
          <div className="sheet-form">
            <p className="sheet-message">
              {`This timer has been running for ${fmtShort(secs)}. Time after ${fmtShort(Math.round((timer.checkedMs + timer.checkEveryMs) / 1000))} counts towards your islands once you say you’re still studying.`}
            </p>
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
