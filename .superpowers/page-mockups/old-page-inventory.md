# Tidal front end: feature inventory (index.html, 2,406 lines)

Source: `/home/nathaniel/work/tidal-rebuild/index.html`. Single file: CSS lines 9-515, JS 519-2404. Line refs are `Lnnn`. Plain JS, hand-rolled DOM builder `h()` (L1043), whole-app re-render on every state change (`render()` L2283) plus targeted in-place patching for the live timer (`updateLive` L2321). Curly apostrophes and quotes in copy are real typographic characters (’ “ ”), kept below. The en dash in week ranges is real (–). "−" in steppers is U+2212.

## 0. Architecture facts that affect a rewrite

- Phases (`state.phase`, L550): `loading` | `ready` | `login` | `waiting` | `offline`. `loading` renders an empty `#app` (no spinner, L2287-2293).
- Views (`state.view`): `summary` (default) | `stats` | `archipelago` | `exams` | `settings`. View is not in the URL; no router. Unknown view falls back to summary (L2299). Switching view scrolls to top and plays a 0.4s `viewIn` fade-up; re-render in the same view keeps scroll (L2306).
- One modal at a time (`state.modal`): types `week`, `subject`, `exam`, `session`, `alert`. `alert` may carry `back` (a modal object) so Cancel returns to the sheet it came from.
- Server holds all state. Every mutation (`mutate`, L999) sends a request, the reply is the WHOLE new state, applied via `applyServerState`, then re-render. Returns ok boolean.
- Data held client side: `subjects` (non-deleted), `allSubjects` (incl. soft-deleted, `deletedAt` set), `exams`, `sessions`, `settings`, `timer`, `rev`.
- Dates: everything uses the BROWSER local time zone (Date local getters/setters). No explicit time zone anywhere. Timestamps are epoch ms.
- Fonts/locales: long names via `en-US` (weekday/month names), session-delete message date via `en-GB`, times/exam "when" via browser default locale `[]`.

## 1. Views and exact copy

### 1.0 Global shell (ready phase)

- Header (L2200, CSS L115): sticky, 56px. Left: brand button (brand icon + "Tidal") -> goes to summary. Centre: segmented control of the 5 views (labels below), hidden at <=640px. Right: live pill, only while timer active.
- Live pill (L2206): dot + `mm:ss` / `h:mm:ss` (id `live-time`); `title` = "Paused" or "Studying"; class `paused` when paused (grey, dot stops pulsing); click -> summary.
- Tab bar (L2214): bottom nav, shown only <=640px. Each tab: icon + label, `aria-label` = full label, `on` = active.
- Document title (L2311): `Tidal`; while timer active: `mm:ss · Tidal`, or `Paused · Tidal` when paused.
- Toast (L1033): `div.toast role=status`, fixed bottom centre (lifted to 90px on mobile), replaces any previous, auto-removes after 4000 ms.

| View id | Header label | Tab label | Tab icon |
|---|---|---|---|
| summary | Summary | Summary | rings |
| stats | Stats | Stats | stats |
| archipelago | Archipelago | Archipelago | island |
| exams | Exams / Coursework | Exams | calendar |
| settings | Settings | Settings | gear |

(VIEWS, L527-533. Order is exactly this.)

### 1.1 Summary (L1170)

Page head: eyebrow = today long (`en-US` "Sunday, December 13"), title "Summary".

Three stat cards (`.stats`, 3 columns; on mobile first spans full row):

| Card | Icon / colour | Value | Plural |
|---|---|---|---|
| Total Studied | clock / blue | `durParts(total sessions + live)` e.g. "12 h 30 m" with small units; id `stat-total` live-patched | n/a |
| Streak | flame / orange | N + "day"/"days" | `plural` (1 -> day) |
| Weeks Active | calendar / indigo | N + "week"/"weeks" | `plural` |

Grid below (areas: island, timer, goal over exams, subjects; one column <=880px):

1. Island card (L1210). Canvas 640x360 (aspect 16/9), island drawn for this week's stage. Eyebrow "This Week"; title = week range (see 4.8); 7 day dots (mini ring + letter M T W T F S S; today in blue, future days at 45% opacity; tooltip `Monday: 1h 20m` via `title`); today's mini ring id `today-mini` is live-patched. Foot: metric "`n/7`" label "Goals met" (id `week-met`), metric `fmtShort(week total)` label "Studied" (id `week-total`), link button "Weekly Review" + chevron -> opens `week` modal for this week.
2. Timer card (L1243). Label "Timer" (stopwatch icon, blue). Aside text (right of label), only when active: if `timer.idle` -> "Paused · no activity"; else `Paused` or `Studying`, plus ` · in Notes` / ` · in GetFlashed` when `timer.source` is `notes` / `flashcards` (SOURCE_LABELS L1545; other sources add nothing). Big digits `mm:ss` or `h:mm:ss` (id `timer-digits`, grey when paused). Subject chips (coloured dot + name; selected = tinted with ring; all disabled while timer active, non-selected dimmed). If no subjects: "Add a subject in Settings to start tracking." Two round buttons: not active: left "End" (disabled), right "Start" (disabled if no selected subject); active: left "End" (red) stops; right "Pause" (orange) or "Resume" (blue when paused). Hint: "Press " + `<kbd>Space</kbd>` + (" to start" | " to resume" | " to pause"). Under hint, "Add session" link (plus icon) (see addSessionButton).
3. Daily Goal card (L1288). Ring 112px (gradient blue-2 -> blue, r=46, stroke 14, round caps, hidden at 0%), centre text `NN%` (id `ring-pct`, can exceed 100, rounded, ring caps at full). Label "Daily Goal" (target icon, blue). Value `fmtShort(today)` + small ` / fmtShort(goal)` (id `ring-value`). Status: "Goal reached" (blue, bold) when today >= goal, else "`fmtShort(goal - today)` to go" (id `ring-status`).
4. Exams / Coursework card (L1377). Label "Exams / Coursework" (calendar icon, red). Up to 5 upcoming entries, each a button (opens exam sheet): subject-colour dot (`#8e8e93` if no subject), name, small detail line (see 4.10), right-aligned countdown (red when `soon`; `data-exam` attribute refreshed every 30 s). Empty: "Nothing coming up." Footer link "All" + chevron -> exams view.
5. Subjects card (L1321). NOT rendered at all if there are no active subjects (grid gets `no-subjects`). Label "Subjects" (books icon, purple) with aside "This week". Rows per active subject in settings order: dot, name, time (`fmtShort` or "—" when zero), proportional bar (relative to max of week, min divisor 1s). If no subject has time this week: "No study time logged yet this week."

