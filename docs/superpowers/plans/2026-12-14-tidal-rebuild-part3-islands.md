# Tidal Rebuild Part 3: The Island Journey Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the weekly islands with the ten-island journey: progress worked out on the server from counted study and boosts, the islands drawn in the browser from the approved Python designs, the island card, the journey strip, the Map page, the finishing celebration and the walkthrough.

**Architecture:** One table of the ten islands and the counting numbers lives in `shared/islands.json`, read by the server and imported by the page. The server works out each account's journey (counted minutes, boosts, where it stands, when each island was finished, the living features' figures) in `server/journey.mjs` and sends it with the state and, for the admin, with the preview. The page adds the running timer's counted seconds live (`src/lib/journey.ts`) and draws islands as SVG markup from a TypeScript port of `.superpowers/island-mockups/` (`src/islands/`).

**Tech Stack:** as Parts 1 and 2 (server Node built-ins and `node:test`; page React 19 + TypeScript, Vite, Vitest + jsdom).

**Spec:** `docs/superpowers/specs/2026-12-10-tidal-rebuild-design.md` §5 (with the 14 Dec amendment at line 83), §7 (front page), §8 (island card, Today, totals, tab bar). Reference implementation: `.superpowers/island-mockups/*.py` (run `python3 layout.py one 3 > x.svg` to see an island). Boards: `.superpowers/page-mockups/summaryC.html`, `c.png`, `phone.html`, `p1.png`, `landing.html`, `l.png`.

## Global Constraints

- Everything in Part 2's Global Constraints still applies (`docs/superpowers/plans/2026-12-13-tidal-rebuild-part2-page.md`: Node built-ins only on the server, page dependencies as listed, British copy with UK dates, no em dashes, style tokens, layout C, CSP without inline script or style, machine rules, Notes and GetFlashed `/internal/*` unchanged).
- The island table, verbatim from spec §5.1: Sandbar 3 h, 10 min, 18; Jungle Falls 8 h, 15 min, 32; Pharaoh's Sands 15 h, 20 min, 45; Frost Isle 25 h, 30 min, 50; Candy Isle 36 h, 45 min, 48; Volcano Isle 45 h, 60 min, 45; Mushroom Grove 55 h, 75 min, 44; Aether Isle 66 h, 90 min, 44; Shadow Isle 76 h, 120 min, 38; The Grand Isle never, 120 min, endless. Unlocks at 0, 3, 11, 26, 51, 87, 132, 187, 253, 329 h.
- Counting (spec §5.2 as amended): progress = counted minutes + boosts; counted = timer sessions (any source not `manual`), plus hand-added ones only for the admin while the admin switch is on; each timer session counts at most 240 minutes and at most its `originalDuration`; boosts: a day whose counted minutes meet the daily goal adds goal ÷ 8, a Monday-to-Sunday week with 5 such days adds goal ÷ 2, only with a goal of at least 60 minutes, judged with the goal in force that day (a weekly boost uses the goal in force on its fifth goal day); a session counts on the day it started.
- History before the account's journey start counts in full: no cap and no boosts for sessions and days before it. The journey start is `goalHistory[0].at` (the import time for his migrated account; the creation time for new ones).
- The front page and its map show the admin's journey and nothing the spec hides: no subject names, no exam names, nothing about a running timer.
- Islands are drawn as SVG markup built only from our own data and numbers; any text placed into SVG is escaped. No inline `<style>` and no `style` attributes in the markup (CSP); colours and opacity as attributes.
- Animations respect `prefers-reduced-motion` (no movement, the end state at once).

## Review Focus

1. His migrated account on switch-over day: progress equals his raw hours exactly (36.1 h on 9 Dec put him on Frost Isle at 20 of 50). Test in Task 1 with that history.
2. A running timer: the island card's "next in" and the upgrade count move live, and crossing an island's last upgrade mid-session shows the celebration once (not again on reload or the next poll). Tests in Tasks 2 and 9.
3. Editing or deleting a session lowers progress: the page shows the lower island without a celebration or an error, and finished dates are worked out again. Tests in Tasks 1 and 9.
4. A 360px phone: the map scrolls vertically only, the island card and strip fit, and drawing ten islands doesn't stall the page (the SVG for an island is built once per change, not per render). Tests in Tasks 3 and 8 plus the controller's screenshots.
5. The preview leaks nothing hidden: the journey in `/api/preview` has no subject or exam names and no timer state. Test in Task 1.

