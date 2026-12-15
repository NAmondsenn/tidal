# Accounts in Notes and GetFlashed: Tidal's part, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tidal becomes the sign-in hub for Notes and GetFlashed: it knows the two apps and their keys, hands each a one-time code through `/connect`, swaps codes for grants over 127.0.0.1, acts per account on its `/internal/*` routes, ends grants when an account's sign-in should end, and its page shows the connect cards, Sign out everywhere and the admin's apps column.

**Architecture:** Codes, grants and deleted accounts live in three new tables (schema version 2) handled by a new `server/connect.mjs` of plain database functions that take `now`, in the style of `login-sessions.mjs`. `server/server.mjs` gains the `/connect` route, the `/api/connect*` routes and a rewritten `internal()` that works out the caller (app key, or the old sync key) and the account (from the grant). The page reads `?connect=` once in `App`, and a new `ConnectPage` shows the sign-in, continue, declined or expired card, then sends the browser to the app.

**Tech Stack:** Node 22.13+ built-ins only (`node:http`, `node:sqlite`, `node:crypto`), `node:test`; React 19 + TypeScript page built by Vite, Vitest with jsdom, lucide-react icons.

**Spec:** `docs/superpowers/specs/2026-12-15-study-accounts-design.md` (section 13 is the contract; Notes and GetFlashed build against it at the same time, so nothing in it may be renamed or reshaped).

## Global Constraints

- Worktree `/home/nathaniel/work/accounts/tidal`, branch `accounts`. Stage named files only; never `git add -A`.
- Package-free server: Node built-ins only. No new packages on the page either.
- Contract names, verbatim (spec 13): env `TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL`, `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY`, `TIDAL_SYNC_KEY`; app ids `notes`, `flashcards`; cookie `tidal_connect` (HMAC-signed `{app, state, challenge, via, exp}`, `HttpOnly`, `SameSite=Lax`, `Path=/`, 600 s); session cookie stays `tidal`; header `X-Tidal-Grant`; routes `GET /connect`, `GET /api/connect`, `POST /api/connect/approve`, `POST /api/connect/cancel`, `POST /api/me/sign-out-everywhere`, `POST /internal/connect/token`, `GET /internal/account`, `GET /internal/deleted-accounts`, `GET|POST /internal/timer`, `POST /internal/reconcile/notes`, `POST /internal/reconcile/flashcards`, `POST /internal/exams/flashcards`.
- Contract shapes, verbatim: `GET /connect` → 302 `/?connect=1`, anything wrong 302 `/?connect=invalid`; `state` and `code_challenge` are 43 base64url characters; `via` is `password|google|signup`. `GET /api/connect` → `{ app: { id, name }, via }` or 404. Approve → `{ redirect: "<app URL>/auth/callback?code=<code>&state=<state>" }`; cancel → `{ redirect: "<app URL>/?signin=cancelled" }`. Code: 32 random bytes base64url, stored as SHA-256, single use, 60 s, bound to app, account and challenge. Token → 200 `{ account, grant }` or 400 `{ error: "invalid_code" }` (one answer for every failure; the code is used up even when the verifier is wrong). `account` is `{ id, username, displayName, status, role }`. Grant: 32 random bytes base64url, stored as SHA-256; 50 newest kept per (account, app); revoked rows kept 90 days; no cascade to `users`. Grant refusals: 401 `{ error: "unknown_grant" }`; 403 `{ error: "grant_ended", reason: "revoked"|"declined"|"deleted"|"pending" }`. `/internal/deleted-accounts` → `{ accounts: [{ id, deletedAt }] }`, last 90 days. Any `/internal/*` request carrying `cf-connecting-ip` → 403.
- Push wording, verbatim: `"<displayName> (<username>) signed up with a password from Notes and is waiting for approval."` (and `with Google`, `from GetFlashed`).
- Card wording, verbatim: "Sign in to continue to <name>", "Continue to <name> as <displayName>", "Use another account", "This account was not approved."
- British spelling in code, comments and interface text; no em dashes anywhere. Comments short and saying why; JSDoc where the neighbouring code has it.
- Commit messages short and plain, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Load rules (CT 109: 2 cores, has crashed before), for every verification step:
  - First `cat /proc/loadavg`; if the first number is above 3, wait and check again before running anything.
  - Prefix every command with `nice -n 19 timeout 600`.
  - Server tests: `node --max-old-space-size=768 --test --test-concurrency=1 <files>`.
  - Page tests: `TZ=Europe/London npx vitest run --maxWorkers=1 <files>` (the `TZ` is what `npm test` sets).
  - Never equality asserts on DOM nodes or large objects (compare text, counts, small objects, or a hash of a large text).
  - At most one full suite per task, never two suites at once, no repeat runs of a passing command.

## Review Focus

1. Two swaps of one code at the same moment (an app retrying on a slow reply): exactly one gets a grant, the other `invalid_code`. Test in Task 4.
2. A `tidal_connect` cookie for an app whose address or key has been unset since (restart with the setting removed): `GET /api/connect` and approve answer 404, nothing is issued. Test in Task 3.
3. A declined account that the admin approves again: its old grants stay ended (`declined`); only a new sign-in to the app works. Test in Task 5.
4. A code issued, then the account declined or deleted before the app swaps it: `invalid_code`, no grant. Test in Task 4.
5. The old sync key sent together with an `X-Tidal-Grant`, or an app key with no grant on a per-account route: never acts on the admin. Test in Task 4.

---

### Task 1: The two apps and their keys in Tidal's settings

