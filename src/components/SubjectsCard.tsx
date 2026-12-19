import { addDays, fmtShort, weekStart } from '../lib/dates'
import { subjectTotals } from '../lib/stats'
import type { StudyState } from '../lib/types'
import { Card } from './Card'

/**
 * This week's time on each kept subject, in the subjects' order, with a bar against the most studied one ("none yet" and an empty
 * bar for none). Not shown at all when there are no subjects.
 */
export function SubjectsCard({ study, now }: { study: StudyState; now: number }) {
  const kept = study.subjects.filter((s) => !s.deletedAt)
  if (kept.length === 0) return null
  const from = weekStart(now)
  const secs = new Map(subjectTotals(study, from, addDays(from, 7), now).map((t) => [t.subjectId, t.secs]))
  const most = Math.max(1, ...kept.map((s) => secs.get(s.id) ?? 0))
  return (
    <Card className="subjects-card">
      <div className="card-title-row">
        <h3>Subjects</h3>
        <span className="card-aside">This week</span>
      </div>
      {/* No box of its own (display: contents) except on a wide screen, where it scrolls inside the card. */}
      <div className="subject-list">
        {kept.map((s) => {
          const time = secs.get(s.id) ?? 0
          return (
            <div key={s.id} className="subject-row">
              <div className="subject-line">
                <span className="subject-label">
                  <span className="dot" style={{ background: s.color }} aria-hidden="true" />
                  <span className="subject-name">{s.name}</span>
                </span>
                {time > 0 ? <b className="subject-time">{fmtShort(time)}</b> : <span className="subject-time none">none yet</span>}
              </div>
              <div className="subject-bar">
                {time > 0 && <div className="subject-fill" style={{ width: `${(time / most) * 100}%`, background: s.color }} />}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