---

## File Structure

| Path | Responsibility |
|---|---|
| `shared/islands.json` | the ten islands (name, finish minutes or null, upgrade minutes, unlock minutes, living feature id and words) and the counting numbers |
| `server/journey.mjs` | counted minutes, boosts, placement, finished dates, feature figures, for one state |
| `server/server.mjs`, `server/study.mjs` | `journey` in the state and the preview; `POST /api/journey/seen` |
| `src/lib/journey.ts` | the page's types and the live placement with a running timer |
| `src/islands/svg.ts` | the drawing kit (core.py): shapes, colours, the seeded random, the tile maths |
| `src/islands/terrain.ts` | tiles, cliffs, water, decor, `drawIsland` (terrain.py) |
| `src/islands/sprites/*.ts` | the objects (sprites_*.py), registered by name |
| `src/islands/designs.ts` | the ten island designs (data1.py, data2.py), verbatim |
| `src/islands/features.ts` | living features: level from a figure, and what it adds to the drawing |
| `src/islands/scenes.ts` | `islandCard`, `journeyStrip`, `mapScene` (layout.py's hero, strip and map) |
| `src/components/IslandCard.tsx`, `JourneyStrip.tsx`, `IslandPicture.tsx` | the island card, the strip, a memoised SVG holder |
| `src/pages/MapPage.tsx`, `src/sheets/IslandSheet.tsx` | the Map page and the island details sheet |
| `src/components/Celebration.tsx`, `Walkthrough.tsx` | finishing an island, the replay and the intro |

---

### Task 1: The island table and the server's journey

**Files:** Create `shared/islands.json`, `server/journey.mjs`, `test/journey.test.mjs`; Modify `server/study.mjs` (publicState), `server/server.mjs` (state, preview, the seen route, preview cache key), `deploy/update-preview.sh` and `README.md` (ship and document `shared/`), `.github/workflows/checks.yml` only if it needs the folder.

**Interfaces:**
- `shared/islands.json`: `{ capMins: 240, boost: { dailyDivisor: 8, weeklyDivisor: 2, weeklyDays: 5, minGoalMins: 60 }, islands: [{ id, name, finishMins|null, upgradeMins, unlockMins, feature: { id, title, line } }] }` with ids `sandbar jungle pharaoh frost candy volcano mushroom aether shadow grand`, the values from Global Constraints, and feature words from layout.py's `FEAT` (Aether's second line becomes "every month you study 20 hours", per spec §5.3).
- `journeyOf(state, { countsManual: boolean, now: number, timeZone?: string }) -> Journey` in `server/journey.mjs`, where `Journey = { start: number, countedSecs: number, boostSecs: number, island: number /* 0-9 */, upgrades: number, upgradesTotal: number|null, nextInSecs: number|null, finished: { island: number, at: number, studySecs: number }[], boostsToday: { daily: boolean, weekly: boolean }, features: FeatureFigures, seenAt: number|null }` and `FeatureFigures = { totalHours, bestStreak, goalDays, weeksActive, subjectHours: number[] /* sizes only, no names */, longestSessionMins, sessions, months20h, examsPassed }` (all study, as Stats counts it).
- Placement walks counted sessions and boosts in time order (sessions at their start time; a daily boost at the end of its day, a weekly one at the end of its Sunday) to give `finished[].at` and each island's `studySecs` (counted session time while it was current, boosts excluded). Days and weeks in the server's `config.timeZone`, as `previewSummary`.
- `publicState(s, now, journeyOptions)` adds `journey`; `/api/preview`'s payload adds `journey` (the admin's, with `features.subjectHours` kept as numbers only and `seenAt` omitted); the preview cache key becomes rev + day + the admin switch (Part 1 carry). `POST /api/journey/seen` sets `s.journeySeenAt = now` (new state field, `normaliseState` fills null) and replies with the state.

