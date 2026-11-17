# QA run 3: ST-M1 on 21a0372

## Verdict: PASS (laptop-only)

ST-M1 passes. The 10-run bar passes: 10 of 10, 0 false closes, 0 shelf `led` lines. Every boundary and negative card passes. All run 1 and run 2 findings that blocked the milestone are fixed.

One new Low finding (N3, reason text in the shelf-check input path) and one Info note (N4) are open. Neither blocks the milestone. PASS covers the laptop-only run only. It does not cover the hardware or observer parts of the plan (see "Not tested").

- Tested commit: `21a03722bf38d389757e612228ffb4cb116e5b83` (`21a0372`). It sits on `13c07c9` (N1 fix), in a detached worktree at /tmp/st-21a0372. `947e384` and `bc5efb6` only change STATUS.md.
- Spec of record: SPEC.md at `be67f23`. SPEC.md is the same at `be67f23` and `21a0372`.
- QA plan: qa/TEST_PLAN.md at `a39b917`, Appendix A, plus SPEC `b4f4d7c` and `be67f23` §5.
- Date: Tue Nov 17, 2026, about 1:55 PM CST.
- Mode: laptop-only. The engine runs with Pulse's CradleSimulator and SerialProtocol.
- Driver: qa/run3/driver.mjs. It extends qa/run2/driver.mjs and keeps all earlier cards and per-action shelf and guide checks. Changes for be67f23:
  - an independent be67f23 model drives the F4 matrix: 15 states x 9 payloads, each expected to advance, be a duplicate, or be rejected
  - new N2-DUPLICATE card (duplicates at every state)
  - new N1-RECOVERY card (correct check after a wrong one)
  - N1 checks added to F1-GUIDE-CLEAR
  - F1 now leaves out duplicates

## Run 2 expectations changed to follow be67f23

| Scan | Run 2 expectation (b4f4d7c) | Run 3 expectation (be67f23) |
| --- | --- | --- |
| `ST:TOTE:T01` at LOADED or AT_BAY | rejection, guide clears | duplicate, guide unchanged |
| `ST:SKU:DEMO-CEREAL` at LOADED or AT_BAY | rejection, guide clears | duplicate, guide unchanged |
| `ST:BAY:B3` at AT_BAY | rejection, guide clears | duplicate, guide unchanged |
| `ST:TOTE:T01`, `ST:SKU:DEMO-CEREAL`, `ST:BAY:B3` at VERIFIED | rejection | duplicate (the evidence was already recorded) |
| Repeat T01 or case at CLAIMED, repeat check QR at PLACED | N2 asked for a ruling | duplicate, `accepted:false`, reason `duplicate` |

Run 2's F1 card included T01, DEMO-CEREAL and B3 as rejections at LOADED and AT_BAY. Run 3 moves them to N2-DUPLICATE.

## Forge's checks, rerun (inputs only)

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 87 pass, 0 fail | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 13 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10 ST-M1 rows, all VERIFIED and PASS, observer fields blank | forge_bar_output.csv |

## Totals

- Driver checks: 394 total, 394 pass, 0 fail.
- F4 matrix: 135 of 135 pairs match be67f23 (12 advance, 26 duplicate, 97 reject).
- Invariant breaches (shelf lights, shelf `led` lines, guide bay or state): 0.
- Shelf `led` commands for A1 to B3, engine log plus host log: 0.
- Host LED commands seen: only `{"cmd":"leds_off"}` and `{"cmd":"led","slot":"S1","on":true}`.
- config/rules.json: `shelfGuide: false` (from file and `/api/rules`).

## Prior findings

| Finding | Status | Evidence |
| --- | --- | --- |
| Run 1 F1: guide not cleared on Wrong tote and Wrong slot | Fixed | F1-GUIDE-CLEAR, 29 of 29. The guide clears on T02, the lookalike, A2, B2, LOC and foreign codes at LOADED and AT_BAY, and on Wrong slot (S2 at AT_BAY, S1 at LOADED). It comes back on B3 at the next accepted step and is off at PLACED |
| Run 1 F2: Forge's bar | Fixed | F2-FORGE-BAR, 4 of 4. 10 full ST-M1 rows, VERIFIED, PASS, observer fields blank |
| Run 1 F3: cancel | Fixed | F3-CANCEL, 26 of 26. Same checks as run 2, all pass |
| Run 1 F4 / run 2 N1: wrong SKU or bay QR in the shelf check logged accepted | Fixed | At PLACED and PARTIAL, A2 and B2 give "Wrong bay" and the lookalike gives "Wrong SKU". All are `accepted:false`, never stored as pending evidence, the guide is null, and the state is unchanged. A wrong QR after a correct one does not overwrite the pending evidence |
| Run 2 N2: repeat scans logged accepted | Fixed, per be67f23 | N2-DUPLICATE, 18 of 18. Repeats return `accepted:false`, reason `duplicate`, and change nothing |
| Run 1 F5: no in-app endcap move | Unchanged, Info | Matches the card |
| Run 1 F6: guide through AT_BAY | Resolved by spec | ST-M1 checks guide B3 at AT_BAY and null at PLACED. Both pass |

