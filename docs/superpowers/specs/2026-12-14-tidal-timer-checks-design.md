# Tidal: timer checks instead of the 4-hour cap (short design)

He asked (14 Dec) for the "Still studying?" check to replace the 4-hour cap, and left the design to Claude. Every rule below is **Claude's call** unless marked otherwise.

## Why
The cap stops a forgotten timer from building islands, but it also cuts real long sessions at 4 hours and lets a forgotten timer count 4 hours. A check that follows what the person actually does is fairer both ways. Islands are personal (no leaderboard), so the checks aim at forgotten timers, not determined cheats; hand-added time already doesn't count for ordinary accounts.

## The rule
- Every running timer has a **checked point**: how much of its time has been confirmed. It starts at 0.
- Time counts towards islands up to **checked point + the check interval** (the "Check long sessions" setting). Stats always shows the whole length.
- The checked point moves up to "now" whenever the person shows they are there:
  - any activity ping while the timer is running and its time is still counting (typing, clicking or scrolling in Tidal, Notes or GetFlashed: the same pings that already wake an idle pause); once past the limit, activity no longer moves it, so touching a page to stop a forgotten timer doesn't count the forgotten hours;
  - answering "Keep going" on "Still studying?", or "I'm still studying" on the timer card. Closing the question (Escape, or tapping outside) doesn't confirm, so a forgotten timer isn't counted by brushing it away.
- When a timer passes checked point + interval, Tidal asks "Still studying?" (as now, but it asks again each time the interval passes, not once per run). Unanswered, the time after that point doesn't count towards islands; the timer keeps running and nothing stops on its own (unchanged).
- On stop, the session is saved with `countedMax` (seconds): the counted length at that moment. Islands count a timer session as min(duration, countedMax, originalDuration), with countedMax absent meaning: imported history counts in full; sessions saved after the switch-over and before this change keep the old 4-hour cap.
- The interval setting becomes 1, 2, 3 or 4 hours (no Off, since it now guards island time); saved values 0 become 3 and 6 become 4.
- The timer card's note, while the time isn't counting: "Not counting: are you still studying?", with an "I'm still studying" button that confirms.
- "Stop and fix the length" and the toast after an unanswered long stop stay.

## Approaches considered
1. **Checked point moved by activity and answers (picked).** Server-enforced, reuses the activity pings and the existing question, and a person studying on screen is never interrupted.
2. Question only, no activity: simpler, but someone reading in Notes for hours would be interrupted for nothing.
3. Keep a cap but raise it (say 8 hours): no work, but a forgotten timer still builds 8 hours.

## Left to the builder
Field names, where the confirm action lives (POST /api/timer {action:'confirm'}), and how the page shows the counted limit live.
