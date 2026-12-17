# Accounts switch-over: plan and runbook

Date: 2026-12-17. Spec: `docs/superpowers/specs/2026-12-15-study-accounts-design.md` (sections 9 and 10). Branches: `accounts` in tidal (8ccfe87), notes (4b70ad6), getflashed (97e1b9e), pushed to GitHub.

Two parts. **Part A** is preparation on CT 109 only: nothing on CT 105 changes. **Part B** is the switch itself on CT 105: every step waits for Nathaniel's go-ahead, in order, and each has a check and a way back.

## Facts this rests on (checked 15 to 17 Dec)

- CT 105: Tidal `/opt/tidal`, `/var/lib/tidal/tidal.db`, env `/etc/tidal.env`, Node 24. Notes `/opt/notes`, `/var/lib/notes` (own 4.9 GB disk), env `/etc/notes.env`, unit runs **`/usr/bin/node` v20**. GetFlashed `/opt/getflashed`, `/var/lib/getflashed/data.db`, env `/opt/getflashed/.env`, Node 24. 512 MB of memory, about 320 MB used by Node apps.
- Live data on 15 Dec: Tidal schema v1 with his account `nathaniel`; Notes 45 records, 102 pictures, no summaries; GetFlashed schema v9, one user `nathaniel`, 5 decks, 29 cards, 9 exams.
- The new Notes needs Node 22 or later, so its unit must move to `/opt/node24/bin/node`.
- `bench/deploy.sh` copies listed files and deletes nothing else (except swapping `dist/`). Files the new versions dropped stay on CT 105 unless removed: Notes `deploy/notes-set-password`; GetFlashed `lib/passwords.js`, `scripts/reset-password.js`. Notes' new `server/testing/` must not ship.
- Google sign-in needs no change: its redirect stays `https://tidal.amondsen.uk/auth/google/callback`. Notes and GetFlashed send people to Tidal for it.

## Part A: preparation on CT 109 (no live change)

### A1. deploy.sh for the new versions (study-bench, branch `accounts`)
- Notes: syntax check with `/opt/node24/bin/node`; leave `server/testing/` out of the copy.
- Each app: after the backup and copy, remove the files listed above for that app (a fixed list in the script, printed before it acts, kept in the backup).
- `--dry-run` against CT 105 shows exactly what would be copied and removed (read-only, allowed without a go-ahead, as before).

### A2. The key script (`tidal/deploy/accounts-keys.sh`, run on CT 105 as root)
- Backs up `/etc/tidal.env`, `/etc/notes.env`, `/opt/getflashed/.env` to `/root/backups/env-before-accounts-<stamp>/` (mode 600).
- Makes `TIDAL_NOTES_KEY`, `TIDAL_FLASHCARDS_KEY` and `SUMMARY_KEY` with `openssl rand -hex 32` only if not already set; reads the admin's account id from `tidal.db` (`/opt/node24/bin/node`, read-only).
- Writes: Tidal `TIDAL_NOTES_URL=https://notes.amondsen.uk`, `TIDAL_FLASHCARDS_URL=https://flashcards.amondsen.uk`, both keys. Notes `TIDAL_PUBLIC_URL`, `TIDAL_APP_KEY`, `TIDAL_ADMIN_ACCOUNT_ID`, `SUMMARY_KEY`. GetFlashed the same with its key. Keeps `TIDAL_SYNC_KEY` and every other line. Each file keeps its owner and mode.
- Prints variable names and "set" or "already set", never a value. Running it twice changes nothing.
- A second mode, `--finish`, removes `TIDAL_SYNC_KEY` from all three and `NOTES_PASSWORD` from Notes' (step B7).
- Tested on CT 109 against copies of the three files made with placeholder values.

### A3. Notes' unit as a drop-in
`/etc/systemd/system/notes.service.d/accounts.conf`: `ExecStart=` then `ExecStart=/opt/node24/bin/node /opt/notes/server/server.mjs`, and `RestartPreventExitStatus=78`. A drop-in, so the way back is deleting one file and `daemon-reload`.

### A4. One runbook page for the way back
Fix GetFlashed's README way-back commands (full Node path, live data path, `systemctl stop`/`start`, `runuser -u getflashed`, `TIDAL_SYNC_KEY` back) and write the three apps' way back into this plan's section B9 with exact commands.

