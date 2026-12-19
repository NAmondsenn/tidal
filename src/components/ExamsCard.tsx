import { examEnd } from '../lib/dates'
import { useNow } from '../lib/store'
import type { Exam, Subject } from '../lib/types'
import { AppLink } from './AppLink'
import { Card } from './Card'
import { ExamRow } from './ExamRow'

const SHOWN = 5

/**
 * The next five exams and coursework deadlines, soonest first (coursework that is done is left out), each a button that opens it. Each shows its subject's colour, what
 * and when, and how long to go (refreshed every 30 seconds).
 */
export function ExamsCard({ exams, subjects, onOpen }: { exams: Exam[]; subjects: Subject[]; onOpen: (exam: Exam) => void }) {
  const now = useNow(30_000, true)
  const upcoming = exams.filter((e) => !e.doneAt && now < examEnd(e)).sort((a, b) => a.at - b.at).slice(0, SHOWN)
  return (
    <Card className="exams-card span-2">
      <div className="card-title-row exams-head">
        <h3>Exams and coursework</h3>
        <AppLink to="/exams">All</AppLink>
      </div>
      {upcoming.length === 0 && <p className="card-empty">Nothing coming up.</p>}
      {/* No box of its own (display: contents) except on a wide screen, where it scrolls inside the card. */}
      <div className="exam-list">
        {upcoming.map((e) => (
          <ExamRow key={e.id} exam={e} subjects={subjects} now={now} onOpen={onOpen} />
        ))}
      </div>
    </Card>
  )
}
