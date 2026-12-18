import { useEffect, useMemo, useRef, useState } from 'react'
import { islandCard } from '../islands/scenes'
import { fmtShort } from '../lib/dates'
import { ISLANDS, fmtNextIn, upgradesText } from '../lib/journey'
import type { Journey, SessionMoment as Earned } from '../lib/types'
import { IslandPicture } from './IslandPicture'
import { Moment } from './Moment'

/** How long it stays up by itself once the last piece has landed. */
export const SESSION_HOLD_MS = 3000
/** The gap between one piece's drop and the next (the stylesheet's .moment-session .piece-dN delays) and one drop's length. */
const GAP_S = 0.35
const DROP_S = 0.8

/** When the last piece lands, in seconds: the latest delay class in the picture plus one drop. */
export function landsBy(markup: string): number {
  let last = 0
  for (const m of markup.matchAll(/piece-d(\d+)/g)) last = Math.max(last, Number(m[1]))
  return last * GAP_S + DROP_S
}

/**
 * The pop-up after End, when the session earned pieces: the island big, drawn as it stood when the session started, with every
 * piece the session added dropping in one after another; the count going up to "+N upgrades" as they land and the bar filling
 * from where it was. Under it, the time and subject (when known) and where the island stands now. It goes by itself SESSION_HOLD_MS after the
 * last piece lands, or on Continue or Escape; with reduced motion everything is in place at once and it waits for Continue.
 * The heading's accessible name is the final count from the start, so a screen reader is not read a count part way up.
 */
export function SessionMoment({ moment, journey, subjectName, still, onClose }: {
  moment: Earned
  journey: Journey
  /** The sessions' subject, or null when they were on more than one. */
  subjectName: string | null
  still: boolean
  onClose: () => void
}) {
  const markup = useMemo(() => islandCard(journey, journey.features, moment.from), []) // eslint-disable-line react-hooks/exhaustive-deps
  const lands = useMemo(() => landsBy(markup), [markup])
  const gained = moment.to - moment.from
  const [shown, setShown] = useState(still ? gained : 0)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (still) return
    const step = (lands * 1000) / gained
    const ticks = Array.from({ length: gained }, (_, k) => setTimeout(() => setShown(k + 1), step * (k + 1)))
    const gone = setTimeout(() => close.current(), lands * 1000 + SESSION_HOLD_MS)
    return () => {
      ticks.forEach(clearTimeout)
      clearTimeout(gone)
    }
  }, [still, lands, gained])

  const island = ISLANDS[moment.island]
  const total = journey.upgradesTotal
  const count = (n: number) => `+${n} ${n === 1 ? 'upgrade' : 'upgrades'}`
  const next = journey.nextInSecs === null ? '' : `, next in ${fmtNextIn(journey.nextInSecs)}`
  const pct = (n: number) => (total ? Math.min(100, (n / total) * 100) : 0).toFixed(2)
  return (
    <Moment className="moment-session" still={still} onClose={onClose}>
      {(titleId) => (
        <>
          <IslandPicture className="moment-picture" markup={markup} label={`${island.name}, with the pieces this session added`} />
          <div className="moment-text">
            <h2 id={titleId} aria-label={count(gained)}>
              {count(shown)}
            </h2>
            {moment.secs > 0 && (
              <p className="moment-line">
                {subjectName === null ? `${fmtShort(moment.secs)} studied since you last looked` : `${fmtShort(moment.secs)} on ${subjectName}`}
              </p>
            )}
            {total !== null && (
              <svg className="session-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                <rect className="session-bar-track" width="100" height="6" rx="3" />
                <rect className="session-bar-fill" width={pct(moment.to)} height="6" rx="3">
                  {!still && <animate attributeName="width" from={pct(moment.from)} to={pct(moment.to)} dur={`${lands}s`} fill="freeze" />}
                </rect>
              </svg>
            )}
            <p className="moment-detail">
              {island.name}: {upgradesText(moment.to, total)}
              {next}
            </p>
          </div>
          <div className="moment-actions">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Continue
            </button>
          </div>
        </>
      )}
    </Moment>
  )
}
