# Tidal

A study tracker. It times your study by subject, adds each day and week up against a daily goal, and grows an island for every week you study. It runs in any browser. The page is React and TypeScript, built with Vite into `dist/`, and a small Node server you run yourself serves it. The server needs no packages at all. Anyone can sign up for an account, and the admin approves each one.

Tidal is one of four study apps. It holds the master list of subjects and of exams and coursework. Notes (the `notes` repo) and GetFlashed (the `getflashed` repo) keep their folders and decks in step with it, can run its timer, and read its daily goal and Studying? settings. Blank, the active recall site, has no folders or decks: it reads the subjects and exams and runs the timer too. All three sign in through Tidal and work on the account that signed in.

## What it does

- **Summary** is the home page: total time studied, your streak (days in a row you met the daily goal, counting back from today) and the weeks you have been active; this week's island with a dot for each day; the timer; the daily goal; the next exams and coursework; and each subject's time this week. *Weekly Review* opens a week's day-by-day breakdown.
- **Timer**: pick a subject, then start, pause or resume (Space does the same), and end. One subject runs at a time, and a session shorter than 10 seconds is not kept. Notes, GetFlashed and Blank can run the same timer, and say where a session was studied.
- **Add session** is for revision you did not time. Choose the subject, date, start time and length (a minute to 24 hours). It is refused if it overlaps time you have already recorded, if it would end in the future, or if a running timer covers that time (stop the timer first). Any session, added by hand or timed in Tidal, Notes, GetFlashed or Blank, can be changed (`PATCH /api/sessions/<id>` with any of `subjectId`, `startTime` and `durationMins`) or deleted (`DELETE /api/sessions/<id>`). The same checks apply as for adding one, a changed session spans exactly its new length with no pauses, and a timed one remembers its length from before its first change (`originalDuration`).
- **Daily goal**: 2 hours to begin with, anywhere from 15 minutes to 12 hours in Settings. A day counts as met once you reach it.
- **Stats**: all-time totals (time, days studied, best streak, longest session), a calendar where a day shows its sessions and lets you add, edit or delete one, time per subject, which weekdays you study most, and every week so far.
- **Archipelago**: every week you study grows an island, and the more days that week you meet your goal, the more it flourishes. Tap an island for that week's review.
- **Island journey**: ten islands (`shared/islands.json`) built one after another from timed study, from 3 hours for Sandbar to the Grand Isle, which never finishes. The server works out each account's place afresh from its sessions and sends it with the state (`journey`): timer sessions count (up to the timer's last sign of study plus the *Check long sessions* interval, saved with each session as `countedMax`, and at most their length before any change), hand-added ones only for the admin while the admin switch is on; meeting a daily goal of an hour or more adds an eighth of it, and a fifth such day in a Monday-to-Sunday week adds half of it. Everything before the account's journey started (`goalHistory[0].at`: the import for the admin, the account's creation otherwise) counts in full, with no cap and no boosts; a timer session saved after it but before the timer checks (with no `countedMax`) counts at most 4 hours. Editing or deleting a session moves the journey back. `POST /api/journey/seen` records when the account last saw it.
- **Exams / Coursework**: a list of exams and coursework deadlines with a countdown. Each has a name, a date and time, an optional subject and notes, and (for exams) a place and a length. The Summary page shows the next five; past ones are hidden until you ask. GetFlashed shares this list, and a change on either side reaches the other. Blank reads it, and changes nothing.
- **Settings**: Daily Goal, Auto-Pause, Check Long Sessions, Study Question, Appearance (light, dark or automatic), Subjects (add, rename, recolour or delete), Clear All Session Data, and Sign Out.
- **Auto-pause and long sessions**: a session started in Notes, GetFlashed or Blank pauses once nothing has been typed, clicked or scrolled in Notes, GetFlashed or Tidal, or in a Blank sitting on that subject, for 5 to 60 minutes (10 to begin with, or Off). The idle time is not counted, and the session carries on by itself at the next activity. A session you start in Tidal never pauses on its own, so you can study away from the screen. *Check long sessions* (1, 2, 3 or 4 hours, 3 to begin with; a saved Off became 3 and 6 became 4) sets how much of a running timer counts towards islands past its checked point. Activity while the timer is still counting moves the checked point up to now, and so does answering "Still studying?" (`POST /api/timer` with `{ action: 'confirm' }`); once a timer passes its checked point plus the interval it asks "Still studying?", activity no longer moves the point, and the time after it doesn't count towards islands until you say you're still studying. Nothing stops on its own, and Stats always shows the whole length.
- **The Studying? question**: with the timer off, steady work in Notes or GetFlashed makes a small card there offer to start it. Tidal keeps the settings (on or off, and after 1, 2, 3, 5 or 10 minutes; 2 to begin with). *Not now*, in any of them, stops all of them asking for 30 minutes.
- **Subjects stay in step**: each subject is a top-level folder in Notes and a top-level deck in GetFlashed. Add, rename or recolour one in any of the three and the others follow on their next sync. A subject deleted in Tidal is removed from the others too, though an app may keep a folder or deck that still has content. Blank has no folders or decks: it only reads the subjects, and keeps the stars of one that is deleted.

Every account has its own subjects, sessions, exams, settings and timer. A device signs in once and stays signed in until it has gone unused for 90 days. An account keeps its newest 50 sign-ins: signing in on one more device signs the oldest out.

