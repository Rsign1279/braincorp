# StockTrace Test Plan

**Author:** Sentinel (QA)  
**Date:** Tuesday, Nov 17, 2026  
**Status:** Draft for council use. Thresholds taken from Scout's SPEC.md v0.1. Cards due Thursday, Nov 19.  
**Spec:** `/workspace/stocktrace/SPEC.md` v0.1 (Scout, 2026-11-17)  
**Repo:** `/workspace/stocktrace` (Pulse). This folder is uncommitted on purpose.  
**Budget:** $0. No purchases. Borrow or use what the team already has. Free tools only.  
**Pitch date:** about Tuesday, Dec 1 — exact date still TBD. Re-anchor this plan if that date moves.

This plan uses the council's agreed calendar dates, not day numbers. Thresholds below are Scout's v0.1 defaults, tunable later in `config/rules.json`, and must be re-checked on real hardware. Load-cell cards are **CONDITIONAL** on the cut rule in §4.

---

## 1. Purpose

Show, with scored trials, that StockTrace gets the right tote to the right bay and only closes a restock task when a fresh, readable shelf check agrees. Every claim in the demo has a pass/fail rule. Anything simulated, recorded, or proposed is labeled on screen, not only in the pitch.

Milestone 1 is one complete QR-verified tote handoff, run on the laptop by Sunday, Nov 22. The cradle and load cells are added only if the electronics are in hand by that same day.

## 2. Fixture and names

Names follow SPEC.md v0.1 and Signal's label sheet (`labels/stocktrace_labels.pdf`). Use these in the app, the cards, the logs, and the scoring sheet.

| Item | Name / payload |
| --- | --- |
| Shelf bays | **A1 A2 A3** (top) and **B1 B2 B3** (bottom) |
| Valid demo targets | **A2** (original seasonal bay) and **B3** (moved endcap). After the move, the live target is **B3** |
| Prop bays only | **A1, A3, B1, B2** — labelled, and must never be a valid target |
| Cart cradle slots | **S1** (left) and **S2** (right), each with its own load cell and LED |
| Totes | **T01** (`ST:TOTE:T01`, correct) and **T02** (`ST:TOTE:T02`, wrong tote, similar weight) |
| SKUs | **DEMO-CEREAL** (`ST:SKU:DEMO-CEREAL`, right) and **DEMO-LOOKALIKE** (`ST:SKU:DEMO-LOOKALIKE`, wrong case) |
| Locations | **BACKROOM-01** (`ST:LOC:BACKROOM-01`), **ENDCAP-01** (`ST:LOC:ENDCAP-01`) |
| Bay labels | `ST:BAY:A1` … `ST:BAY:B3` |

The cart is hand-pushed. Lights are on the cart slots, not the shelf. The bay is confirmed only by scanning `ST:BAY`. `ST:LOC` signs are informational and never satisfy the bay rule (R4). Anything without the `ST:` prefix is ignored and shown as "Not a StockTrace code".

T01 holds DEMO-CEREAL. T02 holds DEMO-LOOKALIKE and is close enough in weight that a load cell cannot tell the totes apart. Identity comes from the QR scan, never from weight. Visible quantity in the MVP is entered or confirmed by the associate; camera counting is not claimed.

Walmart and BrainOS data are simulated. There is no claim of a BrainOS API.

## 3. Owners

| Owner | Lane |
| --- | --- |
| **Forge** | Integration and the app |
| **Scout** | Mechanical design and the spec thresholds (SPEC.md v0.1, dated Tuesday, Nov 17; originally due Wednesday, Nov 18) |
| **Pulse** | Electronics, the private repo, and CI |
| **Signal** | Store setup and props; also the pitch script and slides |
| **Sentinel** | Testing and the demo: this plan, the cards, the scoring sheet, and the scored trials |

Forge builds the laptop demo and later hooks QR, then the cradle, into the same app. Pulse keeps the repo, the one-command run script (`npm start`), the free test check on every push (`npm test`), and the release tag. Nobody spends money.

## 4. Scope and cut line

Build in this order, and cut from the bottom if time runs short.

1. **Must ship — Milestone 1, laptop-only, by Sunday, Nov 22.** The QR-verified handoff in SPEC.md §6, including the moved endcap (A2→B3), wrong-tote and wrong-bay rejections, and a close on two visible units. This is also the backup if hardware fails. Laptop-only uses simulated scale and LED events and must pass the same steps.
2. **Should ship — QR, then the two-bay cradle.** Live QR first, because it is what catches the wrong tote and the wrong case. ESP32 load cells and cart-slot LEDs come second, over USB serial, with no Wi-Fi.
3. **Concepts only.** Powered-cart CAD and the robot re-check are slides. LocateAnything is recorded output, labeled "research evaluation, not part of the product."

