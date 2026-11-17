#!/usr/bin/env bash
# One command: ./cad/build.sh   (creates cad/.venv on first run; $0, no accounts)
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; fi
.venv/bin/python build.py
