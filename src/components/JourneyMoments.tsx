import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clearCelebrated, readCelebrated, writeCelebrated } from '../lib/celebrated'
import { justFinished, liveJourney } from '../lib/journey'
import { reducedMotion } from '../lib/motion'
import { readSeen, writeSeen } from '../lib/seenPieces'
import { clearSessionMoment, markJourneySeen, setMomentOpen, useApp, useNow } from '../lib/store'
import type { FeatureFigures, Journey, SessionMoment as Earned } from '../lib/types'
import { usePageVisible } from '../lib/visible'
import { Finale } from './Finale'
import { SessionMoment, studiedText } from './SessionMoment'
import { Walkthrough } from './Walkthrough'

type Playing =
  | { kind: 'celebrate'; island: number; from: number; journey: Journey; figures: FeatureFigures; studied: Earned | null; still: boolean }
  | { kind: 'walk'; journey: Journey; still: boolean; replay: boolean }
  | { kind: 'session'; moment: Earned; still: boolean }

/** An island finished and not celebrated yet: the upgrades it was last shown with, and every island passed on the way. */
interface Crossed {
  island: number
  from: number
  passed: number[]
}

/**
 * The journey's story overlays, mounted once for every signed-in page.
 *
 * The celebration (Finale): it follows the live journey (the running timer added) from one render to the next, so an island
 * finished by the timer is celebrated at the moment it is crossed, and the server's reply that saves the session, landing on the
 * same island, is not a new crossing. An island finished while Tidal was closed (studying in Notes, say) is celebrated on opening,
 * from the island this browser last showed; one finished in a hidden tab waits until the page is looked at. The first journey a
 * browser with no such record sees, a drop (an edit lowered the progress) and a rise that only comes back to an
 * island already celebrated never celebrate; the islands celebrated are remembered in localStorage (and, if that is blocked, for
 * this visit) so each is celebrated once across reloads and polls; a reply with an empty journey (Clear all session data) forgets them. Nothing here uses `finished[].at`, which can move.
 *
 * The walkthrough: it plays once per page visit when the account has not seen its journey (`seenAt` null), and again each time
 * Replay journey is pressed (which does not tell the server). When it ends or is skipped the server is told, once, unless it was a
 * replay. No celebration plays over it, and the long-session question waits until whichever is showing closes.
 */
