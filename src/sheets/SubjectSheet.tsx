import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { LibraryBig } from 'lucide-react'
import { Alert } from '../components/Alert'
import { Sheet } from '../components/Sheet'
import { currentState, mutate, selectSubject, useApp } from '../lib/store'
import type { Subject } from '../lib/types'

/** The twelve subject colours, in the server's order (server/study.mjs). */
export const SUBJECT_COLOURS = ['#007aff', '#30b0c7', '#34c759', '#ffcc00', '#ff9500', '#ff3b30', '#ff2d55', '#af52de', '#5856d6', '#00c7be', '#a2845e', '#8e8e93']

/** A subject's round initial in its colour; with no name yet, a books icon. */
export function SubjectAvatar({ name, color, large }: { name: string; color: string; large?: boolean }) {
  const initial = name.trim().charAt(0).toUpperCase()
  return (
    <span className={large ? 'subject-avatar large' : 'subject-avatar'} style={{ background: color }} aria-hidden="true">
      {initial || <LibraryBig size={large ? 30 : 16} />}
    </span>
  )
}

/** A new subject's colour: the first that no kept subject has, else the first. */
function freeColour(kept: Subject[]): string {
  const used = new Set(kept.map((s) => s.color.toLowerCase()))
  return SUBJECT_COLOURS.find((c) => !used.has(c)) ?? SUBJECT_COLOURS[0]
}

/**
 * Adds or edits a subject (`subjectId` is the one being edited): its name and one of twelve colours, and for an edit, Delete
 * subject. What is typed is kept here, seeded once when the sheet opens, so a poll or a refused save loses nothing. A new subject
 * is chosen for the timer unless the timer is running. The sheet closes itself if its subject is deleted somewhere else.
 */
export function SubjectSheet({ subjectId, onClose }: { subjectId?: string; onClose: () => void }) {
  const { study } = useApp()
  const subject = subjectId ? study?.subjects.find((s) => s.id === subjectId && !s.deletedAt) : undefined
  const [draft, setDraft] = useState(() => {
    const kept = (study?.subjects ?? []).filter((s) => !s.deletedAt)
    return subject ? { name: subject.name, color: subject.color.toLowerCase() } : { name: '', color: freeColour(kept) }
  })
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const id = useId()
  const nameRef = useRef<HTMLInputElement>(null)

  const gone = !!subjectId && !!study && !subject
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  // A new subject starts on its name, unless something else has already taken the focus.
  useEffect(() => {
    if (subjectId) return
    const timer = setTimeout(() => {
      const active = document.activeElement
      if (!active || active === document.body || active.getAttribute('role') === 'dialog') nameRef.current?.focus()
    }, 60)
    return () => clearTimeout(timer)
  }, [subjectId])

  const name = draft.name.trim()
  const submit = async () => {
    if (busy || !name) return
    setBusy(true)
    const body = { name, color: draft.color }
    const done = subjectId ? await mutate('PATCH', `/subjects/${encodeURIComponent(subjectId)}`, body) : await mutate('POST', '/subjects', body)
    if (!done) return setBusy(false)
    if (!subjectId) {
      // The server adds a new subject at the end of the list: that one is chosen, as on the old page.
      const after = currentState().study
      const kept = after?.subjects.filter((s) => !s.deletedAt) ?? []
      if (!after?.timer.active && kept.length) selectSubject(kept[kept.length - 1].id)
    }
    onClose()
  }
  const enterSaves = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void submit()
  }

  return (
    <>
      <Sheet
        title={subjectId ? 'Edit subject' : 'New subject'}
        left={
          <button type="button" className="sheet-action" onClick={onClose}>
            Cancel
          </button>
        }
        right={
          <button type="button" className="sheet-action strong" disabled={busy || !name} onClick={() => void submit()}>
            {subjectId ? 'Done' : 'Add'}
          </button>
        }
        onClose={onClose}
      >
        <div className="sheet-form subject-form">
          <SubjectAvatar name={draft.name} color={draft.color} large />
          <div className="field">
            <label htmlFor={`${id}-name`}>Name</label>
            <input
              id={`${id}-name`}
              ref={nameRef}
              className="subject-name-input"
              type="text"
              maxLength={40}
              autoComplete="off"
              placeholder="Subject name"
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onKeyDown={enterSaves}
            />
          </div>
          <div className="swatches" role="group" aria-label="Colour">
            {SUBJECT_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                className={c === draft.color ? 'swatch on' : 'swatch'}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                aria-pressed={c === draft.color}
                onClick={() => setDraft((d) => ({ ...d, color: c }))}
              />
            ))}
          </div>
          {subjectId && (
            <button type="button" className="danger-row" onClick={() => setAsking(true)}>
              Delete subject
            </button>
          )}
        </div>
      </Sheet>
      {asking && subject && (
        <Alert
          title={`Delete “${subject.name}”?`}
          message="It’s removed from Notes, GetFlashed and Blank too. Its notes go to the Trash in Notes, a flashcard deck that still has cards is kept, and Blank keeps the stars it has. Past sessions stay in your stats."
          confirmLabel="Delete"
          danger
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            // Both close at once; the server's reply (the whole state) takes the subject off the page.
            void mutate('DELETE', `/subjects/${encodeURIComponent(subject.id)}`)
            setAsking(false)
            onClose()
          }}
        />
      )}
    </>
  )
}