## Card table

| Card | Expected | Actual | Result |
| --- | --- | --- | --- |
| ST-M1 steps 1 to 6 | Same as runs 1 and 2, plus guide B3 at LOADED and AT_BAY, cleared at Wrong bay and at PLACED | as expected, VERIFIED | PASS |
| ST-M1 tare, log, shelf | ±15 g before and after, all steps logged with timestamps, 0 shelf breaches, every `accepted:false` has a reason | as expected | PASS |
| ST-R1-STALE-MAP, EXACT-30, OVER-30 | Pre-move trusted, post-move stale. 1800.000 s trusted. 1800.001 s and 1801 s stale | as expected | PASS |
| ST-R6-BEFORE, EXACT-120, OVER-120 | -1 s and +0: Old image. +120.000 s: VERIFIED. +120.001 s and +121 s: Old image | as expected | PASS |
| ST-R5-EXACT-60, OVER-60, UNDER-60, stability | 60% and 61%: PLACED. 59% and 59.96%: AT_BAY. Fewer than 10 samples or noisy: no PLACED | as expected | PASS |
| ST-SCALE-EXACT-15, OVER-15 | ±15 g accepted. 15.1 g, ±16 g, or 16 g after: Recalibrate, run invalid | as expected | PASS |
| ST-R4 prop bays, ST-LOC-NOT-BAY, ST-FOREIGN-QR | Wrong bay. LOC never gives AT_BAY. Foreign codes: "Not a StockTrace code" | as expected | PASS |
| ST-R5-WRONG-CART-SLOT | Wrong slot, AT_BAY, S1 on | as expected | PASS |
| ST-R8-PARTIAL, ZERO, ST-R7-MISSING, ST-R3-WRONG-CASE, ST-R2-SKIP | as in the plan | as expected | PASS |
| ST-GUIDE-NOT-EVIDENCE | Guide B3 with no bay scan stays LOADED. A lift or a check doesn't advance | as expected | PASS |
| ST-PICK-R1 | Picker sent to B3, found before deadline | as expected | PASS |
| F1-GUIDE-CLEAR (excluding duplicates, plus N1) | Every rejection clears the guide, state unchanged | 29 of 29 | PASS |
| F3-CANCEL | Allowed states go to OPEN and a rerun verifies. Disallowed states are rejected | 26 of 26 | PASS |
| F4-SCAN-LOG matrix | 135 pairs match the be67f23 model | 135 of 135 | PASS |
| N2-DUPLICATE | 17 duplicate cases plus a full run with a duplicate at every step | 18 of 18 | PASS |
| N1-RECOVERY | After each of 7 wrong-check variants, a correct check gives VERIFIED (qty 2) or PARTIAL (qty 1) | 18 of 18 | PASS |
| F2-FORGE-BAR | 10 full rows, observer fields blank | 4 of 4 | PASS |
| Pass bar | 10 full runs, 3 deliberate wrong-tote runs to VERIFIED, 0 false closes, 0 shelf `led` lines | 10 of 10, runs 3, 6, 9 wrong-tote | PASS |
| Server | Page serves, SIMULATED labels, guide label | as expected | PASS |

### Duplicate cases (N2-DUPLICATE)

Each case checks four things: `accepted:false`, reason `duplicate`, the task object unchanged, and the guide and cart LEDs unchanged.

- T01 twice: at CLAIMED, LOADED (guide B3 stays B3), LOADED after a Wrong bay (guide null stays null), AT_BAY, PLACED, VERIFIED.
- Case twice: at CLAIMED (case first), CLAIMED (tote then case), LOADED, AT_BAY.
- B3 twice: at AT_BAY (guide B3 and S1 on stay as they are), VERIFIED.
- Correct check SKU twice: at PLACED, PARTIAL, VERIFIED.
- Correct check bay twice: at PLACED, PARTIAL.
- A full run with a duplicate at every step: VERIFIED.

