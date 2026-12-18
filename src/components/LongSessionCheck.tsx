import { useEffect, useRef, useState } from 'react'
import { fmtShort } from '../lib/dates'
import { timerCounts, timerCountsNow } from '../lib/journey'
import { currentState, elapsedSecs, isFresh, showToast, timer as timerAction, useApp, useNow } from '../lib/store'
import { SessionSheet } from '../sheets/SessionSheet'
import { Sheet } from './Sheet'

/** The saved sessions that have had their toast (their ids, the last few), so a stop seen again, or on a later visit, says nothing. */
const TOASTED_KEY = 'tidal_long_toasted'
const TOASTED_KEPT = 20
const RECENT_MS = 24 * 3600_000

function toastedList(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(TOASTED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function rememberToasted(id: string): void {
  try {
    localStorage.setItem(TOASTED_KEY, JSON.stringify([...toastedList().filter((each) => each !== id), id].slice(-TOASTED_KEPT)))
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
 * other way (End, Space, Notes, GetFlashed, Blank) and part of it was left uncounted, a state that holds the saved session says once, in a
 * toast, how long it was and how much counted, unless this page's own Stop was the answer. Nothing is judged from a state the page
 * received before it last became visible: a hidden tab hears nothing, so it waits for a fresh reply before it asks.
 */
export function LongSessionCheck() {
  const app = useApp()
  const { study, momentOpen } = app
  const fresh = isFresh(app)
  const now = useNow()
  const timer = study?.timer
  const startedAt = timer?.active ? timer.startedAt : null
  const secs = elapsedSecs(now)
  // Past the checked point plus the interval and not confirmed, as of a reply received while the page was visible. `round` counts the intervals the timer has gone past it: 1 for the
  // first, 2 for the next, and so on, so a question closed unanswered stays closed until the round moves on.
  const over = !!study && !!timer && startedAt !== null && timerCounts(study) && fresh && !timerCountsNow(study, now)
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
  // What this visit knows, so a blocked storage still tells only once, and when the page loaded.
  const toasted = useRef(new Set<string>())
  const loadedAt = useRef(Date.now())
  // The run this page pressed Stop on: an answer, so no toast.
  const stopped = useRef<number | null>(null)

  // Past the limit and not closed: ask (one render later, so a celebration or the walkthrough that starts with it is already known).
  useEffect(() => setAsked(wanted), [wanted])

  // The question waits for a celebration or the walkthrough to close, and once on screen stays.
  useEffect(() => {
    if (!asking) setOpened(false)
    else if (!momentOpen) setOpened(true)
  }, [asking, momentOpen])

  // The newest timer session in the state, if part of it was left uncounted (a stop past its limit, here or elsewhere) and nobody has
  // been told: say how long it was and how much counted, once. Only a session that ended after this page loaded or in the last
  // 24 hours, never a hand-added or an edited one (the person has already seen to its length), and never the one this page's
  // own Stop answered.
  useEffect(() => {
    if (!study) return
    const newest = study.sessions.filter((s) => s.source !== 'manual').sort((a, b) => b.endTime - a.endTime)[0]
    if (!newest || newest.countedMax === undefined || newest.countedMax >= newest.duration || newest.originalDuration !== undefined) return
    if (toasted.current.has(newest.id) || toastedList().includes(newest.id)) return
    if (newest.endTime < loadedAt.current && newest.endTime <= Date.now() - RECENT_MS) return
    toasted.current.add(newest.id)
    rememberToasted(newest.id)
    if (stopped.current === newest.startTime) return
    showToast(`That session was ${fmtShort(newest.duration)}; ${fmtShort(newest.countedMax)} counted towards your islands. You can fix its length in Stats.`)
  }, [study])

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
    // Fixing the length opens the edit sheet next, so no session moment comes up over it.
    await timerAction('stop', undefined, { moment: !fix })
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
