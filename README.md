# Tidal

A study tracker. It times your study by subject, adds each day and week up against a daily goal, and grows an island for every week you study. It runs in any browser from a small Node server you run yourself, with no build step and no dependencies.

Tidal is one of three study apps. It holds the master list of subjects and of exams and coursework. Notes (the `notes` repo) and GetFlashed (the `getflashed` repo) keep their folders and decks in step with it, can run its timer, and read its daily goal and Studying? settings.

## What it does

- **Summary** is the home page: total time studied, your streak (days in a row you met the daily goal, counting back from today) and the weeks you have been active; this week's island with a dot for each day; the timer; the daily goal; the next exams and coursework; and each subject's time this week. *Weekly Review* opens a week's day-by-day breakdown.
- **Timer**: pick a subject, then start, pause or resume (Space does the same), and end. One subject runs at a time, and a session shorter than 10 seconds is not kept. Notes and GetFlashed can run the same timer, and say where a session was studied.
- **Add session** is for revision you did not time. Choose the subject, date, start time and length (a minute to 24 hours). It is refused if it overlaps time you have already recorded, if it would end in the future, or if a running timer covers that time (stop the timer first). A session added this way can be deleted from its day's list; a timed one cannot.
- **Daily goal**: 2 hours to begin with, anywhere from 15 minutes to 12 hours in Settings. A day counts as met once you reach it.
- **Stats**: all-time totals (time, days studied, best streak, longest session), a calendar where a day shows its sessions and lets you add one, time per subject, which weekdays you study most, and every week so far.
- **Archipelago**: every week you study grows an island, and the more days that week you meet your goal, the more it flourishes. Tap an island for that week's review.
- **Exams / Coursework**: a list of exams and coursework deadlines with a countdown. Each has a name, a date and time, an optional subject and notes, and (for exams) a place and a length. The Summary page shows the next five; past ones are hidden until you ask. GetFlashed shares this list, and a change on either side reaches the other.
- **Settings**: Daily Goal, Auto-Pause, Study Question, Appearance (light, dark or automatic), Subjects (add, rename, recolour or delete), Clear All Session Data, and Sign Out.
- **Auto-pause**: a session started in Notes or GetFlashed pauses once nothing has been typed, clicked or scrolled in Notes, GetFlashed or Tidal for 5 to 60 minutes (10 to begin with, or Off). The idle time is not counted, and the session carries on by itself at the next activity. A session you start in Tidal never pauses on its own, so you can study away from the screen.
- **The Studying? question**: with the timer off, steady work in Notes or GetFlashed makes a small card there offer to start it. Tidal keeps the settings (on or off, and after 1, 2, 3, 5 or 10 minutes; 2 to begin with). *Not now*, in any of them, stops all of them asking for 30 minutes.
- **Subjects stay in step**: each subject is a top-level folder in Notes and a top-level deck in GetFlashed. Add, rename or recolour one in any of the three and the others follow on their next sync. A subject deleted in Tidal is removed from the others too, though an app may keep a folder or deck that still has content.

One password protects everything. Every device signs in once, and changing the password signs all of them out.

## Run it on this computer

You need Node 18 or newer (`package.json` says so under `engines`). There is nothing to install.

```bash
TIDAL_PASSWORD="a test password" npm start
```

Then open http://127.0.0.1:8790. Data goes to `data/` in this folder, which git ignores. To try syncing with Notes or GetFlashed, also set `TIDAL_SYNC_KEY` (32 or more characters); without it, syncing is off.

## Tests

```bash
npm test
```

runs `test/*.test.mjs` with Node's own test runner. The tests start the real server on a free port with temporary data. GitHub runs the same on every push, from `.github/workflows/checks.yml`.

## Settings

The server reads these environment variables:

| Setting | Default | What it is |
| --- | --- | --- |
| `TIDAL_PASSWORD` | none | **Required.** The sign-in password, 8 or more characters. |
| `TIDAL_SYNC_KEY` | none | The key Notes and GetFlashed use to talk to Tidal, 32 or more characters. Without it syncing is off. |
| `TIDAL_PUBLIC_URL` | none | Tidal's public address, for the *Open Tidal* links in the other apps. |
| `FLASHCARDS_PUBLIC_URL` | none | GetFlashed's public address, so Notes can link a subject to its deck. |
| `TIDAL_DATA` | `data/` here | Where data is kept. |
| `PORT` | `8790` | The port to listen on. |
| `HOST` | `127.0.0.1` | The address to listen on. |

## Set it up on a server

These steps make Tidal a systemd service in the `websites` container, as root there. They assume the container already has a Cloudflare Tunnel (see `deploy/adding-a-site.md` in the `notes` repo). The files come from a checkout of this repo on the machine you build on; `websites` below is an SSH alias for the container.

### 1. Node 24 in `/opt/node24`

Tidal runs on Node 18 or newer, but the unit (`deploy/tidal.service`) starts `/opt/node24/bin/node`, so put Node 24 there. These commands install 24.22.0, the version running now; for another 24.x change the version in each name.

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