### Recovery cases (N1-RECOVERY)

Each wrong step is followed by a correct check, once with qty 2 (expect VERIFIED) and once with qty 1 (expect PARTIAL). All 14 runs reached the expected state. Wrong steps tried:
- wrong bay QR (A2)
- wrong SKU QR (lookalike)
- wrong bay QR then wrong SKU QR
- a check with the bay QR missing
- a check at A2
- a check with qty 0
- a check before removal

Also: correct QRs, then wrong QRs, then a check: the pending evidence stays DEMO-CEREAL and B3, and the check gives VERIFIED. And: PARTIAL, then A2 ("Wrong bay", stays PARTIAL), then a correct check: VERIFIED.

## Pass bar (trials.csv)

The method is the same as runs 1 and 2. Every run walks the full ST-M1 sequence, with a simulator tare check before and after. Runs 3, 6 and 9 push the wrong tote (T02, the lookalike, T02 on S1, B3, a lift, a check) and then go on with T01 to VERIFIED.

`stocker_s` is wall-clock driver time. The sim clock time in `notes` comes from waits I scripted. The observer fields are NA.

## Server

`npm start` in the worktree, then curl, then the server was stopped (server_check.txt).
- `GET /`: HTTP 200, "SIMULATED" 2 times.
- `GET /app/ui.js`: HTTP 200, "SIMULATED" 10 times, guide label 1 time, "shelf lights off (SPEC c4b521a)" 1 time.
- `/api/rules`: shelfGuide false.
- API walk:
  - LOADED: guide B3, no shelf LED.
  - Repeat T01: `accepted:false "duplicate"`, guide stays B3.
  - `ST:BAY:A2` at PLACED: `accepted:false "Wrong bay"`, pending null.
  - The only `led` event is S1 on.

## New findings

### N3. A wrong SKU in the shelf-check input logs reason "Wrong case", not "Wrong SKU". Severity: Low.

Repro (probe_run3.mjs, probe_output.txt):
1. Reach PLACED.
2. Run `shelfCheck({ bayId: "B3", sku: "DEMO-LOOKALIKE", visibleQty: 2 })`.

The log reads `shelf-check, R7, accepted:false, "Wrong case"`, and the state stays PLACED. The scan path gives "Wrong SKU", as be67f23 says. The check-input path (app/lib/rules.mjs `evaluateShelfCheck`, `MESSAGES.wrongCase`) gives "Wrong case". It is still a rejection with no close, so only the reason text differs. A wrong bay in the check input gives "Wrong bay", which matches. Scout should say whether be67f23's "Wrong SKU" covers the check input too. My ST-R3 card still expects "Wrong case" there, from the plan.

### N4. In shelfGuide:true mode, the shelf light going off at PLACED is not in the engine event log. Severity: Info. Not the MVP mode.

In-memory probe, config file untouched:
- Duplicates keep the B3 light on. Rejections turn it off. The next accepted step turns it back on.
- At PLACED the light goes off through `leds_off` on the host, but the engine log has no B3-off line. The run logged 3 shelf `led` lines: on, off, on.

That only matters if Rahul enables shelf lights.

## Not tested

- No live QR scanner. Payloads were injected as strings.
- No webcam or camera shelf check. Checks were injected with decoded flags and a confirmed quantity.
- No real ESP32 and no real load cells. All cradle and LED events came from Pulse's CradleSimulator.
- No independent observer shelf record. observer_match is NA, so the plan's observer condition is not met by this run.
- No props checklist. No person-timed runs.
- The page wasn't drawn in a browser. Labels were checked in the served source only.
- shelfGuide:true was only probed in memory. It was not tested as a mode.
- ST-COMPARE not run.

## Files

- driver.mjs: run with `ST_ROOT=<checkout at 21a0372> ST_COMMIT=21a0372 node qa/run3/driver.mjs qa/run3`. It exits 0.
- driver_output.txt, results.json: summary and every check.
- trials.csv: pass bar, in the qa/trial_sheet.csv columns.
- transitions.jsonl, engine_events.jsonl, host_led.jsonl: full logs.
- npm_test.txt, run_milestone.txt, forge_bar_output.csv: Forge's checks, rerun.
- server_check.txt: server check.
- probe_run3.mjs, probe_output.txt: shelfGuide:true probe (N4) and the check-input reason (N3).