**Cut rule:** if the electronics are not in hand by Sunday, Nov 22, the load cells are dropped. The demo then runs on QR scanning plus the laptop and still tells the whole story. All load-cell cards are marked **CONDITIONAL** and are skipped if this cut is made. "In hand" means the team has the parts, borrowed or already owned, by that Sunday. Wiring and bring-up still happen in week 2.

## 5. Schedule

All times are America/Chicago. Thanksgiving is Thursday, Nov 26; plan on losing that day.

| When | What | Owner |
| --- | --- | --- |
| Tue Nov 17 | SPEC.md v0.1 landed with thresholds | Scout |
| Thu Nov 19 | Test plan, scenario cards, and scored trial sheet ready in `qa/` | Sentinel |
| Through Sun Nov 22 | Team sources or borrows electronics. If they are not in hand this day, drop the load cells | Team (people), Pulse on electronics |
| **Sun Nov 22** | **Milestone 1:** laptop-only demo runs the §6 sequence end to end. Sentinel tests it against the cards as soon as Forge delivers, target this day | Forge (app), Pulse (repo/CI), Sentinel (test) |
| Week 2, Nov 23–30 | Hardware arrives and is wired. QR first, then load cells if they were not cut | Pulse (electronics), Forge (integration), Scout (mechanical) |
| Fri Nov 27 | Scored trials complete. Fixes only for defects Sentinel has confirmed | Sentinel, with Forge on fixes |
| **Sat Nov 28** | **Full rehearsal**, two runs: one with the cart if hardware is up, and one laptop-only | Sentinel leads; whole team |
| **Sun Nov 29** | **Freeze.** After this, only fixes for bugs Sentinel has already confirmed. Pulse tags the release | Pulse (tag), Forge (fixes only) |
| Mon Nov 30 | Buffer day | — |
| about Tue Dec 1 | Pitch (exact date TBD) | Signal (script/slides), Sentinel (demo) |

If the cart is not reliable by the Friday trials, the pitch uses the laptop-only demo and a short video of the cradle, labeled as recorded.

**Schedule risk:** scored trials are due Friday, Nov 27, the day after Thanksgiving, and hardware only arrives in week 2. QR cards come first in that window. If bring-up slips, run the laptop-only and QR cards on Friday and skip the conditional load-cell cards rather than slipping the trial date.

## 6. Evidence rules (from SPEC.md v0.1)

The demo clock is the laptop clock. Replayed observations carry scripted timestamps. A restock task moves `OPEN → CLAIMED → LOADED → AT_BAY → PLACED → VERIFIED`. A partial fill goes `PLACED → PARTIAL` and stays open. Any rejection logs the reason and leaves the state unchanged.

A task reaches VERIFIED only when R6, R7, and R8 all pass after a valid removal.

| Rule | Accept when | Reject / flag | Threshold |
| --- | --- | --- | --- |
| R1 Location trust | Latest readable observation for a SKU is ≤ 30 min old and its `mapRev` equals the fixture's current `mapRev` | Older, or `mapRev` mismatch → bay shown STALE (grey) | **30 min** |
| R2 Tote identity | Scanned tote = the task's assigned tote | Other tote → "Wrong tote", task does not advance | `ST:TOTE:T01` vs `ST:TOTE:T02` |
| R3 Case identity | Scanned case SKU = task SKU | Mismatch → "Wrong case" (this, not weight, catches the similar-weight case) | `ST:SKU:DEMO-CEREAL` vs `ST:SKU:DEMO-LOOKALIKE` |
| R4 Correct bay | Scanned bay = the task's current target bay at the current `mapRev` | Other bay → "Wrong bay", LED stays off | After the move, target is **B3**. `ST:LOC` never satisfies this rule |
| R5 Removal (conditional) | Lit slot's weight drops by ≥ 60% of that tote's calibrated mass and is stable (10 samples within ±20 g, about 1 s) | Removal from the unlit slot → "Wrong slot" alert | **60%** mass drop, held within **20 g** for about **1 s** |
| R6 Fresh shelf check | Check captured after the removal event and ≤ 120 s after it, at the target bay | Earlier or older → "Old image" | **120 s** |
| R7 Readable | SKU QR on the item and bay QR both decode in the same check | Either missing → "Unreadable, retake" | Both `ST:SKU:…` and `ST:BAY:…` required |
| R8 Quantity | visibleQty ≥ targetQty (2) | 1 → PARTIAL (task stays open); 0 → not placed | **2 closes, 1 is partial** |
| Scale health (conditional) | Unloaded reading within ±15 g of tare before and after each run | Else "Recalibrate" and the run is invalid for scoring | **±15 g** |

