# Tidal

Tidal is a self-hosted study tracker that runs in any browser. It times study by subject, measures each day against a daily goal, and keeps streaks, weekly reviews and all-time statistics. Timed study also builds an island journey: ten themed islands, each finished one visible piece at a time. Tidal is the hub of four study apps. It holds the master list of subjects and of exams and coursework, and Notes, GetFlashed and Blank sign in through it, run its timer and keep their own lists in step with it. Anyone can sign up for an account, and the admin approves each one. The page is React and TypeScript, built with Vite; the server is a single Node process with no dependencies, and keeps everything in one SQLite file.

**Version 1.0.0.** See [CHANGELOG.md](CHANGELOG.md) and the [release notes](docs/release-notes/v1.0.0.md).

## Highlights

- **Study tracking.** A timer per subject, sessions added by hand, and editing of any session, with a daily goal, streaks, weekly reviews and all-time statistics.
- **The island journey.** Ten islands, from the Sandbar to the Grand Isle, built from timed study and boosted by meeting the daily goal. Every upgrade adds a visible piece, and progress is worked out afresh from the stored sessions, so it always agrees with the history.
- **Idle and long-session checks.** Sessions started in another app pause when nobody is active, and a long-running timer stops counting towards the islands until its owner confirms they are still studying. Stats always shows the whole length.
- **Accounts with approval.** Username and password or Google sign-in, an admin panel with an account limit, and a phone notification for each sign-up.
- **One sign-in for four apps.** Notes, GetFlashed and Blank sign in through Tidal with a one-time PKCE code and a per-account grant, and keep their subjects, exams and timer in step with it.
- **AI on each account's own key.** Each account saves its Anthropic key in Tidal, encrypted at rest, and Tidal makes the AI calls for Notes and GetFlashed with it.
- **Small and self-contained.** A server with no dependencies, one database file, and a strict Content Security Policy.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Deployment](#deployment)
- [Testing](#testing)
- [Project structure](#project-structure)
- [API overview](#api-overview)
- [Security and privacy](#security-and-privacy)
- [Versioning](#versioning)
- [Licence](#licence)

## Features

Tidal has five pages: **Summary**, **Map**, **Stats**, **Exams** and **Settings**. On a phone they sit in a tab bar at the bottom. The admin also has the admin panel (`/admin`). Every account has its own subjects, sessions, exams and coursework, settings, timer and island journey.

### Tracking study

- **Timer.** Pick a subject, then start, pause or resume (Space does the same while nothing else has focus and no dialog is open), and End. One subject runs at a time, and a session shorter than 10 seconds is not kept. Notes, GetFlashed and Blank can run the same timer. Each session records where it was studied, which Stats shows as "Added by hand", "Tidal", or the app and what was open there. While the timer runs, the header shows its time (or Paused) as a link back to the Summary.
- **Add session** records revision you did not time: the subject, date, start time and length (a minute to 24 hours). It is refused if it overlaps time you have already recorded, if it would end in the future, or if a running timer covers that time (stop the timer first).
- **Editing.** Any session, added by hand or timed in Tidal, Notes, GetFlashed or Blank, can be changed (its subject, start time or length) or deleted, from the Stats calendar. The same checks apply as for adding one. A changed session spans exactly its new length with no pauses, and a timed one remembers its length from before its first change (`originalDuration`).
- **Auto-pause** (*Pause when idle*). A session started in Notes, GetFlashed or Blank pauses once nothing has been typed, clicked or scrolled in Notes, GetFlashed or Tidal, or in a Blank sitting on that subject, for 5 to 60 minutes (10 to begin with, or Off). The idle time is not counted, and the session carries on by itself at the next activity. A session started in Tidal never pauses on its own, so you can study away from the screen.
- **Check long sessions.** A running timer has a checked point: the last moment Tidal knows you were studying. Activity while the timer is still counting moves it up to now, and so does answering "Still studying?" (`POST /api/timer` with `{ "action": "confirm" }`). Once a timer passes its checked point plus the *Check long sessions* interval (1, 2, 3 or 4 hours; 3 to begin with; a saved Off became 3 and 6 became 4), Tidal asks "Still studying?", activity no longer moves the point, and the time after it does not count towards the islands until you answer. The question offers Keep going, Stop now, and Stop and fix the length, which stops the timer and opens the saved session to correct it; closing the question confirms nothing. Meanwhile the timer card reads "Not counting: are you still studying?". Nothing stops on its own, and Stats always shows the whole length. When the timer stops, the most the session can count towards the islands is saved with it (`countedMax`).
- **The Studying? question.** With the timer off, steady work in Notes or GetFlashed makes a small card there offer to start it. Tidal keeps the settings (on or off, and after 1, 2, 3, 5 or 10 minutes; 2 to begin with). *Not now*, in any of them, stops all of them asking for 30 minutes.

### Goals and statistics

- **Daily goal.** 2 hours to begin with, anywhere from 15 minutes to 12 hours in Settings. A day counts as met once you reach it.
- **Summary**, the home page: the island card; the timer; **Today**, a ring against the daily goal with what is left, "Goal reached" or the island boost; **This week**, a dot for each day, with **Review** for the week's breakdown (total, daily average, goals met, each day's study by subject against the goal line, and time per subject); the totals (Total studied, Streak, Islands finished, Weeks active); the next five exams and coursework; and each subject's time this week. The streak is the number of days in a row that met the daily goal, counting back from today.
- **Stats**, for all time: total time, days studied, best streak and longest session; a month calendar where a day lists its sessions, each opening to be changed or deleted, with *Add session* for that day; time per subject; which weekdays you study most (By weekday); and every week so far (All weeks), each opening its review.

### The island journey

Timed study builds a journey across ten islands, defined in `shared/islands.json`, which the server and the page both read. Each island is built in upgrades, and every upgrade adds a visible piece to its picture. Finishing an island builds a bridge to the next one; the Grand Isle never finishes.

| # | Island | Unlocks at | Finishes after | One upgrade | Upgrades | Living feature |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | Sandbar | 0 h | 10 h | 10 min | 60 | Lighthouse: rises with your total hours |
| 2 | Jungle Falls | 10 h | 10 h | 15 min | 40 | Waterfall: grows with your best streak |
| 3 | Pharaoh's Sands | 20 h | 10 h | 20 min | 30 | Pyramid: a new layer every 5 days you meet your goal |
| 4 | Frost Isle | 30 h | 30 h | 30 min | 60 | Aurora: brighter for every week you study |
| 5 | Candy Isle | 60 h | 30 h | 45 min | 40 | Lollipops: one per subject, sized by its hours |
| 6 | Volcano Isle | 90 h | 50 h | 1 h | 50 | Lava: glows with your longest session |
| 7 | Mushroom Grove | 140 h | 50 h | 1 h 15 min | 40 | Mushrooms: one more every 10 sessions |
| 8 | Aether Isle | 190 h | 70 h | 1 h 45 min | 40 | Floating islands: rise with every month you study 20 hours |
| 9 | Shadow Isle | 260 h | 70 h | 2 h | 35 | Lanterns: one for each exam or deadline you get through |
| 10 | The Grand Isle | 330 h | never | 2 h | no end | Never finishes: it keeps adding villas, pools and a marina (its picture fills over its first 40 upgrades) |

The hours are journey progress: counted study plus boosts.

**How progress is counted.** The server works out each account's place afresh from its stored sessions and goal history every time it sends the state (`journey` in `GET /api/state`), so it always agrees with the history: editing or deleting a session moves the journey back.

- *Counted study.* Timer sessions count, whether started in Tidal or in one of the apps. Sessions added by hand count only for the admin, while the admin's switch is on (see "The admin"). A timer session counts at most its length before any change (`originalDuration`), and at most its `countedMax` (its checked point plus the *Check long sessions* interval). A session counts on the day it started, and days and weeks follow `TIDAL_TIME_ZONE`.
- *Boosts.* A day whose counted study meets a daily goal of an hour or more adds an eighth of that goal, and the fifth such day in a Monday-to-Sunday week adds half the goal as well. Each day is judged by the goal in force that day. Time added by hand fills the Today ring but earns no boost; the Today card then says "The boost needs timer time", and an earned boost shows as, for example, "+15 min island boost".
- *The start.* An account's journey starts at its first goal record (`goalHistory[0].at`): the account's creation, or for the admin the import from the earlier Tidal. Study before the start counts in full, with no cap and no boosts. A timer session saved after the start but before the timer checks existed (with no `countedMax`) counts at most 4 hours (`capMins`).
- *Living features.* Each island's feature grows from all study, whatever its source and at full length, as Stats counts it: total hours, best streak, days the goal was met, weeks active, hours per subject, the longest session, the number of sessions, months with 20 hours or more, and exams and coursework whose time has passed.

**On the page.**

- *Island card* (Summary): the current island and its upgrades, how much study adds the next piece, and its living feature. Pieces added since the card last showed the island drop in one after another, with a "+N pieces" tag; a running timer adds them live as it reaches each upgrade. *Open the map* and *Replay journey* sit beneath it.
- *Map*: the whole archipelago, from the Sandbar at the bottom to the Grand Isle at the top. Each island opens a sheet with its living feature and where it stands: finished (with the date and the hours studied while it was built), current (its upgrades), or locked (the hours at which it unlocks).
- *Session moment*: after End, when the session earned pieces, the island is shown large as it stood when the session started, and each new piece drops in while the count rises to "+N upgrades". Beneath it are the time and subject, with how much counted when not all of it did. It stays until Continue or Escape.
- *Celebration*: when an island is finished, its last pieces drop in, it shakes and bursts, and the next island appears in its place. It plays once for each island, on opening Tidal if the island was finished while it was closed or in a hidden tab, and stays until Continue.
- *Walkthrough*: plays when an account has not yet seen its journey, and again on *Replay journey*. It shows each island so far in turn, ending on the current one; on the Sandbar it is a short intro instead ("Every bit of timed study adds a piece to your island." and "Finish it to build a bridge to the next one."). It ends by itself, or on Skip or Escape, and the server records that the account has seen it (`POST /api/journey/seen`).
- With the system's reduced-motion setting, the session moment, the celebration (the finished island, then the new one) and the walkthrough are shown still and wait to be closed.

### Exams and coursework

The Exams page lists exams and coursework deadlines with a countdown, soonest first. Each entry has a name, a date and time, an optional subject and notes, and, for an exam, a place and a length. Coursework can be marked as completed, with the tick on its row or the sheet's *Mark as completed* switch; it then shows Completed in place of the countdown and stays where it is, greyed. Entries that have ended wait behind *Show N past entries*. The Summary shows the next five, leaving out completed coursework.

GetFlashed shares this list, and a change on either side reaches the other, the newest change winning. Deleted entries are remembered for 90 days so that a sync cannot bring them back. Blank reads the list, without completed coursework, and changes nothing.

### Settings

| Section | Setting | Choices | To begin with |
| --- | --- | --- | --- |
| Daily goal | Study goal | 15 minutes to 12 hours, in steps of 15 minutes | 2 hours |
| Auto-pause | Pause when idle | Off, or 5, 10, 15, 20, 30, 45 or 60 minutes | 10 minutes |
| Auto-pause | Check long sessions | 1, 2, 3 or 4 hours | 3 hours |
| Study question | Ask if I'm studying | On or Off | On |
| Study question | Ask after | 1, 2, 3, 5 or 10 minutes | 2 minutes |
| Appearance | Theme | Light, Dark or Automatic | Automatic (Light for data from the earlier Tidal) |

The other sections:

- **Subjects**: add, rename, recolour or delete. A name is up to 80 characters, the colours come from a palette of 12 (a new subject starts on an unused one), and an account holds at most 200 subjects. Deleting a subject stops a timer running on it.
- **Account**: the username, display name and email address, the password, Google, *Sign out*, and *Sign out everywhere*, which signs you out of Tidal, Notes, GetFlashed and Blank on every device, this one too.
- **AI**: the account's Anthropic key, "Used for Notes summaries and GetFlashed cards. Billed to your Anthropic account." A saved key shows as Saved, with Replace and Remove.
- **Data**: *Clear all session data* deletes every session, once you type `clear` to confirm. Subjects and settings are kept, and the island progress starts again.
- **Delete account**, which is not offered to the admin.

### Accounts and security

People sign up with a username and a password, or with Google, and every new account waits until the admin approves it. On the page this is the front page (Sign in and Create an account), the waiting and declined cards, the account part of Settings and the admin panel.

**Signing up and signing in**

- **Usernames and passwords.** A username is 3 to 24 letters, digits, `.`, `_` or `-`, and `Sam` and `sam` are the same one. A new password is 8 to 200 characters, with a capital letter, a number and a special character (anything that isn't a letter or a digit, a space included). Passwords from before that rule still sign in. A password is kept only as a scrypt hash. A display name (1 to 60 characters) can be given too; without one it is the username.
- **Waiting for approval.** Signing up (`POST /api/signup`) signs the new account in, but its study data stays closed ("Waiting for approval.") until the admin approves it. The waiting card checks every 30 seconds and opens the Summary as soon as the account is approved, with no sign-out.
- **Declined.** A declined account can't sign in or use its data ("This account was not approved."). It is kept, so the same username or Google account can't sign up again, and only the admin can delete it.
- **The account limit.** 100 accounts that are waiting or approved, the admin's included. The admin can change it, from 1 to 1000. At the limit, sign-ups answer "Sign-ups are closed for now."
- **Staying signed in.** Signing in (`POST /api/login`) sets the cookie `tidal`, which scripts can't read (`HttpOnly`, `SameSite=Lax`, and `Secure` behind HTTPS). A device stays signed in until it has gone unused for 90 days. An account keeps its newest 50 sign-ins: signing in on one more device signs the oldest out.
- **Wrong passwords.** From the fifth wrong one in 15 minutes from one address, or the tenth in a day for one username, a sign-in has to wait a minute, and each wrong one after that doubles the wait, up to an hour. Checking the current password, when you change your password, take Google off or delete your account, counts the same way. The waits are kept in memory, so a restart ends them. A failed sign-in always takes at least half a second, and an unknown username costs the same hashing as a real one.
- **Other limits.** Sign-ups are limited to five an hour from one address (those with Google are not), and starts of a sign-in with Google to 30 in 15 minutes. Each limit for an address counts an IPv6 address by its /64, the block one home is usually given.

**Your own account**

Anyone signed in, waiting or approved, can look after their own account (`/api/me`):

- change the display name, and the email address (up to 200 characters; blank removes it);
- change the password, with the current one. That signs the account's other devices out and ends its sign-ins to the apps; this one stays signed in.
- delete the account (`DELETE /api/me`), by typing its username to confirm and giving the current password. Its data and sign-ins go with it. The admin's account can't be deleted.
- link a Google account (`/auth/google/start?link=1`), or take it off (`DELETE /api/me/google`);
- sign out everywhere (`POST /api/me/sign-out-everywhere`), which ends every Tidal sign-in of the account, this one too, and its sign-ins to the apps.

So that a stolen sign-in can't take an account over:

- a first password, for an account that signs in with Google alone, needs a Google sign-in from the last 10 minutes, and so does deleting such an account;
- linking Google needs a sign-in (by password or by Google) from the last 10 minutes, and an account holds one Google account only;
- taking Google off needs the current password, so the account has to have a password first. It signs the other devices out too.
- a declined account can't change or delete itself. The admin can still delete it.

**The admin**

The admin is the account the first start makes (see [First start](#first-start)). The admin panel has three parts, Waiting for approval, Accounts and Limits, and the header shows how many accounts are waiting. Its routes are for the admin only:

- `GET /api/admin/accounts`: the list of accounts, the admin first: each one's status, how it signs in (password, Google or both), when it was made and last used, how long it has studied, and which apps it is signed in to, with the account limit.
- `POST /api/admin/accounts/<id>/approve` and `/decline`: approve or decline an account (a declined one can be approved later). Declining ends the account's sign-ins to the apps.
- `POST /api/admin/accounts/<id>/reset-password`: gives a temporary password (16 characters that pass the rule for new passwords), shown once in the reply, and signs that account out everywhere, the apps included. The person can sign in with it straight away.
- `DELETE /api/admin/accounts/<id>`: deletes an account, with its data and its sign-ins.
- `GET` and `PATCH /api/admin/config`: the account limit (`accountLimit`), and *Count my hand-added sessions towards my islands* (`adminHandAddedCount`, on to begin with), which decides whether the admin's sessions added by hand count towards the admin's island journey.

The admin's own account can't be approved, declined, reset or deleted there. Its password is changed through its own account (`PATCH /api/me`), or with `tidal-set-password` if it is forgotten.

**Google sign-in**

It is off until it is set up (see [Google sign-in](#google-sign-in-set-up) under Deployment). Tidal asks Google for the `openid email profile` scopes and no more.

`GET /auth/google/start` sends the browser to Google to choose an account, and Google sends it back to `/auth/google/callback`. The browser then goes on to one of these (for a `failed`, `declined` or `closed` one, `journalctl -u tidal` says why):

| Address | Meaning |
| --- | --- |
| `/` | Signed in. |
| `/?connect=resume` | Signed in, with an app's sign-in waiting to continue. |
| `/?signin=failed` | Something was wrong. A start goes here straight away, without going to Google, once its address has started 30 in 15 minutes. |
| `/?signin=declined` | The Google account belongs to a declined account. |
| `/?signin=closed` | A Google account Tidal hasn't seen, while sign-ups are closed. |
| `/?google=linked` | A link was made, to the account signed in on this browser. |
| `/?google=failed` | A link was refused or went wrong. |
| `/?google=stale` | A link was asked for from a sign-in more than 10 minutes old. It goes here straight away, without going to Google. |

While an app's sign-in is waiting, the three `signin` failures add `&connect=1`.

- A Google account Tidal hasn't seen always gets a new waiting account, never an existing one matched by email address. Its username comes from the start of its email address (with digits added if that is taken) and its display name from its Google name. Its email address is kept only when Google says it has checked it.
- A sign-in with Google has to be finished within 10 minutes (`TIDAL_GOOGLE_FLOW_MS`). Meanwhile it is kept in the signed cookie `tidal_g`, which goes back only to `/auth/google/`.
- `GET /api/auth-options` tells the page, with no sign-in, whether to offer Google: `{ "google": true }` once it is set up.

**Sign-up notifications**

With `TIDAL_NTFY_URL` set to an ntfy topic address, every new sign-up, by password or by Google, sends a notification there: *New Tidal sign-up*, with who it is, how they signed up and, when it began in one of the apps, which one. With `TIDAL_PUBLIC_URL` set, tapping it opens `/#admin`. If that ntfy server needs a token, set `TIDAL_NTFY_TOKEN`. A sign-up never waits for ntfy, and Tidal gives up on it after 5 seconds. When a notification fails, the log says `Could not send the sign-up notification` and why, never the address or the token.

**The front page and the public preview**

Visitors who aren't signed in see the front page: Sign in, Create an account, and an example marked "Example · read only", with the island card, Today, This week, the totals, all ten islands in a row, and a read-only Map. It comes from `GET /api/preview`, which needs no sign-in. It shows a made-up example (`server/example.mjs`), not anyone's account: no account is read for it, and nothing of the admin's is in it.

The example is an account on Candy Isle (the fifth island), with 30 of its 40 upgrades and 20 minutes towards the next, a daily goal of two hours and ten weeks of made-up study, a current streak of 8 and a best streak of 12, four subjects and two exams passed. It is worked out from the time alone, with days run by `TIDAL_TIME_ZONE`, so every visitor sees the same thing, and it stays the same all day. Today's study is always two and a half hours, so the streak always shows. It starts at midday, or earlier so that it has ended by the time it is shown, and never before midnight: in the small hours it starts at midnight and ends a little after the time shown. The reply has the same shapes a real account's numbers have: today's study, this week day by day (Monday to Sunday) with how many of those days met the goal, the streak, the weeks active, the total and the daily goal (`preview`), and the island journey (`journey`, as `/api/state` has it: the island, its upgrades, the finished islands and the numbers behind the living features, with subject hours as sizes only and without `seenAt`).

### Connected apps: Notes, GetFlashed and Blank

Tidal is one of four study apps. Notes (the `notes` repo) and GetFlashed (the `getflashed` repo) keep their notebooks and decks in step with it, can run its timer, and read its daily goal and Studying? settings. Blank, the active recall site, has no notebooks or decks: it reads the subjects and exams and runs the timer too. All three sign in through Tidal and work on the account that signed in. Tidal works alone without any of them.

- **One sign-in.** An app sends the browser to Tidal, where the person signs in or creates an account (by password or Google) and confirms "Continue to &lt;app&gt; as &lt;name&gt;". Straight after a sign-in made for that request, Tidal hands over without the extra tap. A waiting account can sign in to an app, though the app can do nothing for it until it is approved; a declined one can't. The steps are in [How the apps talk to Tidal](#how-the-apps-talk-to-tidal).
- **Ending sign-ins.** An app's sign-in ends, and the app learns of it at its next check, when the account's password is changed or reset, on *Sign out everywhere*, and when the account is declined or deleted. Accounts deleted in the last 90 days are listed for the apps, so that they can tidy up their own copies of the data.
- **Subjects stay in step.** Each subject is a notebook (a top-level folder) in Notes and a top-level deck in GetFlashed. Add, rename or recolour one in any of the three and the others follow on their next sync. A subject deleted in Tidal is removed from the others too: Notes moves the folder's notes to its Trash, and GetFlashed may keep a deck that still has content. Blank has no notebooks or decks: it reads the subjects, can add one by name (Notes and GetFlashed then create its notebook and deck at their next sync), and keeps the stars of one that is deleted.
- **Exams and coursework** are shared both ways with GetFlashed, and read by Blank.
- **The timer.** All three run the account's timer, with the auto-pause and the Studying? question described under [Tracking study](#tracking-study).
- **Notes and cards for Blank.** Blank never calls the other apps. Tidal passes it the account's notes from Notes, each with the subject its notebook goes with, and sends the cards it makes to the subject's deck in GetFlashed, calling each app on the same server with that app's own key. Notes is given Blank's address, for *Test me on this*.
- **AI.** Each account saves its own Anthropic key in Settings (*AI*). Notes and GetFlashed hold no AI key and no AI setting: they ask Tidal, which calls Anthropic with the signed-in account's key, using the strong model for Notes summaries and the fast model for GetFlashed explanations and card generation. A key is checked with Anthropic before it is saved, and stored encrypted. Each account can make 60 AI calls an hour, across the apps. Until a key is saved, the apps say "Add your AI key in Tidal."
- **Links.** The header shows an icon for each app with an address set, opening it in a new tab; on a phone they sit in the account menu, after Settings. The admin panel shows which apps each account is signed in to.

### Layout on every screen

The page is laid out for a laptop and adapts in both directions.

- **Phones** (up to 640 pixels wide): a tab bar at the bottom, with the running timer by the title. The Summary is one column below 880 pixels, and the top bar wraps below 960.
- **Big screens**: the page widens, and the Summary's cards scale up like the browser's own zoom, by as much as the Summary can grow and still fit on one screen without scrolling (at most 1.6 times). The top bar and the other pages keep their size and use the extra width.
- **Wide monitors** (at least 1600 pixels across and one and a half times as wide as they are tall): the Summary shows as two halves, the island over Today and This week on the left, and the timer, the totals, and the exams beside the subjects on the right, scaled to fill the screen (`src/lib/pageZoom.ts`). On laptops and phones it keeps its normal layout.
- **Themes**: Light, Dark, or Automatic, which follows the system.

## Architecture

```mermaid
flowchart LR
    browser["Browser: the Tidal page"] -->|"/api with the tidal cookie"| server["Tidal server (Node)"]
    server --> db[("tidal.db (SQLite)")]
    apps["Notes, GetFlashed and Blank"] -->|"/internal with the app key and a grant"| server
    server -->|"relay for Blank"| apps
    server -->|"AI calls on the account's key"| anthropic["Anthropic API"]
    server -->|"OAuth 2.0 with PKCE"| google["Google"]
    server -->|"sign-up notifications"| ntfy["ntfy"]
```

### Front end

- **React 19 and TypeScript**, built by Vite into `dist/`; `npm run build` checks the types with `tsc` first. The page's runtime dependencies are React, `lucide-react` for icons and the Inter variable font, served from the same origin.
- **No router or state library.** A small router on the History API (`src/lib/router.ts`) and one store (`src/lib/store.ts`) read through `useSyncExternalStore`. The store asks `GET /api/state` for changes every 5 seconds and whenever the window regains focus or becomes visible, sending the revision it holds, and the server answers `unchanged` when nothing has moved. While a timer runs, the page reports activity (keys, pointer, wheel, touch and scrolling) at most every 30 seconds.
- **Islands are drawn in the browser** as SVG (`src/islands/`), ported from a set of Python reference designs.
- **Nothing is inlined** into the build (`assetsInlineLimit: 0`), so the page runs under a Content Security Policy with no exceptions for inline scripts or styles.

### Server

`server/server.mjs` is one Node process built only on Node's own modules (`node:http`, `node:sqlite`, `node:crypto` and the global `fetch`), so nothing is installed on the server. It serves:

- the built page from `dist/`, for `/`, `/stats`, `/exams`, `/settings`, `/admin` and `/map`;
- the page's JSON API under `/api`, with the sign-in cookie;
- Google sign-in under `/auth/google/`;
- the sign-in hand-over for the apps at `/connect`;
- the server-to-server API for the apps under `/internal/`.

In the background it pauses idle timers that the apps started (checked every 20 seconds) and, every hour, removes expired sign-in codes, app grants that ended 90 days ago and old records of deleted accounts.

### Storage

Everything is in one SQLite file, `tidal.db`, in `TIDAL_DATA`, opened with write-ahead logging and foreign keys on. Each account's study state (subjects, sessions, exams, settings and timer) is one JSON document in `user_state`, read once and then kept in memory. Accounts, sign-ins, Google links, app sign-in codes and grants, and the server's own settings have their own tables. The schema version is kept in SQLite's `user_version`; each start brings an older file up to date, and a file made by a newer Tidal is refused. The data folder is created with mode 700 and the file with mode 600.

| Version | Came with | Adds |
| ---: | --- | --- |
| 1 | Accounts | `users`, `identities`, `login_sessions`, `user_state`, `config` |
| 2 | Sign-in for Notes, GetFlashed and Blank | `connect_codes`, `grants`, `deleted_accounts` |
| 3 | AI keys in Tidal (1.0.0) | `users.ai_key_enc` |

### How the apps talk to Tidal

Notes, GetFlashed and Blank call `/internal/*` with `Authorization: Bearer <their own key>` (`TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` or `TIDAL_BLANK_KEY`). A request that came through the tunnel (it carries `cf-connecting-ip`) is refused with 403 on every route, whatever it sends, so these routes are for the servers on the same network only. Without any key set on the server they answer 503, and with a wrong or missing key, 401.

**Signing in**, an authorisation code flow with PKCE:

1. The app sends the browser to `GET /connect?app=<id>&state=<state>&code_challenge=<challenge>&via=<password|google|signup>`. The state and the challenge are 43 base64url characters, the challenge being base64url(SHA-256(verifier)). Tidal keeps the request in a signed cookie (`tidal_connect`, for 10 minutes) and opens the page at `/?connect=1`, which asks `GET /api/connect` what it is for. Anything wrong, including an app with no address or key set, goes to `/?connect=invalid`.
2. The person signs in or creates an account and approves (`POST /api/connect/approve`); for 2 minutes after a sign-in made for the request, the page may approve without the tap. Tidal sends the browser back to `<app address>/auth/callback?code=<code>&state=<state>` with a one-time code that lasts 60 seconds. Cancelling (`POST /api/connect/cancel`) sends it back with `?signin=cancelled`.
3. The app swaps the code and its verifier, with its own key, at `POST /internal/connect/token`, for the account and a **grant**: a long-lived token that Tidal keeps only as a hash.
4. For everything of an account's own, the app then sends the grant too, as `X-Tidal-Grant: <grant>`, and Tidal acts for that account and no other.

An account keeps at most 50 live grants for each app; one more ends the oldest. The key must be the app's own as well: a route for one app refuses another app's key with 403 `Not for this app.`, before the grant is looked at. A missing, made-up or other app's grant is 401 `unknown_grant`; one that has ended is 403 `grant_ended` with the reason `revoked`, `declined`, `deleted` or `pending` (an account still waiting for approval is refused everywhere but `/internal/account`).

**The relay.** For Blank's notes and cards, Tidal calls Notes and GetFlashed itself, at `<internal address>/internal/tidal<path>`, with `Authorization: Bearer <that app's key>` and the account in `X-Tidal-Account`. It follows no redirects, caps answers at 32 MB, and never quotes an address or a key in its log. An app with no internal address or key gives 503 (`<App> is not linked to Tidal on this server.`), and one that can't be reached, 502.

**AI.** `POST /internal/ai` takes a request from an app, with the grant, and calls Anthropic's Messages API with the account's key: the strong tier uses `TIDAL_AI_STRONG_MODEL`, the fast tier `TIDAL_AI_FAST_MODEL`. If the app hangs up, the call to Anthropic is aborted. The answers are in the [API overview](#internal-api).

**The old shared key.** `TIDAL_SYNC_KEY`, while it is set, still reaches the four routes it had (the timer, `reconcile/notes`, `reconcile/flashcards` and `exams/flashcards`, and nothing else) with no grant, on the admin's account, exactly as before accounts, and only for Notes and GetFlashed: `app=blank` is 400 `Unknown app.`, and every other route, `/internal/study/blank` and `/internal/subjects/blank` included, is 401. Sent together with an `X-Tidal-Grant` it is refused with 400, and once it is unset it is 401.

## Getting started

### Requirements

- **Node 22.13 or newer** (`engines` in `package.json`): Tidal keeps its data in the SQLite that Node has built in from that version. The server in production runs Node 24.
- **npm**, to install the page's dependencies and build it. The server itself has no dependencies.

### Run it locally

Install the page's dependencies and build it once, then start the server:

```bash
npm install
npm run build
TIDAL_PASSWORD="a test password" npm start
```

Then open http://127.0.0.1:8790 and sign in as `nathaniel` with that password. Only the first start reads the password. Without `npm run build` the server has no page to show and answers `The page hasn't been built. Run npm run build.` Data goes to `data/` in this folder, which git ignores (the database is `data/tidal.db`).

To try Notes, GetFlashed or Blank signing in through Tidal, also set that app's address and key (`TIDAL_NOTES_URL` and `TIDAL_NOTES_KEY`, or the `FLASHCARDS` or `BLANK` pair; keys are 32 or more characters); without them the apps cannot reach Tidal. `TIDAL_SYNC_KEY` still works as the old shared key, while set.

### Working on the page

The page is in `src/`. `public/` holds the files copied into `dist/` as they are (the Apple touch icon); the app icon, `src/assets/icon.svg`, is built with a hashed name like the rest. To change the page, run the server in one terminal and Vite's dev server in another:

```bash
TIDAL_PASSWORD="a test password" npm start
npm run dev
```

Then open the address `npm run dev` prints. It reloads as you edit and passes `/api` and `/auth` on to the server at http://localhost:8790. To use a server somewhere else, set `TIDAL_SERVER`, for example `TIDAL_SERVER=http://localhost:9000 npm run dev`.

`npm run build` checks the types with `tsc` and then builds the page into `dist/`, which the server serves (`TIDAL_DIST` moves it).

### First start

The first time Tidal starts with no admin account, it makes one, with the username `TIDAL_ADMIN_USERNAME` (`nathaniel`) and the password `TIDAL_PASSWORD`. The password has to be set and be 8 to 200 characters, or Tidal stops and says why. It is the admin's existing password, so the rule for new passwords is not applied to it.

If `tidal.json` is in the data folder, it is imported into the admin account (its subjects, sessions, exams, settings and timer), and the log says `Imported tidal.json into the admin account.` One that isn't a JSON object stops the first start, which makes nothing and says why (`Could not read tidal.json: ...`). Tidal never writes or deletes `tidal.json` or `auth.json`, so they stay as the backup from before (only the export for switching back writes `tidal.json`). The old sign-ins in `auth.json` are not carried over: every device signs in again, now with the username too.

After that first start `TIDAL_PASSWORD` is not read, so changing it changes nothing. A password is changed through the account's own routes, by the admin's reset, or, for a forgotten admin password, with `tidal-set-password` (see [A forgotten password](#a-forgotten-password)).

### Configuration

The server reads these environment variables. An empty one counts as not set, and an address loses any `/` at its end. A value that breaks its rule stops the start, with a message saying which.

**The server**

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8790` | The port to listen on (1 to 65535). |
| `HOST` | `127.0.0.1` | The address to listen on. |
| `TIDAL_DATA` | `data/` here | Where data is kept: `tidal.db` is there. |
| `TIDAL_DIST` | `dist/` here | Where the built page is (made by `npm run build`). |
| `TIDAL_PUBLIC_URL` | none | Tidal's public address, for the *Open Tidal* links in the other apps, Google's redirect address and the link in the sign-up notification. Changes to `/api` are also accepted from its origin. |
| `TIDAL_TIME_ZONE` | `Europe/London` | The time zone, as a name such as `Europe/London`, that decides where a day starts and ends for the island journey and the public preview. |

**The first start**

| Variable | Default | Purpose |
| --- | --- | --- |
| `TIDAL_PASSWORD` | none | **Needed on the first start only.** The admin's password, 8 to 200 characters (the rule for new passwords is not applied to it), for the admin account that start makes. Later starts ignore it, but the single-password Tidal won't start without it, so keep it while you might switch back (see [Switching back](#switching-back)). |
| `TIDAL_ADMIN_USERNAME` | `nathaniel` | The admin's username (3 to 24 letters, digits, `.`, `_` or `-`), used on that first start. |

**Google sign-in**

| Variable | Default | Purpose |
| --- | --- | --- |
| `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET` | none | They turn on Google sign-in. Set both, and `TIDAL_PUBLIC_URL` too, or Tidal won't start. |
| `TIDAL_GOOGLE_FLOW_MS` | `600000` | How long a sign-in with Google may take, in milliseconds (10 minutes). |
| `TIDAL_GOOGLE_AUTH_URL`, `TIDAL_GOOGLE_TOKEN_URL`, `TIDAL_GOOGLE_CERTS_URL` | Google's own | Where Tidal talks to Google. Only the tests change them, to point at a stand-in. |

**Sign-up notifications**

| Variable | Default | Purpose |
| --- | --- | --- |
| `TIDAL_NTFY_URL` | none | An ntfy topic address. Each new sign-up sends a notification there. |
| `TIDAL_NTFY_TOKEN` | none | The access token, if that ntfy server asks for one. It does nothing without `TIDAL_NTFY_URL`. |

**The connected apps**

| Variable | Default | Purpose |
| --- | --- | --- |
| `TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL`, `TIDAL_BLANK_URL` | none | The public addresses of Notes, GetFlashed and Blank (`http` or `https`, with no query, fragment, username or password). Tidal sends a person's sign-in code there. An app needs its address and its key before people can sign in to it through Tidal. |
| `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY`, `TIDAL_BLANK_KEY` | none | Each app's own key to Tidal, 32 or more characters. They must differ from each other and from `TIDAL_SYNC_KEY`, or Tidal won't start. |
| `TIDAL_NOTES_INTERNAL_URL`, `TIDAL_FLASHCARDS_INTERNAL_URL` | none | Where Tidal reaches Notes and GetFlashed on the same server (such as `http://127.0.0.1:8787`), to pass Blank the notes and send its cards on. Each relay needs both its address and that app's key. |
| `TIDAL_RELAY_TIMEOUT_MS` | `8000` | How long Tidal waits for Notes or GetFlashed on the relay, in milliseconds (1 to 600000). |
| `FLASHCARDS_PUBLIC_URL` | none | GetFlashed's public address, so Notes can link a subject to its deck. |
| `TIDAL_SYNC_KEY` | none | Deprecated, optional: the old contract, a key shared by Notes and GetFlashed (32 or more characters), acting on the admin with no grant, while set. Blank never uses it. |

**AI**

| Variable | Default | Purpose |
| --- | --- | --- |
| `TIDAL_DATA_KEY` | none | 64 hex characters (`openssl rand -hex 32`): the key that encrypts the AI keys saved in Tidal (AES-256-GCM). Without it Tidal still starts, but saving or using an AI key answers 503 "AI isn't set up on this server." Keep it safe and unchanged: with another key, saved AI keys can't be read and count as not saved. |
| `TIDAL_AI_STRONG_MODEL` | `claude-sonnet-5-5` | The model for the strong tier (Notes summaries). |
| `TIDAL_AI_FAST_MODEL` | `claude-haiku-5-5` | The model for the fast tier (GetFlashed explanations and card generation). |
| `TIDAL_AI_TIMEOUT_MS` | `90000` | How long Tidal waits for Anthropic's answer to one call, in milliseconds (90 seconds; 1000 to 600000). Notes and GetFlashed wait 95 seconds for Tidal, under Cloudflare's cut at about 100. |
| `TIDAL_ANTHROPIC_API_URL` | `https://api.anthropic.com` | Where Tidal talks to Anthropic (checking a key, and the AI calls Notes and GetFlashed ask for). Only the tests and the bench change it, to point at a stand-in. |

Vite's dev server reads one more, `TIDAL_SERVER` (default `http://localhost:8790`): the server it passes `/api` and `/auth` on to.

## Deployment

These steps make Tidal a systemd service on a Linux server or container, as root there. They assume it already has a Cloudflare Tunnel or another way in from the internet. The page is built first, on the machine you build on (`npm ci && npm run build` in a checkout of this repo), and the files come from that checkout; `websites` below is an SSH alias for the server.

### 1. Node 24 in `/opt/node24`

Tidal needs Node 22.13 or newer, and the unit (`deploy/tidal.service`) starts `/opt/node24/bin/node`, so put Node 24 there. These commands install 24.22.0, the version running now; for another 24.x, change the version in each name.

```bash
apt update && apt install -y curl xz-utils
cd /root && curl -fsSLO https://nodejs.org/dist/v24.22.0/node-v24.22.0-linux-x64.tar.xz -O https://nodejs.org/dist/v24.22.0/SHASUMS256.txt
grep ' node-v24.22.0-linux-x64.tar.xz$' SHASUMS256.txt | sha256sum -c -
tar -xJf node-v24.22.0-linux-x64.tar.xz -C /opt && ln -sfn /opt/node-v24.22.0-linux-x64 /opt/node24
```

The checksum line must say `OK` before you unpack.

### 2. The user and the files

```bash
useradd --system --home /var/lib/tidal --create-home --shell /usr/sbin/nologin tidal && chmod 700 /var/lib/tidal
```

Build the page, then copy `dist/` (the built page), `server/`, `shared/`, `deploy/` and `package.json` into `/opt/tidal`. Nothing needs installing on the server: the page is already built. From the checkout:

```bash
npm ci && npm run build
tar -czf - dist server shared deploy package.json | ssh websites 'mkdir -p /opt/tidal && tar -xzf - -C /opt/tidal --no-same-owner'
```

### 3. The settings file

`/etc/tidal.env` holds the settings that are not in the unit. Make it readable by root only:

```bash
install -m 600 /dev/null /etc/tidal.env
```

Then add the admin's password for the first start, with an editor. Put it in double quotes, and leave `"` and `\` out of it. If you want the *Open Tidal* links and the Flashcards row in Notes, add Tidal's and GetFlashed's public addresses the same way, one per line:

```
TIDAL_PASSWORD="<the admin's password, 8 to 200 characters>"
TIDAL_PUBLIC_URL=https://<Tidal's public address>
FLASHCARDS_PUBLIC_URL=https://<GetFlashed's public address>
```

`TIDAL_DATA`, `PORT` and `HOST` belong in the unit, never in this file: systemd lets `EnvironmentFile=` override `Environment=`. The app keys (step 6), the data key (step 7), Google sign-in and the sign-up notifications are set in the same file.

### 4. The unit and the password tool

```bash
cp /opt/tidal/deploy/tidal.service /etc/systemd/system/ && systemctl daemon-reload
```

```bash
install -m 755 /opt/tidal/deploy/tidal-set-password /usr/local/bin/
```

```bash
systemctl enable --now tidal
```

That starts Tidal now and on every boot. The unit runs it as the `tidal` user from `/opt/tidal`, with `TIDAL_DATA=/var/lib/tidal`, `PORT=8790` and `HOST=127.0.0.1`, restarts it 3 seconds after a failure, and sets `NoNewPrivileges`. The first start makes the admin account (see [First start](#first-start)). `systemctl status tidal` should show it running, and `journalctl -u tidal` should say `Tidal is running on http://127.0.0.1:8790`. Tidal does not read `TIDAL_PASSWORD` again, but leave its line in `/etc/tidal.env` until you are sure you won't switch back to the single-password Tidal, which won't start without it (see [Switching back](#switching-back)). Then delete it.

`tidal-set-password` is for later: it gives an account a new password, which is the way back when the admin forgets theirs (see [A forgotten password](#a-forgotten-password)).

### 5. The tunnel

Add a public hostname to the `websites` tunnel with the service `http://localhost:8790`. The unit makes Tidal listen on `127.0.0.1` only, so only the container itself can reach it, and the tunnel provides `https`.

### 6. Link Notes, GetFlashed and Blank

Each app has its own key. Make one for each (`openssl rand -hex 24`) and put them in `/etc/tidal.env` as `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` and `TIDAL_BLANK_KEY`, with the apps' addresses as people reach them (`TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL`, `TIDAL_BLANK_URL`) and Tidal's own public address (`TIDAL_PUBLIC_URL`). For Blank's notes and cards, also set `TIDAL_NOTES_INTERNAL_URL` and `TIDAL_FLASHCARDS_INTERNAL_URL`, the addresses at which Notes and GetFlashed listen on the container.

Each app is given its key as `TIDAL_APP_KEY`, with `TIDAL_URL=http://127.0.0.1:8790` (Tidal as the app reaches it) and `TIDAL_PUBLIC_URL` (where it sends the browser to sign in); Notes and GetFlashed also need `TIDAL_ADMIN_ACCOUNT_ID`, the admin's account id. See "Link Notes and Tidal" in the [Notes README](https://github.com/NAmondsenn/notes#6-link-notes-and-tidal), "Link GetFlashed and Tidal" in the [GetFlashed README](https://github.com/NAmondsenn/getflashed#6-link-getflashed-and-tidal), and Blank's own README. Restart each app after changing its settings.

`deploy/accounts-keys.sh`, run as root on the container, did this for Notes and GetFlashed at the switch-over (it does not cover Blank). It makes their keys and writes them, with the addresses, into Tidal's env file, and `TIDAL_PUBLIC_URL`, `TIDAL_APP_KEY` and `TIDAL_ADMIN_ACCOUNT_ID` into the two apps' env files. It copies the three files to `/root/backups/env-before-accounts-<stamp>/` first, changes nothing that is already right, and prints names only, never a value. `./accounts-keys.sh --finish` then removes `TIDAL_SYNC_KEY` from all three files, and Notes' old `NOTES_PASSWORD`.

`TIDAL_SYNC_KEY` is the old contract, one key shared by Notes and GetFlashed and acting on the admin's account with no sign-in (Blank has never used it). Keep it only for the switch-over, and remove it from Tidal and the two apps once both use their own keys. To run the old contract, while moving between versions, give Tidal a fresh one:

```bash
printf 'TIDAL_SYNC_KEY=%s\n' "$(openssl rand -hex 24)" >> /etc/tidal.env
```

Tidal works alone without any of this: with no key set at all, `/internal/*` answers 503 and the log says Notes, GetFlashed and Blank can't reach Tidal.

### 7. AI keys (Notes summaries, GetFlashed cards)

Each account saves its own Anthropic key in Tidal's Settings (*AI*). Notes and GetFlashed hold no AI key and no AI setting: they ask Tidal, which uses the signed-in account's key. Tidal encrypts the keys with `TIDAL_DATA_KEY`, so add it to `/etc/tidal.env` before the first deploy of this version. This command never prints the key and does nothing if one is already there:

```bash
grep -q '^TIDAL_DATA_KEY=' /etc/tidal.env || (umask 077; [ -z "$(tail -c1 /etc/tidal.env)" ] || echo >> /etc/tidal.env; printf 'TIDAL_DATA_KEY=%s\n' "$(openssl rand -hex 32)" >> /etc/tidal.env)
```

Never replace the key later: keys saved under the old one can't be read again. The order for bringing an existing installation up to this version is under [Upgrading](#to-version-3).

### Google sign-in set-up

In the Google Cloud console, make an OAuth client of the type *Web application* and register `<TIDAL_PUBLIC_URL>/auth/google/callback` as its authorised redirect URI. Then set `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET` and `TIDAL_PUBLIC_URL` (Google needs the public address) in `/etc/tidal.env` and restart Tidal. Setting the id or the secret means setting all three, or Tidal stops and says so.

### Sign-up notifications set-up

Set `TIDAL_NTFY_URL` to the ntfy topic address in `/etc/tidal.env`, with `TIDAL_NTFY_TOKEN` if that server needs a token, and restart Tidal.

### Running it

#### Updating

On the build machine, in a checkout of the private `study-bench` repo at origin/main, `DEPLOY_SRC=<checkout of Tidal's merged main> ./deploy.sh tidal` backs up `/opt/tidal`, copies the files across, checks the server file, and prints the restart and rollback commands. It never restarts Tidal, so finish with `systemctl restart tidal` on the container. `./deploy.sh tidal --dry-run` lists what it would copy and changes nothing.

- Always name the checkout: without `DEPLOY_SRC`, `deploy.sh` uses `~/work/<app>`, which for Notes is `notes-src` on another branch.
- `--branch-ok` is only for deploying a branch that is not merged yet; it is not needed once the code is merged and pushed to main.
- `deploy.sh` keeps the newest 10 backups, in `/root/backups/pre-tidal-*` (and `pre-notes-*`, `pre-getflashed-*` for the apps).
- The page is read from disk on every request, so a new `dist/` is live as soon as it is copied, before the restart.
- Neither a hand copy nor `deploy.sh` installs the unit or `tidal-set-password` for you: if either changed, repeat its install line from step 4 (and run `systemctl daemon-reload` after the unit).

This version of Tidal is built, so `deploy.sh` must run `npm ci && npm run build` in the checkout first and copy `dist/`, `server`, `shared`, `deploy` and `package.json`. The server exits at start without `shared/islands.json`. The root `index.html` and `icon.svg` that the single-password Tidal served are no longer copied: the page comes from `dist/`. `deploy.sh` lives in `study-bench`, outside this repo, and already does this.

#### Backups

Back up `/var/lib/tidal`. `tidal.db` is everything you have recorded: the accounts, their sign-ins and grants, the saved AI keys (encrypted), and each account's subjects, sessions, exams, settings and timer. While Tidal runs, its newest changes sit in `tidal.db-wal` beside it, so for a copy by hand stop Tidal first (`tidal.db` is then whole). The saved AI keys in a copy can be read only with the same `TIDAL_DATA_KEY`. `tidal.json` and `auth.json` are what the earlier Tidal kept. Tidal never writes or deletes them, so they stay as the copy from before the first start, until an export for switching back writes `tidal.json`.

#### A forgotten password

Run `tidal-set-password` as root, in a terminal on the server. It asks for the username and the new password twice (without showing it), changes the password in `tidal.db`, signs that account out on every device and ends its Notes, GetFlashed and Blank sign-ins, and restarts Tidal, which also ends any lockout for wrong passwords. Then it says whether Tidal came back (`Done. Tidal is running again.`, or where to look in the log). It works for any account, so it is the way back when the admin forgets their own password: the admin panel can't reset that one.

#### Logs

`journalctl -u tidal`. Besides the start-up lines, it notes each timer paused for inactivity (`Paused the timer after N min without activity.`), failed sign-up notifications, and why a Google sign-in failed.

#### The LAN preview

Before the switch-over, a second copy of Tidal (the unit `tidal-next`, on port 8791, with its own data in `/var/lib/tidal-next`) shows the page being built, on the home network. `deploy/update-preview.sh` updates it. Run it in a checkout, on the machine that has `ssh websites` (root on the container), with the work committed:

```bash
deploy/update-preview.sh
```

It refuses a working tree that is not clean, runs `npm ci` only when `package-lock.json` has changed since its last run (it keeps that in `.preview-lock-hash`, which git ignores), runs `npm run build`, copies `dist/`, `server/`, `shared/`, `deploy/` and `package.json` into `/opt/tidal-next`, restarts `tidal-next`, and waits up to 20 seconds for `/api/preview` to answer. It then prints the commit now running, or exits with an error and the last 20 lines of the unit's log. It never touches `/var/lib/tidal-next`. The host, folder and unit are variables at the top of the script (`PREVIEW_HOST`, `PREVIEW_DIR`, `PREVIEW_UNIT`, `PREVIEW_URL`, `PREVIEW_WAIT`), and each can be set from the environment. It uses `~/tools/node/bin` when npm is not on the `PATH`.

### Upgrading

Each Tidal brings an older `tidal.db` up to its own version by itself at its next start (see the versions under [Storage](#storage)).

#### To version 3

The deploys run from the build machine (`deploy.sh`, which lives in the `study-bench` repo, sends the code over ssh), always from a `study-bench` checkout at origin/main; the env edits, backups and restarts are on the server. In this order:

1. **Backups on the server, first.** Copy `/etc/tidal.env`, `/etc/notes.env` and GetFlashed's env file (`/opt/getflashed/.env`) somewhere safe. Stop Tidal (`systemctl stop tidal`), copy `/var/lib/tidal/tidal.db` (with any `tidal.db-wal` and `tidal.db-shm`) aside, and start it again after the deploy below. This is the belt and braces beside the deploy backups.
2. **Tidal.** Add `TIDAL_DATA_KEY` (the command in step 7). On the build machine, in the `study-bench` checkout: `DEPLOY_SRC=<checkout of Tidal's merged main> ./deploy.sh tidal`. Start (or restart) tidal, which may still be stopped from step 1. The first start moves `tidal.db` to version 3.
3. **Notes.** On the server, remove any `ANTHROPIC_*`, `NOTES_SUMMARY_MODEL`, `NOTES_SUMMARY_TIMEOUT_MS` and `FLASHCARDS_*` lines from `/etc/notes.env`. On the build machine, in the `study-bench` checkout: `DEPLOY_SRC=<checkout of Notes' merged main> ./deploy.sh notes`. Restart notes.
4. **GetFlashed.** Remove any `ANTHROPIC_*` and `OPENAI_*` lines from its env file. On the build machine, in the `study-bench` checkout: `DEPLOY_SRC=<checkout of GetFlashed's merged main> ./deploy.sh getflashed`. Restart getflashed.
5. **Keys.** Each person saves their Anthropic key in Tidal's Settings. Until then, summaries and explanations say "Add your AI key in Tidal."

#### From the single-password Tidal

Update as under [Updating](#updating) and restart. The first start makes the admin account (`nathaniel`, with the `TIDAL_PASSWORD` already in `/etc/tidal.env`) and imports `tidal.json` (see [First start](#first-start)). Every device signs in again, now with the username. Keep the `TIDAL_PASSWORD` line until you are sure you won't switch back: the old Tidal won't start without it.

### Switching back

Going back needs a script, run while Tidal is stopped:

| From | To | Script |
| --- | --- | --- |
| Version 3 (1.0.0: AI keys in Tidal) | Version 2 | `deploy/ai-key-down.mjs`: drops the saved AI keys, keeps all else |
| Version 2 or 3 | Version 1 (accounts, before sign-in for the apps) | `deploy/accounts-down.mjs`: drops the app grants, codes and deletion records, and the saved AI keys |
| Any version | The single-password Tidal (commit `692970c`) | `deploy/export-tidal-json.mjs`: writes the admin's data to `tidal.json` |

#### Back to version 2

The Tidal before AI keys refuses a version-3 file. With Tidal stopped, as root on the container:

```bash
runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/ai-key-down.mjs
```

It checks the file is at version 3, drops the saved AI keys and sets version 2, in one transaction, keeping everything else (grants included). Then put the old code back with the rollback command `deploy.sh` printed (`/root/backups/pre-tidal-*`) and start Tidal. Notes and GetFlashed go back the same way, from `/root/backups/pre-notes-*` and `pre-getflashed-*`, with their env backups put back (the old ones need their AI lines). `accounts-down.mjs` (below) is the heavy option: it goes back to before sign-in for the apps and drops every grant, so everyone signs in again. If something goes wrong with the file itself, the copy of `tidal.db` from step 1 of the upgrade is the last resort.

#### Back to version 1

To go back only as far as the Tidal with accounts but without sign-in for Notes, GetFlashed and Blank, keeping every account, session, subject and exam made since the switch, as root on the container:

```bash
systemctl stop tidal
runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/accounts-down.mjs
```

It takes `tidal.db` from version 2 or 3 to version 1: it drops the AI keys saved in Tidal (version 3), the grants Notes, GetFlashed and Blank hold, the one-time sign-in codes and the list of deleted accounts, and keeps all else. The apps' own sign-ins do not end by themselves: Notes, GetFlashed and Blank keep their sessions and stored grants, which the older Tidal no longer knows, so their sync stops until they are cleared (see [Before going forward again](#before-going-forward-again)). The older Tidal syncs Notes and GetFlashed only through `TIDAL_SYNC_KEY`, so put it back in `/etc/tidal.env` and in their env files if it was removed at the end of the switch-over, and restart them. It does not know Blank at all, so Blank's sittings go on without the timer until you go forward again.

Run it only while Tidal is stopped, as the user that owns `tidal.db`. It changes a version-2 or version-3 file and nothing else: a file already at version 1 is left alone, and a newer or missing one is refused. Then put that Tidal's code back and `systemctl start tidal`. This Tidal brings a version-1 file forward to the latest version again by itself at its next start.

The preview (`tidal-next`) rehearses this first: stop it (`systemctl stop tidal-next`), run `runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal-next /opt/node24/bin/node /opt/tidal-next/deploy/accounts-down.mjs`, and start it again, before doing it on `/var/lib/tidal`.

#### Back to the single-password Tidal

As root on the container:

```bash
systemctl stop tidal
/opt/node24/bin/node /opt/tidal/deploy/export-tidal-json.mjs
```

The export writes the admin's data from `tidal.db` to `/var/lib/tidal/tidal.json`, the file the old Tidal keeps its data in, and keeps the `tidal.json` that was there as `tidal.json.before-export-<date>-<time>`, a new one each time. Run as root, it gives the files the owner of `tidal.db`. Run it only while Tidal is stopped. Only the admin's data goes, since the old Tidal has one account.

Then put the old code back with the rollback command that the switch-over's `./deploy.sh tidal` printed (a later deploy's only goes back to that deploy), or, once that backup is gone (`deploy.sh` keeps the newest 10), by deploying the old Tidal, commit `692970c`. Then `systemctl start tidal`. The old Tidal needs `TIDAL_PASSWORD` in `/etc/tidal.env`, and it, Notes and GetFlashed sync only through `TIDAL_SYNC_KEY`: if it was removed at the end of the switch-over, put it back in `/etc/tidal.env` and in the env files of Notes and GetFlashed, and restart them. Blank can't reach that Tidal at all (it has never used `TIDAL_SYNC_KEY`, and the old Tidal has no sign-in for it), so until you go forward again its sittings go on without the timer and no one new can sign in to it.

#### Before going forward again

After either way back, clear Notes', GetFlashed's and Blank's sessions and the Tidal grants they have stored, so that everyone signs in to them again through Tidal. In Blank that is the `sessions` table and the `grant` of every row of `accounts`, in `blank.db` in its `BLANK_DATA` folder. This Tidal doesn't know the grants they hold from before (a grant it doesn't know is answered `unknown_grant`, which ends nothing, by contract), so left alone their sync would stop silently and a later revocation could not reach those sessions.

The list of deleted accounts is dropped when going back, so any account deleted in the 7 days before it is lost to the apps: remove its data from Notes, GetFlashed and Blank by hand. In Blank, open `blank.db` (in `BLANK_DATA`) in the `sqlite3` shell and run `PRAGMA foreign_keys = ON;` first: the shell starts with foreign keys off, and without them deleting the account's row leaves its other rows behind. Find the row by the account's Tidal id (`SELECT id FROM accounts WHERE tidal_id = '<Tidal id>';`), note its `id`, and delete it (`DELETE FROM accounts WHERE tidal_id = '<Tidal id>';`), which takes the account's other rows with it. Then delete its uploaded files from `files/` in `BLANK_DATA`: they are the ones named `<that id>-<24 hexadecimal characters>.pdf` or `.jpg`.

#### Going forward again

After going back to version 1 or 2, going forward is an ordinary update: this Tidal brings the file forward by itself at its next start. After going back to the single-password Tidal, first move `tidal.db`, `tidal.db-wal` and `tidal.db-shm` aside, into a folder of their own, then update and restart as usual. The next start is a first start again: it imports `tidal.json`, with what the old Tidal saved meanwhile, and makes the admin account with `TIDAL_PASSWORD`. Accounts made since the switch-over are lost (they stay in the `tidal.db` you moved), and every device signs in again. If `tidal.db` is left where it is, Tidal carries on from it and does not import `tidal.json` again; the log then says `tidal.json changed after it was imported`.

An export that is not followed by a switch back leaves a `tidal.json` newer than the import, so every start then warns `tidal.json changed after it was imported`. Move `tidal.json` out of `/var/lib/tidal` to stop it. (A `tidal.json` that appears after a first start that found none is likewise never imported, and warned about.)

## Testing

| Command | What it runs |
| --- | --- |
| `npm test` | The page's tests, with Vitest in jsdom, one file at a time (`TZ=Europe/London`, so days fall as they do for the admin). |
| `npm run test:server` | `test/*.test.mjs` with Node's own test runner, one file at a time. These tests start the real server on a free port with temporary data, with stand-ins for Google, ntfy, Anthropic and the apps. |
| `npm run build` | The type check (`tsc --noEmit`) and the production build. |

On Node 22 each server test process prints one warning that SQLite is experimental, which is expected. GitHub runs both test suites and the build on every push and pull request, from `.github/workflows/checks.yml`, on Node 22 with a read-only token.

The island tools in `tools/` are skipped in a normal run. With `ISLAND_SHOTS_DIR` set, `tools/island-shots.test.ts` draws islands at chosen upgrade counts as SVGs (`ISLAND_SHOTS` picks them, `ISLAND_SHOTS_SHEET=1` makes a contact sheet), and `tools/shoot.sh` turns them into PNGs with headless Chromium; with `ISLAND_SVG_DIR` set, `tools/island-svgs.test.ts` writes all ten islands as whole-page SVGs to compare with the Python reference designs.

## Project structure

| Path | Contents |
| --- | --- |
| `index.html` | Vite's starting file for the page (the built one is `dist/index.html`) |
| `src/main.tsx`, `src/App.tsx` | The page's entry point and top level |
| `src/pages/` | Summary, Map, Stats, Exams, Settings, the admin panel, the front page, sign-in, creating an account, the waiting card and the app sign-in page |
| `src/components/` | The header and tab bar, the cards, the timer, the island card and the journey's moments |
| `src/sheets/` | The session, subject, exam, week review and island sheets |
| `src/islands/` | The island drawings and the map, in SVG |
| `src/lib/` | The store, the router, the API client, dates, statistics, the journey as the page shows it, the theme and the page zoom |
| `src/styles/`, `src/assets/` | The stylesheet and design tokens; the app icon and the icons of Notes, GetFlashed and Blank |
| `public/` | Files copied into `dist/` as they are (the Apple touch icon) |
| `dist/` | The built page, made by `npm run build` (git ignores it) |
| `vite.config.ts`, `tsconfig.json` | The build, the dev server's proxy and the page tests' settings, and the type checks |
| `server/server.mjs` | The server: the routes, the first start, the sync routes, and the page |
| `server/*.mjs` | Its parts: the settings, the database, accounts, passwords, sign-ins, the limits, Google sign-in, the app sign-in codes and grants, the sign-up notification, the front page's numbers and its made-up example, the island journey, each account's saved data, the study logic, the relay, Anthropic and the encrypted AI keys |
| `shared/islands.json` | The ten islands: their names, costs, unlock points and living features, the four-hour cap (for timer sessions saved before the timer checks) and the boosts. The server reads it at start-up (a missing or broken one stops it), and the page uses the same file |
| `test/` | The server's tests; the page's tests sit beside its code in `src/` |
| `tools/` | The island shots, for checking the drawings by eye |
| `deploy/tidal.service` | systemd unit |
| `deploy/tidal-set-password` | Gives an account a new password (the way back when the admin forgets theirs) and restarts Tidal |
| `deploy/set-password.mjs` | What that script runs: it changes the password in `tidal.db` and signs the account out everywhere |
| `deploy/update-preview.sh` | Builds the page and updates the LAN preview (see [The LAN preview](#the-lan-preview)) |
| `deploy/export-tidal-json.mjs` | Writes the admin's data from `tidal.db` to `tidal.json`, for switching back to the single-password Tidal |
| `deploy/ai-key-down.mjs` | Takes `tidal.db` back from version 3 to version 2 (drops the saved AI keys, keeps all else), for going back to the Tidal before AI keys in Tidal |
| `deploy/accounts-down.mjs` | Takes `tidal.db` back from version 2 or 3 to version 1 (drops the sign-in tables of Notes, GetFlashed and Blank, and going back from version 3 drops the saved AI keys), for switching back to the Tidal before accounts in those apps |
| `deploy/accounts-keys.sh` | The switch-over's settings tool for Notes and GetFlashed (see step 6) |
| `.github/workflows/checks.yml` | The checks GitHub runs on every push and pull request |
| `docs/release-notes/` | The notes for each release |

## API overview

### Conventions

- Requests and replies are JSON. A change to `/api` (anything but `GET`) that is not JSON is refused with 415 `Send JSON.`, and one sent from another site's page (an `Origin` other than this server's or `TIDAL_PUBLIC_URL`'s) with 403 `Cross-site request refused.`
- An error is `{ "error": "<sentence>" }`, worded to be shown as it is. An unexpected one is 500 `Something went wrong on the server.`
- Bodies are limited to 10 KB on most routes, 100 KB for study changes, 2 MB for `/internal` changes and 12 MB for `/internal/ai`. A larger one is 413, and one that is not valid JSON is 400.
- Every study change replies with the whole state, so the page shows what it gets back.

### Page API

| Route | Who | What it does |
| --- | --- | --- |
| `POST /api/signup` | Anyone | Makes a waiting account and signs it in. |
| `POST /api/login` | Anyone | Signs in with a username and password, and sets the `tidal` cookie. |
| `GET /api/preview` | Anyone | The front page's made-up example: `{ preview, journey, generatedAt }`. |
| `GET /api/auth-options` | Anyone | `{ google }`: whether to offer Google sign-in. |
| `GET /api/connect` | Anyone | The app sign-in waiting in this browser, `{ app: { id, name }, via, auto }`, or 404. |
| `POST /api/connect/cancel` | Anyone | Drops it, and gives the app's address to go back to. |
| `GET /api/me` | Signed in | The account (with `aiKey`, whether a key is saved) and the apps that have an address. It also refreshes the cookie. |
| `PATCH /api/me` | Signed in, not declined | Changes the display name, email address or password. |
| `DELETE /api/me` | Signed in, not declined | Deletes the account, after the username and the current password (or, with no password, a recent Google sign-in). |
| `PUT /api/me/ai-key`, `DELETE /api/me/ai-key` | Signed in, not declined | Saves the account's Anthropic key, once Anthropic accepts it, or removes it. |
| `DELETE /api/me/google` | Signed in, not declined | Takes Google off, with the current password. |
| `POST /api/connect/approve` | Signed in, not declined | Approves the waiting app sign-in, and gives the app's callback address with a one-time code. |
| `POST /api/me/sign-out-everywhere` | Signed in | Ends every Tidal sign-in of the account, this one too, and every app grant. |
| `POST /api/logout` | Signed in | Ends this sign-in. |
| `GET /api/state?rev=<rev>` | Approved | The whole study state with the journey, or `{ rev, unchanged: true }` when nothing has changed. |
| `POST /api/subjects`; `PATCH` and `DELETE /api/subjects/<id>` | Approved | Adds, changes or deletes a subject. |
| `POST /api/exams`; `PATCH` and `DELETE /api/exams/<id>` | Approved | Adds, changes or deletes an exam or coursework (`done` marks coursework completed). |
| `POST /api/timer` | Approved | `{ action, subjectId }`, where action is `start`, `pause`, `resume`, `stop`, `confirm` or `activity`. |
| `POST /api/sessions`; `PATCH` and `DELETE /api/sessions/<id>` | Approved | Adds a session by hand, or changes (any of `subjectId`, `startTime` and `durationMins`) or deletes any session. |
| `DELETE /api/sessions` | Approved | Clears all sessions, with `{ "confirm": "clear" }`. |
| `PATCH /api/settings` | Approved | The daily goal, auto-pause, long-session check, Studying? question and appearance. |
| `POST /api/journey/seen` | Approved | Records that the account has seen its journey. |
| `GET /api/admin/accounts` | Admin | Every account, with its total study time and its apps, and the account limit. |
| `POST /api/admin/accounts/<id>/approve`, `/decline` | Admin | Approves or declines an account. |
| `POST /api/admin/accounts/<id>/reset-password` | Admin | Gives a temporary password, once. |
| `DELETE /api/admin/accounts/<id>` | Admin | Deletes an account. |
| `GET`, `PATCH /api/admin/config` | Admin | `{ accountLimit, adminHandAddedCount }`. |

Without a sign-in, the signed-in routes answer 401 `Sign in first.`; the study routes answer a waiting account with 403 `Waiting for approval.` (`status: "pending"`) and a declined one with 403 `This account was not approved.` (`status: "declined"`); the admin routes answer anyone else with 403 `Only the admin can do that.`

### Browser routes

| Route | What it does |
| --- | --- |
| `GET /auth/google/start` | Starts a sign-in with Google (`?link=1` links Google to the signed-in account). |
| `GET /auth/google/callback` | Where Google sends the browser back. |
| `GET /connect?app&state&code_challenge&via` | Where an app sends the browser to sign in through Tidal. |

### Internal API

For Notes, GetFlashed and Blank, with the app's key and, unless noted, a grant.

| Route | Caller | What it does |
| --- | --- | --- |
| `POST /internal/connect/token` | Any app; key only | `{ code, codeVerifier }` gives `{ account, grant }`, where `account` is `{ id, username, displayName, status, role }`. Every failure (unknown, used, expired, another app's, a wrong verifier, an account declined or deleted since) is 400 `{ "error": "invalid_code" }`, and the code is used up whatever happens. |
| `GET /internal/account` | Any app | `{ account }`, for a waiting account too. |
| `GET /internal/deleted-accounts` | Any app; key only | `{ accounts: [{ id, deletedAt }] }`: the accounts deleted in the last 90 days, oldest first, so an app can tidy up its own copies of their data. |
| `POST /internal/ai` | Any app | An AI call on the account's key; see below. |
| `GET /internal/timer?app=notes`, `app=flashcards` or `app=blank` | The app named | The timer, the daily goal in seconds, the Studying? settings, the subjects, the last 40 sessions, and Tidal's public address. Notes' and GetFlashed's subjects (and the timer's) carry that app's own id for them, `itemId`; Blank has none, so its subjects are `{ id, name, color }`. The timer says who started it (`source`) and on which subject. Notes is also given GetFlashed's public address and, when Blank is linked, Blank's. |
| `POST /internal/timer` | The app named | `{ app, action }` where action is `start` (with `itemId`, the app's own notebook or deck, and an optional `detail`; Blank sends `subjectId`, Tidal's own id for the subject, instead), `pause`, `resume`, `stop`, `activity` or `snooze` (the Studying? question waits 30 minutes). Starting a different subject ends the running session first, and starting the one that runs carries on (resuming it if paused). A start on a subject that is missing, deleted or not the account's is 404, and changes nothing. A timer started from Notes, GetFlashed or Blank pauses when idle. |
| `POST /internal/reconcile/notes`, `/internal/reconcile/flashcards` | Notes, GetFlashed | Bring the app's notebooks or decks in step with the subjects. The reply lists what the app must create, update and remove. |
| `POST /internal/exams/flashcards` | GetFlashed | Brings GetFlashed's exams and coursework in step with Tidal's list, newest change winning. Deleted entries are remembered for 90 days so a sync cannot bring them back. |
| `GET /internal/study/blank` | Blank | `{ subjects: [{ id, name, color }], exams: [{ id, kind, name, subjectId, at, location, notes, durationMin }] }`: the account's subjects and exams that are not deleted, without completed coursework, `at` in milliseconds as Tidal stores it. An exam on a deleted subject has `subjectId: null`. Blank never changes a subject or an exam. |
| `POST /internal/subjects/blank` | Blank | `{ name }` gives `{ subject: { id, name, color } }`: a subject not deleted with the same name (any case or spacing) is given back as it is; otherwise one is made, its colour Tidal's, and Notes and GetFlashed are told to create its notebook and deck at their next reconcile. An empty name is 400, and a new subject on an account with 200 is 409, each with a sentence. |
| `GET /internal/notes/list` | Blank | The account's notes from Notes, each with the `subjectId` of its notebook (relayed). |
| `GET /internal/notes/item?id=<id>` | Blank | One note from Notes, with its `subjectId` (relayed). |
| `POST /internal/cards` | Blank | `{ subjectId, cards: [{ front, back }] }`: 1 to 50 cards (a front up to 1000 characters, a back up to 4000) for the subject's deck in GetFlashed, giving `{ added }` (relayed). An unknown subject is 404, and one with no GetFlashed deck yet is 409 with the code `no_deck`. |

`POST /internal/ai` takes `{ tier, maxTokens, content }`: `tier` is `fast` or `strong`, `maxTokens` 1 to 16000, and `content` a list of `{ type: "text", text }` and up to 20 `{ type: "image", mediaType, data }` blocks (`image/jpeg` or `image/png`). It answers:

| Status | Answer |
| --- | --- |
| 200 | `{ text }` |
| 400 | `bad_request`, with a message |
| 409 | `no_key`: the account has no AI key saved |
| 413 | `too_large` |
| 422 | `refused` (the model declined) or `too_long` (the answer reached `maxTokens`) |
| 429 | `busy`: the account's 60 calls an hour, across the apps, are used up |
| 502 | `provider`, with a message: Anthropic refused the key, was busy, or didn't answer properly |
| 503 | `not_set_up`: the server has no `TIDAL_DATA_KEY` |
| 504 | `timeout` |

## Security and privacy

- **Passwords** are kept only as scrypt hashes (N=16384, r=8, p=1, with a 16-byte salt) and compared in constant time. A failed sign-in takes at least half a second, and an unknown username is checked against a dummy hash, so the timing does not reveal which usernames exist.
- **Tokens.** Sign-in cookies, app sign-in codes and grants are random 32-byte values, stored only as SHA-256 hashes, so a copy of the database cannot be used to sign in. App keys are compared in constant time.
- **AI keys** are encrypted with AES-256-GCM under `TIDAL_DATA_KEY`, read only to be used, and sent only to Anthropic. The page is told only whether one is saved.
- **Cookies** are `HttpOnly` and `SameSite=Lax`, and `Secure` when the request came over HTTPS. The Google and app sign-in flows are held in cookies signed with HMAC-SHA256.
- **Headers.** Every reply carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`, and the page is served with the Content Security Policy `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
- **Requests.** Changes to `/api` must be JSON and come from Tidal's own origin. Wrong passwords bring lockouts; sign-ups, Google sign-in starts, AI key checks (10 an hour per account) and AI calls (60 an hour per account) are rate limited; and every request body has a size limit.
- **Network.** Tidal listens on `127.0.0.1` only, behind the Cloudflare Tunnel, which provides HTTPS. `/internal` refuses anything that came through the tunnel and needs an app's key.
- **On the server.** The service runs as its own system user with `NoNewPrivileges`; the data folder is mode 700, `tidal.db` mode 600, and `/etc/tidal.env` readable by root only.
- **Privacy.** Each account sees only its own data. The admin sees each account's details, status, sign-in methods, dates, total study time and linked apps, never its sessions, subjects or exams. The apps get an account's id, username, display name, status and role, never its email address. The public preview is made up and reads no account. Tidal asks Google only for `openid email profile` and keeps an email address from Google only when Google has checked it. The relay, the AI calls and the sign-up notifications log their failures without quoting any address, key or token.

## Versioning

Tidal follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The current version is **1.0.0**, as `package.json` says. Every release is recorded in [CHANGELOG.md](CHANGELOG.md), and each release's notes are in [`docs/release-notes/`](docs/release-notes/).

## Licence

Tidal is released under the [MIT Licence](LICENSE): use it, change it and share it, as long as the copyright notice stays with it. The packages it is built with keep their own licences.
