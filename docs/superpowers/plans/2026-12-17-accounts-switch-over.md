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
- Makes `TIDAL_NOTES_KEY` and `TIDAL_FLASHCARDS_KEY` with `openssl rand -hex 32` only if not already set; reads the admin's account id from `tidal.db` (`/opt/node24/bin/node`, read-only).
- Writes: Tidal `TIDAL_NOTES_URL=https://notes.amondsen.uk`, `TIDAL_FLASHCARDS_URL=https://flashcards.amondsen.uk`, both keys. Notes `TIDAL_PUBLIC_URL`, `TIDAL_APP_KEY`, `TIDAL_ADMIN_ACCOUNT_ID`. GetFlashed the same with its key. Notes and GetFlashed share no key: each app's key is between it and Tidal only (spec section 3: they never depend on each other). Notes' own AI key is not made here: he adds it after the switch (B11). Keeps `TIDAL_SYNC_KEY` and every other line. Each file keeps its owner and mode.
- Prints variable names and "set" or "already set", never a value. Running it twice changes nothing.
- A second mode, `--finish`, removes `TIDAL_SYNC_KEY` from all three and `NOTES_PASSWORD` from Notes' (step B7).
- Tested on CT 109 against copies of the three files made with placeholder values.

### A3. Notes' unit as a drop-in
`/etc/systemd/system/notes.service.d/accounts.conf`: `ExecStart=` then `ExecStart=/opt/node24/bin/node --expose-gc /opt/notes/server/server.mjs` (`--expose-gc` so Notes hands memory back straight after each AI summary, which it now makes itself), and `RestartPreventExitStatus=78`. A drop-in, so the way back is deleting one file and `daemon-reload`.

### A4. One runbook page for the way back
Fix GetFlashed's README way-back commands (full Node path, live data path, `systemctl stop`/`start`, `runuser -u getflashed`, `TIDAL_SYNC_KEY` back) and write the three apps' way back into this plan's section B9 with exact commands.

### A5. Full rehearsal on CT 109
A script that builds a stand-in for CT 105 under a temp folder from a fresh copy of live data (`preview/fetch-live.sh`), runs **today's live versions** (origin/main) on it, then performs Part B's steps with the real scripts (keys script against the temp env files, deploys as copies), checks every number in B10, makes edits as an approved second account and as `nathaniel`, then runs the way back for each app and checks: his data identical to before, his post-switch edits carried back, the old versions start and sign in with the old passwords. Output: a short pass/fail report. Run once, niced, single process at a time. Written as `deploy/rehearse-switch.sh` (with `deploy/rehearse-helper.mjs`) in the tidal checkout; its report is `.superpowers/sdd/rehearsal-report.md`. It stops the previews for the run and starts them again at the end, and takes the three way-back blocks from section B9 of this file, so a change to B9 is rehearsed by running it again.

### A6. Merge to main (needs his go-ahead, not live)
Merge `accounts` into `main` in tidal, notes, getflashed and study-bench and push, so deploys run from `main` without `--branch-ok`. Not live by itself; asked separately because it is a push to the main branch.

### A7. Keep his new app icons (needs his go-ahead, before the switch)
Another session made three local, unpushed "New app icon" commits: Tidal `8ed1513` (in `~/work/tidal-rebuild`, branch `rebuild`), Notes `6c612af` (`~/work/notes-src`, branch `study-upgrade`) and GetFlashed `329a4ec` (`~/work/getflashed`, branch `study-upgrade`). The switch copies the `accounts` branches' files over live, so an `accounts` branch without its icon commit would put the old icon back (and the plan's checks would not notice). On his word, before B0: bring each icon commit into that app's `accounts` branch (`git cherry-pick <commit>` in `~/work/accounts/<app>`, or merge `accounts` into the icon branch instead if he prefers; the commits touch only icon files, `index.html`, `Brand.tsx` and `app.css` in Tidal, so conflicts are unlikely), rebuild Tidal's and Notes' `dist`, and redo each app's `deploy.sh --dry-run` to see the icon files listed as changed. If anything other than icon files had to be merged by hand, rerun the A5 rehearsal. Nothing is pushed or deployed by this step.

## Part B: the switch on CT 105 (each step on his word)

Do it when no Tidal timer is running and he isn't mid-note. About 30 minutes. The live apps keep running until their own step.

