# Accounts in Notes and GetFlashed, signing in through Tidal: design

Date: 2026-12-15. Status: written on Nathaniel's "go with what you think, go straight ahead, make a preview" (15 Dec). He decided the goals and the preview content (option 2, numbers only); the rest are Claude's calls, marked **(Claude's call)**, for him to check against the preview.

Repos: `tidal`, `notes`, `getflashed`, `study-bench`, each on a branch `accounts` (worktrees `~/work/accounts/<repo>` on CT 109, from `origin/main`: tidal 5558923, notes ed1e2a3, getflashed 31c3190, bench 5c54305). This spec lives in the tidal repo because Tidal is the hub.

## 1. Why

- Notes and GetFlashed are on his portfolio beside Tidal, but visitors meet a password box. He wants them to work like Tidal: a live read-only preview of his account, and real accounts that other people can sign up for.
- One account for all three apps. Signing in is only ever through Tidal (Tidal username and password, or Google), so there is one password, one approval queue, one admin panel.
- Each person gets their own notes and decks, and the Tidal link (timer, subjects, exams, activity) works for everyone, not only him.

## 2. Goals, non-goals, anti-goals

Goals:
- Notes and GetFlashed, signed out: a live, read-only preview of the admin's numbers (section 7) with a sign-in card.
- Sign in, and sign up, only through Tidal: "Sign in with Tidal", "Continue with Google" (through Tidal's existing Google sign-in), "Create a Tidal account". New accounts wait for his approval exactly as in Tidal: the waiting card, approval in Tidal's admin panel, the ntfy push.
- Every account has its own notes (Notes) and its own decks, cards, reviews, exams and settings (GetFlashed). The Tidal link works per account: subjects become that account's folders and top-level decks, exams sync, the shared timer and activity auto-pause are that account's timer.
- His existing Notes notes (34 notes, 11 folders, 204 pictures on 15 Dec) and his GetFlashed account (5 decks, their cards and review history, 9 exams, settings, his saved AI key if any) end up in his Tidal account `nathaniel` with nothing lost.
- A preview of all three apps beside the live ones on CT 105, from copies of the live data, for him to try. Nothing live changes without his go-ahead.

Non-goals:
- AI summaries in Notes for anyone but the admin. They keep working for his account as now (same prompt, model, limits and stored summaries), made by Notes itself with its own AI key (`ANTHROPIC_API_KEY`, section 15); other accounts don't see the Summary button **(Claude's call, from his "keep it on my account")**. Why: every summary spends his own AI key, and opening that to other accounts isn't worth it for a feature he hasn't used.
- Notes or GetFlashed working with no server at all (Notes' "local only" mode). Signed out now means the preview.
- Password reset by email, social features, sharing notes or decks between accounts.
- A shared sign-in cookie across `*.amondsen.uk`.

Anti-goals (it fails if any of these happen, even if it works):
- Losing or changing any of his notes, pictures, summaries, decks, cards, review history, exams or settings, or losing an edit that one of his devices made offline before the switch.
- One account seeing, changing or syncing another account's data, in any app, by any route.
- A password typed anywhere but Tidal's own page, or handled by the Notes or GetFlashed servers.
- A visitor's browser receiving any note, card, folder, deck, subject or exam name or content.
- A leaked app key, on its own, being enough to act for an account; or one app accepting another's data without checking it.
- A cookie for one app being sent to another subdomain.
- Anything live on CT 105 changed without his go-ahead.

## 3. Constraints

- All three run in CT 105 `websites` (pve2): Tidal on 127.0.0.1:8790 (`/opt/tidal`, data `/var/lib/tidal/tidal.db`), Notes on :8787 (`/opt/notes`, data `/var/lib/notes`, its own 4.8 GB disk), GetFlashed on 127.0.0.1:3005 (`/opt/getflashed`, data `/var/lib/getflashed/data.db`). Public at tidal., notes. and flashcards.amondsen.uk through the Cloudflare tunnel. Node 24 at `/opt/node24`.
- Tidal and Notes servers stay package-free (Node built-ins). GetFlashed stays Express with its current packages; no new packages anywhere unless a plan justifies one.
- Notes and GetFlashed never depend on each other, in either direction: each depends only on Tidal **(his rule, 17 Dec)**.
- The servers talk to each other only on 127.0.0.1, never through the tunnel. GetFlashed already refuses `/internal/*` requests that carry `cf-connecting-ip`; Tidal and Notes do the same for their internal routes **(Claude's call)**.
- No secrets in any repo. New keys go into `/etc/tidal.env`, `/etc/notes.env` and `/opt/getflashed/.env` on CT 105 (and Vaultwarden), written by a script, never printed.
- CT 109 load rules for every build and test: check `/proc/loadavg` first (wait above 3), `nice -n 19 timeout 600`, Node tests with `--max-old-space-size=768 --test --test-concurrency=1`, one suite at a time, no repeat runs, reviewers read diffs and run nothing.
- Scale: up to Tidal's account limit (100), on a small shared container.

## 4. Approaches considered

How sign-in is handed from Tidal to the other two:

| | How | Trade-off |
|---|---|---|
| **1 (picked)** | **"Sign in with Tidal": each app redirects to Tidal, Tidal hands back a one-time code, the app's server swaps it for the account over 127.0.0.1 and starts its own sign-in session (OAuth 2.0 authorisation code flow with PKCE, the way Google sign-in already works in Tidal)** | **Passwords are only ever typed on Tidal; one tap when already signed in to Tidal; each app keeps a host-only cookie; a little more code in each app** |
| 2 | One cookie for `.amondsen.uk` that all three read, checked with Tidal | Least code, but the cookie goes to every subdomain (Jellyfin, Fried, Magda's site, anything added later); one weak subdomain can steal sign-ins |
| 3 | Password boxes in Notes' and GetFlashed's own cards, forwarded to Tidal | Looks most like Tidal's card, but three servers handle passwords, and people learn to type their Tidal password on other pages |

Claude picked 1 (Nathaniel handed the how over). How each app stores its data per account follows what each already does: Notes keeps its file store, one folder per account; GetFlashed already has per-user tables and only needs its users tied to Tidal accounts.

## 5. Sign-in through Tidal

### 5.1 The apps Tidal knows

Tidal knows exactly two apps, `notes` and `flashcards`, from its environment **(Claude's call)**:
- `TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL`: each app's public address. The only place a code is ever sent is `<that address>/auth/callback`; nothing in a request can change where it goes.
- `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY`: one secret per app, 32+ characters, which the app's server shows on every call to Tidal. Separate keys so that one app's key can't act as the other.
- `TIDAL_SYNC_KEY` (the shared key today) is kept only for the switch-over: while it is set, the old `/internal/*` contract (acting on the admin) keeps working for the old Notes and GetFlashed, so Tidal can be updated first. Removing it from Tidal's env file turns the old contract off **(Claude's call)**.
- Notes makes its AI summaries itself, with its own Anthropic API key (`ANTHROPIC_API_KEY` in `/etc/notes.env`, added by Nathaniel after the switch-over), and never calls GetFlashed; GetFlashed never calls Notes. No app ever holds another app's key **(his rule, 17 Dec; section 15)**.
- The admin's Tidal account id is not a secret; it goes into Notes' and GetFlashed's env files as `TIDAL_ADMIN_ACCOUNT_ID` (written by the key script, which reads it from Tidal), so their first-start migrations and their previews need no call to Tidal **(Claude's call, builder check: GetFlashed's migrations run synchronously at start)**.

### 5.2 The flow

1. A signed-out person in Notes presses "Sign in with Tidal" (or "Continue with Google", or "Create a Tidal account"). The page goes to Notes' own `/auth/start?via=password|google|signup`.
2. Notes' server makes a random `state` and a PKCE verifier, keeps them in a short-lived signed cookie (`notes_flow`, host-only, `HttpOnly`, `SameSite=Lax`, `Secure` over HTTPS, `Path=/auth`, 10 minutes), and redirects to `TIDAL_PUBLIC_URL/connect?app=notes&state=…&code_challenge=…&via=…`.
3. Tidal's page at `/connect`:
   - Not signed in to Tidal: Tidal's sign-in card, headed "Sign in to continue to Notes", with Google and Create an account. `via=google` goes straight to Google; `via=signup` opens Create an account. The connect request is kept in a signed cookie on Tidal (`tidal_connect`, 10 minutes) so it survives the Google round trip and a sign-up, and the page resumes it after any sign-in.
   - Signed in: a one-tap card, "Continue to Notes as <name>", with "Use another account" (which signs out of Tidal on this browser and shows the sign-in card). Never a silent hand-over **(Claude's call)**: it shows which account is going to Notes, and Tidal's pages can't be framed, so the tap can't be hidden.
   - A declined account gets "This account was not approved", and no code.
4. On the tap (or straight after signing in or signing up), the page asks Tidal's server (`POST /api/connect`, same-origin, signed in) for a code. The code is random, single use, valid 60 seconds, stored as a hash, and bound to: the app, the account, the code challenge, and the moment it was made. Tidal answers with the address `<app URL>/auth/callback?code=…&state=…`, and the page goes there.
5. Notes' server at `/auth/callback` checks that `state` matches its flow cookie (which it then clears), and swaps the code with Tidal over 127.0.0.1: `POST /internal/connect/token` with its app key, the code and the PKCE verifier. Tidal checks the key, that the code is unused, unexpired, for this app, and that the verifier matches the challenge, and answers with the account (`id`, `username`, `displayName`, `status`, `role`) and a **grant** (section 5.3).
6. Notes starts its own sign-in session (section 5.4) and redirects to `/`. A waiting account sees the waiting card; an approved one opens the app.

GetFlashed does exactly the same with `app=flashcards`, its own cookies (`gf_flow`) and its own key. Every failure lands back on the app's front page with a short message ("Signing in didn't finish. Try again."), and the reason is logged, never shown.

### 5.3 Grants: what an app may do for an account

- A grant is a random token Tidal makes each time an account signs in to an app. Tidal stores only its hash; the app stores it beside the account (and may keep the newest one only). An account keeps its newest 50 grants per app, like Tidal's sessions; a new sign-in never ends an older grant, so a grant the app failed to save can't sign anyone out **(Claude's call, builder check)**.
- Every per-account call from an app to Tidal carries both the app key (`Authorization: Bearer <app key>`) and the grant (`X-Tidal-Grant: <grant>`). Tidal acts only on the account the grant belongs to, and only for the app the key belongs to. A key alone, or a grant alone, does nothing **(Claude's call)**. Why: one app can then only act for accounts that signed in to it, and a leaked key or a leaked database alone isn't enough.
- Tidal ends a grant when: the account is deleted or declined; the person changes their password; the person uses "Sign out everywhere" in Tidal Settings (new button, which also ends all their Tidal sessions); the admin resets their password. The app learns at its next check (section 5.4).
- Tidal's admin panel shows, per account, which apps it has signed in to.

### 5.4 Sessions in Notes and GetFlashed

- Each app keeps its own sign-in sessions, like Tidal's: a random token in a host-only cookie (`notes_session`, `gf_session`), `HttpOnly`, `Secure` over HTTPS, `SameSite=Lax`, 90 days sliding; only a hash is stored. Never `Domain=`. Different cookie names in all three apps, so the LAN preview (one address, three ports) can't mix them up.
- The account's status comes from Tidal, not from the app's memory: the app asks Tidal (`GET /internal/account`, key and grant) at most once a minute per account, and on every sign-in. Tidal answers with the account, or with an explicit refusal naming why (`revoked`, `declined`, `deleted`). Only an explicit refusal ends that account's sessions on the app's side; a network error, a 5xx or anything unexpected changes nothing. A waiting account's session works only for `/api/me` and the waiting card.
- GetFlashed keeps its `express-session` store (cookie `gf.sid`, rolling), now 90 days, the session regenerated at every sign-in, and holding the Tidal account id. Its sessions don't need replacing with Tidal's kind; the rules above (status from Tidal, explicit refusals only) apply to them **(Claude's call, builder check)**.
- If Tidal can't be reached, sessions that were approved at the last check keep working (Notes is local-first; GetFlashed keeps studying) and new sign-ins fail with "Tidal can't be reached right now" **(Claude's call)**.
- Signing out of Notes ends that device's Notes session only. Sign out everywhere is Tidal's (section 5.3).
- State-changing API calls keep the apps' existing same-origin checks (GetFlashed's `sameOriginOnly`; Notes and Tidal check `Origin` on POST, PUT, PATCH and DELETE **(Claude's call)**).

### 5.5 Sign-up

"Create a Tidal account" in Notes or GetFlashed goes through the flow with `via=signup`: Tidal's own sign-up (password rules, limits, account limit, the ntfy push), then straight back with the new, waiting account. The ntfy push names where the sign-up started ("from Notes"). The app shows the waiting card in its sign-in slot, worded as Tidal's: "Thanks for signing up, <name>. New sign-ups require admin approval. You will be signed in automatically once your account has been approved. In the meantime, you can view the live preview." The page checks `/api/me` every 30 seconds and opens the app once approved.

## 6. Each app's data per account

### 6.1 Tidal's internal routes, per account

`/internal/timer`, `/internal/reconcile/<app>` and `/internal/exams/flashcards` keep their shapes, but act on the grant's account instead of the admin, and `reconcile/notes` is accepted only with Notes' key, `reconcile/flashcards` and `exams/flashcards` only with GetFlashed's. New: `POST /internal/connect/token` (5.2) and `GET /internal/account` (5.4).

Trust between apps **(Claude's call)**: every side checks what the other sends as if it came from a browser. Tidal already checks names, colours, ids and sizes on reconcile; Notes and GetFlashed check every action Tidal sends back (only known action kinds, names and colours within their limits, ids that exist for that account) and drop anything else with a log line. Names are always text, never HTML.

Background sync: each app runs its 15-second Tidal round for every account that has a grant and used the app (or Tidal's timer) in the last 30 days, one account after another, plus an immediate round after a local change to that account's subjects **(Claude's call)**. A round that fails for one account doesn't stop the others.

### 6.2 Notes

- Server storage: one folder per account, `NOTES_DATA/accounts/<tidal account id>/`, holding exactly what the single store holds today (`records/`, `assets/`, `summaries/`, `index.jsonl`, `meta.json`), with its own change counter and server id. Pictures are per account, so a picture's fingerprint from one account never finds another's. Account ids are UUIDs from Tidal; the folder name is checked against that shape before use.
- `NOTES_DATA/accounts.json` (or a small file per account) keeps each account's grant and Notes' view of its status; sessions live in `NOTES_DATA/sessions.json` as hashes **(builder may pick the file layout)**.
- A storage limit per account (default 1 GB, the admin none), because the notes disk is 4.8 GB and pictures are big **(Claude's call)**; over the limit, new pictures are refused with a clear message and text still saves.
- The browser's copy: one IndexedDB database per account (named with the account id), opened only after `/api/me` says who is signed in. Signing out sends any unsent changes first; if some can't be sent, it asks "N changes haven't reached the server. Sign out anyway?" and then deletes this account's local database. The sign-in token moves from localStorage to the `HttpOnly` cookie, so scripts never see it. The service worker caches the app's own files, never API replies.
- A sign-out the person didn't make (a password change, Sign out everywhere, an admin reset, a decline) keeps this device's local database if it holds unsent changes, and says so: "You were signed out. N changes on this device haven't reached the server yet; sign in again as <name> to send them." It is sent on that account's next sign-in on the device. Another account signing in meanwhile gets its own database and never opens it. With nothing unsent, the local database is deleted as on a normal sign-out **(Claude's call, builder check)**.
- The service worker's navigation fallback lets `/auth/` through as it does `/api/`, so sign-in pages are never answered from the cache (`vite.config.ts`).
- His devices' existing local copy (the database Notes uses today) is adopted only by the admin account: the first time `nathaniel` signs in on a device that has it, its records and unsent changes move into his account's database, and its sync state stays valid (the server id is kept, section 9), so nothing re-downloads and nothing unsent is lost. Any other account signing in on that device never opens it **(Claude's call)**.
- The Summary button shows only for the admin. Notes makes summaries itself with its own `ANTHROPIC_API_KEY` (the same prompt, model, limits and stored summary files as before); without the key, summaries are off (`/api/summary` answers 404) and everything else works. The key never reaches the browser or the log.

### 6.3 GetFlashed

- `users` gains `tidal_account_id` (unique). Sign-in is only through Tidal: the register, password log-in and password-change routes go, with `ALLOW_SIGNUP` and `TIDAL_SYNC_USER`. A GetFlashed user row is made the first time a Tidal account signs in to GetFlashed. Its username is the Tidal username, kept up to date from Tidal.
- Everything else already belongs to a user and stays as it is: decks, cards, reviews, media, exams, settings, reminders, the encrypted AI key, export and restore.
- Settings: "Delete my account" becomes "Delete my GetFlashed data" (decks, cards, reviews, exams, settings; asks for the word DELETE); the account itself is Tidal's. When Tidal deletes an account, GetFlashed and Notes delete that account's data only when Tidal says so explicitly (section 6.4), never on an error.
- GetFlashed has no route for Notes and calls nothing of Notes'. Its saved AI keys serve only its own card generation and explanations, per account, as now.
- Migration keeps `password_hash` and every other column (new columns only), so the old GetFlashed still runs on the new database if we switch back. New users get a `password_hash` that can never match (not a bcrypt hash), so old GetFlashed can't sign them in.
- Restoring a backup (which replaces all of the account's decks) asked for the password; it now needs a sign-in through Tidal that began in the last 10 minutes, like Tidal's own recent sign-in rule, and the word RESTORE typed. Otherwise: "Sign in again to restore."
- Reminder webhooks to private or loopback addresses are allowed for the admin only, even when `ALLOW_PRIVATE_WEBHOOKS` is on (it is off on live as of 15 Dec). Why: the server makes those requests, so any account could otherwise reach the LAN and the apps' own 127.0.0.1 routes.
- Pictures: GetFlashed keeps them inside `data.db`, on CT 105's main disk (7.8 GB, 5.1 GB free on 15 Dec, shared with every site there), and keeps daily copies of the whole database. So other accounts get 25 MB of pictures each (the admin keeps 200 MB), and new pictures are refused for everyone but the admin when that disk has less than 1 GB free **(Claude's call, builder check)**.

### 6.4 Deleted accounts

Tidal keeps a list of deleted account ids (id and time only) for 90 days. Each app asks for it (`GET /internal/deleted-accounts`, app key) once an hour, and deletes the data of any account on it 7 days after the deletion, keeping nothing **(Claude's call)**. Why the wait: an admin mistake can still be fixed from the backups taken in that week.

## 7. Previews for visitors

Like Tidal's front page: the app's own look, headed with the app's name and "Live preview · read only", the admin's live numbers, and the sign-in card where the main content would start. The server computes the numbers and sends only them (`GET /api/preview`, no sign-in, cached for 60 seconds); nothing that names or contains a note, folder, deck, card, subject or exam ever reaches a visitor **(Nathaniel's option 2; the exact numbers are Claude's call)**:

- Notes: notes, folders, words, pictures and key facts in total; this week, notes written and notes edited; a bar chart of notes edited per week for the last 8 weeks.
- GetFlashed: study streak, total cards, cards due today, reviews today, 7-day accuracy; a chart of reviews per day for the last 30 days.

The sign-in card: "Sign in with Tidal", "Continue with Google" (only when Tidal offers Google), "Create a Tidal account", and one line: "Notes uses your Tidal account." In GetFlashed, the same with its name.

## 8. The look

Each app keeps its own look (Notes' and GetFlashed's current styles and accents); only the front page, the sign-in card, the waiting card and the account part of Settings are new. Tidal's `/connect` card uses Tidal's look and names the app with its icon.

## 9. Moving his data in

- Tidal: nothing moves; it gains the new tables (codes, grants, deleted accounts) in one migration. His account is `nathaniel`. Old Tidal refuses a database with a newer schema version (`server/db.mjs`), so the way back for Tidal is a down script (`deploy/accounts-down.mjs`) that drops the new tables and sets the version back, keeping every session, subject and exam made since the switch. It is tested in the suite and rehearsed on the preview **(Claude's call, builder check)**.
- Notes, on the first start of the new server: if `NOTES_DATA/records` exists and `accounts/` doesn't, the whole store is **copied** into `accounts/<admin id>/`, keeping `meta.json`'s server id so his devices' sync state stays valid. The originals are left untouched, never moved or deleted. A count and fingerprint check (records, assets, summaries, bytes) runs after the copy and the server refuses to start on any mismatch. Until he first signs in to the new Notes, the admin has no grant; the copy needs only the admin id.
- GetFlashed, on the first start: a migration adds the column; the existing user (there is one, his) gets `TIDAL_ADMIN_ACCOUNT_ID`. If there were ever more than one user and no `TIDAL_SYNC_USER`, the migration stops and asks rather than guess.
- Checks against the live copies before any switch: every note record, asset and summary byte-identical; every deck, card, review, exam and setting row identical apart from the new column.

## 10. Preview and switch-over

- Preview on CT 105 beside the live apps (LAN and Tailscale only): `tidal-next` on :8791, `notes-next` on :8792, `flashcards-next` on :8793, each with its own copy of today's live data under `/var/lib/<app>-next`, own env file, own new keys, its app addresses pointing at the other previews. Not enabled at boot. Google sign-in can't work there (Google's redirect is registered for tidal.amondsen.uk only), so the preview uses Tidal passwords. Building and running the preview needs no change to live units or data.
- Switch-over, later, only on his word: PBS backup of CT 105; data copies; the new keys and `TIDAL_ADMIN_ACCOUNT_ID` written into all three env files by one script; Tidal first (old contract still on through `TIDAL_SYNC_KEY`), then Notes and GetFlashed together, then `TIDAL_SYNC_KEY` removed. The way back for each app is its old code on its untouched old data (Notes' originals are never moved; GetFlashed's migration only adds), plus a script that carries changes made after the switch back into the old layout. The way back is rehearsed on the preview before the switch.
- Bench `deploy.sh` learns the new files; browser tests in `study-bench` updated for sign-in through Tidal.

## 11. Hardware

CT 105's main disk (7.8 GB, 5.1 GB free) is the real limit for GetFlashed's pictures and its daily database copies, which is why other accounts get 25 MB of pictures (6.3); a bigger CT 105 disk lifts it. The notes disk (4.8 GB, 19 MB used) is the first limit if other people put many pictures in Notes; the per-account limit (6.2) keeps one account from filling it. A bigger notes disk lifts it. CPU and memory: background sync is one small request per active account per 15 seconds per app, fine at 100 accounts on CT 105.

## 12. Left to the builder

- Exact route names beyond those fixed here, file layouts for Notes' sessions and grants, table shapes.
- The preview charts' drawing, the cards' exact wording beyond what is quoted here.
- Test layout: `node:test` for the servers, Vitest for Notes' and Tidal's pages, the bench's Playwright for the browsers.

## 13. The contract between the apps (fixed before planning)

All three plans build against exactly this. Names here are final; anything not named is the builder's.

### 13.1 Settings (environment)

| App | Variable | Meaning |
|---|---|---|
| Tidal | `TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL` | each app's public address, no trailing slash; codes go only to `<it>/auth/callback`. Unset: that app can't sign in |
| Tidal | `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` | each app's key, 32+ characters, different from each other and from `TIDAL_SYNC_KEY` (checked at start) |
| Tidal | `TIDAL_SYNC_KEY` | optional now: the old contract (acts on the admin, no grant) while set |
| Notes, GetFlashed | `TIDAL_URL` | Tidal over 127.0.0.1, for server-to-server calls (as today) |
| Notes, GetFlashed | `TIDAL_PUBLIC_URL` | Tidal's public address, where the browser is sent to sign in |
| Notes, GetFlashed | `TIDAL_APP_KEY` | that app's key (Tidal's `TIDAL_NOTES_KEY` or `TIDAL_FLASHCARDS_KEY`) |
| Notes, GetFlashed | `TIDAL_ADMIN_ACCOUNT_ID` | the admin's Tidal account id (a UUID) |
| Notes | `ANTHROPIC_API_KEY` | Notes' own Anthropic API key, for the admin's AI summaries. Unset: summaries are off, nothing else changes |
| Notes | `NOTES_SUMMARY_MODEL` | optional, the summary model; default `claude-sonnet-5-5` |
| Notes | removed: `NOTES_PASSWORD`, `TIDAL_SYNC_KEY` | |
| GetFlashed | removed: `ALLOW_SIGNUP`, `TIDAL_SYNC_USER`, `TIDAL_SYNC_KEY` | |

### 13.2 Browser hand-over

1. App: `GET /auth/start?via=password|google|signup` sets the app's flow cookie (`notes_flow` / `gf_flow`: HMAC-signed `{state, verifier, exp}`, `HttpOnly`, `SameSite=Lax`, `Path=/auth`, `Secure` over HTTPS, 600 s) and answers 302 to `TIDAL_PUBLIC_URL/connect?app=<notes|flashcards>&state=<s>&code_challenge=<c>&via=<v>`. `state` and the verifier are 32 random bytes, base64url; `c` = base64url(SHA-256(verifier)). Limited per address (30 starts in 15 minutes).
2. Tidal: `GET /connect?…` (server route) checks `app` is configured, `state` and `code_challenge` are 43 base64url characters, `via` is one of the three; sets `tidal_connect` (HMAC-signed `{app, state, challenge, via, exp}`, `HttpOnly`, `SameSite=Lax`, `Path=/`, 600 s) and answers 302 to `/?connect=1`. Anything wrong: 302 to `/?connect=invalid`.
3. Tidal page, `?connect=1`: `GET /api/connect` → `{ app: { id, name }, via, auto }` from the cookie, or 404 when there is none. `auto` is true only when a sign-in made on this connect request started the current session in the last 2 minutes (the server re-signs the cookie with that session's hash at sign-in); only then does the page ask for the code without the tap. A URL parameter never grants it (ruling 15 Dec, task 3 review). Signed out: sign-in card headed "Sign in to continue to <name>" (`via=google` starts Google at once, `via=signup` opens Create an account). Signed in and not declined: "Continue to <name> as <displayName>" and "Use another account". Declined: "This account was not approved."
4. `POST /api/connect/approve` (signed in, same-origin, not declined; waiting accounts are allowed) → `{ redirect: "<app URL>/auth/callback?code=<code>&state=<state>" }` and clears `tidal_connect`. `POST /api/connect/cancel` clears it and answers `{ redirect: "<app URL>/?signin=cancelled" }`. The code: 32 random bytes base64url, stored as SHA-256, single use, 60 s, bound to app, account and challenge.
5. The sign-up push names the app when `tidal_connect` is present: "… signed up with a password from Notes and is waiting for approval."
6. App: `GET /auth/callback?code&state` checks the flow cookie and `state`, clears the cookie, calls 13.3's token route, starts its session, 302 to `/`. Any failure: 302 to `/?signin=failed` (reason logged). `?signin=cancelled` shows nothing special.

### 13.3 Server to server (all over `TIDAL_URL`)

Every route: `Authorization: Bearer <app key>`. Refused with 403 when the request carries `cf-connecting-ip` (it came through the tunnel). JSON in and out.

- `POST /internal/connect/token` body `{ code, codeVerifier }` → 200 `{ account, grant }` or 400 `{ error: "invalid_code" }` (unknown, used, expired, other app, verifier mismatch: one answer for all). The code is used up even when the verifier is wrong.
- `account` everywhere is `{ id, username, displayName, status: "pending"|"approved"|"declined", role: "admin"|"user" }`.
- `grant`: 32 random bytes base64url. Stored as SHA-256 with app, account id, created and last-used times, revoked time and reason. Not tied to the users table by a cascade, so a deleted account's grants still answer "deleted". 50 newest kept per (account, app). Revoked rows kept 90 days.
- Per-account routes also send `X-Tidal-Grant: <grant>`. Tidal checks: the grant exists, belongs to the key's app, isn't revoked, and its account exists and is approved (pending is refused on everything but `/internal/account`). Refusals: 401 `{ error: "unknown_grant" }`; 403 `{ error: "grant_ended", reason: "revoked"|"declined"|"deleted"|"pending" }`. Apps end sessions only on 403 with reason `revoked`, `declined` or `deleted`.
- `GET /internal/account` → 200 `{ account }` (pending included).
- `GET /internal/timer?app=<notes|flashcards>`, `POST /internal/timer`, `POST /internal/reconcile/notes` (Notes' key only), `POST /internal/reconcile/flashcards` and `POST /internal/exams/flashcards` (GetFlashed's key only): same bodies and answers as today, on the grant's account.
- `POST /internal/subjects/blank` (Blank's key and grant only) body `{ name }` → 200 `{ subject: { id, name, color } }`: the account's subject not deleted with the same name (compared as reconcile compares names), or a new one in Tidal's colour that Notes and GetFlashed then get at their next reconcile; 400 `{ error }` for an empty name, 409 `{ error }` when the account already has 200 subjects (added 17 Dec for Blank, ruling T8).
- `GET /internal/deleted-accounts` (key only, no grant) → `{ accounts: [{ id, deletedAt }] }`, the last 90 days.
- Old contract: `Authorization: Bearer <TIDAL_SYNC_KEY>` with no `X-Tidal-Grant` acts on the admin exactly as today, only while `TIDAL_SYNC_KEY` is set.
- Grants are revoked (reason `revoked`) by: a password change, Sign out everywhere (`POST /api/me/sign-out-everywhere`, which also ends every Tidal session of the account, the current one included), an admin password reset. Reason `declined` by a decline, `deleted` by account deletion (own or admin).
- Notes and GetFlashed never call each other. Notes' only other outbound call is the Anthropic Messages API (`https://api.anthropic.com/v1/messages`) for the admin's summaries, with its own `ANTHROPIC_API_KEY`.

### 13.4 What each app's page asks its own server

- `GET /api/me` → `{ account: { id, username, displayName, status, role } | null, tidalUrl }` (Notes adds `unsent`-related nothing; the page knows that). Never cached.
- `GET /api/preview` → the numbers in section 7, no sign-in, `Cache-Control: public, max-age=60`.
- `POST /api/logout` ends this device's session.
- Session cookies: Notes `notes_session`, GetFlashed keeps `gf.sid`; Tidal keeps `tidal`.

## 14. Change after his first look (17 Dec): demos instead of numbers in Notes and GetFlashed

His words, after trying the preview: the Notes numbers page "doesn't actually show anything from the website"; signed out, Notes should look like the live app does today for someone not signed in (the full editor with the "Welcome to Notes" note, editable), "add the Tidal login section, maybe in the left sidebar", editable "but it doesn't actually save anything", "a bit nicer and clean", because it "shows you what it does and it doesn't reveal anything". GetFlashed "kind of the same". Tidal keeps its island preview (section 7 stands for Tidal).

So, replacing section 7 for Notes and GetFlashed:
- **Notes, signed out (and waiting):** the real app in demo mode, seeded with the welcome note and its folder (as a new local user saw before). Everything works in the page (typing, toolbar, Draw, pictures, key facts, pages view) but nothing is saved: a throwaway browser database per page load, deleted on the next load and when the page closes; no server data calls. The sidebar's bottom, where "Sign in to sync" is today, holds the Tidal section: "Sign in with Tidal", "Continue with Google" (only when Tidal offers it), "Create a Tidal account", "Notes uses your Tidal account.", and a small "Preview: nothing here is saved." A waiting account sees the waiting card there. None of his data is shown. **(Claude's calls: the exact seed, the wording of the preview line, and where the sign-in message goes.)**
- **GetFlashed, signed out (and waiting):** the real app in demo mode with sample decks (the app's existing sample deck content) that can be browsed and studied (flip, grade, see the next interval), nothing saved (an in-page stand-in for the API, reset on reload); features that need an account (AI generation, import, settings, reminders, exams) say "Sign in to use this". Sign-in in the header and a card on home with the same three choices and line. **(Claude's calls: which sample decks, which features stay usable in the demo.)**
- The numbers-only `/api/preview` routes in Notes and GetFlashed go (nothing uses them, and they showed his numbers to anyone). Tidal's stays.

## 15. Change (17 Dec): Notes and GetFlashed never depend on each other

His rule, firm: Notes and GetFlashed have no dependence on each other in either direction; each may depend only on Tidal. Until now Notes' AI summaries were made by GetFlashed with the AI key saved there, through a route and a key shared by the two apps. That link is gone:
- Notes makes summaries itself (`server/summary-ai.mjs`): the same prompt and note tag, pictures read the same way (PNG and JPEG, at most 20, 5 MB each), the same model (`claude-sonnet-5-5`, or `NOTES_SUMMARY_MODEL`), low effort, 4096 tokens at most, one at a time, 30 an hour, a cut-off or refused summary never kept, and the same routes and stored summary files. Its key is `ANTHROPIC_API_KEY` in `/etc/notes.env`; without it summaries are off and Notes starts and serves as normal.
- GetFlashed loses the route, the shared key and everything only they used. Its own AI features (generate, explain) with each account's saved key are unchanged.
- The switch-over no longer makes or writes a key shared by the two apps. Nathaniel adds Notes' `ANTHROPIC_API_KEY` himself after the switch, with the one-shot console script in the switch plan.
