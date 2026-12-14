# Tidal Rebuild Part 2 Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After his first look at the preview (14 Dec): edit or delete any session from Stats, a guard against forgotten timers, one full-width highlights card on Stats, and stronger new passwords with a confirm box.

**Architecture:** Server changes in `server/study.mjs`, `server/passwords.mjs` and `server/server.mjs` (Node built-ins only, `node:test`); page changes in the React app from Part 2 (`src/`, Vitest + jsdom).

**Tech Stack:** as Part 2.

**Spec:** `docs/superpowers/specs/2026-12-10-tidal-rebuild-design.md`, as changed by his answers on 14 Dec (below). Part 2's plan `docs/superpowers/plans/2026-12-13-tidal-rebuild-part2-page.md` holds the Global Constraints, which all apply here.

**His answers (14 Dec), binding:**
- Edit sessions by tapping a session in Stats' day list (no new page). Any session: hand-added, or timed in Tidal, Notes or GetFlashed.
- Islands rule: shortening a session counts in full; lengthening a timed session counts in stats, but islands count at most its original length (unless the hand-added switch applies, as for hand-added time). This replaces spec §5's "individual timer sessions still can't be deleted" and "never goes down by itself": progress follows the stored sessions, so shortening or deleting one lowers it.
- A guard so a forgotten timer doesn't count as hours of study.
- Stats highlights: one full-width card split by thin lines (on phones too, two by two).
- New passwords need a capital letter, a number and a special character, and creating an account and changing a password get a confirm box.

## Global Constraints

As Part 2's plan (British copy, no em dashes, style tokens, machine rules, Notes and GetFlashed `/internal/*` unchanged), plus:
- Existing passwords keep working; only new ones are checked.
- Password rule text, exactly: "Use at least 8 characters, with a capital letter, a number and a special character." A special character is anything that isn't a letter or a digit (a space counts).

## Review Focus

1. Editing a session can't create an overlap or a session in the future, and can't touch the running timer's span.
2. A Notes or GetFlashed session edited in Tidal stays a timed session for counting, with its original length remembered.
3. The admin's temporary passwords always pass the new rule.
4. The guard never stops a timer on its own: it asks, and the person decides.
5. The highlights card lines up with the grid below at every width, with no sideways scroll at 360px.

---

### Task 1: Server: edit and delete any session, the new password rule, the long-session setting

**Files:** Modify `server/study.mjs`, `server/passwords.mjs`, `server/server.mjs`, `deploy/set-password.mjs` if its messages change, `README.md` (routes); tests in `test/sessions.test.mjs`, `test/study.test.mjs`, `test/signin.test.mjs` / `test/me.test.mjs`, `test/admin.test.mjs`, `test/set-password.test.mjs`.

**Interfaces:**
- `PATCH /api/sessions/:id {subjectId?, startTime?, durationMins?}` → the whole state. Any session. Checks as `addManualSession` (kept subject, start > 0, whole minutes 1 to 1440, doesn't end in the future, doesn't overlap the running timer: 409 "Stop the timer first, then change this session."). After an edit the session spans exactly `startTime` to `startTime + durationMins` (no pauses) and must not overlap any other session at all (409 the existing overlap message). `duration = durationMins * 60`, `endTime` follows. `source` and `detail` stay. For a session whose source isn't `manual`, the first edit records `originalDuration` (seconds, the duration before that edit); later edits keep it. 404 "Session not found."
- `DELETE /api/sessions/:id`: any session (drop the hand-added-only refusal and its comment).
- `checkPassword`: the length rules as now, then the rule text above when a capital letter (`/\p{Lu}/u`), a digit (`/\p{Nd}/u`) or a special character (`/[^\p{L}\p{Nd}]/u`) is missing. Used for sign-up, PATCH /me's new password, the set-password tool and the first-start admin password.
- Admin reset: the temporary password is 16 characters from `crypto.randomInt`, with at least one capital, one lower-case letter, one digit and one special character from `-_.!*`, positions shuffled.
- Setting `longSessionHours`: one of `[0, 2, 3, 4, 6]` (0 = off), default 3 for new and imported states (`normaliseState` fills a missing one with 3). PATCH /settings refuses others: 400 "Pick one of the long session times." `publicState` sends it.

