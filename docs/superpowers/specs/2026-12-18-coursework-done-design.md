# Coursework done

18 Dec 2026. Short design, approved by him ("yes go for it").

## Why

He hands coursework in before its deadline and wants to tick it off, so the countdowns stop nagging, in every study app.

## What he agreed

- A tick on each piece of coursework, in Tidal and in GetFlashed; ticking in either reaches the other. It can be unticked.
- A ticked piece stays on the coursework list, greyed with a tick, and leaves the "next deadlines" lists and countdowns.
- Exams get no tick.
- Blank (not live, built in another chat): a note to that chat so done coursework never shows there.
- A preview first; nothing live without his OK.

## Approaches

- **A field on the entry (picked, my call).** Each exam entry gets `doneAt` (a time, or null). It rides the existing
  GetFlashed sync, where the newest change wins, like any other edit. One new field, no new routes or tables.
- A separate list of done ids, synced on its own. More to keep in step for no gain.
- Treating done as deleted. Loses the tick and the undo he asked for.

## The design

1. **Tidal data.** `doneAt: number | null` on each exam entry; old entries read as null. Setting it is an ordinary edit
   (`PATCH /exams/:id` with `done: true | false`; the server stamps the time), so `updatedAt` moves and the sync carries it.
   Only coursework can be done: setting `done` on an exam is refused, and changing a done coursework into an exam clears it.
2. **The sync with GetFlashed.** `doneAt` is in what Tidal sends and what it takes. An item from a GetFlashed that does not
   send the field yet keeps Tidal's value, so the two can be deployed in either order without losing a tick.
3. **Tidal page.** Exams page: each coursework row gets a round tick button beside it (exams keep their dot). A done row is
   greyed, ticked, and says "Done" where the countdown was; it stays in date order among the upcoming ones and moves to the
   past ones when its date passes, as now. The entry's sheet has the same toggle. Summary's next-five card leaves done
   coursework out. The island figures are unchanged (no reward for done, his pick).
4. **GetFlashed.** Its exams table gets `done_at`; its list shows the same tick and greyed row; done coursework leaves its
   "next" countdowns and gets no day-before reminder or calendar alarm. Its sync sends and takes `doneAt`.
5. **Blank.** A note to the Blank chat: Tidal's feed carries `doneAt`; skip done coursework in its pointers.

## Non-goals and anti-goals

- No change to exams, the islands, study time or the timer.
- Anti-goal: a tick that comes undone by a sync, or that shows in one app and not the other after a round.

## Left to the builder

Exact look of the tick, wording beyond "Done", where the toggle sits in the sheets, GetFlashed's migration number.
