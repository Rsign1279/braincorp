#!/usr/bin/env bash
# Flash the prebuilt StockTrace cradle firmware from a Raspberry Pi (or any Linux box).
# Writes only bootloader, partition table, otadata and app0.
# It does NOT touch NVS (0x9000), so tare/calibration survive a reflash.
set -euo pipefail
PORT="${1:-/dev/ttyUSB0}"
cd "$(dirname "$0")"
sha256sum -c SHA256SUMS
ESPTOOL="${ESPTOOL:-$HOME/esptool-venv/bin/esptool}"
"$ESPTOOL" --chip esp32 --port "$PORT" --baud 460800 \
  write-flash --flash-mode dio --flash-freq 80m --flash-size 4MB \
  0x1000 bootloader.bin \
  0x8000 partitions.bin \
  0xe000 boot_app0.bin \
  0x10000 stocktrace_cradle.bin
