import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Alert } from '../components/Alert'
import { Sheet } from '../components/Sheet'
import { dayKey, fmtShort, fmtShortDate, localTime } from '../lib/dates'
import { subjectOf } from '../lib/stats'
import { mutate, showToast, useApp } from '../lib/store'
import type { Session } from '../lib/types'

interface Draft {
  subjectId: string
  date: string
  start: string
  hours: string
  mins: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const LENGTH_MESSAGE = 'Give it a length of at least a minute and at most 24 hours.'

/**
 * Where the sheet starts. Another day: 09:00 for an hour. Today: an hour ago rounded down to five minutes (never before midnight),
 * for the time since then, at most an hour and at least a minute.
 */
function startingDraft(subjectId: string, day: string | undefined, now: number): Draft {
  const today = dayKey(now)
  if (day && day !== today) return { subjectId, date: day, start: '09:00', hours: '1', mins: '0' }
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const start = new Date(Math.max(midnight, now - 60 * 60_000))
  start.setMinutes(Math.floor(start.getMinutes() / 5) * 5, 0, 0)
  const length = Math.max(1, Math.min(60, Math.floor((now - start.getTime()) / 60_000)))
  return { subjectId, date: today, start: `${pad(start.getHours())}:${pad(start.getMinutes())}`, hours: String(Math.floor(length / 60)), mins: String(length % 60) }
}

/** Where the edit sheet starts: the session as it is, its length in whole minutes (at least one). */
function sessionDraft(s: Session): Draft {
  const start = new Date(s.startTime)
  const length = Math.max(1, Math.round(s.duration / 60))
  return { subjectId: s.subjectId, date: dayKey(s.startTime), start: `${pad(start.getHours())}:${pad(start.getMinutes())}`, hours: String(Math.floor(length / 60)), mins: String(length % 60) }
}

const lengthMins = (d: Draft) => Number(d.hours || 0) * 60 + Number(d.mins || 0)

/**
 * Adds a session that was not timed (subject, date (today at the latest), start time and length), or, with `sessionId`, edits or
 * deletes that session, whoever recorded it. What is typed is kept here, seeded once when the sheet opens, so a poll that brings new
 * data, or a refused save, loses nothing. `day` (YYYY-MM-DD) opens the add sheet on that day. Saving an edit sends only the fields
 * that differ from what the sheet opened with (the server drops a timed session's pauses when its times are sent); with nothing
 * changed it just closes. The sheet closes itself if its session is deleted somewhere else.
 */
export function SessionSheet({ day, sessionId, onClose }: { day?: string; sessionId?: string; onClose: () => void }) {
  const { study, selectedSubjectId } = useApp()
  const editing = !!sessionId
  const session = sessionId ? study?.sessions.find((s) => s.id === sessionId) : undefined
  const kept = (study?.subjects ?? []).filter((s) => !s.deletedAt)
  const [seed] = useState<Draft>(() => {
    if (session) return sessionDraft(session)
    const subjectId = kept.some((s) => s.id === selectedSubjectId) ? selectedSubjectId! : ''
    return startingDraft(subjectId, day, Date.now())
  })
  const [draft, setDraft] = useState<Draft>(seed)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const gone = editing && !!study && !session
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  const id = useId()
  const subjectRef = useRef<HTMLSelectElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const startRef = useRef<HTMLInputElement>(null)
  const hoursRef = useRef<HTMLInputElement>(null)

  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }))
  const refuse = (message: string, field: RefObject<HTMLElement | null>) => {
    showToast(message)
    field.current?.focus()
  }

  const submit = async () => {
    if (busy) return
    // Adding checks everything; saving an edit checks (and sends) only what was changed.
    const subjectChanged = !editing || draft.subjectId !== seed.subjectId
    const startChanged = !editing || draft.date !== seed.date || draft.start !== seed.start
    const lengthChanged = !editing || lengthMins(draft) !== lengthMins(seed)
    if (subjectChanged && !kept.some((s) => s.id === draft.subjectId)) return refuse('Pick a subject.', subjectRef)
    let startTime = 0
    if (startChanged) {
      if (!draft.date) return refuse('Pick a date.', dateRef)
      if (!draft.start) return refuse('Pick a start time.', startRef)
      const when = localTime(draft.date, draft.start)
      if (when === null) return refuse('That date or time isn’t valid.', dateRef)
      startTime = when
    }
    const durationMins = lengthMins(draft)
    if (lengthChanged && (!Number.isInteger(durationMins) || durationMins < 1 || durationMins > 1440)) return refuse(LENGTH_MESSAGE, hoursRef)
    if (!editing) {
      setBusy(true)
      if (await mutate('POST', '/sessions', { subjectId: draft.subjectId, startTime, durationMins })) onClose()
      else setBusy(false)
      return
    }
    const body = {
      ...(subjectChanged && { subjectId: draft.subjectId }),
      ...(startChanged && { startTime }),
      ...(lengthChanged && { durationMins }),
    }
    if (Object.keys(body).length === 0) return onClose()
    setBusy(true)
    if (await mutate('PATCH', `/sessions/${encodeURIComponent(sessionId!)}`, body)) onClose()
    else setBusy(false)
  }
  const enterAdds = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void submit()
  }

  return (
    <>
      <Sheet
        title={editing ? 'Edit session' : 'Add session'}
        left={
          <button type="button" className="sheet-action" onClick={onClose}>
            Cancel
          </button>
        }
        right={
          <button type="button" className="sheet-action strong" disabled={busy} onClick={() => void submit()}>
            {editing ? 'Save' : 'Add'}
          </button>
        }
        onClose={onClose}
      >
        <div className="sheet-form">
          <div className="field">
            <label htmlFor={`${id}-subject`}>Subject</label>
            <select id={`${id}-subject`} ref={subjectRef} value={draft.subjectId} onChange={set('subjectId')}>
              <option value="" disabled>
                Choose a subject
              </option>
              {editing && !kept.some((k) => k.id === seed.subjectId) && <option value={seed.subjectId}>{study ? subjectOf(study, seed.subjectId).name : ''}</option>}
              {kept.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-date`}>Date</label>
            <input id={`${id}-date`} ref={dateRef} type="date" max={dayKey(Date.now())} value={draft.date} onChange={set('date')} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-start`}>Start time</label>
            <input id={`${id}-start`} ref={startRef} type="time" value={draft.start} onChange={set('start')} onKeyDown={enterAdds} />
          </div>
          <div className="field">
            <span className="field-label" id={`${id}-length`}>
              Length
            </span>
            <div className="length-inputs" role="group" aria-labelledby={`${id}-length`}>
              <label className="length-input">
                <input ref={hoursRef} type="number" inputMode="numeric" min={0} max={24} aria-label="Hours" value={draft.hours} onChange={set('hours')} onKeyDown={enterAdds} />
                <span aria-hidden="true">h</span>
              </label>
              <label className="length-input">
                <input type="number" inputMode="numeric" min={0} max={59} aria-label="Minutes" value={draft.mins} onChange={set('mins')} onKeyDown={enterAdds} />
                <span aria-hidden="true">min</span>
              </label>
            </div>
            {editing && session && session.source !== 'manual' && <p className="field-help">Islands count at most this session's original length.</p>}
          </div>
          {editing && (
            <button type="button" className="danger-row" onClick={() => setAsking(true)}>
              Delete session
            </button>
          )}
        </div>
      </Sheet>
      {asking && session && study && (
        <Alert
          title="Delete this session?"
          message={`${subjectOf(study, session.subjectId).name}, ${fmtShort(session.duration)} on ${fmtShortDate(session.startTime)}. It comes out of your totals.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            // Both close at once; the server's reply (the whole state) takes the session off the page.
            void mutate('DELETE', `/sessions/${encodeURIComponent(session.id)}`)
            setAsking(false)
            onClose()
          }}
        />
      )}
    </>
  )
}