- [ ] Step 1: Failing tests in `test/journey.test.mjs`: the table's derived upgrades (18, 32, 45, 50, 48, 45, 44, 44, 38); his 9 Dec history rebuilt as 36.1 h of imported timer and hand sessions before `start` → island 3 (Frost Isle), 20 upgrades, `boostSecs` 0, three finished islands; a 6 h timer session after `start` counts 240 min, a 6 h hand session counts 0 for an ordinary account and 360 min for the admin with the switch on, 0 with it off; an edited session with `originalDuration` 1800 and duration 3600 counts 30 min; daily boost 15 min on a 2 h goal, none on a 45 min goal, none for a day before `start`, judged with the goal in force that day after a later goal change; weekly boost on the fifth goal day only; deleting a session moves the placement back and recomputes `finished`; the Grand Isle has `upgradesTotal` null and keeps counting; the preview's journey JSON contains no subject or exam name from the fixture and no `timer` key.
- [ ] Step 2: run, fail. Step 3: implement. Step 4: run the touched files, then `npm run test:server` once.
- [ ] Step 5: Commit "Work out each account's island journey on the server from counted study and boosts, and send it with the state and the preview".

### Task 2: The page's journey

**Files:** Create `src/lib/journey.ts`, `src/lib/journey.test.ts`; Modify `src/lib/types.ts`.

**Interfaces:**
- Types `Journey`, `FeatureFigures` as Task 1; `StudyState.journey: Journey`; `Preview.journey: Journey`.
- `ISLANDS` (imported from `shared/islands.json`; Vite resolves the JSON) and `placeAt(progressSecs: number) -> { island, upgrades, upgradesTotal, nextInSecs, fraction }`.
- `liveJourney(journey: Journey, study: StudyState, now: number) -> Journey`: adds the running timer's counted seconds since its last reply (capped so the session never passes 240 counted minutes; nothing for a timer that doesn't count) and re-places it. Boosts change only on the next reply.
- `justFinished(prev: Journey|null, next: Journey) -> number|null` (the island finished between two journeys, for Task 9).

- [ ] Steps: failing tests (agreement with `server/journey.mjs` `placement` for 20 progress values, imported like `stats.test.ts` imports the server; a running timer moves `nextInSecs` down and `upgrades` up across a boundary; the cap stops live growth; `justFinished` only on a forward crossing); implement; full `npm test` once and `npm run build`; commit "Place the journey live on the page while a timer runs".

### Task 3: The drawing kit and the terrain

**Files:** Create `src/islands/svg.ts`, `src/islands/terrain.ts`, `src/islands/islands.test.ts`.

