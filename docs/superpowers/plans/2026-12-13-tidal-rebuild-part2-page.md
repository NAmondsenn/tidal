# Tidal Rebuild Part 2: The New Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Tidal's single plain-JavaScript page with a React + TypeScript page built by Vite: the signed-out front page (live preview, sign-in, create an account), the waiting and declined cards, the new Summary (layout C) and its phone version, Stats, Exams, Settings (with the account controls) and the admin panel, all in the new dark look with a light version, on top of the Part 1 server.

**Architecture:** The page lives in `src/` at the repo root and is built into `dist/`, which the Node server serves (with a fallback to `index.html` for the app's paths). One small external store holds the session state and talks to the server (polling `/api/state?rev=` every 5 s, as today); pure functions in `src/lib/` work out every number and format every date and are unit-tested; React components only render. The islands are Part 3: this part leaves a sized island slot on Summary and the front page that Part 3 fills.

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5 with jsdom (the same versions as Notes, `~/work/notes-src/package.json`), `@fontsource-variable/inter`, `lucide-react` for icons. The server stays package-free (Node built-ins, `node:test`).

**Spec:** `docs/superpowers/specs/2026-12-10-tidal-rebuild-design.md` (sections 6, 7 and 8 drive this part; 5 is Part 3). Also: the Part 1 plan `docs/superpowers/plans/2026-12-10-tidal-rebuild-part1-server.md` for the server's routes, and the reference material below.

**Reference material (read before the task that needs it):**
- `.superpowers/page-mockups/`: the approved boards: `summaryC.html` and `c.png` (Summary C, desktop), `phone.html`, `p1.png`, `p2.png` (Summary on a phone), `landing.html` and `l.png` (front page; its title must read "Tidal", not "Nathaniel's Tidal"), `pending.html` and `w.png` (front page while waiting). The HTML holds the exact colours, sizes and spacing.
- `.superpowers/page-mockups/old-page-inventory.md`: every feature, string, server call and number rule of today's page (`index.html`). Everything there carries over unless this plan says otherwise.

## Global Constraints

- Server: Node built-ins only, no npm packages (`node:http`, `node:sqlite`, `node:crypto`, `fetch`). Node 22.13 or later (CT 105 runs 24).
- Front end: TypeScript with Vite, like Notes, built on CT 109 (niced, one test worker). Page dependencies are only those named in Tech Stack.
- No secrets in the repo.
- Notes and GetFlashed's `/internal/*` routes keep working unchanged.
- Interface text in British English with UK date formats: "Sunday 13 December", "7–13 Dec", "colour", "Sign in", "Create an account". No em dashes in any copy; en dash only in date ranges.
- Style (spec §8): dark as mocked (background `#0e1014`, cards `#161a21` with a 1px `#232933` border, radius 22px, Inter, accent `#4ea3ff`, text on accent `#06131f`); a light version of the same tokens; appearance setting Light / Dark / Automatic as today.
- Desktop Summary is layout C (spec §8): three equal columns, gap 20px, max width 1180px; row one island card (2 columns) and timer; row two Today, This week, totals; row three Exams and coursework (2 columns) and Subjects. Every card edge lines up. Phone (≤ 640px): one column in the same order, bottom tab bar (Summary, Stats, Exams, Settings; Part 3 adds Map). Between 641 and 880px: one column, top navigation.
- The front page title is "Tidal" with the line "Live preview · read only". It never shows subjects, exams, whether the timer runs, Stats, individual days or Settings (spec §7). It reads only `GET /api/preview`.
- Waiting card copy, exactly: "Thanks for signing up, [display name]. New sign-ups require admin approval. You will be signed in automatically once your account has been approved. In the meantime, you can view the live preview."
- Declined copy: "This account was not approved." (the server's message).
- Day rules: days and weeks in the browser's time zone; a session counts on the day it started (ruling T10, also for timed sessions, unlike today's page); weeks start on Monday.
- Machine rules for every task: check `cat /proc/loadavg` (wait if above 3); `nice -n 19` on npm, Vite and tests; Vitest with `--no-file-parallelism --maxWorkers=1`; server tests with `~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1`; one suite at a time.
- Commit subjects are one sentence in his style, with the attribution line the implementer's own session gives. No push from tasks (the controller pushes and updates the preview).

## Review Focus

1. A sign-in that ends while the page is open (expired, signed out elsewhere, password changed): the next server reply is 401, and the page goes to the front page with "You were signed out." without a blank screen or a loop. Test in Task 3.
2. An account approved or declined while its page is open: the waiting card turns into Summary within 30 seconds of approval with no reload, and a declined account sees the declined card. Test in Task 6.
3. A timer started in Notes or GetFlashed while Tidal is open, and a running timer crossing midnight: the timer card shows it within one poll, and Today's total moves to the new day at midnight without a reload. Tests in Tasks 3 and 8.
4. A phone 360px wide: no sideways scrolling on any page, the tab bar never covers the last card, sheets fit the screen. Test in Task 7 (layout check) and by the controller's screenshots.
5. The server becoming unreachable after the page has loaded: a toast, the page stays usable with the last data, and the next successful poll recovers. Test in Task 3.

---

## File Structure

| Path | Responsibility |
|---|---|
| `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html` (new, Vite entry; the old page goes) | build and test set-up |
| `public/icon.svg` (moved from the root), `public/apple-touch-icon.png` | static files copied into `dist/` |
| `src/main.tsx`, `src/App.tsx` | entry; picks the screen by phase and path |
| `src/styles/tokens.css`, `src/styles/app.css` | design tokens (dark, light), layout, components |
| `src/lib/types.ts` | the server's shapes |
| `src/lib/api.ts` | fetch wrapper and errors |
| `src/lib/dates.ts` | day keys, weeks, UK formats, durations, countdowns |
| `src/lib/stats.ts` | every derived number |
| `src/lib/store.ts` | session state, polling, mutations, activity pings, toasts |
| `src/lib/theme.ts` | appearance |
| `src/lib/router.ts` | the app's paths (History API) |
| `src/components/*.tsx` | shared pieces: `Card`, `Ring`, `WeekStrip`, `TotalsCard`, `TodayCard`, `IslandSlot`, `PasswordField`, `Sheet`, `Alert`, `Toast`, `Header`, `TabBar`, `Stepper`, `Segmented` |
| `src/pages/FrontPage.tsx`, `SignInCard.tsx`, `CreateAccount.tsx`, `WaitingCard.tsx` | signed out, waiting, declined |
| `src/pages/Summary.tsx`, `Stats.tsx`, `Exams.tsx`, `Settings.tsx`, `Admin.tsx` | signed-in pages |
| `src/sheets/*.tsx` | `WeekSheet`, `SessionSheet`, `SubjectSheet`, `ExamSheet` |
| `server/server.mjs`, `server/http.mjs`, `server/static.mjs` (new) | serving `dist/`, the new routes |
| `deploy/update-preview.sh` (new) | build on CT 109 and update the LAN preview on CT 105 |

Tests sit beside what they test: `src/**/*.test.ts(x)` (Vitest, `// @vitest-environment jsdom` where the DOM is needed, rendering with `createRoot` and `act` as Notes does) and `test/*.test.mjs` (server).

---

### Task 1: The page's build, and the server serving it

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/styles/tokens.css`, `src/styles/app.css`, `server/static.mjs`, `test/static.test.mjs`, `src/App.test.tsx`
- Move: `icon.svg` → `public/icon.svg`
- Delete: the old `index.html` (its content is in git history and the inventory)
- Modify: `server/server.mjs` (static serving), `server/http.mjs` (CSP), `.gitignore` (`node_modules/`, `dist/`)

**Interfaces:**
- Produces: `serveStatic(req, res, distDir): Promise<boolean>` in `server/static.mjs` (true when it answered). `config.distDir` from a new setting `TIDAL_DIST` (default `<repo>/dist`), added to config.mjs's header and the README settings table. Any existing test that expects the old page at `/` is updated. `npm run build` → `dist/`; `npm test` (Vitest); `npm run test:server` (`node --test` with the machine flags over `test/*.test.mjs`).
- App paths that get `index.html`: `/`, `/stats`, `/exams`, `/settings`, `/admin`, `/map` (Part 3).

- [ ] **Step 1: Failing server tests** in `test/static.test.mjs`, against a server started with a temporary `dist/` (the helper writes `dist/index.html` containing `<div id="app">` and `dist/assets/app-abc123.js`; give `startServer` an env `TIDAL_DIST` for the folder, default `<repo>/dist`):

```js
test('the app paths get index.html, never cached', async () => {
  for (const p of ['/', '/stats', '/exams', '/settings', '/admin', '/map']) {
    const res = await fetch(t.base + p)
    assert.equal(res.status, 200, p); assert.match(await res.text(), /id="app"/); assert.equal(res.headers.get('cache-control'), 'no-cache')
  }
})
test('hashed assets are cached for a year, other files for a day', async () => {
  const a = await fetch(t.base + '/assets/app-abc123.js')
  assert.equal(a.headers.get('content-type'), 'text/javascript; charset=utf-8'); assert.match(a.headers.get('cache-control'), /max-age=31536000, immutable/)
  assert.match((await fetch(t.base + '/icon.svg')).headers.get('cache-control'), /max-age=86400/)
})
test('nothing outside dist can be read', async () => {
  for (const p of ['/../server/server.mjs', '/%2e%2e/package.json', '/assets/../../README.md', '/nope.js']) assert.equal((await fetch(t.base + p)).status, 404, p)
})
test('without a build the page says so', async () => { /* TIDAL_DIST pointing at an empty folder */
  const res = await fetch(t2.base + '/'); assert.equal(res.status, 503); assert.match(await res.text(), /hasn't been built/)
})
test('the page is allowed no inline script or style', async () => {
  const csp = (await fetch(t.base + '/')).headers.get('content-security-policy')
  assert.match(csp, /script-src 'self'/); assert.doesNotMatch(csp, /unsafe-inline/)
})
```

- [ ] **Step 2: Run them; they fail.** `npm run test:server -- test/static.test.mjs` (or the node command directly).
- [ ] **Step 3: Implement `serveStatic`.** Resolve the decoded path inside `distDir` with `path.resolve` and refuse anything that leaves it; a fixed MIME table (`.html .js .css .svg .png .woff2 .webmanifest .json .ico .txt`); `no-cache` for `index.html`, `public, max-age=31536000, immutable` under `/assets/`, `public, max-age=86400` otherwise; a missing `dist/index.html` answers 503 `The page hasn't been built. Run npm run build.` as plain text. Call it from `server.mjs` for every GET/HEAD that isn't `/api/`, `/auth/` or `/internal/`. CSP becomes `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` (keep any other directive already present).
- [ ] **Step 4: The page project.** `package.json` (name `tidal`, `"type": "module"`, engines `>=22.13`, scripts `dev`, `build` = `tsc --noEmit && vite build`, `test` = `TZ=Europe/London vitest run --no-file-parallelism --maxWorkers=1` (a fixed zone so date tests mean the same everywhere), `test:server`, `start` = `node server/server.mjs`), dependencies and versions as Notes for `react`, `react-dom`, `lucide-react`, `@fontsource-variable/inter`, dev `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `jsdom`, `typescript`, `vite`, `vitest`. `tsconfig.json` as Notes'. `vite.config.ts`: `base: '/'`, a dev proxy for `/api`, `/auth` to `TIDAL_SERVER` (default `http://localhost:8790`), test exclude `server/**`, `test/**`. `index.html`: `lang="en-GB"`, title "Tidal", `theme-color`, `viewport-fit=cover`, icon `/icon.svg`, `<div id="app">`, no inline script or style. `App.tsx` renders the header brand and "Tidal" for now. Tokens: the dark set from the mockups and a light set (your call within the light look of today's page), on `:root[data-theme]` with `auto` following `prefers-color-scheme`.
- [ ] **Step 5: A Vitest smoke test** (`src/App.test.tsx`): `App` renders the brand text "Tidal".
- [ ] **Step 6: Run** `nice -n 19 npm install`, `nice -n 19 npm run build`, `npm test`, `npm run test:server`. Expected: build writes `dist/index.html` and `dist/assets/*`; all tests pass.
- [ ] **Step 7: Commit**: "Build the page with Vite and TypeScript into dist, and serve it with an index fallback, long caching for hashed files and no inline script".

