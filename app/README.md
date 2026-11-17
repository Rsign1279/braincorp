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

What will be real later, on this same app: a USB / keyboard-wedge QR scanner (type a payload and press Enter — that field is already the adapter) and the ESP32 cradle on USB serial at 115200 8N1, no Wi-Fi.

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

1. USB scanner or webcam: keep using `POST /api/scan` / the stocker QR field (keyboard wedge).
2. ESP32 + 2× HX711 + cart LEDs: replace `SimulatedCradle` with `UsbSerialAdapter` opening the CDC port, still parsing `firmware/PROTOCOL.md` lines. QR stays on the laptop. No Wi-Fi.
3. Shelf-light hardware stays off for the MVP. Enabling it needs `shelfGuide: true` in `config/rules.json`, a firmware rebuild with `-DSHELF_LEDS_ENABLED=1`, and Rahul's yes that he meant store-shelf lights.

## First milestone

ST-M1 in the Scenario runner walks SPEC §6: endcap moved A2→B3, wrong tote T02 rejected, T01 + DEMO-CEREAL loaded on S1, A2 is "Wrong bay", B3 turns the S1 cart LED on, lift, two units, fresh check → VERIFIED. Pass bar: 10 consecutive full ST-M1 runs, each including the T02 rejection at step 2, then continuing to VERIFIED, with no false closes. Observer fields on simulated bar rows stay blank.

Cancel (SPEC b4f4d7c): allowed only from CLAIMED, LOADED, or AT_BAY. Those return the task to OPEN, clear the slot assignment, turn both cart slot LEDs and the guide off, and log `task_cancelled` with the state the task left. Cancel at OPEN, or at PLACED or later (PARTIAL, VERIFIED), is rejected and logged `accepted:false`. At PLACED or later the stocker finishes the shelf check.

Wrong-step scans (SPEC be67f23 / 862386b): any valid-but-wrong-step scan (wrong tote, SKU, bay, or slot, or a scan that is not valid in the current state) is a rejection logged `accepted:false` with a reason. `accepted:true` is only for a scan that causes a transition or records required evidence for the current step for the first time. A repeat of evidence already recorded is logged `accepted:false` with reason `duplicate`; it changes nothing and does not clear the guide. A wrong bay or SKU during the shelf check is a rejection (`"Wrong bay"` / `"Wrong SKU"`) and is never stored as pending evidence. A lookalike or wrong SKU is always `"Wrong SKU"` on both the scan path and a `shelfCheck` input; there is no `"Wrong case"` wording.
