#!/usr/bin/env bash
# HISTORICAL: this was the one-off rehearsal of the accounts switch-over, and it has been done. It is not kept in step with later
# changes: Tidal's schema is now 3 (the B2 check below expects 2), and Notes no longer has ANTHROPIC_API_KEY or its own summary
# settings (the B5 summary checks describe the old behaviour). Run it again only after updating those checks.
#
# Step A5 of docs/superpowers/plans/2026-12-17-accounts-switch-over.md: a full rehearsal, on CT 109, of the switch (Part B) and the
# way back (B9) on copies. Run it on CT 109 as the normal user, from anywhere:
#
#   deploy/rehearse-switch.sh
#
# What it does, in order (the report goes to .superpowers/sdd/rehearsal-report.md in the tidal checkout):
#   0. stops the three accounts previews (and starts them again at the end, whatever happens), builds Tidal's and Notes' dist once each
#   1. a stand-in for CT 105 under rehearsal/root: today's live code (a read-only copy over ssh), fresh live data copies, env files with
#      the live variable names and random placeholder values (nothing secret is read or printed), systemctl/runuser/journalctl stubs
#   2. the old versions up as live runs them; baseline numbers; sync with old Tidal through the shared key
#   3. Part B: accounts-keys.sh fed to `bash -s`, the three deploys (the same items and removals as study-bench's deploy.sh), restarts in
#      B2-B4 order with the plan's checks
#   4. B5: sign-ins through Tidal, edits after the switch, a second account approved and signed in
#   5. B7: accounts-keys.sh --finish, restart, a sync round
#   6. B9: the plan's three way-back blocks (taken from the plan file itself, paths rewritten to the stand-in), then the old code is
#      checked against the baseline
# Nothing on CT 105 changes: it is only read (ssh websites: tar of the code, the variable NAMES of the env files, and
# preview/fetch-live.sh's read-only copy of the data). At most three servers run at once, niced, on 127.0.0.1:8881-8883. Passwords
# and keys here are placeholders made for the rehearsal and set on the copies only. The data copies are deleted at the end.
#
# Debug switches: REHEARSAL_KEEP=1 keeps the stand-in and copies; REHEARSAL_NO_PREVIEWS=1 leaves the previews alone;
# REHEARSAL_REUSE_BUILD=1 reuses dist if it was built from the same head (the real run builds fresh).
set -u
umask 077

ACC="$HOME/work/accounts"
TIDAL_WT="$ACC/tidal"; NOTES_WT="$ACC/notes"; GF_WT="$ACC/getflashed"; BENCH="$ACC/bench"
PREVIEW="$ACC/preview"
R="$ACC/rehearsal"; ROOT="$R/root"; W="$R/work"; LOGS="$R/logs"; RUN="$R/run"; STUBS="$R/stubs"
NODE="$HOME/tools/node/bin/node"
HELPER="$TIDAL_WT/deploy/rehearse-helper.mjs"
KEYS="$TIDAL_WT/deploy/accounts-keys.sh"
PLAN="$TIDAL_WT/docs/superpowers/plans/2026-12-17-accounts-switch-over.md"
REPORT="$TIDAL_WT/.superpowers/sdd/rehearsal-report.md"
T_PORT=8881; N_PORT=8882; G_PORT=8883
T="http://127.0.0.1:$T_PORT"; N="http://127.0.0.1:$N_PORT"; G="http://127.0.0.1:$G_PORT"
export PATH="$HOME/tools/node/bin:$PATH"

mkdir -p -m 700 "$R" "$W" "$LOGS" "$RUN" "$STUBS/bin" "$W/jars"
RES="$W/results.tsv"; : > "$RES"
FAILS=0; STARTED=$(date +%s); NOTES_ON_REPORT="$W/notes.txt"; : > "$NOTES_ON_REPORT"

say() { printf '\n==== %s\n' "$*"; }
MINAVAIL=999999999; MAXLOAD=0
rec() { # rec <phase> <check> PASS|FAIL <detail>
  local av ld
  av=$(awk '/MemAvailable/ {print $2}' /proc/meminfo); [ "$av" -lt "$MINAVAIL" ] && MINAVAIL=$av
  ld=$(cut -d' ' -f1 /proc/loadavg); awk -v a="$ld" -v b="$MAXLOAD" 'BEGIN{exit !(a>b)}' && MAXLOAD=$ld
  printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" >> "$RES"
  printf '[%s] %s: %s -- %s\n' "$3" "$1" "$2" "$4"
  [ "$3" = FAIL ] && FAILS=$((FAILS + 1))
  return 0
}
note() { printf '%s\n' "$*" >> "$NOTES_ON_REPORT"; }
eq() { # eq <phase> <check> <expected> <actual>: records, and fails the phase when they differ
  if [ "$3" = "$4" ]; then rec "$1" "$2" PASS "$4"; return 0; fi
  rec "$1" "$2" FAIL "expected $3, got $4"; return 1
}
yes() { # yes <phase> <check> <detail> <command...>: PASS when the command succeeds
  local ph="$1" ck="$2" detail="$3"; shift 3
  if "$@" >/dev/null 2>&1; then rec "$ph" "$ck" PASS "$detail"; return 0; fi
  rec "$ph" "$ck" FAIL "$detail"; return 1
}
H() { "$NODE" --disable-warning=ExperimentalWarning "$HELPER" "$@"; }
jv() { jq -r "$1" 2>/dev/null; }          # jv <filter> < json
wait_load() { # wait while the one-minute load is above 3 (up to 10 minutes)
  local i=0 l
  while :; do
    l=$(cut -d' ' -f1 /proc/loadavg); awk -v l="$l" 'BEGIN{exit !(l>3)}' || return 0
    i=$((i + 1)); [ $i -gt 40 ] && { echo "load still $l after 10 minutes; going on"; return 0; }
    echo "load $l, waiting"; sleep 15
  done
}
envval() { grep "^$2=" "$1" | tail -1 | cut -d= -f2-; }   # used only for ids and URLs, never for secrets
envnames() { grep -o '^[A-Z_0-9]*' "$1" | sort | tr '\n' ' '; }

# ---------------------------------------------------------------- stand-in services (stubs for systemctl, runuser, journalctl)
mkdir -p "$STUBS/units" "$RUN"
cat > "$STUBS/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
# Stand-in for systemctl: runs the three apps as niced background processes from $STUBS/units/<name>.def.
set -u
STUBS="${REHEARSE_STUBS:?}"; RUN="${REHEARSE_RUN:?}"
quiet=0; args=()
for a in "$@"; do case "$a" in --quiet|-q|--no-pager) quiet=1 ;; *) args+=("$a") ;; esac; done
verb="${args[0]:-}"; svc="${args[1]:-}"
alive() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }
stop_svc() {
  alive "$1" || { rm -f "$RUN/$1.pid"; return 0; }
  local pid; pid=$(cat "$RUN/$1.pid"); kill "$pid" 2>/dev/null
  for _ in $(seq 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
  rm -f "$RUN/$1.pid"
}
start_svc() {
  [ -f "$STUBS/units/$1.def" ] || { echo "Unit $1.service not found." >&2; return 5; }
  alive "$1" && return 0
  # shellcheck disable=SC1090
  . "$STUBS/units/$1.def"
  (
    cd "$SVC_CWD" || exit 1
    if [ -n "${SVC_ENVFILE:-}" ]; then set -a; . "$SVC_ENVFILE"; set +a; fi
    export "${SVC_ENV[@]}"
    exec nice -n 10 "${SVC_CMD[@]}" >> "$RUN/$1.log" 2>&1 < /dev/null
  ) &
  echo $! > "$RUN/$1.pid"
  disown
}
case "$verb" in
  stop) stop_svc "$svc" ;;
  start) start_svc "$svc" ;;
  restart) stop_svc "$svc"; start_svc "$svc" ;;
  daemon-reload) ;;
  is-active) if alive "$svc"; then [ $quiet = 1 ] || echo active; exit 0; else [ $quiet = 1 ] || echo inactive; exit 3; fi ;;
  status) alive "$svc" && echo "active (pid $(cat "$RUN/$svc.pid"))" || echo inactive ;;
  *) echo "systemctl stub: $verb is not handled" >&2; exit 1 ;;
esac
STUB
cat > "$STUBS/bin/runuser" <<'STUB'
#!/usr/bin/env bash
# Stand-in for `runuser -u USER -- command...`: runs the command as the current user.
[ "${1:-}" = -u ] || { echo "runuser stub: only -u is handled" >&2; exit 1; }
shift 2; [ "${1:-}" = -- ] && shift
exec "$@"
STUB
cat > "$STUBS/bin/journalctl" <<'STUB'
#!/usr/bin/env bash
# Stand-in for `journalctl -u NAME -n N --no-pager`: the last N lines of the app's log.
svc=""; n=15
while [ $# -gt 0 ]; do case "$1" in -u) svc="$2"; shift ;; -n) n="$2"; shift ;; esac; shift; done
tail -n "$n" "${REHEARSE_RUN:?}/$svc.log" 2>/dev/null
STUB
chmod +x "$STUBS/bin/"*
export REHEARSE_STUBS="$STUBS" REHEARSE_RUN="$RUN"
SVC() { PATH="$STUBS/bin:$PATH" systemctl "$@"; }

write_units() {
  cat > "$STUBS/units/tidal.def" <<E
SVC_CWD="$ROOT/opt/tidal"; SVC_ENVFILE="$ROOT/etc/tidal.env"
SVC_ENV=(TIDAL_DATA="$ROOT/var/lib/tidal" PORT=$T_PORT HOST=127.0.0.1)
SVC_CMD=("$NODE" "$ROOT/opt/tidal/server/server.mjs")
E
  cat > "$STUBS/units/notes.def" <<E
SVC_CWD="$ROOT/opt/notes"; SVC_ENVFILE="$ROOT/etc/notes.env"
# Never an AI key in the rehearsal, and never the real API: Notes' summaries stay off, as they are until he adds his key.
SVC_ENV=(NOTES_DATA="$ROOT/var/lib/notes" PORT=$N_PORT HOST=127.0.0.1 ANTHROPIC_API_KEY= ANTHROPIC_API_URL=http://127.0.0.1:9)
SVC_CMD=("$NODE" "$ROOT/opt/notes/server/server.mjs")
E
  cat > "$STUBS/units/getflashed.def" <<E
SVC_CWD="$ROOT/opt/getflashed"; SVC_ENVFILE=""
SVC_ENV=(NODE_ENV=production)
SVC_CMD=("$NODE" --expose-gc "$ROOT/opt/getflashed/server.js")
E
}
ready() { # ready <tidal|notes|getflashed>: waits for the app to answer
  local url
  case "$1" in tidal) url="$T/api/preview" ;; notes) url="$N/api/status" ;; getflashed) url="$G/api/health" ;; esac
  for _ in $(seq 60); do curl -sf -m 3 "$url" >/dev/null 2>&1 && return 0; sleep 1; done
  return 1
}
up() { SVC start "$1"; ready "$1"; }
mark() { stat -c %s "$RUN/$1.log" 2>/dev/null || echo 0; }
since() { tail -c +$(( $2 + 1 )) "$RUN/$1.log" 2>/dev/null; }
BENIGN='ExperimentalWarning|--trace-warnings|^$'
trouble() { since "$1" "$2" | grep -iE 'error|fail|exception|unhandled|could not|cannot|refus|reject' | grep -vE "$BENIGN" | head -5 | tr '\n' '|'; }
stop_all() { for s in getflashed notes tidal; do SVC stop "$s" 2>/dev/null; done; }

