#!/bin/bash
# Draws one mockup on the Pi (CT 109 has no browser): ./shoot.sh <name> <layout args...>; PNG lands in shots/<name>.png
set -e
cd "$(dirname "$0")"; mkdir -p shots
name=$1; shift
python3 layout.py "$@" > "shots/$name.svg"
H=$(grep -o 'viewBox="0 0 [0-9]* [0-9]*' "shots/$name.svg" | awk '{print $4}')
printf '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}img{display:block;width:400px}</style><img src="%s.svg">' "$name" > "shots/$name.html"
R=/tmp/tidal-preview2
tar -C shots -cf - "$name.svg" "$name.html" | ssh -o BatchMode=yes pi "mkdir -p $R && tar -C $R -xf -"
ssh -o BatchMode=yes pi "nice -n 19 timeout 90 chromium --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files --user-data-dir=$R/profile --virtual-time-budget=2000 --window-size=500,$((H + 87)) --force-device-scale-factor=${SCALE:-1} --screenshot=$R/$name.png file://$R/$name.html >/dev/null 2>&1; echo exit=\$?"
ssh -o BatchMode=yes pi "cat $R/$name.png" > "shots/$name.png"
echo "shots/$name.png ${H}px"