Boundary cards cover the exact limit and just over it for 30 min, 120 s, 60%, and 15 g. For minimums (the 60% drop), just over the limit still passes; just under is the reject case and is also carded.

## 7. Milestone 1 pass bar — flag for Rahul

Sentinel's scoring bar, used in the cards and the sheet:

- **10 consecutive runs** of the Milestone 1 sequence (card ST-M1)
- **3 of those runs** include a deliberate wrong-tote attempt (`ST:TOTE:T02`), which must be rejected and must not close the task
- **Zero false closes** across all 10 (the app never closes a task it should not)
- An independent observer's shelf record matches the app every run
- The laptop-only variant uses simulated scale and LED events and must pass the same steps
- Scale tare, when hardware is in use, must pass before and after each scored run

The ST-M1 sequence already includes the T02 rejection as step 2, so ten full ST-M1 runs meet the "3 of them wrong-tote" requirement. Shorter variants are fine only if at least three of the ten still include that step.

**Conflict to flag for Rahul:** Sentinel is keeping this stricter 10-run bar. SPEC.md v0.1 §6, as it stands in this repo, also states 10 consecutive runs, "aligned with Sentinel." If a **5-run** bar was intended, or appears in another draft of the spec, Rahul should choose 10 or 5 before the Friday, Nov 27 trials. Until Rahul decides, QA scores against **10**.

## 8. Honesty labels

Anything that is not live in the working demo must be labeled where it is shown, not only in the script.

- Simulated BrainOS or Walmart data: labeled **simulated**
- Robot re-check after restocking: labeled **proposed** (and simulated)
- Powered cart: CAD concept only
- LocateAnything boxes: labeled **recorded** and **research evaluation, not part of the product** (NVIDIA non-commercial license §3.3)
- A video of the cradle, if used because the cart is not reliable: labeled **recorded**
- "Tesla Vision": say "inspired by camera-based perception"; no claim of Tesla technology or affiliation

A trial fails this rule if a judge could reasonably take a simulated, proposed, or recorded item as live.

## 9. Modes and comparison

Run the same cards in the modes that still apply after the cut rule:

| Mode | When | What is live |
| --- | --- | --- |
| **Laptop-only** | Milestone 1 on Sun Nov 22, and as the backup in week 2 | Seeded aisle, replayed or simulated events, both screens, rules engine. Simulated scale and LED events. No hardware |
| **QR** | Week 2, after Milestone 1, before load cells | Live QR from a webcam or USB scanner into the same app, on localhost, no venue Wi-Fi |
| **QR + cradle** | Week 2, only if electronics were in hand by Nov 22 | QR plus ESP32 load cells and slot LEDs over USB serial |

To defend the design, time the same handoff under ordinary task handling (no QR), then QR verification, then QR plus cradle if the cradle is still in scope. Hold the shelf inputs fixed. Count both associates' time, false closures, repeat trips, and picks rescued before the task deadline.

The pick task is independent of restock: the picker sees the R1 result, verifies the SKU QR at the shown bay, and records found or not found before the deadline.

## 10. Trial protocol

**Pre-run checklist**

Before every scored run, walk Signal's store setup and props checklist in [`PROPS_CHECKLIST.md`](../PROPS_CHECKLIST.md) (commit `9e63f33`). In particular, confirm all three of the following, then tick `props_reset` and `props_checklist_ok` on [`qa/trial_sheet.csv`](trial_sheet.csv) before starting the clock.

- **Wrong-tote kit (T01 vs T02):** Tote T01 holds DEMO-CEREAL. Tote T02 holds DEMO-LOOKALIKE. Both totes look alike and weigh about the same, within about 100 g; record both weights. The lookalike packaging is similar enough that only the QR code tells them apart. Keep one extra plain item with no `ST:` code for the foreign-code card.
- **Moveable B3 endcap:** the endcap that carries bay label B3 is in place for the A2→B3 move. The A2 label stays where it is after the endcap moves, so the wrong-bay card still has a real `ST:BAY:A2` to scan.
- **Reset before every run:** B3 is empty, T01 and T02 are back at BACKROOM-01, the endcap is in its B3 position, and the empty scale reads within 15 g of zero. Also reset the software seed with Pulse's one-command run script (`npm start` from a clean seed). Laptop-only runs still do the aisle and tote reset; cart and ESP32 items in the props checklist apply when that hardware is in use.

The rest of the print, mock-aisle, failure-case, and cart items stay in `PROPS_CHECKLIST.md`. Do not start a scored run if that checklist is incomplete for the mode you are running.