- [ ] Step 1: failing tests: edit start, length and subject; each refusal above; overlap with a hand entry inside a timed session's old pause span is refused after the edit; `originalDuration` set once and kept; delete a timed session; password rule (each missing class, a space as special, an existing password still signs in); 200 temporary passwords all pass `checkPassword`; the setting's steps and default.
- [ ] Step 2: run; fail. Step 3: implement. Step 4: run the touched files, then `npm run test:server` once.
- [ ] Step 5: commit "Let any session be changed or deleted, ask new passwords for a capital, a number and a special character, and add the long-session setting".

### Task 2: Page: edit and delete sessions from Stats

**Files:** Modify `src/pages/Stats.tsx`, `src/sheets/SessionSheet.tsx`, `src/lib/types.ts`; tests beside them.

**Interfaces:**
- Consumes Task 1's PATCH and DELETE. `Session.originalDuration?: number`.
- In Stats' day list every session row is a button opening `SessionSheet` in edit mode: title "Edit session", Cancel and Save; fields Subject, Date, Start, Length (hours and minutes) seeded from the session; Save sends only changed fields as PATCH. The row's × goes; a "Delete session" button in the sheet asks with the existing alert copy (inventory §2.5) and sends DELETE. For a session that isn't hand-added the sheet shows the line "Islands count at most this session's original length." under Length.
- The draft is seeded once when the sheet opens; a refused save keeps it and shows the server's message as a toast (as Exams).

- [ ] Steps: failing tests (row opens the sheet with the session's values; PATCH body has only changed fields; refusal keeps the draft; delete via the alert for a timed session; the islands line only for non-manual); implement; full `npm test` once and `npm run build`; commit "Edit or delete any session from Stats' day list".

### Task 3: Page: one highlights card, and password rules with a confirm box

**Files:** Modify `src/pages/Stats.tsx`, `src/styles/app.css`, `src/pages/CreateAccount.tsx`, `src/pages/Settings.tsx`; tests beside them.

**Interfaces:**
- Stats highlights: one `Card` spanning the full grid width holding the four highlights side by side, separated by 1px `--card-border` lines, each part keeping its icon, value and label; at ≤ 880px two by two with a vertical and a horizontal line between parts; values never wrap. No separate cards.
- CreateAccount and Settings' change/set password: the help text becomes the rule text; a "Confirm password" `PasswordField` (autocomplete `new-password`) under the new password; before sending, the page shows "The passwords don't match." when they differ, and the rule text when the rule fails (same checks as the server), under the button, without a request.

- [ ] Steps: failing tests (no request and the message for a mismatch and for each missing class; a valid pair posts; the highlights render inside one card); implement; full `npm test` once and `npm run build`; commit "Show the Stats highlights in one card, and check new passwords for the new rule with a confirm box".

### Task 4: Page: the long-session guard

**Files:** Modify `src/components/TimerCard.tsx` (or a new `src/components/LongSessionCheck.tsx` mounted by the shell), `src/pages/Settings.tsx`, `src/lib/types.ts`; tests.

**Interfaces:**
- Settings, Auto-pause section gains a row "Check long sessions" with a stepper over Off, 2 h, 3 h, 4 h, 6 h (PATCH `longSessionHours`); footer "When a timer has run this long, Tidal asks whether you're still studying."
- While signed in and a timer is active (any source) and its elapsed time reaches the setting, a sheet opens once per timer run (remembered by `timer.startedAt` in `localStorage['tidal_long_checked']`, try/catch): title "Still studying?", message "This timer has been running for <fmtShort>.", buttons "Keep going" (closes), "Stop now" (stops the timer) and "Stop and fix the length" (stops, then opens Task 2's edit sheet for the session just saved: the newest session with that `startedAt`). Nothing stops on its own.
- When a timer that ran past the setting is stopped any other way (End button, Space, Notes, GetFlashed) and the check was never answered, the next time the page sees the stop it shows a toast "That session was <fmtShort>. You can fix its length in Stats."

- [ ] Steps: failing tests with fake timers (the sheet opens at the threshold once, not again after Keep going, not for Off; Stop now stops; Stop and fix opens the edit sheet for the saved session; the toast after an unanswered long stop); implement; full `npm test` once and `npm run build`; commit "Ask whether you're still studying when a timer runs long, and offer to fix the length".

---

## After the tasks (controller)

Push `rebuild`, run `deploy/update-preview.sh`, screenshot Stats (1280 and 360) and the sheets, then one final review of the range.
