# Tidal Rebuild Part 1: Server, Accounts and Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Tidal's server onto SQLite with real accounts (username and password, or Google), sign-up with admin approval, an admin API, a public preview API and an ntfy push per sign-up, while Nathaniel's data, the current page and the Notes and GetFlashed sync keep working.

**Architecture:** The server stays a package-free Node program, split from one file into focused modules under `server/`. Each account's study data stays the same JSON-shaped document the current code works on (subjects, sessions, exams, timer, settings, sync links), now stored per account in SQLite and passed to the existing logic as a parameter instead of a global. Accounts, sign-in sessions, Google identities and settings are proper tables. On first start the server creates the admin account and imports `tidal.json` into it.

**Tech Stack:** Node 24 in production (22.13+ for tests: CT 109 and GitHub run 22), `node:sqlite` (`DatabaseSync`), `node:crypto` (scrypt, RS256 verify, HMAC), `node:http`, global `fetch`, `node:test`. No npm packages.

**Spec:** `docs/superpowers/specs/2026-12-10-tidal-rebuild-design.md` (sections 3, 6, 7, 9 and 10 are this plan's; parts 2 and 3 get their own plans).

## Global Constraints

- No npm packages in the server. Only Node built-ins.
- Data lives in `TIDAL_DATA` (`/var/lib/tidal` live): new file `tidal.db`. `tidal.json` and `auth.json` are never written or deleted by the new code (they stay as the backup).
- Usernames: 3 to 24 characters, letters, digits, `.`, `_`, `-`, unique ignoring case.
- Passwords: 8 to 200 characters, stored as scrypt hashes.
- Sign-in cookie: name `tidal`, `HttpOnly`, `SameSite=Lax`, `Secure` behind HTTPS (as now: `x-forwarded-proto` or `cf-visitor`), lifetime 90 days, sliding.
- Account limit: 100 accounts that are waiting or approved (admin included), changeable by the admin.
- Waiting message for the API: `Waiting for approval.`; declined: `This account was not approved.`; sign-ups closed: `Sign-ups are closed for now.`
- Hidden from the public preview, never sent to visitors: subjects, exams, sessions, timer state, settings other than the goal.
- Interface and error text in British English.
- Time zone for day boundaries on the server: `TIDAL_TIME_ZONE`, default `Europe/London`.
- CT 109 rules for every build and test: check `cat /proc/loadavg` first and wait if the first number is above 3; run tests as `nice -n 19 timeout 600 ~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1 <files>`; one suite at a time; no repeated runs; no equality asserts on large objects.
- Commits: one sentence in plain English describing the change (the repo's style), ending with the attribution line the session gives.

## Review Focus

- **Approval while signed in:** a waiting person who is approved must get their data on the very next request with the same cookie, with no sign-out. Status is read from the database on every request, never kept in the cookie. (Test in Task 6.)
- **Username case and spaces:** ` Nathaniel ` and `nathaniel` are the same account at sign-in, and a second sign-up as `NATHANIEL` is refused. (Test in Task 2.)
- **Notes and GetFlashed writing at the same time as the page:** parallel changes to the admin's data must never lose one another. Each account's changes run one at a time. (Test in Task 5.)
- **Day boundaries:** a session started at 23:30 London time counts on that day, on BST and GMT dates alike, in the preview's today, week and streak. (Test in Task 10.)
- **Google callback abuse:** a wrong, missing, reused or expired `state`, or a token for another audience, must sign nobody in. (Test in Task 8.)

---

## File Structure

| File | Responsibility |
|---|---|
| `server/config.mjs` | Read and check environment settings into one object |
| `server/http.mjs` | `send`, `readJson`, `fail`, cookies, client address, security headers (moved out of `server.mjs`) |
| `server/db.mjs` | Open `tidal.db`, create and upgrade the schema, the small `config` key-value table |
| `server/passwords.mjs` | scrypt hashing and checking, password rules |
| `server/accounts.mjs` | Users: usernames, create, find, list, status changes, delete, limit |
| `server/login-sessions.mjs` | Sign-in tokens: start, look up (sliding expiry), end |
| `server/limits.mjs` | Wrong-password lockouts and sign-up rate limits |
| `server/study.mjs` | Today's study logic, unchanged in behaviour, as functions over a state object |
| `server/store.mjs` | Each account's study state: load, cache, one-at-a-time changes, save |
| `server/stats.mjs` | Day keys in a time zone, and the preview summary |
| `server/google.mjs` | Google sign-in: PKCE, start URL, code exchange, ID token check |
| `server/notify.mjs` | ntfy push on sign-up |
| `server/server.mjs` | Startup (admin and import), routes |
| `test/helpers.mjs` | Start a real server for tests; now signs in with a username and can read `tidal.db` |
| `test/*.test.mjs` | Existing suites (updated helpers only) plus new suites per task |
| `index.html` | Only: the sign-in form gains a username field; "Clear all" sends its confirmation |

### Task 1: Settings and the database

**Files:**
- Create: `server/config.mjs`, `server/db.mjs`
- Modify: `package.json` (`"test": "node --test --test-concurrency=1 test/*.test.mjs"`, `"engines": { "node": ">=22.13" }`)
- Test: `test/foundation.test.mjs`

**Interfaces:**
- Produces: `loadConfig(env): Config` with `Config = { dataDir, port, host, adminUsername, bootstrapPassword, syncKey, publicUrl, flashcardsUrl, timeZone, google: null | { clientId, clientSecret, authUrl, tokenUrl, certsUrl, flowMs }, ntfy: null | { url, token } }`. Environment names: `TIDAL_DATA`, `PORT`, `HOST`, `TIDAL_ADMIN_USERNAME`, `TIDAL_PASSWORD`, `TIDAL_SYNC_KEY`, `TIDAL_PUBLIC_URL`, `FLASHCARDS_PUBLIC_URL`, `TIDAL_TIME_ZONE`, `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET`, `TIDAL_GOOGLE_AUTH_URL`, `TIDAL_GOOGLE_TOKEN_URL`, `TIDAL_GOOGLE_CERTS_URL`, `TIDAL_GOOGLE_FLOW_MS`, `TIDAL_NTFY_URL`, `TIDAL_NTFY_TOKEN`. Defaults: data `<repo>/data`, port 8790, host `127.0.0.1`, admin username `nathaniel`, time zone `Europe/London`, Google flow lifetime 600000 ms, Google URLs `https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, `https://www.googleapis.com/oauth2/v3/certs`. Trailing slashes are trimmed from URLs.
- Produces: `openDatabase(file): DatabaseSync` (WAL, `foreign_keys=ON`, `PRAGMA user_version = 1`), `getSetting(db, key, fallback): string`, `setSetting(db, key, value): void`.
- Schema version 1:
  - `users(id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, email TEXT, role TEXT NOT NULL CHECK (role IN ('admin','user')), status TEXT NOT NULL CHECK (status IN ('pending','approved','declined')), password_hash TEXT, created_at INTEGER NOT NULL, approved_at INTEGER, last_seen_at INTEGER)`
  - `identities(provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, email TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (provider, subject))`
  - `login_sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`
  - `user_state(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, rev INTEGER NOT NULL, json TEXT NOT NULL)`
  - `config(key TEXT PRIMARY KEY, value TEXT NOT NULL)`

- [ ] **Step 1: Write the failing tests**

```js
test('loadConfig applies the defaults', () => {
  const c = loadConfig({})
  assert.equal(c.port, 8790); assert.equal(c.adminUsername, 'nathaniel'); assert.equal(c.timeZone, 'Europe/London')
  assert.equal(c.google, null); assert.equal(c.ntfy, null)
})
test('loadConfig refuses bad settings', () => {
  assert.throws(() => loadConfig({ TIDAL_SYNC_KEY: 'short' }), /at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_GOOGLE_CLIENT_ID: 'x' }), /Google sign-in needs TIDAL_GOOGLE_CLIENT_ID, TIDAL_GOOGLE_CLIENT_SECRET and TIDAL_PUBLIC_URL/)
  assert.throws(() => loadConfig({ TIDAL_TIME_ZONE: 'Mars/Base' }), /not a time zone/)
})
test('openDatabase creates the schema once and keeps data', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tidal-db-')), 'tidal.db')
  const db = openDatabase(file); setSetting(db, 'account_limit', '100'); db.close()
  const again = openDatabase(file)
  assert.equal(getSetting(again, 'account_limit', '0'), '100')
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 1)
})
```

- [ ] **Step 2: Run them and watch them fail** — `nice -n 19 timeout 600 ~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1 test/foundation.test.mjs`. Expected: FAIL, the modules don't exist.
- [ ] **Step 3: Implement `server/config.mjs` and `server/db.mjs`** to the interfaces above. A time zone is valid when `new Intl.DateTimeFormat('en-GB', { timeZone })` doesn't throw.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** — "Add the settings reader and the SQLite database for the rebuild".

### Task 2: Passwords and accounts

**Files:**
- Create: `server/errors.mjs`, `server/passwords.mjs`, `server/accounts.mjs`
- Test: `test/accounts.test.mjs`

**Interfaces:**
- Consumes: `openDatabase`, `getSetting`, `setSetting` (Task 1).
- Produces: `errors.mjs`: `class HttpError extends Error { status; extra }` and `fail(status, message, extra = {}): never`.
- Produces: `checkPassword(password): string | null` returning `Use a password of at least 8 characters.` or `Use a password of at most 200 characters.`; `hashPassword(password): Promise<string>` giving `scrypt$16384$8$1$<salt>$<hash>` (16-byte salt, 32-byte key, base64url); `verifyPassword(password, stored | null): Promise<boolean>` (timing-safe; `false` for `null`).
- Produces: `User = { id, username, displayName, email, role, status, createdAt, approvedAt, lastSeenAt, hasPassword, hasGoogle }` and:
  - `normaliseUsername(raw): { username, key } | null` (trimmed; `key` is lower case)
  - `createUser(db, { username, displayName?, email?, passwordHash?, role = 'user', status = 'pending', now }): User` — 400 `Usernames are 3 to 24 letters, digits, dots, dashes or underscores.`, 409 `That username is taken.`; `displayName` defaults to the username
  - `findUser(db, id)`, `findUserByUsername(db, raw)`, `passwordHashOf(db, id)`, `listUsers(db)` (admin first, then newest first)
  - `setStatus(db, id, status, now): User` (sets `approvedAt` when approved)
  - `deleteUser(db, id)` — 403 `The admin account can't be deleted.`
  - `setPasswordHash(db, id, hash)`, `updateProfile(db, id, { displayName?, email? }): User` (display name 1 to 60 characters; email `''` clears, else must match `/^[^\s@]+@[^\s@]+$/`, at most 200)
  - `countActiveAccounts(db)` (waiting plus approved), `accountLimit(db)` (setting `account_limit`, default 100), `setAccountLimit(db, n)` (whole number 1 to 1000)
  - `usernameFromEmail(db, email): string` (local part, lower case, only allowed characters, at most 20, padded to `user` when under 3, then 2 to 4 digits added until free)
  - `findUserByIdentity(db, provider, subject)`, `linkIdentity(db, userId, provider, subject, email, now)` — 409 `That Google account is already linked to another account.`

- [ ] **Step 1: Write the failing tests**

```js
test('usernames ignore case and surrounding spaces', () => {
  assert.deepEqual(normaliseUsername(' Nathaniel '), { username: 'Nathaniel', key: 'nathaniel' })
  for (const bad of ['ab', 'a b c', 'x'.repeat(25), 'sam!', '', 5]) assert.equal(normaliseUsername(bad), null)
})
test('the same username in another case is refused', async () => {
  createUser(db, { username: 'Sam', now: 1 })
  assert.throws(() => createUser(db, { username: 'SAM', now: 2 }), (e) => e.status === 409)
  assert.equal(findUserByUsername(db, ' sam ').username, 'Sam')
})
test('passwords hash and check', async () => {
  const a = await hashPassword('correct horse'), b = await hashPassword('correct horse')
  assert.notEqual(a, b); assert.match(a, /^scrypt\$16384\$8\$1\$/)
  assert.equal(await verifyPassword('correct horse', a), true)
  assert.equal(await verifyPassword('wrong horse', a), false)
  assert.equal(await verifyPassword('x', null), false)
  assert.equal(checkPassword('short'), 'Use a password of at least 8 characters.')
  assert.equal(checkPassword('a'.repeat(201)), 'Use a password of at most 200 characters.')
})
test('approval sets the time; the admin cannot be deleted', () => {
  const u = createUser(db, { username: 'pending1', now: 5 })
  assert.equal(setStatus(db, u.id, 'approved', 9).approvedAt, 9)
  const admin = createUser(db, { username: 'boss', role: 'admin', status: 'approved', now: 1 })
  assert.throws(() => deleteUser(db, admin.id), (e) => e.status === 403)
})
test('the account limit counts waiting and approved accounts only', () => {
  createUser(db, { username: 'one1', now: 1 }); createUser(db, { username: 'two2', status: 'approved', now: 1 })
  setStatus(db, createUser(db, { username: 'three', now: 1 }).id, 'declined', 2)
  assert.equal(countActiveAccounts(db), 2); assert.equal(accountLimit(db), 100)
})
test('usernameFromEmail gives a free, valid username', () => {
  createUser(db, { username: 'sam.kx', now: 1 })
  const name = usernameFromEmail(db, 'Sam.K+x@gmail.com')
  assert.match(name, /^sam\.kx\d{2,4}$/); assert.ok(normaliseUsername(name))
})
```

- [ ] **Step 2: Run them and watch them fail** — `nice -n 19 timeout 600 ~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1 test/accounts.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the three modules** to the interfaces. Use `crypto.scrypt` with `{ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }`.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** — "Add accounts with scrypt passwords and username rules".

### Task 3: Sign-in sessions and lockouts

**Files:**
- Create: `server/login-sessions.mjs`, `server/limits.mjs`
- Test: `test/login-sessions.test.mjs`

**Interfaces:**
- Consumes: `findUser` (Task 2).
- Produces: `SESSION_DAYS = 90`; `startSession(db, userId, now): string` (32 random bytes, base64url; stores the SHA-256 hex; keeps the newest 50 per account); `sessionUser(db, token, now): User | null` (expired rows are deleted; when `last_seen_at` is over an hour old, moves `last_seen_at` and `expires_at` on and sets the account's `last_seen_at`); `endSession(db, token)`; `endAllSessions(db, userId, exceptToken = null)`.
- Produces: `createLockout({ windowMs = 900000, softLimit = 5, capMs = 3600000 })` with `fail(key, now)`, `clear(key)`, `wait(key, now): number` (the current server's maths: after `softLimit` failures in the window, wait `min(capMs, 60000 * 2 ** (failures - softLimit))` from the last failure); `createRateLimit({ windowMs, max })` with `take(key, now): boolean`.

- [ ] **Step 1: Write the failing tests**

```js
const DAY = 86400000
test('a session lasts 90 days from its last use', () => {
  const token = startSession(db, user.id, 0)
  assert.equal(sessionUser(db, token, 89 * DAY).id, user.id)    // used: now lasts to day 179
  assert.equal(sessionUser(db, token, 178 * DAY).id, user.id)   // used: now lasts to day 268
  assert.equal(sessionUser(db, token, 269 * DAY), null)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM login_sessions').get().n, 0)
})
test('ending one session or all of them', () => {
  const a = startSession(db, user.id, 0), b = startSession(db, user.id, 0)
  endSession(db, a); assert.equal(sessionUser(db, a, 1), null); assert.ok(sessionUser(db, b, 1))
  const c = startSession(db, user.id, 0); endAllSessions(db, user.id, c)
  assert.equal(sessionUser(db, b, 1), null); assert.ok(sessionUser(db, c, 1))
})
test('only the newest 50 sessions are kept', () => {
  const tokens = Array.from({ length: 52 }, (_, i) => startSession(db, user.id, i))
  assert.equal(sessionUser(db, tokens[0], 100), null); assert.ok(sessionUser(db, tokens[51], 100))
})
test('lockout waits double after five failures, up to an hour', () => {
  const lock = createLockout()
  for (let i = 0; i < 4; i++) lock.fail('k', 1000)
  assert.equal(lock.wait('k', 1000), 0)
  lock.fail('k', 1000); assert.equal(lock.wait('k', 1000), 60000)
  lock.fail('k', 1000); assert.equal(lock.wait('k', 1000), 120000)
  lock.clear('k'); assert.equal(lock.wait('k', 1000), 0)
})
test('a rate limit allows max per window', () => {
  const limit = createRateLimit({ windowMs: 1000, max: 5 })
  for (let i = 0; i < 5; i++) assert.equal(limit.take('ip', 0), true)
  assert.equal(limit.take('ip', 10), false); assert.equal(limit.take('ip', 1001), true)
})
```

- [ ] **Step 2: Run them and watch them fail** — same command with `test/login-sessions.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both modules** to the interfaces.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** — "Add sign-in sessions with sliding expiry, and lockouts and rate limits".

### Task 4: The study logic as functions over one account's state

**Files:**
- Create: `server/study.mjs` (moved from `server/server.mjs` lines 81 to 629, behaviour unchanged)
- Test: `test/study.test.mjs`

**Interfaces:**
- Consumes: `fail` (Task 2).
- Produces (every function takes the account's state `s` first and changes it in place; `now` is passed in, never read inside):
  - `emptyState(now): State` — today's defaults (`rev 0`, subjects, exams, links, removing, ignored, sessions, idle timer, settings `{ dailyGoalMins: 120, appearance: 'light', autoPauseMins: 10, promptEnabled: true, promptAfterMins: 2 }`, `promptSnoozedUntil: 0`) plus `goalHistory: [{ at: now, mins: 120 }]` and `importedAt: null`
  - `normaliseState(saved, now): State` — today's `openStorage` merge, plus `goalHistory = [{ at: now, mins: settings.dailyGoalMins }]` when missing; a running timer gets `lastActivity = now`
  - `addSubject(s, name, color, at)`, `updateSubject(s, id, body, now)`, `deleteSubject(s, id, now)`
  - `reconcile(s, app, body, now): { actions, changed }`, `reconcileExams(s, body, now): { actions, changed }`
  - `createExam(s, body, now)`, `updateExam(s, id, body, now)`, `deleteExam(s, id, now)`
  - `addManualSession(s, body, now)`, `deleteSession(s, id)`, `clearSessions(s)`
  - `timerAction(s, action, subjectId, { source, detail }, now)`, `noteActivity(s, now): boolean`, `pauseIfIdle(s, now): boolean`
  - `appTimerState(s, app, { publicUrl, flashcardsUrl }, now)`, `appTimerAction(s, app, body, now)`
  - `updateSettings(s, body, now)` — today's checks, and a changed `dailyGoalMins` appends `{ at: now, mins }` to `s.goalHistory`
  - `publicState(s, now)` — today's reply shape

- [ ] **Step 1: Write the failing tests**

```js
test('start then stop records the elapsed time', () => {
  const s = emptyState(0); const subject = addSubject(s, 'Maths', null, 0)
  timerAction(s, 'start', subject.id, {}, 1000); timerAction(s, 'stop', null, {}, 61000)
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].duration, 60); assert.equal(s.sessions[0].source, null)
})
test('a session under 10 seconds is not kept', () => {
  const s = emptyState(0); const subject = addSubject(s, 'Maths', null, 0)
  timerAction(s, 'start', subject.id, {}, 0); timerAction(s, 'stop', null, {}, 9000)
  assert.equal(s.sessions.length, 0)
})
test('a goal change is recorded with its time', () => {
  const s = emptyState(0); updateSettings(s, { dailyGoalMins: 90 }, 5)
  assert.deepEqual(s.goalHistory.at(-1), { at: 5, mins: 90 })
  assert.throws(() => updateSettings(s, { dailyGoalMins: 10 }, 6), (e) => e.status === 400)
})
test('normaliseState keeps a running timer and adds goalHistory', () => {
  const s = normaliseState({ timer: { active: true, paused: false, subjectId: 'x', startedAt: 1, runningSince: 1, accumulated: 0 } }, 50)
  assert.equal(s.timer.active, true); assert.equal(s.timer.lastActivity, 50); assert.deepEqual(s.goalHistory, [{ at: 50, mins: 120 }])
})
```

- [ ] **Step 2: Run them and watch them fail** — same command with `test/study.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Move the logic into `server/study.mjs`.** Replace the global `db` with the parameter `s` and every `Date.now()` with `now`; keep every message and status. `server/server.mjs` is not switched over until Task 5.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Commit** — "Move the study logic into functions over one account's state".

### Task 5: Switch the server over: accounts, per-account data, first-start import

**Files:**
- Create: `server/http.mjs` (moved from `server.mjs`: `send`, `readJson`, cookie reading, `addressOf`, `isHttps`, `SECURITY_HEADERS`, `CONTENT_SECURITY_POLICY`), `server/store.mjs`
- Rewrite: `server/server.mjs` (startup and routes only)
- Modify: `test/helpers.mjs`, `index.html` (`viewLogin`, around line 2220)
- Test: `test/signin.test.mjs`; the existing suites must pass with only `helpers.mjs` changed

**Interfaces:**
- Consumes: everything from Tasks 1 to 4.
- Produces: `http.mjs`: `send(res, status, body, headers = {})`, `readJson(req, limit)`, `cookieValue(req, name): string`, `setCookie(req, name, value, maxAgeSecs): string` (the `Set-Cookie` value, `Path=/; HttpOnly; SameSite=Lax`, plus `Secure` behind HTTPS), `addressOf(req)`, `isHttps(req)`.
- Produces: `createStore(db)` returning `{ get(userId): State, create(userId, state): void, change(userId, fn): Promise<T>, maybeChange(userId, fn): Promise<T>, forEach(fn): void }`. `change` runs `fn(s)` after every earlier change for that account has finished, then adds 1 to `rev` and saves. `maybeChange` saves only when `fn` returns `{ changed: true, value }` and resolves to `value`. States are cached in memory once loaded; `forEach` visits every approved account's state (all are loaded at startup).
- Produces these routes (everything under `/api` other than sign-up, sign-in and the preview needs a signed-in account; JSON bodies only, as now):
  - `POST /api/signup { username, password, displayName? }` → `200 { status: 'pending', user: User }` and a sign-in cookie
  - `POST /api/login { username, password }` → `200 { status, user: User }` and a cookie; wrong details `401 Wrong username or password.` (after the current 400 ms delay); declined `403 This account was not approved.`
  - `GET /api/me` → `{ user: User }`; `POST /api/logout`
  - Every current study route, unchanged in shape, acting on the signed-in account's state. A waiting account gets `403 { error: 'Waiting for approval.', status: 'pending' }`.
  - `/internal/*` unchanged, acting on the admin's state.
- Startup: open `<dataDir>/tidal.db`. When there is no admin: stop with `Set TIDAL_PASSWORD to the admin password (8+ characters) for the first start.` unless `bootstrapPassword` is 8+ characters; create the admin (`role 'admin'`, `status 'approved'`, `config.adminUsername`); its state is `normaliseState(tidal.json)` with `importedAt = now` when `tidal.json` exists (log `Imported tidal.json into the admin account.`), else `emptyState(now)`. A `cookie_secret` setting (32 random bytes, hex) is created at first start for Task 8. The idle-pause check runs every 20 s over `store.forEach`.
- Helpers: `startServer({ seed, env })` keeps its signature, signs in as `{ username: 'nathaniel', password: PASSWORD }`, and `readState()` reads the admin's state from `tidal.db` (`new DatabaseSync(file, { readOnly: true })`). New: `cookie` (the admin's), `post(path, body)` for calls without a cookie → `{ status, body, cookie }`, `signup(username, password, extra = {})` → `{ status, body, cookie }`, `apiAs(cookie, method, route, body)` → `{ status, body }`.
- `index.html`: the sign-in form gets a username field (`autocomplete="username"`) above the password, and posts `{ username, password }`.

- [ ] **Step 1: Write the failing tests**

```js
test('the first start imports tidal.json into the admin account and leaves the file alone', async () => {
  const seed = { subjects: [{ id: 's1', name: 'Maths', color: '#007aff', createdAt: 1, updatedAt: 1, deletedAt: null }],
    sessions: [{ id: 'x1', subjectId: 's1', startTime: 1000, endTime: 61000, duration: 60, source: 'manual', detail: null }] }
  t = await startServer({ seed })
  const before = fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8')
  const state = (await t.api('GET', '/state')).body
  assert.equal(state.subjects[0].name, 'Maths'); assert.equal(state.sessions.length, 1)
  assert.equal(fs.readFileSync(path.join(t.dir, 'tidal.json'), 'utf8'), before)
})
test('sign-in needs the right username and password', async () => {
  assert.equal((await t.post('/api/login', { username: 'nathaniel', password: 'wrong-password' })).status, 401)
  assert.equal((await t.post('/api/login', { username: ' Nathaniel ', password: PASSWORD })).body.status, 'approved')
})
test('a sign-up waits and cannot reach study data', async () => {
  const sam = await t.signup('sam', 'sam-password-1')
  assert.equal(sam.body.status, 'pending')
  const state = await t.apiAs(sam.cookie, 'GET', '/state')
  assert.equal(state.status, 403); assert.equal(state.body.status, 'pending')
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).body.user.status, 'pending')
})
test('parallel changes to the admin state are all kept', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => t.api('POST', '/subjects', { name: `S${i}` })))
  assert.equal(t.readState().subjects.length, 10)
})
```

- [ ] **Step 2: Run them and watch them fail** — `nice -n 19 timeout 600 ~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1 test/signin.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `http.mjs`, `store.mjs`, the new `server.mjs`, the helper changes and the `index.html` sign-in field.
- [ ] **Step 4: Run every suite** — `nice -n 19 timeout 600 ~/tools/node/bin/node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`. Expected: all PASS, including `exams`, `notes-state`, `prompt` and `sessions` unchanged.
- [ ] **Step 5: Commit** — "Run Tidal on accounts: per-account data in SQLite, sign-up and sign-in, and a first-start import of tidal.json".

### Task 6: The admin API

**Files:**
- Modify: `server/server.mjs` (admin routes)
- Test: `test/admin.test.mjs`

**Interfaces:**
- Consumes: `listUsers`, `setStatus`, `deleteUser`, `setPasswordHash`, `accountLimit`, `setAccountLimit`, `endAllSessions`, the store.
- Produces (admin only; anyone else gets `403 Only the admin can do that.`):
  - `GET /api/admin/accounts` → `{ accounts: (User & { totalSecs })[], accountLimit }`
  - `POST /api/admin/accounts/:id/approve` and `/decline` → `{ account: User }` (approving creates the account's empty state if missing)
  - `POST /api/admin/accounts/:id/reset-password` → `{ temporaryPassword }` (16 base64url characters; ends that account's sessions)
  - `DELETE /api/admin/accounts/:id` → `{ ok: true }` (data and sessions go with it; the admin refuses with 403)
  - `GET /api/admin/config` and `PATCH /api/admin/config { accountLimit?, adminHandAddedCount? }` → `{ accountLimit, adminHandAddedCount }`; `adminHandAddedCount` is the setting `admin_manual_counts`, default `true` (Part 3 reads it)

- [ ] **Step 1: Write the failing tests**

```js
test('approval takes effect on the very next request with the same cookie', async () => {
  const sam = await t.signup('sam', 'sam-password-1')
  await t.api('POST', `/admin/accounts/${sam.body.user.id}/approve`, {})
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).status, 200)
})
test('accounts never see each other\'s data', async () => {
  const sam = await t.approved('sam')
  await t.apiAs(sam.cookie, 'POST', '/subjects', { name: 'Sam only' })
  assert.equal((await t.api('GET', '/state')).body.subjects.some((s) => s.name === 'Sam only'), false)
})
test('a declined account cannot sign in and its username stays taken', async () => {
  const sam = await t.signup('sam', 'sam-password-1')
  await t.api('POST', `/admin/accounts/${sam.body.user.id}/decline`, {})
  const login = await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })
  assert.equal(login.status, 403); assert.equal(login.body.error, 'This account was not approved.')
  assert.equal((await t.signup('SAM', 'another-pass-1')).status, 409)
})
test('a reset gives a temporary password and signs them out', async () => {
  const sam = await t.approved('sam')
  const { temporaryPassword } = (await t.api('POST', `/admin/accounts/${sam.id}/reset-password`, {})).body
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 401)
  assert.equal((await t.post('/api/login', { username: 'sam', password: temporaryPassword })).status, 200)
})
test('deleting removes the account; the admin cannot be deleted; others get 403', async () => {
  const sam = await t.approved('sam')
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/admin/accounts')).status, 403)
  await t.api('DELETE', `/admin/accounts/${sam.id}`)
  assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 401)
  const admin = (await t.api('GET', '/me')).body.user
  assert.equal((await t.api('DELETE', `/admin/accounts/${admin.id}`)).status, 403)
})
```

(Add `approved(name, password = 'sam-password-1')` to `test/helpers.mjs` in this task: sign up, approve as the admin, return `{ id, cookie }`. Task 11 uses it too.)

- [ ] **Step 2: Run them and watch them fail** — same command with `test/admin.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the routes.** The account's status is read from the database on every request (never cached in the cookie or the store).
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Add the admin API: approve, decline, reset passwords, delete accounts, settings".

### Task 7: Limits at sign-in and sign-up, and the account limit

**Files:**
- Modify: `server/server.mjs`
- Test: `test/limits-api.test.mjs`

**Interfaces:**
- Consumes: `createLockout`, `createRateLimit`, `checkPassword`, `countActiveAccounts`, `accountLimit`.
- Produces: sign-in checks two lockouts (by client address and by username key) and records a failure on both: `429 Too many wrong attempts. Try again in N min.`; sign-up allows 5 per hour per address: `429 Too many sign-ups from here. Try again later.`; a full account list: `403 Sign-ups are closed for now.`; bad passwords and usernames return the messages from `checkPassword` and `createUser` with status 400.

- [ ] **Step 1: Write the failing tests**

```js
test('five wrong passwords lock that username', async () => {
  for (let i = 0; i < 5; i++) await t.post('/api/login', { username: 'nathaniel', password: `wrong-${i}-pass` })
  assert.equal((await t.post('/api/login', { username: 'nathaniel', password: PASSWORD })).status, 429)
})
test('sign-ups are limited per address', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await t.signup(`user${i}x`, 'password-123')).status, 200)
  assert.equal((await t.signup('user5x', 'password-123')).status, 429)
})
test('the account limit closes sign-ups', async () => {
  await t.api('PATCH', '/admin/config', { accountLimit: 2 })
  assert.equal((await t.signup('first', 'password-123')).status, 200)
  const closed = await t.signup('second', 'password-123')
  assert.equal(closed.status, 403); assert.equal(closed.body.error, 'Sign-ups are closed for now.')
})
test('weak passwords and bad usernames are refused', async () => {
  assert.equal((await t.signup('okname', 'short')).body.error, 'Use a password of at least 8 characters.')
  assert.equal((await t.signup('a', 'password-123')).status, 400)
})
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the checks in the sign-in and sign-up routes.
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Limit sign-in attempts and sign-ups, and close sign-ups at the account limit".

### Task 8: Sign in with Google

**Files:**
- Create: `server/google.mjs`
- Modify: `server/server.mjs` (two routes)
- Test: `test/google.test.mjs` (with a fake Google server started in the test)

**Interfaces:**
- Consumes: `findUserByIdentity`, `linkIdentity`, `createUser`, `usernameFromEmail`, `startSession`, `sessionUser`, the sign-up checks from Task 7, `notifySignup` (Task 9; call it once it exists).
- Produces in `google.mjs`: `newPkce(): { verifier, challenge }` (S256); `startUrl(google, { redirectUri, state, challenge, nonce }): string` (scope `openid email profile`, `response_type=code`, `prompt=select_account`); `exchangeCode(google, { code, verifier, redirectUri }): Promise<string>` (the `id_token`); `verifyIdToken(google, idToken, { nonce, now }): Promise<{ sub, email, emailVerified, name }>` (RS256 with the key whose `kid` matches, from `certsUrl`, cached for the response's `max-age`, fetched again once for an unknown `kid`; `iss` is `https://accounts.google.com` or `accounts.google.com`; `aud` is the client id; not expired; `nonce` matches); `signFlow(secret, payload): string` and `readFlow(secret, value, now): payload | null` (base64url JSON plus an HMAC-SHA256; `null` when the signature is wrong or `exp` has passed).
- Produces routes:
  - `GET /auth/google/start[?link=1]` → 302 to Google, and a 10-minute `tidal_g` cookie holding `{ state, verifier, nonce, link, exp }`. `link` is the signed-in account's id when `?link=1` comes with a valid sign-in, else `null`. With Google not set up: `404`.
  - `GET /auth/google/callback?code&state` → always a 302. The flow cookie must be valid, unexpired, match `state`, and not used before (used states are remembered for 10 minutes); the cookie is cleared. Then: link mode links and goes to `/?google=linked`; a known Google account signs in to `/` (declined goes to `/?signin=declined`); an unknown one becomes a waiting account (username from `usernameFromEmail`, display name from Google's `name`, email kept) and signs in to `/`, or goes to `/?signin=closed` when sign-ups are closed. Anything wrong goes to `/?signin=failed` with the reason logged, and sets no sign-in cookie.
- Redirect address: `${publicUrl}/auth/google/callback`.

- [ ] **Step 1: Write the failing tests.** The fake Google server holds an RSA key (`crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })`), serves `/certs` (the public key as a JWK with `kid: 'k1'`, `alg: 'RS256'`, `use: 'sig'`) and `/token` (checks that `code_verifier` hashes to the challenge from the start URL, then returns an `id_token` signed with `k1` carrying the start URL's nonce, `aud` the test client id, `iss` `https://accounts.google.com`, `sub`, `email`, `email_verified: true`, `name`). Start the Tidal server with `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET`, `TIDAL_GOOGLE_AUTH_URL` (any), `TIDAL_GOOGLE_TOKEN_URL`, `TIDAL_GOOGLE_CERTS_URL` and `TIDAL_PUBLIC_URL` pointing at the right places.

```js
test('a new Google account is created waiting and signed in', async () => {
  const done = await googleFlow({ sub: 'g-1', email: 'sam.k@example.com', name: 'Sam K' })
  assert.equal(done.location, '/'); const me = (await t.apiAs(done.cookie, 'GET', '/me')).body.user
  assert.equal(me.status, 'pending'); assert.equal(me.hasGoogle, true); assert.equal(me.displayName, 'Sam K'); assert.match(me.username, /^sam\.k/)
})
test('a known Google account signs straight back in', async () => {
  const a = await googleFlow({ sub: 'g-1' }), b = await googleFlow({ sub: 'g-1' })
  assert.equal((await t.apiAs(a.cookie, 'GET', '/me')).body.user.id, (await t.apiAs(b.cookie, 'GET', '/me')).body.user.id)
})
test('a wrong, missing, reused or expired state signs nobody in', async () => {
  for (const tamper of ['wrong-state', 'no-cookie', 'reuse', 'expired']) {
    const done = await googleFlow({ sub: 'g-2' }, { tamper })
    assert.equal(done.location, '/?signin=failed', tamper); assert.equal(done.cookie, null, tamper)
  }
})
test('a token for another client or with a bad signature is refused', async () => {
  assert.equal((await googleFlow({ sub: 'g-3' }, { aud: 'someone-else' })).location, '/?signin=failed')
  assert.equal((await googleFlow({ sub: 'g-3' }, { badSignature: true })).location, '/?signin=failed')
})
test('Google can be linked to a password account', async () => {
  const done = await googleFlow({ sub: 'g-4' }, { linkWith: t.cookie })
  assert.equal(done.location, '/?google=linked'); assert.equal((await t.api('GET', '/me')).body.user.hasGoogle, true)
})
```

(`googleFlow(claims, options)` is a local helper: calls `/auth/google/start`, reads `state`, `nonce` and `code_challenge` from the `Location`, tells the fake server what to sign, calls the callback without following redirects, and returns `{ location, cookie }` where `cookie` is the `tidal` cookie or `null`. For `expired`, the helper starts a second server with `TIDAL_GOOGLE_FLOW_MS=1`, so the flow cookie has expired by the time the callback arrives.)

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `google.mjs` and the two routes.**
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Add Google sign-in with PKCE, signed flow cookies and ID token checks".

### Task 9: A phone notification for each sign-up

**Files:**
- Create: `server/notify.mjs`
- Modify: `server/server.mjs` (call it after a password sign-up and after a new Google account)
- Test: `test/notify.test.mjs` (with a fake ntfy server started in the test)

**Interfaces:**
- Produces: `notifySignup(config, { displayName, username, method }): Promise<void>` where `method` is `'password'` or `'google'`. It POSTs to `config.ntfy.url` with headers `Title: New Tidal sign-up`, `Tags: wave`, `Click: <publicUrl>/#admin`, and `Authorization: Bearer <token>` when a token is set; body `<displayName> (<username>) signed up with <a password | Google> and is waiting for approval.`; gives up after 5 s (`AbortSignal.timeout(5000)`); logs `Could not send the sign-up notification: <reason>` on any failure and never throws. With no `ntfy` config it does nothing. The sign-up reply never waits for it.

- [ ] **Step 1: Write the failing tests**

```js
test('a sign-up sends one notification naming the person', async () => {
  await t.signup('sam', 'sam-password-1', { displayName: 'Sam K' })
  const got = await ntfy.next()
  assert.equal(got.headers.title, 'New Tidal sign-up')
  assert.equal(got.body, 'Sam K (sam) signed up with a password and is waiting for approval.')
})
test('a broken ntfy server does not stop the sign-up', async () => {
  const down = await startServer({ env: { TIDAL_NTFY_URL: 'http://127.0.0.1:9/none' } })
  assert.equal((await down.signup('sam', 'sam-password-1')).status, 200)
  await down.stop()
})
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `notify.mjs` and the two calls.**
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Send an ntfy notification for each new sign-up".

### Task 10: The public preview

**Files:**
- Create: `server/stats.mjs`
- Modify: `server/server.mjs` (`GET /api/preview`)
- Test: `test/preview.test.mjs`

**Interfaces:**
- Produces: `dayKey(ms, timeZone): string` (`YYYY-MM-DD` in that zone); `previewSummary(s, now, timeZone): Preview` with `Preview = { totalSecs, todaySecs, goalSecs, week: { start, days, goalDays }, streakDays, weeksActive }`. It matches the current page: a session counts on the day its `startTime` falls in the zone; `week.days` is seconds per day Monday to Sunday of the current week; `goalDays` counts days of that week at or over the goal; `streakDays` counts back from today while each day is at or over the goal (0 when today isn't yet); `weeksActive` counts the Monday-starting weeks that have sessions, plus the current week. A running timer is never included.
- Produces: `GET /api/preview` (no sign-in) → `{ preview: Preview, generatedAt }`, from the admin's state. Part 3 adds island fields to this reply.

- [ ] **Step 1: Write the failing tests**

```js
test('days follow London time in summer and winter', () => {
  assert.equal(dayKey(Date.UTC(2026, 6, 1, 22, 30), 'Europe/London'), '2026-07-01')   // 23:30 BST
  assert.equal(dayKey(Date.UTC(2026, 11, 1, 23, 30), 'Europe/London'), '2026-12-01')  // 23:30 GMT
  assert.equal(dayKey(Date.UTC(2026, 6, 1, 23, 30), 'Europe/London'), '2026-07-02')   // 00:30 BST
})
test('today, the week, the streak and the total come from the sessions', () => {
  const now = Date.UTC(2026, 11, 9, 12)  // Wednesday 9 Dec 2026, noon in London
  const s = emptyState(0); s.settings.dailyGoalMins = 60
  const at = (d, h) => Date.UTC(2026, 11, d, h)
  s.sessions = [[7, 3600], [8, 3600], [9, 4000], [1, 600]].map(([d, secs], i) =>
    ({ id: `s${i}`, subjectId: 'x', startTime: at(d, 9), endTime: at(d, 9) + secs * 1000, duration: secs, source: null, detail: null }))
  const p = previewSummary(s, now, 'Europe/London')
  assert.equal(p.todaySecs, 4000); assert.equal(p.totalSecs, 11800); assert.equal(p.goalSecs, 3600)
  assert.equal(p.week.start, '2026-12-07'); assert.deepEqual(p.week.days, [3600, 3600, 4000, 0, 0, 0, 0])
  assert.equal(p.week.goalDays, 3); assert.equal(p.streakDays, 3); assert.equal(p.weeksActive, 2)
})
test('the preview never carries private fields', async () => {
  const subject = (await t.api('POST', '/subjects', { name: 'Secret Subject' })).body.subjects[0]
  await t.api('POST', '/exams', { name: 'Secret Exam', at: Date.now() + 86400000, location: 'Room 9' })
  await t.api('POST', '/timer', { action: 'start', subjectId: subject.id })
  const res = await fetch(`${t.base}/api/preview`); const text = await res.text()
  assert.equal(res.status, 200)
  for (const hidden of ['Secret Subject', 'Secret Exam', 'Room 9', '"subjects"', '"exams"', '"sessions"', '"timer"']) assert.equal(text.includes(hidden), false, hidden)
})
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `stats.mjs` and the route.** Use `Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })` for day keys.
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Add the public preview: today, this week, streak and totals, with nothing private".

### Task 11: Your own account, clearing sessions, and the other apps

**Files:**
- Modify: `server/server.mjs`, `index.html` (the "Clear All Session Data" confirm, around line 2009)
- Test: `test/me.test.mjs`

**Interfaces:**
- Consumes: `updateProfile`, `setPasswordHash`, `verifyPassword`, `checkPassword`, `deleteUser`, `endAllSessions`, `clearSessions`.
- Produces:
  - `PATCH /api/me { displayName?, email?, currentPassword?, newPassword? }` → `{ user }`. A new password needs the right current one (`403 That isn't your current password.`), unless the account has no password yet (Google only). Changing it ends every other sign-in of that account.
  - `DELETE /api/me { confirm }` → `{ ok: true }` when `confirm` equals the username ignoring case, else `400 Type your username to confirm.`; the admin gets `403 The admin account can't be deleted.`; the cookie is cleared.
  - `DELETE /api/sessions` now needs `{ confirm: 'clear' }`, else `400 Confirm clearing all sessions.`
  - `index.html` sends `{ confirm: 'clear' }` from the existing confirmation dialog.

- [ ] **Step 1: Write the failing tests**

```js
test('changing the password needs the current one and signs out other devices', async () => {
  const sam = await t.approved('sam'); const other = (await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).cookie
  assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'nope-nope-1', newPassword: 'new-password-1' })).status, 403)
  assert.equal((await t.apiAs(sam.cookie, 'PATCH', '/me', { currentPassword: 'sam-password-1', newPassword: 'new-password-1' })).status, 200)
  assert.equal((await t.apiAs(other, 'GET', '/me')).status, 401); assert.equal((await t.apiAs(sam.cookie, 'GET', '/me')).status, 200)
})
test('deleting your own account needs your username typed', async () => {
  const sam = await t.approved('sam')
  assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me', { confirm: 'nope' })).status, 400)
  assert.equal((await t.apiAs(sam.cookie, 'DELETE', '/me', { confirm: 'SAM' })).status, 200)
  assert.equal((await t.post('/api/login', { username: 'sam', password: 'sam-password-1' })).status, 401)
})
test('clearing all sessions needs confirming', async () => {
  assert.equal((await t.api('DELETE', '/sessions', {})).status, 400)
  assert.equal((await t.api('DELETE', '/sessions', { confirm: 'clear' })).status, 200)
})
test('Notes and GetFlashed act on the admin, never on other accounts', async () => {
  const sam = await t.approved('sam')
  await t.internal('/reconcile/notes', { items: [{ id: 'nb-1', name: 'Physics', updatedAt: 5 }] })
  assert.ok(t.readState().subjects.some((s) => s.name === 'Physics'))
  assert.equal((await t.apiAs(sam.cookie, 'GET', '/state')).body.subjects.length, 0)
})
```

- [ ] **Step 2: Run them and watch them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the routes and the `index.html` change.**
- [ ] **Step 4: Run every suite.** Expected: all PASS.
- [ ] **Step 5: Commit** — "Let people change or delete their own account, and confirm clearing all sessions".

### Task 12: README and the service file

**Files:**
- Modify: `README.md` (what it does, the settings table, accounts, running it, setting it up), `deploy/tidal.service` (comment listing the new settings kept in `/etc/tidal.env`)

**Interfaces:** none (documentation).

- [ ] **Step 1: Update `README.md`**: accounts (Google or username and password, waiting for approval, the admin), the public preview, the settings table with every name from Task 1 and what `TIDAL_PASSWORD` now means (the admin's password for the first start only), the first-start import of `tidal.json`, and the test command.
- [ ] **Step 2: Update the comment in `deploy/tidal.service`** to name the settings that live in `/etc/tidal.env` (`TIDAL_PASSWORD`, `TIDAL_SYNC_KEY`, `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET`, `TIDAL_NTFY_URL`, `TIDAL_NTFY_TOKEN`) and that the file stays root-only.
- [ ] **Step 3: Check every setting is documented** — `for v in $(grep -o "TIDAL_[A-Z_]*\|FLASHCARDS_PUBLIC_URL" server/config.mjs | sort -u); do grep -q "$v" README.md || echo "missing $v"; done`. Expected: no output.
- [ ] **Step 4: Commit** — "Document accounts, the preview and the new settings".

### Task 13: Trial beside the live Tidal, then the switch (each live step needs Nathaniel's go-ahead)

This task changes CT 105. Ask Nathaniel before each step marked **(ask)**, and stop if he says no.

- [ ] **Step 1: Run the full suite once on CT 109** and confirm it passes.
- [ ] **Step 2 (ask): Start a trial copy on CT 105.** Copy `/var/lib/tidal` to `/var/lib/tidal-next` (owned by `tidal`), the code to `/opt/tidal-next`, and run it as a temporary unit `tidal-next` on `127.0.0.1:8791` with `TIDAL_DATA=/var/lib/tidal-next` and the same `/etc/tidal.env`.
- [ ] **Step 3: Check the trial copy** from CT 105 with `curl`: sign in as `nathaniel` with the current password (200, `approved`); `/api/state` has the same number of subjects, sessions and exams as `/var/lib/tidal/tidal.json` (count with `node -e`); `/api/preview` `totalSecs` equals the sum of `duration` in `tidal.json`. Report the counts to him, not the data.
- [ ] **Step 4 (ask): Switch over.** `bench/deploy.sh tidal --branch-ok` from the `rebuild` checkout (it takes a backup first, and it must ship `dist` and `shared` as well as the server: the server exits at start without `shared/islands.json`); it starts the new code on the live data, which imports `tidal.json` on that first start. Check sign-in in the browser (his check), and that Notes and GetFlashed still sync (`journalctl -u tidal` shows their reconcile calls answered 200 within a minute).
- [ ] **Step 5 (ask): Remove the trial** (`tidal-next` unit, `/opt/tidal-next`, `/var/lib/tidal-next`).
- [ ] **Step 6: Google and ntfy setup (Nathaniel's steps, written out for him):** create an OAuth client (Web application) in his Google Cloud project with the redirect `https://tidal.amondsen.uk/auth/google/callback`; put `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET`, `TIDAL_PUBLIC_URL=https://tidal.amondsen.uk` and the ntfy topic URL (and token, if his ntfy needs one) into `/etc/tidal.env`, and store them in Vaultwarden; then restart `tidal` **(ask)**.
- [ ] **Step 7: Log it** in the vault (`projects/tidal/log.md` and `index.md`) and update `reference/repos.md` with the deployed commit.

