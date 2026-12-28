import { useEffect, useMemo, useState } from 'react'
import { islandCard } from '../islands/scenes'
import { fmtShort } from '../lib/dates'
import { ISLANDS, fmtNextIn, upgradesText } from '../lib/journey'
import type { Journey, SessionMoment as Earned } from '../lib/types'
import { IslandPicture } from './IslandPicture'
import { Moment } from './Moment'

/** The gap between one piece's drop and the next (the stylesheet's .moment-session .piece-dN delays) and one drop's length. */
export const GAP_S = 0.35
export const DROP_S = 0.8

/** When the last piece lands, in seconds: the latest delay class in the picture plus one drop. */
export function landsBy(markup: string): number {
  let last = 0
  for (const m of markup.matchAll(/piece-d(\d+)/g)) last = Math.max(last, Number(m[1]))
  return last * GAP_S + DROP_S
}

/** "+4 upgrades". */
export const countText = (n: number) => `+${n} ${n === 1 ? 'upgrade' : 'upgrades'}`

/** A count going up to `gained`, one at a time, over the `lands` seconds the pieces take to land; all of it at once when not `counting`. */
export function useCountUp(counting: boolean, gained: number, lands: number): number {
  const [shown, setShown] = useState(counting ? 0 : gained)
  useEffect(() => {
    if (!counting) return
    const step = (lands * 1000) / gained
    const ticks = Array.from({ length: gained }, (_, k) => setTimeout(() => setShown(k + 1), step * (k + 1)))
    return () => ticks.forEach(clearTimeout)
  }, [counting, lands, gained])
  return shown
}

/** The time a session moment covers and its subject, and how much of it counted when that was less (a timer past its check, an edited session). */
export function studiedText(moment: Earned, subjectName: string | null): string {
  const studied = subjectName === null ? `${fmtShort(moment.secs)} studied since you last looked` : `${fmtShort(moment.secs)} on ${subjectName}`
  const counted = moment.counted ?? moment.secs
  return fmtShort(counted) === fmtShort(moment.secs) ? studied : `${studied} (${fmtShort(counted)} counted)`
}

/**
 * The pop-up after End, when the session earned pieces: the island big, drawn as it stood when the session started, with every
 * piece the session added dropping in one after another; the count going up to "+N upgrades" as they land and the bar filling
 * from where it was. Under it, the time and subject (when known) and where the island stands now. It stays until Continue or
 * Escape; with reduced motion everything is in place at once.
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
  // Past the Grand Isle's fill the session draws nothing new: the count is then there at once, with nothing to keep step with.
  const drops = useMemo(() => /piece-d\d+/.test(markup), [markup])
  const counting = !still && drops
  const gained = moment.to - moment.from
  const shown = useCountUp(counting, gained, lands)

  const island = ISLANDS[moment.island]
  const total = journey.upgradesTotal
  const next = journey.nextInSecs === null ? '' : `, next in ${fmtNextIn(journey.nextInSecs)}`
  const pct = (n: number) => (total ? Math.min(100, (n / total) * 100) : 0).toFixed(2)
  return (
    <Moment className="moment-session" still={still} onClose={onClose}>
      {(titleId) => (
        <>
          <IslandPicture className="moment-picture" markup={markup} label={drops ? `${island.name}, with the pieces this session added` : island.name} />
          <div className="moment-text">
            <h2 id={titleId} aria-label={countText(gained)}>
              {countText(shown)}
            </h2>
            {moment.secs > 0 && <p className="moment-line">{studiedText(moment, subjectName)}</p>}
            {total !== null && (
              <svg className="session-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                <rect className="session-bar-track" width="100" height="6" rx="3" />
                <rect className="session-bar-fill" width={pct(moment.to)} height="6" rx="3">
                  {counting && <animate attributeName="width" from={pct(moment.from)} to={pct(moment.to)} dur={`${lands}s`} fill="freeze" />}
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