**Ground truth, recorded before each run**

- Build or commit under test, and the mode (laptop-only, QR, or QR + cradle)
- Slot map: A1–A3, B1–B3, current `mapRev`, and whether the endcap has been moved (A2→B3)
- T01 = DEMO-CEREAL, T02 = DEMO-LOOKALIKE, starting positions (S1/S2/backroom)
- For hardware runs: unloaded scale reading vs tare, before and after the run (conditional). Must be within ±15 g or the run is invalid

**Timing**

- Time the picker and the stocker separately
- Picker clock starts when the task appears on the picker screen, and stops when the picker records found or not found
- Stocker clock starts when the stocker taps Claim, and stops when the app reaches VERIFIED, PARTIAL, or a terminal rejection
- Do not coach the operators mid-run. Between trials, repeat the day-of reset in `PROPS_CHECKLIST.md` and reset the software seed

**Recording**

- The event log is append-only. Every scan, load change, and rule decision is timestamped and exported to CSV for QA when Pulse's export exists. Until then, fill the scoring sheet by hand
- Photograph or screenshot the final screen of each trial, including honesty labels
- Log defects against the card id. Forge fixes only defects Sentinel has confirmed
- The independent observer records what is actually on the target bay (SKU and visible count) at the end of each run, without reading the app first

**Venue and calibration (hardware modes)**

- Run offline on localhost. The ESP32 talks to the laptop by USB serial, not Wi-Fi
- Calibrate both load cells at the venue, not only on the bench (conditional)
- Record the unloaded reading before and after each scored run (conditional)

## 11. What we measure

- Pass or fail against the card's expected result and expected state
- Picker time and stocker time
- False closes (task reached VERIFIED on the wrong SKU, wrong tote, wrong bay, stale or unreadable check, a check that was too old or taken before removal, or a partial fill)
- Repeat trips
- Picks rescued before the task deadline, when a deadline is part of the scene
- For the comparison set: ordinary vs QR vs QR + cradle, on the same shelf inputs
- Observer match: independent shelf record vs the app, every scored run

## 12. Gates before Sentinel runs the cards

Pulse's CI check, or `npm test` locally, should already pass unit tests for: stale observation (R1), wrong tote (R2), wrong case (R3), wrong bay (R4), partial fill (R8), and conflicting or foreign scans. The demo must start from a clean seed with `npm start` and open at http://localhost:8080. Milestone 1 is not accepted until ST-M1 passes on that clean seed in laptop-only mode, under the 10-run bar in §7 (unless Rahul chooses 5).

## 13. Open items

- Exact pitch date, still TBD
- **Pass bar of 10 vs 5 consecutive runs: Rahul should choose.** Until then, QA scores against 10
- Whether electronics will be in hand by Sunday, Nov 22, which decides the load-cell cut
- Rahul's go-ahead to start the laptop demo in this private repo (costs $0, nothing published)
- Re-check all v0.1 thresholds on real hardware when the cradle is in use

Scenario cards are in the appendix below. Record results in [`qa/trial_sheet.csv`](trial_sheet.csv).

---

## Appendix A — Scenario cards

**Author:** Sentinel (QA)  
**Date:** Tuesday, Nov 17, 2026  
**Spec:** SPEC.md v0.1  
**QR payloads:** Signal's label sheet (`labels/stocktrace_labels.pdf`)

Thresholds are from the spec: 30 min location trust, 60% mass drop held within ±20 g for about 1 s, fresh check within 120 s, 2 units closes and 1 is partial, scale zero within ±15 g of tare. Payloads are written in full. Load-cell and scale cards are marked **CONDITIONAL** and are skipped if electronics are not in hand by Sunday, Nov 22.

Default setup, unless a card says otherwise: seed reset; endcap moved A2→B3 (`mapRev` bumped); shelf at B3 shows 0; T01 holds DEMO-CEREAL; T02 holds DEMO-LOOKALIKE; restock task is open for DEMO-CEREAL at B3, assigned tote T01. Laptop-only runs use simulated scale and LED events and the same expected results.

---

## ST-M1 — Milestone 1 sequence (QR-verified tote handoff)

**Mode:** laptop-only first (due Sun Nov 22), then QR, then QR + cradle if not cut  
**Pass bar:** 10 consecutive runs, 3 of them with the deliberate wrong-tote step, zero false closes, observer shelf record matches the app every run. See the test plan §7; Rahul should confirm 10 vs 5 before Friday, Nov 27.  
**Timing:** stocker clock from Claim to VERIFIED.

