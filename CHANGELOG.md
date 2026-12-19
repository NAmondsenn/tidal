# Changelog

All notable changes to Tidal are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-19

The first stable version of Tidal: a self-hosted study tracker for the browser and the hub of four connected study apps. It times study by subject, measures each day against a daily goal, and turns timed study into a journey across ten islands. It replaces the earlier single-password Tidal, whose data it imports on its first start.

### Added

#### Study tracking

- A timer per subject: Start, Pause, Resume and End, with Space as a shortcut. One subject runs at a time, and a session shorter than 10 seconds is not kept.
- Sessions added by hand, for study that was not timed (a minute to 24 hours). One is refused if it overlaps recorded time, ends in the future, or falls under a running timer.
- Changing or deleting any session, timed or added by hand, from the Stats calendar, with the same checks.
- Auto-pause for sessions started in Notes, GetFlashed or Blank, after 5 to 60 minutes without activity (10 by default, or Off). The idle time is not counted, and the session carries on at the next activity.
- Check long sessions: once a timer runs 1 to 4 hours (3 by default) past its last sign of study, Tidal asks "Still studying?", and the time after that stops counting towards the islands until it is answered. Nothing stops on its own, and Stats keeps the whole length.
- The Studying? question: with the timer off, steady work in Notes or GetFlashed offers to start it, after 1 to 10 minutes (2 by default). *Not now* in any app quietens all of them for 30 minutes.

#### Goals and statistics

- A daily goal from 15 minutes to 12 hours (2 hours by default).
- The Summary: the island card, the timer, Today against the goal, This week with a Review of the week, the totals (Total studied, Streak, Islands finished, Weeks active), the next five exams and coursework, and each subject's time this week.
- Stats for all time: total time, days studied, best streak and longest session; a month calendar of sessions; time per subject; By weekday; and All weeks, each with its review.

#### The island journey

- Ten islands, from the Sandbar, finished after 10 hours, to the Grand Isle, which never finishes. Every upgrade adds a visible piece to the island's picture.
- Progress from timed study, limited by the long-session check, plus boosts for meeting a daily goal of an hour or more: an eighth of the goal for the day, and half the goal again for the fifth such day in a week.
- Progress worked out afresh from the stored sessions, so editing or deleting a session moves it back.
- A living feature on each island, grown from all study: a lighthouse, a waterfall, a pyramid, an aurora, lollipops, lava, mushrooms, floating islands, lanterns, and the Grand Isle's villas, pools and marina.
- The Map of all ten islands, a session moment after each session that earns pieces, a celebration for each finished island, and a walkthrough that plays when an account first sees its journey and again on Replay journey.

#### Exams and coursework

- Exams and coursework deadlines with countdowns, an optional subject and notes, and a place and a length for exams.
- Coursework that can be marked as completed.
- Two-way sync with GetFlashed, the newest change winning, with deletions remembered for 90 days.

#### Accounts

- Sign-up with a username and password, or with Google (OAuth 2.0 with PKCE). Every new account waits for the admin's approval.
- An admin panel: approve, decline, reset a password, delete an account, and set the account limit (100 by default).
- Each person's own account: display name, email address, password, Google link, Sign out everywhere, and deleting the account.
- Sign-up notifications through ntfy.
- A public front page with a made-up, read-only example on Candy Isle.

#### Connected apps

- Sign-in for Notes, GetFlashed and Blank through Tidal, with one-time PKCE codes and per-account grants that end on a password change or reset, Sign out everywhere, a decline or a deletion.
- Subjects kept in step with Notes' notebooks and GetFlashed's decks, and read by Blank, which can add one by name.
- One timer shared by all four apps.
- A relay that passes Blank the notes from Notes and sends its cards to GetFlashed.
- AI for Notes summaries and GetFlashed cards on each account's own Anthropic key, saved encrypted in Tidal, with up to 60 calls an hour per account.
- Links to the other apps in the header.

#### Interface

- Layouts for phones, laptops and wide monitors. On a wide monitor the Summary shows as two halves and scales to fill the screen.
- Light, Dark and Automatic themes.
- Support for the system's reduced-motion setting.
- Live updates every 5 seconds, and the running timer shown in the header.

#### Operations

- A Node server with no dependencies, keeping everything in one SQLite file with versioned, in-place schema upgrades.
- A systemd unit, a password reset tool (`tidal-set-password`) and a script for the LAN preview.
- Scripts for going back to earlier versions: `ai-key-down.mjs`, `accounts-down.mjs` and `export-tidal-json.mjs`.
- Import of the earlier Tidal's `tidal.json` on the first start.
- Server and page test suites, run by GitHub Actions with the build on every push and pull request.

#### Security

- scrypt password hashes; SHA-256 hashes for sign-in tokens, codes and grants; AES-256-GCM for saved AI keys.
- Lockouts for wrong passwords, and rate limits on sign-ups, Google sign-in starts, AI key checks and AI calls.
- Security headers on every reply, a strict Content Security Policy on the page, and same-origin JSON for every change.
- Internal routes refused to anything that came through the tunnel.

### Deprecated

- `TIDAL_SYNC_KEY`, the key Notes and GetFlashed shared under the earlier contract. It acts on the admin's account with no grant, and is kept only for moving between versions.

[1.0.0]: docs/release-notes/v1.0.0.md
