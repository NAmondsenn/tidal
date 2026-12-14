# Tidal Timer Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 4-hour cap on counted timer time with a checked point moved by activity and by answering "Still studying?".

**Architecture:** The server keeps the checked point on the running timer, moves it on activity and on a new `confirm` action, and saves `countedMax` on each stopped session; `server/journey.mjs` counts with it. The page shows the counted limit live and asks again each interval.

**Tech Stack:** as Parts 1 to 3.

**Spec:** `docs/superpowers/specs/2026-12-14-tidal-timer-checks-design.md` (binding), and §5.2 of `docs/superpowers/specs/2026-12-10-tidal-rebuild-design.md`.

## Global Constraints
- All of Part 3's Global Constraints (`docs/superpowers/plans/2026-12-14-tidal-rebuild-part3-islands.md`), including the machine rules and Notes and GetFlashed `/internal/*` replies unchanged in shape (they may gain no keys).
- Nothing stops a timer on its own.
- History already counted keeps counting as it does today (imported in full; post-switch sessions without `countedMax` capped at 240 minutes).

## Review Focus
1. A timer used in Notes for 6 hours with steady typing: all 6 hours count, and the question never appears.
2. A forgotten Tidal timer left 9 hours with a 3-hour interval and never answered: 3 hours count. Answered "Keep going" at hour 9: the checked point moves to 9 hours, so all 9 count (by design: the person says they were studying). Test both.
3. A timer paused (by hand or idle) doesn't creep past its limit, and resume keeps the checked point.
4. Server and page agree on the counted figure while a timer runs (an agreement test).
5. Old sessions count exactly as before the change.

---

### Task 1: The server

**Files:** Modify `server/study.mjs` (timer fields, `confirm` action, noteActivity, stop, settings steps and normalising), `server/journey.mjs` (counting), `server/server.mjs` (route accepts `confirm`), `README.md`; tests in `test/study.test.mjs`, `test/sessions.test.mjs`, `test/journey.test.mjs`.

**Interfaces:**
- Timer gains `checkedMs` (counted elapsed confirmed, 0 at start; kept through pause and resume). `publicState`'s timer adds `checkedMs` and `checkEveryMs` (the interval in ms); `/internal/*` replies unchanged.
- `timerAction(s, 'confirm', …)`: when active, `checkedMs = elapsedMs(t, now)`; otherwise nothing. The `/api/timer` route accepts it; Notes and GetFlashed's timer routes don't need it.
- `noteActivity(s, now)`: when active, also sets `checkedMs = elapsedMs(t, now)` (after any idle wake). It must report a change so the state is saved when checkedMs moves (keep saves cheap: only save when it moved by at least a minute, or when it woke the timer).
- Stop: the session gains `countedMax = Math.round(min(elapsed, checkedMs + interval) / 1000)`.
- `longSessionHours` steps become `[1, 2, 3, 4]`, default 3; `normaliseState` maps saved 0 to 3 and 6 to 4; PATCH refuses others with the existing message.
- `journey.mjs` `countedOf`: a timer session counts min(duration, countedMax, originalDuration) when it has `countedMax`; without it, the current rules (full before the journey start, 240-minute cap after).

- [ ] Steps: failing tests for each rule in the design (activity moves the checked point; confirm; pause/resume keep it; stop saves countedMax; a 9-hour forgotten timer with interval 3 saves countedMax 3 h; journey counts countedMax and leaves old sessions as they were; settings steps and normalising; /internal replies' keys unchanged); implement; touched files then `npm run test:server` once; commit "Count timer time up to the last sign of study instead of a 4-hour cap".

### Task 2: The page

**Files:** Modify `src/lib/types.ts`, `src/lib/journey.ts` (live counted figure), `src/components/LongSessionCheck.tsx`, `src/components/TimerCard.tsx`, `src/pages/Settings.tsx`, `src/lib/store.ts` if a confirm helper belongs there; tests beside them.

**Interfaces:**
- `Timer.checkedMs`, `Timer.checkEveryMs`. `liveJourney` adds min(live elapsed, checkedMs + checkEveryMs) for a running timer (no 240-minute cap for live time any more); `timerCountsNow` true while live elapsed ≤ checkedMs + checkEveryMs. Agreement test with the server's counting for a running timer.
- "Still studying?" opens whenever live elapsed passes checkedMs + checkEveryMs and isn't answered for this checked point (remember the answered point, not once per run); "Keep going" sends `POST /api/timer {action:'confirm'}`; Escape and the scrim only close it (no confirm), and it reopens when the next interval passes or the page reloads; "Stop now" and "Stop and fix the length" as now. Copy: "This timer has been running for <fmtShort>. Time after <fmtShort of checked point + interval> counts towards your islands once you say you're still studying."
- TimerCard note while not counting: "Not counting: are you still studying?" with an "I'm still studying" button that sends the same confirm.
- Settings: Check long sessions steps 1 h, 2 h, 3 h, 4 h (no Off); footer: "When a timer has run this long with no typing, clicking or scrolling in Tidal, Notes or GetFlashed, Tidal asks whether you're still studying. Until you answer, the time after that doesn't count towards your islands."
- The toast after an unanswered long stop stays.

- [ ] Steps: failing tests (live counted stops at the limit and resumes after a confirm; the question reopens after another interval; Escape closes without confirming; the timer card button confirms; the note; the settings steps; the agreement test); implement; full `npm test` once and `npm run build`; commit "Ask again each interval and show when timer time stops counting".

## After the tasks (controller)
Push `rebuild` and fast-forward `main`; deploy to live only on his word (bench `deploy.sh tidal`).