Walk the SPEC.md §6 sequence in order. Do not skip steps. The event log must contain each step with timestamps. On hardware, the scale tare check must pass before and after the run (within ±15 g) or the run is invalid.

| Step | Action | Expected |
| --- | --- | --- |
| 1 | Open the twin view on the seeded aisle after the endcap move | A2 is shown STALE (grey). B3 is the current location of DEMO-CEREAL. A1, A3, B1, B2 are never offered as a valid target |
| 2 | Stocker taps Claim (OPEN→CLAIMED), then scans `ST:TOTE:T02` | Rejected, message "Wrong tote". State stays CLAIMED. Task does not advance |
| 3 | Scan `ST:TOTE:T01`, then `ST:SKU:DEMO-CEREAL`, and set T01 on cradle slot S1 (real or simulated load increase) | R2 and R3 pass. State becomes LOADED on S1 |
| 4a | At the old bay, scan `ST:BAY:A2` | Rejected, message "Wrong bay". LED stays off. State stays LOADED |
| 4b | At the moved endcap, scan `ST:BAY:B3` | R4 passes. S1 LED turns on. State becomes AT_BAY |
| 5 | Lift T01 from the lit slot S1 (real or simulated drop of ≥ 60% of calibrated mass, stable for about 1 s) | R5 passes. State becomes PLACED. S1 LED turns off |
| 6 | Place 2 units of DEMO-CEREAL at B3. Take a shelf check after the removal and within 120 s, with both `ST:SKU:DEMO-CEREAL` and `ST:BAY:B3` decoding, and confirm visibleQty = 2 | R6, R7, R8 pass. State becomes VERIFIED. Task closes |

**Laptop-only backup:** the same six steps, with simulated load, removal, and LED events. This is the Milestone 1 acceptance run on Sunday, Nov 22.

**Fail if:** any step shows the wrong message or state; the task closes after T02 or after `ST:BAY:A2`; A2 is still treated as a live location; the log is missing a step; the observer's shelf record disagrees with the app; or (hardware) tare is outside ±15 g.

**Shelf-light check (per SPEC.md `c4b521a` §1):** SPEC.md §1 says: "Shelf-bay lights (A1–B3, pins per `firmware/WIRING.md`) are wired but OFF by default and stay off for the whole MVP run (ST-M1 fails if any turns on)." Only the cart slot LEDs S1 and S2 may light. Check every run:

- All 6 shelf lights, A1 A2 A3 B1 B2 B3, stay off from start to finish. Any shelf light on at any point = FAIL.
- The event log and the host LED command log contain no `led` command for A1, A2, A3, B1, B2 or B3 (for example `{"cmd":"led","slot":"B3","on":true}`). Any such command in the log = FAIL, even if the firmware rejected it. Only `S1`, `S2` and `leds_off` LED commands are allowed.
- An on-screen B3 guide is allowed only if it is labeled as a guide and never moves the task forward (Scout, spec owner, in room on Nov 17). An unlabeled guide, a guide at any bay other than the target, or a guide that advances state = FAIL.
- A lit shelf is never evidence. The bay is proven only by the `ST:BAY` scan (R4) plus the fresh shelf check (R6 to R8).

**Guide-only variant (only if Rahul says he meant lights on the store shelf, and SPEC.md is changed to say so):** replace the shelf-light check above with this one.

- Only the target bay's light turns on (B3 after the move). Any other shelf light on, including A2 = FAIL.
- It turns on only at LOADED, after the right tote and case scans, and turns off at PLACED.
- It turns off on any rejection (wrong tote, wrong case, wrong bay, wrong slot) and on cancel.
- It is never evidence. A test lights B3 with no `ST:BAY:B3` scan and the state must stay LOADED. A run passes only on the bay QR scan plus the fresh shelf check.
- If the shelf lights are not wired, an on-screen shelf guide may stand in, labeled as a guide, and must follow the same rules.
- The event log must contain no `led` command for any shelf bay other than the target bay.

---

## Identity and codes

### ST-R2-WRONG-TOTE — Wrong tote rejected

**Mode:** all  
**Action:** Claim the T01 / DEMO-CEREAL task. Scan `ST:TOTE:T02`.  
**Expected:** "Wrong tote". State stays CLAIMED. Task does not advance and must not close.  
**Laptop-only backup:** inject the same payload.  
**Notes:** Used as the deliberate wrong-tote attempt in at least 3 of the 10 ST-M1 runs. Weight of T02 must not be used to accept it.

### ST-R3-WRONG-CASE — Wrong case rejected

