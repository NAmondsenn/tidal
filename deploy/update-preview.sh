#!/usr/bin/env bash
# Builds the page here and puts it on the LAN preview copy of Tidal (the `tidal-next` unit on the websites container).
# Run it on the build machine from a clean checkout of the branch to preview:
#
#   deploy/update-preview.sh
#
# It never touches the preview's data (/var/lib/tidal-next), only the code in /opt/tidal-next.
set -euo pipefail

# Where the preview lives. Override any of these from the environment.
PREVIEW_HOST="${PREVIEW_HOST:-websites}"            # an SSH alias for root on the host that runs the preview
PREVIEW_DIR="${PREVIEW_DIR:-/opt/tidal-next}"       # the code, replaced on every update
PREVIEW_UNIT="${PREVIEW_UNIT:-tidal-next}"          # the systemd unit that runs it
PREVIEW_URL="${PREVIEW_URL:-http://127.0.0.1:8791/api/preview}"   # as the host itself reaches it
PREVIEW_WAIT="${PREVIEW_WAIT:-20}"                  # seconds to wait for it to answer 200

# The update empties "$PREVIEW_DIR/dist" on the host, so a blank directory would aim it at /dist.
if [ -z "$PREVIEW_DIR" ]; then
  echo "PREVIEW_DIR is empty. Set it to the preview's code directory (by default /opt/tidal-next)." >&2
  exit 1
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."
LOCK_HASH_FILE=.preview-lock-hash                   # git-ignored: the package-lock.json the last run installed from

# Never preview work that is not committed: the commit printed at the end must be what is running.
if [ -n "$(git status --porcelain)" ]; then
  echo "The working tree is not clean. Commit or stash first, so the preview matches a commit." >&2
  exit 1
fi

# node and npm live in ~/tools/node/bin on the build machine. One already on the PATH wins.
if ! command -v npm >/dev/null 2>&1; then
  export PATH="$HOME/tools/node/bin:$PATH"
fi

# Install only when package-lock.json has changed since the last run (or there is nothing installed yet).
lock_hash="$(sha256sum package-lock.json | cut -d' ' -f1)"
if [ ! -d node_modules ] || [ "$(cat "$LOCK_HASH_FILE" 2>/dev/null || true)" != "$lock_hash" ]; then
  echo "Installing (package-lock.json changed)..."
  nice -n 19 timeout 600 npm ci
  echo "$lock_hash" > "$LOCK_HASH_FILE"
fi

echo "Building..."
nice -n 19 timeout 600 npm run build

# On the host: empty the old build (tar only adds, so files a build no longer makes would pile up), unpack, hand the files to
# root, restart, then wait for the preview to answer 200. Only dist is emptied: server, shared and deploy are replaced file by file.
remote_script="
set -e
[ -n '$PREVIEW_DIR' ] || { echo 'PREVIEW_DIR is empty.' >&2; exit 1; }
rm -rf -- '$PREVIEW_DIR/dist'
tar -x -C '$PREVIEW_DIR'
chown -R root:root '$PREVIEW_DIR'
systemctl restart '$PREVIEW_UNIT'
for _ in \$(seq 1 '$PREVIEW_WAIT'); do
  if [ \"\$(curl -s -o /dev/null -w '%{http_code}' '$PREVIEW_URL')\" = 200 ]; then exit 0; fi
  sleep 1
done
exit 1
"

echo "Copying to $PREVIEW_HOST:$PREVIEW_DIR and restarting $PREVIEW_UNIT..."
if tar -c dist server shared deploy package.json | ssh "$PREVIEW_HOST" "$remote_script"; then
  echo "Preview updated to $(git log -1 --format='%h %s')"
else
  echo "The preview did not answer 200 within ${PREVIEW_WAIT}s. Last 20 lines of its log:" >&2
  ssh "$PREVIEW_HOST" "journalctl -u '$PREVIEW_UNIT' -n 20 --no-pager" >&2 || true
  exit 1
fi