### 1.2 Exams / Coursework (L1396)

Layout class `.settings` (680px column). Title "Exams / Coursework" (no eyebrow). Sub-line only when there are zero entries at all: "Add your exams and coursework deadlines. They’re shared with GetFlashed."

- Section head "Upcoming" only if any upcoming entries. Group of rows (dot, name, detail line, countdown, chevron; click -> edit), then final action row: plus icon + "Add Entry…" -> new-entry sheet.
- If any past entries: separate group with toggle row `Show N past entries` / `Hide N past entries` (singular "entry" when N=1; `aria-expanded`); when shown, past rows follow at 60% opacity (countdown "Past").
- Entry classification: upcoming if `examEnd > now`, else past. `examEnd = at + (kind==='coursework' ? 0 : (durationMin ?? 120)*60000)`. Upcoming sorted by `at` ascending, past by `at` descending. `showPastExams` is memory-only (not persisted).

### 1.3 Archipelago (L1855)

Eyebrow `N Island` / `N Islands` (only when data exists; N = number of week starts), title "Archipelago", sub "Every week you study grows a new island. Hit your goal on more days to help it flourish."

- Empty (no sessions and timer not active): wave icon, h2 "No Islands Yet", p "Start a study session and your first island will rise from the sea.", button "Start Studying" -> summary.
- Otherwise grid of album buttons (auto-fill min 230px, 2 columns on mobile), newest week first: canvas 320x180 island, badge "This Week" on the current week, title = week range, sub "`m` of 7 goals met · `fmtShort(week total)`". Click -> week modal.

### 1.4 Stats (L1716)

Eyebrow "All Time", title "Stats".

Highlights (4 cards; 2x2 below 880px):

| Card | Icon / colour | Value |
|---|---|---|
| Total Time | clock / blue | `durParts(total + live)` |
| Days Studied | calendar / green | count of day keys with total > 0 (incl. live today) + "day(s)" |
| Best Streak | flame / orange | longest run of consecutive goal-met days (+ "day(s)") |
| Longest Session | stopwatch / indigo | `durParts(max(0, live, every session.duration))` |

Then two columns (`stats-grid`, 1.2fr / 1fr; stacked <=880px):

- Calendar card (L1740). Header: month title (`en-US` "December 2026", 20px bold), "Today" text button (only when viewing another month; resets month and day selection), prev/next circular chevron buttons (aria "Previous month" / "Next month"; prev disabled when month <= month of first session ever (or now if none), next disabled when month >= this month). Sub line: `N day(s) studied · fmtShort(month total) · avg fmtShort(avg) a day`, or "No study logged this month". Weekday header M T W T F S S (Monday first). Day cells (round buttons): classes `met` (>= goal, solid green, white text), `studied` (>0, tinted green), `today` (blue bold when not studied/met), `future` (disabled, faint), `selected` (ring). `aria-label` = "December 13: 1h 20m" or "...: no study" (`en-US` month long + day); `title` = time if any. Legend: "None", "Studied", "Goal met" with dots. Leading blank cells = `(firstOfMonth.getDay()+6)%7`.
  - Day detail (under legend, always present): selected day is `statsDay`, or today when viewing the current month and nothing chosen. If a day is selected: head = long date (`en-US` "Sunday, December 13") + right-aligned total `fmtShort`; if total>0 per-subject rows (dot, name, time; no bars; sorted by time desc; deleted subjects show "Deleted subject"), else "Nothing logged this day."; then session list (4.9, only if sessions exist); then "Add session" link scoped to that day. If no day selected (other month, nothing clicked): "Pick a day to see what you studied." (no add-session link).
  - Choosing a month change clears `statsDay`.
- Subjects card (All time) (L1804): label "Subjects" (books, purple), aside "All time". Rows with bars and a small share percentage after the time: `Math.round(t/total*100)%` (total = all time incl. live). Includes soft-deleted subjects under their own name and colour (`getSubject` searches `allSubjects`); "Deleted subject" / `#8e8e93` only for ids unknown to `allSubjects`. Sorted by time desc; only subjects with time > 0 are listed. Empty: "No study time logged yet."
- By Weekday card (L1815): label "By Weekday" (chart icon, blue), aside `Most on Mondays` style (`WEEKDAY_NAMES[top] + 's'`, only if any time). 7 bars (height relative to max, blue, 120px tall chart), tooltip "Monday: 3h 10m", letters M T W T F S S with top weekday highlighted. Totals sum all days, Monday-first.
- "All Weeks (N)" section (L1829): one row per week from current week back to week of first session (continuous, including empty weeks): title = week range, sub `This week · ` (current only) + `m of 7 goals met`, 7-square strip (grey/none, green tint = studied, green = goal met), right-aligned `fmtShort(total)`, chevron; click -> week modal. Section footer: "Tap a week to see its day-by-day breakdown."

### 1.5 Settings (L1908)

