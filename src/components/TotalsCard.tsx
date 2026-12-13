import { fmtShort } from '../lib/dates'

interface Props {
  totalSecs: number
  streakDays: number
  weeksActive: number
  /** Shown once there are islands to count (Part 3 passes it). */
  islandsFinished?: number
}

/** All-time numbers: total studied, streak, islands finished (when known) and weeks active. */
export function TotalsCard({ totalSecs, streakDays, weeksActive, islandsFinished }: Props) {
  return (
    <section className="card totals-card">
      <div>
        <div className="big-number">{fmtShort(totalSecs)}</div>
        <div className="small-label">Total studied</div>
      </div>
      <div>
        <div className="big-number">{streakDays === 1 ? '1 day' : `${streakDays} days`}</div>
        <div className="small-label">Streak</div>
      </div>
      {islandsFinished !== undefined && (
        <div>
          <div className="big-number">{islandsFinished}</div>
          <div className="small-label">Islands finished</div>
        </div>
      )}
      <div>
        <div className="big-number">{weeksActive}</div>
        <div className="small-label">Weeks active</div>
      </div>
    </section>
  )
}