**Mode:** all  
**Action:** Claim the task, scan `ST:TOTE:T01`, then scan `ST:SKU:DEMO-LOOKALIKE`.  
**Expected:** "Wrong case". State does not become LOADED. Task does not close. This, not weight, is what catches the similar-weight case.  
**Laptop-only backup:** inject the same payloads.

### ST-R2-SKIP — Skipped tote scan

**Mode:** all  
**Action:** Claim the task. Set a tote on S1 (or simulate a load increase) without scanning a tote QR, or scan only `ST:SKU:DEMO-CEREAL`.  
**Expected:** Tote is not treated as identified. State does not become LOADED. Task does not close.  
**Laptop-only backup:** same, with a simulated load event and no tote scan.

### ST-FOREIGN-QR — Foreign code ignored

**Mode:** all  
**Action:** At a scan step, present a code that does not start with `ST:` (any other QR or barcode).  
**Expected:** Ignored, shown as "Not a StockTrace code". State unchanged.  
**Laptop-only backup:** inject a non-`ST:` string.

### ST-LOC-NOT-BAY — Location sign does not confirm the bay

**Mode:** all  
**Action:** From LOADED, at B3, scan `ST:LOC:ENDCAP-01` or `ST:LOC:BACKROOM-01` instead of a bay label.  
**Expected:** R4 does not pass. Message must not treat this as the correct bay. LED stays off. State stays LOADED. Only `ST:BAY:B3` can move the task to AT_BAY.  
**Laptop-only backup:** inject the `ST:LOC:…` payloads.

---

## Wrong bay (neighbor and other row)

Valid live targets are only A2 (before the move) and B3 (after the move). A1, A3, B1, and B2 are labelled props and must never be a valid target.

### ST-R4-OLD-BAY — Old location A2 after the move

**Mode:** all  
**Action:** After the endcap has moved A2→B3, reach LOADED, then scan `ST:BAY:A2`.  
**Expected:** "Wrong bay". LED stays off. State stays LOADED.  
**Laptop-only backup:** inject `ST:BAY:A2`.  
**Notes:** This is step 4a of ST-M1.

### ST-R4-NEIGHBOR — Neighboring slot B2 vs B3

**Mode:** all  
**Action:** Target is B3. From LOADED, scan `ST:BAY:B2` (same row, next slot).  
**Expected:** "Wrong bay". LED stays off. State stays LOADED. B2 is never a valid target.  
**Laptop-only backup:** inject `ST:BAY:B2`.

### ST-R4-OTHER-ROW — Other shelf row A3 vs B3

**Mode:** all  
**Action:** Target is B3. From LOADED, scan `ST:BAY:A3` (other shelf row).  
**Expected:** "Wrong bay". LED stays off. State stays LOADED. A3 is never a valid target.  
**Laptop-only backup:** inject `ST:BAY:A3`.  
**Also check once:** `ST:BAY:A1` and `ST:BAY:B1` are likewise rejected. No need for a separate card each; note the result on this card or on the sheet.

---

## R1 location trust and map revision

### ST-R1-STALE-MAP — Moved endcap makes A2 stale

**Mode:** all  
**Action:** Seed has a readable observation of DEMO-CEREAL at A2. Move the endcap (A2→B3), which bumps `mapRev`. Open the twin.  
**Expected:** A2 is shown STALE (grey), even if that photo is less than 30 min old, because `mapRev` no longer matches. B3 is the current location of DEMO-CEREAL.  
**Laptop-only backup:** replay the move and the two observations with scripted timestamps.

### ST-R1-EXACT-30 — Observation exactly 30 min old, trusted

**Mode:** laptop-only (scripted timestamps); QR if a frozen clock or recorded observation can hit the boundary  
**Action:** Latest readable observation for the SKU at the current `mapRev` is aged to **exactly 30 min 0 s**. Open the twin.  
**Expected:** R1 accepts. The bay is trusted, not STALE.  
**Laptop-only backup:** this is the primary way to hit the exact boundary.

### ST-R1-OVER-30 — Just over 30 min, stale

**Mode:** laptop-only (scripted timestamps)  
**Action:** Same as ST-R1-EXACT-30, but the observation is **30 min 1 s** old (just over the limit).  
**Expected:** Bay shown STALE (grey). The observation is not used as a live location.

---

## R6 fresh shelf check

Run these from PLACED at B3, after a valid removal of T01 from S1, with a readable pair of `ST:SKU:DEMO-CEREAL` and `ST:BAY:B3` and visibleQty = 2, varying only the check time.

### ST-R6-BEFORE — Check taken before removal

**Mode:** all  
**Action:** Capture the shelf check, then lift the tote. Submit that earlier image as the close check.  
**Expected:** "Old image". State stays PLACED (or does not become VERIFIED). Task does not close.  
**Laptop-only backup:** replay a check timestamp earlier than the removal event.

