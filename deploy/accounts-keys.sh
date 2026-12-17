#!/usr/bin/env bash
# Sets up the settings Tidal, Notes and GetFlashed need to talk to each other for accounts (step B1 of the switch-over plan,
# docs/superpowers/plans/2026-12-17-accounts-switch-over.md). Run it on CT 105 as root:
#
#   ./accounts-keys.sh            make the keys and write the settings (nothing is restarted)
#   ./accounts-keys.sh --finish   step B7: remove the old shared sync key from all three files, and Notes' old password
#
# Before it changes anything it copies the three files to /root/backups/env-before-accounts-<stamp>/ (mode 600; --finish uses
# env-before-finish-<stamp>). It only changes a file when something in it has to change, so running it again changes nothing
# and makes no new backup. Every other line, and each file's owner and mode, stay as they are.
#
# It prints names and "set", "already set" or "removed", never a value.
#
# Files and tools can be pointed elsewhere with environment variables (the tests do): TIDAL_ENV_FILE, NOTES_ENV_FILE,
# GETFLASHED_ENV_FILE, TIDAL_DB_FILE, NODE_BIN, BACKUP_ROOT.
set -Eeuo pipefail
umask 077

TIDAL_ENV_FILE="${TIDAL_ENV_FILE:-/etc/tidal.env}"
NOTES_ENV_FILE="${NOTES_ENV_FILE:-/etc/notes.env}"
GETFLASHED_ENV_FILE="${GETFLASHED_ENV_FILE:-/opt/getflashed/.env}"
TIDAL_DB_FILE="${TIDAL_DB_FILE:-/var/lib/tidal/tidal.db}"
NODE_BIN="${NODE_BIN:-/opt/node24/bin/node}"
BACKUP_ROOT="${BACKUP_ROOT:-/root/backups}"

TIDAL_PUBLIC="https://tidal.amondsen.uk"
NOTES_PUBLIC="https://notes.amondsen.uk"
FLASHCARDS_PUBLIC="https://flashcards.amondsen.uk"

fail() { echo "accounts-keys: $*" >&2; exit 1; }
LEFTOVER=""   # a temp file being written beside an env file, removed if the script stops half way
trap '[ -z "$LEFTOVER" ] || rm -f "$LEFTOVER"' EXIT
trap 'rc=$?; echo "accounts-keys: stopped (exit $rc) at line $LINENO. A file is only ever replaced whole; run it again to finish." >&2; exit $rc' ERR

MODE=keys
case "${1:-}" in
  '') ;;
  --finish) MODE=finish ;;
  *) echo "Usage: $0 [--finish]" >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "Usage: $0 [--finish]" >&2; exit 2; }

for f in "$TIDAL_ENV_FILE" "$NOTES_ENV_FILE" "$GETFLASHED_ENV_FILE"; do
  [ -f "$f" ] && [ -r "$f" ] && [ -w "$f" ] || fail "cannot read and write $f"
done

# ---- Reading and writing the files (values only ever live in shell variables) ----

# The value of NAME in a file: the last NAME= line, without surrounding quotes. Empty if absent or blank.
get_var() {
  local file="$1" name="$2" line value=""
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in "$name="*) value="${line#"$name="}" ;; esac
  done < "$file"
  value="${value%$'\r'}"
  case "$value" in
    \"*\") value="${value#\"}"; value="${value%\"}" ;;
    \'*\') value="${value#\'}"; value="${value%\'}" ;;
  esac
  printf '%s' "$value"
}

# Rewrites a file through a temp file beside it that gets the original's owner and mode, then renames it over the original.
# Reads the new lines from the array named in $2.
replace_file() {
  local file="$1" tmp
  local -n new_lines="$2"
  tmp="$(mktemp "$file.new.XXXXXX")"
  LEFTOVER="$tmp"
  chmod --reference="$file" "$tmp"
  chown --reference="$file" "$tmp"
  if [ "${#new_lines[@]}" -gt 0 ]; then printf '%s\n' "${new_lines[@]}" > "$tmp"; fi
  mv -f "$tmp" "$file"
  LEFTOVER=""
}

# Sets NAME=value in a file: the last NAME= line is replaced if there is one (it is blank, or this is not called), else appended.
set_var() {
  local file="$1" name="$2" value="$3" i last=-1
  local -a current=()
  mapfile -t current < "$file"
  for i in "${!current[@]}"; do
    case "${current[$i]}" in "$name="*) last=$i ;; esac
  done
  if [ "$last" -ge 0 ]; then current[$last]="$name=$value"; else current+=("$name=$value"); fi
  replace_file "$file" current
}

