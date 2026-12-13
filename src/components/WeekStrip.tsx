import { fmtShort } from '../lib/dates'

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

interface Props {
  /** Seconds studied on each day of the week, Monday first. */
  days: number[]
  goalSecs: number
  /** Which day is today (0 is Monday); below 0 when the whole week is still to come, above 6 when it is all over. */
  todayIndex: number
  /** Where "Review" goes; the link is hidden without it. */
  onReview?: () => void
}

/** The week as seven squares: filled blue where the goal was met, dashed for days to come, today ringed. */
export function WeekStrip({ days, goalSecs, todayIndex, onReview }: Props) {
  const total = days.reduce((sum, secs) => sum + secs, 0)
  const goalDays = days.filter((secs, i) => i <= todayIndex && goalSecs > 0 && secs >= goalSecs).length
  return (
    <section className="card week-card">
      <div className="card-head">
        <div className="eyebrow-small">THIS WEEK</div>
        {onReview ? (
          <button type="button" className="link-button" onClick={onReview}>
            Review
          </button>
        ) : (
          <span />
        )}
      </div>
      <div className="week-days">
        {LETTERS.map((letter, i) => {
          const future = i > todayIndex
          const met = !future && goalSecs > 0 && (days[i] ?? 0) >= goalSecs
          const classes = ['week-day', met && 'met', future && 'future', i === todayIndex && 'today'].filter(Boolean).join(' ')
          return (
            <div key={i} className={classes}>
              <div className="week-block" />
              {letter}
            </div>
          )
        })}
      </div>
      <div className="week-line">
        <b>{fmtShort(total)}</b> studied · <b>{goalDays} of 7</b> goal days
      </div>
    </section>
  )
}
