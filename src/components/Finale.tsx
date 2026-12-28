import { useEffect, useMemo, useRef, useState } from 'react'
import { islandCard, islandFrame } from '../islands/scenes'
import { ISLANDS, fmtNextIn, upgradesText } from '../lib/journey'
import type { FeatureFigures, Journey } from '../lib/types'
import { playBurst } from './burst'
import { IslandPicture } from './IslandPicture'
import { Moment } from './Moment'
import { countText, landsBy, useCountUp } from './SessionMoment'

/** How long the finished island stands whole after its last piece lands, and how long it then shakes before it bursts. */
export const HOLD_MS = 700
export const SHAKE_MS = 1500

/**
 * An island has just been finished. First the finished island, with the pieces it gained since it was last shown dropping in and
 * the count going up; then it shakes, bursts, and the next island is there in its place with what is already built on it. The
 * next island is not named before the burst, as it is the surprise. Skip goes straight to the new island, which stays until
 * Continue; Escape closes at any point. Reduced motion shows the two islands one after the other, still, with Continue between.
 * Only islands that can finish come here, so there is always a next one. The pictures are built once.
 */
export function Finale({ finished, from, figures, journey, studied, still, onClose }: {
  finished: number
  /** The upgrades the finished island was last shown with. */
  from: number
  figures: FeatureFigures
  /** The journey as the finale starts, already on the next island. */
  journey: Journey
  /** The time studied since, when known ("3h 8m on CSC1101"). */
  studied: string | null
  still: boolean
  onClose: () => void
}) {
  const [stage, setStage] = useState<'old' | 'shake' | 'new'>('old')
  const before = useMemo(() => islandFrame(finished, 1, figures, undefined, from), []) // eslint-disable-line react-hooks/exhaustive-deps
  const after = useMemo(() => islandCard(journey, figures, 0), []) // eslint-disable-line react-hooks/exhaustive-deps
  const lands = useMemo(() => landsBy(before), [before])
  const old = ISLANDS[finished]
  const next = ISLANDS[journey.island]
  const total = old.finishMins! / old.upgradeMins
  const gained = total - from
  const shown = useCountUp(!still, gained, lands)

  useEffect(() => {
    if (still || stage === 'new') return
    const id = stage === 'old' ? setTimeout(() => setStage('shake'), lands * 1000 + HOLD_MS) : setTimeout(() => setStage('new'), SHAKE_MS)
    return () => clearTimeout(id)
  }, [stage, still, lands])

  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (still || stage !== 'new' || !canvas.current) return
    const box = canvas.current.parentElement!.querySelector('.moment-picture')!.getBoundingClientRect()
    return playBurst(canvas.current, box.left + box.width / 2, box.top + box.height * 0.6, finished)
  }, [stage, still, finished])

  const isNew = stage === 'new'
  const nextIn = journey.nextInSecs === null ? '' : `, next in ${fmtNextIn(journey.nextInSecs)}`
  return (
    <Moment className={`moment-session moment-finale finale-${stage}`} still={still} onClose={onClose}>
      {(titleId) => (
        <>
          <div className="finale-stage">
            <IslandPicture key={isNew ? 'new' : 'old'} className="moment-picture" markup={isNew ? after : before} label={isNew ? next.name : `${old.name}, finished`} />
            {!still && stage === 'shake' && <div className="finale-glow" />}
            {!still && isNew && <div className="finale-flash" />}
            {!still && isNew && <div className="finale-ring" />}
          </div>
          {/* Read out as the island changes, but not for each step of the count. */}
          <div className="moment-text" aria-live={stage === 'old' ? 'off' : 'polite'}>
            {isNew ? (
              <>
                <div className="moment-eyebrow">New island</div>
                <h2 id={titleId}>{next.name}</h2>
                <p className="moment-detail">
                  {upgradesText(journey.upgrades, journey.upgradesTotal)}
                  {nextIn}
                </p>
              </>
            ) : (
              <>
                <div className="moment-eyebrow">{old.name}</div>
                {stage === 'shake' || still ? (
                  <h2 id={titleId}>{old.name} finished</h2>
                ) : (
                  <h2 id={titleId} aria-label={countText(gained)}>
                    {countText(shown)}
                  </h2>
                )}
                <p className="moment-detail">{studied ?? upgradesText(total, total)}</p>
              </>
            )}
          </div>
          <div className="moment-actions">
            <button type="button" className="btn btn-primary" onClick={isNew ? onClose : () => setStage('new')}>
              {isNew || still ? 'Continue' : 'Skip'}
            </button>
          </div>
          <canvas ref={canvas} className="finale-burst" aria-hidden="true" />
        </>
      )}
    </Moment>
  )
}