# ---------------------------------------------------------------- cleanup (previews back, data copies gone), whatever happens
PREVIEWS_WERE_STOPPED=0
cleanup() {
  local rc=$?
  trap - EXIT
  say "Cleanup"
  stop_all
  if [ "${REHEARSAL_KEEP:-0}" != 1 ]; then
    rm -rf "$ROOT" "$R/live" "$W/jars" "$W/modes" "$R/explore" "$R/fetch-live.sh" "$RUN"
    find "$W" -maxdepth 1 -type f ! -name results.tsv ! -name notes.txt ! -name heads.txt ! -name previews.txt ! -name 'built-*' -delete
    echo "Data copies, stand-in and cookie jars deleted."
  fi
  if [ "${REHEARSAL_NO_PREVIEWS:-0}" != 1 ] && [ "$PREVIEWS_WERE_STOPPED" = 1 ]; then
    export XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
    "$PREVIEW/start.sh" > "$LOGS/preview-start.txt" 2>&1
    if grep -q 'acct-tidal active' "$LOGS/preview-start.txt" && grep -q 'acct-notes active' "$LOGS/preview-start.txt" && grep -q 'acct-flash active' "$LOGS/preview-start.txt"; then
      echo "Previews are running again."; echo "previews: running again" > "$W/previews.txt"
    else
      echo "Previews did NOT all start; see $LOGS/preview-start.txt"; echo "previews: NOT all running (see logs/preview-start.txt)" > "$W/previews.txt"
    fi
  fi
  finish_report
  exit $rc
}
trap cleanup EXIT

# ---------------------------------------------------------------- the report
finish_report() {
  local ended; ended=$(date +%s)
  {
    echo "# Switch-over rehearsal report (step A5)"
    echo
    echo "Date: $(date -u +%F), run on CT 109 from \`deploy/rehearse-switch.sh\` (took $(( (ended - STARTED) / 60 )) min). Nothing on CT 105 was changed (read-only ssh: code tar, env variable NAMES, preview/fetch-live.sh)."
    echo "Result: $(grep -c $'\tPASS\t' "$RES") checks passed, $(grep -c $'\tFAIL\t' "$RES") failed."
    echo
    [ -f "$W/heads.txt" ] && { echo "Versions rehearsed:"; echo; sed 's/^/- /' "$W/heads.txt"; echo; }
    echo "| Phase | Check | Result | Numbers / detail |"
    echo "|---|---|---|---|"
    awk -F'\t' '{ gsub(/\|/, "/", $4); printf "| %s | %s | %s | %s |\n", $1, $2, $3, $4 }' "$RES"
    echo
    if grep -q $'\tFAIL\t' "$RES"; then
      echo "## Failures"; echo
      awk -F'\t' '$3=="FAIL" { printf "- %s: %s: %s\n", $1, $2, $4 }' "$RES"
      echo
    fi
    echo "## Notes"; echo
    echo "- Lowest available memory seen at a check: $((MINAVAIL / 1024)) MB of 8192; highest one-minute load at a check: $MAXLOAD. At most three app servers ran at once, niced, on 127.0.0.1:8881-8883; the previews were stopped for the run."
    sed 's/^/- /' "$NOTES_ON_REPORT"
    [ -f "$W/previews.txt" ] && { echo; echo "Previews: $(cut -d: -f2- "$W/previews.txt" | sed 's/^ //')."; }
  } > "$REPORT"
  echo "Report: $REPORT"
}

# ---------------------------------------------------------------- phase 0: previews, builds, copies
phase_prepare() {
  local P=prepare
  stop_all; rm -rf "$RUN"; mkdir -p "$RUN"
  say "Stopping the previews"
  export XDG_RUNTIME_DIR=/run/user/$(id -u) DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus
  if [ "${REHEARSAL_NO_PREVIEWS:-0}" != 1 ]; then "$PREVIEW/stop.sh"; PREVIEWS_WERE_STOPPED=1; fi
  for p in $T_PORT $N_PORT $G_PORT; do ss -ltn | grep -q ":$p " && { rec $P "port $p free" FAIL "something is listening"; return 1; }; done

  say "Heads"
  : > "$W/heads.txt"
  local app wt
  for app in tidal notes getflashed; do
    case $app in tidal) wt=$TIDAL_WT ;; notes) wt=$NOTES_WT ;; getflashed) wt=$GF_WT ;; esac
    echo "$app \`$(git -C "$wt" log -1 --format='%h %s' | cut -c1-90)\` on $(git -C "$wt" branch --show-current)" >> "$W/heads.txt"
  done
  echo "study-bench \`$(git -C "$BENCH" log -1 --format='%h')\` (deploy.sh lists mirrored by this script)" >> "$W/heads.txt"
  [ "$(git -C "$NOTES_WT" status --porcelain | wc -l)" = 0 ] && [ "$(git -C "$GF_WT" status --porcelain | wc -l)" = 0 ] \
    && rec $P "notes and getflashed trees clean" PASS "dist built from the commit shown" || rec $P "notes and getflashed trees clean" FAIL "uncommitted changes"

  # The deploy lists here must be the ones deploy.sh has.
  local d="$BENCH/deploy.sh"
  if grep -q 'ITEMS=(dist shared server deploy package.json)' "$d" && grep -q 'ITEMS=(server.js lib public scripts package.json package-lock.json README.md .env.example)' "$d" \
     && grep -q 'ITEMS=(dist server deploy)' "$d" && grep -q 'REMOVE=(lib/passwords.js scripts/reset-password.js)' "$d" && grep -q 'REMOVE=(deploy/notes-set-password)' "$d" && grep -q 'EXCLUDES=(server/testing)' "$d"; then
    rec $P "item and removal lists equal bench/deploy.sh" PASS "tidal: dist shared server deploy package.json; notes: dist server deploy (no server/testing); getflashed: 8 items"
  else rec $P "item and removal lists equal bench/deploy.sh" FAIL "deploy.sh has changed; update the lists in this script"; return 1; fi

  say "Builds (once each, niced)"
  local b head
  for app in tidal notes; do
    case $app in tidal) wt=$TIDAL_WT ;; notes) wt=$NOTES_WT ;; esac
    head=$(git -C "$wt" rev-parse HEAD)
    if [ "${REHEARSAL_REUSE_BUILD:-0}" = 1 ] && [ -f "$W/built-$app" ] && [ "$(cat "$W/built-$app")" = "$head" ] && [ -f "$wt/dist/index.html" ]; then
      echo "$app: reusing the dist built from $head"; continue
    fi
    wait_load
    ( cd "$wt" && nice -n 19 npm run build ) > "$LOGS/build-$app.txt" 2>&1 || { rec $P "$app build" FAIL "see logs/build-$app.txt"; return 1; }
    [ -f "$wt/dist/index.html" ] && echo "$head" > "$W/built-$app" || { rec $P "$app build" FAIL "no dist/index.html"; return 1; }
    rec $P "$app dist is a fresh build of the head" PASS "$(git -C "$wt" rev-parse --short HEAD), $(find "$wt/dist" -type f | wc -l) files"
  done

  say "Live data copies (read-only on CT 105)"
  rm -rf "$R/live"
  cp "$PREVIEW/fetch-live.sh" "$R/fetch-live.sh"
  bash "$R/fetch-live.sh" > "$LOGS/fetch-live.txt" 2>&1 || { rec $P "fresh live data copy" FAIL "fetch-live.sh failed, see logs/fetch-live.txt"; return 1; }
  rec $P "fresh live data copy" PASS "$(tail -1 "$LOGS/fetch-live.txt")"
  return 0
}

