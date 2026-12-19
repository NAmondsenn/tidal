import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { stepsTotal } from '../islands/build'
import { DESIGNS } from '../islands/designs'
import { cardKey, islandCard } from '../islands/scenes'
import { ISLANDS, fmtNextIn, upgradesText } from '../lib/journey'
import { readSeen, writeSeen } from '../lib/seenPieces'
import { useApp } from '../lib/store'
import type { FeatureFigures, Journey } from '../lib/types'
import { IslandPicture } from './IslandPicture'

/** "Every 30 minutes", "Every hour", "Every 2 hours" of study. */
function every(mins: number): string {
  if (mins === 60) return 'Every hour'
  if (mins % 60 === 0) return `Every ${mins / 60} hours`
  return `Every ${mins} minutes`
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** How long the drop-in plays before the card remembers the new count and draws the island plainly: the tag's time on screen. */
const DROP_MS = 3500

/** The drop-in the card shows for one account, island and upgrades. */
interface Drop {
  userId: string
  island: number
  upgrades: number
  /** The first build step that is new, while its pieces drop in; left out when there is nothing to drop in, or once it has played. */
  fresh?: number
  /** How many steps are new: the "+N pieces". */
  gained: number
}

/**
 * The drop-in for `userId` at `island` and `upgrades`, against what the card showed before: the drop-in it worked out last for
 * the same account (whatever that showed has been seen, even part way through its drop), else what storage says it last showed.
 * Only the steps the island draws count (the Grand Isle keeps counting past its last step). No account (the front page), no
 * record yet, fewer upgrades than last time or an earlier island (the data was cleared): nothing drops in.
 */
function workOut(userId: string, island: number, upgrades: number, before: Drop | null): Drop {
  const plain = { userId, island, upgrades, gained: 0 }
  if (!userId) return plain
  const seen = before && before.userId === userId ? before : readSeen(userId)
  const shown = Math.min(upgrades, stepsTotal(DESIGNS[island]))
  if (!seen || seen.island > island) return plain
  const from = seen.island === island ? seen.upgrades : 0
  return from < shown ? { ...plain, fresh: from, gained: shown - from } : plain
}

/**
 * A drop-in less the pieces the browser already records as seen on this island (the session moment showed them): it starts
 * after them, and does not play at all when they were all of it. Unchanged when none of it was seen elsewhere.
 */
function lessSeen(d: Drop): Drop {
  if (d.fresh === undefined || !d.userId) return d
  const seen = readSeen(d.userId)
  if (!seen || seen.island !== d.island || seen.upgrades <= d.fresh) return d
  const shown = d.fresh + d.gained
  return seen.upgrades >= shown ? { ...d, fresh: undefined, gained: 0 } : { ...d, fresh: seen.upgrades, gained: shown - seen.upgrades }
}

const sameDrop = (d: Drop, userId: string, island: number, upgrades: number) =>
  d.userId === userId && d.island === island && d.upgrades === upgrades

const onVisibility = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed)
  return () => document.removeEventListener('visibilitychange', changed)
}
/** Whether the page is on screen (not a hidden tab or a locked phone), so the card redraws as soon as it comes back. */
const usePageVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState === 'visible')

interface Props {
  journey: Journey
  figures: FeatureFigures
  onMap: () => void
  /** What Replay journey does: play the walkthrough again. */
  onReplay?: () => void
  /** The front page's card: "View the map" and no replay. */
  preview?: boolean
  /** The signed-in account, whose new pieces drop in; left out (the front page), nothing does. */
  userId?: string
  className?: string
}