**Files:**
- Modify: `server/config.mjs` (doc comment at the top, `Config` typedef, `loadConfig`)
- Modify: `server/server.mjs:894-897` (the start-up log line)
- Modify: `test/helpers.mjs` (constants, default env in `launch`)
- Modify: `README.md` (settings table near line 137, and line 105's note on syncing)
- Test: `test/foundation.test.mjs`

**Interfaces:**
- Produces, in `server/config.mjs`:
  - `export const APP_NAMES = { notes: 'Notes', flashcards: 'GetFlashed' }`
  - `@typedef {{ id: 'notes' | 'flashcards', name: string, url: string, key: string }} AppConfig` (`url` and `key` are `''` when unset)
  - `Config.apps: { notes: AppConfig, flashcards: AppConfig }` (both always present)
  - `export function canSignIn(app: AppConfig): boolean` → true only when both `url` and `key` are set (planner's call: a code is useless to an app that can't swap it)
  - `Config.syncKey` unchanged (`''` when unset); documented as "optional: the old contract, acting on the admin with no grant, while set".
- Produces, in `test/helpers.mjs`: `export const NOTES_KEY = 'n'.repeat(40)`, `FLASHCARDS_KEY = 'f'.repeat(40)`, `NOTES_URL = 'https://notes.example'`, `FLASHCARDS_URL = 'https://flashcards.example'`; `launch` passes `TIDAL_NOTES_URL`, `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_URL`, `TIDAL_FLASHCARDS_KEY` with these values before `...settings`, so a test can override any of them with `''`.

- [ ] **Step 1: Write the failing tests** in `test/foundation.test.mjs`

```js
test('loadConfig reads the two apps, their addresses without trailing slashes', () => {
  const c = loadConfig({ TIDAL_NOTES_URL: 'https://notes.example/', TIDAL_NOTES_KEY: 'n'.repeat(40),
    TIDAL_FLASHCARDS_URL: 'https://flashcards.example', TIDAL_FLASHCARDS_KEY: 'f'.repeat(40) })
  assert.deepEqual(c.apps.notes, { id: 'notes', name: 'Notes', url: 'https://notes.example', key: 'n'.repeat(40) })
  assert.deepEqual(c.apps.flashcards, { id: 'flashcards', name: 'GetFlashed', url: 'https://flashcards.example', key: 'f'.repeat(40) })
  assert.equal(canSignIn(c.apps.notes), true)
})

test('an app with no address or no key cannot sign in, and nothing set means neither can', () => {
  assert.equal(canSignIn(loadConfig({ TIDAL_NOTES_KEY: 'n'.repeat(40) }).apps.notes), false)
  assert.equal(canSignIn(loadConfig({ TIDAL_NOTES_URL: 'https://notes.example' }).apps.notes), false)
  assert.deepEqual(loadConfig({}).apps.flashcards, { id: 'flashcards', name: 'GetFlashed', url: '', key: '' })
})

test('loadConfig refuses a short app key, one key for both apps, or an app key that is the sync key', () => {
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'short' }), /TIDAL_NOTES_KEY must be at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_FLASHCARDS_KEY: 'short' }), /TIDAL_FLASHCARDS_KEY must be at least 32 characters/)
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'x'.repeat(40), TIDAL_FLASHCARDS_KEY: 'x'.repeat(40) }), /TIDAL_NOTES_KEY and TIDAL_FLASHCARDS_KEY must be different/)
  assert.throws(() => loadConfig({ TIDAL_NOTES_KEY: 'x'.repeat(40), TIDAL_SYNC_KEY: 'x'.repeat(40) }), /TIDAL_NOTES_KEY must be different from TIDAL_SYNC_KEY/)
  assert.throws(() => loadConfig({ TIDAL_FLASHCARDS_KEY: 'x'.repeat(40), TIDAL_SYNC_KEY: 'x'.repeat(40) }), /TIDAL_FLASHCARDS_KEY must be different from TIDAL_SYNC_KEY/)
})

test('loadConfig refuses an app address that is not http or https, or carries a query or a fragment', () => {
  for (const TIDAL_NOTES_URL of ['notes.example', 'ftp://notes.example', 'https://notes.example/?a=1', 'https://notes.example/#x', 'https://']) {
    assert.throws(() => loadConfig({ TIDAL_NOTES_URL }), /TIDAL_NOTES_URL must be an http or https address with no query/, TIDAL_NOTES_URL)
  }
})

test('a server whose app keys are wrong does not start, and says why', async () => {
  await assert.rejects(startServer({ env: { TIDAL_FLASHCARDS_KEY: 'n'.repeat(40) } }), /TIDAL_NOTES_KEY and TIDAL_FLASHCARDS_KEY must be different/)
})
```

Also extend the existing "a server under test takes none of Tidal's settings from the shell" test only if it lists names (read it first; it filters `TIDAL_*`, so the new names are covered already).

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/foundation.test.mjs`
Expected: FAIL (`canSignIn` is not exported; `apps` is undefined).

- [ ] **Step 3: Implement** the settings in `server/config.mjs`: read both apps with the existing `address()` and `text()` helpers; check each key's length (32+), then that the two keys differ, then that neither equals the sync key, in that order; check addresses with `new URL()` (protocol `http:` or `https:`, non-empty host, empty `search` and `hash`). Document the four new variables in the header comment in the existing style. In `server.mjs` change the start-up line's note to `(Notes and GetFlashed can't reach Tidal: no app keys and no TIDAL_SYNC_KEY)` when no key of the three is set. Add the constants and default env to `test/helpers.mjs`. In `README.md`, add the four variables to the settings table and rewrite the `TIDAL_SYNC_KEY` row as "optional: the old contract while set".

- [ ] **Step 4: Run the tests to see them pass**

Run: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/foundation.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/config.mjs server/server.mjs test/helpers.mjs test/foundation.test.mjs README.md
git commit -m "Give Tidal the Notes and GetFlashed addresses and keys

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Codes, grants and deleted accounts in the database

**Files:**
- Modify: `server/db.mjs` (MIGRATIONS gains version 2)
- Create: `server/connect.mjs`
- Create: `test/connect-store.test.mjs`
- Modify: `test/foundation.test.mjs` (the table list, the version, the "newer Tidal" test)

**Interfaces:**
- Produces, migration version 2 (exact SQL, planner's call on shapes; spec 12 leaves them to the builder):

```sql
CREATE TABLE connect_codes (
  code_hash TEXT PRIMARY KEY,
  app TEXT NOT NULL CHECK (app IN ('notes','flashcards')),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE grants (
  grant_hash TEXT PRIMARY KEY,
  app TEXT NOT NULL CHECK (app IN ('notes','flashcards')),
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_reason TEXT CHECK (revoked_reason IN ('revoked','declined','deleted'))
);
CREATE INDEX grants_by_account ON grants (user_id, app);
CREATE TABLE deleted_accounts (
  user_id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
```

  `grants.user_id` has no foreign key on purpose (spec 13.3: a deleted account's grants still answer "deleted"); say so in the migration's comment, as version 1's comment does for its tables.
- Produces, in `server/connect.mjs` (header comment in the style of `login-sessions.mjs`; hashes are SHA-256 hex like `hashOf` there; every function takes `now` and checks it the way `requireTime` does):
  - `export const CODE_MS = 60_000`, `export const GRANTS_PER_APP = 50`, `export const KEEP_ENDED_MS = 90 * 24 * 60 * 60 * 1000`
  - `export function accountOf(user: User): { id, username, displayName, status, role }`
  - `export function createCode(db, { app, userId, challenge, now }): string` → the code (32 random bytes, base64url); row expires at `now + CODE_MS`.
  - `export function takeCode(db, { app, code, codeVerifier, now }): string | null` → the user id, or null. A row found by the code's hash is deleted first, whatever else is wrong (planner's call: another app's key or an expired code uses it up too, as a wrong verifier does). Null when not found, `app` differs, `now >= expires_at`, or base64url(SHA-256(codeVerifier)) is not the challenge (compared with `timingSafeEqual` on equal-length buffers; a non-string verifier is null).
  - `export function issueGrant(db, { app, userId, now }): string` → the grant; then deletes this (account, app)'s live grants beyond the newest `GRANTS_PER_APP` by `created_at DESC, rowid DESC` (planner's call: only live grants count; ended ones go by age in `pruneConnect`).
  - `export function checkGrant(db, { app, grant, now, allowPending = false }): { user: User } | { status: 401 | 403, body: object }`. Order: no row, or row for another app → 401 `{ error: 'unknown_grant' }`; `revoked_at` set → 403 `{ error: 'grant_ended', reason: revoked_reason }`; no such user → 403 reason `deleted`; user declined → `declined`; user pending and not `allowPending` → `pending`. On success moves `last_used_at` on only when it is over an hour old (planner's call, as sessions do, so a 15-second sync round is not a write).
  - `export function revokeGrants(db, userId, reason: 'revoked' | 'declined' | 'deleted', now): number` → live grants of the account only; an ended grant keeps its first reason (planner's call).
  - `export function recordDeletion(db, userId, now): void`
  - `export function deletedAccounts(db, now): { id: string, deletedAt: number }[]` → deletions with `deleted_at > now - KEEP_ENDED_MS`, oldest first.
  - `export function appsSignedIn(db): Map<string, ('notes' | 'flashcards')[]>` → per account, the apps with a live grant, `notes` before `flashcards`.
  - `export function pruneConnect(db, now): void` → deletes codes with `expires_at <= now`, grants with `revoked_at <= now - KEEP_ENDED_MS`, deletions with `deleted_at <= now - KEEP_ENDED_MS`.

- [ ] **Step 1: Write the failing tests** in `test/connect-store.test.mjs` (open a temp database with `openDatabase`, make accounts with `createUser`, as `test/accounts.test.mjs` does)

```js
const B64 = /^[A-Za-z0-9_-]{43}$/
const pkce = () => { const v = crypto.randomBytes(32).toString('base64url'); return { v, c: crypto.createHash('sha256').update(v).digest('base64url') } }

test('a code is 43 base64url characters and only its hash is stored', ...)
  // assert.match(code, B64); stored code_hash === sha256 hex of code; no column holds the code itself
test('a code swaps once, for its own app, before 60 seconds, with the verifier of its challenge', ...)
  // takeCode(... now: t0 + 59_999) === userId; the same again === null
test('a wrong verifier, the other app or an expired code gives null and uses the code up', ...)
  // each case: takeCode wrong → null, then takeCode right → null; expired at exactly t0 + 60_000
test('a grant is 43 base64url characters and only its hash is stored', ...)
test('checkGrant gives the account for its own app and unknown_grant for the other app, a made-up grant or none', ...)
  // assert.deepEqual(result.body, { error: 'unknown_grant' }); result.status === 401
test("a waiting account's grant is refused as pending unless pending is allowed", ...)
  // { status: 403, body: { error: 'grant_ended', reason: 'pending' } }; allowPending → user.status === 'pending'
test('ended grants answer 403 with their reason: revoked, declined, deleted', ...)
test("a grant whose account row is gone answers deleted, though it was never revoked", ...)
test('revokeGrants ends only that account\'s live grants, and an ended grant keeps its first reason', ...)
  // revoke 'revoked' then 'deleted' → reason stays 'revoked'; another account's grant still works; return value counts rows
test('the 51st live grant for one app ends the oldest; the other app\'s and ended ones are untouched', ...)
test('last_used_at moves on at most once an hour', ...)
test('deletedAccounts lists the last 90 days, oldest first, as { id, deletedAt }', ...)
test('pruneConnect drops expired codes, grants ended over 90 days ago and deletions over 90 days old, and nothing newer', ...)
test('appsSignedIn lists the apps each account has a live grant for', ...)
  // after revoke the account is missing from the map
```

In `test/foundation.test.mjs`: the version test expects `user_version` 2; the tables test becomes "makes the eight tables" with `['config', 'connect_codes', 'deleted_accounts', 'grants', 'identities', 'login_sessions', 'user_state', 'users']`; the "newer Tidal" test writes `PRAGMA user_version = 3`. Add: `test('deleting an account takes its codes but keeps its grants', ...)` (code row count 0, grant row count 1 after `DELETE FROM users`).

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/connect-store.test.mjs test/foundation.test.mjs`
Expected: FAIL (no `server/connect.mjs`; version is 1).

- [ ] **Step 3: Implement** the migration and `server/connect.mjs` to the interfaces above.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Run the full server suite once** (other tests read the schema)

Run: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/db.mjs server/connect.mjs test/connect-store.test.mjs test/foundation.test.mjs
git commit -m "Keep codes, grants and deleted accounts for Notes and GetFlashed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The hand-over in the browser: /connect, /api/connect, Google and the push

**Files:**
- Modify: `server/server.mjs` (`handle`, `api`, `signup`, `googleCallback`, new section "Signing in to Notes and GetFlashed")
- Modify: `server/http.mjs` (new `crossSite`)
- Modify: `server/notify.mjs` (`notifySignup` gains `from`)
- Modify: `test/helpers.mjs` (`startConnect`)
- Create: `test/connect.test.mjs`
- Modify: `test/notify.test.mjs`, `test/google.test.mjs`

**Interfaces:**
- Consumes: `config.apps`, `canSignIn` (Task 1); `createCode`, `accountOf` (Task 2); `signFlow`, `readFlow` from `google.mjs`; `cookieSecret` already in `server.mjs`.
- Produces, in `server/server.mjs`:
  - constants `CONNECT_COOKIE = 'tidal_connect'`, `CONNECT_SECS = 600`, `CONNECT_SHAPE = /^[A-Za-z0-9_-]{43}$/`, `VIAS = ['password', 'google', 'signup']`
  - `function connectStart(req, res)`: `GET /connect` only (others 405 with `Allow: GET`), checks the contract, sets the cookie with `setCookie(req, CONNECT_COOKIE, signFlow(cookieSecret, { app, state, challenge, via, exp: now + CONNECT_SECS * 1000 }), CONNECT_SECS)`, `redirect(res, '/?connect=1', [cookie])`; anything wrong `redirect(res, '/?connect=invalid')` with no cookie. `app` must satisfy `canSignIn`.
  - `function connectRequest(req, now): { app: AppConfig, state, challenge, via } | null` (null when no cookie, bad signature, expired, or the app can no longer sign in)
  - `function readConnect(req, res)`: `GET /api/connect`, no sign-in needed → 200 `{ app: { id, name }, via }`, else 404 `{ error: 'No sign-in to continue.' }`
  - `function approveConnect(req, res, user)`: after the session check in `api()`; declined → `refuseDeclined`; no request → 404 as above; else `createCode`, clear the cookie (`setCookie(req, CONNECT_COOKIE, '', 0)`), 200 `{ redirect }` built with `URLSearchParams` (`code`, then `state`).
  - `function cancelConnect(req, res)`: before the session check (planner's call: a signed-out person can cancel too); no request → 404; else clear the cookie and 200 `{ redirect: `${app.url}/?signin=cancelled` }`.
  - `googleCallback`, when `connectRequest` finds one and the flow is a sign-in (not a link): success redirects to `/?connect=resume` (planner's call: tells the page to ask for the code without a tap); `declined`, `closed` and `failed` redirects get `&connect=1` added (`/?signin=failed&connect=1`). Links are unchanged.
  - `signup` and `googleCallback` pass `from: connecting ? connecting.app.name : null` to `notifySignup`.
- Produces, in `server/http.mjs`: `export function crossSite(req, publicUrl: string): boolean` → false when there is no `Origin` header; otherwise true unless `Origin` equals `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}` or the origin of `publicUrl` (planner's call: spec 5.4's Origin check on POST, PUT, PATCH and DELETE, kept to browsers, which always send `Origin` on those). `api()` refuses every non-GET with `crossSite` true: 403 `{ error: 'Cross-site request refused.' }`, checked before the content-type check.
- Produces, in `server/notify.mjs`: `notifySignup(config, { displayName, username, method, from = null })`; body `` `${displayName} (${username}) signed up with ${HOW[method]}${from ? ` from ${from}` : ''} and is waiting for approval.` ``
- Produces, in `test/helpers.mjs` (returned by `startServer`): `startConnect({ app = 'notes', via = 'password', state, challenge, query, headers } = {}): Promise<{ status, location, connectCookie, state, verifier, challenge }>` (makes a PKCE pair with `newPkce` from `server/google.mjs` unless given; `query` replaces the whole query string for bad-input tests; fetch with `redirect: 'manual'`; `connectCookie` is `tidal_connect=...` or null).

- [ ] **Step 1: Write the failing tests** in `test/connect.test.mjs`

```js
test('GET /connect for a configured app sets tidal_connect for ten minutes and sends the page to /?connect=1', ...)
  // status 302, location '/?connect=1'; the Set-Cookie line includes 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600', no 'Secure';
  // with headers { 'x-forwarded-proto': 'https' } it includes '; Secure'
test('anything wrong goes to /?connect=invalid and sets no cookie', ...)
  // cases: app=tidal; app=flashcards on a server started with TIDAL_FLASHCARDS_URL ''; state of 42 and of 44 characters;
  // a state with '+'; a challenge of 44; via=magic; each parameter missing. Each: location '/?connect=invalid', connectCookie null
test('POST /connect is not allowed', ...)                       // 405, Allow: GET
test('GET /api/connect gives the app and via, signed in or not, and 404 without a cookie or with a changed one', ...)
  // body deepEqual { app: { id: 'notes', name: 'Notes' }, via: 'signup' }; flashcards → name 'GetFlashed';
  // one character changed in the cookie → 404 { error: 'No sign-in to continue.' }
test('an expired connect cookie is not honoured', ...)
  // forge with signFlow(cookie_secret read from tidal.db, { ..., exp: Date.now() - 1 }) → 404
test('approve gives the signed-in account a code for the app, bound to it, and clears the cookie', ...)
  // redirect matches new RegExp(`^https://notes\\.example/auth/callback\\?code=[A-Za-z0-9_-]{43}&state=${state}$`);
  // a Set-Cookie 'tidal_connect=;' with 'Max-Age=0'; connect_codes row: app 'notes', user_id the admin's, challenge,
  // expires_at - created_at === 60000, code_hash === sha256 hex of the code
test('a waiting account gets a code; a declined one gets 403 "This account was not approved." and none', ...)
test('approve needs a sign-in (401) and a connect request (404)', ...)
test('cancel clears the cookie and sends the browser back with ?signin=cancelled, signed in or not', ...)
  // { redirect: 'https://notes.example/?signin=cancelled' }; with no cookie → 404
test('a connect cookie for an app that has since been unset gives nothing', ...)            // Review Focus 2
  // restart({ TIDAL_NOTES_URL: '' }) → GET /api/connect 404, approve 404, no connect_codes row
test('a POST from another site is refused; the same origin, the public address or no Origin go through', ...)
  // POST /api/connect/approve with Origin 'https://evil.example' → 403 { error: 'Cross-site request refused.' };
  // POST /api/journey/seen as the admin with Origin t.base → 200, with no Origin → 200 (plain fetch: apiAs sends no extra
  // headers); with TIDAL_PUBLIC_URL 'https://tidal.example' and that Origin → not 403
test('a sign-up made with a connect cookie names the app in the push', ...)
  // fake ntfy; body 'Sam K (sam) signed up with a password from Notes and is waiting for approval.'
```

In `test/notify.test.mjs`: `test('a sign-up from an app names it: "with Google from GetFlashed"', ...)` asserting the body `Sam K (sam) signed up with Google from GetFlashed and is waiting for approval.`, and that `from: null` leaves today's body unchanged.

In `test/google.test.mjs`, inside `describe('signing in with Google')`, using its fake Google:
```js
test('a Google sign-in begun from a connect request comes back to /?connect=resume, and a new account\'s push names the app', ...)
test('a Google sign-in that fails during a connect request comes back to /?signin=failed&connect=1', ...)
test('linking Google during a connect request still comes back to /?google=linked', ...)
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/connect.test.mjs test/notify.test.mjs test/google.test.mjs`
Expected: FAIL (`/connect` is served as the page; no `/api/connect`).

- [ ] **Step 3: Implement** to the interfaces above. `handle()` routes `pathname === '/connect'` to `connectStart` before `serveApp`. In `api()`, `GET /connect` and `POST /connect/cancel` go with `/preview` and `/auth-options` (before the session check), `POST /connect/approve` after it, next to `/logout`. Update `server.mjs`'s header comment with one sentence on the hand-over.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Run the full server suite once** (the Origin check touches every POST)

Run: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`
Expected: PASS (Node's fetch sends no `Origin`, so the existing tests are unaffected; if one fails on 403, the check is wrong, not the test).

- [ ] **Step 6: Commit**

```bash
git add server/server.mjs server/http.mjs server/notify.mjs test/helpers.mjs test/connect.test.mjs test/notify.test.mjs test/google.test.mjs
git commit -m "Let Notes and GetFlashed send people to Tidal to sign in

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Internal routes per account, with key and grant

**Files:**
- Modify: `server/server.mjs` (`sameSecret` stays; `internal()` rewritten; new `callerOf`, `swapCode`, `accountRoutes`)
- Modify: `test/helpers.mjs` (`internalCall`, `signInApp`)
- Create: `test/internal.test.mjs`
- Modify: `README.md` (the `/internal/*` section near line 266)

**Interfaces:**
- Consumes: `takeCode`, `issueGrant`, `checkGrant`, `accountOf` (Task 2); `startConnect` (Task 3).
- Produces, in `server/server.mjs`:
  - `function callerOf(req): { app: 'notes' | 'flashcards' } | { old: true } | null` → compares the bearer against each set key with `sameSecret`; the sync key counts only while `config.syncKey` is set.
  - `internal(req, res, route)` order: `cf-connecting-ip` present → 403 `{ error: 'Internal routes are not open from outside.' }` (planner's wording); no key of the three set → 503 as today; `callerOf` null → 401 `{ error: 'Wrong key.' }`; old caller with an `x-tidal-grant` header → 400 `{ error: 'The sync key takes no grant.' }` (planner's call); old caller → today's four routes on `adminId`, anything else 401 `{ error: 'Wrong key.' }`; app caller → the routes below.
  - App routes: `POST /connect/token` (key only) → `takeCode`, then the account must still exist and not be declined (planner's call), else 400 `{ error: 'invalid_code' }`; 200 `{ account: accountOf(user), grant: issueGrant(...) }`. `GET /account` → `checkGrant(..., allowPending: true)` → 200 `{ account }`. `/timer`, `/reconcile/notes`, `/reconcile/flashcards`, `/exams/flashcards` → the route's app (`/timer`: the `app` query or body field; the rest: fixed) must be the caller's, else 403 `{ error: 'Not for this app.' }` (planner's call, checked before the grant); then `checkGrant` (no pending); a refusal is sent as its `status` and `body`.
  - `async function accountRoutes(req, res, route, userId)`: today's timer, reconcile and exams code with `adminId` replaced by `userId` (shared by the old and new callers). Unknown route → 404.
- Produces, in `test/helpers.mjs` (returned by `startServer`):
  - `internalCall(method, route, { key = NOTES_KEY, grant, body, headers } = {}): Promise<{ status, body }>` (adds `X-Tidal-Grant` only when `grant` is given)
  - `signInApp(cookie, app = 'notes'): Promise<{ account, grant }>` → `startConnect`, approve as `cookie` with the connect cookie, then `/internal/connect/token` with that app's key; throws on any non-200.
  - `codeFor(cookie, app = 'notes'): Promise<{ code, verifier }>` (the first two steps alone)

- [ ] **Step 1: Write the failing tests** in `test/internal.test.mjs`

```js
test('a request that came through the tunnel is refused on every internal route, whatever it carries', ...)
  // headers { 'cf-connecting-ip': '203.0.113.9' } with NOTES_KEY, with SYNC_KEY, with a real grant:
  // /connect/token, /account, /timer, /reconcile/notes, /deleted-accounts → each 403
test('no key or a wrong key is 401; the sync key on the new routes is 401', ...)
test('the token route swaps a code once for the account and a grant', ...)
  // 200; body.account deepEqual { id, username: 'sam', displayName: 'sam', status: 'approved', role: 'user' }; grant matches B64;
  // the same code again → 400 { error: 'invalid_code' }
test('a wrong verifier, the other app\'s key or an expired code all answer invalid_code, and use the code up', ...)
  // expired: set expires_at in the past through tidal.db, as google.test.mjs backdates sign-ins
test('two swaps of one code at once: exactly one gets a grant', ...)                     // Review Focus 1
  // Promise.all of two token calls; statuses sorted deepEqual [200, 400]
test('a code whose account was declined or deleted before the swap answers invalid_code', ...)   // Review Focus 4
test('/internal/account answers the grant\'s account, a waiting one too', ...)
  // pending account (signed up, not approved) → 200 { account: { ..., status: 'pending' } }
test('a missing, made-up or other app\'s grant is 401 unknown_grant', ...)
test('the timer, reconcile and exams routes act on the grant\'s account and never the admin\'s', ...)
  // Sam adds subject "Chemistry" through /api; admin's subjects differ. reconcile/notes with Sam's Notes grant:
  // actions name "Chemistry" and none of the admin's subjects; readState() (the admin's) is unchanged (compare a sha256 of
  // readStateText() before and after). Timer: Sam's GET /internal/timer?app=notes is not active while the admin's timer runs.
test('reconcile/notes takes only Notes\' key; reconcile/flashcards and exams/flashcards only GetFlashed\'s', ...)
  // wrong key with a valid grant of its own → 403 { error: 'Not for this app.' }
test('the timer refuses an app that is not the key\'s, in the query or the body', ...)
test('a waiting account\'s grant is refused everywhere but /internal/account with reason pending', ...)
test('the old sync key still acts on the admin with no grant, and with a grant header is refused', ...)   // Review Focus 5
  // POST /internal/timer { app: 'notes', action: 'activity' } with SYNC_KEY → 200; with SYNC_KEY + Sam's grant → 400;
  // NOTES_KEY with no grant on /timer → 401 { error: 'unknown_grant' }
test('with TIDAL_SYNC_KEY unset the old contract is off, and with no keys at all every internal route is 503', ...)
  // restart({ TIDAL_SYNC_KEY: '' }) → SYNC_KEY 401; restart with all three keys '' → 503
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/internal.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** to the interfaces above. Keep the existing reconcile, exams and timer bodies and answers byte for byte; only the account they act on changes. Update the `server.mjs` header comment and the README's `/internal/*` section (keys, grant header, the per-app routes, the tunnel refusal, the old contract while `TIDAL_SYNC_KEY` is set).

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Run the full server suite once** (the old-contract tests in `exams`, `sessions`, `prompt`, `notes-state` and `me` must pass unchanged)

Run: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/server.mjs test/helpers.mjs test/internal.test.mjs README.md
git commit -m "Act for each account on Tidal's internal routes, with app key and grant

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Ending grants, the deleted list, Sign out everywhere and the admin's apps

**Files:**
- Modify: `server/server.mjs` (`changeOwnAccount`, `resetPassword`, `changeStatus`, `removeAccount`, `listAccounts`, `api`, `internal`, a pruning interval)
- Create: `test/grants.test.mjs`
- Modify: `test/admin.test.mjs` (only if a test pins the account list's keys; read it first)

**Interfaces:**
- Consumes: `revokeGrants`, `recordDeletion`, `deletedAccounts`, `appsSignedIn`, `pruneConnect` (Task 2); `signInApp`, `internalCall` (Task 4).
- Produces:
  - Revocations, each in the same `inTransaction` as the change: a new password in `changeOwnAccount` → `'revoked'`; `resetPassword` → `'revoked'`; `changeStatus(id, 'declined')` → `'declined'`; `removeAccount` → `deleteUser`, `revokeGrants(..., 'deleted')` and `recordDeletion` together. Unlinking Google is left as it is (planner's call: 13.3 lists the causes exactly).
  - `POST /api/me/sign-out-everywhere` (any status, planner's call: it only takes access away) → in one transaction `endAllSessions(db, user.id)` (no exception, so this device too) and `revokeGrants(db, user.id, 'revoked', now)`; 200 `{ ok: true }` with `Set-Cookie: setCookie(req, COOKIE, '', 0)`.
  - `GET /internal/deleted-accounts` (app key only, no grant; GET only) → 200 `{ accounts: deletedAccounts(db, now) }`.
  - `listAccounts()` rows gain `apps: ('notes' | 'flashcards')[]` from `appsSignedIn` (`[]` when none).
  - `pruneConnect(db, Date.now())` once at start and every hour (`setInterval(...).unref()`, caught and logged like the idle-pause interval).

- [ ] **Step 1: Write the failing tests** in `test/grants.test.mjs` (each signs an account in to an app with `signInApp`, then checks `/internal/account` with that grant)

```js
const ended = (reason) => ({ status: 403, body: { error: 'grant_ended', reason } })

test('a new password ends the account\'s grants as revoked, and a new sign-in to the app works', ...)
test('Sign out everywhere ends every Tidal session, this one included, and every grant', ...)
  // POST /api/me/sign-out-everywhere → 200 { ok: true }, Set-Cookie 'tidal=;' with 'Max-Age=0';
  // GET /api/me with this cookie → 401, with a second device's cookie → 401; Notes and GetFlashed grants → ended('revoked')
test('an admin password reset ends the grants as revoked', ...)
test('declining ends the grants as declined, and approving again does not bring them back', ...)   // Review Focus 3
test('an account deleted by itself or by the admin answers deleted, and is on the deleted list', ...)
  // GET /internal/deleted-accounts with FLASHCARDS_KEY, no grant → 200; accounts has { id, deletedAt } for both, deletedAt a number
  // within the test's start and now; the admin's own id is never there
test('the deleted list needs an app key: none or the sync key is 401', ...)
test('ending one account\'s grants leaves every other account\'s working', ...)
test('the admin list shows the apps each account has signed in to, and drops one once its grants end', ...)
  // GET /api/admin/accounts: Sam's row apps deepEqual ['notes', 'flashcards']; after Sam's password change, []
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/grants.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** to the interfaces above, with a short "why" comment at each revocation (the app learns at its next check). Extend the `server.mjs` header comment's sentence on what ends a sign-in.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Run the full server suite once**

Run: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/server.mjs test/grants.test.mjs test/admin.test.mjs
git commit -m "End app sign-ins with the Tidal sign-ins, and add Sign out everywhere

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(Leave `test/admin.test.mjs` out of `git add` if it was not changed.)

---

### Task 6: The way back: deploy/accounts-down.mjs

**Files:**
- Create: `deploy/accounts-down.mjs`
- Create: `test/accounts-down.test.mjs`
- Modify: `README.md` ("Switching back", near line 239)

**Interfaces:**
- Consumes: `loadConfig` (for `dataDir`), as `deploy/set-password.mjs` does; `DatabaseSync` directly, never `openDatabase` (which would migrate the file up again).
- Produces: `node deploy/accounts-down.mjs` (no arguments; `TIDAL_DATA` names the folder). Run with Tidal stopped (docstring and README say so). Behaviour (planner's calls):
  - no `tidal.db` in the folder → "No tidal.db in <dir>. Nothing was changed." exit 1, never makes one;
  - version above 2 → refuse, exit 1, file unchanged;
  - version 1 → "tidal.db is already at version 1. Nothing was changed." exit 0;
  - version 2 → one transaction: `DROP TABLE grants; DROP TABLE connect_codes; DROP TABLE deleted_accounts; PRAGMA user_version = 1`; prints "tidal.db is back at version 1, for the Tidal before accounts in Notes and GetFlashed." exit 0.
  - Docstring in the style of `set-password.mjs`: what it keeps (every account, session, subject, exam and setting) and what it loses (app grants, so Notes and GetFlashed sign-ins end; the deleted list).

- [ ] **Step 1: Write the failing tests** in `test/accounts-down.test.mjs` (run the script as `set-password.test.mjs` runs its script)

```js
test('takes a version-2 database back to version 1, dropping only the three new tables', ...)
  // tables deepEqual ['config', 'identities', 'login_sessions', 'user_state', 'users']; user_version 1; no index named grants_by_account
test('keeps every account, sign-in, subject and exam made since the switch', ...)
  // before halt(): Sam signs up and is approved, the admin adds a subject and an exam, Sam signs in to Notes.
  // Row counts of users, login_sessions, identities, user_state, config equal before and after; sha256 of each user_state.json equal
test('the new Tidal starts again on the downgraded file, brings it back to version 2, and the old sign-ins still work', ...)
  // restart(); user_version 2; t.api('GET', '/me') → 200
test('a version-1 database is left as it is', ...)                      // exit 0, file bytes' sha256 unchanged
test('a newer database or a missing one is refused, and nothing is made or changed', ...)
  // user_version 3 → exit 1, still 3; empty folder → exit 1, no tidal.db made
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/accounts-down.test.mjs`
Expected: FAIL (no script).

- [ ] **Step 3: Implement** `deploy/accounts-down.mjs` to the interface. In README "Switching back", add: stop Tidal, run `node deploy/accounts-down.mjs` as the tidal user with `TIDAL_DATA=/var/lib/tidal`, then start the old Tidal; and that the preview rehearses this first.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add deploy/accounts-down.mjs test/accounts-down.test.mjs README.md
git commit -m "Add the way back for Tidal's database before accounts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The page's connect cards

**Files:**
- Create: `src/lib/connect.ts`
- Create: `src/pages/Connect.tsx`
- Create: `src/pages/Connect.test.tsx`
- Modify: `src/App.tsx`
- Modify: `src/pages/SignInCard.tsx` (optional `title` and `intro`)
- Modify: `src/pages/FrontPage.tsx` (export `messageFromAddress` and `clearAddressMessage`)
- Modify: `src/styles/app.css` (connect card: centred single card, app icon row)

**Interfaces:**
- Consumes: `GET /api/connect`, `POST /api/connect/approve`, `POST /api/connect/cancel` (Task 3); `api`, `ApiError`, `SignedOutError`, `OfflineError` (`src/lib/api.ts`); `useApp`, `boot`, `signOut`, `sessionEnded` (`src/lib/store.ts`); `useGoogleOffered`; `OfflineCard` from `WaitingCard.tsx`.
- Produces, in `src/lib/connect.ts`:
  - `export type ConnectAppId = 'notes' | 'flashcards'`
  - `export interface ConnectRequest { app: { id: ConnectAppId; name: string }; via: 'password' | 'google' | 'signup' }`
  - `export type ConnectMark = 'pending' | 'resume' | 'invalid'`
  - `export function connectMark(): ConnectMark | null` (`?connect=1` → `'pending'`, `resume`, `invalid`; anything else null)
  - `export function clearConnectMark(): void` (takes `connect` out of the address with `replaceState`, keeping the rest)
  - `export async function readConnect(): Promise<ConnectRequest | null>` (404 → null; other failures throw)
  - `export async function approveConnect(): Promise<void>` and `cancelConnect(): Promise<void>`: post, then `leave.to(reply.redirect)`
  - `export const leave = { to: (url: string) => window.location.assign(url) }` (planner's call: jsdom can't stub `location.assign`, so tests replace `leave.to`)
- Produces, in `src/pages/Connect.tsx`: `export function ConnectPage({ mark, onDone }: { mark: ConnectMark; onDone: () => void })`. Cards, by what it knows (planner's calls on everything not quoted in the Global Constraints):
  - reading the request: the topbar and an empty card placeholder;
  - `mark === 'invalid'` or `readConnect()` null: heading "This sign-in link has expired", text "Go back to the app and sign in again.", button "Open Tidal" → `onDone()`;
  - `phase === 'offline'`: `OfflineCard`;
  - `phase === 'signedOut'`: `SignInCard` with `title={`Sign in to continue to ${name}`}`, `intro={`${name} uses your Tidal account.`}`, mode starting at `'create'` for `via === 'signup'`, the `?signin=` message from `messageFromAddress()`, and a "Cancel" link-button → `cancelConnect()`. With `via === 'google'`, Google offered, `mark === 'pending'` and no `?signin=` message, it calls `leave.to('/auth/google/start')` once (a ref guards it);
  - `phase === 'declined'`: "This account was not approved." with "Use another account" and "Cancel"; never asks for a code;
  - `phase === 'pending' | 'ready'`: when `mark === 'resume'` or this page has shown `'signedOut'` since it mounted (a sign-in or sign-up made here), it calls `approveConnect()` at once and shows "Taking you to <name>…"; otherwise heading "Continue to <name> as <displayName>" (display name trimmed, else the username), primary "Continue" → `approveConnect()`, secondary "Use another account" → `signOut()`, link-button "Cancel".
  - The app's icon beside its name: `NotebookPen` for Notes, `Layers` for GetFlashed (lucide-react).
  - A failed approve or cancel: 404 → the expired card; `sessionEnded(err)` handles 401; anything else shows "That didn't work. Try again." under the buttons and keeps the card.
- `App.tsx`: `const [mark, setMark] = useState(connectMark)`; `Screen` shows `<ConnectPage mark={mark} onDone={() => { clearConnectMark(); setMark(null) }} />` whenever `mark` is set and `phase !== 'loading'`, before the other phases (so an approved account sees the continue card, not the Shell).
- `SignInCard` `Props` gains `title?: string` (default "Track your own study") and `intro?: string` (default today's text).

- [ ] **Step 1: Write the failing tests** in `src/pages/Connect.test.tsx`, mounting `<App />` with the pretend-server pattern of `FrontPage.test.tsx` (routes keyed `"METHOD /path"`, fake timers, `window.history.replaceState(null, '', '/?connect=1')` before mount), `leave.to = vi.fn()` in `beforeEach`, and the request `{ app: { id: 'notes', name: 'Notes' }, via: 'password' }` unless a test says otherwise. Assertions on text and call counts only.

```ts
test('signed out: the card is headed "Sign in to continue to Notes" and says Notes uses your Tidal account', ...)
test('via=signup opens Create an account first', ...)
test('via=google goes straight to Google when Google is offered, and shows the card when it is not', ...)
  // expect(leave.to).toHaveBeenCalledWith('/auth/google/start'); with auth-options google:false → not called, card shown
test('a Google sign-in that failed shows its message and does not start Google again', ...)   // '/?signin=failed&connect=1'
test('signing in on the card asks for the code at once and goes to the app', ...)
  // POST /login 200, then GET /me approved; calls('POST /connect/approve').length === 1;
  // leave.to called with 'https://notes.example/auth/callback?code=c&state=s'
test('creating an account on the card goes on to the app as a waiting account', ...)
test('signed in already: "Continue to Notes as Sam Kerr", and nothing is asked until Continue is pressed', ...)
test('an approved account on a connect address sees the continue card, not the app', ...)   // no 'Summary' nav text
test('Use another account signs out and shows the sign-in card, and signing in then goes straight on', ...)
test('a declined account sees "This account was not approved." and no code is asked for', ...)
test('coming back from Google with ?connect=resume asks for the code without a tap', ...)
test('Cancel posts the cancel and goes where the server says', ...)
  // leave.to called with 'https://notes.example/?signin=cancelled'
test('?connect=invalid, or no request on the server, says the link has expired, and Open Tidal shows the front page', ...)
  // after the click: text contains 'Live preview · read only'; window.location.search has no 'connect'
test('an approve that finds no request any more shows the expired card', ...)                // POST approve → 404
test('GetFlashed is named as GetFlashed', ...)                                               // "Continue to GetFlashed as ..."
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `TZ=Europe/London nice -n 19 timeout 600 npx vitest run --maxWorkers=1 src/pages/Connect.test.tsx`
Expected: FAIL (no `Connect.tsx`).

- [ ] **Step 3: Implement** to the interfaces above, in the page's existing card styles (`card`, `signin-card`, `status-card`, `btn btn-primary`, `btn btn-secondary`, `link-button`); add only the CSS the icon row and the centred layout need.

- [ ] **Step 4: Run the tests to see them pass**

Run: `TZ=Europe/London nice -n 19 timeout 600 npx vitest run --maxWorkers=1 src/pages/Connect.test.tsx`
Expected: PASS.

- [ ] **Step 5: Type-check, then run the full page suite once**

Run: `nice -n 19 timeout 600 npx tsc --noEmit`, then (after it has finished) `TZ=Europe/London nice -n 19 timeout 600 npx vitest run --maxWorkers=1`
Expected: no type errors; PASS (`FrontPage.test.tsx` and `App.test.tsx` unchanged).

- [ ] **Step 6: Commit**

```bash
git add src/lib/connect.ts src/pages/Connect.tsx src/pages/Connect.test.tsx src/App.tsx src/pages/SignInCard.tsx src/pages/FrontPage.tsx src/styles/app.css
git commit -m "Show the Notes and GetFlashed sign-in cards on Tidal's page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Sign out everywhere in Settings, and the apps column in the admin panel

**Files:**
- Modify: `src/lib/store.ts` (new `signOutEverywhere`)
- Modify: `src/pages/Settings.tsx` (`Account` section)
- Modify: `src/pages/Settings.test.tsx`
- Modify: `src/lib/types.ts` (`AdminAccount`)
- Modify: `src/pages/Admin.tsx` (`AccountRow`, the `admin-head` row)
- Modify: `src/pages/Admin.test.tsx`
- Modify: `src/styles/app.css` (`.admin-head, .admin-account` grid, near line 2827: one more column)

**Interfaces:**
- Consumes: `POST /api/me/sign-out-everywhere` and the `apps` field of `GET /api/admin/accounts` (Task 5); `Alert` (`src/components/Alert.tsx`).
- Produces:
  - `export async function signOutEverywhere(): Promise<void>` in `store.ts`: like `signOut` (a `SignedOutError` counts as done; any other failure is a toast and the person stays signed in), then `goSignedOut('You were signed out on every device.')` (planner's wording).
  - Settings `Account`: a secondary button "Sign out everywhere" after "Sign out"; it opens `Alert` with title "Sign out everywhere?", message "This signs you out of Tidal, Notes and GetFlashed on every device, this one too.", `confirmLabel` "Sign out everywhere", `danger` (planner's calls on the question and its words).
  - `export type AdminAccount = User & { totalSecs: number; apps: ('notes' | 'flashcards')[] }`
  - Admin: a column "Apps" after "Signs in with" (`data-label="Apps"`), text "Notes", "GetFlashed", "Notes, GetFlashed" or "None".

- [ ] **Step 1: Write the failing tests**

In `src/pages/Settings.test.tsx` (its pretend server and helpers):
```ts
test('Sign out everywhere asks first, then posts and shows the front page with the notice', ...)
  // one POST /me/sign-out-everywhere; text contains 'You were signed out on every device.'
test('Cancel in the question sends nothing and stays in Settings', ...)
test('a Sign out everywhere that fails keeps the person signed in and shows the message as a toast', ...)
```
In `src/pages/Admin.test.tsx` (give the fixture accounts `apps`):
```ts
test('each account shows the apps it has signed in to, or None', ...)
  // row texts contain 'Notes, GetFlashed', 'GetFlashed' and 'None'; the heading row has 'Apps'
```

- [ ] **Step 2: Run them to see them fail**

Run: `cat /proc/loadavg` then `TZ=Europe/London nice -n 19 timeout 600 npx vitest run --maxWorkers=1 src/pages/Settings.test.tsx src/pages/Admin.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** to the interfaces above. Update existing fixtures in `Admin.test.tsx` to carry `apps: []` where the type now needs it.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command. Expected: PASS.

- [ ] **Step 5: Type-check, then run the full page suite once**

Run: `nice -n 19 timeout 600 npx tsc --noEmit`, then `TZ=Europe/London nice -n 19 timeout 600 npx vitest run --maxWorkers=1`
Expected: no type errors; PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/store.ts src/pages/Settings.tsx src/pages/Settings.test.tsx src/lib/types.ts src/pages/Admin.tsx src/pages/Admin.test.tsx src/styles/app.css
git commit -m "Add Sign out everywhere and show each account's apps to the admin

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Planner's calls (collected)

- `server/connect.mjs` keeps codes, grants and deletions as plain database functions taking `now`; the three table shapes are in Task 2. Codes cascade with `users`; grants and deletions do not.
- App names are "Notes" and "GetFlashed"; an app can sign in only with both its address and key set; an address must be http or https with no query or fragment.
- A code found by its hash is used up whatever is wrong with the swap (other app, expired, wrong verifier); a code whose account was declined or deleted meanwhile answers `invalid_code`.
- The 50-grant cap counts live grants only; ended grants go by the 90-day prune, which runs at start and hourly.
- `revokeGrants` touches live grants only, so an ended grant keeps its first reason. Unlinking Google does not end grants (13.3 lists the causes).
- `last_used_at` on a grant moves on at most once an hour.
- Internal refusals: tunnel 403 "Internal routes are not open from outside." (checked first); wrong key 401 "Wrong key."; sync key with a grant header 400; sync key on the new routes 401; another app's route or timer app 403 "Not for this app.".
- Origin check on every non-GET `/api/*`: only when `Origin` is present; it must be Tidal's own host or `TIDAL_PUBLIC_URL`'s origin.
- `GET /api/connect` and cancel need no sign-in; no or expired request answers 404 "No sign-in to continue.".
- Google's callback with a connect request returns to `/?connect=resume` on success and adds `&connect=1` to its failure addresses.
- The page asks for a code without a tap after a sign-in or sign-up made on the connect card, or on `?connect=resume`; `via=google` starts Google only when offered and no `?signin=` message is showing.
- Expired-link card, "Taking you to…", "Cancel" and the failure line are the planner's wording; icons `NotebookPen` and `Layers`.
- Sign out everywhere works for any status, asks first, and leaves "You were signed out on every device." on the front page.
- The admin's apps are those with a live grant, in a column "Apps".
- `deploy/accounts-down.mjs`: Tidal stopped first; refuses a missing or newer file; leaves version 1 alone; one transaction.
- `leave.to` wraps `location.assign` so the page tests can watch navigation.