# Removes every NAME= line from a file.
remove_var() {
  local file="$1" name="$2" line
  local -a kept=()
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in "$name="*) ;; *) kept+=("$line") ;; esac
  done < "$file"
  replace_file "$file" kept
}

label() {
  case "$1" in
    "$TIDAL_ENV_FILE") echo "Tidal" ;;
    "$NOTES_ENV_FILE") echo "Notes" ;;
    *) echo "GetFlashed" ;;
  esac
}

backup_files() {
  local dir="$BACKUP_ROOT/$1-$(date +%Y%m%d-%H%M%S)" n=1
  mkdir -p "$BACKUP_ROOT"
  while [ -e "$dir" ]; do n=$((n + 1)); dir="$BACKUP_ROOT/$1-$(date +%Y%m%d-%H%M%S)-$n"; done
  mkdir "$dir"
  chmod 700 "$dir"
  local f
  for f in "$TIDAL_ENV_FILE" "$NOTES_ENV_FILE" "$GETFLASHED_ENV_FILE"; do
    cp -p "$f" "$dir/$(label "$f" | tr 'A-Z' 'a-z').env"
    chmod 600 "$dir/$(label "$f" | tr 'A-Z' 'a-z').env"
  done
  echo "Backup of the three files: $dir (mode 600)"
}

# ---- --finish ----
if [ "$MODE" = finish ]; then
  # Each entry: file|name
  PLAN=("$TIDAL_ENV_FILE|TIDAL_SYNC_KEY" "$NOTES_ENV_FILE|TIDAL_SYNC_KEY" "$NOTES_ENV_FILE|NOTES_PASSWORD" "$GETFLASHED_ENV_FILE|TIDAL_SYNC_KEY")
  need=0
  for e in "${PLAN[@]}"; do
    grep -q "^${e#*|}=" "${e%%|*}" && need=1
  done
  if [ "$need" = 0 ]; then
    for e in "${PLAN[@]}"; do echo "$(label "${e%%|*}"): ${e#*|} not present"; done
    echo "Nothing to remove, nothing changed, no backup made."
    exit 0
  fi
  backup_files env-before-finish
  for e in "${PLAN[@]}"; do
    f="${e%%|*}"; n="${e#*|}"
    if grep -q "^$n=" "$f"; then remove_var "$f" "$n"; echo "$(label "$f"): $n removed"; else echo "$(label "$f"): $n not present"; fi
  done
  echo "Done. Restart the three services for it to take effect (this script restarts nothing)."
  exit 0
fi

# ---- Keys mode: decide everything first, change nothing until it all checks out ----

# The admin's account id, read-only. There must be exactly one admin.
ADMIN_ID="$("$NODE_BIN" --no-warnings -e '
  const { DatabaseSync } = require("node:sqlite")
  const db = new DatabaseSync(process.argv[1], { readOnly: true })
  const rows = db.prepare("SELECT id FROM users WHERE role = ?").all("admin")
  db.close()
  if (rows.length !== 1) { console.error("expected exactly one admin account in tidal.db, found " + rows.length); process.exit(1) }
  process.stdout.write(String(rows[0].id))
