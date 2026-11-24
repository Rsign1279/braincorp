#!/usr/bin/env bash
# Rebuild previews + PDF from index.html (headless Chrome). Run from this folder.
set -e
cd "$(dirname "$0")"
N=$(grep -c '<section class="slide' index.html)
mkdir -p previews
for k in $(seq 1 $N); do
  /usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size=1600,900 --virtual-time-budget=3000 --screenshot="previews/slide-$(printf %02d $k).png" "file://$PWD/index.html#$k-clean" >/dev/null 2>&1
done
/usr/bin/google-chrome --headless=new --no-sandbox --disable-gpu --no-pdf-header-footer --virtual-time-budget=3000 \
  --print-to-pdf=StockTrace_pitch.pdf "file://$PWD/index.html" >/dev/null 2>&1
echo "slides: $N"
