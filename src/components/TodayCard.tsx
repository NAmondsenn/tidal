import { fmtShort } from '../lib/dates'
import type { BoostLine } from '../lib/journey'
import { Ring } from './Ring'

interface Props {
  todaySecs: number
  goalSecs: number
  /** "Goal reached" or what is left under the numbers. */
  showStatus?: boolean
  /** The island line (boostLine in lib/journey), shown in the status's place when there is one. */
  boost?: BoostLine | null
}

/** Today's study against the daily goal, as a ring and the numbers; under them the island boost line, or with `showStatus` "Goal reached" or what is left. */
export function TodayCard({ todaySecs, goalSecs, showStatus = false, boost = null }: Props) {
  const met = todaySecs >= goalSecs
  const status = boost ?? (showStatus ? { text: met ? 'Goal reached' : `${fmtShort(goalSecs - todaySecs)} to go`, earned: met } : null)
  return (
    <section className="card today-card">
      <Ring fraction={goalSecs > 0 ? todaySecs / goalSecs : 0} />
      <div className="today-text">
        <div className="eyebrow-small">TODAY</div>
        <div className="big-number">
          {fmtShort(todaySecs)} <span className="of-goal">/ {fmtShort(goalSecs)}</span>
        </div>
        {status && <div className={status.earned ? 'today-status met' : 'today-status'}>{status.text}</div>}
      </div>
    </section>
  )
}
