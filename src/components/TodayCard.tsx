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
  /** The label in a head row at the top, as This week's is (the wide Summary, where the two sit side by side). */
  headed?: boolean
}

/** Today's study against the daily goal, as a ring and the numbers; under them the island boost line, or with `showStatus` "Goal reached" or what is left. */
export function TodayCard({ todaySecs, goalSecs, showStatus = false, boost = null, headed = false }: Props) {
  const met = todaySecs >= goalSecs
  const status = boost ?? (showStatus ? { text: met ? 'Goal reached' : `${fmtShort(goalSecs - todaySecs)} to go`, earned: met } : null)
  const label = <div className="eyebrow-small">TODAY</div>
  const body = (
    <>
      <Ring fraction={goalSecs > 0 ? todaySecs / goalSecs : 0} />
      <div className="today-text">
        {!headed && label}
        <div className="big-number">
          {fmtShort(todaySecs)} <span className="of-goal">/ {fmtShort(goalSecs)}</span>
        </div>
        {status && <div className={status.earned ? 'today-status met' : 'today-status'}>{status.text}</div>}
      </div>
    </>
  )
  if (!headed) return <section className="card today-card">{body}</section>
  return (
    <section className="card today-card headed">
      <div className="card-head">{label}</div>
      <div className="today-body">{body}</div>
    </section>
  )
}
