import { Sheet } from '../components/Sheet'
import { fmtShortDate } from '../lib/dates'
import { ISLANDS, unlockHours, upgradesText } from '../lib/journey'
import type { Journey } from '../lib/types'

/** Hours studied, as the sheet says it: "3.5 h", "12 h". */
const hours = (secs: number) => `${Number((secs / 3600).toFixed(1))} h`

/**
 * An island's details, read only (for the map): its name, its living feature, and where it stands: "Finished 9 Dec" with the
 * hours studied while it was being built, "Current: 20 of 50 upgrades", or "Unlocks at 51 h". The finish date and hours are the
 * journey's record as given; an island finished with no record (the history was edited) says only "Finished". Works from the
 * journey it is given, so it is the same for the signed-in page and the front page's preview.
 */
export function IslandSheet({ island, journey, onClose }: { island: number; journey: Journey; onClose: () => void }) {
  const info = ISLANDS[island]
  const finished = island < journey.island
  const record = finished ? journey.finished.find((f) => f.island === island) : undefined
  let status: string
  if (finished) status = record ? `Finished ${fmtShortDate(record.at)}` : 'Finished'
  else if (island === journey.island) status = `Current: ${upgradesText(journey.upgrades, journey.upgradesTotal)}`
  else status = `Unlocks at ${unlockHours(island)}`

  return (
    <Sheet
      title={info.name}
      right={
        <button type="button" className="sheet-action strong" onClick={onClose}>
          Done
        </button>
      }
      onClose={onClose}
    >
      <div className="island-sheet">
        <p className="island-sheet-status">{status}</p>
        {record && <p className="island-sheet-hours">{hours(record.studySecs)} studied on it</p>}
        <section className="island-sheet-feature">
          <h3>{info.feature.title}</h3>
          <p>{info.feature.line}</p>
        </section>
      </div>
    </Sheet>
  )
}
