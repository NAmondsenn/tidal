# Tidal islands: every upgrade visible

17 Dec 2026. Short design. Replaces the object and extras rules of the rebuild design (2026-12-10, section 5.3); the floe, the
features' growth figures and everything else there stand.

## Why

He has studied a lot since the islands went live and seen no difference: "it makes the website quite shit". The islands have too
few pieces (Frost: 17 objects for 60 upgrades, so past 50% most upgrades add nothing), and the sea, sky and living features only
draw from 60%. The card already promises "every 30 minutes of study adds the next piece"; this makes that true.

## What he agreed (17 Dec)

- Most upgrades add a new piece; big pieces (cabins, igloos, pyramids) grow over 2 or 3 upgrades. Every upgrade shows a visible
  change: a piece added or a piece grown.
- When he finishes a session or opens Tidal, the new pieces drop in and glow, with "+N pieces".
- The aurora and the other living features show from the start, not from 60%.
- A preview first; nothing live without his OK.

## Approaches (he picked A)

- **A, more pieces (picked).** Each island gets a build list as long as its upgrades: new pieces, plus stages for big ones.
  Finished islands end up fuller than today.
- B, pieces in stages (marker, faint, solid) with the designs unchanged. Fewer new drawings, but finished islands stay as sparse
  as now and a faint marker does not read as progress.

## The design

1. **Build list per island.** Each island has pieces: its design's objects, its sea and sky things (boats, gulls), and new pieces
   added to fill it. Each piece has 1, 2 or 3 stages. The build list is the order of (piece, stage) steps; its length equals the
   island's upgrades exactly (Grand Isle: its 40 fill upgrades). Upgrade u shows the first u steps. A test holds every island to
   this, and checks every step lands on a tile that is built by then and that no two pieces share a tile.
2. **Order (my call).** Worked out by a fixed rule, not by hand: walk the upgrades; at each, take the next piece in the design's
   listed order whose tile is built by then (sea and sky pieces any time), except that a started big piece takes its next stage
   two upgrades after the last. Roughly two in three steps are new pieces. Same order every time.
3. **How a piece grows (my call).** Natural things (trees, pines, mushrooms, crystals, cacti, snowmen) grow from small to full
   size about their foot. Buildings rise from the ground inside a wooden scaffold: lower part, upper part, then finished
   without the scaffold.
4. **Ground (my call).** The floe still grows from 3 by 3, but reaches the full square by 20% (was 30%) and the hills rise from
   10% to 40% (was 15% to 50%), so pieces have room early.
5. **Living features from the start.** Feature layers draw at any progress where their tile is built; sky ones (aurora,
   floating isles, boats) always. A design piece a feature stands in for (the lighthouse, the lava glow) is part of the feature,
   shown from the start and not a step.
6. **Drop-in.** The island card remembers, per account and per browser (like the celebrated islands), the island and upgrades it
   last showed. When it shows more (after a session, on opening Tidal, or live while a timer runs), the new steps' pieces drop in
   one after another, glow, and a "+N pieces" tag shows for a few seconds; then it remembers the new count. First visit with no
   record: no animation. Reduced motion: a fade. The front page preview, the strip and the map never animate.
7. **Fuller islands.** New pieces reuse existing drawings where they fit (more palms, shells, pines) plus a few new small
   drawings per island, in the same style.

## Non-goals and anti-goals

- No change to how study time counts, upgrades, unlocks, the server or the data.
- Not a page redesign. No new settings.
- Anti-goal: an upgrade with no visible change, or pieces shuffling about between upgrades (a step must never move what is there).

## The preview

A page of every island with a slider through its upgrades and a button that plays the drop-in, published privately for him,
plus the real page on the LAN preview if he wants to tap through it. Live only on his OK, with the usual deploy.

## Left to the builder

New piece choice and placement per island, the stage counts, the scaffold drawing, timings of the drop-in.