# ---------------------------------------------------------------- phase 1: the stand-in for CT 105
phase_standin() {
  local P=standin
  say "Stand-in under $ROOT"
  rm -rf "$ROOT" "$R/explore"; mkdir -p -m 700 "$ROOT" "$ROOT/opt" "$ROOT/etc" "$ROOT/root/backups" "$ROOT/var/lib"
  # The live code, read-only over ssh. Env files, node_modules and .env are never copied.
  ssh -o BatchMode=yes websites 'tar -C /opt -cf - --exclude=node_modules --exclude=.env --exclude="*.env" tidal notes getflashed' | tar -C "$ROOT/opt" -xf - \
    || { rec $P "live code copied" FAIL "ssh tar failed"; return 1; }
  if find "$ROOT/opt" -name '.env' -o -name '*.env' | grep -q .; then rec $P "no env file in the code copy" FAIL "found one"; return 1; fi
  rec $P "live code copied (no env files, no node_modules)" PASS "tidal $(find "$ROOT/opt/tidal" -type f | wc -l) files, notes $(find "$ROOT/opt/notes" -type f | wc -l), getflashed $(find "$ROOT/opt/getflashed" -type f | wc -l)"
  chmod -R u+rwX "$ROOT/opt"

  # GetFlashed's modules: the old live code needs them, and they come from the getflashed checkout if its lock file is the live one.
  if cmp -s "$ROOT/opt/getflashed/package-lock.json" "$HOME/work/getflashed/package-lock.json"; then
    cp -a "$HOME/work/getflashed/node_modules" "$ROOT/opt/getflashed/node_modules"
    rec $P "GetFlashed lock file: live equals ~/work/getflashed" PASS "node_modules copied from ~/work/getflashed ($(ls "$ROOT/opt/getflashed/node_modules" | wc -l) entries)"
  else
    rec $P "GetFlashed lock file: live equals ~/work/getflashed" FAIL "differs: old code cannot be given matching modules"; return 1
  fi
  if cmp -s "$GF_WT/package-lock.json" "$ROOT/opt/getflashed/package-lock.json"; then GF_LOCK_CHANGED=0; rec $P "GetFlashed accounts lock file equals live" PASS "so B4 runs no npm ci and the same modules serve old and new"
  else GF_LOCK_CHANGED=1; rec $P "GetFlashed accounts lock file equals live" PASS "differs: B4 will use the accounts worktree's modules for the new version (npm ci stand-in)"; fi

  # Data copies.
  mkdir -m 700 "$ROOT/var/lib/tidal" "$ROOT/var/lib/notes" "$ROOT/var/lib/getflashed"
  cp "$R/live/tidal.db" "$ROOT/var/lib/tidal/tidal.db"
  cp -a "$R/live/notes/." "$ROOT/var/lib/notes/"
  cp "$R/live/data.db" "$ROOT/var/lib/getflashed/data.db"
  rec $P "data copies placed" PASS "tidal.db, notes store, data.db"

  # Env files: the live NAMES (read over ssh with grep -o), placeholder values.
  local tn nn gn n
  tn=$(ssh -o BatchMode=yes websites "grep -o '^[A-Z_0-9]*' /etc/tidal.env")
  nn=$(ssh -o BatchMode=yes websites "grep -o '^[A-Z_0-9]*' /etc/notes.env")
  gn=$(ssh -o BatchMode=yes websites "grep -o '^[A-Z_0-9]*' /opt/getflashed/.env")
  SYNC=$(H random 32); NPW="Nr-$(H random 12)"; TPW="Tr-$(H random 6)-Zz9!"; GPW="Gr-$(H random 8)-Zz9!"; TPW2="Sr-$(H random 6)-Yy8!"
  { echo "TPW=$TPW"; echo "GPW=$GPW"; echo "NPW=$NPW"; echo "TPW2=$TPW2"; } > "$W/pw.env"; chmod 600 "$W/pw.env"
  val() { case "$1" in
      TIDAL_SYNC_KEY) echo "$SYNC" ;; TIDAL_PUBLIC_URL|PUBLIC_URL) echo "$2" ;; FLASHCARDS_PUBLIC_URL) echo "$G" ;;
      TIDAL_NTFY_URL) echo "http://127.0.0.1:9" ;; NOTES_PASSWORD) echo "$NPW" ;; TIDAL_URL) echo "$T" ;; ANTHROPIC_API_KEY) echo "" ;;
      SESSION_SECRET) H random 48 ;; DATA_KEY) H random 32 ;;
      DATA_DIR) echo "$ROOT/var/lib/getflashed" ;; PORT) echo "$G_PORT" ;; HOST) echo "127.0.0.1" ;;
      *) H random 24 ;; esac; }
  : > "$ROOT/etc/tidal.env"; for n in $tn; do echo "$n=$(val "$n" "$T")" >> "$ROOT/etc/tidal.env"; done
  : > "$ROOT/etc/notes.env"; for n in $nn; do echo "$n=$(val "$n" "$N")" >> "$ROOT/etc/notes.env"; done
  : > "$ROOT/opt/getflashed/.env"; for n in $gn; do echo "$n=$(val "$n" "$G")" >> "$ROOT/opt/getflashed/.env"; done
  chmod 600 "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env"; chmod 640 "$ROOT/opt/getflashed/.env"
  ENV_BEFORE="$(envnames "$ROOT/etc/tidal.env")| $(envnames "$ROOT/etc/notes.env")| $(envnames "$ROOT/opt/getflashed/.env")"
  rec $P "stand-in env files have the live variable names" PASS "tidal: $(envnames "$ROOT/etc/tidal.env"); notes: $(envnames "$ROOT/etc/notes.env"); getflashed: $(envnames "$ROOT/opt/getflashed/.env")"
  MODES_BEFORE="$(stat -c '%a %U:%G' "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env" | tr '\n' ';')"

  write_units

  # Known passwords, on the copies only.
  printf '%s\n' "$TPW" | TIDAL_DATA="$ROOT/var/lib/tidal" "$NODE" --disable-warning=ExperimentalWarning "$ROOT/opt/tidal/deploy/set-password.mjs" nathaniel > "$LOGS/set-password-tidal.txt" 2>&1 \
    && rec $P "Tidal: copy password set for nathaniel (copied code's set-password)" PASS "$(tr -d '\n' < "$LOGS/set-password-tidal.txt" | cut -c1-80)" \
    || { rec $P "Tidal: copy password set" FAIL "$(cut -c1-120 "$LOGS/set-password-tidal.txt" | head -2 | tr '\n' ' ')"; return 1; }
  ( cd "$ROOT/opt/getflashed" && printf '%s\n' "$GPW" | "$NODE" --disable-warning=ExperimentalWarning scripts/reset-password.js nathaniel ) > "$LOGS/set-password-gf.txt" 2>&1 \
    && rec $P "GetFlashed: copy password set for nathaniel (old scripts/reset-password.js)" PASS "$(tr -d '\n' < "$LOGS/set-password-gf.txt" | cut -c1-80)" \
    || { rec $P "GetFlashed: copy password set" FAIL "$(cut -c1-160 "$LOGS/set-password-gf.txt" | head -2 | tr '\n' ' ')"; return 1; }
  rec $P "Notes: NOTES_PASSWORD is the placeholder in the stand-in env" PASS "(value not shown)"
  return 0
}

# ---------------------------------------------------------------- phase 2: old versions up, baseline
phase_old() {
  local P=old
  say "Old versions up"
  wait_load
  local tm nm gm
  tm=$(mark tidal); nm=$(mark notes); gm=$(mark getflashed)
  up tidal || { rec $P "old Tidal starts" FAIL "$(tail -3 "$RUN/tidal.log" | tr '\n' '|')"; return 1; }
  up notes || { rec $P "old Notes starts" FAIL "$(tail -3 "$RUN/notes.log" | tr '\n' '|')"; return 1; }
  up getflashed || { rec $P "old GetFlashed starts" FAIL "$(tail -3 "$RUN/getflashed.log" | tr '\n' '|')"; return 1; }
  rec $P "old Tidal, Notes and GetFlashed start (as live runs them)" PASS "ports $T_PORT, $N_PORT, $G_PORT"
  . "$W/pw.env"
  local J="$W/jars"
  # Tidal
  H tidal-login "$J/t.json" "$T" nathaniel "$TPW" > /dev/null || { rec $P "old Tidal sign-in with the copy password" FAIL "login refused"; return 1; }
  rec $P "old Tidal: sign-in with the copy password" PASS "nathaniel"
  H tidal-state "$J/t.json" "$T" > "$W/base-tidal.json" || return 1
  B_SESS=$(jv .sessions < "$W/base-tidal.json"); B_SECS=$(jv .totalSeconds < "$W/base-tidal.json"); B_HASH=$(jv .sessionIdsHash < "$W/base-tidal.json")
  B_SUBJ=$(jv .subjects < "$W/base-tidal.json"); B_TEXAMS=$(jv .exams < "$W/base-tidal.json")
  rec $P "BASELINE Tidal" PASS "sessions $B_SESS, total $B_SECS s ($(awk -v s="$B_SECS" 'BEGIN{printf "%.1f", s/3600}') h), subjects $B_SUBJ, exams $B_TEXAMS, session-id hash $B_HASH"
  # Notes
  H notes-old-login "$J/n.json" "$N" "$NPW" > /dev/null || { rec $P "old Notes sign-in with NOTES_PASSWORD" FAIL "refused"; return 1; }
  rec $P "old Notes: sign-in with NOTES_PASSWORD" PASS "token kept in the jar"
  H notes-sync "$J/n.json" "$N" 0 - - > "$W/base-notes-sync.json" || { rec $P "old Notes sync" FAIL "sync failed"; return 1; }
  B_NID=$(jv .id < "$W/base-notes-sync.json"); B_NSEQ=$(jv .seq < "$W/base-notes-sync.json"); B_NCOUNT=$(jv .count < "$W/base-notes-sync.json")
  B_NNOTES=$(jv .notes < "$W/base-notes-sync.json"); B_NBOOKS=$(jv .notebooks < "$W/base-notes-sync.json")
  H notes-snapshot "$ROOT/var/lib/notes" "$W/base-notes.json" > "$W/base-notes-fp.json"
  B_NFP=$(jv .fingerprint < "$W/base-notes-fp.json"); B_NREC=$(jv .records < "$W/base-notes-fp.json"); B_NASSET=$(jv .assetFiles < "$W/base-notes-fp.json"); B_NSUM=$(jv .summaries < "$W/base-notes-fp.json")
  rec $P "BASELINE Notes" PASS "$B_NCOUNT records through /api/sync ($B_NNOTES notes, $B_NBOOKS notebooks), seq $B_NSEQ, server id ${B_NID:0:8}...; on disk $B_NREC record files, $((B_NASSET / 2)) pictures ($B_NASSET asset files), $B_NSUM summaries, fingerprint $B_NFP"
  # GetFlashed
  H gf-old-login "$J/g.json" "$G" nathaniel "$GPW" > /dev/null || { rec $P "old GetFlashed sign-in with the copy password" FAIL "refused"; return 1; }
  rec $P "old GetFlashed: sign-in with the copy password" PASS "nathaniel"
  H gf-decks "$J/g.json" "$G" > "$W/base-gf-api.json" || return 1
  B_GDECKS=$(jv .decks < "$W/base-gf-api.json"); B_GEXAMS=$(jv .exams < "$W/base-gf-api.json")
  H gf-snapshot "$ROOT/var/lib/getflashed/data.db" "$W/base-gf.json" > "$W/base-gf-fp.json"
  B_GCARDS=$(jv .cards < "$W/base-gf-fp.json"); B_GREV=$(jv .reviews < "$W/base-gf-fp.json"); B_GEXDB=$(jv .exams < "$W/base-gf-fp.json"); B_GDECKDB=$(jv .decks < "$W/base-gf-fp.json")
  B_GKEY=$(sqlite3 "file:$ROOT/var/lib/getflashed/data.db?mode=ro" "select count(*) from users where api_key_enc is not null" 2>/dev/null || echo "?")
  [ "$B_GKEY" = 0 ] && note "B10 says GetFlashed's AI key should be present: in today's live copy users.api_key_enc is NULL (no AI key saved in the database), before and after the switch and after the way back, so this part of B10 can only be shown as 'unchanged (none)'. Worth a look on CT 105 before the switch (the summary feature uses it)."
  rec $P "BASELINE GetFlashed" PASS "decks $B_GDECKS (API) / $B_GDECKDB (db), cards $B_GCARDS, reviews $B_GREV, exams $B_GEXAMS (API) / $B_GEXDB (db), AI key present for $B_GKEY user(s); tables: $(jv '.tables|to_entries|map("\(.key) \(.value)")|join(", ")' < "$W/base-gf-fp.json")"
  # Old sync with old Tidal through TIDAL_SYNC_KEY (one round each)
  H get "$J/n.json" "$N/api/tidal" > /dev/null && rec $P "old Notes reaches old Tidal through TIDAL_SYNC_KEY (timer proxy)" PASS "200" || rec $P "old Notes reaches old Tidal through TIDAL_SYNC_KEY" FAIL "not 200"
  H get "$J/g.json" "$G/api/tidal" > /dev/null && rec $P "old GetFlashed reaches old Tidal through TIDAL_SYNC_KEY (timer proxy)" PASS "200" || rec $P "old GetFlashed reaches old Tidal through TIDAL_SYNC_KEY" FAIL "not 200"
  sleep 20   # at least one background subject round (every 15 s) each
  local tn gn
  tn=$(trouble notes "$nm"); gn=$(trouble getflashed "$gm")
  [ -z "$tn" ] && rec $P "old Notes: a background subject round with old Tidal, no error logged" PASS "waited 20 s" || rec $P "old Notes background round" FAIL "$tn"
  [ -z "$gn" ] && rec $P "old GetFlashed: a background subject round with old Tidal, no error logged" PASS "waited 20 s" || rec $P "old GetFlashed background round" FAIL "$gn"
  return 0
}