Title "Settings". Sections in order (all ranges in section 5):

| Section head | Row(s) | Footer copy |
|---|---|---|
| Daily Goal | Target icon (red) "Study goal", detail `fmtGoal`, stepper (aria "Decrease goal" / "Increase goal") | "Meet your goal on more days each week to grow a bigger island." |
| Auto-Pause | Pause icon (orange) "Pause when idle", detail `after N min` or `Off`, stepper (aria "Pause sooner" / "Pause later") | "A session started in Notes or GetFlashed pauses when there’s been no typing, clicking or scrolling in Notes, GetFlashed or Tidal for this long. The idle time isn’t counted, and it carries on by itself when you’re back. Sessions you start here never pause on their own, so you can study away from the screen." |
| Study Question | Pause icon (blue) "Ask if I’m studying" + On/Off segmented; if On: Pause icon (blue) "Ask after", detail `N min`, stepper (aria "Ask sooner" / "Ask later") | "When the timer is off but you’ve been working steadily in Notes or GetFlashed for this long, a small question offers to start it. Saying Not now stops it asking for 30 minutes." |
| Appearance | Appearance icon (indigo) "Theme" + segmented Light / Dark / Automatic | none |
| Subjects | One button row per active subject: coloured circle avatar with first letter uppercased, name, detail `fmtShort(total all-time)` or "No sessions", chevron -> edit subject sheet. Last row: plus icon + "Add Subject…" -> new subject sheet. (No empty-state copy.) | "Tap a subject to rename it, change its color, or delete it." |
| Data | Destructive centred row "Clear All Session Data" -> alert | "Your subjects and settings are kept." |
| Account | Action row "Sign Out" | "Subjects stay in sync with your Notes notebooks and GetFlashed decks." |

Note: "color" is US spelling in the UI copy ("change its color"); keep as is unless told otherwise.

### 1.6 Sign-in (L2223, phase `login`)

Full-height centred card: brand icon (76px), h1 "Tidal", muted "Sign in to see your study time.", username field (placeholder "Username", autocomplete `username`, no autocapitalise, no spellcheck, required), password field (placeholder "Password", autocomplete `current-password`, required) with in-field text toggle "Show"/"Hide" (aria-label "Show password"/"Hide password", `aria-pressed`, refocuses input), error line (`role=alert`, min-height reserved), full-width filled button "Sign In" (submit). On submit: disable button, clear error; `POST /login {username, password}`; success -> `boot()`; failure -> error text = `err.message` (server `error`, default "Something went wrong.") or, if network `TypeError`, "Can’t reach Tidal right now."; re-enable button, clear password, refocus password. Username field autofocuses after 50 ms. No registration UI here (pending accounts handled by `waiting`).

### 1.7 Waiting for approval (L2272, phase `waiting`)

Set when boot's `GET /state` fails with `data.status === 'pending'` (as `accountStatus` on the error). Clock icon, h2 "Waiting for Approval", p "Your account has to be approved before you can use Tidal. Check again in a little while.", button "Check Again" (phase -> loading, render, boot).

### 1.8 Offline (L2261, phase `offline`)

Any other boot failure (network error, non-401, non-pending). Wave icon, h2 "Can’t Reach Tidal", p "Check your connection, then try again.", button "Try Again" (same behaviour as Check Again). Offline is only reachable at boot; later network failures show the toast instead.

### 1.9 Empty/edge-state summary

| Place | Copy |
|---|---|
| Timer, no subjects | "Add a subject in Settings to start tracking." |
| Subjects (week), no time | "No study time logged yet this week." |
| Subjects (all time), none | "No study time logged yet." |
| Exams card empty | "Nothing coming up." |
| Day detail, no day | "Pick a day to see what you studied." |
| Day detail, zero | "Nothing logged this day." |
| Calendar sub, none | "No study logged this month" |
| Week sheet subjects | "No sessions this week." |
| Archipelago empty | "No Islands Yet" / "Start a study session and your first island will rise from the sea." / "Start Studying" |
| Exams view, no entries | "Add your exams and coursework deadlines. They’re shared with GetFlashed." |
| Deleted subject label | "Deleted subject" (sessions, week sheet, stats) |
| Settings subject, none logged | "No sessions" |

## 2. Modals

Container (`viewModal` L2030): fixed scrim (22% black, 45% dark) over `#app`. Alerts are centred; sheets are centred cards (max 560px, `.sm` 440px) that become bottom sheets <=640px (slide up, 92vh max, safe-area padding). `mousedown` on the scrim itself closes (alert too, via `closeModal`, ignoring `back`). Escape closes any modal (L2368). Body scroll locked while a scrim exists (`body:has(.scrim)`). Sheet nav bar: left action, centred title, right action.

### 2.1 Week sheet (`type:'week', weekStart`) (L2049)

Read-only. Title `Week of <week range>`, right button "Done" (no left). Body:
- 3 cards: "Total time" (`fmtShort`), "Daily average" (total / `max(1, elapsedDays)`; elapsedDays = days with `ts <= now` for the current week, else 7), "Goals met" (`n/7`).
- Card "Daily Study" (chart icon): 7 stacked bars (segments per subject in settings order then deleted subjects, flex by seconds, colour per subject, `#8e8e93` unknown), bar height = `total / scale`, `scale = max(goal*1.2, max day total)`; dashed horizontal goal line at `goal/scale` labelled `Goal <fmtShort(goal)>`; tooltips "Monday: 1h 5m". Day letters below, today letter bold blue.
- Section "Subjects": rows (dot, name, `fmtShort`) for subjects with time that week (deleted shown "Deleted subject"), else row "No sessions this week."
- Live-updates: the modal DOM is rebuilt only by `render()`; it is re-rendered on poll changes (allowed for `week` modal only) but not on the per-second tick.
- Opened from: Summary "Weekly Review", Archipelago album, Stats "All Weeks" row.

