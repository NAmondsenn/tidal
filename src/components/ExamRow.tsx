import type { CSSProperties } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { countdown, fmtWhen } from '../lib/dates'
import type { Exam, Subject } from '../lib/types'

const NO_SUBJECT = '#8e8e93'

/**
 * One exam or piece of coursework: its subject's colour, what and when, and how long to go. The row holds two sibling buttons, never
 * one inside the other: the tick (coursework on a page that passes `onTick`) and the one that opens the entry. An exam, or coursework
 * on Summary, has just its dot in the tick's place. Only a subject that is kept names an entry; a deleted one leaves it grey. On
 * Summary a phone keeps to the kind and the time (the parts marked wide-only are left out there); `full` is the Exams page, which
 * always shows everything and ends the row with a chevron. `past` and done coursework dim the row, and a done one says "Completed" where
 * the countdown was.
 */
export function ExamRow({ exam, subjects, now, onOpen, onTick, full, past }: {
  exam: Exam
  subjects: Subject[]
  now: number
  onOpen: (exam: Exam) => void
  /** Marks the coursework done, or not done again. Without it the row has no tick. */
  onTick?: (exam: Exam) => void
  full?: boolean
  past?: boolean
}) {
  const subject = subjects.find((s) => s.id === exam.subjectId && !s.deletedAt)
  const colour = subject?.color ?? NO_SUBJECT
  const coursework = exam.kind === 'coursework'
  const done = coursework && !!exam.doneAt
  const { text, soon } = countdown(exam, now)
  const wide = full ? undefined : 'wide-only'
  const className = ['exam-row', full && 'full', past && 'past', done && 'done'].filter(Boolean).join(' ')
  return (
    <div className={className}>
      {coursework && onTick ? (
        <button
          type="button"
          className="exam-tick"
          style={{ '--tick': colour } as CSSProperties}
          aria-label={`Mark ${exam.name} as ${done ? 'not completed' : 'completed'}`}
          aria-pressed={done}
          onClick={() => onTick(exam)}
        >
          <span className="exam-tick-ring">{done && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span>
        </button>
      ) : (
        <span className="exam-lead">
          <span className="exam-dot" style={{ background: colour }} />
        </span>
      )}
      <button type="button" className="exam-open" onClick={() => onOpen(exam)}>
        <span className="exam-text">
          <span className="exam-name">{exam.name}</span>
          <span className="exam-detail">
            {coursework ? (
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
        <span className={soon && !done ? 'exam-count soon' : 'exam-count'}>
          {done ? (
            'Completed'
          ) : !full && text.startsWith('in ') ? (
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
    </div>
  )
}