- **B0. Backups.** PBS backup of CT 105 (wait for "OK"). Then copies: `/var/lib/tidal`, `/var/lib/getflashed/data.db` (sqlite backup), `/var/lib/notes` (tar, without `lost+found`) to `/root/backups/before-accounts-<stamp>/`.
- **B1. Keys.** The script is not on CT 105 yet (B2's deploy is what ships `deploy/` there), so feed it over ssh from CT 109, from the tidal checkout (`~/work/accounts/tidal`, or `~/work/tidal` once merged): `ssh websites 'bash -s' < deploy/accounts-keys.sh`. It never uses its own path (only `$0` in its usage message), reads nothing from stdin, and needs only bash, openssl, mktemp and `/opt/node24/bin/node`, all there (checked read-only; `bash -n -s` on CT 105 accepts the script). Check: names reported set; the three services still answer (nothing restarted yet). Step B7 is the same way with the flag: `ssh websites 'bash -s -- --finish' < deploy/accounts-keys.sh`.
- **B2. Tidal.** `deploy.sh tidal`, restart. Check: `/api/preview` 200; schema v2; old Notes and GetFlashed still sync (old key kept); his sign-in works; journal clean.
- **B3. Notes.** Stop `notes`. `deploy.sh notes` (removes `notes-set-password`), install the drop-in, `daemon-reload`, start. Check: log line "Copied the old notes into the admin's account: 45 records, 102 pictures"; `accounts/<his id>/` fingerprint equals the originals; front page shows the demo. Summaries are off until B11 (the Summary panel says "Summaries aren't set up on this server."); everything else works.
- **B4. GetFlashed.** `deploy.sh getflashed` (runs `npm ci` if the lock file changed; removes the two old files), restart. Check: log "Upgrading the database"; schema v10; his row linked; deck, card, review and exam counts as before.
- **B5. His sign-ins.** He opens Notes on each device and signs in with Tidal (his old page may ask for the old password once: press "Not now", the page updates itself). Then GetFlashed. Check: his notes all there without a re-download; GetFlashed decks there; Tidal timer reachable from both; folders and decks still match Tidal's subjects.
- **B6. Google (optional now).** "Continue with Google" from Notes and from GetFlashed, end to end.
- **B7. Finish.** `ssh websites 'bash -s -- --finish' < deploy/accounts-keys.sh` (from the tidal checkout, as in B1), then restart all three. Check: sync still works (now on grants only); journal clean.
- **B8. Tidy.** Stop and remove the preview units on CT 109; keep `/root/backups/before-accounts-*` for 30 days.
### B9. The way back (per app, any time)
Each app goes back on its own, as root on CT 105, and nothing here touches the other two apps' data. Each block below is complete in itself: paste the whole block, heredoc included (from the raw file, take off the two spaces the list indents it by, so that the closing `EOF` starts its line). It runs under `bash -euo pipefail`, and before it stops or changes anything it finds its backups and checks they are real folders with the right contents. If one is missing or empty it stops with an error and has touched nothing. If a step after the service was stopped fails (for example a line missing from an env backup), the service stays stopped: read the error, fix it, and run the remaining lines by hand, then start the service.

Which backups it picks: the env files come from the **oldest** `/root/backups/env-before-accounts-*` (`sort | sed -n 1p`), because that is the true state before B1 (a first run that stopped half way, or a later run, would have made a newer one). The code comes from the **newest** `/root/backups/pre-<app>-YYYYMMDD-HHMMSS`, which is that app's own deploy step (B2, B3, B4) unless a later deploy of the same app came after: it prints both names, so check them (`ls -d /root/backups/pre-<app>-[0-9]*` lists them all) before the block goes on. Each block also prints, for every env line it puts back, "NAME restored", "NAME already there" or "NAME NOT in <backup file>" (names only, never a value; a missing one stops the block).

- **Tidal:**
  ```bash
  bash -euo pipefail <<'EOF'
  ENVB=$(ls -d /root/backups/env-before-accounts-* | sort | sed -n 1p)
  CODE=$(ls -d /root/backups/pre-tidal-[0-9]* | sort | tail -1)
  need() { [ "$1" "$2" ] || { echo "Stopped, nothing changed: $2 is not there"; exit 1; }; }
  need -f "${ENVB:?}/tidal.env"; need -d "${CODE:?}/server"
  echo "env backup: ${ENVB:?}"; echo "code backup: ${CODE:?}"
  putback() { if grep -q "^$2=" "$1"; then echo "$2 already there"; elif grep "^$2=" "${ENVB:?}/$3" >> "$1"; then echo "$2 restored"; else echo "$2 NOT in ${ENVB:?}/$3"; return 1; fi; }
  systemctl stop tidal
  runuser -u tidal -- env TIDAL_DATA=/var/lib/tidal /opt/node24/bin/node /opt/tidal/deploy/accounts-down.mjs
  cp -a "${CODE:?}"/. /opt/tidal/
  putback /etc/tidal.env TIDAL_SYNC_KEY tidal.env
  systemctl start tidal; sleep 3; systemctl is-active tidal; journalctl -u tidal -n 15 --no-pager
  EOF
  ```
  Keeps every account, session and setting made since. It drops only the grants, one-time codes and the deleted-accounts list. Notes and GetFlashed then sync only through `TIDAL_SYNC_KEY`, so go back with them (or put it back for them) too.
- **Notes:**
  ```bash
  bash -euo pipefail <<'EOF'
  ENVB=$(ls -d /root/backups/env-before-accounts-* | sort | sed -n 1p)
  CODE=$(ls -d /root/backups/pre-notes-[0-9]* | sort | tail -1)
  ID=$(grep '^TIDAL_ADMIN_ACCOUNT_ID=' /etc/notes.env | cut -d= -f2 || true)
  need() { [ "$1" "$2" ] || { echo "Stopped, nothing changed: $2 is not there"; exit 1; }; }
  need -f "${ENVB:?}/notes.env"; need -d "${CODE:?}/dist"; need -d "${CODE:?}/server"; need -d "${CODE:?}/deploy"
  [[ "${ID:?}" =~ ^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$ ]] || { echo "Stopped, nothing changed: no admin id in /etc/notes.env"; exit 1; }
  need -d "/var/lib/notes/accounts/${ID:?}/records"
  echo "env backup: ${ENVB:?}"; echo "code backup: ${CODE:?}"; echo "admin folder found: accounts/${ID:0:8}..."
  putback() { if grep -q "^$2=" "$1"; then echo "$2 already there"; elif grep "^$2=" "${ENVB:?}/$3" >> "$1"; then echo "$2 restored"; else echo "$2 NOT in ${ENVB:?}/$3"; return 1; fi; }
  systemctl stop notes
  runuser -u notes -- sh -ec 'cd /var/lib/notes/accounts/"$1" && for x in records assets summaries index.jsonl meta.json; do if [ -e "$x" ]; then cp -a "$x" /var/lib/notes/; fi; done' sh "${ID:?}"
  rm -f /etc/systemd/system/notes.service.d/accounts.conf; rmdir /etc/systemd/system/notes.service.d 2>/dev/null || true; systemctl daemon-reload
  rm -rf /opt/notes/dist
  cp -a "${CODE:?}/dist" "${CODE:?}/server" "${CODE:?}/deploy" /opt/notes/
  putback /etc/notes.env NOTES_PASSWORD notes.env; putback /etc/notes.env TIDAL_SYNC_KEY notes.env
  systemctl start notes; sleep 3; systemctl is-active notes; journalctl -u notes -n 15 --no-pager
  EOF
  ```
  His edits since the switch are copied back over the originals first, so his devices carry on (same server id). `cp -a` merges and does not mirror: a note he deleted after the switch can reappear on the way back, because the old copy of its file is still in the originals. Other accounts' notes stay in `/var/lib/notes/accounts/` untouched and unseen by the old version. The copy has to come before the start, never after. The old Notes made its summaries through the old GetFlashed, so with Notes back and GetFlashed still on the new version its summaries stay off until GetFlashed goes back too; an `ANTHROPIC_API_KEY` line in `/etc/notes.env` (B11) is ignored by the old version and can stay.
- **GetFlashed:**
  ```bash
  bash -euo pipefail <<'EOF'
  ENVB=$(ls -d /root/backups/env-before-accounts-* | sort | sed -n 1p)
  CODE=$(ls -d /root/backups/pre-getflashed-[0-9]* | sort | tail -1)
  need() { [ "$1" "$2" ] || { echo "Stopped, nothing changed: $2 is not there"; exit 1; }; }
  need -f "${ENVB:?}/getflashed.env"; need -f "${CODE:?}/server.js"; need -d "${CODE:?}/lib"
  echo "env backup: ${ENVB:?}"; echo "code backup: ${CODE:?}"
  putback() { if grep -q "^$2=" "$1"; then echo "$2 already there"; elif grep "^$2=" "${ENVB:?}/$3" >> "$1"; then echo "$2 restored"; else echo "$2 NOT in ${ENVB:?}/$3"; return 1; fi; }
  systemctl stop getflashed
  runuser -u getflashed -- /opt/node24/bin/node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/getflashed/data.db');d.exec('DELETE FROM auth_sessions');d.close()"
  cd "${CODE:?}"
  cmp -s "${CODE:?}/package-lock.json" /opt/getflashed/package-lock.json && LOCK=same || LOCK=differs
  cp -a server.js lib public scripts package.json package-lock.json README.md .env.example /opt/getflashed/
  echo "package-lock.json: $LOCK"
  if [ "$LOCK" = differs ]; then (cd /opt/getflashed && PATH=/opt/node24/bin:$PATH npm ci --omit=dev); fi
  putback /opt/getflashed/.env TIDAL_SYNC_KEY getflashed.env
  systemctl start getflashed; sleep 3; systemctl is-active getflashed; journalctl -u getflashed -n 15 --no-pager
  EOF
  ```
  If B4's deploy ran `npm ci --omit=dev` (it does only when `package-lock.json` differs from live), the way back must run `cd /opt/getflashed && PATH=/opt/node24/bin:$PATH npm ci --omit=dev` before the start, with the restored lock file. The block does that itself: it compares the backup's lock file with the live one before restoring, prints `package-lock.json: same` or `differs`, and runs the `npm ci --omit=dev` before the start when it differs. Run it by hand only if that line is missing. That restore also puts back `lib/passwords.js` and `scripts/reset-password.js`. He signs in with the old password; his data is the same rows.
- **After any of them:** check the old app answers and he can use it, and that the other two still work. If Tidal went back but the apps did not, they sync through grants Tidal no longer knows, so go back or finish all three.
- **Going forward again after a way back:** redo that app's step (B2 to B4), but first clear its sessions and stored grants so that everyone signs in again through Tidal. Run these as root on CT 105, with the app stopped:
  ```bash
  # GetFlashed (service getflashed stopped)
  runuser -u getflashed -- /opt/node24/bin/node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/getflashed/data.db');d.exec('UPDATE users SET tidal_grant_enc = NULL; DELETE FROM auth_sessions');d.close()"
  # Notes (service notes stopped)
  runuser -u notes -- /opt/node24/bin/node -e "const fs=require('fs');const d='/var/lib/notes/';const a=JSON.parse(fs.readFileSync(d+'accounts.json','utf8'));for(const e of Object.values(a.accounts))e.grant=null;fs.writeFileSync(d+'accounts.json',JSON.stringify(a),{mode:0o600});fs.writeFileSync(d+'sessions.json',JSON.stringify({sessions:[]}),{mode:0o600})"
  ```
  Tidal needs nothing: it brings a version-1 file up to version 2 itself on its next start.
- **Whole-data fallback:** B0's copies in `/root/backups/before-accounts-<stamp>/` (`/var/lib/tidal`, `data.db`, `/var/lib/notes`) are the last resort: stop the app, restore from there as its owner, start it. Keep them 30 days (B8).

### B10. Numbers to check
Tidal: his total hours and session count unchanged. Notes: 45 records, 102 pictures, fingerprint equal. GetFlashed: 5 decks, 29 cards, review rows equal, 9 exams, AI key present. (Re-read the live figures at B0: they may have grown since 15 Dec.)

### B11. Notes' AI key (his step, any time after B3)
Notes makes summaries itself with its own Anthropic API key. He makes a key in the Anthropic console (a key for Notes alone, so it can be ended on its own), then pastes this one-shot block into a root shell on CT 105 (the Proxmox console, or `ssh -t websites`) and pastes the key when asked. The key is read without echo, so it is never on screen, in the shell history or in a command line; it goes into `/etc/notes.env` (replacing an older `ANTHROPIC_API_KEY` line, keeping every other line, the owner and the mode) after a backup of the file, and the block prints only `set` and restarts Notes:
```bash
bash -euo pipefail <<'EOF'
f=/etc/notes.env
[ -f "$f" ] || { echo "Stopped, nothing changed: $f is not there"; exit 1; }
IFS= read -rsp 'Anthropic API key for Notes (not shown): ' key < /dev/tty; echo
[[ "$key" =~ ^[A-Za-z0-9_-]{20,}$ ]] || { echo "Stopped, nothing changed: that does not look like an API key"; exit 1; }
install -d -m 700 /root/backups
cp -p "$f" "/root/backups/notes.env.before-ai-key-$(date +%Y%m%d-%H%M%S)"
tmp=$(mktemp "$f.new.XXXXXX")
trap 'rm -f "$tmp"' EXIT
chown --reference="$f" "$tmp"; chmod --reference="$f" "$tmp"
{ grep -v '^ANTHROPIC_API_KEY=' "$f" || true; printf 'ANTHROPIC_API_KEY=%s\n' "$key"; } > "$tmp"
mv -f "$tmp" "$f"; unset key
echo set
systemctl restart notes; sleep 3; systemctl is-active notes
EOF
```
Check: `journalctl -u notes -n 15 --no-pager` is clean and shows no key; in Notes, Summary on a note makes a summary. To take the key away again: delete the `ANTHROPIC_API_KEY=` line from `/etc/notes.env` and `systemctl restart notes` (summaries go off, nothing else changes), and end the key in the Anthropic console. A failure part way leaves `/etc/notes.env` as it was and no `notes.env.new.*` beside it (the trap removes the temp file). Each run's backup `/root/backups/notes.env.before-ai-key-<stamp>` holds the key it replaced, so after a rotation, once the new key works, delete the older backups (`ls /root/backups/notes.env.before-ai-key-*`).

## Hardware note
CT 105 has 512 MB. The new versions use about the same memory as the old ones, so no change is needed for the switch; the 30 to 90 MB per app headroom is thin, and 1 GB would give room for the previews or a second account's heavy use.