Copy `index.html`, `icon.svg`, `server/`, `deploy/` and `package.json` into `/opt/tidal`. There is no build step. From the checkout:

```bash
tar -czf - index.html icon.svg server deploy package.json | ssh websites 'mkdir -p /opt/tidal && tar -xzf - -C /opt/tidal --no-same-owner'
```

### 3. The settings file

`/etc/tidal.env` holds the settings that are not in the unit. Make it readable by root only, with a fresh sync key:

```bash
install -m 600 /dev/null /etc/tidal.env && printf 'TIDAL_SYNC_KEY=%s\n' "$(openssl rand -hex 24)" >> /etc/tidal.env
```

Then, if you want the *Open Tidal* links and the Flashcards row in Notes, add Tidal's and GetFlashed's public addresses with an editor, one per line:

```
TIDAL_PUBLIC_URL=https://<Tidal's public address>
FLASHCARDS_PUBLIC_URL=https://<GetFlashed's public address>
```

The password goes in next, by the script.

### 4. The unit and the password script

```bash
cp /opt/tidal/deploy/tidal.service /etc/systemd/system/ && systemctl daemon-reload
```

```bash
install -m 755 /opt/tidal/deploy/tidal-set-password /usr/local/bin/
```

```bash
tidal-set-password
```

The script asks for the password twice (without showing it), keeps the other lines of `/etc/tidal.env`, starts Tidal and makes it start on boot. It can be run again whenever you want a new password: that restarts Tidal and signs every device out. `systemctl status tidal` should then show it running, and `journalctl -u tidal` should say `Tidal is running on http://127.0.0.1:8790`.

### 5. The tunnel

Add a public hostname to the `websites` tunnel with the service `http://localhost:8790`. The unit makes Tidal listen on `127.0.0.1` only, so only the container itself can reach it, and the tunnel provides `https`.

### 6. Link Notes and GetFlashed

Give both the same key, and Tidal's address as they reach it: `TIDAL_URL=http://127.0.0.1:8790` and `TIDAL_SYNC_KEY` in `/etc/notes.env` (see the Notes README, "Linking Tidal and GetFlashed"), and the same two in GetFlashed's `.env`. To read the key, run `grep TIDAL_SYNC_KEY /etc/tidal.env` on the container, and restart each app after changing its settings. Tidal works alone without any of this: with no key, `/internal/*` answers 503 and the log says syncing is off.

### Looking after it

- **Back up** `/var/lib/tidal`. `tidal.json` is everything you have recorded (subjects, sessions, exams, settings and the timer); `auth.json` is the sign-in state, and without it every device simply signs in again.
- **Update**: on the home server, `./deploy.sh tidal` in the private `study-bench` repo backs up `/opt/tidal`, copies `index.html`, `icon.svg`, `server`, `deploy` and `package.json` across, checks the server file, and prints the restart and rollback commands. It never restarts Tidal, so finish with `systemctl restart tidal`. `./deploy.sh tidal --dry-run` lists what it would copy and changes nothing. The page is read from disk on every request, so a new `index.html` is live as soon as it is copied, before the restart. Neither a hand copy nor `deploy.sh` installs the unit or `tidal-set-password` for you: if either changed, repeat its install line from step 4 (and run `systemctl daemon-reload` after the unit).
- **Logs**: `journalctl -u tidal`.

## How the other apps talk to Tidal

Notes and GetFlashed call `/internal/*` with `Authorization: Bearer <TIDAL_SYNC_KEY>`. Without a key set on the server these answer 503, and with the wrong key, 401.

| Route | What it does |
| --- | --- |
| `GET /internal/timer?app=notes` or `app=flashcards` | The timer, the daily goal in seconds, the Studying? settings, the subjects with that app's own ids, the last 40 sessions, and Tidal's public address. |
| `POST /internal/timer` | `{ app, action }` where action is `start` (with `itemId`, the app's own folder or deck, and an optional `detail`), `pause`, `resume`, `stop`, `activity` or `snooze`. Starting a different subject ends the running session first. |
| `POST /internal/reconcile/notes` and `/internal/reconcile/flashcards` | Bring the app's folders or decks in step with the subjects. The reply lists what the app must create, update and remove. |
| `POST /internal/exams/flashcards` | Brings GetFlashed's exams and coursework in step with Tidal's list, newest change winning. Deleted entries are remembered for 90 days so a sync cannot bring them back. |

The page itself uses `/api/*`, which needs the sign-in cookie.

## Project layout

| Path | Contents |
| --- | --- |
| `index.html` | The whole app: page, styles and script in one file |
| `icon.svg` | The icon |
| `server/server.mjs` | The server: sign-in, the API, the sync routes, and the page |
| `test/` | The tests |
| `deploy/tidal.service` | systemd unit |
| `deploy/tidal-set-password` | Sets or changes the sign-in password and restarts Tidal |
| `.github/workflows/checks.yml` | The checks GitHub runs on every push |
