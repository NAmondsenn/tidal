# Coursework Done Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A piece of coursework can be ticked as done (and unticked) in Tidal and in GetFlashed, and the tick reaches the other app through the existing exam sync.

**Architecture:** One new field per exam entry, `doneAt` (ms or null), set by an ordinary edit so `updatedAt` moves and the newest-change-wins sync carries it. A side that does not send the field keeps its own value. Pages grey a done row, show a tick and "Done", and leave it out of next-deadline lists, countdowns and reminders.

**Tech Stack:** Tidal: Node 22 server (`server/*.mjs`, node:test), Vite + React 19 + TS page (Vitest, jsdom). GetFlashed: Express + better-sqlite3 (`server.js`, `lib/tidal-sync.js`, node:test), plain JS page (`public/app.js`).

**Spec:** `docs/superpowers/specs/2026-12-18-coursework-done-design.md` (tidal-rebuild).

## Global Constraints

- Repos: Tidal in `~/work/tidal-rebuild` on branch `coursework-done`; GetFlashed in the worktree `~/work/getflashed-done` on branch `coursework-done` (off origin/main 3c83512). Never touch `~/work/getflashed`, `~/work/accounts/*` or `~/work/blank` (other chats' work).
- Field name `doneAt` (number ms, or null) in both apps' JSON and in the sync; GetFlashed's column `done_at INTEGER` (nullable).
- Only coursework can be done. Setting done on an exam is refused (400). Changing a done coursework into an exam clears `doneAt`.
- An item or action that has no `doneAt` key keeps the receiver's value (old app versions). An explicit `null` clears it.
- The visible word is "Done". British spelling, no em dashes in copy or comments, comments in the files' own style.
- Island figures, study time and the timer are unchanged.
- CT 109 load limits: check `cat /proc/loadavg` first; every test run under `nice -n 19 timeout 600`; one suite at a time, single worker; no repeat runs of a whole suite (run the one file while iterating). Tidal tests: `export PATH=$HOME/tools/node/bin:$PATH`, server `npm run test:server` or `node --max-old-space-size=768 --test --test-concurrency=1 test/<file>`, page `npx vitest run --no-file-parallelism --maxWorkers=1 <file>` with `TZ=Europe/London`. GetFlashed: same PATH, `node --test --test-concurrency=1 test/<file>`.
- Nothing is deployed or pushed by any task.

## Review Focus

1. A sync round right after a tick in one app must not undo it (incoming item without `doneAt`, or with an older `updatedAt`): Task 1 and Task 3 tests.
2. A tick then untick, both before a sync round, ends unticked in both apps: Task 1 test.
3. Done coursework whose deadline is tomorrow must not send GetFlashed's day-before reminder: Task 3 test.
4. Old saved Tidal state (no `doneAt` on entries) loads as not done: Task 1 test.
5. Editing a done coursework's name or date in either app keeps it done: Task 1 and Task 3 tests.

---

### Task 1: Tidal server: doneAt and the sync

**Files:**
- Modify: `server/study.mjs` (exam section ~282-430, `loadState` normalisation ~118)
- Test: `test/exams.test.mjs`

**Interfaces:**
- Produces: every exam entry in state and in `GET /api/state` has `doneAt: number | null`. `PATCH /api/exams/:id` accepts `done: boolean` (alone or with other fields); `true` stamps `doneAt = now` (keeping an existing time if already done), `false` sets null. `/internal/exams/flashcards` items and actions carry `doneAt`.

- [ ] **Step 1: Failing tests** in `test/exams.test.mjs`, in its existing style:
  - `coursework can be marked done and undone`: create coursework, PATCH `{ done: true }` gives `doneAt` a number and moves `updatedAt`; PATCH `{ done: false }` gives `doneAt: null`.
  - `an exam cannot be marked done`: PATCH `{ done: true }` on kind exam is 400 and changes nothing.
  - `turning done coursework into an exam clears doneAt`.
  - `editing done coursework keeps it done`: PATCH `{ name: 'New' }` keeps `doneAt`.
  - `done must be true or false`: `{ done: 'yes' }` is 400.
  - `old entries load as not done`: a saved state whose exams lack `doneAt` loads with `doneAt: null`.
  - Sync: `GetFlashed's newer item with doneAt sets it` ; `an item with no doneAt key keeps Tidal's` (Tidal done, item newer without the key: stays done); `doneAt null from a newer item clears it`; `Tidal's newer done entry goes back as an update carrying doneAt`; `an exam item carrying doneAt is taken with doneAt null`; `a bad doneAt (string, negative, NaN) drops the item like any bad row`.

- [ ] **Step 2: Run** `test/exams.test.mjs` alone: the new tests fail.

- [ ] **Step 3: Implement.** In `validateExam` handle `body.done` (undefined keeps `existing?.doneAt ?? null`; must be boolean else 400 'Done must be true or false.'; `done: true` on kind exam is 400 'Only coursework can be marked done.'; kind exam always ends with `doneAt: null`); it needs `now`, so pass it in. `createExam` sets `doneAt: null` (a `done` in a create body is ignored). `examForApp` adds `doneAt`. `examFromApp` takes `item.doneAt` only when the key is present (null or a valid time, else the row is bad), and otherwise leaves it out of `fields` so `Object.assign` keeps Tidal's. Tombstones get `doneAt: null`. In state loading, `exam.doneAt ??= null` for every entry.

- [ ] **Step 4: Run** `test/exams.test.mjs`, then the whole server suite once: all pass.

- [ ] **Step 5: Commit** `Coursework can be marked done, and the done mark syncs with GetFlashed`.

### Task 2: Tidal page: the tick

**Files:**
- Modify: `src/lib/types.ts` (Exam gets `doneAt?: number | null`), `src/components/ExamRow.tsx`, `src/pages/Exams.tsx`, `src/components/ExamsCard.tsx`, `src/sheets/ExamSheet.tsx`, `src/styles/app.css`
- Test: `src/pages/Exams.test.tsx`, `src/pages/Summary.test.tsx`, `src/sheets/sheets.test.tsx`

**Interfaces:**
- Consumes: Task 1's `PATCH /exams/:id { done }` and `doneAt`, through the existing `mutate` in `src/lib/store`.

- [ ] **Step 1: Failing tests.**
  - Exams page: a coursework row has a button named "Mark Practical 2 as done" (aria-pressed false) beside the row's open button; an exam row has none. Clicking it sends `PATCH /exams/<id>` with `{ done: true }`. A done row has class `done`, the button "Mark Practical 2 as not done" (aria-pressed true), and "Done" where the countdown was; it stays in Upcoming in date order. A done entry past its date shows in the past list, still ticked.
  - Summary: the next-five card leaves out done coursework (a sixth entry moves up).
  - Sheet: editing coursework shows a "Done" switch reflecting `doneAt`; toggling it and saving sends `done`; an exam's sheet has no switch.

- [ ] **Step 2: Run** those three files alone: new tests fail.

- [ ] **Step 3: Implement.** The row becomes a wrapper with two sibling buttons (no button inside a button): a round tick button (lucide `Check`, 44px tap target, subject colour ring, filled when done) for coursework, the dot as now for exams, then the existing open button. A done row is greyed like `past`, with "Done" in `exam-count`. `ExamsCard` filters `!e.doneAt`. The tick on the Exams page calls `mutate('PATCH', ...)` directly; the Summary card has no tick.

- [ ] **Step 4: Run** the three files, then `npx tsc --noEmit` and the whole Vitest suite once: all pass.

- [ ] **Step 5: Commit** `Tick coursework off on the Exams page and in its sheet`. Take a phone-width screenshot of the Exams page with one done and one open coursework for the controller (the standing LAN preview `tidal-next` is updated by the controller, not this task).

### Task 3: GetFlashed server: done_at, reminders and the sync

**Files:**
- Modify: `server.js` (new migration after 10, `mapExam` ~1041, exam routes ~2366-2480, reminders ~2755), `lib/tidal-sync.js` (`examSnapshot`, action checking `fields()` ~85, `applyExams` ~220-260)
- Test: `test/exams.test.js`, `test/tidal-sync.test.js`, `test/reminders.test.js`

**Interfaces:**
- Produces: `GET /api/exams` rows carry `doneAt` (null or ms). New `POST /api/exams/:id/done` with `{ done: boolean }` returns the mapped exam; 400 for an exam or a non-boolean, 404 for another user's or a missing id; it stamps `updated_at` forward (`Math.max(now, old + 1)`) and calls `tidalSync.examsChanged(userId)`. `PUT /api/exams/:id` keeps `done_at` unless the kind becomes exam, which clears it.

- [ ] **Step 1: Failing tests.**
  - exams: done and undone through the new route; refused on an exam; editing keeps it; turning into an exam clears it; another user's id is 404; `npm ci` first if `node_modules` is missing.
  - reminders: done coursework due tomorrow sends no reminder; open coursework still does.
  - tidal-sync: the snapshot sends `doneAt`; a Tidal create or update with `doneAt` sets `done_at`; one without the key keeps the local value; explicit null clears; a bad `doneAt` drops the action.
  - calendar: a done coursework's `.ics` has no `VALARM`.

- [ ] **Step 2: Run** the three files alone: new tests fail.

- [ ] **Step 3: Implement.** Migration 11 (comment in the file's style): `ALTER TABLE exams ADD COLUMN done_at INTEGER;`. In `applyExams` the upsert sets `done_at = CASE WHEN @hasDone THEN @doneAt ELSE exams.done_at END` (insert uses `@doneAt` or null). The reminder query adds `AND done_at IS NULL`.

- [ ] **Step 4: Run** the three files, then the whole suite once: all pass.

- [ ] **Step 5: Commit** `Coursework can be marked done, kept in step with Tidal, with no reminder once done`.

### Task 4: GetFlashed page: the tick

**Files:**
- Modify: `public/app.js` (`nextUpcomingExam` ~175, `renderExamCard` ~2928, exam list ~2925-3000), `public/styles.css` (or the app's stylesheet)
- Test: the existing front-end harness (`test/fake-dom.js`) if it can render the exams page; otherwise a screenshot check

**Interfaces:**
- Consumes: Task 3's `doneAt` and `POST /api/exams/:id/done`.

- [ ] **Step 1: Failing test** (if the harness reaches the exams page): a coursework card has a "Mark <name> as done" button; clicking posts `{ done: true }`; a done card has class `done` and "Done"; the next-exam banner skips done coursework.

- [ ] **Step 2: Run** it: fails.

- [ ] **Step 3: Implement** in the page's `h()` style: a tick button on coursework cards (same look as Tidal's: round, filled when done), a greyed done card with "Done" in place of the countdown, staying in date order; `nextUpcomingExam` skips `doneAt`. Bump the asset hash the way the last commit (3c83512) does, if that is a build step.

- [ ] **Step 4: Run** the test and the whole suite once. Take a phone-width screenshot of the exams page with one done and one open coursework.

- [ ] **Step 5: Commit** `Tick coursework off in GetFlashed's exam list`.