# ---------------------------------------------------------------- the deploy (what study-bench's deploy.sh copies and removes)
deploy_app() { # deploy_app <tidal|notes|getflashed>
  local app="$1" src dest items=() excl=() remove=() built=0 stamp bk
  case "$app" in
    tidal) src=$TIDAL_WT; items=(dist shared server deploy package.json); built=1 ;;
    notes) src=$NOTES_WT; items=(dist server deploy); excl=(server/testing); remove=(deploy/notes-set-password); built=1 ;;
    getflashed) src=$GF_WT; items=(server.js lib public scripts package.json package-lock.json README.md .env.example); remove=(lib/passwords.js scripts/reset-password.js) ;;
  esac
  dest="$ROOT/opt/$app"
  sleep 1; stamp=$(date +%Y%m%d-%H%M%S); bk="$ROOT/root/backups/pre-$app-$stamp"
  mkdir -p -m 700 "$ROOT/root/backups"; mkdir -m 700 "$bk"
  find "$dest" -mindepth 1 -maxdepth 1 ! -name node_modules -exec cp -a {} "$bk"/ \;
  local a b; a=$(find "$dest" -type f -not -path '*/node_modules/*' | wc -l); b=$(find "$bk" -type f | wc -l)
  [ "$a" = "$b" ] || { echo "backup has $b files, live has $a"; return 1; }
  local flags=(--exclude=.env --exclude=node_modules --exclude=.DS_Store '--exclude=*.test.mjs' '--mode=u=rwX,go=rX')
  [ "$app" = getflashed ] && flags=(--exclude=.env --exclude=node_modules --exclude=.DS_Store '--exclude=*.test.mjs' '--mode=ug=rwX,o=rX')
  local x; for x in "${excl[@]}"; do flags+=("--exclude=$x"); done
  if [ "$built" = 1 ]; then
    local nd="$dest/.dist-new-$stamp"; mkdir "$nd"
    tar -C "$src/dist" "${flags[@]}" -cf - . | tar -C "$nd" -xpf -
    if [ -d "$dest/dist" ]; then mv -T --exchange "$nd" "$dest/dist" && rm -rf "$nd"; else mv "$nd" "$dest/dist"; fi
    local rest=() i; for i in "${items[@]}"; do [ "$i" = dist ] || rest+=("$i"); done
    tar -C "$src" "${flags[@]}" -cf - "${rest[@]}" | tar -C "$dest" -xpf -
  else
    tar -C "$src" "${flags[@]}" -cf - "${items[@]}" | tar -C "$dest" -xpf -
  fi
  for x in "${remove[@]}"; do
    if [ -e "$dest/$x" ]; then [ -e "$bk/$x" ] || { echo "not in the backup: $x"; return 1; }; rm -f -- "$dest/$x"; echo "removed $x"; fi
  done
  if [ "$app" = getflashed ] && [ "${GF_LOCK_CHANGED:-0}" = 1 ]; then rm -rf "$dest/node_modules"; cp -a "$GF_WT/node_modules" "$dest/node_modules"; echo "node_modules from the accounts worktree"; fi
  local chk="$src/server/server.mjs"; [ "$app" = getflashed ] && chk="$dest/server.js"
  "$NODE" --check "$dest/$( [ "$app" = getflashed ] && echo server.js || echo server/server.mjs )" || return 1
  echo "backup: $bk"; echo "$bk" > "$W/backup-$app.txt"
  DEPLOYED_FLAGS="$DEPLOYED_FLAGS $app"
  return 0
}
DEPLOYED_FLAGS=""
SWITCH_STARTED=0
KEYS_RAN=0

run_keys() { env TIDAL_ENV_FILE="$ROOT/etc/tidal.env" NOTES_ENV_FILE="$ROOT/etc/notes.env" GETFLASHED_ENV_FILE="$ROOT/opt/getflashed/.env" \
  TIDAL_DB_FILE="$ROOT/var/lib/tidal/tidal.db" NODE_BIN="$NODE" BACKUP_ROOT="$ROOT/root/backups" bash -s -- "$@" < "$KEYS"; }
