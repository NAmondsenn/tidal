import { ChevronRight } from 'lucide-react'
import { countdown, fmtWhen } from '../lib/dates'
import type { Exam, Subject } from '../lib/types'

const NO_SUBJECT = '#8e8e93'

/**
 * One exam or piece of coursework as a button that opens it: its subject's colour, what and when, and how long to go. Only a subject
 * that is kept names an entry; a deleted one leaves it grey. On Summary a phone keeps to the kind and the time (the parts marked
 * wide-only are left out there); `full` is the Exams page, which always shows everything and ends the row with a chevron. `past`
 * dims the row.
 */
export function ExamRow({ exam, subjects, now, onOpen, full, past }: {
  exam: Exam
  subjects: Subject[]
  now: number
  onOpen: (exam: Exam) => void
  full?: boolean
  past?: boolean
}) {
  const subject = subjects.find((s) => s.id === exam.subjectId && !s.deletedAt)
  const { text, soon } = countdown(exam, now)
  const wide = full ? undefined : 'wide-only'
  const className = ['exam-row', full && 'full', past && 'past'].filter(Boolean).join(' ')
  return (
    <button type="button" className={className} onClick={() => onOpen(exam)}>
      <span className="exam-dot" style={{ background: subject?.color ?? NO_SUBJECT }} />
      <span className="exam-text">
        <span className="exam-name">{exam.name}</span>
        <span className="exam-detail">
          {exam.kind === 'coursework' ? (
            <>
              Coursework · <span className={wide}>due </span>
              {fmtWhen(exam.at)}
            </>
          ) : (
            <>Exam · {fmtWhen(exam.at)}</>
          )}
          {exam.kind === 'exam' && exam.durationMin ? <span className={wide}> · {exam.durationMin} min</span> : null}
          {exam.kind === 'exam' && exam.location ? <span className={wide}> · {exam.location}</span> : null}
          {subject && <span className={wide}> · {subject.name}</span>}
        </span>
      </span>
      <span className={soon ? 'exam-count soon' : 'exam-count'}>
        {!full && text.startsWith('in ') ? (
          <>
            <span className="wide-only">in </span>
            {text.slice(3)}
          </>
        ) : (
          text
        )}
      </span>
      {full && <ChevronRight size={16} className="exam-chevron" aria-hidden="true" />}
    </button>
  )
}
