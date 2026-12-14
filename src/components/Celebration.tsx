import { useEffect, useMemo, useRef } from 'react'
import { celebrationScene } from '../islands/scenes'
import { ISLANDS } from '../lib/journey'
import type { FeatureFigures } from '../lib/types'
import { IslandPicture } from './IslandPicture'
import { Moment } from './Moment'

/** How long the celebration stays up by itself. */
export const CELEBRATE_MS = 3000

/**
 * An island has just been finished: it, whole, the bridge being built and the next island rising as a floe, with the line
 * "<Island> finished. Next: <next island>.". It goes by itself after about three seconds (with reduced motion it waits), or on Continue or Escape. Only islands
 * that can finish are celebrated, so there is always a next one. The picture is built once (the next island's name is the one
 * after `finished`); reduced motion shows it complete at once.
 */
export function Celebration({ finished, figures, still, onClose }: {
  finished: number
  figures: FeatureFigures
  still: boolean
  onClose: () => void
}) {
  const markup = useMemo(() => celebrationScene(finished, figures), []) // eslint-disable-line react-hooks/exhaustive-deps
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // Reduced motion: it waits for Continue (or Escape), as the walkthrough waits for Done.
    if (still) return
    const id = setTimeout(() => close.current(), CELEBRATE_MS)
    return () => clearTimeout(id)
  }, [still])
  const name = ISLANDS[finished].name
  const next = ISLANDS[finished + 1].name
  return (
    <Moment className="moment-celebration" still={still} onClose={onClose}>
      {(titleId) => (
        <>
          <IslandPicture className="moment-picture moment-picture-wide" markup={markup} label={`${name}, finished, with the bridge to ${next} built`} />
          <div className="moment-text">
            <h2 id={titleId}>
              {name} finished. Next: {next}.
            </h2>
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