### 2.2 Subject sheet (`type:'subject', subjectId?`) (L2126)

Small sheet. Title "New Subject" / "Edit Subject". Left "Cancel", right "Add" (new) / "Done" (edit). Right button disabled while the name is blank, and while submitting.
- Large circle avatar: first letter uppercased of the trimmed name, in the chosen colour; with empty name shows the books icon.
- Name field: placeholder "Subject Name", `maxlength 40`, no autocomplete, centred text. Enter submits. New: autofocus after 60 ms. Edit: prefilled.
- Colour swatches: 12 circles in 6 columns (SUBJECT_COLORS L521), selected has a ring, `aria-label` "Color #hex". New subject default = first colour in the list not used by any active subject, else the first colour.
- Edit only: destructive row "Delete Subject" -> alert (2.5).
- Submit: new `POST /subjects {name, color}`; edit `PATCH /subjects/:id {name, color}`. On success: new subjects also select the last subject in the list if the timer is not active (`state.selectedSubjectId`); modal closes. On failure the button re-enables and a toast shows the message (and `mutate` re-renders, rebuilding the sheet from server data: typed edits are not preserved here, unlike exam/session sheets).
- Opened from: Settings (row / "Add Subject…"), and "Add session" with no subjects (opens the NEW subject sheet).

### 2.3 Exam / coursework sheet (`type:'exam', examId|null`) (L1435)

Title "Edit Entry" (when `examId` set) / "New Entry". Left "Cancel", right "Done" (edit) / "Add" (new). If the entry has been deleted elsewhere meanwhile the sheet closes itself.
- Draft kept on the modal object (`m.draft`) so a refused save or re-render loses nothing.
- Kind segmented (centred, not small): "Exam" | "Coursework" (default Exam; keeps existing kind).
- Fields (rows in one group, label left, input right):

| Label | Control | Attributes / default | Shown for |
|---|---|---|---|
| Name | text | placeholder "Name", maxlength 200, autocomplete off, Enter submits | both |
| Subject | select | "None" (empty value) + each active subject; existing entry whose subject is deleted shows None | both |
| `Date & time` (exam) / `Due` (coursework) | datetime-local | default tomorrow 09:00 local for new; existing `at` otherwise | both |
| Length (minutes) | number | min 0, max 1440, placeholder "Optional", blank allowed | exam only |
| Location | text | maxlength 200, placeholder "Optional" | exam only |
| Notes | textarea (stacked label above) | maxlength 2000, placeholder "Optional" | both |

- Validation (silent, no toast): empty trimmed name -> focus name; unparsable date -> focus date; double submit ignored while the button is disabled. Name autofocus after 60 ms for new entries only if nothing else focused.
- Body: `{ kind, name, at: epoch ms, subjectId: activeSubjectId|null, location: coursework ? '' : trimmed, durationMin: coursework || blank ? null : Number, notes: trimmed }`. New `POST /exams`; edit `PATCH /exams/:id`. Failure: button re-enabled, toast. Success: close.
- Edit only: destructive row "Delete Entry" -> alert `Delete “<name>”?` (2.5) with `back` = this sheet (draft retained).

### 2.4 Add session sheet (`type:'session', day?`) (L1585)

For revision that was not timed. Title "Add Session", left "Cancel", right "Add".
- Fields: Subject (select of active subjects, default = currently selected subject or ''), Date (`type=date`, `max` = today), Start time (`type=time`), Length (two number inputs "h" and "min": hours min 0 max 24, aria "Hours"; minutes min 0 max 59, aria "Minutes"). Enter in start/hours/mins submits.
- Defaults: day = `m.day` (a `YYYY-MM-DD` key) or today. Other day: start 09:00, length 60 min. Today: start = (now - 60 min) rounded down to 5 min, never before midnight; length = `max(1, min(60, minutes since start))`. Draft kept on the modal.
- Validation (toast + focus field): not an active subject -> "Pick a subject."; no date -> "Pick a date."; no start -> "Pick a start time."; invalid date/time -> "That date or time isn’t valid."; total minutes not an integer, < 1 or > 1440 -> "Give it a length of at least a minute and at most 24 hours."
- Call: `POST /sessions {subjectId, startTime: local epoch ms, durationMins}` -> reply is the whole state; close on success; re-enable and toast on failure.
- Opened from: Summary timer card "Add session" (no day), Stats day detail "Add session" (day = selected). With zero active subjects the button opens the new-subject sheet instead.

### 2.5 Alert (`type:'alert'`) (L2186)

270px iOS-style box: title, optional message, two buttons: "Cancel" (blue; returns to `m.back` modal if set, else closes) and a destructive confirm with `m.action` text (red, bold). Confirm runs `m.onConfirm()` (fire-and-forget async mutation) then closes immediately (does not wait for the reply).

| Trigger | Title | Message | Confirm | Call |
|---|---|---|---|---|
| Delete exam (L1532) | `Delete “<name>”?` | "It’s removed from GetFlashed too." | Delete | `DELETE /exams/:id`; Cancel -> back to exam sheet |
| Delete session (L1571) | "Delete this session?" | `<subject or Deleted subject>, <fmtShort> on <d MMM en-GB, e.g. 13 Dec>. It comes out of your totals.` | Delete | `DELETE /sessions/:id` |
| Delete subject (L2109) | `Delete “<name>”?` | "It’s removed from Notes and GetFlashed too. Its notes go to the Trash in Notes, and a flashcard deck that still has cards is kept. Past sessions stay in your stats." | Delete | `DELETE /subjects/:id`; Cancel -> back to subject sheet (fresh, by id) |
| Clear all sessions (L2007) | "Clear All Sessions?" | "Every recorded study session will be permanently removed. This can’t be undone." | Clear | `DELETE /sessions` body `{confirm:'clear'}` |