**Interfaces:**
- `svg.ts` ports core.py: constants `T S K DP D`; a `Canvas` that collects markup (`poly rect ell circ path line text shadow box roof cylinder cone dome glow leaf`, colour helpers `mix shade grey`, the `locked` grey filter); `rng(x, y, salt)` and `seeded(seed)` as mulberry32 (exact Python randomness isn't needed); `sprite(name, fn)` registry and `drawSprite(canvas, name, x, y, opts)`; `escapeText`.
- `terrain.ts` ports terrain.py: `KINDS`, `WATER`, `decor`, `drawTile`, `drawIsland(canvas, design, cx, cy, { scale?, locked?, progress?: number /* 0..1 */, extras?: FeatureLayer[] }) -> Placed` with the same progress rules (3x3 floe growing to full by 30%, heights rising from 15% to 50%, objects from 25% to 100%, sea and sky extras from 60%).
- Designs type: `{ id, name, seed, kinds: string[], heights: string[], objects: [name, i, j, opts?][], seaFront?, seaBack?, sky? }`.

- [ ] Steps: failing tests with a small 5x5 test design and two stub sprites: same input gives identical markup; `progress: 0` draws 3x3 tiles, `0.3` all tiles, objects count follows the 25%-100% rule; `locked` greys every colour; text is escaped; markup has no `style=`; implement; full `npm test` once; commit "Port the island drawing kit and terrain to TypeScript".

### Task 4: Islands 1 to 5

**Files:** Create `src/islands/sprites/nature.ts`, `src/islands/sprites/desertFrost.ts`, `src/islands/designs.ts` (islands 1-5 now); test in `src/islands/islands.test.ts`.

**Interfaces:** Port sprites_nature.py, sprites_desert_frost.py and the candy sprites Candy Isle needs (from sprites_candy_volcano.py) and data1.py verbatim (`DESIGNS[0..4]`). Every object name a design uses has a sprite.

- [ ] Steps: failing tests (every object, sea and sky name in designs 1-5 is registered; each design draws at progress 0, 0.5, 1 and locked without throwing and within 600 KB of markup); implement; the controller compares `python3 layout.py one N` with the TypeScript drawing in screenshots; commit "Draw the first five islands from their designs".

### Task 5: Islands 6 to 10

**Files:** Create `src/islands/sprites/candyVolcano.ts` (rest), `src/islands/sprites/magic.ts`, `src/islands/sprites/grand.ts`; Modify `src/islands/designs.ts` (data2.py, `DESIGNS[5..9]`).

- [ ] Steps: as Task 4 for designs 6-10; commit "Draw the last five islands from their designs".

### Task 6: Living features

**Files:** Create `src/islands/features.ts`, `src/islands/features.test.ts`; Modify `src/islands/terrain.ts` if `extras` needs a hook.

**Interfaces:**
- `featureLevel(id, figures: FeatureFigures) -> number` and `featureLayer(id, level, design) -> FeatureLayer` (sprites placed on the design's free tiles, in a fixed order). Thresholds (the builder's call in spec §12, a visible step roughly every 10 hours of study): lighthouse height steps every 10 total hours; waterfall width every 3 days of best streak; one pyramid layer per 5 goal days (max 8); aurora bands every 2 weeks active (max 6); one lollipop per subject, radius from its hours (max 10); lava glow radius every 30 minutes of longest session (max 8); one mushroom per 10 sessions (max 30); one floating islet per month with 20+ hours (max 8); one lantern per exam or deadline passed (max 24); the Grand Isle adds a villa, a pool or a boat (in turn) every 10 hours after it unlocks. `FeatureLayer` is a list of `[spriteName, i, j, opts]`.

- [ ] Steps: failing tests (each level function at 0, a threshold and above its cap; layers use only free tiles and registered sprites; levels never depend on subject names); implement; commit "Grow each island's living feature from its total".

### Task 7: The island card, the strip, and Summary and the front page

**Files:** Create `src/islands/scenes.ts`, `src/components/IslandPicture.tsx`, `src/components/IslandCard.tsx`, `src/components/JourneyStrip.tsx`, tests; Modify `src/components/IslandSlot.tsx` (removed or reduced to the card), `src/pages/Summary.tsx`, `src/pages/FrontPage.tsx`, `src/components/TimerCard.tsx`, `src/components/TodayCard.tsx`, `src/components/TotalsCard.tsx`, `src/pages/Stats.tsx` (the parked aria-label).

**Interfaces:**
- `islandCard(journey, figures) -> string`, `journeyStrip(journey) -> string` (layout.py hero and strip: current island at its progress, finished in colour, locked grey, bridges built or dotted). `IslandPicture({markup, label})` renders the markup once per change (`useMemo` on its inputs; the markup goes in with `dangerouslySetInnerHTML`, which is safe here because it is built only from our data) with `role="img"` and an `aria-label`.
- `IslandCard({journey, figures, onMap, onReplay?})` as `summaryC.html` row one: picture left, then "ISLAND 4 OF 10", the name, the line "Every N minutes of study adds the next piece." plus the next living-feature hint, progress bar, "20 of 50 upgrades" and "next in 24 min" (Grand Isle: "N upgrades" and no total), "Open the map" (front page: "View the map"), "Replay journey" (signed in only). Phone layout as `p1.png`.
- Summary: the card replaces the island slot. TimerCard's note while running is "Counts towards <island>" for a counting timer. TodayCard shows "+15 min island boost" when today's daily boost is earned and "The boost needs timer time" when the ring is full but counted time isn't. TotalsCard shows "Islands finished". Front page: the admin's card from the preview and "The journey" strip below row two, with "N of 10 islands finished".
- Stats day-list rows' `aria-label` keeps the source words (parked from the follow-ups).

- [ ] Steps: failing tests (card copy for an ordinary island and the Grand Isle; the picture's markup is built once across re-renders with the same journey; the front page shows the strip and no subject or exam names; Today's two boost lines; the timer note); implement to the boards; full `npm test` once and `npm run build`; commit "Show the current island on Summary and the front page, with the journey strip, the boost line and islands finished".

### Task 8: The Map page

**Files:** Create `src/pages/MapPage.tsx`, `src/sheets/IslandSheet.tsx`, tests; Modify `src/islands/scenes.ts` (`mapScene`), `src/lib/router.ts`, `src/components/Shell.tsx`, `src/components/nav.ts`, `src/pages/FrontPage.tsx`, `src/App.tsx`.

**Interfaces:**
- `mapScene(journey, figures) -> { markup, height, spots: { island, x, y, w, h }[] }` (layout.py `map_svg`: one island per row, Sandbar at the bottom, straight bridges, finished in colour with built bridges, the current at its progress, locked grey with a dotted route and "Unlocks at N h").
- `/map` signed in: title "Map", opens scrolled to the current island; each island is a button over its spot opening `IslandSheet` (name; living feature title and line; "Finished 9 Dec" or "Current: 20 of 50 upgrades" or "Unlocks at 51 h"; "N h studied on it" for finished ones). Nav gains Map after Summary; the phone tab bar becomes Summary, Map, Stats, Exams, Settings. Signed out, "View the map" opens the same page read-only from the preview's journey (no Replay, sheet the same).

- [ ] Steps: failing tests (the current island's spot is scrolled into view; each sheet's copy for finished, current and locked; Map in nav and the tab bar; the signed-out map reads only `/api/preview`); implement; full `npm test` once and `npm run build`; commit "Add the Map page: the climb from Sandbar to the Grand Isle, with each island's details".

### Task 9: Finishing an island, the walkthrough and the intro

**Files:** Create `src/components/Celebration.tsx`, `src/components/Walkthrough.tsx`, tests; Modify `src/components/Shell.tsx`, `src/components/IslandCard.tsx`, `src/lib/store.ts` (keep the previous journey).

**Interfaces:**
- Celebration: when `justFinished(prev, next)` names an island while the page is open, a short overlay (about 3 s, skippable): the finished island in full, the bridge drawn, the next island rising as a floe, and the line "<Island> finished. Next: <next island>." Once per island (remembered with `localStorage['tidal_celebrated']`, try/catch); never when progress goes back.
- Walkthrough: when signed in and `journey.seenAt` is null, play it: for an account with finished islands, each island in turn from Sandbar (about 1.5 s each) ending on the current one, with "Skip"; for a new account, the intro: Sandbar rising from a floe with two short lines ("Every bit of timed study adds a piece to your island." / "Finish it to build a bridge to the next one."). At the end or on Skip, `POST /api/journey/seen`. "Replay journey" on the island card plays it again without posting.
- Reduced motion: both show their final frame and text with no movement.

- [ ] Steps: failing tests with fake timers (celebration once on a forward crossing, not on load, not on a backward move, not twice after a reload; the walkthrough starts when `seenAt` is null and posts once on Skip or at the end; Replay doesn't post; reduced motion skips straight to the end frame); implement; full `npm test` once and `npm run build`; commit "Celebrate a finished island, and replay the journey the first time and on request".

---

## After the tasks (controller)

After each task push `rebuild`. From Task 4 on, run `deploy/update-preview.sh` and screenshot the islands against the Python boards (`python3 .superpowers/island-mockups/layout.py one N` rendered with the same browser) at 1280 and 360; from Task 7 the Summary, front page and Map. Final whole-branch review on the most capable model.