### A5. Full rehearsal on CT 109
A script that builds a stand-in for CT 105 under a temp folder from a fresh copy of live data (`preview/fetch-live.sh`), runs **today's live versions** (origin/main) on it, then performs Part B's steps with the real scripts (keys script against the temp env files, deploys as copies), checks every number in B10, makes edits as an approved second account and as `nathaniel`, then runs the way back for each app and checks: his data identical to before, his post-switch edits carried back, the old versions start and sign in with the old passwords. Output: a short pass/fail report. Run once, niced, single process at a time.

### A6. Merge to main (needs his go-ahead, not live)
Merge `accounts` into `main` in tidal, notes, getflashed and study-bench and push, so deploys run from `main` without `--branch-ok`. Not live by itself; asked separately because it is a push to the main branch.

## Part B: the switch on CT 105 (each step on his word)

Do it when no Tidal timer is running and he isn't mid-note. About 30 minutes. The live apps keep running until their own step.

- **B0. Backups.** PBS backup of CT 105 (wait for "OK"). Then copies: `/var/lib/tidal`, `/var/lib/getflashed/data.db` (sqlite backup), `/var/lib/notes` (tar, without `lost+found`) to `/root/backups/before-accounts-<stamp>/`.
- **B1. Keys.** Run `accounts-keys.sh`. Check: names reported set; the three services still answer (nothing restarted yet).
- **B2. Tidal.** `deploy.sh tidal`, restart. Check: `/api/preview` 200; schema v2; old Notes and GetFlashed still sync (old key kept); his sign-in works; journal clean.
- **B3. Notes.** Stop `notes`. `deploy.sh notes` (removes `notes-set-password`), install the drop-in, `daemon-reload`, start. Check: log line "Copied the old notes into the admin's account: 45 records, 102 pictures"; `accounts/<his id>/` fingerprint equals the originals; front page shows the demo.
- **B4. GetFlashed.** `deploy.sh getflashed` (runs `npm ci` if the lock file changed; removes the two old files), restart. Check: log "Upgrading the database"; schema v10; his row linked; deck, card, review and exam counts as before.
- **B5. His sign-ins.** He opens Notes on each device and signs in with Tidal (his old page may ask for the old password once: press "Not now", the page updates itself). Then GetFlashed. Check: his notes all there without a re-download; GetFlashed decks there; Tidal timer reachable from both; folders and decks still match Tidal's subjects.
- **B6. Google (optional now).** "Continue with Google" from Notes and from GetFlashed, end to end.
- **B7. Finish.** `accounts-keys.sh --finish`, restart all three. Check: sync still works (now on grants only); journal clean.
- **B8. Tidy.** Stop and remove the preview units on CT 109; keep `/root/backups/before-accounts-*` for 30 days.

### B9. The way back (per app, any time)
- **Tidal:** stop; `runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/accounts-down.mjs`; restore the old code from the deploy backup; put `TIDAL_SYNC_KEY` back if B7 ran; start. Keeps every session and setting made since.
- **Notes:** stop; copy `accounts/<his id>/{records,assets,summaries,index.jsonl,meta.json}` back over the originals; remove the drop-in, `daemon-reload`; restore the old code from the deploy backup and `NOTES_PASSWORD`/`TIDAL_SYNC_KEY` from the env backup; start. His devices keep working (same server id); other accounts' notes stay in `accounts/` untouched.
- **GetFlashed:** stop; `runuser -u getflashed -- /opt/node24/bin/node -e` to `DELETE FROM auth_sessions` on `/var/lib/getflashed/data.db`; restore the old code from the deploy backup and the env backup; start. Signs in with the old password; his data is the same rows.
- **Going forward again after a way back:** clear the apps' sessions and stored grants (GetFlashed `tidal_grant_enc` and `auth_sessions`; Notes `sessions.json` and the grants in `accounts.json`), then redo that app's step.

### B10. Numbers to check
Tidal: his total hours and session count unchanged. Notes: 45 records, 102 pictures, fingerprint equal. GetFlashed: 5 decks, 29 cards, review rows equal, 9 exams, AI key present. (Re-read the live figures at B0: they may have grown since 15 Dec.)

## Hardware note
CT 105 has 512 MB. The new versions use about the same memory as the old ones, so no change is needed for the switch; the 30 to 90 MB per app headroom is thin, and 1 GB would give room for the previews or a second account's heavy use.
