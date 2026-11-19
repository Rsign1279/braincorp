> **SUPERSEDED (Sentinel, Nov 19).** This is the Nov 17 draft. It is missing the shelf-light check. The cards of record are `qa/TEST_PLAN.md` Appendix A. Run trials from there, not from this file.

# StockTrace Scenario Cards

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
