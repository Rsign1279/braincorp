# StockTrace — System Spec v0.1 (Scout, 2026-11-17)

Status: DRAFT for council use. All thresholds are proposed defaults, tunable in `config/rules.json`, and must be re-checked on real hardware. Walmart/BrainOS data and robot passes are SIMULATED. No claim of a BrainOS API.

## Contents

- [1. Physical layout (matches Rahul's reference image)](#1-physical-layout-matches-rahuls-reference-image)
- [2. QR payloads (all prefixed so foreign codes are rejected)](#2-qr-payloads-all-prefixed-so-foreign-codes-are-rejected)
- [3. Data model](#3-data-model)
- [4. Evidence rules (numbers)](#4-evidence-rules-numbers)
- [5. Restock task state machine](#5-restock-task-state-machine)
- [6. First milestone — acceptance test (one QR-verified tote handoff)](#6-first-milestone--acceptance-test-one-qr-verified-tote-handoff)
- [7. Labels the pitch must keep](#7-labels-the-pitch-must-keep)
- [8. Open items for Rahul](#8-open-items-for-rahul)

## 1. Physical layout (matches Rahul's reference image)

- Shelf bays labelled `A1 A2 A3` (top) and `B1 B2 B3` (bottom). Demo uses two bays: original seasonal bay `A2`, moved endcap `B3`. Backroom staging = `BACKROOM-01`.
- Cart: hand-pushed, two cradle slots `S1` (left) and `S2` (right), each on its own load cell, each with its own LED. Decision: lights are on the CART slots (tells the stocker which tote to take), driven by the cart ESP32 on the same USB cable. Shelf-bay lights (A1–B3, pins per `firmware/WIRING.md`) are wired but OFF by default and stay off for the whole MVP run (ST-M1 fails if any turns on). Pending Rahul's answer on "light up the correct shelf slot": if he means the store shelf, they become a GUIDE only (target bay lights at LOADED, off at PLACED or on any rejection/cancel). A lit shelf is NEVER evidence: only the bay QR scan (R4) and the fresh shelf check (R6–R8) prove placement.
- Demo uses only bays `A2` and `B3`; `A1 A3 B1 B2` are labelled props and must never be a valid target.
- Demo computer: Raspberry Pi 5 running Linux + Chromium (per Rahul, Nov 17). USB webcam on stand (shelf check) + USB scanner or webcam (QR). ESP32 to the Pi over USB serial only. No Wi-Fi.
- Serial transport: Chrome/Edge Web Serial API from the localhost page, 115200 baud, every line through `SerialProtocol.parseLine` / `buildCommand`. No npm dependencies. Port is picked by a person (user click, browser requirement); if no port is connected the app stays on `CradleSimulator` and labels hardware SIMULATED. Demo computer runs Chromium on the Pi 5 (Web Serial supported; CP210x driver is built into Linux; the Pi user must be able to open the serial port, be in the `dialout` group; check with `groups`, fix with `sudo usermod -aG dialout $USER` and re-login; snap Chromium on Ubuntu also needs `sudo snap connect chromium:raw-usb`).
- Mid-run disconnect: once a task has used LIVE hardware, simulated weight events can never satisfy R5 for that task. On disconnect the app logs it, shows HARDWARE LOST, holds the task in its current state, and the run is invalid for scoring; a reconnect resets the ESP32 and it forgets any loaded tote, so: if the disconnect happened at CLAIMED (no tote on a slot), the task may resume after reconnect + `hello` + a passing tare check (±15 g); if it happened at LOADED or AT_BAY (tote on a slot), the only allowed action is cancel — the stocker removes the tote, the tare check runs on empty slots after reconnect, and the task restarts from CLAIMED. Cancel returns the task to OPEN but does not change the mode: the run stays LIVE (HARDWARE LOST until reconnect), simulated weight events stay rejected for that task, and it cannot be re-claimed past CLAIMED until reconnect + `hello` + a passing empty-slot tare check (±15 g) on both S1 and S2. At PLACED or PARTIAL the cart has already done its job (removal recorded under R5), so a disconnect does not hold the task: the shelf check (R6–R8, QR + person) may finish normally, and the run stays valid only if the end-of-run tare check passes after reconnect. SIMULATED mode is chosen per run before it starts, never switched to mid-run.

## 2. QR payloads (all prefixed so foreign codes are rejected)

| Thing | Payload | Example |
|---|---|---|
| Tote | `ST:TOTE:<nn>` | `ST:TOTE:T01` |
| Case / item | `ST:SKU:<code>` | `ST:SKU:DEMO-CEREAL` |
| Bay label | `ST:BAY:<id>` | `ST:BAY:B3` |
| Location sign | `ST:LOC:<id>` | `ST:LOC:BACKROOM-01`, `ST:LOC:ENDCAP-01` |

IDs match Signal's label sheet (`labels/stocktrace_labels.pdf`). `ST:LOC` signs are informational only and never satisfy R4; the bay is confirmed only by `ST:BAY`. The moved endcap carries bay label `B3`.
Anything without `ST:` → ignored and shown as "Not a StockTrace code".

## 3. Data model

- Fixture { bayId, mapRev, label }  — moving the endcap bumps `mapRev`.
- Observation { id, bayId, mapRev, sku | null, visibleQty | null, capturedAt, source: replay|handheld|recorded, readable: bool }
- Tote { toteId, slot: S1|S2|null, contentsSku | null, status: staged|loaded|placed }
- PickTask { id, sku, deadline, status: open|found|not_found|substituted, outcomeAt }
- RestockTask { id, sku, targetBay, targetQty=2, toteId, slot, status (see §5), events[] }
- Event log: append-only, every scan / load change / rule decision with timestamp. Exported to CSV for QA.

## 4. Evidence rules (numbers)

Demo clock is the laptop clock; replayed observations carry scripted timestamps.

| Rule | Accept when | Reject / flag |
|---|---|---|
| R1 Location trust | latest readable observation for a SKU is ≤ 30 min old AND its `mapRev` equals the fixture's current `mapRev` | older, or mapRev mismatch → bay shown STALE (grey) |
| R2 Tote identity | scanned tote = task's assigned tote | other tote → "Wrong tote", task does not advance |
| R3 Case identity | scanned case SKU = task SKU | mismatch → "Wrong SKU" (this, not weight, catches the similar-weight case) |
| R4 Correct bay | scanned bay = task's current target bay at current mapRev | other bay → "Wrong bay", LED stays off |
| R5 Removal | lit slot's weight drops by ≥ 60% of that tote's calibrated mass and is stable (10 samples within ±20 g, ~1 s) | removal from the unlit slot → "Wrong slot" alert |
| R6 Fresh shelf check | check captured AFTER the removal event and ≤ 120 s after it, at the target bay | earlier or older → "Old image" |
| R7 Readable | SKU QR on the item AND bay QR both decode in the same check | either missing → "Unreadable, retake" |
| R8 Quantity | visibleQty ≥ targetQty (2) | 1 → PARTIAL (task stays open), 0 → not placed |

Scale health: unloaded reading must be within ±15 g of tare before and after each run; else "Recalibrate" and run is invalid for scoring. Visible quantity in the MVP is entered/confirmed by the associate (human confirmation); camera counting is not claimed.

## 5. Restock task state machine

`OPEN → CLAIMED → LOADED → AT_BAY → PLACED → VERIFIED`

- OPEN→CLAIMED: stocker taps Claim.
- CLAIMED→LOADED: R2 and R3 pass, tote set on a slot (load increase sensed). Slot recorded.
- LOADED→AT_BAY: R4 passes; that slot's LED lights.
- AT_BAY→PLACED: R5 passes on the lit slot; LED off.
- PLACED→VERIFIED: R6, R7, R8 pass.
- PLACED→PARTIAL: R6, R7 pass, R8 = 1. Stays open; a later check can still verify.
- Any rejection logs the reason and leaves the state unchanged.
- Rejections include wrong tote, wrong SKU, wrong bay, wrong slot, and any scan that is valid but out of order (e.g. a SKU scan at LOADED, a bay scan at CLAIMED). All are logged `accepted:false` with a reason; `accepted:true` is used only for a scan that causes a transition OR records required evidence for the current step for the first time (e.g. T01 at CLAIMED before the case scan; the correct SKU or correct bay QR during the shelf check). A wrong bay/SKU during the shelf check is a rejection (`accepted:false`, reason "Wrong bay"/"Wrong SKU") and is never stored as pending evidence. A repeat of evidence already recorded is logged `accepted:false`, reason `duplicate`; it changes nothing and does NOT count as a rejection for the guide (guide stays as is). Input debounce: identical reads of the same code from the same source within 1.5 s are one physical scan; extra reads are dropped at the input layer and not logged. A read after 1.5 s reaches the engine and follows the `duplicate` rule. The debounce is keyed by (source, code) and is cleared whenever the task state changes (any transition, including cancel). An unknown code (no `ST:` prefix or not in seed data) is logged `accepted:false`, reason `unknown`, changes nothing and, like `duplicate`, does NOT clear the guide (stray product barcodes must not wipe it). Webcam QR uses `BarcodeDetector` where available. Chromium on Linux (the Pi 5) does not provide it, so on the Pi a USB scanner (keyboard input) is required for QR. Adding a QR decoder library (e.g. jsQR) is a scope change and needs Rahul's yes first.
- Cancel: allowed from CLAIMED, LOADED or AT_BAY. Returns the task to OPEN, clears the slot assignment, turns both slot LEDs off, clears the screen guide (and shelf light if `shelfGuide` is on), and logs `task_cancelled` with the state it left. Not allowed at PLACED or later (the tote is already off the cart): finish the shelf check instead.
- Guide (screen, or shelf light when enabled): shows the target bay from LOADED through AT_BAY, clears at PLACED, on cancel, and on ANY rejection (wrong tote, SKU, bay or slot; not on a `duplicate`); it reappears on the next accepted step while the state is still LOADED/AT_BAY. Never evidence.
- Message wording: a lookalike/wrong SKU is always "Wrong SKU" (scan path and shelf check alike; no other wording). Every LED change, including `leds_off` and any shelf light turning off when `shelfGuide` is on, is written to the event log.

Pick task is independent: picker sees R1 result, verifies SKU QR at the shown bay, records found / not found before `deadline`.

## 6. First milestone — acceptance test (one QR-verified tote handoff)

Setup: seeded data, endcap moved (A2→B3), shelf at B3 shows 0, tote T01 holds DEMO-CEREAL, tote T02 holds DEMO-LOOKALIKE.

1. Twin shows A2 STALE, B3 as current location of DEMO-CEREAL.
2. Stocker claims task, scans `ST:TOTE:T02` → rejected "Wrong tote".
3. Scans `ST:TOTE:T01` + `ST:SKU:DEMO-CEREAL` → LOADED on S1.
4. At A2, scans `ST:BAY:A2` → rejected "Wrong bay". At B3, scans `ST:BAY:B3` → S1 LED on.
5. Lifts tote T01 from S1 → PLACED, LED off.
6. Places 2 units, shelf check within 120 s → VERIFIED.

Pass = every step shows the expected result, the event log has each step with timestamps, and the scale tare check passes. Target for the milestone (aligned with Sentinel): 10 consecutive runs, including 3 deliberate wrong-tote runs, where the app never closes a task it should not, plus an independent observer's shelf record matching the app every run. Laptop-only variant uses simulated scale/LED events and must pass the same steps.

## 7. Labels the pitch must keep

- BrainOS today: cite a source. Robot re-check after restock: PROPOSED, simulated. Powered cart: CAD concept.
- LocateAnything: recorded output, "research evaluation, not part of the product" (NVIDIA non-commercial license §3.3). QR decides identity.
- "Tesla Vision": describe as "inspired by camera-based perception"; no claim of Tesla technology or affiliation.

## 8. Open items for Rahul

Decided Nov 19: pitch is Dec 4, 2026; the name stays StockTrace.
Still open: rehearsal date; parts on hand vs borrowed; budget (bots stay at $0).
