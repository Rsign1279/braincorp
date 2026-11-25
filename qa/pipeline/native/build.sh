#!/usr/bin/env bash
# Build the real firmware sketch against the host shim (QA only, SIMULATED).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
OUT="${1:-/tmp/stcradle-native/cradle}"
mkdir -p "$(dirname "$OUT")"
g++ -std=c++17 -O1 -Wall -Wno-unused-function -I"$HERE" \
  -x c++ "$ROOT/firmware/stocktrace_cradle/stocktrace_cradle.ino" \
  -x c++ "$HERE/host_main.cpp" -lpthread -o "$OUT"
echo "$OUT"