## Accounts

People sign up with a username and a password, or with Google (see "Google sign-in"), and every new account waits until the admin approves it. On the page this is the front page (Sign in and Create an account), the waiting and declined cards, the account part of Settings and the admin panel.

### Signing up and signing in

- **Usernames and passwords**: a username is 3 to 24 letters, digits, `.`, `_` or `-`, and `Sam` and `sam` are the same one. A new password is 8 to 200 characters, with a capital letter, a number and a special character (anything that isn't a letter or a digit, a space included). Passwords from before that rule still sign in. A password is kept only as a scrypt hash. A display name (1 to 60 characters) can be given too. Without one it is the username.
- **Waiting for approval**: signing up (`POST /api/signup`) signs the new account in, but its study data stays closed (`Waiting for approval.`) until the admin approves it. The very next request after that gets the data, with no sign-out.
- **Declined**: a declined account can't sign in or use its data (`This account was not approved.`). It is kept, so the same username or Google account can't sign up again, and only the admin can delete it.
- **The account limit**: 100 accounts that are waiting or approved, the admin's included. The admin can change it, from 1 to 1000. At the limit, sign-ups answer `Sign-ups are closed for now.`
- **Staying signed in**: signing in (`POST /api/login`) sets the cookie `tidal`, which scripts can't read (`HttpOnly`, `SameSite=Lax`, and `Secure` behind HTTPS). It lasts 90 days from the last use.
- **Wrong passwords**: from the fifth wrong one in 15 minutes from one address, or the tenth in a day for one username, a sign-in has to wait a minute, and each wrong one after that doubles the wait, up to an hour. Checking the current password, when you change your password, take Google off or delete your account, counts the same way. The waits are kept in memory, so a restart ends them. Sign-ups are limited to five an hour from one address (those with Google are not), and starting a sign-in with Google to 30 in 15 minutes. Each limit for an address counts an IPv6 address by its /64, the block one home is usually given.

### The admin

The admin is the account the first start makes (see "First start"). The admin panel is these routes, for the admin only:

- `GET /api/admin/accounts`: the list of accounts, the admin first: each one's status, how it signs in (password, Google or both), when it was made and last used, and how long it has studied, with the account limit
- `POST /api/admin/accounts/<id>/approve` and `/decline`: approve or decline an account (a declined one can be approved later)
- `POST /api/admin/accounts/<id>/reset-password`: gives a temporary password (16 characters that pass the rule for new passwords), shown once in the reply, and signs that account out everywhere. The person can sign in with it straight away.
- `DELETE /api/admin/accounts/<id>`: deletes an account, with its data and its sign-ins
- `GET` and `PATCH /api/admin/config`: the account limit (`accountLimit`), and a switch for whether the admin's hand-added sessions count towards island progress (`adminHandAddedCount`; on to begin with; it is saved, and nothing uses it yet)

The admin's own account can't be approved, declined, reset or deleted there. Its password is changed through its own account (`PATCH /api/me`), or with `tidal-set-password` if it is forgotten.

### The public preview

`GET /api/preview` needs no sign-in. It shows a made-up example (`server/example.mjs`), not anyone's account: no account is read for it, and nothing of the admin's is in it. The example is an account on Candy Isle (the fifth island), with 30 of its 40 upgrades, a daily goal of two hours and ten weeks of made-up study, with a best streak of 12, four subjects and two exams passed. It is worked out from the time alone, with days run by `TIDAL_TIME_ZONE`, so every visitor sees the same thing. Today's study has always ended by the time it is shown: in the small hours, before all of it can have happened, it runs from midnight to now, so today has not met the goal yet; by about 3am it is all there, and the example stays the same until midnight. The reply has the same shapes a real account's numbers have: today's study, this week day by day (Monday to Sunday) with how many of those days met the goal, the streak, the weeks active, the total and the daily goal (`preview`), and the island journey (`journey`, as `/api/state` has it: the island, its upgrades, the finished islands and the numbers behind the living features, with subject hours as sizes only and without `seenAt`).

### Your own account

Anyone signed in, waiting or approved, can look after their own account (`/api/me`):

- change the display name, and the email address (up to 200 characters; blank removes it)
- change the password, with the current one. That signs the account's other devices out; this one stays signed in.
- delete the account (`DELETE /api/me`), by typing its username to confirm and giving the current password. Its data and sign-ins go with it. The admin's account can't be deleted.
- link a Google account (`/auth/google/start?link=1`), or take it off (`DELETE /api/me/google`)

So that a stolen sign-in can't take an account over:

- a first password, for an account that signs in with Google alone, needs a Google sign-in from the last 10 minutes, and so does deleting such an account
- linking Google needs a sign-in (by password or by Google) from the last 10 minutes, and an account holds one Google account only
- taking Google off needs the current password, so the account has to have a password first. It signs the other devices out too.
- a declined account can't change or delete itself. The admin can still delete it.

### Google sign-in

It is off until it is set up. In the Google Cloud console, make an OAuth client of the type *Web application* and register `<TIDAL_PUBLIC_URL>/auth/google/callback` as its authorised redirect URI. Then set `TIDAL_GOOGLE_CLIENT_ID`, `TIDAL_GOOGLE_CLIENT_SECRET` and `TIDAL_PUBLIC_URL` (Google needs the public address) and restart Tidal. Setting the id or the secret means setting all three, or Tidal stops and says so. Tidal asks Google for the `openid email profile` scopes and no more.

- `GET /auth/google/start` sends the browser to Google to choose an account, and Google sends it back to `/auth/google/callback`. The browser then goes on to one of these (for a `failed`, `declined` or `closed` one, `journalctl -u tidal` says why):
  - `/`: signed in.
  - `/?signin=failed`: something was wrong. A start goes there straight away, without going to Google, once its address has started 30 in 15 minutes.
  - `/?signin=declined`: the Google account belongs to a declined account.
  - `/?signin=closed`: a Google account Tidal hasn't seen, while sign-ups are closed.
  - `/?google=linked`: a link was made, to the account signed in on this browser.
  - `/?google=failed`: a link was refused or went wrong.
  - `/?google=stale`: a link asked for from a sign-in more than 10 minutes old, straight away and without going to Google.
- A Google account Tidal hasn't seen always gets a new waiting account, never an existing one matched by email address. Its username comes from the start of its email address (with digits added if that is taken) and its display name from its Google name. Its email address is kept only when Google says it has checked it.
- A sign-in with Google has to be finished within 10 minutes (`TIDAL_GOOGLE_FLOW_MS`). Meanwhile it is kept in the cookie `tidal_g`, which goes back only to `/auth/google/`.
- `GET /api/auth-options` tells the page, with no sign-in, whether to offer Google: `{ "google": true }` once it is set up.

### Sign-up notifications

Set `TIDAL_NTFY_URL` to an ntfy topic address and every new sign-up, by password or by Google, sends a notification there: *New Tidal sign-up*, with who it is and how they signed up. With `TIDAL_PUBLIC_URL` set, tapping it opens `/#admin`. If that ntfy server needs a token, set `TIDAL_NTFY_TOKEN`. A sign-up never waits for ntfy, and Tidal gives up on it after 5 seconds. When a notification fails, the log says `Could not send the sign-up notification` and why, never the address or the token.

### First start

The first time Tidal starts with no admin account, it makes one, with the username `TIDAL_ADMIN_USERNAME` (`nathaniel`) and the password `TIDAL_PASSWORD`. The password has to be set and be 8 to 200 characters, or Tidal stops and says why. It is the admin's existing password, so the rule for new passwords (see "Usernames and passwords") is not applied to it. If `tidal.json` is in the data folder, it is imported into the admin account (its subjects, sessions, exams, settings and timer), and the log says `Imported tidal.json into the admin account.` One that isn't a JSON object stops the first start, which makes nothing and says why (`Could not read tidal.json: ...`). Tidal never writes or deletes `tidal.json` or `auth.json`, so they stay as the backup from before (only the export for switching back writes `tidal.json`). The old sign-ins in `auth.json` are not carried over: every device signs in again, now with the username too.

After that first start `TIDAL_PASSWORD` is not read, so changing it changes nothing. A password is changed through the account's own routes, by the admin's reset, or, for a forgotten admin password, with `tidal-set-password` (see "Looking after it").

## Run it on this computer

You need Node 22.13 or newer (`package.json` says so under `engines`; Tidal keeps its data in the SQLite that Node has built in from that version). The server has no dependencies, but the page does: install them and build it once, then start the server.

```bash
npm install
npm run build
TIDAL_PASSWORD="a test password" npm start
```

Then open http://127.0.0.1:8790 and sign in as `nathaniel` with that password. Only the first start reads the password. Without `npm run build` the server has no page to show and answers `The page hasn't been built.` Data goes to `data/` in this folder, which git ignores (the database is `data/tidal.db`). To try Notes, GetFlashed or Blank signing in through Tidal, also set that app's address and key (`TIDAL_NOTES_URL` and `TIDAL_NOTES_KEY`, or the `FLASHCARDS` or `BLANK` pair; keys are 32 or more characters); without them the apps cannot reach Tidal. `TIDAL_SYNC_KEY` still works as the old shared key, while set.

## Working on the page

The page is in `src/`, and `public/` holds the files copied into `dist/` as they are (the icon). To change it, run the server in one terminal and Vite's dev server in another:

```bash
TIDAL_PASSWORD="a test password" npm start
npm run dev
```

Then open the address `npm run dev` prints. It reloads as you edit and passes `/api` and `/auth` on to the server at http://localhost:8790. To use a server somewhere else, set `TIDAL_SERVER`, for example `TIDAL_SERVER=http://localhost:9000 npm run dev`.

`npm run build` checks the types with `tsc` and then builds the page into `dist/`, which the server serves (`TIDAL_DIST` moves it).

## Tests

```bash
npm test
npm run test:server
```

`npm test` runs the page's tests with Vitest, one file at a time (`TZ=Europe/London`, so days fall as they do for the admin). `npm run test:server` runs `test/*.test.mjs` with Node's own test runner, one file at a time. Those tests start the real server on a free port with temporary data. On Node 22 each test process prints one warning that SQLite is experimental, which is expected. GitHub runs both on every push, and the build, from `.github/workflows/checks.yml`.

## Settings

The server reads these environment variables. An empty one counts as not set, and an address loses any `/` at its end.

| Setting | Default | What it is |
| --- | --- | --- |
| `TIDAL_PASSWORD` | none | **Needed on the first start only.** The admin's password, 8 to 200 characters (the rule for new passwords is not applied to it), for the admin account that start makes (see "First start"). Later starts ignore it, but the single-password Tidal won't start without it, so keep it while you might switch back (see "Switching back"). |
| `TIDAL_ADMIN_USERNAME` | `nathaniel` | The admin's username (3 to 24 letters, digits, `.`, `_` or `-`), used on that first start. |
| `TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL` and `TIDAL_BLANK_URL` | none | The public addresses of Notes, GetFlashed and Blank (`http` or `https`, with no query, fragment, username or password). Tidal sends a person's sign-in code there. An app needs its address and its key before people can sign in to it through Tidal. |
| `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` and `TIDAL_BLANK_KEY` | none | Each app's own key to Tidal, 32 or more characters. They must differ from each other and from `TIDAL_SYNC_KEY`, or Tidal won't start. |
| `TIDAL_SYNC_KEY` | none | Optional: the old contract, a key shared by Notes and GetFlashed (32 or more characters), acting on the admin with no grant, while set. Blank never uses it. |
| `TIDAL_PUBLIC_URL` | none | Tidal's public address, for the *Open Tidal* links in the other apps, Google's redirect address and the link in the sign-up notification. |
| `TIDAL_DATA_KEY` | none | 64 hex characters (`openssl rand -hex 32`): the key that encrypts the AI keys saved in Tidal (AES-256-GCM). Without it Tidal still starts, but saving or using an AI key answers 503 "AI isn't set up on this server." Keep it safe and unchanged: with another key, saved AI keys can't be read and count as not saved. |
| `TIDAL_ANTHROPIC_API_URL` | `https://api.anthropic.com` | Where Tidal talks to Anthropic (checking a key, and the AI calls Notes and GetFlashed ask for). Only the tests and the bench change it, to point at a stand-in. |
| `TIDAL_AI_STRONG_MODEL` | `claude-sonnet-5-5` | The model for the strong tier (Notes summaries). |
| `TIDAL_AI_FAST_MODEL` | `claude-haiku-5-5` | The model for the fast tier (GetFlashed explanations and card generation). |
| `TIDAL_AI_TIMEOUT_MS` | `90000` | How long Tidal waits for Anthropic's answer to one call, in milliseconds (90 seconds). Notes and GetFlashed wait 95 seconds for Tidal, under Cloudflare's cut at about 100. |
| `FLASHCARDS_PUBLIC_URL` | none | GetFlashed's public address, so Notes can link a subject to its deck. |
| `TIDAL_TIME_ZONE` | `Europe/London` | The time zone that decides where a day starts and ends in the public preview, as a name such as `Europe/London`. |
| `TIDAL_GOOGLE_CLIENT_ID` and `TIDAL_GOOGLE_CLIENT_SECRET` | none | They turn on Google sign-in (see "Google sign-in"). Set both, and `TIDAL_PUBLIC_URL` too, or Tidal won't start. |
| `TIDAL_GOOGLE_FLOW_MS` | `600000` | How long a sign-in with Google may take, in milliseconds (10 minutes). |
| `TIDAL_GOOGLE_AUTH_URL`, `TIDAL_GOOGLE_TOKEN_URL` and `TIDAL_GOOGLE_CERTS_URL` | Google's own | Where Tidal talks to Google. Only the tests change them, to point at a stand-in. |
| `TIDAL_NTFY_URL` | none | An ntfy topic address. Each new sign-up sends a notification there. |
| `TIDAL_NTFY_TOKEN` | none | The access token, if that ntfy server asks for one. It does nothing without `TIDAL_NTFY_URL`. |
| `TIDAL_DATA` | `data/` here | Where data is kept: `tidal.db` is there. |
| `TIDAL_DIST` | `dist/` here | Where the built page is (made by `npm run build`). |
| `PORT` | `8790` | The port to listen on. |
| `HOST` | `127.0.0.1` | The address to listen on. |

## Set it up on a server

These steps make Tidal a systemd service in the `websites` container, as root there. They assume the container already has a Cloudflare Tunnel (see `deploy/adding-a-site.md` in the `notes` repo). The page is built first, on the machine you build on (`npm ci && npm run build` in a checkout of this repo), and the files come from that checkout; `websites` below is an SSH alias for the container.

### 1. Node 24 in `/opt/node24`

Tidal needs Node 22.13 or newer, and the unit (`deploy/tidal.service`) starts `/opt/node24/bin/node`, so put Node 24 there. These commands install 24.22.0, the version running now; for another 24.x change the version in each name.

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

`/etc/tidal.env` holds the settings that are not in the unit. `TIDAL_DATA`, `PORT` and `HOST` belong in the unit, never in this file: systemd lets `EnvironmentFile=` override `Environment=`. Make it readable by root only, with a fresh sync key:

```bash
install -m 600 /dev/null /etc/tidal.env && printf 'TIDAL_SYNC_KEY=%s\n' "$(openssl rand -hex 24)" >> /etc/tidal.env
```

Then add the admin's password for the first start, with an editor. Put it in double quotes, and leave `"` and `\` out of it:

```
TIDAL_PASSWORD="<the admin's password, 8 to 200 characters>"
```

If you want the *Open Tidal* links and the Flashcards row in Notes, add Tidal's and GetFlashed's public addresses the same way, one per line:

```
TIDAL_PUBLIC_URL=https://<Tidal's public address>
FLASHCARDS_PUBLIC_URL=https://<GetFlashed's public address>
```

Google sign-in and the sign-up notifications are set in the same file (see "Accounts").

### 4. The unit and the password script

```bash
cp /opt/tidal/deploy/tidal.service /etc/systemd/system/ && systemctl daemon-reload
```

```bash
install -m 755 /opt/tidal/deploy/tidal-set-password /usr/local/bin/
```

```bash
systemctl enable --now tidal
```

That starts Tidal now and on every boot. The first start makes the admin account (see "First start"). `systemctl status tidal` should show it running, and `journalctl -u tidal` should say `Tidal is running on http://127.0.0.1:8790`. Tidal does not read `TIDAL_PASSWORD` again, but leave its line in `/etc/tidal.env` until you are sure you won't switch back to the single-password Tidal, which won't start without it (see "Switching back"). Then delete it.

`tidal-set-password` is for later: it gives an account a new password, which is the way back when the admin forgets theirs (see "Looking after it").

### 5. The tunnel

Add a public hostname to the `websites` tunnel with the service `http://localhost:8790`. The unit makes Tidal listen on `127.0.0.1` only, so only the container itself can reach it, and the tunnel provides `https`.

### 6. Link Notes, GetFlashed and Blank

Each app has its own key. Make one for each (`openssl rand -hex 24`) and put them in `/etc/tidal.env` as `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` and `TIDAL_BLANK_KEY`, with the apps' addresses as people reach them (`TIDAL_NOTES_URL`, `TIDAL_FLASHCARDS_URL`, `TIDAL_BLANK_URL`) and Tidal's own public address (`TIDAL_PUBLIC_URL`). Each app is given its key as `TIDAL_APP_KEY`, with `TIDAL_URL=http://127.0.0.1:8790` (Tidal as the app reaches it) and `TIDAL_PUBLIC_URL` (where it sends the browser to sign in); see the Notes README, "Linking Tidal and GetFlashed", and Blank's own README. Restart each app after changing its settings. `TIDAL_SYNC_KEY` is the old contract, one key shared by Notes and GetFlashed and acting on the admin's account with no sign-in (Blank has never used it): keep it only for the switch-over, and remove it from Tidal and the two apps once both use their own keys. Tidal works alone without any of this: with no key set at all, `/internal/*` answers 503 and the log says Notes, GetFlashed and Blank can't reach Tidal.

### 7. AI keys (Notes summaries, GetFlashed cards)

Each account saves its own Anthropic key in Tidal's Settings (*AI*). Notes and GetFlashed hold no AI key and no AI setting: they ask Tidal, which uses the signed-in account's key. Tidal encrypts the keys with `TIDAL_DATA_KEY`, so add it to `/etc/tidal.env` before the first deploy of this version. This command never prints the key and does nothing if one is already there:

```bash
grep -q '^TIDAL_DATA_KEY=' /etc/tidal.env || (umask 077; [ -z "$(tail -c1 /etc/tidal.env)" ] || echo >> /etc/tidal.env; printf 'TIDAL_DATA_KEY=%s\n' "$(openssl rand -hex 32)" >> /etc/tidal.env)
```

The deploys run from CT 109 (`deploy.sh`, which lives in the `study-bench` repo, sends the code over ssh), always from `cd ~/work/bench`, a `study-bench` checkout at origin/main; the env edits, backups and restarts are on CT 105. Never replace the key later: keys saved under the old one can't be read again. Order:

1. **Backups on CT 105, first.** Copy `/etc/tidal.env`, `/etc/notes.env` and GetFlashed's env file (`/opt/getflashed/.env`) somewhere safe. Stop Tidal (`systemctl stop tidal`), copy `/var/lib/tidal/tidal.db` (with any `tidal.db-wal` and `tidal.db-shm`) aside, and start it again after the deploy below. This is the belt and braces beside the deploy backups.
2. **Tidal.** Add `TIDAL_DATA_KEY` (command above). On CT 109, in `~/work/bench`: `DEPLOY_SRC=<checkout of Tidal's merged main> ./deploy.sh tidal`. Start (or restart) tidal, which may still be stopped from step 1. The first start moves `tidal.db` to version 3.
3. **Notes.** On CT 105 remove any `ANTHROPIC_*`, `OPENAI_*`, `NOTES_SUMMARY_MODEL` and `NOTES_SUMMARY_TIMEOUT_MS` lines from `/etc/notes.env`. On CT 109, in `~/work/bench`: `DEPLOY_SRC=<checkout of Notes' merged main> ./deploy.sh notes`. Restart notes.
4. **GetFlashed.** Remove any `ANTHROPIC_*`, `OPENAI_*` and `AI_TIMEOUT_MS` lines from its env file. On CT 109, in `~/work/bench`: `DEPLOY_SRC=<checkout of GetFlashed's merged main> ./deploy.sh getflashed`. Restart getflashed.
5. He saves his Anthropic key in Tidal's Settings. Until then summaries and explanations say "Add your AI key in Tidal."

(`--branch-ok` is only for deploying a branch that is not merged yet; it is not needed once the code is merged and pushed to main. `deploy.sh` without `DEPLOY_SRC` uses `~/work/<app>`, which for Notes is `notes-src` on another branch: always name the checkout.)

**The way back.** The new Tidal moves `tidal.db` to version 3, which the Tidal before it refuses to open. With Tidal stopped, as the tidal user, run `runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/ai-key-down.mjs`. It checks the file is at version 3, drops the saved AI keys and sets version 2, in one transaction, keeping everything else (grants included). Then put the old code back with the rollback command `deploy.sh` printed (`/root/backups/pre-tidal-*`) and start Tidal. Notes and GetFlashed go back the same way, from `/root/backups/pre-notes-*` and `pre-getflashed-*`, with their env backups put back (the old ones need their AI lines). `accounts-down.mjs` is the heavy option: it goes back to before accounts and drops every grant, so everyone signs in again. If something goes wrong with the file itself, the copy of `tidal.db` from step 1 is the last resort.

### Looking after it

- **Back up** `/var/lib/tidal`. `tidal.db` is everything you have recorded: the accounts, their sign-ins, and each account's subjects, sessions, exams, settings and timer. While Tidal runs, its newest changes sit in `tidal.db-wal` beside it, so for a copy by hand stop Tidal first (`tidal.db` is then whole). `tidal.json` and `auth.json` are what the earlier Tidal kept. Tidal never writes or deletes them, so they stay as the copy from before the first start, until an export for switching back writes `tidal.json`.
- **Update**: on the home server, `./deploy.sh tidal` in the private `study-bench` repo backs up `/opt/tidal`, copies the files across, checks the server file, and prints the restart and rollback commands. It never restarts Tidal, so finish with `systemctl restart tidal`. `./deploy.sh tidal --dry-run` lists what it would copy and changes nothing. The page is read from disk on every request, so a new `dist/` is live as soon as it is copied, before the restart. Neither a hand copy nor `deploy.sh` installs the unit or `tidal-set-password` for you: if either changed, repeat its install line from step 4 (and run `systemctl daemon-reload` after the unit).
- **The build step the deploy needs**: this version of Tidal is built, so `deploy.sh` must run `npm ci && npm run build` in the checkout first and copy `dist/`, `server`, `shared`, `deploy` and `package.json` (the server exits at start without `shared/islands.json`; no longer `index.html` and `icon.svg`, which are not in the repo now). `deploy.sh` lives in `study-bench`, outside this repo, and already does this (step 7 has the order); run it from a `study-bench` checkout at origin/main.
- **From the single-password Tidal**: update as above and restart. The first start makes the admin account (`nathaniel`, with the `TIDAL_PASSWORD` already in `/etc/tidal.env`) and imports `tidal.json`; see "First start". Every device signs in again, now with the username. Keep the `TIDAL_PASSWORD` line until you are sure you won't switch back: the old Tidal won't start without it.
- **A forgotten password**: run `tidal-set-password` as root, in a terminal on the server. It asks for the username and the new password twice (without showing it), changes the password in `tidal.db`, signs that account out on every device and ends its Notes, GetFlashed and Blank sign-ins, and restarts Tidal, which also ends any lockout for wrong passwords. Then it says whether Tidal came back. It works for any account, so it is the way back when the admin forgets their own password: the admin panel can't reset that one.
- **Logs**: `journalctl -u tidal`.

### Switching back

To go back to the single-password Tidal, as root on the container:

```bash
systemctl stop tidal
/opt/node24/bin/node /opt/tidal/deploy/export-tidal-json.mjs
```

The export writes the admin's data from `tidal.db` to `/var/lib/tidal/tidal.json`, the file the old Tidal keeps its data in, and keeps the `tidal.json` that was there as `tidal.json.before-export-<date>-<time>`, a new one each time. Run it only while Tidal is stopped. Only the admin's data goes, since the old Tidal has one account. Then put the old code back with the rollback command that the switch-over's `./deploy.sh tidal` printed (a later deploy's only goes back to that deploy), or, once that backup is gone (`deploy.sh` keeps the newest 10), by deploying the old Tidal, commit `692970c`. Then `systemctl start tidal`. The old Tidal needs `TIDAL_PASSWORD` in `/etc/tidal.env`, and it, Notes and GetFlashed sync only through `TIDAL_SYNC_KEY`: if it was removed at the end of the switch-over, put it back in `/etc/tidal.env` and in the env files of Notes and GetFlashed, and restart them. Blank can't reach that Tidal at all (it has never used `TIDAL_SYNC_KEY`, and the old Tidal has no sign-in for it), so until you go forward again its sittings go on without the timer and no one new can sign in to it.