## 3. Server calls

All via `apiCall(method, path, body)` (L959): `fetch('/api'+path)`, `credentials:'same-origin'`; non-GET sends JSON (`{}` if no body); reply parsed as JSON (`{}` on parse failure). `401` on any path except `/login` throws `SignedOut` -> phase `login`, modal closed. Non-OK throws `Error(data.error || 'Something went wrong.')` carrying `accountStatus = data.status`. Network failure = `TypeError`.

| Method + path | Body | Used for / reply use |
|---|---|---|
| GET `/state` | none | Boot (L1025). Full state. `status:'pending'` error -> waiting; 401 -> login; else offline. |
| GET `/state?rev=<rev>` | none | Poll (L1015). Reply `{unchanged:true}` (nothing to apply) or full state with new `rev`. |
| POST `/login` | `{username, password}` | Sign in; then `boot()`. |
| POST `/logout` | `{}` | Sign out; errors ignored; phase -> login (L2120). |
| POST `/timer` | `{action:'start', subjectId}` | Start. Reply = full state. Space/Start button. |
| POST `/timer` | `{action:'pause'}` / `{action:'resume'}` / `{action:'stop'}` | Pause, resume, stop (End). Stop first copies the running subject into `selectedSubjectId` locally. |
| POST `/timer` | `{action:'activity'}` | Activity ping (below). Reply full state, applied silently. |
| POST `/sessions` | `{subjectId, startTime, durationMins}` | Add a manual session. |
| DELETE `/sessions/:id` | none (`{}`) | Delete a hand-added session. |
| DELETE `/sessions` | `{confirm:'clear'}` | Clear all sessions. |
| POST `/subjects` | `{name, color}` | New subject. |
| PATCH `/subjects/:id` | `{name, color}` | Edit subject. |
| DELETE `/subjects/:id` | none | Delete subject (server soft-deletes: `deletedAt`). |
| POST `/exams` | `{kind, name, at, subjectId, location, durationMin, notes}` | New entry. |
| PATCH `/exams/:id` | same shape | Edit entry. |
| DELETE `/exams/:id` | none | Delete entry. |
| PATCH `/settings` | one or more of `dailyGoalMins`, `autoPauseMins`, `promptEnabled`, `promptAfterMins`, `appearance` (one key per call) | Settings. |

### 3.1 State reply shape (as consumed, L972)

`{ unchanged?, rev, subjects[], exams[]?, sessions[], settings{}, timer{} }`
- subject: `{id, name, color, deletedAt?}`
- exam: `{id, kind:'exam'|'coursework', name, at (ms), subjectId|null, location, durationMin|null, notes}`
- session: `{id, subjectId, startTime, endTime, duration (seconds), source ('manual' | 'notes' | 'flashcards' | other/undefined = Tidal), detail?}`; client adds `date` key (see 4.1)
- settings merged over `DEFAULT_SETTINGS` (L534)
- timer: `{active, paused, subjectId, elapsedMs, idle?, source?}`

### 3.2 Live updates and polling (L2318-2403)

- On every applied state: `timerSyncedAt = Date.now()`; elapsed = `timer.elapsedMs + (paused ? 0 : now - timerSyncedAt)` (`getTimerElapsed`, L934). Client clock counts on locally between replies.
- `refresh()` (L1012): runs on `setInterval(…, 5000)`, on window `focus`, and on `visibilitychange`. Does nothing unless phase is `ready` and the tab is visible. Calls `GET /state?rev=<state.rev>`; applies if changed; re-renders only if no modal is open or the open modal is `week` (so typing in forms is never clobbered; form modals see new data when they next open). A 401 here signs the user out (phase login, re-render); other errors (including network) are swallowed silently.
- `tick()` (L2356): `requestAnimationFrame` loop; if timer active and not paused, once per elapsed whole second calls `updateLive()`. `updateLive` patches by element id: `timer-digits`, `live-time`, document title, ring stroke (`ring-fill`), `today-mini`, `ring-pct`, `ring-value`, `ring-status` (+ `met` class), `stat-total`, `week-total`, `week-met`. It does not touch the Stats/Archipelago views, the week modal, or the Subjects card (those refresh only on render). No ticking when paused.
- `updateExamCounts()` every 30 000 ms: re-evaluates every `[data-exam]` element's countdown text and `soon` class.
- Activity pings (`onActivity`, L2390): events `keydown, pointerdown, pointermove, wheel, touchstart, scroll` (document, capture, passive). Sends `POST /timer {action:'activity'}` at most once per 30 s, only when phase ready, timer active and (not paused, or paused due to idle). Purpose: a session started in Notes or GetFlashed must not auto-pause while the user is in Tidal, and an idle-paused one resumes. Reply applied; re-renders only if the timer was idle and no modal (or week modal) is open. Errors swallowed.
- Auto-pause, "Studying?" prompt and snooze are SERVER/other-app behaviours: this page only (a) shows `idle` as "Paused · no activity", (b) sends activity pings, and (c) sets `autoPauseMins`, `promptEnabled`, `promptAfterMins`. The prompt UI ("Studying?", "Not now", 30-minute snooze) does not exist in this file; the only trace is the Study Question footer copy. Sessions started in Tidal never auto-pause (per the footer copy).

## 4. Derived numbers and date rules

### 4.1 Day keys, weeks, time zone

