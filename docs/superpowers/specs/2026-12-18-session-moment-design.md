# Session moment (Tidal)

Short design, 18 Dec 2026.

## Why

He says the upgrades themselves are fine, but the step from pressing End to seeing the upgraded island is too subtle. Today the only sign is the Summary card's drop-in: pieces fall 26px with a glow and a "+N pieces" tag for 3.5s. Pieces earned while the timer runs have often already dropped live, so End can show nothing new at all.

## Approaches

- **Session moment (his pick):** a pop-up in the same frame as the island-finished celebration (`Moment`), showing what the session earned.
- **Louder card:** no pop-up; the Summary card replays the session's pieces with bigger drops and a glow round the card. It was turned down because it is still easy to miss and only shows on Summary.

## What it does

- **When it shows:** only when a saved session earned at least one new piece (his call, 18 Dec); a session that earned none ends quietly, as now. Sessions ended in Notes or GetFlashed count too (his call, 18 Dec, "next time Tidal opens"):
  - End pressed in Tidal: as soon as the reply saves the session.
  - Ended in Notes or GetFlashed while Tidal is open: as soon as Tidal's poll sees the timer stop and the session saved.
  - Ended while Tidal was closed: when Tidal next opens, if the saved island has pieces beyond what this browser last showed. "From" is what the browser last showed; the time line adds up the sessions that ended since then ("2h 5m on CSC2031", or "2h 5m studied since you last looked" across several subjects). There is no time line when the browser's record has no time, or the gain came only from boosts.
  - "Stop and fix the length" on the long-session question shows none, because the edit sheet opens next.
- **What it shows:**
  - The current island, big, drawn from where it stood when the session started.
  - Every piece earned in this session drops in one after another. They are slower and bigger than the card's drop-in, using the same `fresh` build-step mechanism.
  - A counter goes up as each piece lands ("+4 upgrades").
  - The island's progress bar fills from the old count to the new one.
  - The lines say the time added and its subject ("1h 20m on CSC2035"), then "Frost Isle: 38 of 60 upgrades, next in 14 min".
  - A Continue button closes it.
- **A session that finished an island:** the celebration has already played live as the timer crossed the line. The moment shows the new island, with the pieces earned on it since it started.
- **Closing:**
  - It stays until Continue or Escape (his call, 18 Dec: it used to close by itself 3s after the last piece landed).
  - With reduced motion it shows the end state and waits for Continue, as the celebration does.
- **No double play:** once the moment has played, the Summary card treats those pieces as seen, so its own drop-in does not repeat them.
- **Order with the other overlays:** the moment never plays over the celebration or the walkthrough; it waits until they close. The long-session question waits for it, as it does for the others.

## Left to the builder

Exact timings, the drop distance and the layout inside the frame, matched to the celebration's look. Where the "pieces at session start" figure comes from (the saved journey before the reply, or the reply's session), as long as it is right when the timer crossed an island.
