# StockTrace laptop-only demo (Forge)

Private, $0, offline. This is the app that Pulse's `npm start` (`scripts/run.mjs`) serves from `app/`.

## How to run

```bash
npm test          # node --test, including Pulse's seed + serial protocol tests
npm start         # http://localhost:8080 (loopback only)
PORT=48213 npm start
```

`npm start` always reloads the clean seed in `data/seed/seed.json`. Reset again from the Scenario runner or `POST /api/reset`.

## What is real vs simulated

Everything in this build is **SIMULATED** and labeled on screen:

- Aisle, SKUs, totes, observations, BrainOS / Walmart data — simulated, not live store data.
- Load cells, cart LEDs, and lifts — Pulse's `CradleSimulator` (`firmware/host/serialProtocol.mjs`), the same rules the ESP32 will use over USB serial. Labeled SIMULATED.
- Shelf-bay lights (A1–B3) — **off for the whole MVP run** (SPEC c4b521a). `config/rules.json` has `"shelfGuide": false`. In this mode the engine never turns `shelfLeds` on and never writes an A1–B3 `led` command to the event log. ST-M1 may log `leds_off` and S1/S2 cart `led` commands only. The twin view may show a text cue, "guide (on screen only, not a light, not evidence)", which does not count as a light and never advances the task. Set `"shelfGuide": true` only if Rahul later enables store-shelf lights. Guide lifecycle (SPEC be67f23 / 862386b): on from LOADED through AT_BAY; clears at PLACED, on cancel, and on any rejection (wrong tote, SKU, bay, or slot); a `duplicate` scan is not a rejection and does not clear the guide; reappears on the next accepted step still in LOADED or AT_BAY. Every LED change, including `leds_off` and a shelf light turning off when `shelfGuide` is on, is written to the event log. A lit shelf is never evidence.
- Robot re-check after restock — **PROPOSED**.
- LocateAnything, if shown — **recorded**, "research evaluation, not part of the product".

Live QR input is wired on this same app, with no extra npm dependencies:

- USB keyboard-wedge scanner: when no text field is focused, a fast keystroke burst ending in Enter is parsed as a scan (`app/lib/wedge.mjs`) and posted with `source: "usb"`.
- Webcam: uses the browser `BarcodeDetector` API when it is present and supports `qr_code` (localhost is a secure context). Chromium on Linux (the Raspberry Pi 5 demo computer, SPEC f4a7911) does not provide `BarcodeDetector`, so the webcam QR path uses the vendored jsQR decoder (Apache-2.0; version and sha256 in `app/vendor/README.md`). The page shows which decoder is active (`BarcodeDetector` / `jsQR`). jsQR decodes on a canvas downscaled to a max width of 640 px, at about 10 frames per second (`requestVideoFrameCallback` when available, otherwise rAF / `setTimeout`; `inversionAttempts: "dontInvert"`). Decoding stops when the camera is turned off. Camera permission is required. A USB scanner (keyboard input) stays the primary QR input. Repeat reads of the same code from the same source are debounced for 1.5 s (SPEC 2fe5eca: the filter is keyed by (source, code), so a webcam T01 within 1.5 s of a USB T01 is not dropped). The filter resets on every task state change, including cancel. If neither a camera nor a decoder is available, the page shows "Webcam scanning not supported in this browser, use the USB scanner".
- Simulated chips and the typed QR field stay labeled SIMULATED and are tagged `source: "sim"`.
- Known payloads are `ST:TOTE:*`, `ST:SKU:*`, `ST:BAY:*`, and `ST:LOC:*` (backroom / endcap). An unknown code is logged `accepted:false` with reason `unknown` (SPEC 2fe5eca). It changes nothing and, like `duplicate`, does not clear the guide.

The QR input layer is a separate adapter (`app/lib/scan-input.mjs`) from the Web Serial cart hookup (SPEC a6d9db9).

Cart hardware uses Chrome/Edge Web Serial from this page (SPEC a6d9db9): a "Connect cart (USB)" button (user gesture) calls `navigator.serial.requestPort()`, opens at 115200, and waits for the ESP32 `hello` line before sending any command (opening resets the board; it times out after 5 s if hello never arrives). Every inbound line goes through `SerialProtocol.parseLine` and every outbound command through `buildCommand` (the firmware module is served as-is from `/firmware/host/serialProtocol.mjs`). Shelf LED commands are never sent. PROTOCOL.md has no LED query; after `hello` the app re-sends its authoritative cart LED command (`led` / `leds_off` via `buildCommand`, logged `type=led` per N4) because opening the port resets the board (all LEDs LOW at boot). Cancel during HARDWARE LOST still turns the engine cart LED state off so it matches the `leds_off` log. If no port is connected, or Web Serial is missing, the app stays on `CradleSimulator` and labels hardware SIMULATED. The demo computer is a Raspberry Pi 5 running Linux + Chromium (SPEC f4a7911). Web Serial needs the Pi user to be able to open the serial port, e.g. be in the `dialout` group (or an equivalent udev rule) — to be confirmed by Pulse. The webcam path also needs the browser camera permission. The badge shows LIVE only after hello. SIMULATED mode is chosen before a run starts and is never switched to mid-run (SPEC 139cec8). Once a task has used LIVE hardware, simulated weight events can never satisfy R5; sim place/lift controls are rejected (`accepted:false`, reason `simulated weight events can never satisfy R5`). On disconnect the app logs it, shows HARDWARE LOST, holds the task, and flags the run invalid for scoring (SPEC c5955cf). If the disconnect happened at CLAIMED (no tote on a slot), the task may resume after reconnect + `hello` + a passing tare check (±15 g). If it happened at LOADED or AT_BAY (tote on a slot), the only allowed action is cancel — the stocker removes the tote, the tare check runs on empty slots after reconnect, and the task restarts from CLAIMED (F3). The run stays invalid for scoring either way. At PLACED or PARTIAL (and also a drop after VERIFIED) the cart has already done its job (removal recorded under R5), so a disconnect does not hold the task (SPEC c56370a): the shelf check (R6–R8, QR + person) may finish normally. Run validity is pending until it is decided once, at the end-of-run tare check (±15 g after reconnect + hello): pass → valid, fail or never reconnect → invalid. Order of reconnect/zero vs. the shelf check does not matter; the shelf check finishing does not mark the run invalid. If the operator never reconnects, the run is marked invalid when it is ended for scoring (`endRun`, called when a trial is recorded or the engine is reset). Weight events are tagged `source: "serial"` or `"sim"`.

