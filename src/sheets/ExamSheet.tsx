import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Alert } from '../components/Alert'
import { Segmented } from '../components/Segmented'
import { Sheet } from '../components/Sheet'
import { addDays, dayKey, localTime } from '../lib/dates'
import { mutate, useApp } from '../lib/store'
import type { Exam } from '../lib/types'

interface Draft {
  kind: Exam['kind']
  name: string
  subjectId: string
  /** The date and time as a datetime-local field holds them: YYYY-MM-DDTHH:MM. */
  at: string
  length: string
  location: string
  notes: string
  /** Coursework only: whether it is marked done. */
  done: boolean
}

const pad = (n: number) => String(n).padStart(2, '0')
const KINDS = [
  { value: 'exam', label: 'Exam' },
  { value: 'coursework', label: 'Coursework' },
] as const

/** A time as a datetime-local field writes it. */
function fieldTime(ms: number): string {
  const d = new Date(ms)
  return `${dayKey(ms)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Where the sheet starts: the entry as it is, or an exam tomorrow at 09:00. A subject that has been deleted since reads as None. */
function startingDraft(exam: Exam | undefined, keptIds: string[], now: number): Draft {
  if (!exam) return { kind: 'exam', name: '', subjectId: '', at: `${dayKey(addDays(now, 1))}T09:00`, length: '', location: '', notes: '', done: false }
  return {
    kind: exam.kind,
    name: exam.name,
    subjectId: exam.subjectId && keptIds.includes(exam.subjectId) ? exam.subjectId : '',
    at: fieldTime(exam.at),
    length: exam.durationMin === null ? '' : String(exam.durationMin),
    location: exam.location,
    notes: exam.notes,
    done: !!exam.doneAt,
  }
}

/**
 * Adds or edits an exam or piece of coursework (`examId` is the one being edited). What is typed is kept here, seeded once when the
 * sheet opens, so a poll that brings new data, or a refused save, loses nothing. Coursework has no length or place. The sheet closes
 * itself if its entry is deleted somewhere else. An existing piece of coursework also has a Done switch; `done` is sent only when it
 * was changed, and never for an exam (the server refuses it).
 */
export function ExamSheet({ examId, onClose }: { examId?: string; onClose: () => void }) {
  const { study } = useApp()
  const exam = examId ? study?.exams.find((e) => e.id === examId) : undefined
  const kept = (study?.subjects ?? []).filter((s) => !s.deletedAt)
  const [seed] = useState(() => startingDraft(exam, kept.map((s) => s.id), Date.now()))
  const [draft, setDraft] = useState<Draft>(seed)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const id = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const atRef = useRef<HTMLInputElement>(null)

  const gone = !!examId && !!study && !exam
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  // A new entry starts on its name, unless something else has already taken the focus.
  useEffect(() => {
    if (examId) return
    const timer = setTimeout(() => {
      const active = document.activeElement
      if (!active || active === document.body || active.getAttribute('role') === 'dialog') nameRef.current?.focus()
    }, 60)
    return () => clearTimeout(timer)
  }, [examId])

  const set = (key: Exclude<keyof Draft, 'done'>) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }))
  const coursework = draft.kind === 'coursework'

  const submit = async () => {
    if (busy) return
    const name = draft.name.trim()
    if (!name) return void nameRef.current?.focus()
    const [date, time] = draft.at.split('T')
    // The time as it was, when the field is left alone: the field only holds whole minutes.
    const at = exam && draft.at === seed.at ? exam.at : date && time ? localTime(date, time) : null
    if (at === null) return void atRef.current?.focus()
    const body = {
      kind: draft.kind,
      name,
      at,
      subjectId: kept.some((s) => s.id === draft.subjectId) ? draft.subjectId : null,
      location: coursework ? '' : draft.location.trim(),
      durationMin: coursework || draft.length.trim() === '' ? null : Number(draft.length),
      notes: draft.notes.trim(),
      ...(examId && coursework && draft.done !== seed.done ? { done: draft.done } : {}),
    }
    setBusy(true)
    const done = examId ? await mutate('PATCH', `/exams/${encodeURIComponent(examId)}`, body) : await mutate('POST', '/exams', body)
    if (done) onClose()
    else setBusy(false)
  }
  const enterSaves = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void submit()
  }

  return (
    <>
      <Sheet
        title={examId ? 'Edit entry' : 'New entry'}
        left={
          <button type="button" className="sheet-action" onClick={onClose}>
            Cancel
          </button>
        }
        right={
          <button type="button" className="sheet-action strong" disabled={busy} onClick={() => void submit()}>
            {examId ? 'Done' : 'Add'}
          </button>
        }
        onClose={onClose}
      >
        <div className="sheet-form">
          <div className="kind-choice">
            <Segmented label="Kind" value={draft.kind} options={KINDS} onChange={(kind) => setDraft((d) => ({ ...d, kind }))} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-name`}>Name</label>
            <input id={`${id}-name`} ref={nameRef} type="text" maxLength={200} autoComplete="off" placeholder="Name" value={draft.name} onChange={set('name')} onKeyDown={enterSaves} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-subject`}>Subject</label>
            <select id={`${id}-subject`} value={draft.subjectId} onChange={set('subjectId')}>
              <option value="">None</option>
              {kept.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-at`}>{coursework ? 'Due' : 'Date and time'}</label>
            <input id={`${id}-at`} ref={atRef} type="datetime-local" value={draft.at} onChange={set('at')} onKeyDown={enterSaves} />
          </div>
          {!coursework && (
            <>
              <div className="field">
                <label htmlFor={`${id}-length`}>Length (minutes)</label>
                <input id={`${id}-length`} type="number" inputMode="numeric" min={0} max={1440} placeholder="Optional" value={draft.length} onChange={set('length')} onKeyDown={enterSaves} />
              </div>
              <div className="field">
                <label htmlFor={`${id}-location`}>Location</label>
                <input id={`${id}-location`} type="text" maxLength={200} autoComplete="off" placeholder="Optional" value={draft.location} onChange={set('location')} onKeyDown={enterSaves} />
              </div>
            </>
          )}
          {examId && coursework && (
            <div className="field-switch">
              <label htmlFor={`${id}-done`}>Mark as completed</label>
              <button
                id={`${id}-done`}
                type="button"
                role="switch"
                className="switch"
                aria-checked={draft.done}
                onClick={() => setDraft((d) => ({ ...d, done: !d.done }))}
              >
                <span className="switch-knob" aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="field">
            <label htmlFor={`${id}-notes`}>Notes</label>
            <textarea id={`${id}-notes`} rows={3} maxLength={2000} placeholder="Optional" value={draft.notes} onChange={set('notes')} />
          </div>
          {examId && (
            <button type="button" className="danger-row" onClick={() => setAsking(true)}>
              Delete entry
            </button>
          )}
        </div>
      </Sheet>
      {asking && exam && (
        <Alert
          title={`Delete “${exam.name}”?`}
          message="It’s removed from GetFlashed and Blank too."
          confirmLabel="Delete"
          danger
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            // Both close at once; the server's reply (the whole state) takes the entry off the page.
            void mutate('DELETE', `/exams/${encodeURIComponent(exam.id)}`)
            setAsking(false)
            onClose()
          }}
        />
      )}
    </>
  )
}