### Task 2: Types, the API client, dates and every number

**Files:**
- Create: `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/dates.ts`, `src/lib/stats.ts`, `src/lib/dates.test.ts`, `src/lib/stats.test.ts`, `src/lib/api.test.ts`

**Interfaces:**
- Produces `types.ts`: `Subject {id, name, color, createdAt?, updatedAt?, deletedAt?}`, `Exam {id, kind: 'exam'|'coursework', name, at, subjectId: string|null, location, durationMin: number|null, notes}`, `Session {id, subjectId, startTime, endTime, duration, source: string|null, detail: string|null}`, `Settings {dailyGoalMins, appearance: 'light'|'dark'|'auto', autoPauseMins, promptEnabled, promptAfterMins}`, `Timer {active, paused, subjectId: string|null, elapsedMs, source: string|null, detail: string|null, idle: boolean}`, `StudyState {rev, subjects, exams, sessions, timer, settings}`, `User` (Part 1's user: `id, username, displayName, email, role, status, createdAt, approvedAt, lastSeenAt, hasPassword, hasGoogle`), `Preview {totalSecs, todaySecs, goalSecs, week: {start, days: number[], goalDays}, streakDays, weeksActive}`, `AdminAccount = User & {totalSecs}`.
- Produces `api.ts`: `api<T>(method: string, path: string, body?: unknown): Promise<T>` (prefix `/api`, `credentials: 'same-origin'`, JSON body `{}` when none on non-GET); `class ApiError extends Error {status: number; accountStatus?: 'pending'|'declined'}`; `class SignedOutError extends ApiError` for any 401 except from `/login` and `/signup`; a network failure throws `OfflineError` with message "Can’t reach Tidal right now."
- Produces `dates.ts`: `dayKey(ms): string`, `parseDayKey(key): number`, `addDays(ms, n): number` (calendar days), `weekStart(ms): number` (Monday 00:00), `fmtClock(secs)`, `fmtShort(secs)`, `fmtGoal(mins)`, `fmtLongDate(ms)` ("Sunday 13 December"), `fmtWeekRange(weekStartMs, now)` ("7–13 Dec", "30 Nov – 6 Dec", year appended when not this year), `fmtMonth(ms)` ("December 2026"), `fmtShortDate(ms)` ("13 Dec"), `fmtWhen(ms)` ("Sun 13 Dec, 14:00"), `countdown(exam, now): {text, soon}` (rules in inventory §4.10, UK words: "Tomorrow", "in N days", "in N h", "in N min", "Now", "Past").
- Produces `stats.ts` (every function takes the state and `now`, adds the running timer's seconds where the inventory §4 says, and puts a session on the day it STARTED): `liveSecs`, `todaySecs`, `goalSecs`, `streak` (today's rule as now: 0 until today's goal is met), `bestStreak`, `week(state, weekStartMs, now): {days: number[], total, goalDays}`, `weeksActive`, `totalSecs`, `longestSession`, `daysStudied`, `dayMap`, `subjectTotals(state, fromMs, toMs, now)`, `byWeekday`, `month(state, monthStartMs, now): {days, total, average}`, `allWeeks(state, now): number[]` (week starts, newest first, no gaps).

- [ ] **Step 1: Failing tests.** In `dates.test.ts` pin every format above, including both clock changes (`dayKey` of 00:30 on 29 March 2026 and 00:30 on 25 October 2026; the test script fixes `TZ=Europe/London`), `fmtShort` of 0, 30, 2700, 7200, 3900 → `0m`, `30s`, `45m`, `2h`, `1h 5m`, and countdown's eight cases. In `stats.test.ts`: a fixture state with sessions across a week, a timed session from 23:30 to 00:30 (counts on its start day), a running timer, a deleted subject; assert today, streak (0 when today isn't met yet, 3 for three met days ending today), week days and goal days, weeks active (1 with no sessions), totals including live seconds, longest session, subject totals naming deleted subjects. In `api.test.ts` (mocked `fetch`): 401 on `/state` throws `SignedOutError`; 401 on `/login` throws a plain `ApiError` with the server's message; 403 with `status: 'pending'` sets `accountStatus`; a rejected fetch throws `OfflineError`.
- [ ] **Step 2: Run** `npm test -- src/lib`: fails.
- [ ] **Step 3: Implement** the three modules (port the inventory's rules; `Intl.DateTimeFormat('en-GB', …)` for names).
- [ ] **Step 4: Run**: passes.
- [ ] **Step 5: Commit**: "Add the page's types, API client, UK date formats and every study number, counting a session on the day it started".

### Task 3: The session store

**Files:**
- Create: `src/lib/store.ts`, `src/lib/theme.ts`, `src/lib/router.ts`, `src/lib/store.test.ts`, `src/lib/router.test.ts`

**Interfaces:**
- Produces `store.ts`: `type Phase = 'loading'|'signedOut'|'pending'|'declined'|'ready'|'offline'`; `type AppState = {phase, user: User|null, study: StudyState|null, syncedAt: number, toast: {id: number, text: string}|null, notice: string|null, selectedSubjectId: string|null}`; `useApp(): AppState` (`useSyncExternalStore`); `boot(): Promise<void>` (GET `/me` → 401 `signedOut`; user `pending`/`declined` → that phase; else GET `/state` → `ready`; network failure → `offline`); `mutate(method, path, body?): Promise<boolean>` (applies the whole state from the reply; on failure shows the error as a toast and returns false); `timer(action: 'start'|'pause'|'resume'|'stop', subjectId?)`; `signOut()`; `showToast(text)`; `elapsedSecs(now): number` (timer's `elapsedMs` plus time since `syncedAt` unless paused); `startLiveUpdates(): () => void` (poll `GET /state?rev=` every 5000 ms, on focus and on `visibilitychange`, only when `ready` and visible; a 401 anywhere → `signedOut` with `notice` "You were signed out."; a 403 `declined` → `declined`; network errors after boot → one toast "Can’t reach Tidal right now." per outage, keeping the last state; activity pings `POST /timer {action:'activity'}` at most every 30 s on `keydown pointerdown pointermove wheel touchstart scroll` while the timer is active and (running or idle-paused)); `useNow(intervalMs)` hook (re-renders on a timer only while something needs it).
- Produces `theme.ts`: `applyAppearance(a)` (sets `<html data-theme>`, `theme-color` meta, remembers it in `localStorage['tidal_appearance']` inside try/catch). `router.ts`: `usePath()`, `navigate(path)`, paths `'/'|'/stats'|'/exams'|'/settings'|'/admin'|'/map'`.

- [ ] **Step 1: Failing tests** (fake timers, mocked `fetch`): boot to each phase from the four `/me` answers; a poll that gets 401 → `signedOut` with notice "You were signed out." (Review Focus 1); a poll that gets a network error → one toast and the old state kept, then a good poll clears it (Review Focus 5); `{unchanged: true}` changes nothing; a new `rev` applies; a timer started elsewhere shows up after one poll (Review Focus 3); activity pings are throttled to one per 30 s and only while the timer runs or is idle-paused; `elapsedSecs` doesn't grow while paused.
- [ ] **Step 2: Run**: fails. **Step 3: Implement.** **Step 4: Run**: passes.
- [ ] **Step 5: Commit**: "Add the page's session store: boot, five-second polling, mutations, activity pings, sign-out handling and toasts".

### Task 4: Server additions for the page

**Files:**
- Modify: `server/server.mjs`, `server/http.mjs`, `server/stats.mjs`, `deploy/export-tidal-json.mjs`, `README.md`
- Test: `test/me.test.mjs`, `test/google.test.mjs`, `test/preview.test.mjs`, `test/signin.test.mjs`, `test/export-tidal-json.test.mjs`

**Interfaces:**
- Produces: `GET /api/auth-options` (no sign-in) → `{ google: boolean }`. `DELETE /api/me { confirm, currentPassword? }`: an account with a password needs `currentPassword`, checked and counted exactly as PATCH /me's (both lockouts; 403 `That isn't your current password.`; 429 when locked); an account without one needs a sign-in begun through Google in the last 10 minutes, else 403 `Sign in with Google again to delete your account.` (From the Part 1 final review, L177.) `setCookie(req, name, value, maxAgeSecs, path = '/')`; the Google flow cookie uses `Path=/auth/google/` (L124).

- [ ] **Step 1: Failing tests:** auth-options with and without Google set up; delete-own-account with no, wrong and right current password (and the lockout count), and for a Google-only account with a fresh and an 11-minute-old Google sign-in; the flow cookie's `Path=/auth/google/` (and the callback still reads it); then the Part 1 parked minors: the export never overwrites an earlier backup (names it `tidal.json.before-export-<YYYYMMDD-HHMMSS>`); a first start with unparseable JSON says `Could not read tidal.json: it isn't valid JSON; nothing was imported.` and quotes nothing from the file; `/api/preview` skips sessions whose start is outside years 1000 to 9999 or that aren't objects (no 500).
- [ ] **Step 2: Run**: fails. **Step 3: Implement.** Also in `README.md`: the export warning's cure (move `tidal.json` aside after an export not followed by a switch back), the rollback command means the backup the switch-over deploy printed (or deploy 692970c), the admin routes by name, and replace the paragraph saying the page lacks sign-up, admin and account screens with one line naming the new pages.
- [ ] **Step 4: Run** the touched server test files, then `npm run test:server` once.
- [ ] **Step 5: Commit**: "Tell the page whether Google sign-in is on, ask for proof before an account deletes itself, scope the Google flow cookie, and settle Part 1's parked items".

### Task 5: The front page, sign-in and creating an account

**Files:**
- Create: `src/pages/FrontPage.tsx`, `src/pages/SignInCard.tsx`, `src/pages/CreateAccount.tsx`, `src/components/PasswordField.tsx`, `src/components/IslandSlot.tsx`, `src/components/TodayCard.tsx`, `src/components/WeekStrip.tsx`, `src/components/TotalsCard.tsx`, `src/components/Ring.tsx`, tests beside them

**Interfaces:**
- Consumes: `api`, `boot`, `useApp`, Preview type, `fmtShort`.
- Produces: `TodayCard({todaySecs, goalSecs})`, `WeekStrip({days, goalSecs, todayIndex, onReview?})`, `TotalsCard({totalSecs, streakDays, weeksActive, islandsFinished?: number})` (islands row hidden until Part 3 passes a number), `IslandSlot({children?})` (the island card's frame: sea-blue panel at the mockup's size; without children it shows "The island journey arrives in the next part of the build." in muted text), `PasswordField({value, onChange, autoComplete, label, id})` (Show/Hide text toggle with `aria-pressed` and `aria-label` "Show password"/"Hide password").
- The front page layout is the `landing.html` board: header (brand; "Sign in" and "Create an account" buttons that scroll to and focus the sign-in card), eyebrow "Live preview · read only" with the green dot, title "Tidal", row one the island slot (2 columns) and the sign-in card, row two Today, This week, totals (from `/api/preview`, refreshed every 30 s while visible; "Review" link hidden). Part 3 adds the journey strip below.
- Sign-in card ("Track your own study", "Time your study and grow your own islands. New accounts are approved by hand."): "Continue with Google" only when `/api/auth-options` says so (a link to `/auth/google/start`), "or", Username, Password (PasswordField), "Sign in"; "New here? Create an account" switches the card to Create an account: Username (3 to 24 letters, digits, dots, dashes or underscores, shown as help text), Display name (optional), Password (8 to 200 characters), "Create account", "Already have an account? Sign in". Errors show the server's message under the button. A refused sign-in clears the password field and focuses it. Success calls `boot()`.
- Messages from the address bar (shown once in the card, then removed from the address with `history.replaceState`): `?signin=failed` "Google sign-in didn't work. Try again.", `?signin=declined` "This account was not approved.", `?signin=closed` "Sign-ups are closed for now.", and when signed in `?google=linked` "Google is linked to your account.", `?google=failed` "Couldn't link that Google account. It may already be linked to another account.", `?google=stale` "For your security, sign in again before linking Google." (the last three as toasts on Settings, Task 11).

- [ ] **Step 1: Failing tests:** the preview numbers render from a mocked `/api/preview` and nothing else is fetched (no `/api/state`, no subjects or exams in the DOM); the Google button appears only when auth-options says so; a refused sign-in shows the message, clears and focuses the password; Create an account posts `{username, displayName, password}` to `/api/signup` and boots; each `?signin=` message shows once and is removed from the address; PasswordField toggles type and aria.
- [ ] **Step 2: Run**: fails. **Step 3: Implement** to the `landing.html` board. **Step 4: Run**: passes; `npm run build` passes.
- [ ] **Step 5: Commit**: "Add the front page: the live preview, sign-in with Google or a password, and creating an account".

### Task 6: Waiting and declined

**Files:**
- Create: `src/pages/WaitingCard.tsx`, `src/pages/WaitingCard.test.tsx`; Modify: `src/pages/FrontPage.tsx`, `src/App.tsx`

**Interfaces:**
- The front page shows `WaitingCard` in the sign-in card's place for `phase === 'pending'` (the `pending.html` board): clock icon, the Global Constraints copy with the display name, and "Sign out". For `declined`: "This account was not approved." and "Sign out".
- While pending, `GET /api/me` every 30 s while visible; on `approved` call `boot()` (Summary opens with no reload); on `declined` switch to the declined card.

- [ ] **Step 1: Failing tests:** the exact waiting copy with the display name; Sign out posts `/api/logout` and returns to the sign-in card; with fake timers, `/me` answering `approved` on the second check opens Summary, `declined` shows the declined card (Review Focus 2).
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Show waiting and declined accounts their card on the front page, with sign-out, and open Summary as soon as an account is approved".

### Task 7: The signed-in shell

**Files:**
- Create: `src/components/Header.tsx`, `src/components/TabBar.tsx`, `src/components/Sheet.tsx`, `src/components/Alert.tsx`, `src/components/Toast.tsx`, `src/components/Card.tsx`, `src/components/Stepper.tsx`, `src/components/Segmented.tsx`, tests; Modify: `src/App.tsx`, `src/styles/app.css`

**Interfaces:**
- `Header`: brand (to `/`), pill navigation Summary, Stats, Exams, Settings (the mockup's style; hidden ≤ 640px), the live pill while the timer runs (`mm:ss`, "Paused" when paused; links to Summary), and an account button (initial of the display name) opening a menu: the name and username, "Settings", "Admin" (admin only, with the waiting count as a badge when above 0), "Sign out".
- `TabBar` (≤ 640px): Summary, Stats, Exams, Settings with lucide icons, safe-area padding.
- `Sheet({title, left?, right?, onClose, children})` (centred card ≤ 560px; bottom sheet ≤ 640px; Escape and a click on the scrim close it; focus moves into it and back to the opener on close); `Alert({title, message?, confirmLabel, danger?, onConfirm, onCancel})`; `Toast` (one at a time, 4 s, `role="status"`).
- Document title: "Tidal", or `mm:ss · Tidal` / `Paused · Tidal` while the timer is on. Space (when nothing is focused, no sheet open) starts, pauses or resumes the timer.
- Unknown paths go to `/`; `/admin` for a non-admin goes to `/`.

- [ ] **Step 1: Failing tests:** nav highlights the current path; Admin only for the admin; the badge count; Escape closes a sheet and focus returns; Space toggles the timer only when nothing is focused; the document title follows the timer. A layout test (jsdom with `window.innerWidth = 360` is not enough for CSS, so assert the classes and the tab bar's presence) plus the controller's phone screenshot for Review Focus 4.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Add the signed-in shell: top navigation, the phone tab bar, the account menu, sheets, alerts, toasts and the Space key".

### Task 8: Summary

**Files:**
- Create: `src/pages/Summary.tsx`, `src/components/TimerCard.tsx`, `src/components/ExamsCard.tsx`, `src/components/SubjectsCard.tsx`, `src/sheets/WeekSheet.tsx`, `src/sheets/SessionSheet.tsx`, tests

**Interfaces:**
- Layout C exactly as `summaryC.html` / `c.png` and `phone.html` / `p1.png`: eyebrow `fmtLongDate(now)` upper-case, title "Summary"; island slot (2 columns; Part 3 fills it); `TimerCard` (title "Timer"; the right-hand note is the status from inventory §1.1 while running, "Paused · no activity" when idle, empty otherwise until Part 3 adds "Counts towards <island>"; big `fmtClock` digits; subject chips; End and Start/Pause/Resume as inventory §1.1; "Press Space to start|pause|resume"; "Add a session" link opening `SessionSheet`, or the new-subject sheet when there are no subjects; "Add a subject in Settings to start tracking." with none); `TodayCard` (live, "Goal reached" or "N to go" under the value); `WeekStrip` for this week with "Review" opening `WeekSheet`, "studied" and "goal days" line as the mockup; `TotalsCard` (total, streak, weeks active); `ExamsCard` (2 columns; up to 5 upcoming, countdowns refreshed every 30 s, "All" to `/exams`, empty "Nothing coming up."); `SubjectsCard` ("This week", bars, "none yet" for zero; hidden with no subjects, as today).
- `WeekSheet` and `SessionSheet`: inventory §2.1 and §2.4 (validation messages as listed there).

- [ ] **Step 1: Failing tests:** the cards' order and spans; the timer flow start → pause → resume → stop posting the inventory's bodies; chips disabled while running; Today and the timer digits tick once a second while running and freeze when paused; with fake timers, a running timer from 23:59:30 to 00:00:30 moves Today to the new day (Review Focus 3); the session sheet's five validation messages; the week sheet's numbers for a fixture week.
- [ ] **Step 2–4: Run, implement, run;** `npm run build` passes.
- [ ] **Step 5: Commit**: "Add Summary in layout C: the timer, today, this week, totals, exams and coursework, and subjects, with the week and add-session sheets".

### Task 9: Stats

**Files:** Create: `src/pages/Stats.tsx`, `src/pages/Stats.test.tsx`

**Interfaces:**
- Inventory §1.4 in the new card style on the three-column grid: four highlights (Total time, Days studied, Best streak, Longest session) as one row of four on desktop, two by two below 880px; the calendar card (2 columns) with the day detail and its session list (delete × only on hand-added sessions, with the alert from inventory §2.5 in UK date form); Subjects (all time, with shares) and By weekday; All weeks list opening `WeekSheet`.

- [ ] **Step 1: Failing tests:** month navigation limits; a day's detail lists its sessions with the right source words ("Added by hand", "Notes", "GetFlashed", "Tidal"); deleting a hand-added session posts `DELETE /sessions/:id` after the alert; timed sessions have no delete; "Pick a day to see what you studied." when another month is shown; best streak and longest session from the fixture.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Add Stats: highlights, the calendar with each day's sessions, subjects all time, by weekday and every week".

### Task 10: Exams and coursework

**Files:** Create: `src/pages/Exams.tsx`, `src/sheets/ExamSheet.tsx`, tests

**Interfaces:**
- Inventory §1.2 and §2.3: upcoming list, past entries behind "Show N past entries", "Add entry", the sheet with Exam/Coursework, Name, Subject, Date and time / Due, Length (minutes), Location, Notes, the draft kept across a refused save, "Delete entry" with "It’s removed from GetFlashed too." Title "Exams and coursework".

- [ ] **Step 1: Failing tests:** new and edit post the inventory's body; a refused save keeps the draft and shows the toast; coursework hides Length and Location; past toggle copy with singular and plural; delete via the alert.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Add the Exams and coursework page and its entry sheet".

### Task 11: Settings and your account

**Files:** Create: `src/pages/Settings.tsx`, `src/sheets/SubjectSheet.tsx`, tests

**Interfaces:**
- Sections in this order, each a card on a 680px column: Daily goal, Auto-pause, Study question, Appearance (all as inventory §1.5 and §5, footers kept, "colour" spelt the British way); Subjects (rows and `SubjectSheet` as inventory §2.2, 12 colours, delete alert copy kept); Account: display name and email (save with PATCH `/me`), password (change: current, new with PasswordField; for an account with no password: "Set a password", and when the server answers `Sign in with Google again to set a password.` show that with a "Sign in with Google" link to `/auth/google/start`), Google ("Link Google" to `/auth/google/start?link=1` when not linked; "Remove Google" when linked, asking for the current password in an alert-style sheet; hidden when Google isn't set up), "Sign out"; Data: "Clear all session data" in a sheet that needs "clear" typed (the confirm button disabled until it is), footer "Your subjects and settings are kept. Your island progress starts again."; Delete account: a sheet needing the username typed and the current password (or, for a Google-only account, the server's re-sign-in answer handled like the password one), then the front page with the toast "Your account has been deleted."
- `?google=linked|failed|stale` toasts here (copy in Task 5).

- [ ] **Step 1: Failing tests:** each stepper's limits and the PATCH it sends; appearance applies at once and survives a reload (localStorage); changing the password posts `{currentPassword, newPassword}` and shows the server's message on refusal; the Google-only set-password path shows the re-sign-in link on 403; Remove Google sends `{currentPassword}`; clear-all is disabled until "clear" is typed and sends `{confirm: 'clear'}`; delete account sends `{confirm, currentPassword}` and lands on the front page with the toast.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Add Settings with the account controls: name, email, password, Google, clearing sessions and deleting the account".

### Task 12: The admin panel

**Files:** Create: `src/pages/Admin.tsx`, `src/pages/Admin.test.tsx`

**Interfaces:**
- Spec §6.1, over `GET /api/admin/accounts` (`{accounts: AdminAccount[], accountLimit}`), `POST /api/admin/accounts/:id/approve|decline`, `POST /api/admin/accounts/:id/reset-password` (`{temporaryPassword}`), `DELETE /api/admin/accounts/:id`, `GET|PATCH /api/admin/config` (`{accountLimit, adminHandAddedCount}`).
- Cards: "Waiting for approval" (name, username, how they sign up, when; Approve, Decline; empty "No one is waiting."), "Accounts" (name, username, Password and/or Google, status, created, last used ("never" when null), total hours; Reset password and Delete on each row except the admin's own; on phones each account is a stacked row, not a table), "Limits" (account limit stepper 1 to 1000 with the count in use, and the switch "Count my hand-added sessions towards my islands").
- Reset password shows the temporary password once in a sheet with "Copy" and the line "It won't be shown again."; Delete asks in an alert naming the account ("Their study data goes too.").

- [ ] **Step 1: Failing tests:** the queue and accounts render from a fixture; approve moves an account out of the queue; reset shows the password once; delete after the alert; limit and switch send PATCH `/admin/config`; a non-admin can't reach `/admin`.
- [ ] **Step 2–4: Run, implement, run.**
- [ ] **Step 5: Commit**: "Add the admin panel: the sign-up queue, every account, password resets, deletes, the account limit and the hand-added switch".

### Task 13: Updating the preview, and the README

**Files:** Create: `deploy/update-preview.sh`; Modify: `README.md`

**Interfaces:**
- `deploy/update-preview.sh` run on CT 109 from a checkout: refuses a dirty tree; `nice -n 19 npm ci` (only when `package-lock.json` changed since the last run, recorded in `.preview-lock-hash`, git-ignored) and `nice -n 19 npm run build`; copies `dist/`, `server/`, `deploy/`, `package.json` to `websites:/opt/tidal-next` with `tar` over `ssh` (never touching `/var/lib/tidal-next`); `systemctl restart tidal-next`; waits for `curl http://127.0.0.1:8791/api/preview` to answer 200 (20 s at most) and prints the commit it put there, or exits non-zero with the last 20 journal lines.
- README: the page's set-up (`npm install`, `npm run dev` against a server, `npm run build`, both test commands), the build step the live deploy will need (`bench/deploy.sh` must run `npm ci && npm run build` and ship `dist/`; the bench lives outside this repo and is changed at the switch-over), and the preview script.

- [ ] **Step 1:** Write the script; check it with `bash -n` and `shellcheck` if present. Do not run it (the controller runs it).
- [ ] **Step 2:** README changes; check every command named exists in `package.json`.
- [ ] **Step 3: Commit**: "Add a script that builds the page and updates the LAN preview, and document the page's set-up".

---

## After the tasks (controller)

After each completed task the controller pushes `rebuild` to GitHub. From Task 8 on (when the signed-in pages work), the controller also runs `deploy/update-preview.sh` and checks the preview with screenshots at 1280px and 390px before telling Nathaniel. The final whole-branch review runs on the most capable model.
