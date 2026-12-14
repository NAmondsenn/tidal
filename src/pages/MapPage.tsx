import { useEffect, useMemo, useRef, useState } from 'react'
import { Brand } from '../components/Brand'
import { IslandPicture } from '../components/IslandPicture'
import { PageHead } from '../components/PageHead'
import { mapKey, mapScene } from '../islands/scenes'
import { ISLANDS, liveJourney, unlockHours, upgradesText } from '../lib/journey'
import { navigate } from '../lib/router'
import { useApp, useNow } from '../lib/store'
import type { FeatureFigures, Journey } from '../lib/types'
import { usePreview } from '../lib/usePreview'
import { IslandSheet } from '../sheets/IslandSheet'

const pct = (v: number) => `${(v * 100).toFixed(3)}%`

/** What a button over an island says: its name and where it stands. */
function spotLabel(island: number, journey: Journey): string {
  const name = ISLANDS[island].name
  if (island < journey.island) return `${name}, finished`
  if (island === journey.island) return `${name}, current island, ${upgradesText(journey.upgrades, journey.upgradesTotal)}`
  return `${name}, locked, unlocks at ${unlockHours(island)}`
}

/** "3 finished, Frost Isle being built, 6 still locked": the picture's one-line description. */
function sceneLabel(journey: Journey): string {
  const locked = ISLANDS.length - journey.island - 1
  return (
    'The ten islands from the Sandbar at the bottom to the Grand Isle at the top: ' +
    `${journey.island} finished, ${ISLANDS[journey.island].name} being built` +
    (locked > 0 ? `, ${locked} still locked` : '')
  )
}

/**
 * The climb: the map picture with a button over each island, the Grand Isle first as on the page, each opening that island's
 * sheet. The picture is drawn when the island, its upgrades or a feature changes (`mapKey`), never for the seconds of a running
 * timer. It opens scrolled to the current island, once. The same for the signed-in page and the front page's read-only map.
 */
function MapBody({ journey, figures }: { journey: Journey; figures: FeatureFigures }) {
  const key = mapKey(journey, figures)
  const scene = useMemo(() => mapScene(journey, figures), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<number | null>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'center' })
  }, [])
  const label = sceneLabel(journey)

  return (
    <>
      <section className="card map-card">
        <div className="map-scene">
          <IslandPicture className="map-picture" markup={scene.markup} label={label} />
          {[...scene.spots].reverse().map((s) => (
            <button
              key={s.island}
              type="button"
              ref={s.island === journey.island ? current : undefined}
              className="map-spot"
              aria-label={spotLabel(s.island, journey)}
              style={{ left: pct(s.x / 400), top: pct(s.y / scene.height), width: pct(s.w / 400), height: pct(s.h / scene.height) }}
              onClick={() => setOpen(s.island)}
            />
          ))}
        </div>
      </section>
      {open !== null && <IslandSheet island={open} journey={journey} onClose={() => setOpen(null)} />}
    </>
  )
}

/** Map, signed in: the account's own journey, with a running timer added so it matches the island card. */
export function MapPage() {
  const { study } = useApp()
  const now = useNow()
  if (!study) return null
  const journey = liveJourney(study.journey, study, now)
  return (
    <>
      <PageHead eyebrow={`${journey.island} of ${ISLANDS.length} islands finished`} title="Map" />
      <MapBody journey={journey} figures={study.journey.features} />
    </>
  )
}

/**
 * Map, signed out (and waiting or declined): the same page, read only, from the preview's journey alone. It reads only
 * /api/preview (the front page's own read, every 30 seconds), so it has no names and no timer; Back returns to the front page.
 */
export function PreviewMapPage() {
  const { preview, failed } = usePreview()
  return (
    <div className="front">
      <header className="topbar">
        <Brand />
        <div className="top-actions">
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/')}>
            Back
          </button>
        </div>
      </header>
      <main className="page">
        <PageHead eyebrow="Live preview · read only" title="Map" />
        {preview ? (
          <MapBody journey={preview.journey} figures={preview.journey.features} />
        ) : (
          <section className="card preview-note" aria-live="polite">
            {failed ? 'The live preview is not available right now.' : 'Loading the live preview…'}
          </section>
        )}
      </main>
    </div>
  )
}
