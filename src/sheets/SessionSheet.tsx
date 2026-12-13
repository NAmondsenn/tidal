import { useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { Sheet } from '../components/Sheet'
import { dayKey } from '../lib/dates'
import { mutate, showToast, useApp } from '../lib/store'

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

/** The local time a date (YYYY-MM-DD) and a time (HH:MM) name, or null when they name none (a day that is not, a time the clocks skip). */
function localTime(date: string, time: string): number | null {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  if (![y, mo, d, h, mi].every(Number.isInteger)) return null
  const when = new Date(y, mo - 1, d, h, mi)
  const same = when.getFullYear() === y && when.getMonth() === mo - 1 && when.getDate() === d && when.getHours() === h && when.getMinutes() === mi
  return same ? when.getTime() : null
}

/**
 * Adds a session that was not timed: subject, date (today at the latest), start time and length. What is typed is kept here, seeded
 * once when the sheet opens, so a poll that brings new data, or a refused add, loses nothing. `day` (YYYY-MM-DD) opens it on that day.
 */
export function SessionSheet({ day, onClose }: { day?: string; onClose: () => void }) {
  const { study, selectedSubjectId } = useApp()
  const kept = (study?.subjects ?? []).filter((s) => !s.deletedAt)
  const [draft, setDraft] = useState<Draft>(() => {
    const subjectId = kept.some((s) => s.id === selectedSubjectId) ? selectedSubjectId! : ''
    return startingDraft(subjectId, day, Date.now())
  })
  const [busy, setBusy] = useState(false)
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
    if (!kept.some((s) => s.id === draft.subjectId)) return refuse('Pick a subject.', subjectRef)
    if (!draft.date) return refuse('Pick a date.', dateRef)
    if (!draft.start) return refuse('Pick a start time.', startRef)
    const startTime = localTime(draft.date, draft.start)
    if (startTime === null) return refuse('That date or time isn’t valid.', dateRef)
    const durationMins = Number(draft.hours || 0) * 60 + Number(draft.mins || 0)
    if (!Number.isInteger(durationMins) || durationMins < 1 || durationMins > 1440) return refuse(LENGTH_MESSAGE, hoursRef)
    setBusy(true)
    if (await mutate('POST', '/sessions', { subjectId: draft.subjectId, startTime, durationMins })) onClose()
    else setBusy(false)
  }
  const enterAdds = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void submit()
  }

  return (
    <Sheet
      title="Add session"
      left={
        <button type="button" className="sheet-action" onClick={onClose}>
          Cancel
        </button>
      }
      right={
        <button type="button" className="sheet-action strong" disabled={busy} onClick={() => void submit()}>
          Add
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
        </div>
      </div>
    </Sheet>
  )
}