- `dateKey(ts)` = local `YYYY-MM-DD` (L802). `todayKey()` = key of now. `parseKey(dk)` = local midnight ms (L1660).
- `addDays(ts, n)` uses `setDate`, so DST-safe wall-clock days (L788). Never adds 86 400 000 except in the island seed and the exam day count (see below).
- Week starts MONDAY local midnight (`getWeekStart`, L794: Sunday -> previous Monday). A week = 7 local days from there.
- Session day: `session.date = dateKey(source === 'manual' ? startTime : endTime)` (L979). Manual sessions belong to the day they were entered for even if running past midnight; timed ones to the day they finished.
- Week membership of a session uses `startTime` in `[weekStart, weekStart + 7 days)` (`getWeekSessions`, L854), NOT `date`. (Edge case: a timed session crossing Sunday midnight counts in one week by start and in another day-key by end; replicate or consciously change.)
- `isCurrentWeek(ws)` = `ws === getWeekStart()`.
- `getAllWeekStarts()` = set of the current week plus each session's week start, newest first (used for island count, Archipelago, "Weeks Active"). Gaps are not filled there. Stats' "All Weeks" list instead fills every week from now back to the first session's week.

### 4.2 Live seconds

`liveSecs()` = elapsed seconds of the running timer if active, else 0 (paused included, it still has its elapsed). Added to today's total, the current week, the all-time total, the running subject's totals, the day map (today), and Longest Session.

### 4.3 Today and goal ring

- `getTodayTotal()` = sum of today's session durations (by `date`) + live.
- `goal = dailyGoalMins * 60`. `pct = today/goal`; ring offset uses `min(1, pct)`; centre text `round(pct*100)%` (not capped); ring hidden (opacity 0) at 0.
- Status: "Goal reached" when `today >= goal`, else `fmtShort(goal - today) + " to go"`.

### 4.4 Streak (Summary)

`getStreak()` (L900): start at today; while `studiedOn(day) >= goal`, count++ and step back a day; stop at the first day below goal. So today counts only once today's goal is met; if today is not yet met the streak shows 0 even with a long run ending yesterday (an existing behaviour to keep or fix deliberately). Uses live total for today.

### 4.5 Best streak (Stats)

`bestStreak(days, goal)` (L1687): over the day map (which includes live today), sort day keys with `total >= goal`, longest run of consecutive calendar days.

### 4.6 Island stage and goals met

`getWeekDaysGoalMet(ws)` = days in the week with `studiedOn(day) >= goal` (today includes live). `getIslandStage(n)` = `[0,1,2,3,3,4,4,5][n]` (n 0..7). Island seed = `floor(weekStart / (7*86400000))` (summary L1215, archipelago L1881; an integer per week, stable).

### 4.7 Totals

- Total studied = sum of all `duration` + live (`getTotalStudied`).
- Week total = sum of `getWeekSessions(ws)` + (current week ? live : 0).
- Subject totals for a week (`subjectTotalsForWeek`) = per-subject sums, plus live to the running subject for the current week.
- All-time subject totals include deleted subjects' sessions (shown "Deleted subject") and live.
- Settings' per-subject total = sum of that subject's session durations (no live).
- Day map (`buildDayMap`, L1674): `Map<dayKey, {total, per: Map<subjectId, secs>}>` from sessions by `date`, plus live to today.
- Weekday totals: sum of day-map totals by weekday index `(getDay()+6)%7`.
- Calendar month: `monthTotal` / `monthDays` count only days with total > 0 in that month; average = total/days.
- Longest session: max of session durations and live seconds.

### 4.8 Formatting helpers (L811-846)

| Fn | Output |
|---|---|
| `fmtClock(secs)` | `mm:ss`, or `h:mm:ss` from 1 h (hours unpadded, minutes/seconds padded) |
| `fmtShort(secs)` | `1h 5m`, `2h` (no minutes), `45m`, `30s` (<1 min but >0), `0m`; negative floored to 0 |
| `durParts(secs)` | `[[h,'h'],[m,'m']]`, `[[h,'h']]` when no minutes, else `[[m,'m']]` (shown with a smaller unit, joined by a space) |
| `fmtGoal(mins)` | `2 hr 15 min`, `2 hr`, `45 min` |
| `fmtWeekRange(ws)` | same month `Dec 7–13`; different months `Nov 30 – Dec 6`; `, <year>` appended when the week's END year differs from the current year |
| `todayLong()` | `en-US` weekday, month long, day numeric |
| `plural(n, word)` | adds "s" unless n === 1 |

### 4.9 Session list (Stats day detail, L1548)

