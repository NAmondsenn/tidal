# Every Upgrade Visible Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every island upgrade adds or grows a visible piece; new pieces drop in with a glow and "+N pieces"; living features show from the start; the signed-out front page shows made-up data on Candy Isle.

**Architecture:** A pure build list per island (`src/islands/build.ts`) turns an upgrade count into which pieces stand at which stage. `drawIsland` draws from it, growing natural pieces by scale and raising buildings inside a scaffold. The island card compares what it last showed (localStorage, per account) with now and marks the new pieces so CSS drops them in. The server's `/api/preview` returns a fixed example journey instead of the admin's.

**Tech Stack:** TypeScript, React 19, Vite 8, Vitest 5 (jsdom); Node 22 server (`node:test`); SVG markup built as strings.

**Spec:** `docs/superpowers/specs/2026-12-17-tidal-every-upgrade-visible-design.md` (and section 5.3 of `2026-12-10-tidal-rebuild-design.md`, which it amends). His extra ask (17 Dec, mid-build): "if you're not signed in, ... it just has mock data and it's on like the Candy Island ... I don't want it to have mine."

## Global Constraints

- Machine (CT 109, 2 cores): `export PATH=$HOME/tools/node/bin:$PATH` first; `cat /proc/loadavg` and wait if the first number is above 3; prefix every npm, Vite, test and browser run with `nice -n 19 timeout 600`; Vitest with `--no-file-parallelism --maxWorkers=1`; server tests `node --max-old-space-size=768 --test --test-concurrency=1`; one suite at a time; no repeat runs; never equality asserts on large markup or DOM trees.
- No `style` attribute or `<style>` element in any SVG markup (the page's CSP). Animation is classes plus `src/styles/app.css`.
- A step never moves a piece already standing; the same upgrade count always draws the same picture.
- Upgrades per island (steps the build list must have, exactly): Sandbar 60, Jungle Falls 40, Pharaoh's Sands 30, Frost Isle 60, Candy Isle 40, Volcano Isle 50, Mushroom Grove 40, Aether Isle 40, Shadow Isle 35, Grand Isle 40 (its fill, `GRAND_FILL` in `src/lib/journey.ts`).
- Nothing about counting, upgrades, unlocks or stored data changes. Nothing deployed; the work stays on branch `rebuild` in `~/work/tidal-rebuild`, committed, pushed to `origin rebuild` only when the controller says.
- British spelling, no em dashes in copy. Comments match the file's existing plain-English style.

## Review Focus

1. An island whose build list is one step short or long: the last upgrades show nothing or the finished island misses pieces. Pinned by Task 1's exactness check, run per island in Tasks 3 to 7 and for all ten in Task 7.
2. A feature at its cap no longer fits because new pieces took its free tiles (30 mushrooms on Mushroom Grove, 24 lanterns, 16 lawn tiles on the Grand Isle, 10 lollipops, 8 floating isles). Pinned in each island task.
3. Two accounts on one browser, or an account whose data was cleared (upgrades go down): the drop-in must not animate the wrong pieces or a negative count. Pinned in Task 8.
4. The card memo key: new pieces marked fresh must change the markup only while they animate, and a timer's seconds must not redraw the card. Pinned in Task 8.
5. The preview endpoint must carry nothing of the admin's (no totals, no week, no journey). Pinned in Task 9.

---

### Task 1: The build list

**Files:**
- Create: `src/islands/build.ts`, `src/islands/build.test.ts`
- Modify: `src/islands/terrain.ts` (`builtAt` timings only)

**Interfaces:**
- Produces:
  - `type PieceLayer = 'land' | 'seaBack' | 'seaFront' | 'sky'`
  - `type Growth = 'grow' | 'build'`
  - `interface Piece { spec: ObjectSpec; layer: PieceLayer; stages: 1 | 2 | 3; how: Growth }`
  - `interface Step { piece: number; stage: number }` (stage 1-based)
  - `GROWTH: Record<string, { stages: 2 | 3; how: Growth; height?: number }>` by sprite name (default: 1 stage). `height` is the drawn height in px for `build` pieces (the scaffold and the reveal use it).
  - `FEATURE_PIECES: Record<string, readonly string[]>` by island id: design sprites a feature stands in for (`sandbar: ['lighthouse']`, `volcano: ['lavaglow']`). Not steps; always shown when their tile is built.
  - `piecesOf(design: IslandDesign): Piece[]` — `objects` (minus feature pieces), then `seaBack`, `seaFront`, `sky`, in listed order. An object's options may set `stages` (1 to 3) to override the table for that one piece.
  - `buildList(design: IslandDesign): Step[]` (memoised per design id)
  - `stepsTotal(design: IslandDesign): number` — sum of stages
  - `stagesAt(design: IslandDesign, upgrades: number): Map<number, { stage: number; lastStep: number }>` — piece index to its stage after the first `upgrades` steps and the index of the step that last changed it.
  - `upgradesFor(design: IslandDesign, fraction: number): number` = `Math.round(clamp01(fraction) * stepsTotal(design))`.
  - `UPGRADES_BY_ISLAND: Readonly<Record<string, number>>` from the Global Constraints numbers (derived from `shared/islands.json` plus 40 for the Grand Isle).

- [ ] **Step 1: Change `builtAt` timings in `terrain.ts`**: full square by 20% (`progress / 0.2`), heights rise from 10% to 40% (`(progress - 0.1) / 0.3`). Update the doc comments there and on `drawIsland` to match. Fix any existing test in `src/islands/*.test.ts` whose expectation encoded 30% / 15-50%.
- [ ] **Step 2: Write failing tests in `build.test.ts`** on a small synthetic 12 by 12 design (all sand, height 2) with objects `a@(5,5)`, `b@(0,0)`, `hut@(6,6)` (a `build` entry of 3 stages registered in `GROWTH` for the test via a sprite name the test adds with `stages` override), one `seaFront` and one `sky` piece:
  - `buildList` has `stepsTotal` steps; each piece's stages appear in order 1..k exactly once.
  - at every step u (1-based), a land piece's tile is inside `builtAt(n, u / total)`'s square; a piece's stage s>1 comes at least 2 steps after its stage s-1 unless nothing else could go (then it comes next).
  - list order is `b`, `a`, `hut`: step 1 is `a` (the centre, built), and `b` appears only once `(0,0)` is built.
  - sea and sky pieces are taken only when no land piece is ready.
  - `buildList` is the same array contents on two calls and for a fresh copy of the design.
  - `stagesAt(design, 0)` is empty; `stagesAt(design, stepsTotal)` has every piece at its last stage.
  - `upgradesFor` rounds and clamps: 0 → 0, 1 → total, 0.5 → round(total / 2), 1.7 → total, -1 → 0.
- [ ] **Step 3: Run** `nice -n 19 timeout 600 npx vitest run --no-file-parallelism --maxWorkers=1 src/islands/build.test.ts` — expect FAIL (module missing).
- [ ] **Step 4: Implement `build.ts`.** The order rule:

```
pending = []                      // started big pieces: { piece, nextStage, due }
each upgrade scans the piece list from the start, skipping pieces already placed
for u in 1..total:
  f = u / total; built = builtAt(n, f)
  1. a pending piece with due <= u (the lowest due, then lowest index) -> its next stage
  2. else the first unplaced land piece (list order) whose tile is in `built` -> stage 1
  3. else the first unplaced sea/sky piece -> stage 1
  4. else the pending piece with the lowest due -> its next stage
  a stage-1 or later step of a k-stage piece with stages left adds/updates pending with due = u + 2
```
  If nothing at all is left before u reaches total, the list is simply shorter (the island test in Tasks 3 to 7 catches it). Fill `GROWTH` for the sprites already registered that should grow (the island tasks may add to it): `grow`, 2 stages: `palm palml tree jtree jtree2 pine snowpine bush fern reeds mush_big mush_purple crystals crystals_c deadtree cotton cotton_b lollipop lollipop_b lollipop_y snowman topiary icecrystal`; `build`, 3 stages: `cabin igloo hut sandcastle pyramid pyramid_s sphinx candycastle gingerbread mushhouse castle palace tower villa portal`; `build`, 2 stages: `jetty gate tent obelisk fountain goldarch cupcake_big`. Heights: measure each `build` sprite from its drawing function (the top of its tallest part above the ground point, rounded up) and write them in.
- [ ] **Step 5: Run the test** — expect PASS; then the whole Vitest suite once — expect the same pass count as before plus the new tests (other island tests may fail only where Step 1 changed timings; fix those expectations).
- [ ] **Step 6: Commit** `git add src/islands && git commit -m "Build lists: which pieces stand at each upgrade"`.

### Task 2: Drawing from the build list, growing pieces, features from the start, island shots

**Files:**
- Create: `src/islands/growth.ts`, `src/islands/growth.test.ts`, `tools/island-shots.test.ts`, `tools/shoot.sh`
- Modify: `src/islands/svg.ts` (`Canvas.uid`), `src/islands/terrain.ts` (`drawIslandBody`, `DrawOpts`), `src/islands/designs.test.ts`, `src/islands/scenes.test.ts`

**Interfaces:**
- Consumes: Task 1's `buildList`, `stagesAt`, `upgradesFor`, `piecesOf`, `GROWTH`, `FEATURE_PIECES`.
- Produces:
  - `Canvas.uid(prefix: string): string` — an id unique within the page session (module counter plus prefix, e.g. `tp3-7`).
  - `drawStaged(c: Canvas, name: string, x: number, y: number, opts: SpriteOpts, stage: number, stages: number, how: Growth, height: number): void` in `growth.ts`.
  - `DrawOpts.fresh?: number` — steps with index >= `fresh` are new (see Task 8). Accepted and ignored here; Task 8 uses it.

- [ ] **Step 1: Write failing tests** in `growth.test.ts`:
  - `grow`: stage 1 of 2 wraps the sprite in a `<g transform=` with `scale(0.55)` about the ground point; stage 2 of 2 draws exactly what `drawSprite` draws (string equal on one small sprite, e.g. `bush`).
  - `build`: stage 1 of 3 and 2 of 3 contain a `<clipPath id=` and a `clip-path="url(#` with the same id, and scaffold poles (`class="scaffold"` on their `<g>`); the clip rect's top is `y - height * 0.4` (stage 1) and `y - height * 0.75` (stage 2); stage 3 of 3 is the plain sprite with no clip and no scaffold.
  - two calls give different clip ids.
  - no `style=` anywhere.
  Grow scales: 2 stages `[0.55, 1]`, 3 stages `[0.45, 0.72, 1]`. Scaffold: two or three thin wooden poles (`#8a6236`) either side of the piece and a plank across at the reveal line, width from `opts.w` if given else 14 px half-width.
- [ ] **Step 2: Add to `designs.test.ts`/`scenes.test.ts`** (failing):
  - for a design with pieces, `drawIsland` at `progress = u / stepsTotal` for consecutive u draws different markup for every u from 0 to `stepsTotal` (no upgrade without a visible change), checked on Sandbar and Frost once their build lists are full (mark these two `it.todo` until Tasks 3 and 4 fill them; Task 7 turns them on for all ten).
  - a living feature layer shows at progress 0.02 when its sprite is `air` (aurora on Frost with `weeksActive: 8`) and is absent from the markup only if its land tile is not built.
  - seaBack, seaFront and sky sprites are steps now (absent at upgrade 0, present when whole).
  Remove or rewrite the old "extras from 60%" expectations.
- [ ] **Step 3: Run** both files — expect FAIL.
- [ ] **Step 4: Implement.** In `drawIslandBody`: when `progress` is given, `u = upgradesFor(design, progress)` and `stagesAt(design, u)` decides which pieces draw and at what stage (whole drawing = every piece at its last stage); land pieces still need their tile built; feature pieces from `FEATURE_PIECES` draw when their tile is built; feature layers draw at any progress (land ones need their tile, `air` ones always); sea and sky pieces draw only when their step has come. Pieces draw through `drawStaged` in the same row order as today. The ground detail (`taken`) uses the tiles of pieces standing at any stage, so specks never shuffle as a piece grows. Keep `IslandDesign` and `DrawOpts` backwards compatible.
- [ ] **Step 5: Island shots tool.** `tools/island-shots.test.ts`, skipped unless `ISLAND_SHOTS_DIR` is set; with `ISLAND_SHOTS=frost:0,10,20,30` (island id and upgrade counts, or `frost:all`) it writes `islandFrame(index, u / stepsTotal, figures)` per count to `<dir>/<id>-<u>.svg` (figures from env `ISLAND_SHOTS_FIGURES` JSON, default zeros). `tools/shoot.sh <dir>` turns each SVG into a PNG with `~/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell --headless --no-sandbox --screenshot=<png> --window-size=440,340 file://<svg>`, one at a time, under `nice -n 19 timeout 60`. Plus a contact sheet mode: `ISLAND_SHOTS_SHEET=1` writes one SVG of every upgrade of the island in a grid (6 across, each 220 by 170) so one PNG shows them all.
- [ ] **Step 6: Run** the island tests, then the whole Vitest suite once — expect PASS (todos aside). Shoot Frost `0,15,30,45,60` and look at the PNGs: the island must look like today's Frost at 60 except for pieces it now lacks the steps for.
- [ ] **Step 7: Commit** `git commit -m "Draw islands from their build lists: pieces grow, buildings rise in a scaffold, features from the start"`.

### Tasks 3 to 7: Filling the islands

Each task fills the islands of one sprite file. Same steps for each island; the island numbers differ.

**Files (per task):** Modify `src/islands/designs.ts` (that island's `objects`, `seaBack`, `seaFront`, `sky`), `src/islands/sprites/<file>.ts` (new sprites), `src/islands/build.ts` (`GROWTH` entries for new sprites), `src/islands/designs.test.ts` (the island's exactness test).

- Task 3: `nature.ts` — Sandbar (60), Jungle Falls (40)
- Task 4: `desertFrost.ts` — Pharaoh's Sands (30), Frost Isle (60)
- Task 5: `candyVolcano.ts` — Candy Isle (40), Volcano Isle (50)
- Task 6: `magic.ts` — Mushroom Grove (40), Aether Isle (40), Shadow Isle (35)
- Task 7: `grand.ts` — the Grand Isle (40); then turn on the all-ten checks

**Steps per island:**
- [ ] **Step 1: Write the failing test** in `designs.test.ts`, inside `describe('every upgrade shows', ...)`: `it('<Island> has a step for each of its N upgrades', ...)` asserting `buildList(design).length === UPGRADES_BY_ISLAND[id]`; no two land pieces or feature-layer sprites (at the feature's cap, from `featureLayer(id, FEATURE_CAPS[id], design)`) on one tile, bridge tiles (middle of front and back rows) left clear; the feature layer at its cap still has `FEATURE_CAPS[id]` sprites (mushrooms 30, lanterns 24, villas 24, lollipops 10, floating isles 8); every u from 1 to N draws differently from u - 1.
- [ ] **Step 2: Run** it — expect FAIL (too few steps).
- [ ] **Step 3: Add pieces.** Aim: about two in three steps are new pieces, the rest growth stages. Use existing sprites where they fit the island (more palms, shells, pines, crystals) and add 3 to 6 new small sprites per island in the same drawing style (read two existing sprites of the file first; colours from the island's palette; each new sprite a `sprite('name', ...)` call with a one-line comment). Put each new piece in `objects` at the place in the order where it should arrive (early pieces near the middle, since the floe grows from there). Keep the island reading as the same place, fuller; no clutter on cliffs edges or water tiles (except things that belong on water: boats, buoys, lily pads, ice floes). Ideas to start from (builder's choice): Sandbar beach towel, deckchair, bucket and spade, fishing net, buoy, seagull on a post, beach ball; Jungle parrot, vines, toucan, stepping stones, rope bridge post; Pharaoh pots, palm sapling, market stall, columns, scarab; Frost ski rack, sled, snow fort, fishing hole, polar bear, lantern post, ice blocks; Candy jelly beans, candy fence, chocolate bar, macarons, sprinkle pile; Volcano basalt columns, steam vent, ember pile, ash tree, magma pool rim; Mushroom ferns, glow snails, puffballs, moss logs (not on `m` tiles needed by the mushroom feature); Aether rune stones, crystal shards, wisps, star pillars; Shadow pumpkins, broken fence, raven, tombstone rows, will-o-wisp; Grand Isle benches, flower beds, lamp posts, bunting, a band stand (leave 16 lawn tiles for villas and pools).
- [ ] **Step 4: Run** the island's test — expect PASS. Shoot the contact sheet (`ISLAND_SHOTS_SHEET=1`) and the finished island; look at both PNGs yourself: every frame differs, nothing floats or overlaps, the finished island looks good. Fix and re-shoot until it does (one shoot per fix, not repeated runs).
- [ ] **Step 5: Commit** per island: `git commit -m "<Island>: a piece or a stage for each of its N upgrades"`. Put the finished-island PNG path in the task report.

**Task 7 extra steps:**
- [ ] Turn the `it.todo`s from Task 2 into real tests for all ten islands; add `it('every island has exactly its upgrades in steps')` looping all ten.
- [ ] Run the whole Vitest suite once — PASS.

### Task 8: The drop-in on the island card

**Files:**
- Create: `src/lib/seenPieces.ts`, `src/lib/seenPieces.test.ts`, `src/components/IslandCard.test.tsx` (or extend the existing card test if there is one)
- Modify: `src/islands/terrain.ts` (honour `fresh`), `src/islands/scenes.ts` (`islandFrame`/`islandCard` take `fresh?: number`; `cardKey` includes it), `src/components/IslandCard.tsx`, `src/pages/Summary.tsx` (pass `userId`), `src/styles/app.css`

**Interfaces:**
- Consumes: Task 1's `stagesAt` (`lastStep`), Task 2's `DrawOpts.fresh`.
- Produces:
  - `readSeen(userId: string): { island: number; upgrades: number } | null`, `writeSeen(userId: string, seen: { island: number; upgrades: number }): void`, `clearSeen(userId)` — localStorage key `tidal_seen_pieces`, `{ [userId]: { island, upgrades } }`, same tolerance as `celebrated.ts` (bad JSON, blocked storage).
  - `IslandCard` prop `userId?: string`; no `userId` (the front page) means no drop-in.

- [ ] **Step 1: Failing tests.**
  - `seenPieces`: round trip; two accounts kept apart; bad JSON and a throwing `localStorage` read as `null` and do not throw on write.
  - `drawIsland` with `fresh: k`: each piece whose `lastStep >= k` is wrapped in `<g class="piece-new piece-d<m>">` with m = its order among the fresh pieces, capped at 11 (12 delay classes, d0..d11); none when `fresh` is undefined or >= the upgrade count. The halo: a fresh piece gets an `<ellipse class="piece-halo"` under it.
  - `IslandCard` (Testing with React's own `act` and jsdom, as the other component tests do): with a seen record of the same island and fewer upgrades, it shows "+3 pieces" (or "+1 piece") and the markup has `piece-new`; after the animation time (fake timers, 3500 ms) the tag is gone, the markup has no `piece-new` and `readSeen` gives the current count. No record: no tag, record written. Seen island lower than now: fresh from 0 of the current island and the tag counts its upgrades. Seen upgrades higher than now on the same island (data cleared): no tag, record set down. No `userId`: no tag, nothing written. A second render with a new timer second but the same upgrades does not redraw (key unchanged).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.** The card works out `fresh` once per upgrade change (a ref holding the record it read), draws with it, shows the tag (`<span class="pieces-tag" aria-live="polite">`), and after 3.5 s writes the record and redraws without `fresh`. CSS: `.piece-new` drops 26 px with a small bounce over 0.6 s, delays 0.12 s apart by `piece-d<m>`, `transform-box: fill-box; transform-origin: 50% 100%`; `.piece-halo` glows warm white (`#fff2b0`) and fades over 1.6 s; `.pieces-tag` sits top left on the picture, pill shaped, fades in and out. `@media (prefers-reduced-motion: reduce)`: a 0.4 s fade only, no drop.
- [ ] **Step 4: Run** the new tests, then the whole Vitest suite once — PASS.
- [ ] **Step 5: Commit** `git commit -m "New pieces drop in on the island card, with a glow and +N pieces"`.

### Task 9: The signed-out front page shows an example on Candy Isle

**Files:**
- Create: `server/example.mjs`
- Modify: `server/server.mjs` (`preview`), `test/preview.test.mjs`, `src/pages/FrontPage.tsx` and `src/pages/MapPage.tsx` (the eyebrow copy only)

**Interfaces:**
- Produces: `examplePreview(now: number, timeZone: string): { preview, journey }` — the same shapes `/api/preview` sends today.

- [ ] **Step 1: Failing tests in `test/preview.test.mjs`:** `/api/preview` gives a journey on island 4 (Candy Isle) with 26 of 40 upgrades; its numbers do not change when the admin's sessions do (add a session for the admin, fetch again, same body apart from `generatedAt`); none of the admin's totals appear (the admin's total seconds, a distinctive session length, is not in the body); it still works with no admin account. Replace tests that expected the admin's figures.
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/preview.test.mjs` — FAIL.
- [ ] **Step 3: Implement `examplePreview`** by building a made-up state (no names, goal 2 h, sessions spread over the last ten weeks so the progress is Candy Isle's unlock (3600 min) plus 26 upgrades of 45 min plus about 20 minutes, a streak of 4 days, this week with 3 goal days, a few subjects for lollipop sizes, best streak 12, a couple of exams passed) relative to `now`, and running it through the existing `journeyOf` (countsManual false) and `previewSummary`, so every figure agrees. Cache by day. Drop `seenAt` as today. The eyebrow on the front page and the signed-out map says "Example · read only" in place of "Live preview · read only"; the loading and failure lines say "the example" in place of "the live preview".
- [ ] **Step 4: Run** the preview tests, then the full server suite once — PASS; the page tests that read the eyebrow copy, fixed and PASS.
- [ ] **Step 5: Commit** `git commit -m "Signed out, the front page shows a made-up example on Candy Isle, not the admin's"`.

### Task 10: The preview for him

Controller task (not a subagent). Build `dist`; make a page of all ten islands, each with a slider through every upgrade (the frames from the shots tool, as PNGs or SVG files) and a "Play the drop-in" button on Frost Isle using the real CSS; publish it as a private Artifact; screenshot the front page signed out on Candy Isle. Send him the link and one question.
