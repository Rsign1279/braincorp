#!/usr/bin/env bash
# Re-run QA drivers runs 1-9 against an app checkout. Usage: run_drivers.sh <ST_ROOT> <outdir> [driver-src-root]
ROOT=$1; OUT=$2; SRC=${3:-$(cd "$(dirname "$0")/../.." && pwd)}
mkdir -p "$OUT"
for r in 1 2 3 4 5 6 7 8 9; do
  ST_ROOT="$ROOT" ST_COMMIT=$(git -C "$ROOT" rev-parse --short HEAD) timeout 600 node "$SRC/qa/run$r/driver.mjs" "$OUT/run$r" > "$OUT/run$r.log" 2>&1
  echo "run$r exit $?"
done
