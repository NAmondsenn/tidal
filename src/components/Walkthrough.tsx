import { useEffect, useRef, useState } from 'react'
import { islandFrame } from '../islands/scenes'
import { ISLANDS, fmtIslandMins, placeAt, upgradesText } from '../lib/journey'
import type { Journey } from '../lib/types'
import { IslandPicture } from './IslandPicture'
import { Moment } from './Moment'

/** How long each island stays up, and how long the last frame is held before it ends by itself. */
export const STEP_MS = 1500
export const HOLD_MS = 3500

/** The intro's three frames: the Sandbar as a floe, half built, whole. */
const INTRO_FRACTIONS = [0.02, 0.45, 1]

export const INTRO_LINES = ['Every bit of timed study adds a piece to your island.', 'Finish it to build a bridge to the next one.'] as const

/**
 * The first look at the journey, and Replay journey. With islands finished it shows each island in turn from the Sandbar, drawn
 * finished (about 1.5 s each), ending on the current one at its progress; on the Sandbar with nothing finished it is the intro,
 * the Sandbar rising from a floe with two short lines. It ends by itself after the last frame is held a while, or on Skip or
 * Escape: `onDone` is called once. Reduced motion shows the last frame and its text at once and waits for Done. `journey` is the
 * journey as it was when this started. Each frame's picture is built once, when it is first shown.
 */
export function Walkthrough({ journey, still, onDone }: { journey: Journey; still: boolean; onDone: () => void }) {
  const intro = journey.island === 0
  const last = intro ? INTRO_FRACTIONS.length - 1 : journey.island
  const [step, setStep] = useState(still ? last : 0)
  const ended = useRef(false)
  const done = useRef(onDone)
  done.current = onDone
  const finish = () => {
    if (ended.current) return
    ended.current = true
    done.current()
  }

  useEffect(() => {
    if (still) return
    const id = setTimeout(() => (step < last ? setStep(step + 1) : finish()), step < last ? STEP_MS : HOLD_MS)
    return () => clearTimeout(id)
    // `finish` only reads refs.
  }, [step, still, last]) // eslint-disable-line react-hooks/exhaustive-deps

  const frames = useRef(new Map<number, string>())
  const frame = (s: number): string => {
    let markup = frames.current.get(s)
    if (markup === undefined) {
      const progress = journey.countedSecs + journey.boostSecs
      if (intro) markup = islandFrame(0, INTRO_FRACTIONS[s], journey.features)
      else if (s < journey.island) markup = islandFrame(s, 1, journey.features)
      else markup = islandFrame(s, placeAt(progress).fraction, journey.features, progress)
      frames.current.set(s, markup)
    }
    return markup
  }

  const island = ISLANDS[intro ? 0 : step]
  const current = !intro && step === journey.island
  const finishedAt = journey.finished.find((f) => f.island === step)
  const detail = current
    ? `You are here: ${upgradesText(journey.upgrades, journey.upgradesTotal)}.`
    : finishedAt
      ? `Finished after ${fmtIslandMins(finishedAt.studySecs / 60)} of study.`
      : 'Finished.'
  const label = intro ? `${island.name}, rising from a floe` : current ? `${island.name}, ${upgradesText(journey.upgrades, journey.upgradesTotal)}` : `${island.name}, finished`

  return (
    <Moment className={intro ? 'moment-walk moment-intro' : 'moment-walk'} still={still} onClose={finish}>
      {(titleId) => (
        <>
          <IslandPicture key={step} className="moment-picture moment-frame" markup={frame(step)} label={label} />
          <div className="moment-text">
            <div className="moment-eyebrow">
              Island {intro ? 1 : step + 1} of {ISLANDS.length}
            </div>
            <h2 id={titleId} className="moment-title">
              {island.name}
            </h2>
            {intro ? (
              <>
                <p className="moment-line moment-line-1">{INTRO_LINES[0]}</p>
                <p className="moment-line moment-line-2">{INTRO_LINES[1]}</p>
              </>
            ) : (
              <p className="moment-detail" aria-live="polite">
                {detail}
              </p>
            )}
          </div>
          {!intro && (
            <ol className="moment-dots" aria-hidden="true">
              {ISLANDS.slice(0, last + 1).map((it, k) => (
                <li key={it.id} className={k < step ? 'is-done' : k === step ? 'is-now' : undefined} />
              ))}
            </ol>
          )}
          <div className="moment-actions">
            <button type="button" className={step === last ? 'btn btn-primary' : 'btn btn-secondary'} onClick={finish}>
              {step === last ? 'Done' : 'Skip'}
            </button>
          </div>
        </>
      )}
    </Moment>
  )
}