secret_leak() { # secret_leak <file>: does the file hold any value from the three env files longer than 12 characters?
  local f v hit=0
  for f in "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env"; do
    while IFS= read -r v; do [ ${#v} -gt 12 ] && grep -qF -- "$v" "$1" && hit=1; done < <(cut -d= -f2- "$f")
  done
  return $hit
}

# What a signed-out visitor gets from a new Notes or GetFlashed server: the page, no account, no data, no numbers. (The demo itself
# runs in the browser and is not checked here.)
signed_out_check() { # signed_out_check <notes|getflashed> <url> <label>
  local app="$1" url="$2" lb="$3" page me data prev
  page=$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$url/")
  me=$(curl -s -m 5 "$url/api/me" | jq -r '.account')
  if [ "$app" = notes ]; then data=$(curl -s -o /dev/null -w '%{http_code}' -m 5 -X POST -H 'Content-Type: application/json' -d '{}' "$url/api/sync"); else data=$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$url/api/decks"); fi
  prev=$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$url/api/preview")
  eq switch "$lb signed out: front page 200 / account null / data refused / no /api/preview numbers" "200/null/401/404" "$page/$me/$data/$prev" || true
}

# ---------------------------------------------------------------- phase 3: the switch (B1 to B4)
phase_switch() {
  local P=switch J="$W/jars"
  . "$W/pw.env"
  SWITCH_STARTED=1
  say "B1 keys"
  run_keys > "$LOGS/keys-b1.txt" 2>&1; local rc=$?
  eq $P "B1 keys script (bash -s, paths by env vars) exit code" 0 $rc || { cat "$LOGS/keys-b1.txt"; return 1; }
  KEYS_RAN=1
  local nset; nset=$(grep -c ' set$' "$LOGS/keys-b1.txt")
  eq $P "B1 ten settings written (none shared by Notes and GetFlashed)" 10 "$nset" || true
  secret_leak "$LOGS/keys-b1.txt" && rec $P "B1 output shows names only, no value" PASS "no env value found in the output" || rec $P "B1 output shows names only" FAIL "a value appeared"
  eq $P "B1 env files keep owner and mode (checked before any other edit)" "$MODES_BEFORE" "$(stat -c '%a %U:%G' "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env" | tr '\n' ';')" || true
  # stand-in only: the script writes the real addresses; the rehearsal needs the local ones
  sed -i "s#https://notes.amondsen.uk#$N#g; s#https://flashcards.amondsen.uk#$G#g; s#https://tidal.amondsen.uk#$T#g" "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env"
  note "Stand-in only: after B1 the three https://*.amondsen.uk addresses the keys script writes were replaced by the 127.0.0.1 ports with sed, in the stand-in env files (the script itself hard-codes the live addresses)."
  ADMIN_ID=$(envval "$ROOT/etc/notes.env" TIDAL_ADMIN_ACCOUNT_ID)
  local dbadmin; dbadmin=$(sqlite3 "file:$ROOT/var/lib/tidal/tidal.db?mode=ro" "select id from users where role='admin'")
  eq $P "B1 admin id in Notes and GetFlashed env = Tidal's admin" "$dbadmin" "$ADMIN_ID" || true
  eq $P "B1 same admin id in GetFlashed env" "$ADMIN_ID" "$(envval "$ROOT/opt/getflashed/.env" TIDAL_ADMIN_ACCOUNT_ID)" || true
  run_keys > "$LOGS/keys-b1-again.txt" 2>&1
  eq $P "B1 run twice: second run says nothing to change" 10 "$(grep -c 'already set' "$LOGS/keys-b1-again.txt")" || true
  eq $P "B1 only one env backup folder" 1 "$(ls -d "$ROOT"/root/backups/env-before-accounts-* | wc -l)" || true
  eq $P "B1 env backup folder mode" 700 "$(stat -c %a "$(ls -d "$ROOT"/root/backups/env-before-accounts-* | head -1)")" || true
  H get "$J/t.json" "$T/api/state" >/dev/null && H get "$J/n.json" "$N/api/status" >/dev/null && H get "$J/g.json" "$G/api/health" >/dev/null \
    && rec $P "B1 the three services still answer (nothing restarted)" PASS "200 x3" || rec $P "B1 the three services still answer" FAIL "one did not"

  say "B2 Tidal"
  local tm; tm=$(mark tidal)
  deploy_app tidal > "$LOGS/deploy-tidal.txt" 2>&1 || { rec $P "B2 deploy tidal" FAIL "$(tail -2 "$LOGS/deploy-tidal.txt" | tr '\n' ' ')"; return 1; }
  rec $P "B2 deploy tidal (copy, dist swap, backup)" PASS "$(grep -c . "$LOGS/deploy-tidal.txt") lines, syntax check ok"
  SVC restart tidal; ready tidal || { rec $P "B2 Tidal restarts on the new code" FAIL "$(tail -3 "$RUN/tidal.log" | tr '\n' '|')"; return 1; }
  rec $P "B2 /api/preview 200" PASS "new Tidal up"
  H tidal-version "$ROOT/var/lib/tidal/tidal.db" > "$W/tv.json"; eq $P "B2 Tidal schema version" 2 "$(jv .version < "$W/tv.json")" || return 1
  rec $P "B2 new tables" PASS "$(jv '.tables|join(" ")' < "$W/tv.json")"
  H get "$J/n.json" "$N/api/tidal" >/dev/null && rec $P "B2 old Notes still syncs (old key kept)" PASS "timer proxy 200 through TIDAL_SYNC_KEY" || rec $P "B2 old Notes still syncs" FAIL "not 200"
  H get "$J/g.json" "$G/api/tidal" >/dev/null && rec $P "B2 old GetFlashed still syncs (old key kept)" PASS "timer proxy 200 through TIDAL_SYNC_KEY" || rec $P "B2 old GetFlashed still syncs" FAIL "not 200"
  rm -f "$J/t.json"
  H tidal-login "$J/t.json" "$T" nathaniel "$TPW" >/dev/null && rec $P "B2 his Tidal sign-in works" PASS "nathaniel, copy password" || { rec $P "B2 his Tidal sign-in works" FAIL "refused"; return 1; }
  H tidal-state "$J/t.json" "$T" > "$W/s2.json"
  eq $P "B2 Tidal session count unchanged" "$B_SESS" "$(jv .sessions < "$W/s2.json")" || true
  eq $P "B2 Tidal total seconds unchanged" "$B_SECS" "$(jv .totalSeconds < "$W/s2.json")" || true
  eq $P "B2 Tidal session ids unchanged (hash)" "$B_HASH" "$(jv .sessionIdsHash < "$W/s2.json")" || true
  local bad; bad=$(trouble tidal "$tm"); [ -z "$bad" ] && rec $P "B2 Tidal journal clean" PASS "no error lines" || rec $P "B2 Tidal journal clean" FAIL "$bad"

  say "B3 Notes"
  wait_load
  local nm; sleep 2
  SVC stop notes
  deploy_app notes > "$LOGS/deploy-notes.txt" 2>&1 || { rec $P "B3 deploy notes" FAIL "$(tail -2 "$LOGS/deploy-notes.txt" | tr '\n' ' ')"; return 1; }
  rec $P "B3 deploy notes (removes notes-set-password, no server/testing)" PASS "$(grep removed "$LOGS/deploy-notes.txt" | tr '\n' ' ')"
  [ ! -e "$ROOT/opt/notes/deploy/notes-set-password" ] && [ ! -e "$ROOT/opt/notes/server/testing" ] && rec $P "B3 notes-set-password gone, server/testing absent" PASS "" || rec $P "B3 removal" FAIL "still there"
  mkdir -p "$ROOT/etc/systemd/system/notes.service.d"
  cp "$ROOT/opt/notes/deploy/notes-accounts.conf" "$ROOT/etc/systemd/system/notes.service.d/accounts.conf"; SVC daemon-reload
  rec $P "B3 drop-in installed (ExecStart node24 stands in as the same node v22 here)" PASS "$(grep -c ExecStart "$ROOT/etc/systemd/system/notes.service.d/accounts.conf") ExecStart lines"
  nm=$(mark notes)
  SVC start notes; ready notes || { rec $P "B3 new Notes starts" FAIL "$(tail -4 "$RUN/notes.log" | tr '\n' '|')"; return 1; }
  local copyline; copyline=$(since notes "$nm" | grep "Copied the old notes into the admin's account")
  [ -n "$copyline" ] && rec $P "B3 log line: copied the old notes into the admin's account" PASS "$copyline" || { rec $P "B3 log line" FAIL "not in the log: $(tail -3 "$RUN/notes.log" | tr '\n' '|')"; return 1; }
  eq $P "B3 line says the baseline records and pictures" "Copied the old notes into the admin's account: $B_NREC records, $((B_NASSET / 2)) pictures, $B_NSUM summaries." "$copyline" || true
  local adir="$ROOT/var/lib/notes/accounts/$ADMIN_ID"
  [ -d "$adir/records" ] && rec $P "B3 accounts/<his id>/ exists" PASS "accounts/${ADMIN_ID:0:8}..." || { rec $P "B3 accounts/<his id>/ exists" FAIL "missing"; return 1; }
  H notes-compare "$W/base-notes.json" "$adir" > "$W/c3.json"
  eq $P "B3 his account folder equals the originals (files added/changed/removed)" "0/0/0" "$(jv '"\(.added)/\(.changed)/\(.removed)"' < "$W/c3.json")" || true
  eq $P "B3 his account folder fingerprint = baseline" "$B_NFP" "$(jv .fingerprint < "$W/c3.json")" || true
  eq $P "B3 server id kept in his folder's meta.json" "$B_NID" "$(jv .serverId < "$W/c3.json")" || true
  H notes-compare "$W/base-notes.json" "$ROOT/var/lib/notes" > "$W/c3o.json"
  eq $P "B3 originals untouched (added/changed/removed)" "0/0/0" "$(jv '"\(.added)/\(.changed)/\(.removed)"' < "$W/c3o.json")" || true
  signed_out_check notes "$N" B3
  note "The signed-out demo itself (the editor and the sample decks) runs in the browser and was not looked at: the rehearsal checks that a signed-out visitor gets the page, no account, no data (401) and no /api/preview numbers."
  bad=$(trouble notes "$nm"); [ -z "$bad" ] && rec $P "B3 Notes journal clean" PASS "no error lines" || rec $P "B3 Notes journal" FAIL "$bad"

  say "B4 GetFlashed"
  local gm; gm=$(mark getflashed)
  deploy_app getflashed > "$LOGS/deploy-gf.txt" 2>&1 || { rec $P "B4 deploy getflashed" FAIL "$(tail -2 "$LOGS/deploy-gf.txt" | tr '\n' ' ')"; return 1; }
  rec $P "B4 deploy getflashed (removes lib/passwords.js, scripts/reset-password.js)" PASS "$(grep removed "$LOGS/deploy-gf.txt" | tr '\n' ' ')"
  [ ! -e "$ROOT/opt/getflashed/lib/passwords.js" ] && [ ! -e "$ROOT/opt/getflashed/scripts/reset-password.js" ] && rec $P "B4 the two old files are gone" PASS "" || rec $P "B4 removal" FAIL "still there"
  SVC restart getflashed; ready getflashed || { rec $P "B4 new GetFlashed starts" FAIL "$(tail -4 "$RUN/getflashed.log" | tr '\n' '|')"; return 1; }
  since getflashed "$gm" | grep -q 'Upgrading the database' && rec $P "B4 log line: Upgrading the database" PASS "" || rec $P "B4 log line: Upgrading the database" FAIL "$(tail -3 "$RUN/getflashed.log" | tr '\n' '|')"
  signed_out_check getflashed "$G" B4
  H gf-version "$ROOT/var/lib/getflashed/data.db" > "$W/gv.json"
  eq $P "B4 GetFlashed schema version" 10 "$(jv .version < "$W/gv.json")" || true
  eq $P "B4 his row linked to his Tidal account" "true" "$(jv '.users[]|select(.username=="nathaniel")|.linked' < "$W/gv.json")" || true
  eq $P "B4 users in the database" 1 "$(jv '.users|length' < "$W/gv.json")" || true
  H gf-compare "$W/base-gf.json" "$ROOT/var/lib/getflashed/data.db" > "$W/gc4.json"
  eq $P "B4 every old-column row identical to baseline (decks, cards, reviews, exams, settings, users)" "{}" "$(jq -c . < "$W/gc4.json")" || true
  H gf-snapshot "$ROOT/var/lib/getflashed/data.db" "$W/after-gf.json" > "$W/after-gf-fp.json"
  eq $P "B4 deck, card, review, exam counts as before" "$B_GDECKDB/$B_GCARDS/$B_GREV/$B_GEXDB" "$(jv '"\(.decks)/\(.cards)/\(.reviews)/\(.exams)"' < "$W/after-gf-fp.json")" || true
  eq $P "B4 AI key present" "$B_GKEY" "$(sqlite3 "file:$ROOT/var/lib/getflashed/data.db?mode=ro" "select count(*) from users where api_key_enc is not null")" || true
  bad=$(trouble getflashed "$gm" | sed 's/Upgrading the database[^|]*//'); [ -z "$bad" ] && rec $P "B4 GetFlashed journal clean" PASS "no error lines" || rec $P "B4 GetFlashed journal" FAIL "$bad"
  return 0
}

# ---------------------------------------------------------------- phase 4: B5 and edits after the switch
phase_after() {
  local P=after J="$W/jars"
  . "$W/pw.env"
  say "B5 his sign-ins through Tidal"
  local r
  r=$(H app-signin "$J/t.json" "$T" "$J/n2.json" "$N") || { rec $P "B5 Notes: sign in as nathaniel through Tidal" FAIL "$r"; return 1; }
  eq $P "B5 Notes signs him in as nathaniel, admin, with his Tidal id" "nathaniel/admin/$ADMIN_ID" "$(echo "$r" | jv '"\(.username)/\(.role)/\(.accountId)"')" || true
  # Notes' own AI key is added by him after the switch, so until then summaries are off and Notes serves as normal.
  ! grep -q '^ANTHROPIC_API_KEY=.' "$ROOT/etc/notes.env" && rec $P "B5 Notes env has no ANTHROPIC_API_KEY (he adds it after the switch)" PASS "" || rec $P "B5 Notes env has no ANTHROPIC_API_KEY" FAIL "it is set"
  H notes-summary-off "$J/n2.json" "$N" > "$W/s5sum.json"
  eq $P "B5 Notes with no ANTHROPIC_API_KEY: summaries off for the admin (POST 404 with its message, GET 404)" "404/Summaries aren't set up on this server./404" "$(jv '"\(.post)/\(.error)/\(.get)"' < "$W/s5sum.json")" || true
  H notes-sync "$J/n2.json" "$N" 0 "$B_NID" - > "$W/s5n.json" || { rec $P "B5 Notes /api/sync as him" FAIL "failed: $(cat "$W/s5n.json" | head -c 200)"; return 1; }
  eq $P "B5 Notes /api/sync returns all his records, with his old server id" "$B_NID/$B_NCOUNT/$B_NNOTES/$B_NBOOKS" "$(jv '"\(.id)/\(.count)/\(.notes)/\(.notebooks)"' < "$W/s5n.json")" || true
  H notes-sync "$J/n2.json" "$N" "$B_NSEQ" "$B_NID" - > "$W/s5n2.json" && eq $P "B5 a device's old sync state stays valid: since=$B_NSEQ with the old server id gives 200 and 0 changes" "200/0" "$(jv '"\(.status)/\(.count)"' < "$W/s5n2.json")" || rec $P "B5 old sync state valid" FAIL "$(head -c 200 "$W/s5n2.json")"
  r=$(H app-signin "$J/t.json" "$T" "$J/g2.json" "$G") || { rec $P "B5 GetFlashed: sign in as nathaniel through Tidal" FAIL "$r"; return 1; }
  eq $P "B5 GetFlashed signs him in as nathaniel, admin" "nathaniel/admin" "$(echo "$r" | jv '"\(.username)/\(.role)"')" || true
  H gf-decks "$J/g2.json" "$G" > "$W/s5g.json"
  eq $P "B5 GetFlashed /api/decks and /api/exams counts match the baseline" "$B_GDECKS/$B_GEXAMS" "$(jv '"\(.decks)/\(.exams)"' < "$W/s5g.json")" || true
  eq $P "B5 same deck ids" "$(jq -c '.deckIds|sort' < "$W/base-gf-api.json")" "$(jq -c '.deckIds|sort' < "$W/s5g.json")" || true
  H get "$J/n2.json" "$N/api/tidal" >/dev/null && H get "$J/g2.json" "$G/api/tidal" >/dev/null && rec $P "B5 Tidal timer reachable from both (grant + app key)" PASS "200 x2" || rec $P "B5 Tidal timer reachable from both" FAIL "not 200"
  H tidal-state "$J/t.json" "$T" > "$W/s5t.json"
  local tnames; tnames=$(jq -c '.subjectNames' < "$W/s5t.json")
  eq $P "B5 Notes top-level folders = baseline, and cover Tidal's subjects (by name: $tnames)" "$(jq -c '.topNames' < "$W/base-notes-sync.json")/true" "$(jq -c '.topNames' < "$W/s5n.json")/$(jq -n --slurpfile t "$W/s5t.json" --slurpfile s "$W/s5n.json" '[$t[0].subjectNames[] | select(. as $x | ($s[0].topNames | index($x)) == null)] | length == 0')" || true
  eq $P "B5 GetFlashed top-level decks = baseline, and cover Tidal's subjects (by name)" "$(jq -c '.topNames' < "$W/base-gf-api.json")/true" "$(jq -c '.topNames' < "$W/s5g.json")/$(jq -n --slurpfile t "$W/s5t.json" --slurpfile g "$W/s5g.json" '[$t[0].subjectNames[] | select(. as $x | ($g[0].topNames | index($x)) == null)] | length == 0')" || true
  H get "$J/n2.json" "$N/api/me" >/dev/null

  say "Edits after the switch"
  POST_NOTE="rehearsal-note-$(H random 6)"
  H notes-sync "$J/n2.json" "$N" "$B_NSEQ" "$B_NID" "$POST_NOTE" > "$W/e-note.json" || { rec $P "post-switch note via /api/sync" FAIL "$(head -c 200 "$W/e-note.json")"; return 1; }
  eq $P "post-switch note accepted by new Notes" 1 "$(jv .accepted < "$W/e-note.json")" || true
  H notes-sync "$J/n2.json" "$N" 0 "$B_NID" - > "$W/e-note2.json"
  eq $P "post-switch note is in his store (records through sync)" "$((B_NCOUNT + 1))" "$(jv .count < "$W/e-note2.json")" || true
  H gf-first-card "$J/g2.json" "$G" > "$W/e-card.json" || { rec $P "pick a card" FAIL "none"; return 1; }
  REV_CARD=$(jv .cardId < "$W/e-card.json"); REV_DECK=$(jv .deckId < "$W/e-card.json")
  POST_CLIENT="rehearsal-rev-$(H random 4)"
  H gf-review "$J/g2.json" "$G" "$REV_CARD" "$POST_CLIENT" > "$W/e-rev.json" && rec $P "post-switch GetFlashed review of card $REV_CARD (deck $REV_DECK)" PASS "client id $POST_CLIENT" || { rec $P "post-switch review" FAIL "$(cat "$W/e-rev.json")"; return 1; }
  eq $P "GetFlashed reviews table +1" "$((B_GREV + 1))" "$(sqlite3 "file:$ROOT/var/lib/getflashed/data.db?mode=ro" 'select count(*) from reviews')" || true
  H tidal-add-session "$J/t.json" "$T" 10 3 > "$W/e-sess.json" || { rec $P "post-switch Tidal hand-added session" FAIL "$(cat "$W/e-sess.json")"; return 1; }
  eq $P "post-switch Tidal hand-added session: count baseline+1" "$((B_SESS + 1))" "$(jv .sessions < "$W/e-sess.json")" || true
  # second account
  say "Second account"
  H tidal-signup "$J/t2.json" "$T" rehearsal2 "Rehearsal Two" "$TPW2" > "$W/su.json" || { rec $P "second account signs up" FAIL "$(cat "$W/su.json")"; return 1; }
  rec $P "second account signs up (waiting)" PASS "status $(jv .accountStatus < "$W/su.json")"
  SECOND_ID=$(jv .account < "$W/su.json")
  H tidal-accounts "$J/t.json" "$T" > "$W/acc.json"
  eq $P "admin sees it waiting" pending "$(jq -r --arg x "$SECOND_ID" '.accounts[]|select(.id==$x)|.status' < "$W/acc.json")" || true
  H tidal-approve "$J/t.json" "$T" "$SECOND_ID" > /dev/null && rec $P "admin approves it through Tidal's admin API" PASS "" || { rec $P "admin approves" FAIL "refused"; return 1; }
  r=$(H app-signin "$J/t2.json" "$T" "$J/n3.json" "$N") || { rec $P "second account signs in to Notes through Tidal" FAIL "$r"; return 1; }
  eq $P "second account signed in to Notes: approved user" "rehearsal2/approved/user" "$(echo "$r" | jv '"\(.username)/\(.accountStatus)/\(.role)"')" || true
  SECOND_NOTE="rehearsal-second-$(H random 6)"
  H notes-sync "$J/n3.json" "$N" 0 - "$SECOND_NOTE" > "$W/e2-note.json" || { rec $P "second account note" FAIL "$(head -c 200 "$W/e2-note.json")"; return 1; }
  H notes-sync "$J/n3.json" "$N" 0 - - > "$W/e2-note2.json"
  eq $P "second account: its store has its own note only" "1" "$(jv .count < "$W/e2-note2.json")" || true
  [ -d "$ROOT/var/lib/notes/accounts/$SECOND_ID/records" ] && rec $P "second account has its own folder, separate from his" PASS "accounts/${SECOND_ID:0:8}..." || rec $P "second account folder" FAIL "missing"
  H notes-sync "$J/n2.json" "$N" 0 "$B_NID" - > "$W/e-note3.json"
  jq -e --arg id "note:$SECOND_NOTE" '.ids|index($id)' < "$W/e-note3.json" >/dev/null 2>&1 && rec $P "his store does not hold the second account's note" FAIL "found" || rec $P "his store does not hold the second account's note" PASS "isolated"
  return 0
}

# ---------------------------------------------------------------- phase 5: B7
phase_finish() {
  local P=finish J="$W/jars"
  . "$W/pw.env"
  say "B7 finish"
  run_keys --finish > "$LOGS/keys-b7.txt" 2>&1; local rc=$?
  eq $P "B7 accounts-keys.sh --finish (bash -s -- --finish) exit code" 0 $rc || { cat "$LOGS/keys-b7.txt"; return 1; }
  eq $P "B7 four removals reported" 4 "$(grep -c ' removed$' "$LOGS/keys-b7.txt")" || true
  grep -q '^TIDAL_SYNC_KEY=' "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env" && rec $P "B7 TIDAL_SYNC_KEY gone from all three" FAIL "still present" || rec $P "B7 TIDAL_SYNC_KEY gone from all three, NOTES_PASSWORD from Notes" PASS "$(grep -c '^NOTES_PASSWORD=' "$ROOT/etc/notes.env") NOTES_PASSWORD lines left"
  eq $P "B7 env files keep owner and mode" "$MODES_BEFORE" "$(stat -c '%a %U:%G' "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env" | tr '\n' ';')" || true
  local tm nm gm; tm=$(mark tidal); nm=$(mark notes); gm=$(mark getflashed)
  SVC restart tidal; ready tidal || { rec $P "B7 Tidal restarts" FAIL "$(tail -3 "$RUN/tidal.log" | tr '\n' '|')"; return 1; }
  SVC restart notes; ready notes || { rec $P "B7 Notes restarts" FAIL "$(tail -3 "$RUN/notes.log" | tr '\n' '|')"; return 1; }
  SVC restart getflashed; ready getflashed || { rec $P "B7 GetFlashed restarts" FAIL "$(tail -3 "$RUN/getflashed.log" | tr '\n' '|')"; return 1; }
  rec $P "B7 restart all three" PASS "all answer"
  # the old contract is off: the old sync key does nothing now
  local code; code=$(curl -s -o /dev/null -w '%{http_code}' -m 5 -H "Authorization: Bearer $SYNC" "$T/internal/timer?app=notes")
  [ "$code" = 401 ] || [ "$code" = 503 ] && rec $P "B7 the old sync key no longer works on Tidal" PASS "HTTP $code" || rec $P "B7 old sync key refused" FAIL "HTTP $code"
  # sessions survive the restart
  H get "$J/n2.json" "$N/api/tidal" >/dev/null && rec $P "B7 Notes (his session kept): Tidal timer via grant" PASS "200" || { H app-signin "$J/t.json" "$T" "$J/n2.json" "$N" >/dev/null; H get "$J/n2.json" "$N/api/tidal" >/dev/null && rec $P "B7 Notes timer via grant (needed a new sign-in after restart)" PASS "200 after sign-in again" || rec $P "B7 Notes timer via grant" FAIL "not 200"; }
  H get "$J/g2.json" "$G/api/tidal" >/dev/null && rec $P "B7 GetFlashed (his session kept): Tidal timer via grant" PASS "200" || { H app-signin "$J/t.json" "$T" "$J/g2.json" "$G" >/dev/null; H get "$J/g2.json" "$G/api/tidal" >/dev/null && rec $P "B7 GetFlashed timer via grant (needed a new sign-in after restart)" PASS "200 after sign-in again" || rec $P "B7 GetFlashed timer via grant" FAIL "not 200"; }
  H notes-sync "$J/n2.json" "$N" 0 "$B_NID" - > "$W/b7-n.json" && eq $P "B7 Notes sync round still works (his records incl. post-switch note)" "$((B_NCOUNT + 1))" "$(jv .count < "$W/b7-n.json")" || true
  H gf-decks "$J/g2.json" "$G" > "$W/b7-g.json" && eq $P "B7 GetFlashed decks still there" "$B_GDECKS" "$(jv .decks < "$W/b7-g.json")" || true
  sleep 20
  local bn bg bt
  bt=$(trouble tidal "$tm"); bn=$(trouble notes "$nm"); bg=$(trouble getflashed "$gm")
  [ -z "$bt" ] && rec $P "B7 Tidal journal clean after 20 s" PASS "" || rec $P "B7 Tidal journal" FAIL "$bt"
  [ -z "$bn" ] && rec $P "B7 Notes journal clean after 20 s (a background round on grants)" PASS "" || rec $P "B7 Notes journal" FAIL "$bn"
  [ -z "$bg" ] && rec $P "B7 GetFlashed journal clean after 20 s (a background round on grants)" PASS "" || rec $P "B7 GetFlashed journal" FAIL "$bg"
  return 0
}

# ---------------------------------------------------------------- phase 6: the way back (plan B9), then the old code
extract_blocks() { # the three heredoc blocks of B9, in plan order (Tidal, Notes, GetFlashed), two leading spaces taken off
  awk -v dir="$W" '
    /^  bash -euo pipefail <<.EOF.$/ { n++; f = sprintf("%s/block%d.raw", dir, n); inb = 1 }
    inb { sub(/^  /, ""); print > f }
    inb && /^EOF$/ { inb = 0; close(f) }
  ' "$PLAN"
  local i; for i in 1 2 3; do
    [ -s "$W/block$i.raw" ] || return 1
    sed -e "s#/opt/node24/bin/node#@@NODE@@#g" -e "s#/root/backups#$ROOT/root/backups#g" -e "s#/var/lib/#$ROOT/var/lib/#g" -e "s#/etc/#$ROOT/etc/#g" -e "s#/opt/#$ROOT/opt/#g" -e "s#@@NODE@@#$NODE#g" "$W/block$i.raw" > "$W/block$i.sh"
  done
}
run_block() { # run_block <n> <name>
  PATH="$STUBS/bin:$PATH" bash "$W/block$1.sh" > "$LOGS/b9-$2.txt" 2>&1; echo $? > "$W/b9-$2.rc"
  # the blocks print names only; mask the root path in what is kept
  sed -i "s#$ROOT#<standin>#g" "$LOGS/b9-$2.txt"
  return "$(cat "$W/b9-$2.rc")"
}
phase_wayback() {
  local P=wayback J="$W/jars"
  . "$W/pw.env"
  say "B9 way back"
  WB_T=$(mark tidal); WB_N=$(mark notes); WB_G=$(mark getflashed)
  extract_blocks && rec $P "B9 blocks taken from the plan file and rewritten (/opt, /var/lib, /etc, /root/backups, node)" PASS "3 blocks" || { rec $P "B9 blocks extracted" FAIL "could not find three blocks in the plan"; return 1; }
  local tm nm gm
  # Tidal
  case "$DEPLOYED_FLAGS" in *tidal*)
    tm=$(mark tidal)
    run_block 1 tidal; eq $P "B9 Tidal block exit code" 0 "$(cat "$W/b9-tidal.rc")" || { tail -5 "$LOGS/b9-tidal.txt"; }
    rec $P "B9 Tidal block output (names only)" PASS "$(grep -E 'restored|already|backup|active' "$LOGS/b9-tidal.txt" | sed 's#/[^ ]*/##g' | tr '\n' ';' | cut -c1-300)"
    ;;
    *) rec $P "B9 Tidal block" PASS "not needed: Tidal was never deployed" ;; esac
  case "$DEPLOYED_FLAGS" in *notes*)
    run_block 2 notes; eq $P "B9 Notes block exit code" 0 "$(cat "$W/b9-notes.rc")" || { tail -5 "$LOGS/b9-notes.txt"; }
    rec $P "B9 Notes block output (names only)" PASS "$(grep -E 'restored|already|backup|admin folder|active' "$LOGS/b9-notes.txt" | sed 's#/[^ ]*/##g' | tr '\n' ';' | cut -c1-300)"
    ;;
    *) rec $P "B9 Notes block" PASS "not needed: Notes was never deployed" ;; esac
  case "$DEPLOYED_FLAGS" in *getflashed*)
    run_block 3 getflashed; eq $P "B9 GetFlashed block exit code" 0 "$(cat "$W/b9-getflashed.rc")" || { tail -5 "$LOGS/b9-getflashed.txt"; }
    rec $P "B9 GetFlashed block output (names only)" PASS "$(grep -E 'restored|already|backup|active' "$LOGS/b9-getflashed.txt" | sed 's#/[^ ]*/##g' | tr '\n' ';' | cut -c1-300)"
    ;;
    *) rec $P "B9 GetFlashed block" PASS "not needed: GetFlashed was never deployed" ;; esac
  # B9 text says: run npm ci before the start only if B4 ran it. The lock file is the live one, so it did not run.
  [ "${GF_LOCK_CHANGED:-0}" = 0 ] && rec $P "B9 GetFlashed: npm ci not needed (B4 ran none: lock file equals live)" PASS "node_modules are the live ones"
  return 0
}