Proof that the right product reached the right bay is only the **bay QR scan (R4)** plus a **fresh shelf check (R6–R8)**. Quantity is confirmed by the associate; camera counting is not claimed.

## Thresholds (from SPEC.md v0.1, `config/rules.json`)

These are Scout's proposed defaults, marked to be re-checked on real hardware.

| Rule | Value |
| --- | --- |
| R1 location trust | ≤ 30 min 0 s and `mapRev` matches the fixture. 30 min 1 s is STALE. A mapRev bump (endcap A2→B3) marks the old bay STALE even if the photo is fresh. |
| R2 / R3 identity | Tote and case QR only. Weight never identifies a tote. T02 / DEMO-LOOKALIKE are the similar-weight wrong tote/case. |
| R4 correct bay | `ST:BAY:` must equal the current target (B3 after the move). `ST:LOC:…` never satisfies R4. |
| R5 removal | Lit cart slot (S1/S2) drops ≥ 60 % of the tote's calibrated mass, stable 10 samples within ±20 g, ~1 s. Lift from an unlit slot → "Wrong slot". |
| R6 freshness | Check captured after removal and ≤ 120 s later. 121 s or a check from before the lift → "Old image". |
| R7 readable | Item SKU QR and bay QR both decode in the same check. Either missing → "Unreadable, retake". |
| R8 quantity | 2 = VERIFIED, 1 = PARTIAL (stays open), 0 = not placed. |
| Scale health | Unloaded reading within ±15 g of tare before and after a scored run; 16 g → "Recalibrate", run invalid. |

## Hardware later

1. USB scanner or webcam: already on the page. `POST /api/scan` with `{ payload, source }` (`usb` | `webcam` | `sim`) goes through the same engine scan path. USB remains primary. A physical scanner, the Pi webcam, camera permission, and (for Web Serial) `dialout`/udev still need a person to confirm them on the Pi 5.
2. ESP32 + 2× HX711 + cart LEDs: the Connect cart (USB) button opens the CDC port at 115200 after a user click, waits for `hello`, and parses `firmware/PROTOCOL.md` lines with `SerialProtocol`. QR stays on the laptop. No Wi-Fi. Until a cart is connected the cradle stays on `CradleSimulator`. A real ESP32 still has to be checked at the venue.
3. Shelf-light hardware stays off for the MVP. Enabling it needs `shelfGuide: true` in `config/rules.json`, a firmware rebuild with `-DSHELF_LEDS_ENABLED=1`, and Rahul's yes that he meant store-shelf lights.

## First milestone

ST-M1 in the Scenario runner walks SPEC §6: endcap moved A2→B3, wrong tote T02 rejected, T01 + DEMO-CEREAL loaded on S1, A2 is "Wrong bay", B3 turns the S1 cart LED on, lift, two units, fresh check → VERIFIED. Pass bar: 10 consecutive full ST-M1 runs, each including the T02 rejection at step 2, then continuing to VERIFIED, with no false closes. Observer fields on simulated bar rows stay blank.

Cancel (SPEC b4f4d7c): allowed only from CLAIMED, LOADED, or AT_BAY. Those return the task to OPEN, clear the slot assignment, turn both cart slot LEDs and the guide off, and log `task_cancelled` with the state the task left. Cancel at OPEN, or at PLACED or later (PARTIAL, VERIFIED), is rejected and logged `accepted:false`. At PLACED or later the stocker finishes the shelf check.

Wrong-step scans (SPEC be67f23 / 862386b): any valid-but-wrong-step scan (wrong tote, SKU, bay, or slot, or a scan that is not valid in the current state) is a rejection logged `accepted:false` with a reason. `accepted:true` is only for a scan that causes a transition or records required evidence for the current step for the first time. A repeat of evidence already recorded is logged `accepted:false` with reason `duplicate`; it changes nothing and does not clear the guide. An unknown code is the same for the guide: logged `accepted:false` with reason `unknown`, and the guide stays (SPEC 2fe5eca). A wrong bay or SKU during the shelf check is a rejection (`"Wrong bay"` / `"Wrong SKU"`) and is never stored as pending evidence. A lookalike or wrong SKU is always `"Wrong SKU"` on both the scan path and a `shelfCheck` input; there is no `"Wrong case"` wording.