export function JourneyMoments() {
  const { study, user, replays, sessionMoment } = useApp()
  const userId = user?.id ?? ''
  const now = useNow()
  const live = study ? liveJourney(study.journey, study, now) : null
  const island = live?.island ?? null
  const [playing, setPlayingState] = useState<Playing | null>(null)
  // Every change tells the long-session question at once (not a render later), so it never opens over a moment that starts with it.
  const setPlaying = useCallback((next: Playing | null) => {
    setMomentOpen(next !== null)
    setPlayingState(next)
  }, [])
  useEffect(() => () => setMomentOpen(false), [])

  // Read by the effects below (they run on island, seenAt and replay changes only, and must see the latest of the rest).
  const latest = useRef({ live, figures: study?.journey.features ?? null, playing })
  latest.current = { live, figures: study?.journey.features ?? null, playing }

  // What this browser last showed, read in the render an island arrives in, before the island card records the new one.
  const lastShown = useMemo(() => readSeen(userId), [userId, island]) // eslint-disable-line react-hooks/exhaustive-deps
  const visible = usePageVisible()

  // The islands celebrated on this visit, as well as in storage.
  const visit = useRef(new Set<number>())
  const remember = (islands: number[]) => {
    for (const n of islands) visit.current.add(n)
    writeCelebrated(userId, [...readCelebrated(userId), ...visit.current])
  }

  // Clear all session data: a journey with nothing in it (no study, no boosts, no island finished) starts the account's list again,
  // so finishing the islands afresh is celebrated afresh. It runs before the celebration's effect below.
  const journey = study?.journey
  const emptied = !!journey && journey.countedSecs + journey.boostSecs === 0 && journey.finished.length === 0
  useEffect(() => {
    if (!emptied || !userId) return
    visit.current.clear()
    clearCelebrated(userId)
  }, [emptied]) // eslint-disable-line react-hooks/exhaustive-deps

  // The first walkthrough is still to come: it tells the whole journey, so nothing is celebrated before it.
  const unseen = !!study && study.journey.seenAt === null

  // An island finished: kept until it can be shown (below).
  const crossed = useRef<Crossed | null>(null)
  const before = useRef<Journey | null>(null)
  useEffect(() => {
    const { live: now, figures, playing: showing } = latest.current
    if (!now || !figures) return
    const prev = before.current
    before.current = now
    // The page's first journey is measured against what this browser last showed; with no record, the islands before it are behind it.
    const start = prev ?? (unseen ? null : lastShown)
    if (!prev) remember(Array.from({ length: Math.min(now.island, start?.island ?? now.island) }, (_, k) => k))
    const finished = justFinished(start, now)
    if (!start || finished === null) return
    const known = new Set([...readCelebrated(userId), ...visit.current])
    const passed = Array.from({ length: finished - start.island + 1 }, (_, k) => start.island + k).filter((k) => !known.has(k))
    if (known.has(finished) || showing?.kind === 'walk') {
      remember(passed)
      return
    }
    // From the fewest upgrades it was last at: the pieces that landed unseen (another app, a hidden tab) drop in too.
    const at = [prev, lastShown].filter((x) => x?.island === finished).map((x) => x!.upgrades)
    crossed.current = { island: finished, from: at.length ? Math.min(...at) : 0, passed: [...(crossed.current?.passed ?? []), ...passed] }
  }, [island]) // eslint-disable-line react-hooks/exhaustive-deps

  // The first walkthrough.
  const walked = useRef(false)
  useEffect(() => {
    const { live: now } = latest.current
    if (!unseen || walked.current || !now) return
    walked.current = true
    setPlaying({ kind: 'walk', journey: now, still: reducedMotion(), replay: false })
  }, [unseen])

  // Replay journey.
  const replayed = useRef(replays)
  useEffect(() => {
    if (replays === replayed.current) return
    replayed.current = replays
    const { live: now, playing: showing } = latest.current
    if (!now || showing?.kind === 'walk') return
    setPlaying({ kind: 'walk', journey: now, still: reducedMotion(), replay: true })
  }, [replays])

  // What is waiting, once nothing else is showing and someone can see the page: an island finished first, then the session moment
  // (what End just earned). A finished island the journey has since gone back from is dropped, as is a session moment for another
  // account or for an island the saved journey is no longer on.
  useEffect(() => {
    if (playing || !visible) return
    const done = crossed.current
    crossed.current = null
    const { live: now, figures } = latest.current
    if (done && now && figures && now.island === done.island + 1) {
      remember(done.passed)
      const studied = sessionMoment?.userId === userId && sessionMoment.island === now.island && sessionMoment.secs > 0 ? sessionMoment : null
      setPlaying({ kind: 'celebrate', island: done.island, from: done.from, journey: now, figures, studied, still: reducedMotion() })
      return
    }
    if (!sessionMoment) return
    if (sessionMoment.userId !== userId || study?.journey.island !== sessionMoment.island) {
      clearSessionMoment()
      return
    }
    setPlaying({ kind: 'session', moment: sessionMoment, still: reducedMotion() })
  }, [island, sessionMoment, playing, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  // Closing it: the island card is told the pieces have been seen first, so it does not drop them in again behind it.
  const shownMoment = playing?.kind === 'session' ? playing.moment : null
  const endSession = useCallback(() => {
    if (shownMoment) writeSeen(shownMoment.userId, { island: shownMoment.island, upgrades: shownMoment.to })
    clearSessionMoment()
    setPlaying(null)
  }, [shownMoment, setPlaying])

  const replay = playing?.kind === 'walk' && playing.replay
  const endWalk = useCallback(() => {
    setPlaying(null)
    if (!replay) void markJourneySeen()
  }, [replay, setPlaying])
  // Closing the celebration: the pieces it showed on the new island are seen, so neither the card nor a session moment repeats them.
  const celebrated = playing?.kind === 'celebrate' ? playing.journey : null
  const endCelebration = useCallback(() => {
    if (celebrated) {
      const { island, upgrades, countedSecs } = celebrated
      writeSeen(userId, { island, upgrades, counted: countedSecs })
      if (sessionMoment && sessionMoment.island === island && sessionMoment.to <= upgrades) clearSessionMoment()
    }
    setPlaying(null)
  }, [celebrated, sessionMoment, userId, setPlaying])
  const subjectOf = ({ subjectId }: Earned) => (subjectId === null ? null : (study?.subjects.find((x) => x.id === subjectId)?.name ?? 'a deleted subject'))

  if (!playing) return null
  if (playing.kind === 'celebrate') {
    return (
      <Finale
        key={`celebrate-${playing.island}`}
        finished={playing.island}
        from={playing.from}
        figures={playing.figures}
        journey={playing.journey}
        studied={playing.studied && studiedText(playing.studied, subjectOf(playing.studied))}
        still={playing.still}
        onClose={endCelebration}
      />
    )
  }
  if (playing.kind === 'session') {
    if (!study) return null
    return <SessionMoment key={`session-${playing.moment.island}-${playing.moment.to}`} moment={playing.moment} journey={study.journey} subjectName={subjectOf(playing.moment)} still={playing.still} onClose={endSession} />
  }
  return <Walkthrough journey={playing.journey} still={playing.still} onDone={endWalk} />
}