' "$TIDAL_DB_FILE")" || fail "could not read the admin account from $TIDAL_DB_FILE"
[[ "$ADMIN_ID" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || fail "the admin's id in tidal.db is not a lowercase UUID"

# A key is made only when no file has it yet. If one file has it and its partner does not, the partner gets the same one.
# Two files holding different values is a mistake to fix by hand.
shared_key() {  # $1 = file A, name A, file B, name B -> prints the value to use (made if neither has one)
  local a b
  a="$(get_var "$1" "$2")"; b="$(get_var "$3" "$4")"
  if [ -n "$a" ] && [ -n "$b" ] && [ "$a" != "$b" ]; then fail "$2 in $(label "$1") and $4 in $(label "$3") differ; fix that by hand first"; fi
  if [ -n "$a" ]; then printf '%s' "$a"; elif [ -n "$b" ]; then printf '%s' "$b"; else openssl rand -hex 32; fi
}
NOTES_KEY="$(shared_key "$TIDAL_ENV_FILE" TIDAL_NOTES_KEY "$NOTES_ENV_FILE" TIDAL_APP_KEY)"
FLASH_KEY="$(shared_key "$TIDAL_ENV_FILE" TIDAL_FLASHCARDS_KEY "$GETFLASHED_ENV_FILE" TIDAL_APP_KEY)"
SUMMARY="$(shared_key "$NOTES_ENV_FILE" SUMMARY_KEY "$GETFLASHED_ENV_FILE" SUMMARY_KEY)"
for v in "$NOTES_KEY" "$FLASH_KEY" "$SUMMARY"; do
  [ "${#v}" -ge 32 ] || fail "a key already in a file is shorter than 32 characters; fix that by hand first"
done
[ "$NOTES_KEY" != "$FLASH_KEY" ] || fail "the Notes key and the GetFlashed key are the same; fix that by hand first"
OLD_SYNC="$(get_var "$TIDAL_ENV_FILE" TIDAL_SYNC_KEY)"
if [ -n "$OLD_SYNC" ]; then
  for k in "$NOTES_KEY" "$FLASH_KEY" "$SUMMARY"; do
    [ "$k" != "$OLD_SYNC" ] || fail "a key equals TIDAL_SYNC_KEY; fix that by hand first"
  done
fi
# An admin id already there must be the one Tidal has.
for f in "$NOTES_ENV_FILE" "$GETFLASHED_ENV_FILE"; do
  have="$(get_var "$f" TIDAL_ADMIN_ACCOUNT_ID)"
  [ -z "$have" ] || [ "$have" = "$ADMIN_ID" ] || fail "TIDAL_ADMIN_ACCOUNT_ID in $(label "$f") is not the admin account in tidal.db; fix that by hand first"
done

# What to write: file|name|value, for the ones not set. Values stay in this array, in this process.
TODO=()
want() {  # file name value
  [ -n "$(get_var "$1" "$2")" ] || TODO+=("$1|$2|$3")
}
want "$TIDAL_ENV_FILE" TIDAL_NOTES_URL "$NOTES_PUBLIC"
want "$TIDAL_ENV_FILE" TIDAL_FLASHCARDS_URL "$FLASHCARDS_PUBLIC"
want "$TIDAL_ENV_FILE" TIDAL_NOTES_KEY "$NOTES_KEY"
want "$TIDAL_ENV_FILE" TIDAL_FLASHCARDS_KEY "$FLASH_KEY"
want "$NOTES_ENV_FILE" TIDAL_PUBLIC_URL "$TIDAL_PUBLIC"
want "$NOTES_ENV_FILE" TIDAL_APP_KEY "$NOTES_KEY"
want "$NOTES_ENV_FILE" TIDAL_ADMIN_ACCOUNT_ID "$ADMIN_ID"
want "$NOTES_ENV_FILE" SUMMARY_KEY "$SUMMARY"
want "$GETFLASHED_ENV_FILE" TIDAL_PUBLIC_URL "$TIDAL_PUBLIC"
want "$GETFLASHED_ENV_FILE" TIDAL_APP_KEY "$FLASH_KEY"
want "$GETFLASHED_ENV_FILE" TIDAL_ADMIN_ACCOUNT_ID "$ADMIN_ID"
want "$GETFLASHED_ENV_FILE" SUMMARY_KEY "$SUMMARY"

if [ "${#TODO[@]}" -gt 0 ]; then backup_files env-before-accounts; fi

NAMES=(
  "$TIDAL_ENV_FILE|TIDAL_NOTES_URL" "$TIDAL_ENV_FILE|TIDAL_FLASHCARDS_URL" "$TIDAL_ENV_FILE|TIDAL_NOTES_KEY" "$TIDAL_ENV_FILE|TIDAL_FLASHCARDS_KEY"
  "$NOTES_ENV_FILE|TIDAL_PUBLIC_URL" "$NOTES_ENV_FILE|TIDAL_APP_KEY" "$NOTES_ENV_FILE|TIDAL_ADMIN_ACCOUNT_ID" "$NOTES_ENV_FILE|SUMMARY_KEY"
  "$GETFLASHED_ENV_FILE|TIDAL_PUBLIC_URL" "$GETFLASHED_ENV_FILE|TIDAL_APP_KEY" "$GETFLASHED_ENV_FILE|TIDAL_ADMIN_ACCOUNT_ID" "$GETFLASHED_ENV_FILE|SUMMARY_KEY"
)
for e in "${NAMES[@]}"; do
  f="${e%%|*}"; n="${e#*|}"; status="already set"
  for t in "${TODO[@]}"; do
    [ "${t%%|*}" = "$f" ] || continue
    rest="${t#*|}"
    [ "${rest%%|*}" = "$n" ] || continue
    set_var "$f" "$n" "${rest#*|}"
    status="set"
  done
  echo "$(label "$f"): $n $status"
done
if [ "${#TODO[@]}" = 0 ]; then echo "Nothing to change, no backup made."; else echo "Done. Nothing was restarted."; fi
