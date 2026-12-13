import { fmtShort } from '../lib/dates'
import { Ring } from './Ring'

/** Today's study against the daily goal, as a ring and the numbers; with `showStatus`, "Goal reached" or what is left under them. */
export function TodayCard({ todaySecs, goalSecs, showStatus = false }: { todaySecs: number; goalSecs: number; showStatus?: boolean }) {
  const met = todaySecs >= goalSecs
  return (
    <section className="card today-card">
      <Ring fraction={goalSecs > 0 ? todaySecs / goalSecs : 0} />
      <div className="today-text">
        <div className="eyebrow-small">TODAY</div>
        <div className="big-number">
          {fmtShort(todaySecs)} <span className="of-goal">/ {fmtShort(goalSecs)}</span>
        </div>
        {showStatus && <div className={met ? 'today-status met' : 'today-status'}>{met ? 'Goal reached' : `${fmtShort(goalSecs - todaySecs)} to go`}</div>}
      </div>
    </section>
  )
}
