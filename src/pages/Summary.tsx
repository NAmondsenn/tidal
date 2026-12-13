import { useState } from 'react'
import { ExamsCard } from '../components/ExamsCard'
import { IslandSlot } from '../components/IslandSlot'
import { PageHead } from '../components/PageHead'
import { SubjectsCard } from '../components/SubjectsCard'
import { TimerCard } from '../components/TimerCard'
import { TodayCard } from '../components/TodayCard'
import { TotalsCard } from '../components/TotalsCard'
import { WeekStrip } from '../components/WeekStrip'
import { fmtLongDate, weekStart } from '../lib/dates'
import { goalSecs, streak, todaySecs, totalSecs, week, weeksActive } from '../lib/stats'
import { useApp, useNow } from '../lib/store'
import { ExamSheet } from '../sheets/ExamSheet'
import { SessionSheet } from '../sheets/SessionSheet'
import { SubjectSheet } from '../sheets/SubjectSheet'
import { WeekSheet } from '../sheets/WeekSheet'

/**
 * Summary, layout C: the date and title; the island (two columns) and the timer; Today, This week and the totals; Exams and
 * coursework (two columns) and Subjects. One column, in the same order, below 880px. `now` ticks every second while the timer runs
 * and wakes at midnight otherwise, so every number here, and the day itself, keeps up without a reload.
 */
export function Summary() {
  const { study } = useApp()
  const now = useNow()
  const [sheet, setSheet] = useState<'week' | 'session' | 'subject' | { exam: string } | null>(null)
  if (!study) return null

  const monday = weekStart(now)
  const thisWeek = week(study, monday, now)
  const goal = goalSecs(study)
  const hasSubjects = study.subjects.some((s) => !s.deletedAt)
  const close = () => setSheet(null)

  return (
    <>
      <div className="summary-grid">
        <PageHead eyebrow={fmtLongDate(now)} title="Summary" />
        <IslandSlot className="span-2" />
        {/* With no subject to add a session to, the way on is making one. */}
        <TimerCard now={now} onAddSession={() => setSheet(hasSubjects ? 'session' : 'subject')} />
        <TodayCard todaySecs={todaySecs(study, now)} goalSecs={goal} showStatus />
        <WeekStrip days={thisWeek.days} goalSecs={goal} todayIndex={(new Date(now).getDay() + 6) % 7} onReview={() => setSheet('week')} />
        <TotalsCard totalSecs={totalSecs(study, now)} streakDays={streak(study, now)} weeksActive={weeksActive(study, now)} />
        <ExamsCard exams={study.exams} subjects={study.subjects} onOpen={(e) => setSheet({ exam: e.id })} />
        <SubjectsCard study={study} now={now} />
      </div>
      {sheet === 'week' && <WeekSheet weekStart={monday} onClose={close} />}
      {sheet === 'session' && <SessionSheet onClose={close} />}
      {sheet === 'subject' && <SubjectSheet onClose={close} />}
      {typeof sheet === 'object' && sheet && <ExamSheet examId={sheet.exam} onClose={close} />}
    </>
  )
}
