# Session moment (Tidal)

Short design, 18 Dec 2026.

## Why

He says the upgrades themselves are fine, but the step from pressing End to seeing the upgraded island is too subtle. Today the only sign is the Summary card's drop-in: pieces fall 26px with a glow and a "+N pieces" tag for 3.5s. Pieces earned while the timer runs have often already dropped live, so End can show nothing new at all.

## Approaches

- **Session moment (his pick):** a pop-up in the same frame as the island-finished celebration (`Moment`), showing what the session earned.
- **Louder card:** no pop-up; the Summary card replays the session's pieces with bigger drops and a glow round the card. It was turned down because it is still easy to miss and only shows on Summary.

## What it does

- **When it shows:** after End is pressed in Tidal and the server's reply saves the session. It shows whenever the session counted at least a minute. It does not show for sessions ended in Notes or GetFlashed; the card's existing drop-in covers those on the next open.
- **What it shows:**
  - The current island, big, drawn from where it stood when the session started.
  - Every piece earned in this session drops in one after another. They are slower and bigger than the card's drop-in, using the same `fresh` build-step mechanism.
  - A counter goes up as each piece lands ("+4 upgrades").
  - The island's progress bar fills from the old count to the new one.
  - The lines say the time added and its subject ("1h 20m on CSC2035"), then "Frost Isle: 38 of 60 upgrades, next in 14 min".
  - A Continue button closes it.
- **A session with no new piece:** the same moment with nothing dropping in. It shows the time added and how long until the next piece.
- **A session that finished an island:** the celebration has already played live as the timer crossed the line. The moment shows the new island, with the pieces earned on it since it started.
- **Closing:**
  - It closes by itself about 3s after the last piece lands, or on Continue or Escape.
  - With reduced motion it shows the end state and waits for Continue, as the celebration does.
- **No double play:** once the moment has played, the Summary card treats those pieces as seen, so its own drop-in does not repeat them.
- **Order with the other overlays:** the moment never plays over the celebration or the walkthrough; it waits until they close. The long-session question waits for it, as it does for the others.

## Left to the builder

Exact timings, the drop distance and the layout inside the frame, matched to the celebration's look. Where the "pieces at session start" figure comes from (the saved journey before the reply, or the reply's session), as long as it is right when the timer crossed an island.