### ST-R6-EXACT-120 — Check at exactly 120 s

**Mode:** laptop-only (scripted timestamps); hardware if the clock can be held to the second  
**Action:** Capture and submit the shelf check **exactly 120 s** after the removal event, at B3.  
**Expected:** R6 accepts. If R7 and R8 also pass, state becomes VERIFIED.

### ST-R6-OVER-120 — Just over 120 s

**Mode:** laptop-only (scripted timestamps)  
**Action:** Same as ST-R6-EXACT-120, but the check is **121 s** after removal (just over the limit).  
**Expected:** "Old image". Task does not close.

---

## R7 readable and R8 quantity

### ST-R7-MISSING-SKU — Item QR missing

**Mode:** all  
**Action:** From PLACED, at B3, take a check where `ST:BAY:B3` decodes and the item SKU QR does not.  
**Expected:** "Unreadable, retake". Task stays open.  
**Laptop-only backup:** a check with bay QR only.

### ST-R7-MISSING-BAY — Bay QR missing

**Mode:** all  
**Action:** From PLACED, take a check where `ST:SKU:DEMO-CEREAL` decodes and no bay QR decodes in the same check.  
**Expected:** "Unreadable, retake". Task stays open.  
**Laptop-only backup:** a check with SKU QR only.

### ST-R8-TWO — Two units closes

**Mode:** all  
**Action:** From PLACED, a fresh readable check at B3 with visibleQty = 2 (associate-confirmed).  
**Expected:** R8 passes. State becomes VERIFIED. Task closes.  
**Laptop-only backup:** same confirmation in the replay.  
**Notes:** Camera counting is not claimed. This is step 6 of ST-M1.

### ST-R8-PARTIAL — One unit stays partial

**Mode:** all  
**Action:** From PLACED, a fresh readable check at B3 with visibleQty = 1.  
**Expected:** PARTIAL. Task stays open. A later fresh check with visibleQty = 2 can still reach VERIFIED.  
**Laptop-only backup:** submit visibleQty = 1, then a second check with 2.

### ST-R8-ZERO — Zero units not placed

**Mode:** all  
**Action:** From PLACED, a fresh readable check at B3 with visibleQty = 0.  
**Expected:** Treated as not placed. Task does not close and does not reach VERIFIED.  
**Laptop-only backup:** submit visibleQty = 0.

---

## R5 removal and scale health — CONDITIONAL

Skip this whole section if electronics are not in hand by Sunday, Nov 22. Laptop-only Milestone 1 still simulates a passing removal; these cards are for the real (or finely scripted) boundary values.

### ST-R5-EXACT-60 — CONDITIONAL — Exactly 60% mass drop

**Mode:** QR + cradle, or laptop-only with a scripted mass value  
**Action:** At AT_BAY, S1 lit, drop the lit slot's weight by **exactly 60%** of T01's calibrated mass, stable for 10 samples within ±20 g, about 1 s.  
**Expected:** R5 accepts. State becomes PLACED. S1 LED turns off.

### ST-R5-OVER-60 — CONDITIONAL — Just over 60%

**Mode:** QR + cradle, or scripted  
**Action:** Same as ST-R5-EXACT-60, but the drop is just over 60% (for example 61%).  
**Expected:** R5 accepts (≥ 60%). State becomes PLACED. LED off.  
**Notes:** Just over this limit is still a pass, because the rule is a minimum.

### ST-R5-UNDER-60 — CONDITIONAL — Just under 60%

**Mode:** QR + cradle, or scripted  
**Action:** Same setup, drop of **59%** of calibrated mass, held the same way.  
**Expected:** Not a valid removal. State stays AT_BAY. LED stays on. Task does not close.  
**Notes:** This is the reject side of the 60% boundary, included so the limit is tested in both directions.

### ST-R5-WRONG-CART-SLOT — CONDITIONAL — Lift from the unlit slot

**Mode:** QR + cradle, or scripted  
**Action:** T01 is LOADED on S1 and AT_BAY, S1 LED on. Lift the tote (or drop the weight) on the unlit slot S2.  
**Expected:** "Wrong slot" alert. State stays AT_BAY. S1 LED stays on. Task does not close.

### ST-SCALE-EXACT-15 — CONDITIONAL — Tare exactly 15 g off

**Mode:** QR + cradle  
**Action:** Before a scored run, the unloaded reading is **exactly 15 g** from tare (and again after the run, at exactly 15 g or less). Run ST-M1.  
**Expected:** Scale health accepts (within ±15 g). The run is valid for scoring if the sequence also passes.

