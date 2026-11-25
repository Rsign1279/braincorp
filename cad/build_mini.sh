#!/usr/bin/env bash
# StockTrace mini demo cart (PROTOTYPE): ./cad/build_mini.sh  [--pressure]
#   builds cad/stl/mini/ (TAL220B default) + cad/stl/mini/TAL220/ and PNG previews; $0, no accounts.
#   --pressure  also reruns every check with FIT_CLEAR -0.2 / +0.2 and for the TAL220 bar.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; fi
.venv/bin/python mini.py
MINI_LOADCELL=TAL220 .venv/bin/python mini.py > /dev/null && echo "TAL220 variant -> stl/mini/TAL220/"
if [ "${1:-}" = "--pressure" ]; then .venv/bin/python mini_pressure.py; fi