To go back only as far as the Tidal with accounts but without sign-in for Notes, GetFlashed and Blank, keeping every account, session, subject and exam made since the switch, as root on the container:

```bash
systemctl stop tidal
runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/accounts-down.mjs
```

It takes `tidal.db` from version 2 or 3 to version 1: it drops the AI keys saved in Tidal (version 3), the grants Notes, GetFlashed and Blank hold, the one-time sign-in codes and the list of deleted accounts, and keeps all else. The apps' own sign-ins do not end by themselves: Notes, GetFlashed and Blank keep their sessions and stored grants, which the older Tidal no longer knows, so their sync stops until they are cleared (see below). The older Tidal syncs Notes and GetFlashed only through `TIDAL_SYNC_KEY`, so put it back in `/etc/tidal.env` and in their env files if it was removed at the end of the switch-over, and restart them. It does not know Blank at all, so Blank's sittings go on without the timer until you go forward again. Run it only while Tidal is stopped, as the user that owns `tidal.db`. It changes a version-2 or version-3 file and nothing else: a file already at version 1 is left alone, and a newer or missing one is refused. Then put that Tidal's code back and `systemctl start tidal`. This Tidal brings a version-1 file forward to the latest version again by itself at its next start. The preview (`tidal-next`) rehearses this first: stop it (`systemctl stop tidal-next`), run `runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal-next /opt/node24/bin/node /opt/tidal-next/deploy/accounts-down.mjs`, and start it again, before doing it on `/var/lib/tidal`.

