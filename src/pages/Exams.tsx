import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Card } from '../components/Card'
import { ExamRow } from '../components/ExamRow'
import { PageHead } from '../components/PageHead'
import { examEnd } from '../lib/dates'
import { mutate, useApp, useNow } from '../lib/store'
import type { Exam } from '../lib/types'
import { ExamSheet } from '../sheets/ExamSheet'

/**
 * Exams and coursework: what is coming up, soonest first, each a row that opens it, and Add entry. Coursework rows also have a tick
 * that marks them done (they stay in place, greyed). Entries that have ended wait behind "Show N past entries" (latest first,
 * dimmed). The countdowns refresh every 30 seconds, and an entry moves to the past when it ends.
 */
export function Exams() {
  const { study } = useApp()
  const now = useNow(30_000, true)
  // The sheet that is open: for the entry with this id, or for a new one (no id). Whether the past entries show is not kept past this visit.
  const [sheet, setSheet] = useState<{ id?: string } | null>(null)
  const [showPast, setShowPast] = useState(false)
  if (!study) return null

  const upcoming = study.exams.filter((e) => now < examEnd(e)).sort((a, b) => a.at - b.at)
  const past = study.exams.filter((e) => now >= examEnd(e)).sort((a, b) => b.at - a.at)
  const entries = past.length === 1 ? 'entry' : 'entries'
  const close = () => setSheet(null)
  // The server's reply (the whole state) shows the tick; a refusal shows as a toast and leaves the row alone.
  const tick = (e: Exam) => void mutate('PATCH', `/exams/${encodeURIComponent(e.id)}`, { done: !e.doneAt })

  return (
    <>
      <div className="exams-page">
        <PageHead title="Exams and coursework" />
        {study.exams.length === 0 && <p className="page-sub">Add your exams and coursework deadlines. They’re shared with GetFlashed and Blank.</p>}
        <Card className="exams-group exams-upcoming">
          {upcoming.length > 0 && <h2>Upcoming</h2>}
          {upcoming.map((e) => (
            <ExamRow key={e.id} exam={e} subjects={study.subjects} now={now} onOpen={(x) => setSheet({ id: x.id })} onTick={tick} full />
          ))}
          <button type="button" className="add-row" onClick={() => setSheet({})}>
            <Plus size={16} aria-hidden="true" /> Add entry
          </button>
        </Card>
        {past.length > 0 && (
          <Card className="exams-group exams-past">
            <button type="button" className="toggle-row" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
              {showPast ? 'Hide' : 'Show'} {past.length} past {entries}
            </button>
            {showPast && past.map((e) => <ExamRow key={e.id} exam={e} subjects={study.subjects} now={now} onOpen={(x) => setSheet({ id: x.id })} onTick={tick} full past />)}
          </Card>
        )}
      </div>
      {sheet && <ExamSheet examId={sheet.id} onClose={close} />}
    </>
  )
}