/**
 * The island card (board summaryC row one, p1 on a phone): the current island's picture, then which island of ten, its name,
 * what an upgrade takes and its living feature, the progress bar, the upgrades and when the next one lands, and the map and
 * replay buttons. The picture is drawn again only when what it shows changes (its key), never for the seconds of a timer.
 *
 * The drop-in: with an account, the card remembers (per account, in this browser) the island and upgrades it last showed. When it
 * shows more (after a session, on opening Tidal, or live as a running timer reaches an upgrade), the new steps' pieces drop in one
 * after another with a glow, and "+N pieces" shows on the picture; after DROP_MS it remembers the new count and draws the island
 * plainly again. The page's stylesheet does the movement (a fade with reduced motion).
 *
 * It waits while nobody can see it: while a journey moment (the celebration or the walkthrough) is over the page, or the tab is
 * hidden or the phone locked. The picture is then drawn plainly, with no tag and nothing remembered, and the drop-in plays from
 * the start once the page is seen again. Pieces that land while it waits join it, as none of them has been seen.
 */
export function IslandCard({ journey, figures, onMap, onReplay, preview = false, className, userId = '' }: Props) {
  const island = ISLANDS[journey.island]
  // Nobody can see the card: a journey moment is over the page, or the page is hidden.
  const { momentOpen } = useApp()
  const visible = usePageVisible()
  const waiting = momentOpen || !visible
  // Worked out once per change of account, island or upgrades (in the render, so the first picture of a change already drops in).
  const [drop, setDrop] = useState<Drop>(() => workOut(userId, journey.island, journey.upgrades, null))
  // The counted study the card shows, remembered with its upgrades (the session moment on opening says how much of the time since counted).
  const counted = useRef(journey.countedSecs)
  counted.current = journey.countedSecs
  let now = drop
  if (!sameDrop(drop, userId, journey.island, journey.upgrades)) {
    // A drop-in still waiting has not been seen: what was shown before it is where the next one starts from.
    now = workOut(userId, journey.island, journey.upgrades, waiting && drop.fresh !== undefined ? { ...drop, upgrades: drop.fresh } : drop)
    setDrop(now)
  }
  // With nothing dropping in, the count is remembered at once; while it plays, once it has played (which draws it plainly).
  // While it waits there is no timer, so it is not remembered; one stopped part way by a moment or hiding starts again.
  useEffect(() => {
    if (!now.userId) return
    const seen = { island: now.island, upgrades: now.upgrades, counted: counted.current }
    if (now.fresh === undefined) {
      writeSeen(now.userId, seen)
      return
    }
    if (waiting) return
    const left = lessSeen(now)
    if (left !== now) {
      setDrop((d) => (d === now ? left : d))
      return
    }
    const played = setTimeout(() => setDrop((d) => (d === now ? { ...d, fresh: undefined, gained: 0 } : d)), DROP_MS)
    return () => clearTimeout(played)
  }, [now, waiting])
  // What the picture and the tag show: the drop-in only while someone can see it, and not again for pieces another overlay has
  // already shown (the session moment after End marks them seen as it closes).
  const showing = waiting ? null : lessSeen(now)
  const fresh = showing?.fresh
  const gained = fresh === undefined ? 0 : (showing?.gained ?? 0)
  // The tag's pill comes one tick after the card mounts, so the live region is already on the page when it appears and a
  // screen reader says it (one opened with its words already in it is not read out).
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const tick = setTimeout(() => setMounted(true), 0)
    return () => clearTimeout(tick)
  }, [])
  const key = cardKey(journey, figures, fresh)
  // The key holds everything the picture shows, so the journey and figures of the render that made it are as good as these.
  const markup = useMemo(() => islandCard(journey, figures, fresh), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const total = journey.upgradesTotal
  const count = `${journey.island + 1} of ${ISLANDS.length}`
  const next = journey.nextInSecs === null ? null : fmtNextIn(journey.nextInSecs)

  return (
    <section className={className ? `card island-card ${className}` : 'card island-card'}>
      <IslandPicture markup={markup} label={`${island.name}, ${upgradesText(journey.upgrades, total)}`} />
      {/* Always there with an account, so a screen reader hears what appears in it; each drop-in's pill is new, so its fade starts again. */}
      {userId && (
        <span className="pieces-tag" aria-live="polite">
          {mounted && gained > 0 && <span key={`${now.island}|${now.upgrades}`}>{gained === 1 ? '+1 piece' : `+${gained} pieces`}</span>}
        </span>
      )}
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