Before going forward again after either way back, clear Notes', GetFlashed's and Blank's sessions and the Tidal grants they have stored, so that everyone signs in to them again through Tidal. In Blank that is the `sessions` table and the `grant` of every row of `accounts`, in `blank.db` in its `BLANK_DATA` folder. This Tidal doesn't know the grants they hold from before (a grant it doesn't know is answered `unknown_grant`, which ends nothing, by contract), so left alone their sync would stop silently and a later revocation could not reach those sessions. Also, the list of deleted accounts is dropped when going back, so any account deleted in the 7 days before it is lost to the apps: remove its data from Notes, GetFlashed and Blank by hand. In Blank, open `blank.db` (in `BLANK_DATA`) in the `sqlite3` shell and run `PRAGMA foreign_keys = ON;` first: the shell starts with foreign keys off, and without them deleting the account's row leaves its other rows behind. Find the row by the account's Tidal id (`SELECT id FROM accounts WHERE tidal_id = '<Tidal id>';`), note its `id`, and delete it (`DELETE FROM accounts WHERE tidal_id = '<Tidal id>';`), which takes the account's other rows with it. Then delete its uploaded files from `files/` in `BLANK_DATA`: they are the ones named `<that id>-<24 hexadecimal characters>.pdf` or `.jpg`.

An export that is not followed by a switch back leaves a `tidal.json` newer than the import, so every start then warns `tidal.json changed after it was imported`. Move `tidal.json` out of `/var/lib/tidal` to stop it.

To go forward again, first move `tidal.db`, `tidal.db-wal` and `tidal.db-shm` aside, into a folder of their own, then update and restart as usual. The next start is a first start again: it imports `tidal.json`, with what the old Tidal saved meanwhile, and makes the admin account with `TIDAL_PASSWORD`. Accounts made since the switch-over are lost (they stay in the `tidal.db` you moved), and every device signs in again. If `tidal.db` is left where it is, Tidal carries on from it and does not import `tidal.json` again; the log then says `tidal.json changed after it was imported`.

## The LAN preview

Before the switch-over, a second copy of Tidal (the unit `tidal-next`, on port 8791, with its own data in `/var/lib/tidal-next`) shows the page being built, on the home network. `deploy/update-preview.sh` updates it. Run it in a checkout, on the machine that has `ssh websites` (root on the container), with the work committed:

```bash
deploy/update-preview.sh
```

It refuses a working tree that is not clean, runs `npm ci` only when `package-lock.json` has changed since its last run (it keeps that in `.preview-lock-hash`, which git ignores), runs `npm run build`, copies `dist/`, `server/`, `shared/`, `deploy/` and `package.json` into `/opt/tidal-next`, restarts `tidal-next`, and waits up to 20 seconds for `/api/preview` to answer. It then prints the commit now running, or exits with an error and the last 20 lines of the unit's log. It never touches `/var/lib/tidal-next`. The host, folder and unit are variables at the top of the script (`PREVIEW_HOST`, `PREVIEW_DIR`, `PREVIEW_UNIT`, `PREVIEW_URL`, `PREVIEW_WAIT`), and each can be set from the environment.

## How the other apps talk to Tidal

Notes, GetFlashed and Blank call `/internal/*` with `Authorization: Bearer <their own key>` (`TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` or `TIDAL_BLANK_KEY`). A request that came through the tunnel (it carries `cf-connecting-ip`) is refused with 403 on every route, whatever it sends, so these routes are for the servers on the same network only. Without any key set on the server they answer 503, and with a wrong or missing key, 401.

An app first swaps the one-time code it was sent back with for the account and a **grant**, a long-lived token Tidal keeps only as a hash. For everything of an account's own the app then sends the grant too, as `X-Tidal-Grant: <grant>`, and Tidal acts for that account and no other. The key must be the app's own as well: a route for one app refuses another app's key with 403 `Not for this app.`, before the grant is looked at. A missing, made-up or other app's grant is 401 `unknown_grant`; one that has ended is 403 `grant_ended` with the reason `revoked`, `declined`, `deleted` or `pending` (an account still waiting for approval is refused everywhere but `/internal/account`).

| Route | What it does |
| --- | --- |
| `POST /internal/connect/token` | Key only. `{ code, codeVerifier }` gives `{ account, grant }`, where `account` is `{ id, username, displayName, status, role }`. Every failure (unknown, used, expired, another app's, a wrong verifier, an account declined or deleted since) is 400 `{ error: "invalid_code" }`, and the code is used up whatever happens. |
| `GET /internal/account` | Key and grant. `{ account }`, for a waiting account too. |
| `GET /internal/deleted-accounts` | Key only, no grant. `{ accounts: [{ id, deletedAt }] }`: the accounts deleted in the last 90 days, oldest first, so an app can tidy up its own copies of their data. |
| `GET /internal/timer?app=notes`, `app=flashcards` or `app=blank` | The timer, the daily goal in seconds, the Studying? settings, the subjects, the last 40 sessions, and Tidal's public address. Notes' and GetFlashed's subjects (and the timer's) carry that app's own id for them, `itemId`; Blank has none, so its subjects are `{ id, name, color }`. The timer says who started it (`source`) and on which subject. The `app` must be the key's. |
| `POST /internal/timer` | `{ app, action }` where action is `start` (with `itemId`, the app's own folder or deck, and an optional `detail`; Blank sends `subjectId`, Tidal's own id for the subject, instead), `pause`, `resume`, `stop`, `activity` or `snooze`. Starting a different subject ends the running session first, and starting the one that runs carries on (resuming it if paused). A start on a subject that is missing, deleted or not the account's is 404, and changes nothing. A timer started from Notes, GetFlashed or Blank pauses when idle. The `app` must be the key's. |
| `POST /internal/reconcile/notes` (Notes' key) and `/internal/reconcile/flashcards` (GetFlashed's) | Bring the app's folders or decks in step with the subjects. The reply lists what the app must create, update and remove. |
| `POST /internal/exams/flashcards` (GetFlashed's key) | Brings GetFlashed's exams and coursework in step with Tidal's list, newest change winning. Deleted entries are remembered for 90 days so a sync cannot bring them back. |
| `GET /internal/study/blank` (Blank's key) | `{ subjects: [{ id, name, color }], exams: [{ id, kind, name, subjectId, at, location, notes, durationMin }] }`: the account's subjects and exams that are not deleted, `at` in milliseconds as Tidal stores it. An exam on a deleted subject has `subjectId: null`. Blank never changes a subject or an exam. |
| `POST /internal/subjects/blank` (Blank's key) `{ name }` | `{ subject: { id, name, color } }`: a subject not deleted with the same name (any case or spacing) is given back as it is; otherwise one is made, its colour Tidal's, and Notes and GetFlashed are told to create its notebook and deck at their next reconcile. An empty name is 400, and a new subject on an account with 200 is 409, each with a sentence. |

The timer, study, subjects, reconcile and exams routes work on the grant's account. The old `TIDAL_SYNC_KEY`, while it is set, still reaches the four routes it had (the timer, `reconcile/notes`, `reconcile/flashcards` and `exams/flashcards`, and nothing else) with no grant, on the admin's account, exactly as before accounts, and only for Notes and GetFlashed: `app=blank` is 400 `Unknown app.` and `/internal/study/blank` and `/internal/subjects/blank` are 401. Sent together with an `X-Tidal-Grant` it is refused with 400, and once it is unset it is 401.

The page itself uses `/api/*`, which needs the sign-in cookie, apart from signing up (`POST /api/signup`), signing in (`POST /api/login`) and the public `GET /api/preview`.

## Project layout

| Path | Contents |
| --- | --- |
| `index.html` | Vite's starting file for the page (the built one is `dist/index.html`) |
| `src/` | The page: React and TypeScript, with its styles and tests |
| `public/` | Files copied into `dist/` as they are: the icon (`public/icon.svg`) |
| `dist/` | The built page, made by `npm run build` (git ignores it) |
| `vite.config.ts`, `tsconfig.json` | The build, the dev server's proxy and the page tests' settings, and the type checks |
| `server/server.mjs` | The server: the routes, the first start, the sync routes, and the page |
| `server/*.mjs` | Its parts: the settings, the database, accounts, passwords, sign-ins, the limits, Google sign-in, the sign-up notification, the front page's numbers and its made-up example, the island journey, each account's saved data and the study logic |
| `shared/islands.json` | The ten islands: their names, costs, unlock points and living features, the four-hour cap (for timer sessions saved before the timer checks) and the boosts. The server reads it at start-up (a missing or broken one stops it), and the page uses the same file |
| `test/` | The tests |
| `deploy/tidal.service` | systemd unit |
| `deploy/tidal-set-password` | Gives an account a new password (the way back when the admin forgets theirs) and restarts Tidal |
| `deploy/set-password.mjs` | What that script runs: it changes the password in `tidal.db` and signs the account out everywhere |
| `deploy/update-preview.sh` | Builds the page and updates the LAN preview (see "The LAN preview") |
| `deploy/export-tidal-json.mjs` | Writes the admin's data from `tidal.db` to `tidal.json`, for switching back to the single-password Tidal |
| `deploy/ai-key-down.mjs` | Takes `tidal.db` back from version 3 to version 2 (drops the saved AI keys, keeps all else), for going back to the Tidal before AI keys in Tidal (see "7. AI keys") |
| `deploy/accounts-down.mjs` | Takes `tidal.db` back from version 2 or 3 to version 1 (drops the sign-in tables of Notes, GetFlashed and Blank, and going back from version 3 drops the saved AI keys), for switching back to the Tidal before accounts in those apps |
| `.github/workflows/checks.yml` | The checks GitHub runs on every push |
