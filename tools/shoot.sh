#!/usr/bin/env bash
# Turns island shots (SVGs, from tools/island-shots.test.ts) into PNGs beside them, one at a time, with the headless
# Chromium that Playwright installed. Each PNG is the SVG's viewBox size (440 by 340 for a frame, the whole grid for a
# contact sheet). An SVG whose PNG is newer is skipped, so after a fix only the shots written again are taken again.
#
#   tools/shoot.sh .superpowers/sdd/2026-12-17-tidal-every-upgrade-visible/shots            # every SVG there
#   tools/shoot.sh .superpowers/sdd/2026-12-17-tidal-every-upgrade-visible/shots frost-0.svg # just these
#   SHOOT_SCALE=2 tools/shoot.sh <dir> frost-9.svg   # twice the size, for a close look (a frame only: it has no width)
#
# Then look at a PNG with the Read tool. The build machine has two cores: this waits while the load is 3 or more (saying so once, and
# giving up after 10 minutes), and each shot runs under nice and a one-minute timeout.
set -u
CHROME="$HOME/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell"
dir="${1:?usage: tools/shoot.sh <dir> [file.svg ...]}"
shift
dir="$(cd "$dir" && pwd)"
if [ $# -gt 0 ]; then files=("$@"); else files=(); for f in "$dir"/*.svg; do [ -e "$f" ] && files+=("$(basename "$f")"); done; fi

for name in "${files[@]}"; do
  svg="$dir/$(basename "$name")"
  png="${svg%.svg}.png"
  [ -f "$svg" ] || { echo "no $svg" >&2; continue; }
  [ -f "$png" ] && [ "$png" -nt "$svg" ] && continue
  waited=0
  while [ "$(cut -d. -f1 /proc/loadavg)" -ge 3 ]; do
    [ "$waited" -eq 0 ] && echo "load is $(cut -d' ' -f1 /proc/loadavg): waiting for it to drop below 3" >&2
    if [ "$waited" -ge 600 ]; then echo "gave up: the load stayed at 3 or more for 10 minutes" >&2; exit 1; fi
    sleep 10
    waited=$((waited + 10))
  done
  read -r w h < <(grep -o 'viewBox="0 0 [0-9.]* [0-9.]*"' "$svg" | head -1 | tr -d '"' | awk -v k="${SHOOT_SCALE:-1}" '{ printf "%d %d\n", $3 * k, $4 * k }')
  nice -n 19 timeout 60 "$CHROME" --headless --no-sandbox --hide-scrollbars --disable-gpu \
    --screenshot="$png" --window-size="${w:-440},${h:-340}" "file://$svg" >/dev/null 2>&1 \
    && echo "$png" || echo "failed: $svg" >&2
done