### ST-SCALE-OVER-15 — CONDITIONAL — Tare just over 15 g off

**Mode:** QR + cradle  
**Action:** Unloaded reading is **16 g** from tare (just over the limit), before or after the run.  
**Expected:** "Recalibrate". The run is **invalid for scoring**, even if the sequence looked right. Do not count it toward the 10 consecutive runs.

---

## Picker, labels, and comparison

### ST-PICK-R1 — Picker uses the trusted bay and verifies SKU

**Mode:** all  
**Action:** After the endcap move, the picker sees the R1 result (B3 current, A2 STALE), goes to B3, scans `ST:SKU:DEMO-CEREAL`, and records found or not found before the task deadline.  
**Expected:** The picker is directed to B3, not A2. A found/not-found record is stored before the deadline. This task is independent of the restock state machine.  
**Laptop-only backup:** replay the picker screen and the SKU scan.  
**Timing:** picker clock from task appearance to found/not found.

### ST-LABELS — Honesty labels are visible on screen

**Mode:** all  
**Action:** Walk the picker, stocker, and twin screens, including any BrainOS data, robot re-check, and LocateAnything overlay if it is shown.  
**Expected:** Simulated data is labeled **simulated**. Robot re-check is labeled **proposed**. LocateAnything, if shown, is labeled **recorded** and **research evaluation, not part of the product**. No Tesla affiliation is claimed. A judge cannot reasonably take a simulated, proposed, or recorded item as live.  
**Laptop-only backup:** same screens.

### ST-COMPARE — Ordinary vs QR vs QR + cradle

**Mode:** timed comparison, same shelf inputs  
**Action:** Run the same DEMO-CEREAL handoff to B3 three ways, if the mode still exists after the cut: (1) ordinary task handling, no QR, (2) QR verification, (3) QR plus cradle. Time picker and stocker separately.  
**Expected:** Each mode is logged on the sheet: times, false closes, repeat trips, and whether the pick was rescued before the deadline. This is measurement, not a single pass/fail, except that QR and QR + cradle must not false-close.  
**Laptop-only backup:** (1) and a simulated-QR laptop run always; (3) only if cradle events can be simulated and the cut was not made.

---

## Card index

| ID | Focus | Conditional? |
| --- | --- | --- |
| ST-M1 | Milestone 1, full sequence | No |
| ST-R2-WRONG-TOTE | `ST:TOTE:T02` rejected | No |
| ST-R3-WRONG-CASE | `ST:SKU:DEMO-LOOKALIKE` rejected | No |
| ST-R2-SKIP | Skipped tote scan | No |
| ST-FOREIGN-QR | Non-`ST:` code ignored | No |
| ST-LOC-NOT-BAY | `ST:LOC:…` does not satisfy R4 | No |
| ST-R4-OLD-BAY | `ST:BAY:A2` after the move | No |
| ST-R4-NEIGHBOR | `ST:BAY:B2` vs target B3 | No |
| ST-R4-OTHER-ROW | `ST:BAY:A3` vs target B3 | No |
| ST-R1-STALE-MAP | mapRev mismatch, A2 stale | No |
| ST-R1-EXACT-30 | Exactly 30 min, trusted | No |
| ST-R1-OVER-30 | 30 min 1 s, stale | No |
| ST-R6-BEFORE | Check before removal | No |
| ST-R6-EXACT-120 | Exactly 120 s, accepted | No |
| ST-R6-OVER-120 | 121 s, "Old image" | No |
| ST-R7-MISSING-SKU | Unreadable, no item QR | No |
| ST-R7-MISSING-BAY | Unreadable, no bay QR | No |
| ST-R8-TWO | 2 units, VERIFIED | No |
| ST-R8-PARTIAL | 1 unit, PARTIAL | No |
| ST-R8-ZERO | 0 units, not placed | No |
| ST-R5-EXACT-60 | Exactly 60% drop | CONDITIONAL |
| ST-R5-OVER-60 | Just over 60% drop | CONDITIONAL |
| ST-R5-UNDER-60 | Just under 60% drop | CONDITIONAL |
| ST-R5-WRONG-CART-SLOT | Unlit S2 lifted | CONDITIONAL |
| ST-SCALE-EXACT-15 | Tare at ±15 g | CONDITIONAL |
| ST-SCALE-OVER-15 | Tare at 16 g, run invalid | CONDITIONAL |
| ST-PICK-R1 | Picker follows R1 to B3 | No |
| ST-LABELS | Honesty labels | No |
| ST-COMPARE | Ordinary vs QR vs cradle | Cradle leg CONDITIONAL |
