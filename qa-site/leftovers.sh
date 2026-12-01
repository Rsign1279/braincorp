#!/usr/bin/env bash
# Leftover scan over the built output (dist/). Run after `npm run build`.
cd "$(dirname "$0")/.."
F="dist/index.html dist/app/ui.js dist/app/styles.css dist/web/theme.css dist/web/extras.css dist/app/fx/*.js"
BUNDLE=$(ls dist/web/extras.js)
echo "== class=\"tag / tag classes (markup) =="
rg -n --no-heading 'class="tag|className = `tag|"tag [a-z]|tag\(' $F $BUNDLE | cut -c1-170
echo "== eyebrow =="
rg -n -o --no-heading '.{0,30}eyebrow.{0,30}' dist --glob '*.{html,js,css}'
echo "== text-transform: uppercase =="
rg -n -o --no-heading '.{0,40}text-transform: ?uppercase.{0,10}' dist --glob '*.{html,js,css}'
echo "== letter-spacing above .02em =="
rg -n -o --no-heading 'letter-spacing: ?-?[0-9.]+(em|px)' dist --glob '*.{html,css,js}' | awk -F'letter-spacing: ?' '{v=$2; u=(v ~ /px/)?"px":"em"; sub(/(em|px)/,"",v); if ((u=="em" && v+0>0.02) || (u=="px" && v+0>0.3)) print $0}'
echo "== visible all-caps words (3+ letters) in index.html text and ui/extras strings =="
node qa-site/caps.mjs