Heading `N session(s)`. Rows sorted by `startTime`: time (`toLocaleTimeString([], 2-digit hour/minute)`), subject colour dot, subject name (or "Deleted subject") with a small line: `Added by hand` for manual sessions, else `<Notes | GetFlashed | Tidal>` plus ` · <detail>` when present; right `fmtShort(duration)`; a delete "×" button (aria/title "Delete session") ONLY on manual sessions (timed sessions can't be deleted individually).

### 4.10 Exam detail and countdown (L1346-1373)

- `examDetail` = join with " · " of: coursework: `Coursework · Due <when>`; exam: `<when>` + (` · N min` if durationMin); then location; then the subject name (active subjects only).
- `<when>` = `toLocaleString([], {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'})`.
- Dot colour: subject colour, else `#8e8e93`.
- Countdown `{text, soon}`: now >= end -> "Past" (not soon); now >= at -> "Now" (soon); else days = round difference of local midnights; days >= 2 -> `in N days`; days === 1 -> "Tomorrow" (soon); same day: minutes = max(1, round((at-now)/60000)): >= 60 -> `in N h` (rounded) else `in N min` (both soon).

## 5. Settings, theme, danger zone

| Setting key | UI | Default | Range / steps | Notes |
|---|---|---|---|---|
| `dailyGoalMins` | stepper | 120 | 15 to 720, step 15, clamped client side (L1904); buttons disabled at ends | `PATCH /settings` after each press (server reply replaces state) |
| `autoPauseMins` | stepper over list `[0,5,10,15,20,30,45,60]` | 10 | 0 = Off (detail "Off"), else "after N min" | If value not in list, index -1 disables both buttons effectively (minus disabled, plus goes to index 0) |
| `promptEnabled` | On/Off segmented (small) | true | boolean | Optimistic: local flag set, re-render, then `PATCH`; Ask-after row only when true |
| `promptAfterMins` | stepper over `[1,2,3,5,10]` | 2 | minutes | Detail "N min" |
| `appearance` | Light / Dark / Automatic segmented | `'light'` (initial from `localStorage['tidal_appearance']`, else light) | `light`, `dark`, `auto` | Optimistic: sets, applies theme, re-render, then `PATCH` |

Theme handling (L566-582): `<html data-theme>` = appearance (initially `light` in markup). `applyTheme()` sets `dataset.theme`, writes `localStorage['tidal_appearance']` (try/catch), and updates `<meta name="theme-color">` to `#1c1c1e` (dark) or `#f5f5f7` (light). `auto` follows `prefers-color-scheme` via CSS (`:root[data-theme="auto"]` inside a media query) and JS (`isDark()` used for the island palette); a media-query change listener re-applies and re-renders only while appearance is `auto`. `applyTheme()` is also called on every applied server state and once at boot (before first render, so no flash). Dark mode swaps the design tokens below and the island palette (night).

Danger zone / account:
- "Clear All Session Data": see alert 2.5. Keeps subjects and settings. Fires `DELETE /sessions {confirm:'clear'}`.
- "Delete Subject" (in subject sheet) and "Delete Entry" (in exam sheet): see 2.5.
- "Sign Out": immediate, no confirm; `POST /logout`, then login view.
- Delete session (stats day detail): see 2.5.

## 6. Keyboard, header, tab bar, icons, brand, tokens

### 6.1 Keyboard (L2366)

- Active only in phase `ready`.
- Modal open: `Escape` closes the modal (alert too; ignores `back`). Nothing else is handled at document level.
- No modal: `Space` when `event.target === document.body` (not while a button/input has focus) prevents default and acts on the timer: not active -> start with `selectedSubjectId()`; paused -> resume; running -> pause. (Start with no subjects is a no-op: `start` ignores a falsy id.)
- In modals: `Enter` in Name (exam), Name (subject), start/hours/mins (session) submits. Login: native form Enter.
- No other shortcuts. Focus ring on buttons is a 3px blue outline (`:focus-visible`).

### 6.2 Icon names (ICONS, L1077-1094; all inline SVG, 24x24 viewBox, `currentColor`)

`clock, flame (filled), calendar, pause (filled), stopwatch, target, books, chevron, plus (filled circle plus), rings, island, gear, appearance, chart, stats, wave`.

Usage: clock (Total Studied, Total Time, waiting view), flame (Streak, Best Streak), calendar (Weeks Active, Days Studied, Exams card, calendar tab), stopwatch (Timer, Longest Session), target (Daily Goal, goal row), books (Subjects cards, empty new-subject avatar), chevron (link buttons, rows, calendar nav (mirrored for prev)), plus ("Add session", "Add Entry…", "Add Subject…"), rings/stats/island/calendar/gear (tabs), pause (Auto-Pause and both Study Question rows), appearance (Theme row), chart (By Weekday, Daily Study), wave (Archipelago empty, offline).

### 6.3 Brand icon

`/icon.svg` (also the favicon, `<link rel=icon type=image/svg+xml>`; file at repo root `icon.svg`): 512x512, purple `#6c4bd8` rounded square (rx 112), white calendar card with lavender header band `#ddd3fb`, two dark-violet `#3f2a91` binder pegs, grid of green `#34c759` / pale green `#bfe9c9` / grey `#eeebf6` rounded day squares (a calendar heat map). Shown at 28px (header, radius 7) and 76px (sign-in, radius 18) via `<img src="/icon.svg" alt="">`. `theme-color` meta initial `#f5f5f7`. Page `<title>` "Tidal". Viewport `viewport-fit=cover`; safe-area insets used on tab bar, toast and sheets. `lang="en"`.

### 6.4 Design tokens

| Token | Light | Dark (also `auto` when OS dark) |
|---|---|---|
| `--bg` | #f5f5f7 | #1c1c1e |
| `--card` | #ffffff | #2c2c2e |
| `--fill` | rgba(118,118,128,.12) | rgba(118,118,128,.26) |
| `--fill-2` | rgba(118,118,128,.07) | rgba(118,118,128,.16) |
| `--sep` | rgba(60,60,67,.14) | rgba(84,84,88,.65) |
| `--label` | #1d1d1f | #f5f5f7 |
| `--label-2` | rgba(60,60,67,.62) | rgba(235,235,245,.62) |
| `--label-3` | rgba(60,60,67,.3) | rgba(235,235,245,.3) |
| `--blue` | #007aff | #0a84ff |
| `--blue-2` | #5ac8fa | #64d2ff |
| `--orange` | #ff9500 | #ff9f0a |
| `--red` | #ff3b30 | #ff453a |
| `--indigo` | #5856d6 | #5e5ce6 |
| `--purple` | #af52de | #bf5af2 |
| `--green` | #34c759 | #30d158 |
| `--green-text` | #248a3d | #30d158 |
| `--bar` (header/tabbar) | rgba(245,245,247,.78) | rgba(28,28,30,.78) |
| `--seg-on` | #ffffff | #636366 |
| `--glass` / `--glass-text` | rgba(255,255,255,.72) / #1d1d1f | rgba(28,28,30,.55) / #f5f5f7 |
| `--alert` | rgba(242,242,247,.9) | rgba(44,44,46,.9) |
| `--scrim` | rgba(0,0,0,.22) | rgba(0,0,0,.45) |
| `--shadow` | 0 1px 2px rgba(0,0,0,.03), 0 3px 14px rgba(0,0,0,.05) | 0 0 0 .5px rgba(255,255,255,.05) |
| `--shadow-hover` | 0 2px 6px rgba(0,0,0,.05), 0 14px 34px rgba(0,0,0,.1) | 0 0 0 .5px rgba(255,255,255,.09), 0 14px 34px rgba(0,0,0,.45) |
| `--shadow-lg` | 0 24px 70px rgba(0,0,0,.18), 0 2px 8px rgba(0,0,0,.06) | 0 24px 70px rgba(0,0,0,.55), 0 0 0 .5px rgba(255,255,255,.09) |
| `--font` | -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif | same |
| `--rounded` | ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, system-ui, sans-serif (numbers, tabular-nums) | same |
| `--ease` | cubic-bezier(.32,.72,0,1) | same |

Other fixed values:
- Subject colours (12): #007aff #30b0c7 #34c759 #ffcc00 #ff9500 #ff3b30 #ff2d55 #af52de #5856d6 #00c7be #a2845e #8e8e93. Unknown/deleted subject and subject-less entries: #8e8e93.
- Type: body 15px / 1.4, letter-spacing -.01em, antialiased; large title 34px/700 (30px mobile); card label 15px/600; stat value 30px/700 rounded (26px mobile); timer digits 62px weight 250; ring value 28px; island title 28px (24px mobile); calendar title 20px.
- Radii: card 20px (18px mobile), grouped list 12px, sheet 22px, alert 14px, buttons/pills 980px, chips 980px, album art 14px, field input 8px, text field 12px, seg 9px (inner 7px), toast 14px, brand icon 7px (login 18px), cal-day circle.
- Spacing/layout: `.main` max-width 1080px, padding 36/32/72 (mobile 20/16/96+safe area); grid gaps 16px (12px mobile); header height 56px, padding 0 24px (16px mobile); summary grid right column 360px; settings column 680px; list row min-height 50px; breakpoints 880px (single column) and 640px (tab bar, bottom sheets, 2-col albums).
- Motion: view fade-up .4s; sheet pop .45s; alert scale-in .3s; ring offset transition .6s; bar height .6s; `prefers-reduced-motion` collapses all to .01ms; live dot breathes 2s.
- Mobile hides the header segmented control; stats cards: first spans both columns.

## 7. Links and relationships to other apps

There are NO hyperlinks, `href`s or `window.open` calls to other apps in this file. The coupling is by data and copy only:
- Subjects sync with Notes notebooks and GetFlashed decks (Settings Account footer; delete-subject alert copy: Notes trash, GetFlashed deck kept if it still has cards). The server does the syncing; subject changes made in those apps arrive via the 5 s poll (code comment L1011).
- Exams/coursework are shared with GetFlashed (empty-state sub-line; delete alert "It’s removed from GetFlashed too.").
- Sessions can originate in Notes or GetFlashed (`source` `notes` / `flashcards`): shown as "Notes" / "GetFlashed" in the day session list and as "in Notes" / "in GetFlashed" in the timer card status. "Flashcards" is the internal source key; the visible name is "GetFlashed".
- Auto-pause and the "Studying?" prompt depend on activity in Notes/GetFlashed/Tidal (Settings footers; ping in 3.2).
- No "Open Tidal" link exists in this file (that would live in the other apps). The brand button only navigates to the Summary view.

## 8. Island drawing (L595-785), summary only

Seeded (Mulberry32) canvas drawing of a top-down tropical island in a sea gradient with shimmer lines. Six stages from goals met: 0 a bare rock; 1 sand island; 2 adds vegetation and one palm; 3 three palms; 4 five palms with more fronds plus a hut; 5 seven palms, hut, golden glow and sparkles. Day and night palettes chosen by `isDark()`. Sized 640x360 on Summary and 320x180 on Archipelago, device pixel ratio capped at 2, drawn in a `requestAnimationFrame` after insertion. Summary's canvas is absolutely stretched to fill the card (`object-fit: cover`). The island is not redrawn by the live tick, only on render.

## 9. Behaviours and quirks worth deciding on in the rewrite

1. Streak reads 0 until today's goal is met (4.4).
2. `Weeks Active` counts the current week even with no sessions (so minimum 1), and counts weeks by session `startTime`.
3. Subject sheet does not keep a draft across a failed save (exam and session sheets do).
4. Alert confirm closes immediately; mutation result arrives afterwards (a failure only shows a toast).
5. Deleting a subject from its sheet: alert Cancel returns to a freshly built subject sheet (unsaved renames lost).
6. Poll skips re-render while any non-week modal is open; state is still updated underneath.
7. No loading indicator in `loading` phase; offline view only reachable at boot.
8. Space shortcut only fires when nothing is focused (target is `body`); chips and buttons swallow it natively.
9. Auto-pause step list mismatch: if the server stores a value not in `[0,5,10,15,20,30,45,60]` the stepper misbehaves.
10. Week sheet and Stats are not patched per second (only Summary-level ids), they refresh on the 5 s poll renders or interactions. Week sheet daily bars use live seconds only at the moment of render.
11. Session week membership uses `startTime`, day membership uses `date` (end day for timed sessions): can differ across midnight.
12. Exam row/detail uses the ACTIVE subject only (deleted subject -> no name, grey dot); session/stats lists use ALL subjects incl. deleted ("Deleted subject" only when the id is unknown to `allSubjects`; a soft-deleted subject still resolves by name in session lists, so "Deleted subject" shows only for unknown ids).
13. US spelling "color" in two UI strings; plurals via `plural()` except "Island(s)" and "entry/entries" which are inline.
