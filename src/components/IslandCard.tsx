import { useMemo } from 'react'
import { cardKey, islandCard } from '../islands/scenes'
import { ISLANDS, fmtNextIn } from '../lib/journey'
import type { FeatureFigures, Journey } from '../lib/types'
import { IslandPicture } from './IslandPicture'

/** "Every 30 minutes", "Every hour", "Every 2 hours" of study. */
function every(mins: number): string {
  if (mins === 60) return 'Every hour'
  if (mins % 60 === 0) return `Every ${mins / 60} hours`
  return `Every ${mins} minutes`
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** "20 of 50 upgrades", or on the Grand Isle, which never finishes, "12 upgrades" (and "1 upgrade"). */
export function upgradesText(upgrades: number, total: number | null): string {
  if (total !== null) return `${upgrades} of ${total} upgrades`
  return upgrades === 1 ? '1 upgrade' : `${upgrades} upgrades`
}

interface Props {
  journey: Journey
  figures: FeatureFigures
  onMap: () => void
  /** What Replay journey does (Task 9 wires it); without it the button does nothing yet. */
  onReplay?: () => void
  /** The front page's card: "View the map" and no replay. */
  preview?: boolean
  className?: string
}

/**
 * The island card (board summaryC row one, p1 on a phone): the current island's picture, then which island of ten, its name,
 * what an upgrade takes and its living feature, the progress bar, the upgrades and when the next one lands, and the map and
 * replay buttons. The picture is drawn again only when what it shows changes (its key), never for the seconds of a timer.
 */
export function IslandCard({ journey, figures, onMap, onReplay, preview = false, className }: Props) {
  const island = ISLANDS[journey.island]
  const key = cardKey(journey, figures)
  // The key holds everything the picture shows, so the journey and figures of the render that made it are as good as these.
  const markup = useMemo(() => islandCard(journey, figures), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = journey.upgradesTotal
  const count = `${journey.island + 1} of ${ISLANDS.length}`
  const next = journey.nextInSecs === null ? null : fmtNextIn(journey.nextInSecs)

  return (
    <section className={className ? `card island-card ${className}` : 'card island-card'}>
      <IslandPicture markup={markup} label={`${island.name}, ${upgradesText(journey.upgrades, total)}`} />
      <div className="island-info">
        <div className="island-head">
          <div className="island-count">Island {count}</div>
          <div className="island-title-row">
            <h2>{island.name}</h2>
            <span className="island-short">{count}</span>
          </div>
          <p className="island-line">
            {every(island.upgradeMins)} of study adds the next piece. {island.feature.title}: {lowerFirst(island.feature.line)}.
          </p>
        </div>
        <div className="island-progress">
          {total !== null && (
            <div className="island-bar" aria-hidden="true">
              <div className="island-bar-fill" style={{ width: `${(journey.upgrades / total) * 100}%` }} />
            </div>
          )}
          <div className="island-figures">
            <span className="island-upgrades">
              <b>{journey.upgrades}</b> {upgradesText(journey.upgrades, total).replace(/^\d+ /, '')}
            </span>
            {next !== null && (
              <span className="island-next">
                next in <b>{next}</b>
              </span>
            )}
          </div>
        </div>
        <div className="island-actions">
          <button type="button" className={preview ? 'btn btn-secondary' : 'btn btn-primary'} onClick={onMap}>
            {preview ? 'View the map' : 'Open the map'}
          </button>
          {!preview && (
            <button type="button" className="btn btn-secondary" onClick={() => onReplay?.()}>
              Replay journey
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
