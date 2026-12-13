import { Sheet } from '../components/Sheet'
import { addDays, dayKey, fmtShort, fmtWeekRange } from '../lib/dates'
import { dayMap, goalSecs, subjectTotals, week } from '../lib/stats'
import { useApp, useNow } from '../lib/store'
import type { StudyState } from '../lib/types'

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const UNKNOWN_COLOR = '#8e8e93'

/** The order of a day's bar, bottom up: kept subjects in their order, then deleted ones, then ids the state does not know. */
function stackOrder(study: StudyState, ids: Iterable<string>): { id: string; color: string }[] {
  const kept = study.subjects.filter((s) => !s.deletedAt)
  const deleted = study.subjects.filter((s) => s.deletedAt)
  const known = [...kept, ...deleted].map((s) => ({ id: s.id, color: s.color }))
  const unknown = [...new Set(ids)].filter((id) => !study.subjects.some((s) => s.id === id)).map((id) => ({ id, color: UNKNOWN_COLOR }))
  return [...known, ...unknown]
}

/**
 * A week looked back on, read only: total, daily average (over the days so far in the current week) and goals met; each day's bar,
 * split by subject, against a dashed goal line; and the time on each subject.
 */
export function WeekSheet({ weekStart, onClose }: { weekStart: number; onClose: () => void }) {
  const { study } = useApp()
  const now = useNow()
  if (!study) return null

  const goal = goalSecs(study)
  const { days, total, goalDays } = week(study, weekStart, now)
  const daysSoFar = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((d) => d <= now).length
  const average = total / Math.max(1, daysSoFar)
  // The bars' scale: room for the goal line above a day that just meets it, or the longest day.
  const scale = Math.max(goal * 1.2, ...days, 1)
  const map = dayMap(study, now)
  const perDay = days.map((_, i) => map.get(dayKey(addDays(weekStart, i)))?.per ?? new Map<string, number>())
  const order = stackOrder(study, perDay.flatMap((per) => [...per.keys()]))
  const todayKey = dayKey(now)
  const subjects = subjectTotals(study, weekStart, addDays(weekStart, 7), now)

  return (
    <Sheet
      title={`Week of ${fmtWeekRange(weekStart, now)}`}
      right={
        <button type="button" className="sheet-action strong" onClick={onClose}>
          Done
        </button>
      }
      onClose={onClose}
    >
      <div className="week-stats">
        <div className="week-stat">
          <div className="big-number">{fmtShort(total)}</div>
          <div className="small-label">Total time</div>
        </div>
        <div className="week-stat">
          <div className="big-number">{fmtShort(average)}</div>
          <div className="small-label">Daily average</div>
        </div>
        <div className="week-stat">
          <div className="big-number">{goalDays}/7</div>
          <div className="small-label">Goals met</div>
        </div>
      </div>

      <section className="sheet-section">
        <h3>Daily study</h3>
        <div className="week-chart">
          {goal > 0 && (
            <div className="week-goal-line" style={{ bottom: `${(goal / scale) * 100}%` }}>
              <span>Goal {fmtShort(goal)}</span>
            </div>
          )}
          {days.map((secs, i) => (
            <div key={i} className="week-bar" title={`${DAY_NAMES[i]}: ${fmtShort(secs)}`}>
              <div className="week-bar-fill" style={{ height: `${(secs / scale) * 100}%` }}>
                {order
                  .filter(({ id }) => (perDay[i].get(id) ?? 0) > 0)
                  .map(({ id, color }) => (
                    <div key={id} className="week-segment" style={{ flexGrow: perDay[i].get(id), background: color }} />
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div className="week-letters">
          {LETTERS.map((letter, i) => (
            <span key={i} className={dayKey(addDays(weekStart, i)) === todayKey ? 'today' : undefined}>
              {letter}
            </span>
          ))}
        </div>
      </section>

      <section className="sheet-section week-subjects">
        <h3>Subjects</h3>
        {subjects.length === 0 ? (
          <p className="card-empty">No sessions this week.</p>
        ) : (
          subjects.map((s) => (
            <div key={s.subjectId} className="week-subject">
              <span className="dot" style={{ background: s.color }} aria-hidden="true" />
              <span className="week-subject-name">{s.name}</span>
              <span className="week-subject-time">{fmtShort(s.secs)}</span>
            </div>
          ))
        )}
      </section>
    </Sheet>
  )
}
