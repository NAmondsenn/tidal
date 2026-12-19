# AI Key in Tidal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each account keeps one AI key in Tidal, and Tidal makes the AI calls for Notes and GetFlashed, so the key never leaves Tidal and both apps depend only on Tidal.

**Architecture:** Tidal stores the key encrypted (schema v3, `TIDAL_DATA_KEY`) and offers `POST /internal/ai` (app key + grant) that adds the key and calls Anthropic's Messages API. Notes' summary route and GetFlashed's `askModel` call that route through their existing Tidal clients. Tidal's Settings page gets an "AI" section to save, replace or remove the key.

**Tech Stack:** Node 24 servers with no runtime dependencies (raw `fetch`, `node:crypto`, `node:sqlite`), React + Vite front ends (Tidal, Notes), plain JS front end (GetFlashed), `node --test`, vitest, Playwright bench.

**Spec:** `docs/superpowers/specs/2026-12-18-ai-key-in-tidal-design.md` (in the tidal repo). Earlier rules it builds on: `docs/superpowers/specs/2026-12-15-study-accounts-design.md` sections 13 (server-to-server calls) and 15 (Notes and GetFlashed never depend on each other).

## Global Constraints

- Notes and GetFlashed depend only on Tidal: no call, key, env setting or data flow between them.
- The AI key is never sent to Notes, GetFlashed, Blank or a browser, and never appears in an answer, log line, error or test output.
- Anthropic only. `anthropic-version: 2026-10-21`. Tiers: `strong` = `claude-sonnet-5-5` (env `TIDAL_AI_STRONG_MODEL`), `fast` = `claude-haiku-5-5` (env `TIDAL_AI_FAST_MODEL`). `output_config: { effort: 'low' }` on both. Strong tier also sends `anthropic-beta: server-side-fallback-2026-07-01` and `fallbacks: 'default'`. No `temperature`, `top_p`, `top_k`, `thinking` or prefill.
- Key format check: starts `sk-ant-`. Encryption: AES-256-GCM, base64(iv 12 | tag 16 | ciphertext), key from `TIDAL_DATA_KEY` (64 hex).
- `/internal/ai` limits: body 12 MB, at most 20 images (`image/jpeg` or `image/png`), `maxTokens` 1 to 16000, 60 calls an hour per account across all apps, provider timeout `TIDAL_AI_TIMEOUT_MS` default 90000. Callers wait 95000 ms (under Cloudflare's 100 s cut).
- Copy (exact): "Add your AI key in Tidal." / "AI isn't set up on this server." / "Anthropic refused your AI key. Check it in Tidal." / "Anthropic is busy. Try again in a minute." / "Anthropic didn't answer properly." / "That doesn't look like an Anthropic key (they start with sk-ant-)." / "Anthropic refused that key." / "Couldn't reach Anthropic to check the key. Try again." / "Tidal can't be reached right now."
- CT 109 load rules for every build and test: check `cat /proc/loadavg` first (wait if above 3), prefix `nice -n 19 timeout 600`, Node tests `--max-old-space-size=768 --test --test-concurrency=1`, vitest `--no-file-parallelism`, one suite at a time, no repeat runs, no equality asserts on DOM nodes or large objects. Node is `$HOME/tools/node/bin` (put it on PATH).
- British spelling in copy and comments. Comments in the repos' own plain style.
- Worktrees: `~/work/ai-key/{tidal,notes,getflashed,bench}`, each on branch `ai-key` from `origin/main` (node_modules: symlink to the same app's `~/work/accounts/<app>/node_modules`). Nothing is pushed or deployed without his word.

## Review Focus

- A key, or any part of it, leaking: in `GET /api/me`, an error message passed through from Anthropic, a log line on failure, or a test snapshot. Expected: only `aiKey: true|false` ever leaves Tidal.
- A grant that is pending, revoked, declined or for a deleted account calling `/internal/ai`. Expected: 401/403 as other internal routes, and no request reaches Anthropic.
- Notes' biggest summary (20 JPEG pictures, about 9.5 MB of base64) going through Tidal. Expected: accepted (12 MB limit), not cut off by the 2 MB limit other internal routes use.
- Tidal slow or down while Notes or GetFlashed waits. Expected: the app answers within 95 s ("Tidal can't be reached right now." when Tidal is down, the timeout copy when it is slow), and Notes' one-summary-at-a-time lock is released.
- `TIDAL_DATA_KEY` missing or changed. Expected: Tidal starts; saving or using a key answers 503 "AI isn't set up on this server."; a key that no longer decrypts answers 409 `no_key` (as if none were saved) rather than crashing.

---

## Part A: Tidal (`~/work/ai-key/tidal`)

### Task 1: Encrypted key store and schema v3

**Files:**
- Create: `server/ai-key.mjs`
- Modify: `server/db.mjs` (append migration 3), `server/config.mjs` (`dataKey`, `ai` settings)
- Test: `test/ai-key.test.mjs`

**Interfaces:**
- Produces: `encryptSecret(dataKey: Buffer, text: string): string`, `decryptSecret(dataKey: Buffer, blob: string): string | null` (null when it doesn't decrypt), `saveAiKey(db, dataKey, userId, key): void`, `readAiKey(db, dataKey, userId): string | null`, `removeAiKey(db, userId): void`, `hasAiKey(db, userId): boolean` in `server/ai-key.mjs`.
- Produces: `config.dataKey: Buffer | null` (from `TIDAL_DATA_KEY`, 64 hex or blank; anything else fails `loadConfig`), `config.ai = { apiUrl, strongModel, fastModel, timeoutMs }` from `TIDAL_ANTHROPIC_API_URL` (default `https://api.anthropic.com`), `TIDAL_AI_STRONG_MODEL`, `TIDAL_AI_FAST_MODEL`, `TIDAL_AI_TIMEOUT_MS` (1000 to 600000, default 90000).
- Migration 3: `ALTER TABLE users ADD COLUMN ai_key_enc TEXT`.

- [ ] **Step 1: Write the failing tests** in `test/ai-key.test.mjs`:
  - `a saved key reads back and is not stored in clear`: save `sk-ant-test-123`, `readAiKey` returns it, the raw `ai_key_enc` column does not contain `sk-ant`.
  - `a blob made with another data key reads as null`.
  - `removeAiKey clears it and hasAiKey follows`.
  - `migration 3 adds ai_key_enc and user_version is 3` (open an existing v2 database file made by the current code, then reopen).
  - `loadConfig refuses a TIDAL_DATA_KEY that is not 64 hex, and gives dataKey null when blank`.
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/ai-key.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** with `node:crypto` `createCipheriv('aes-256-gcm')`, 12-byte random IV, 16-byte tag, as GetFlashed's `encryptSecret` (getflashed/server.js:514-528).
- [ ] **Step 4: Run the same command.** Expected: PASS. Then the whole server suite once: `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Keep each account's AI key in Tidal, encrypted (schema 3)"`.

### Task 2: Save, check and remove the key from the account page

**Files:**
- Modify: `server/server.mjs` (routes beside `PATCH /api/me`, `GET /api/me` adds `aiKey`), `src/pages/Settings.tsx` (new `AiSection`), `src/lib/api.ts` if the `Me` type lives there
- Create: `server/anthropic.mjs`
- Test: `test/ai-key-api.test.mjs`, `src/pages/Settings.test.tsx`

**Interfaces:**
- Consumes: Task 1's `saveAiKey`, `removeAiKey`, `hasAiKey`, `config.dataKey`, `config.ai.apiUrl`.
- Produces: `checkKey(apiUrl: string, key: string): Promise<'ok' | 'refused' | 'unreachable'>` in `server/anthropic.mjs` (`GET {apiUrl}/v1/models` with `x-api-key` and `anthropic-version: 2026-10-21`, 10 s timeout; 401/403 → `refused`, other non-2xx or network → `unreachable`).
- Produces routes (signed-in account, same session and origin checks as `PATCH /api/me`): `PUT /api/me/ai-key` body `{ key }` → 204 or the spec's 400/502/503 messages as `{ error }`; `DELETE /api/me/ai-key` → 204; `GET /api/me` gains `aiKey: boolean`.
- Front end: a "AI" `Section` after "Account" with foot "Used for Notes summaries and GetFlashed cards. Billed to your Anthropic account." Shows "Saved" with Replace and Remove when `aiKey`, otherwise a password-type field and Save. Never shows any part of the key.
- Test fake: `test/helpers.mjs` gains `startFakeAnthropic()` returning `{ url, seen, handler, close }` (pattern: `startFakeNtfy` at :234; a key containing `good` is accepted on `/v1/models`).

- [ ] **Step 1: Write the failing server tests** in `test/ai-key-api.test.mjs` (start with `startServer({ env: { TIDAL_DATA_KEY: <64 hex>, TIDAL_ANTHROPIC_API_URL: fake.url } })`):
  - `PUT saves a good key; GET /api/me says aiKey true and its body has no sk-ant`.
  - `PUT refuses a key without sk-ant- (400, exact copy) and never calls the fake`.
  - `PUT reports Anthropic refusing (400 "Anthropic refused that key.") and unreachable (502)`.
  - `DELETE removes it`.
  - `without TIDAL_DATA_KEY, PUT answers 503 "AI isn't set up on this server."`.
  - `PUT without a session is 401` and `from another origin is refused` (same as `PATCH /api/me`'s tests).
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/ai-key-api.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `checkKey` and the two routes, and add `aiKey` to `GET /api/me`.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Write the failing Settings tests** in `src/pages/Settings.test.tsx`: `shows Save when no key, and Saved with Remove when aiKey`, `saving sends PUT /api/me/ai-key with the typed key and clears the field`, `an error from the server is shown under the field`.
- [ ] **Step 6: Run** `nice -n 19 timeout 600 npx vitest run --no-file-parallelism src/pages/Settings.test.tsx` (vitest from node_modules/.bin). Expected: FAIL. Implement `AiSection`. Run again. Expected: PASS.
- [ ] **Step 7: Commit** `git commit -m "Settings: save, replace or remove your AI key; Tidal checks it with Anthropic first"`.

### Task 3: `POST /internal/ai`

**Files:**
- Modify: `server/server.mjs` (internal branch: `/internal/ai` reads up to 12 MB), `server/anthropic.mjs`
- Test: `test/internal-ai.test.mjs`

**Interfaces:**
- Consumes: Task 1 `readAiKey`, `config.ai`; Task 2 `startFakeAnthropic`.
- Produces: `askAnthropic({ apiUrl, key, model, strong, maxTokens, content, timeoutMs }): Promise<{ ok: true, text } | { ok: false, status, body }>` in `server/anthropic.mjs`. Builds `{ model, max_tokens, output_config: { effort: 'low' }, messages: [{ role: 'user', content }] }` (plus `fallbacks: 'default'` and the beta header when `strong`), maps `Part` to Anthropic blocks (`image` → `{ type: 'image', source: { type: 'base64', media_type, data } }`), joins the text blocks of the answer.
- Produces route: `POST /internal/ai`, app key + grant, any of the three apps. Answers exactly as the spec's "Answers" list. Validation errors are 400 `{ error: 'bad_request', message }`. The hourly count is per account across apps (in memory is enough; it resets on restart).

- [ ] **Step 1: Write the failing tests** in `test/internal-ai.test.mjs` (use `internalCall` from helpers):
  - `a good call returns the provider's text; the fake saw the account's key, model claude-haiku-5-5 for fast, effort low, and no fallbacks`.
  - `strong uses claude-sonnet-5-5, sends fallbacks "default" and the beta header`.
  - `images arrive as base64 image blocks in order between the text parts`.
  - `a 9.5 MB body with 20 images is accepted; 21 images or a gif is 400; 13 MB is 413`.
  - `no key saved is 409 no_key`, `a key that no longer decrypts is 409 no_key`.
  - `pending, revoked and unknown grants are refused and the fake sees nothing`.
  - `refusal → 422 refused; max_tokens → 422 too_long; provider 401 → 502 with "Anthropic refused your AI key. Check it in Tidal."; provider 529 → 502 busy copy; slow provider → 504 timeout` (set `TIDAL_AI_TIMEOUT_MS=1000`).
  - `the 61st call in an hour is 429 busy`.
  - `no answer or log line contains the key` (capture the server's stdout/stderr from `startServer` and search all answers and output for `sk-ant`).
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/internal-ai.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the route and `askAnthropic`.
- [ ] **Step 4: Run it, then the whole server suite once.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Tidal makes AI calls for the apps: POST /internal/ai with the account's own key"`.

## Part B: Notes (`~/work/ai-key/notes`)

### Task 4: Summaries through Tidal, for every account

**Files:**
- Modify: `server/summary-ai.mjs` (keep the prompt, `defang`, the picture checks and limits; replace the Anthropic call), `server/tidal-client.mjs` (add `ai(grant, body)` with a 95000 ms timeout), `server/config.mjs` (drop `ANTHROPIC_API_KEY`, `ANTHROPIC_API_URL`, `NOTES_SUMMARY_MODEL`), `server/server.mjs` (`summary()` at :168-236; drop the admin-only 403 at :469-471 and the 404 "not set up" for a missing key), `src/components/SummaryPanel.tsx`, `src/editor/NoteView.tsx:198-199`, `src/lib/summary.ts` (`summaryMessage`)
- Delete: `server/testing/fake-anthropic.mjs` once nothing imports it
- Test: `server/server.test.mjs` (summary tests), `server/tidal-client.test.mjs`, `src/components/SummaryPanel.test.tsx`, `src/lib/summary.test.ts`; `server/testing/fake-tidal.mjs` gains a `/internal/ai` handler with `aiSeen` and an overridable `aiHandler`

**Interfaces:**
- Consumes: Tidal's `POST /internal/ai` (Task 3), body `{ tier: 'strong', maxTokens: 4096, content }`.
- Produces: `summaryAi({ tidal }).summarise({ grant, title, text, images }): Promise<{ ok: true, summary } | { ok: false, status, error }>` in `server/summary-ai.mjs`. Mapping: Tidal 409 → 409 "Add your AI key in Tidal."; 422 refused/too_long → 422 with the current refusal and too-long copy; 429 → 429 (current "too many" copy); 502 → 502 with Tidal's `message`; 503 → 503 "AI isn't set up on this server."; 504 or no answer in 95 s → 504 (current timeout copy); unreachable → 502 "Tidal can't be reached right now.".
- Front end: summaries show for every signed-in account (not the demo); a 409 shows "Add your AI key in Tidal." with a link to Tidal's `/settings` (the account's `tidalUrl`).

- [ ] **Step 1: Write the failing tests**: in `server/server.test.mjs` replace `aiEnv` with fake-Tidal AI handlers and assert `a non-admin account gets a summary`, `the request Tidal saw has tier strong, the note in <note> tags and the JPEG pictures as image parts`, `Tidal 409 → 409 with the exact copy`, `Tidal unreachable → 502 "Tidal can't be reached right now." and the next summary is not refused as busy`, `the server has no ANTHROPIC_ setting left` (grep config for the names in a test). In `SummaryPanel.test.tsx`: `shows for a non-admin account`, `409 shows the Tidal link`.
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 server/server.test.mjs server/tidal-client.test.mjs` and `nice -n 19 timeout 600 node_modules/.bin/vitest run --no-file-parallelism src/components/SummaryPanel.test.tsx src/lib/summary.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both again, then each whole suite once** (`npm run test:server`, then `vitest run --no-file-parallelism`). Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Summaries ask Tidal, with the account's own AI key; any account with a key can use them"`.

## Part C: GetFlashed (`~/work/ai-key/getflashed`)

### Task 5: Explain and generate through Tidal

**Files:**
- Modify: `server.js` (`askModel` at :2889-2920 calls Tidal; remove `PUT/DELETE /api/settings/api-key` at :2671-2700, `checkApiKey` :2658, the OpenAI branch, the `ANTHROPIC_*`/`OPENAI_*` settings at :33-36, `hasKey`/`provider` in `settingsFor` :2540; migration 12 sets `api_key_enc = NULL`), `lib/tidal-client.js` (`ai(grant, body)` with `timeoutMs: 95000`), `public/app.js` (Settings "AI card generation" :3628-3710 becomes one line "Uses the AI key in your Tidal account." with a link to Tidal settings; remove `saveApiKey`/`removeApiKey` :968-1010; no-key copy at :3885-3888 and :1410-1416 becomes "Add your AI key in Tidal.")
- Test: `test/study.test.js` and the other files listing `startMockProvider`/`api-key` (`auth`, `demo`, `accounts-migration`, `security`), `test/fake-tidal.js` (adds `/internal/ai` with `aiSeen`/`aiHandler`), `test/helpers.js` (drop the AI URLs and `startMockProvider`)

**Interfaces:**
- Consumes: Tidal's `POST /internal/ai`: explain `{ tier: 'fast', maxTokens: 700, content: [{ type: 'text', text: prompt }] }`, generate `{ tier: 'fast', maxTokens: 8192, content: [...] }`.
- Produces: `askModel(userId, prompt, { maxTokens })` keeps its signature and return (joined text), throwing the same error shape it throws today with: 409 → 400 "Add your AI key in Tidal.", 502/503/504 and unreachable → the spec's copy.

- [ ] **Step 1: Write the failing tests**: `explain asks Tidal with tier fast and maxTokens 700, and returns its text`, `generate makes cards from Tidal's JSON answer`, `Tidal 409 gives 400 "Add your AI key in Tidal."`, `PUT /api/settings/api-key is gone (404)`, `migration 12 empties api_key_enc`, `GET /api/settings has no hasKey or provider`, `the demo still answers 403 for explain and generate`.
- [ ] **Step 2: Run** `nice -n 19 timeout 600 node --max-old-space-size=768 --test --test-concurrency=1 test/study.test.js test/security.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, then the whole suite once** (`node --max-old-space-size=768 --test --test-concurrency=1 test/*.test.js`). Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Explain and generate ask Tidal, with the account's own AI key; the key settings and OpenAI go"`.

## Part D: Bench and deploy

### Task 6: Bench end to end, deploy steps

**Files:**
- Modify: `~/work/ai-key/bench/app.sh` (Tidal gets `TIDAL_DATA_KEY` and `TIDAL_ANTHROPIC_API_URL` pointing at `fake-ai.js`; Notes and GetFlashed lose every AI setting), `bench/fake-ai.js` (Anthropic only; records what it was sent), `bench/e2e/summary.spec.ts` (rewritten), `bench/README.md`
- Modify: `~/work/ai-key/tidal/deploy/` runbook notes: add `TIDAL_DATA_KEY` to `/etc/tidal.env` on CT 105 with `umask 077; printf 'TIDAL_DATA_KEY=%s\n' "$(openssl rand -hex 32)" >> /etc/tidal.env` (never printed), and remove `ANTHROPIC_*`/`OPENAI_*` lines from `/etc/notes.env` and GetFlashed's env if present; update `deploy/rehearse-switch.sh` assertions that mention Notes' `ANTHROPIC_API_KEY`
- Test: `bench/e2e/summary.spec.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the e2e test** `summary.spec.ts`: sign in to Tidal, save `sk-ant-good-bench-key` in Settings (shows "Saved"), open Notes, summarise a note with a picture (summary shown; `fake-ai` saw one request with an image block and the key; Notes' and GetFlashed's processes have no AI env), open GetFlashed, explain a card (text shown), remove the key in Tidal, summarise again ("Add your AI key in Tidal." with a link).
- [ ] **Step 2: Run** `./start.sh` from the bench with `DEPLOY_SRC`-style sources pointing at the `ai-key` worktrees, then `nice -n 19 timeout 600 npx playwright test e2e/summary.spec.ts --trace off --workers=1`. Expected: PASS (it fails before Tasks 1 to 5).
- [ ] **Step 3: Commit** in bench and tidal: `git commit -m "Bench: AI through Tidal end to end; deploy notes for TIDAL_DATA_KEY"`.
- [ ] **Step 4: Hand over** (no deploy without his word): order on CT 105 is Tidal (env key, deploy, restart), then Notes (deploy, restart), then GetFlashed (deploy, restart); way back is each app's `/root/backups/pre-<app>-*` plus the env backups.
