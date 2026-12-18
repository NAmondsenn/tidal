# Session moment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After End is pressed in Tidal, if the session earned at least one new piece, a pop-up shows the island big. The session's pieces drop in, "+N upgrades" counts up and the bar fills.

**Architecture:** The store's `timer('stop')` captures the saved journey and timer before the request. After the reply it works out the gain and puts a `sessionMoment` in app state. `JourneyMoments` plays it as a third kind of overlay (after any celebration or walkthrough) in a new `SessionMoment` component built on `Moment`. On close it writes the seen count, so `IslandCard` does not drop the same pieces again.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, plain CSS (src/styles/app.css).

**Spec:** docs/superpowers/specs/2026-12-18-session-moment-design.md

## Global Constraints

- Shows only after End pressed in Tidal (`timer('stop')`), and only when the session earned at least one new piece. Nothing for sessions ended in Notes or GetFlashed.
- Words: heading "+N upgrades" ("+1 upgrade" for one). Line 1: "<duration> on <subject name>" using `fmtShort` for the duration. Line 2: "<Island>: <upgrades> of <total> upgrades, next in <fmtNextIn>" (no total for the Grand Isle: "<Island>: <n> upgrades"; no "next in" when `nextInSecs` is null). Button: "Continue".
- Closes by itself 3000 ms after the last piece lands, or on Continue or Escape. Reduced motion: end state at once, waits for Continue.
- Never over the celebration or the walkthrough; waits for them. Sets `momentOpen` like the others (the long-session question waits).
- No `style` attribute anywhere in `.moment` (moments.test.tsx checks `.moment [style]`, which a ref's `style.setProperty` also trips). The bar is a small inline SVG: a track rect and a fill rect whose `width` attribute is the end value, with an SVG `<animate attributeName="width">` from the start value over the drop time (`fill="freeze"`). Under reduced motion there is no `<animate>`.
- British spelling, no em dashes in copy or comments.
- Tests: `TZ=Europe/London npx vitest run --no-file-parallelism --maxWorkers=1 <file>`, under `nice -n 19 timeout 600`; `npx tsc --noEmit -p .`.

## Review Focus

1. An island crossed during the timer: the moment shows the new island from 0, not the old one. The celebration plays first; the moment waits and plays after it closes.
2. The stop request fails (offline, or a 4xx/5xx toast): no moment.
3. The card behind does not replay the same pieces after the moment closes, including when the card had not yet shown them live (page hidden during the session).
4. A second account in the same browser: seen is written for the account that ended the session only.
5. A session that earned no piece: nothing opens, `momentOpen` stays false.

---

### Task 1: Work out the gain and hold it in the store

**Files:**
- Modify: `src/lib/journey.ts` (add `sessionGain`)
- Modify: `src/lib/store.ts` (`AppState.sessionMoment`, `timer`, `clearSessionMoment`)
- Test: `src/lib/journey.test.ts`, `src/lib/store.test.ts`

**Interfaces:**
- Produces: `export function sessionGain(before: Pick<Journey,'island'|'upgrades'>, after: Pick<Journey,'island'|'upgrades'>): { from: number } | null`. It is null when `after.island < before.island`, or when `after.upgrades - from <= 0`. `from` is `before.upgrades` on the same island and 0 on a later one.
- Produces: `export interface SessionMoment { userId: string; island: number; from: number; to: number; secs: number; subjectId: string }` in `src/lib/types.ts`. `AppState.sessionMoment: SessionMoment | null` starts at null and is reset in `resetStoreForTests`.
- Produces: `export function clearSessionMoment(): void`.

- [ ] **Step 1: Failing tests for `sessionGain`** in journey.test.ts:
  - `sessionGain({island:3,upgrades:30},{island:3,upgrades:34})` → `{from:30}`.
  - Same island and equal counts → null.
  - `({island:3,upgrades:58},{island:4,upgrades:2})` → `{from:0}`.
  - `({island:3,upgrades:58},{island:4,upgrades:0})` → null.
  - A later island lower than before (cleared data, e.g. `({island:4,...},{island:2,...})`) → null.
- [ ] **Step 2: Failing store tests:**
  - "stop after a session that earned pieces sets the session moment". Fake `/timer` reply: the journey goes up by 2 on the same island, and a session has `startTime` equal to the timer's `startedAt`, with `duration` 4800. Expect `sessionMoment` to be `{userId, island, from, to: from+2, secs: 4800, subjectId}`.
  - "stop that earned nothing leaves it null".
  - "a failed stop leaves it null".
  - "clearSessionMoment empties it".
- [ ] **Step 3: Implement.**
  - In `timer`, for `stop` only: before `mutate`, read `state.study.journey`, `state.study.timer.startedAt`, `timer.subjectId` and `state.user.id`.
  - After a `true` mutate, find the session in `state.study.sessions` with that `startTime`. Use its `duration` and `subjectId`; with no match, skip.
  - When `sessionGain` gives a value, `set({ sessionMoment })`.
- [ ] **Step 4: Run** both test files and tsc: all pass.
- [ ] **Step 5: Commit** "Session moment: work out what a stopped session earned".

### Task 2: The moment itself

**Files:**
- Create: `src/components/SessionMoment.tsx`
- Modify: `src/components/JourneyMoments.tsx`, `src/components/IslandCard.tsx`, `src/styles/app.css`
- Test: `src/components/moments.test.tsx`

**Interfaces:**
- Consumes: `sessionMoment`, `clearSessionMoment` (Task 1); `islandFrame(index, fraction, figures, progressSecs, fresh)` from scenes.ts; `Moment`; `writeSeen`, `readSeen`.
- Produces: `export function SessionMoment({ moment, journey, subjectName, still, onClose }: { moment: SessionMoment; journey: Journey; subjectName: string; still: boolean; onClose: () => void })`. `journey` is the current saved journey; it gives the figures, total and next-in.

- [ ] **Step 1: Failing tests** in moments.test.tsx, following the celebration tests' set-up:
  - "End after a session that earned pieces opens the session moment: +2 upgrades, the time and subject, the island line, gone by itself after the drop plus three seconds". Assert the dialog's name is "+2 upgrades", the text holds "1h 20m on <subject>", and it is gone after the timers advance.
  - "Continue and Escape close it".
  - "it waits for a celebration: an island crossed during the session celebrates first, then the moment shows the new island".
  - "reduced motion: still, waits for Continue".
  - "after it closes the island card does not drop the same pieces again". No `.pieces-tag > span` and no `piece-new` in the card.
  - "a stop that earned nothing opens nothing".
- [ ] **Step 2: Implement `SessionMoment`.**
  - Picture: `islandFrame(moment.island, fractionAt(moment.to), figures, progressSecs, moment.from)`, in a `session-moment` class on `Moment`. Use the journey's fraction helper for `to`; if the moment's island is the journey's island, `islandCard(journey, figures, moment.from)` is enough.
  - Drop length: `lastLand = 0.35 * maxDelayIndex + 0.8` seconds, where `maxDelayIndex` is the highest `piece-dN` in the markup.
  - Counter: shows +0 at first and steps to `to - from` evenly over `lastLand`.
  - Bar fill: the SVG bar from Global Constraints, from `from/total` to `to/total` over `lastLand`.
  - Auto-close at `lastLand*1000 + 3000` ms unless `still`.
  - The heading (dialog name) is the final "+N upgrades" text at all times, for screen readers. The visible counter is `aria-hidden`.
- [ ] **Step 3: CSS**, all scoped under `.session-moment`:
  - The picture is as wide as the moment card. The card is wider than the celebration's: max 640px.
  - `.piece-new` uses a new keyframe `piece-drop-big`, which falls from -60px, with `animation-duration: 0.8s`.
  - `.piece-dN` delays become N*0.35s.
  - The bar matches `.island-bar`.
  - Reduced motion (`.is-still`) holds the end state.
- [ ] **Step 4: Wire `JourneyMoments`.**
  - Add `{ kind: 'session'; moment: SessionMoment; still: boolean }` to `Playing`.
  - An effect on `[sessionMoment, playing]` starts it when `sessionMoment` is set, its `userId` matches, and nothing is playing.
  - On close, in this order: `writeSeen(userId, { island: moment.island, upgrades: moment.to })`, `clearSessionMoment()`, `setPlaying(null)`.
- [ ] **Step 5: `IslandCard`.**
  - In the render, `fresh` is undefined when `readSeen(userId)` already holds the same island with upgrades at or above `now.upgrades`.
  - In the effect, the same case clears the drop (`fresh: undefined, gained: 0`) and writes nothing new.
- [ ] **Step 6: Run** moments.test.tsx, IslandCard.test.tsx and island.test.tsx, then tsc: all pass.
- [ ] **Step 7: Commit** "Session moment: the pop-up after End".

### Then

- A screenshot preview for him, made with Playwright against a local Tidal. The preview data has a session that earned pieces; shoot the moment mid-drop and at the end.
- One final whole-branch review on the most capable model.
- Deploy after his OK, with no timer running, following the usual recipe.
