import { fmtShort } from '../lib/dates'
import { Ring } from './Ring'

/** Today's study against the daily goal, as a ring and the numbers. */
export function TodayCard({ todaySecs, goalSecs }: { todaySecs: number; goalSecs: number }) {
  return (
    <section className="card today-card">
      <Ring fraction={goalSecs > 0 ? todaySecs / goalSecs : 0} />
      <div className="today-text">
        <div className="eyebrow-small">TODAY</div>
        <div className="big-number">
          {fmtShort(todaySecs)} <span className="of-goal">/ {fmtShort(goalSecs)}</span>
        </div>
      </div>
    </section>
  )
}
