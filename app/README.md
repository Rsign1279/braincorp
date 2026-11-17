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
- Shelf-bay lights — a **guide only**, never evidence. The default firmware rejects shelf `led` commands (PROTOCOL.md). The app shows the guide on screen and logs the PROTOCOL line `{"cmd":"led","slot":"B3","on":true}` built with `{ shelfLeds: true }`.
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
3. Shelf-light hardware is optional. If it is not wired, the on-screen guide is enough for the demo to pass.

## First milestone

ST-M1 in the Scenario runner walks SPEC §6: endcap moved A2→B3, wrong tote T02 rejected, T01 + DEMO-CEREAL loaded on S1, A2 is "Wrong bay", B3 turns the S1 cart LED on, lift, two units, fresh check → VERIFIED. Pass bar: 10 consecutive runs including 3 deliberate wrong-tote runs, no false closes.
