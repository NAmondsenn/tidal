import { useMemo } from 'react'
import { journeyStrip, stripKey } from '../islands/scenes'
import { ISLANDS } from '../lib/journey'
import type { Journey } from '../lib/types'
import { IslandPicture } from './IslandPicture'

/**
 * "The journey" (board landing, below row two): all ten islands in a row and how many are finished. The islands before the
 * current one are the finished ones (the Grand Isle never finishes, so nine at most). The picture is drawn once per change.
 */
export function JourneyStrip({ journey }: { journey: Journey }) {
  const key = stripKey(journey)
  const markup = useMemo(() => journeyStrip(journey), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const finished = journey.island
  const locked = ISLANDS.length - finished - 1
  const label =
    `All ten islands in a row: ${finished} finished, ${ISLANDS[journey.island].name} being built` + (locked > 0 ? `, ${locked} still locked` : '')
  return (
    <section className="card journey-card">
      <div className="journey-head">
        <h3>The journey</h3>
        <span className="journey-count">
          {finished} of {ISLANDS.length} islands finished
        </span>
      </div>
      <IslandPicture className="journey-picture" markup={markup} label={label} />
    </section>
  )
}
