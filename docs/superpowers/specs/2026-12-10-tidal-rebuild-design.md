# Tidal rebuild: design

Date: 2026-12-10. Status: draft for Nathaniel's review. Mockups: the Design canvas "Tidal rebuild mockups" (https://claude.ai/artifact/HV8diUiiLzadxVxwV5VeHe). The island drawing code behind the mockups is in `.superpowers/island-mockups/` (Python, renders SVG).

Calls Claude made that Nathaniel has not explicitly confirmed are marked **(Claude's call)**. Everything else he decided in the brainstorm.

## 1. Why

- The weekly island on Summary resets every Monday. Nathaniel wants something that builds up slowly so he can see his progress over time, and that feels like a game.
- Tidal is on his portfolio, but visitors can't use it or even see it. He wants proper accounts so other people can sign up, and a page that shows visitors what Tidal is like.
- The current look is uneven (a three-column stat row over a two-column grid, empty space). He wants a clean design that is nice to look at.
- It is a rebuild, not a patch.

## 2. Goals, non-goals, anti-goals

Goals:
- Replace weekly islands with a journey of ten themed islands built by study time, that never resets.
- Accounts: sign in with Google or with a username and password; open sign-up with every new account approved by the admin; an admin panel; a phone notification on each sign-up.
- Tidal's front page is a live, read-only preview of the admin's account with sign-in on it.
- The new look: Summary layout "C" on desktop and its phone version, and the rest of the app in the same style.
- Keep Nathaniel's full history (36h+ as of 9 Dec) and keep Notes and GetFlashed working with his account.

Non-goals for this build:
- Self-set rewards, and full timer cheat checks (both later, section 11).
- Password reset by email (needs a mail service; the admin resets passwords for now).
- Accounts in Notes or GetFlashed, and anything social (leaderboards, friends).

Anti-goals (it fails if any of these happen, even if it works):
- Island progress ever going backwards on its own, or punishing missed days.
- Private data reaching visitors: subjects, exams, what is being studied now.
- A preview that shows stale or copied data.
- Losing or altering Nathaniel's existing history.
- New paid services, or a noticeable load on CT 105.

## 3. Constraints

- Runs where Tidal runs now: CT 105 `websites` on pve2, systemd unit `tidal`, Node 24 at `/opt/node24`, data in `/var/lib/tidal/`, public at tidal.amondsen.uk through the Cloudflare tunnel. Deployed from CT 109 with `bench/deploy.sh tidal`, which gains a build step.
- Server: Node built-ins only, no npm packages (`node:http`, `node:sqlite`, `node:crypto`, `fetch`). Node 24 on CT 105 runs `node:sqlite` without a flag.
- Front end: TypeScript with Vite, like Notes, built on CT 109 (keep to CT 109's load rules: niced, one test worker).
- No secrets in the repo: the Google OAuth client secret, the session-signing secret and the ntfy topic live in the unit's environment on CT 105 and in Vaultwarden.
- Notes and GetFlashed reach Tidal through `/internal/*` with `TIDAL_SYNC_KEY` (subjects, exams, the shared timer, activity for auto-pause). That contract must keep working, bound to the admin's account.
- Scale: up to about 100 accounts (CT 105 is a small shared container).

## 4. Approaches considered

| | How | Trade-off |
|---|---|---|
| 1 | Keep Tidal's way: plain JavaScript page, no build step, built-in SQLite | Smallest, nothing to patch; but the page grows a lot and one big plain page is what got messy |
| **2 (picked)** | **Vite + TypeScript page, like Notes; server stays package-free with Node built-ins** | **Structure and tests for the large new front end; the security-critical server has no packages to keep patched; adds a build step** |
| 3 | GetFlashed's way: Express and packages for sessions, rate limits, passwords | Familiar plumbing, more to keep updated; Nathaniel isn't sure GetFlashed's accounts are secure |

Nathaniel picked 2.

## 5. The island journey

### 5.1 The islands

Ten islands, built one after another. Each finished island stays; the last never finishes. Hours and upgrade costs follow the "middle" pace Nathaniel chose, rounded so every island has a whole number of upgrades **(Claude's call on the rounding)**.

| # | Island | Theme and colours | Study to finish | One upgrade | Upgrades | Unlocks at (total) |
|---|---|---|---|---|---|---|
| 1 | Sandbar | gold sand, turquoise water, lighthouse, beach | 10 h | 10 min | 60 | 0 h |
| 2 | Jungle Falls | deep greens, rock plateau, waterfall, river | 10 h | 15 min | 40 | 10 h |
| 3 | Pharaoh's Sands | orange and gold desert, pyramid, sphinx, the Nile | 10 h | 20 min | 30 | 20 h |
| 4 | Frost Isle | snow and ice, frozen lake, cabin, igloos, penguins | 30 h | 30 min | 60 | 30 h |
| 5 | Candy Isle | light pink, candy castle, chocolate river and fall | 30 h | 45 min | 40 | 60 h |
| 6 | Volcano Isle | black rock, lava rivers, smoke | 50 h | 60 min | 50 | 90 h |
| 7 | Mushroom Grove | teal glowing moss, giant and glowing mushrooms | 50 h | 75 min | 40 | 140 h |
| 8 | Aether Isle | purple, portal, crystals, floating islands | 70 h | 105 min | 40 | 190 h |
| 9 | Shadow Isle | near-black purple, haunted castle, graves, lanterns | 70 h | 120 min | 35 | 260 h |
| 10 | The Grand Isle | white marble and gold, palace, pools, marina | never | 120 min | endless | 330 h |

Changed 14 Dec (his ask): unlocks rounded up to tens; upgrade sizes kept where they divide evenly (Aether Isle 105 min).

On 9 Dec Nathaniel had 36.1 h: islands 1 to 3 finished and Frost Isle at 12 of 60 upgrades.

### 5.2 How progress counts

- Island progress = counted study minutes + boosts. It is computed from the stored sessions and boost records, so it is always consistent with the history.
- Counted minutes: time from timer sessions (started in Tidal, Notes or GetFlashed). Sessions added by hand never count for ordinary accounts. For the admin, hand-added sessions count; an admin-panel switch can turn that off.
- Boosts **(Claude's call, amounts unconfirmed)**: meeting the daily goal on a day adds an eighth of the goal (15 minutes on a 2-hour goal); meeting it on 5 days in a Monday-to-Sunday week adds half the goal (60 minutes on a 2-hour goal). Boosts need a daily goal of at least 1 hour, so a tiny goal can't farm them. Each is earned once per day or week and stored with the goal in force that day, so changing the goal later never removes a boost.
- Boosts are judged on counted minutes only (the same minutes that build islands, after the 4-hour cap), so hand-added time on ordinary accounts can't earn them. The goal ring, streak, goal days and the Stats calendar keep counting all study, as now; when the ring is full but the counted time isn't, the Today card says the boost needs timer time **(Claude's call)**.
- Until the later cheat checks exist, any single timer session counts for at most 4 hours towards islands and boosts; the full length still shows in stats **(Claude's call)**.
- It never goes down by itself. It drops only when the admin deletes one of his own counted hand-added sessions, or when someone uses "Clear all session data" (individual timer sessions still can't be deleted).
- Changed 14 Dec (his answers): any session can be edited or deleted from Stats; island progress follows the stored sessions, so shortening or deleting one lowers it; an edited timed session counts at most its original length (`originalDuration`).
- Migrated history counts exactly as it is: every existing session at full length, no cap, and no boosts for days before the switch-over (there is no record of past goals). Boosts and the cap apply from the switch-over on, and goal changes are recorded from then **(Claude's call, from "add the hours I already have as a start")**. So on switch-over day Nathaniel is exactly where his raw hours put him.

### 5.3 How an island builds up

- Every upgrade adds the next piece, in a designed order per island. Over the first 30% of upgrades the island grows from a 3-by-3 floe to its full square; from 15% to 50% its hills and cliffs rise a level at a time; from 25% to 100% its objects (trees, buildings, creatures) arrive one at a time.
- The last upgrade finishes it: a short celebration, the bridge to the next island is built, and the next island appears as a small floe.
- Living features: each island has one feature tied to an all-time total. It keeps growing after the island is finished, and changes form at milestones. Lighthouse (total hours), waterfall (best streak), pyramid layers (one per 5 goal days), aurora (weeks active), lollipops (one per subject, sized by its hours), lava glow (longest session), mushrooms (one per 10 sessions), floating islands (one per month with 20+ hours: **Claude's call**, changed from "this month's hours" so it never shrinks), lanterns (one per exam or deadline passed), and the Grand Isle keeps adding villas, pools and boats.

### 5.4 The map and the walkthrough

- The Map page is a climb: one island per row, Sandbar at the bottom, straight bridges going up, the Grand Isle at the top. It opens scrolled to the current island. Finished islands are in colour with built bridges; locked ones are grey with a dotted route and the hours they unlock at. Tapping an island shows its name, living feature, when it was finished and the hours spent on it.
- Look: flat squares seen from above with a slight tilt (each block's top and front face), block ground and cliffs, rounded detailed objects, a flat 2D sea with soft shallows and foam. The mockup boards "Archipelago map", "Every island, finished" and "How an island builds up" are the reference, and the Python in `.superpowers/island-mockups/` is the reference implementation to port to TypeScript (drawing SVG in the browser).
- Walkthrough: the first time Nathaniel signs in after the rebuild, an animation replays his history island by island and ends on Frost Isle. "Replay journey" plays it again. New accounts get a short intro instead (Sandbar rising, what upgrades are).

## 6. Accounts

- Sign in with Google (OAuth 2.0 authorisation code flow with PKCE; the ID token's signature, audience and expiry are checked against Google's keys with `node:crypto`), or with a username and password (scrypt hashes). A password account can link Google later in Settings, and can add an email address for the future email resets.
- Usernames: 3 to 24 characters, letters, digits, `.`, `_`, `-`, unique ignoring case **(Claude's call)**.
- Sign-up is open, but every new account starts as waiting for approval. A waiting person is signed in but only sees the front page, where the sign-in card is replaced by the waiting card (section 7). Once approved, their next visit opens their own Summary with no extra step.
- Declined sign-ups are kept as declined so the same Google account or username can't keep signing up; signing in with one shows "This account was not approved" **(Claude's call)**.
- Each new sign-up sends a push to Nathaniel through his existing ntfy server, with the name and a link to the admin panel.
- Limits: at most 100 accounts including waiting ones, changeable in the admin panel; sign-in and sign-up attempts are rate-limited per IP address, and repeated wrong passwords lock that username for a while **(Claude's call on the numbers)**.
- Sign-in sessions: server-side session records, cookie `HttpOnly`, `Secure`, `SameSite=Lax`, 90 days sliding; signing out or a password change ends them.
- Everyone's data is separate: subjects, study sessions, exams, settings, timer and island progress all belong to one account.
- People can delete their own account and all its data from Settings **(Claude's call)**.

### 6.1 Admin panel

Nathaniel's account is the admin (the only one). The admin panel has:
- the queue of waiting sign-ups with Approve and Decline;
- every account with how it signs in, when it was created and last used, and its total hours;
- reset a password (sets a temporary one, shown once), and delete an account with its data;
- the account limit, and the switch for whether his hand-added sessions count towards his islands.

## 7. The front page

- Signed-out visitors (and waiting ones) at tidal.amondsen.uk see a live, read-only preview of the admin's account: the same live data, so it never goes out of date. Title "Tidal", with the line "Live preview · read only".
- It shows: the current island card (picture, progress, "View the map"), Today, This week, the totals, the strip of all ten islands, and the Map page read-only.
- It never shows: subjects, the exams card, whether the timer is running, the Stats page, individual days, Settings. The server sends only the allowed fields to visitors; hidden data never reaches their browser.
- The card where the timer sits on Summary is the sign-in card for visitors (Continue with Google; username and password; Create an account), and the waiting card for someone waiting: "Thanks for signing up, [name]. New sign-ups require admin approval. You will be signed in automatically once your account has been approved. In the meantime, you can view the live preview." Mockup boards: "Front page: live preview" and "Front page while waiting for approval".

## 8. The look

- Summary on desktop is layout "C": a three-column grid. Row one: the island card across two columns (picture, island name and number, progress, next upgrade, Open the map, Replay journey) and the timer card. Row two: Today (goal ring, boost earned), This week (day squares, studied, goal days), totals (total studied, streak, islands finished, weeks active). Row three: Exams and coursework across two columns, and Subjects. Every card edge lines up.
- On a phone: one column in the same order, with a bottom tab bar (Summary, Map, Stats, Exams, Settings). Board "Summary C on a phone".
- Style: dark as mocked (near-black background, slightly lighter cards with a thin border, large rounded corners, Inter, blue accent `#4ea3ff`). The light and automatic appearance settings stay, with a light version of the same tokens **(Claude's call)**.
- Stats, Exams, Settings and the admin panel are not mocked: they use the same grid and card style. The current features on them stay (calendar of days, add session, exams list, subjects editing, auto-pause, the Studying? question).
- "Clear all session data" stays in Settings. It now also resets island progress to the start, so it asks the person to type a confirmation first **(Claude's call)**.
- Interface text in British English with UK date formats **(Claude's call)**.

## 9. Data, migration and the other apps

- Storage moves from `tidal.json` and `auth.json` to one SQLite file in `/var/lib/tidal/` (`node:sqlite`).
- Migration: Nathaniel's existing subjects, study sessions (timer and hand-added, keeping which is which), exams and settings move into the admin account. His sign-in becomes username `nathaniel` with the current Tidal password, and he can link Google after. `tidal.json` and `auth.json` are kept untouched as a backup. The migration is tested on a copy first.
- Notes and GetFlashed keep using `/internal/*` exactly as now; those calls act on the admin's account.

## 10. Rollout

- Build and test the new version beside the old one (another port, a copy of the data), then switch the tunnel over; the old version stays ready to switch back to.
- Suggested order: (1) foundations: the TypeScript page shell, SQLite, accounts, migration, admin panel, front page; (2) the new look for every page; (3) the island journey: drawing, progress, map, walkthrough, celebrations. The builder may reorder if a different order is safer.

## 11. Later, not in this build

- Rewards Nathaniel sets himself, for hour milestones or finishing an island.
- Timer cheat checks (for example a "still studying?" check on long sessions), which then replace the 4-hour cap.
- Password reset by email once a mail service is set up.
- Accounts in Notes and GetFlashed, possibly signing in through Tidal.

## 12. Left to the builder

- The exact build order of each island's objects and terrain, the living features' thresholds and forms (a visible change roughly every 10 hours of study), and the celebration and walkthrough animations.
- API routes, the database schema, and how the island drawing is structured in TypeScript.
- Tests: `node:test` for the server, as now, and Vitest for the page, like Notes.
- The light theme's colours.