phase_verify_old() {
  local P=oldagain J="$W/jars"
  . "$W/pw.env"
  say "The old code again, on the data after the way back"
  rm -f "$J"/*.json
  for s in tidal notes getflashed; do SVC is-active --quiet $s && rec $P "old $s is running after its B9 block" PASS "active" || rec $P "old $s is running after its B9 block" FAIL "not active: $(tail -3 "$RUN/$s.log" | tr '\n' '|')"; done
  ready tidal && ready notes && ready getflashed || { rec $P "the three old servers answer" FAIL "one does not"; return 1; }
  # code is the old code
  local app bk f diffs
  for app in tidal notes getflashed; do
    case "$DEPLOYED_FLAGS" in *"$app"*) ;; *) continue ;; esac
    bk=$(cat "$W/backup-$app.txt"); diffs=0
    while IFS= read -r f; do cmp -s "$bk/$f" "$ROOT/opt/$app/$f" || { diffs=$((diffs + 1)); echo "differs: $app/$f"; }; done < <(cd "$bk" && find . -type f ! -name .env | sed 's#^\./##')
    [ $diffs = 0 ] && rec $P "$app code equals its pre-deploy backup (every backed-up file identical)" PASS "$(cd "$bk" && find . -type f | wc -l) files" || rec $P "$app code equals its backup" FAIL "$diffs files differ"
  done
  [ -e "$ROOT/opt/notes/deploy/notes-set-password" ] && [ ! -e "$ROOT/etc/systemd/system/notes.service.d/accounts.conf" ] && rec $P "Notes: notes-set-password back, drop-in removed" PASS "" || rec $P "Notes: set-password back, drop-in removed" FAIL "not as expected"
  [ -e "$ROOT/opt/getflashed/lib/passwords.js" ] && [ -e "$ROOT/opt/getflashed/scripts/reset-password.js" ] && rec $P "GetFlashed: lib/passwords.js and scripts/reset-password.js back" PASS "" || rec $P "GetFlashed old files back" FAIL "missing"
  local after_names; after_names="$(envnames "$ROOT/etc/tidal.env")| $(envnames "$ROOT/etc/notes.env")| $(envnames "$ROOT/opt/getflashed/.env")"
  for f in "$ROOT/etc/tidal.env:TIDAL_SYNC_KEY" "$ROOT/etc/notes.env:TIDAL_SYNC_KEY" "$ROOT/etc/notes.env:NOTES_PASSWORD" "$ROOT/opt/getflashed/.env:TIDAL_SYNC_KEY"; do
    grep -q "^${f#*:}=" "${f%%:*}" && rec $P "$(basename "${f%%:*}") has ${f#*:} again" PASS "" || rec $P "$(basename "${f%%:*}") has ${f#*:} again" FAIL "missing"
  done
  note "Env names left in the stand-in files after the way back (not removed by B9, ignored by the old code): tidal.env: $(comm -13 <(echo "$ENV_BEFORE" | cut -d'|' -f1 | tr ' ' '\n' | sort) <(envnames "$ROOT/etc/tidal.env" | tr ' ' '\n' | sort) | tr '\n' ' ')notes.env: $(comm -13 <(echo "$ENV_BEFORE" | cut -d'|' -f2 | tr ' ' '\n' | sort) <(envnames "$ROOT/etc/notes.env" | tr ' ' '\n' | sort) | tr '\n' ' ')getflashed .env: $(comm -13 <(echo "$ENV_BEFORE" | cut -d'|' -f3 | tr ' ' '\n' | sort) <(envnames "$ROOT/opt/getflashed/.env" | tr ' ' '\n' | sort) | tr '\n' ' ')."
  eq $P "env files keep owner and mode after the way back" "$MODES_BEFORE" "$(stat -c '%a %U:%G' "$ROOT/etc/tidal.env" "$ROOT/etc/notes.env" "$ROOT/opt/getflashed/.env" | tr '\n' ';')" || true

  # Tidal
  H tidal-version "$ROOT/var/lib/tidal/tidal.db" > "$W/tv2.json"
  eq $P "Tidal: database back at schema version" 1 "$(jv .version < "$W/tv2.json")" || true
  rec $P "Tidal: tables after the way back" PASS "$(jv '.tables|join(" ")' < "$W/tv2.json")"
  H tidal-login "$J/t.json" "$T" nathaniel "$TPW" > /dev/null && rec $P "old Tidal: sign-in with the copy password works" PASS "" || rec $P "old Tidal sign-in with the copy password" FAIL "refused"
  H tidal-state "$J/t.json" "$T" > "$W/s9t.json"
  eq $P "old Tidal: nathaniel's session count = baseline + the hand-added one" "$((B_SESS + 1))" "$(jv .sessions < "$W/s9t.json")" || true
  eq $P "old Tidal: total seconds = baseline + 600" "$((B_SECS + 600))" "$(jv .totalSeconds < "$W/s9t.json")" || true
  eq $P "old Tidal: subjects and exams as before" "$B_SUBJ/$B_TEXAMS" "$(jv '"\(.subjects)/\(.exams)"' < "$W/s9t.json")" || true
  H tidal-login "$J/t2.json" "$T" rehearsal2 "$TPW2" > /dev/null && rec $P "old Tidal: the second account still signs in (accounts kept)" PASS "" || rec $P "old Tidal: second account" FAIL "refused"
  # Notes
  H notes-old-login "$J/n.json" "$N" "$NPW" > /dev/null && rec $P "old Notes: sign-in with NOTES_PASSWORD works" PASS "" || rec $P "old Notes: sign-in with NOTES_PASSWORD" FAIL "refused"
  H notes-sync "$J/n.json" "$N" 0 - - > "$W/s9n.json"
  eq $P "old Notes: server id is the baseline one" "$B_NID" "$(jv .id < "$W/s9n.json")" || true
  eq $P "old Notes: records through sync = baseline + post-switch note" "$((B_NCOUNT + 1))" "$(jv .count < "$W/s9n.json")" || true
  jq -e --arg id "note:$POST_NOTE" '.ids|index($id)' < "$W/s9n.json" >/dev/null 2>&1 && rec $P "old Notes: the post-switch note is in the store" PASS "$POST_NOTE" || rec $P "old Notes: the post-switch note is in the store" FAIL "not found"
  jq -e --arg id "note:$SECOND_NOTE" '.ids|index($id)' < "$W/s9n.json" >/dev/null 2>&1 && rec $P "old Notes: the second account's note is NOT in his store" FAIL "found" || rec $P "old Notes: the second account's note is NOT in his store (sync)" PASS "absent"
  H notes-compare "$W/base-notes.json" "$ROOT/var/lib/notes" > "$W/c9.json"
  local pf; pf=$(H record-file note "$POST_NOTE" | jv .file)
  eq $P "old Notes: files changed/removed vs baseline" "0/0" "$(jv '"\(.changed)/\(.removed)"' < "$W/c9.json")" || true
  eq $P "old Notes: files added vs baseline = exactly the post-switch note's record" "[\"$pf\"]" "$(jq -c '.addedFiles' < "$W/c9.json")" || true
  eq $P "old Notes: record files = baseline + 1; asset files and summaries = baseline" "$((B_NREC + 1))/$B_NASSET/$B_NSUM" "$(jv '"\(.records)/\(.assetFiles)/\(.summaries)"' < "$W/c9.json")" || true
  grep -rl "$SECOND_NOTE" "$ROOT/var/lib/notes/records" >/dev/null 2>&1 && rec $P "old Notes: second account's note not in the original records folder" FAIL "found on disk" || rec $P "old Notes: second account's note not in the original records folder" PASS "absent on disk"
  # GetFlashed
  H gf-old-login "$J/g.json" "$G" nathaniel "$GPW" > /dev/null && rec $P "old GetFlashed: sign-in with the copy password works" PASS "" || rec $P "old GetFlashed sign-in with the copy password" FAIL "refused"
  H gf-compare "$W/base-gf.json" "$ROOT/var/lib/getflashed/data.db" > "$W/c9g.json"
  eq $P "old GetFlashed: tables that differ from baseline = reviews, cards, decks only (users, exams, settings, the rest identical)" "cards,decks,reviews" "$(jq -r 'keys|join(",")' < "$W/c9g.json")" || true
  eq $P "old GetFlashed: reviews rows added/changed/removed" "1/0/0" "$(jv '(.reviews // {added:[],changed:[],removed:[]}) | "\(.added|length)/\(.changed|length)/\(.removed|length)"' < "$W/c9g.json")" || true
  eq $P "old GetFlashed: cards added/changed/removed (the reviewed card only)" "0/1/0" "$(jv '(.cards // {added:[],changed:[],removed:[]}) | "\(.added|length)/\(.changed|length)/\(.removed|length)"' < "$W/c9g.json")" || true
  eq $P "old GetFlashed: decks added/changed/removed (its deck's last_studied only)" "0/1/0" "$(jv '(.decks // {added:[],changed:[],removed:[]}) | "\(.added|length)/\(.changed|length)/\(.removed|length)"' < "$W/c9g.json")" || true
  sqlite3 "file:$ROOT/var/lib/getflashed/data.db?mode=ro" "select count(*) from reviews where client_id='$POST_CLIENT' and card_id='$REV_CARD'" | grep -q '^1$' && rec $P "old GetFlashed: the post-switch review row is there (card $REV_CARD, client id $POST_CLIENT)" PASS "" || rec $P "old GetFlashed: the post-switch review row" FAIL "missing"
  eq $P "old GetFlashed: reviews total" "$((B_GREV + 1))" "$(sqlite3 "file:$ROOT/var/lib/getflashed/data.db?mode=ro" 'select count(*) from reviews')" || true
  H gf-decks "$J/g.json" "$G" > "$W/s9g.json"
  eq $P "old GetFlashed: decks and exams through the API as baseline" "$B_GDECKS/$B_GEXAMS" "$(jv '"\(.decks)/\(.exams)"' < "$W/s9g.json")" || true
  H notes-sync "$J/n.json" "$N" "$((B_NSEQ + 1))" "$B_NID" - > "$W/s9n2.json" && eq $P "old Notes: a device that last synced after the switch (since=$((B_NSEQ + 1)), same server id) is not reset" "200/0" "$(jv '"\(.status)/\(.count)"' < "$W/s9n2.json")" || rec $P "old Notes: a device synced after the switch is not reset" FAIL "$(head -c 200 "$W/s9n2.json")"
  # Sync with old Tidal again through TIDAL_SYNC_KEY
  H get "$J/n.json" "$N/api/tidal" >/dev/null && rec $P "old Notes syncs with old Tidal again (TIDAL_SYNC_KEY put back)" PASS "timer proxy 200" || rec $P "old Notes syncs with old Tidal again" FAIL "not 200"
  H get "$J/g.json" "$G/api/tidal" >/dev/null && rec $P "old GetFlashed syncs with old Tidal again (TIDAL_SYNC_KEY put back)" PASS "timer proxy 200" || rec $P "old GetFlashed syncs with old Tidal again" FAIL "not 200"
  local nm gm; nm=$(grep -c . "$RUN/notes.log"); gm=$(grep -c . "$RUN/getflashed.log")
  sleep 20
  local bn bg
  bn=$(tail -n +$((nm + 1)) "$RUN/notes.log" | grep -iE 'could not sync|error' | head -3 | tr '\n' '|'); bg=$(tail -n +$((gm + 1)) "$RUN/getflashed.log" | grep -iE 'could not|error|fail' | head -3 | tr '\n' '|')
  local jt; jt=$(trouble tidal "$WB_T")
  [ -z "$jt" ] && rec $P "old Tidal journal clean since the way back" PASS "no error lines" || rec $P "old Tidal journal since the way back" FAIL "$jt"
  [ -z "$bn" ] && rec $P "old Notes background round after the way back: no error logged (20 s)" PASS "" || rec $P "old Notes background round" FAIL "$bn"
  [ -z "$bg" ] && rec $P "old GetFlashed background round after the way back: no error logged (20 s)" PASS "" || rec $P "old GetFlashed background round" FAIL "$bg"
  return 0
}

# ---------------------------------------------------------------- phase 7: the keys script keeps owner and mode on another group's file
phase_modes() {
  local P=modes d="$W/modes"
  say "Owner and mode on a file of another group"
  rm -rf "$d"; mkdir -m 700 "$d"
  local mygroups; mygroups=$(id -G)
  sqlite3 "$d/tidal.db" "create table users(id text, role text); insert into users values ('9e94a016-6c89-4bbf-bbad-7dba31aee577','admin');"
  printf 'TIDAL_SYNC_KEY=%s\nTIDAL_PASSWORD=x\n' "$(H random 32)" > "$d/tidal.env"
  printf 'NOTES_PASSWORD=x\nTIDAL_SYNC_KEY=%s\n' "$(H random 32)" > "$d/notes.env"
  printf 'SESSION_SECRET=x\nTIDAL_SYNC_KEY=%s\n' "$(H random 32)" > "$d/gf.env"
  chmod 600 "$d/tidal.env"; chmod 660 "$d/notes.env"; chmod 640 "$d/gf.env"
  local g other=""
  for g in $mygroups; do [ "$g" != "$(id -g)" ] && other="$g"; done
  [ -n "$other" ] && chgrp "$other" "$d/gf.env"
  local before after
  before=$(stat -c '%a %u:%g' "$d/tidal.env" "$d/notes.env" "$d/gf.env" | tr '\n' ';')
  env TIDAL_ENV_FILE="$d/tidal.env" NOTES_ENV_FILE="$d/notes.env" GETFLASHED_ENV_FILE="$d/gf.env" TIDAL_DB_FILE="$d/tidal.db" NODE_BIN="$NODE" BACKUP_ROOT="$d/backups" bash -s < "$KEYS" > "$d/out.txt" 2>&1
  env TIDAL_ENV_FILE="$d/tidal.env" NOTES_ENV_FILE="$d/notes.env" GETFLASHED_ENV_FILE="$d/gf.env" TIDAL_DB_FILE="$d/tidal.db" NODE_BIN="$NODE" BACKUP_ROOT="$d/backups" bash -s -- --finish < "$KEYS" >> "$d/out.txt" 2>&1
  after=$(stat -c '%a %u:%g' "$d/tidal.env" "$d/notes.env" "$d/gf.env" | tr '\n' ';')
  eq $P "keys script and --finish keep each file's mode and owner:group (modes 600, 660, 640)" "$before" "$after" || true
  if [ -n "$other" ]; then rec $P "a file whose group is not the user's primary group" PASS "group $other kept"
  else rec $P "a file whose group is not the user's primary group" PASS "not testable: this user has only group $(id -g); a different owner or group needs root"; note "Not testable as a normal user: a file owned by another user or another group (chown needs root; this user belongs to the single group $(id -gn)). What was tested: three files with modes 600, 660 and 640, owner and group kept, and the 640 .env in the stand-in; the script copies owner and mode with chown/chmod --reference onto the temp file, which as root also covers a different owner or group."; fi
  rm -rf "$d"
  return 0
}

# ---------------------------------------------------------------- main
main() {
  phase_prepare || { rec abort "prepare" FAIL "stopped before the stand-in was built"; return; }
  phase_standin || { rec abort "stand-in" FAIL "stopped while building the stand-in"; return; }
  phase_old || { rec abort "old versions" FAIL "stopped; nothing was switched"; return; }
  local ok=1
  phase_switch || ok=0
  [ $ok = 1 ] && { phase_after || ok=0; }
  [ $ok = 1 ] && { phase_finish || ok=0; }
  [ $ok = 0 ] && { rec abort "forward steps" FAIL "a step failed; running the way back as far as it goes"; note "A forward step failed; the way back ran afterwards from whatever state it was in."; }
  if [ "$SWITCH_STARTED" = 1 ]; then
    phase_wayback && phase_verify_old
  fi
  phase_modes
}
main
exit $((FAILS > 0))
