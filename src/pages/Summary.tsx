import { useState } from 'react'
import { ExamsCard } from '../components/ExamsCard'
import { IslandCard } from '../components/IslandCard'
import { PageHead } from '../components/PageHead'
import { SubjectsCard } from '../components/SubjectsCard'
import { TimerCard } from '../components/TimerCard'
import { TodayCard } from '../components/TodayCard'
import { TotalsCard } from '../components/TotalsCard'
import { WeekStrip } from '../components/WeekStrip'
import { fmtLongDate, weekStart } from '../lib/dates'
import { ISLANDS, boostLine, liveJourney, timerCounts } from '../lib/journey'
import { navigate } from '../lib/router'
import { goalSecs, streak, todaySecs, totalSecs, week, weeksActive } from '../lib/stats'
import { replayJourney, useApp, useNow } from '../lib/store'
import { ExamSheet } from '../sheets/ExamSheet'
import { SessionSheet } from '../sheets/SessionSheet'
import { SubjectSheet } from '../sheets/SubjectSheet'
import { WeekSheet } from '../sheets/WeekSheet'

/**
 * Summary, layout C: the date and title; the island (two columns) and the timer; Today, This week and the totals; Exams and
 * coursework (two columns) and Subjects. One column, in the same order, below 880px. `now` ticks every second while the timer runs
 * and wakes at midnight otherwise, so every number here, and the day itself, keeps up without a reload. The island card shows
 * the live journey (the running timer added), so its upgrades and "next in" move with the timer; its picture is drawn again
 * only when an upgrade lands or a feature grows, and the new pieces drop in (for this account, so it is given the user id).
 */
export function Summary() {
  const { study, user } = useApp()
  const now = useNow()
  const [sheet, setSheet] = useState<'week' | 'session' | 'subject' | { exam: string } | null>(null)
  if (!study) return null

  const monday = weekStart(now)
  const thisWeek = week(study, monday, now)
  const goal = goalSecs(study)
  const hasSubjects = study.subjects.some((s) => !s.deletedAt)
  const journey = liveJourney(study.journey, study, now)
  const today = todaySecs(study, now)
  const close = () => setSheet(null)

  return (
    <>
      <div className="summary-grid">
        <PageHead eyebrow={fmtLongDate(now)} title="Summary" />
        <IslandCard className="span-2" journey={journey} figures={study.journey.features} onMap={() => navigate('/map')} onReplay={replayJourney} userId={user?.id} />
        {/* With no subject to add a session to, the way on is making one. */}
        <TimerCard now={now} island={ISLANDS[journey.island].name} onAddSession={() => setSheet(hasSubjects ? 'session' : 'subject')} />
        <TodayCard
          todaySecs={today}
          goalSecs={goal}
          showStatus
          boost={boostLine(study.journey, { todaySecs: today, goalSecs: goal, now, counting: timerCounts(study) })}
        />
        <WeekStrip days={thisWeek.days} goalSecs={goal} todayIndex={(new Date(now).getDay() + 6) % 7} onReview={() => setSheet('week')} />
        <TotalsCard totalSecs={totalSecs(study, now)} streakDays={streak(study, now)} islandsFinished={journey.island} weeksActive={weeksActive(study, now)} />
        {/* One column at the right on a wide screen (lib/pageZoom); otherwise its cards sit in the grid as if it were not there. */}
        <div className="summary-side">
          <ExamsCard exams={study.exams} subjects={study.subjects} onOpen={(e) => setSheet({ exam: e.id })} />
          <SubjectsCard study={study} now={now} />
        </div>
      </div>
      {sheet === 'week' && <WeekSheet weekStart={monday} onClose={close} />}
      {sheet === 'session' && <SessionSheet onClose={close} />}
      {sheet === 'subject' && <SubjectSheet onClose={close} />}
      {typeof sheet === 'object' && sheet && <ExamSheet examId={sheet.exam} onClose={close} />}
    </>
  )
}
