import { countdown, examEnd, fmtWhen } from '../lib/dates'
import { useNow } from '../lib/store'
import type { Exam, Subject } from '../lib/types'
import { AppLink } from './AppLink'
import { Card } from './Card'

const NO_SUBJECT = '#8e8e93'
const SHOWN = 5

/**
 * The next five exams and coursework deadlines, soonest first, each with its subject's colour, what and when, and how long to go
 * (refreshed every 30 seconds). A phone keeps to the kind and the time: the parts marked wide-only are left out there.
 */
export function ExamsCard({ exams, subjects }: { exams: Exam[]; subjects: Subject[] }) {
  const now = useNow(30_000, true)
  const upcoming = exams.filter((e) => now < examEnd(e)).sort((a, b) => a.at - b.at).slice(0, SHOWN)
  return (
    <Card className="exams-card span-2">
      <div className="card-title-row exams-head">
        <h3>Exams and coursework</h3>
        <AppLink to="/exams">All</AppLink>
      </div>
      {upcoming.length === 0 && <p className="card-empty">Nothing coming up.</p>}
      {upcoming.map((e) => {
        // Only a subject that is kept names an entry; a deleted one leaves it grey, as the Exams page does.
        const subject = subjects.find((s) => s.id === e.subjectId && !s.deletedAt)
        const { text, soon } = countdown(e, now)
        return (
          <div key={e.id} className="exam-row">
            <span className="exam-dot" style={{ background: subject?.color ?? NO_SUBJECT }} />
            <div className="exam-text">
              <div className="exam-name">{e.name}</div>
              <div className="exam-detail">
                {e.kind === 'coursework' ? (
                  <>
                    Coursework · <span className="wide-only">due </span>
                    {fmtWhen(e.at)}
                  </>
                ) : (
                  <>Exam · {fmtWhen(e.at)}</>
                )}
                {e.kind === 'exam' && e.durationMin ? <span className="wide-only"> · {e.durationMin} min</span> : null}
                {e.kind === 'exam' && e.location ? <span className="wide-only"> · {e.location}</span> : null}
                {subject && <span className="wide-only"> · {subject.name}</span>}
              </div>
            </div>
            <span className={soon ? 'exam-count soon' : 'exam-count'}>
              {text.startsWith('in ') ? (
                <>
                  <span className="wide-only">in </span>
                  {text.slice(3)}
                </>
              ) : (
                text
              )}
            </span>
          </div>
        )
      })}
    </Card>
  )
}
