import { useCallback, useEffect, useRef, useState } from 'react'
import { clearCelebrated, readCelebrated, writeCelebrated } from '../lib/celebrated'
import { justFinished, liveJourney } from '../lib/journey'
import { reducedMotion } from '../lib/motion'
import { writeSeen } from '../lib/seenPieces'
import { clearSessionMoment, markJourneySeen, setMomentOpen, useApp, useNow } from '../lib/store'
import type { FeatureFigures, Journey, SessionMoment as Earned } from '../lib/types'
import { Celebration } from './Celebration'
import { SessionMoment } from './SessionMoment'
import { Walkthrough } from './Walkthrough'

type Playing =
  | { kind: 'celebrate'; island: number; figures: FeatureFigures; still: boolean }
  | { kind: 'walk'; journey: Journey; still: boolean; replay: boolean }
  | { kind: 'session'; moment: Earned; still: boolean }

/**
 * The journey's two story overlays, mounted once for every signed-in page.
 *
 * The celebration: it follows the live journey (the running timer added) from one render to the next, so an island finished by the
 * timer is celebrated at the moment it is crossed, and the server's reply that saves the session, landing on the same island, is
 * not a new crossing. The first journey the page sees, a drop (an edit lowered the progress) and a rise that only comes back to an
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

  // The celebration.
  const before = useRef<Journey | null>(null)
  useEffect(() => {
    const { live: now, figures, playing: showing } = latest.current
    if (!now || !figures) return
    const prev = before.current
    before.current = now
    if (!prev) {
      // The page's first journey: the islands before it are behind it, not new.
      remember(Array.from({ length: now.island }, (_, k) => k))
      return
    }
    const finished = justFinished(prev, now)
    if (finished === null) return
    const known = new Set([...readCelebrated(userId), ...visit.current])
    const fresh = Array.from({ length: finished - prev.island + 1 }, (_, k) => prev.island + k).filter((k) => !known.has(k))
    remember(fresh)
    if (known.has(finished) || showing?.kind === 'walk') return
    setPlaying({ kind: 'celebrate', island: finished, figures, still: reducedMotion() })
  }, [island]) // eslint-disable-line react-hooks/exhaustive-deps

  // The first walkthrough.
  const unseen = !!study && study.journey.seenAt === null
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

  // The session moment: what End just earned, once nothing else is showing (it waits for a celebration or the walkthrough).
  // One for another account, or for an island the saved journey is no longer on, is dropped.
  useEffect(() => {
    if (!sessionMoment || playing) return
    if (sessionMoment.userId !== userId || study?.journey.island !== sessionMoment.island) {
      clearSessionMoment()
      return
    }
    setPlaying({ kind: 'session', moment: sessionMoment, still: reducedMotion() })
  }, [sessionMoment, playing]) // eslint-disable-line react-hooks/exhaustive-deps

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
  const endCelebration = useCallback(() => setPlaying(null), [setPlaying])

  if (!playing) return null
  if (playing.kind === 'celebrate') {
    return <Celebration key={`celebrate-${playing.island}`} finished={playing.island} figures={playing.figures} still={playing.still} onClose={endCelebration} />
  }
  if (playing.kind === 'session') {
    if (!study) return null
    const { subjectId } = playing.moment
    const subject = subjectId === null ? null : (study.subjects.find((x) => x.id === subjectId)?.name ?? 'a deleted subject')
    return <SessionMoment key={`session-${playing.moment.island}-${playing.moment.to}`} moment={playing.moment} journey={study.journey} subjectName={subject} still={playing.still} onClose={endSession} />
  }
  return <Walkthrough journey={playing.journey} still={playing.still} onDone={endWalk} />
}
