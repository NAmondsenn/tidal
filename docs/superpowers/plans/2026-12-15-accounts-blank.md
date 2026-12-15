# Blank signs in through Tidal: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tidal knows a third app, Blank, exactly the way it knows Notes and GetFlashed, and gives Blank the per-account subjects, exams and timer it needs.

**Architecture:** Blank joins the accounts contract unchanged: the same `/connect` hand-over, codes, grants, `/internal/account`, `/internal/deleted-accounts`. Two additions: a read-only `GET /internal/study/blank`, and the timer started by a Tidal subject id (Blank has no notebooks or decks to link). Branch `blank-signin` from `accounts` (239cb30), worktree `~/work/accounts/tidal-blank`.

**Tech Stack:** as the accounts branch: package-free Node server (`node:sqlite`, `node:test`), Vite and React page with Vitest, lucide-react icons.

**Spec:** `docs/superpowers/specs/2026-12-15-study-accounts-design.md` (the accounts contract, section 13, is binding: Blank is a third app under it) plus the Blank design in the vault, `~/work/wisdom/projects/blank/2026-12-13-blank-design.md` (section 5 "Sign in with Tidal" and "Time": Blank starts the account's Tidal timer or carries on one already running on that subject, and Done stops it only if Blank started it).

## Global Constraints

- The contract for Blank is section 13 with `app=blank`, app name `Blank`, and nothing else different, except the two routes below. Every rule there (keys, grants, refusals, `cf-connecting-ip` 403, one `invalid_code` answer, 60 s single-use codes, 50 grants kept) applies to Blank unchanged.
- New settings: `TIDAL_BLANK_URL` (Blank's public address, no trailing slash, same checks as `TIDAL_NOTES_URL`; unset means Blank can't sign in) and `TIDAL_BLANK_KEY` (32+ characters; must differ from `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` and `TIDAL_SYNC_KEY`, checked at start with the same one-line errors).
- `GET /internal/study/blank` (Blank's key and a grant; any other app's key gets 403 `{ error: "Not for this app." }`) answers `{ subjects: [{ id, name, color }], exams: [{ id, kind, name, subjectId, at, location, notes, durationMin }] }` for the grant's account: subjects not deleted, exams not deleted, `at` exactly as Tidal stores it.
- Timer for Blank: `GET /internal/timer?app=blank` answers as for the others, with `timer.subject` and `subjects[]` as `{ id, name, color }` (no `itemId`, no `deckId`, no `flashcardsUrl`). `POST /internal/timer` with `app: "blank"`: `{ action: "start", subjectId, detail }` starts on that Tidal subject (404 with the same message when it is missing or deleted; the same carry-on, resume and switch rules as `appTimerAction`), and `pause`, `resume`, `stop`, `activity`, `snooze` as for the others. A timer started from Blank pauses when idle like one from Notes or GetFlashed.
- Migration: the accounts migration (version 2) has never run on live, and the previews copy live data afresh at every start, so the two `CHECK (app IN ...)` lists in migration 2 gain `'blank'` in place; the schema version and `deploy/accounts-down.mjs` stay as they are.
- Order wherever apps are listed: Notes, GetFlashed, Blank.
- Copy: British spelling, no em dashes, sentence case. The sign-up push reads "... signed up with a password from Blank and is waiting for approval."
- CT 109 load rules: check `cat /proc/loadavg` first (wait while above 3); `nice -n 19 timeout 600` before every build or test; Node tests `--max-old-space-size=768 --test --test-concurrency=1`; Vitest single worker (`--pool=forks --poolOptions.forks.singleFork` or the repo's own script if it already limits workers); one suite at a time; no repeat runs; never an equality assert on a large object. Never touch the running previews (units `acct-tidal`, `acct-notes`, `acct-flash`) or anything on CT 105.
- Commit on `blank-signin` per task; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push.

## Review Focus

- A Notes or GetFlashed key used on `/internal/study/blank` or on `POST /internal/timer` with `app: "blank"`: refused before any grant check (403 "Not for this app.").
- A Blank grant used with Notes' key (and the reverse): refused as for the other pairs.
- A Blank start on a subject id from another account, or a deleted subject: 404, nothing changes.
- Blank's key equal to another key, or shorter than 32: the server refuses to start with one line naming the setting.
- An old two-app list left anywhere (admin panel apps, the connect card's type guard, `canIdlePause`, the README settings table): Blank must show and work everywhere the other two do.

---

### Task 1: Blank as a third app

**Files:**
- Modify: `server/config.mjs` (settings, `APP_NAMES`, `apps`, the key checks, the header list), `server/db.mjs` (migration 2's two CHECK lists), `server/server.mjs` (`APPS`), `server/connect.mjs` (`appsSignedIn` order: notes, flashcards, blank), `server/notify.mjs` if the app name list lives there, `src/lib/connect.ts` (`ConnectAppId` and the reply guard), `src/pages/Connect.tsx` (Blank's icon: lucide `Sparkles`), `src/pages/Admin.tsx` (Blank in each account's apps), `README.md` (settings table, linking section)
- Test: `test/foundation.test.mjs` or the config test that already covers the app keys, `test/connect.test.mjs`, `test/grants.test.mjs`, `src/pages/Connect.test.tsx`, `src/pages/Admin.test.tsx`

**Interfaces:**
- Produces: `config.apps.blank = { id: 'blank', name: 'Blank', url, key }`; `canSignIn('blank')`; grants and codes with `app = 'blank'`.

- [ ] **Step 1: Failing tests:** start-up refuses `TIDAL_BLANK_KEY` shorter than 32 and equal to each other key (one test each, exact messages in the style of the existing ones); `/connect?app=blank&...` with Blank configured sets the cookie and redirects to `/?connect=1`, and without `TIDAL_BLANK_URL` goes to `/?connect=invalid`; approve gives `<TIDAL_BLANK_URL>/auth/callback?code=…&state=…`; the token swap with Blank's key returns the account and a grant, and with Notes' key `invalid_code`; `/internal/account` with Blank's key and grant answers, with Notes' key and Blank's grant 401 `unknown_grant`; the sign-up push says "from Blank"; the connect card shows "Continue to Blank as …" with its icon; the admin panel lists Blank among an account's apps after Notes and GetFlashed.
- [ ] **Step 2: Run them and see them fail** (`nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 <files>`, and the Vitest files with the single-worker flags).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the server suite once, then the page suite once, then `npm run build`:** all pass.
- [ ] **Step 5: Commit** "Blank as a third app that signs in through Tidal".

### Task 2: Blank's subjects, exams and timer

**Files:**
- Modify: `server/server.mjs` (internal routing: `/study/blank`, `app=blank` on `/timer`), `server/study.mjs` (`appTimerState` and `appTimerAction` for Blank; split the app lists into those with links, Notes and GetFlashed, and those with a timer, all three; `canIdlePause`), `README.md` (the internal routes section)
- Test: `test/internal.test.mjs`, `test/study.test.mjs`

**Interfaces:**
- Consumes: Task 1's `config.apps.blank` and grants.
- Produces: the two routes in Global Constraints, which Blank's server calls.

- [ ] **Step 1: Failing tests:** `GET /internal/study/blank` returns the grant's account's subjects (a deleted one left out) and exams (a deleted one left out, `at` unchanged) and nothing of another account's; Notes' key on it gets 403 "Not for this app."; a pending account's grant gets 403 `pending`. Timer: start with a subject id starts it with `source: 'blank'` and the detail; starting again on the same subject while paused resumes; on another subject ends the running session first; a missing or deleted or other account's subject gives 404 and no change; `GET ?app=blank` shows `{ id, name, color }` without `itemId`; `activity` keeps it running; a Blank timer with no activity for the auto-pause time pauses like a Notes one.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Server suite once, page suite once, build:** all pass.
- [ ] **Step 5: Commit** "Blank reads its subjects and exams and runs the timer through Tidal".
