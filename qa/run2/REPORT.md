# QA run 2: ST-M1 on d6ef2a7

## Verdict: FAIL

ST-M1 passes. The 10-run bar passes: 10 of 10, 0 false closes, 0 shelf `led` lines. Every boundary and negative card passes. F1, F2 and F3 from run 1 are fixed.

F4 is only partly fixed. During the shelf check (PLACED or PARTIAL), a wrong SKU QR or a wrong bay QR is still logged `accepted:true` ("item QR in check", "bay QR in check"). SPEC.md `b4f4d7c` §5 says a wrong SKU or a wrong bay is a rejection, logged `accepted:false` with a reason. See N1. The task still does not close on these scans, because the shelf check rejects afterwards.

- Tested commit: `d6ef2a75c2c5e5739c8af5f01add312ff626f5c1` (`d6ef2a7`), in a detached worktree at /tmp/st-d6ef2a7. `8947f47` only changes STATUS.md.
- Spec of record: SPEC.md at `b4f4d7c`. SPEC.md is the same at `b4f4d7c` and `d6ef2a7`.
- QA plan: qa/TEST_PLAN.md at `a39b917`, Appendix A, plus the SPEC `b4f4d7c` rules on cancel, scan logging and the guide.
- Date: Tue Nov 17, 2026, about 1:45 PM CST.
- Mode: laptop-only. The engine runs with Pulse's CradleSimulator and SerialProtocol.
- Driver: qa/run2/driver.mjs. It extends qa/run1/driver.mjs and keeps all run 1 cards and per-action shelf and guide checks. It adds:
  - regression cards F1-GUIDE-CLEAR, F2-FORGE-BAR, F3-CANCEL, F4-SCAN-LOG
  - a guide-on-at-AT_BAY check and a guide-off-at-PLACED check in ST-M1
  - a check that every `accepted:false` entry has a reason

## Forge's checks, rerun (inputs only)

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 82 pass, 0 fail | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 13 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, "10-run bar passed", 10 ST-M1 rows, all VERIFIED, observer fields blank | forge_bar_output.csv |

## Totals

- Driver checks: 371 total, 357 pass, 14 fail. All 14 failures are in F4-SCAN-LOG (13 scan and state pairs, plus the matrix summary).
- Invariant breaches (shelf lights, shelf `led` lines, guide bay or state): 0.
- Shelf `led` commands for A1 to B3, engine log plus host log: 0.
- Host LED commands seen: only `{"cmd":"leds_off"}` and `{"cmd":"led","slot":"S1","on":true}`.
- config/rules.json: `shelfGuide: false` (from file and `/api/rules`).

## Run 1 findings

| Run 1 finding | Status | Evidence |
| --- | --- | --- |
| F1 guide not cleared on Wrong tote and Wrong slot | Fixed | F1-GUIDE-CLEAR, 29 of 29. The guide clears on wrong tote at LOADED and at AT_BAY, on wrong SKU (lookalike, and an out-of-order cereal scan), on wrong bay (A2, B2), on LOC, on foreign codes, on Wrong slot (S2 lift at AT_BAY, and S1 lift at LOADED). The guide comes back on B3 at the next accepted step and is off at PLACED. In-memory shelfGuide:true probe: the B3 shelf light goes off after Wrong tote and on cancel (probe_output.txt) |
| F2 Forge's bar not 10 full runs, observer fields hardcoded | Fixed | F2-FORGE-BAR, 4 of 4. 10 rows, all ST-M1, VERIFIED, PASS. Observer, observer_sku, observer_qty and observer_match are blank. closedWhenShouldNot is empty |
| F3 cancel left the state unchanged and could strand the task | Fixed | F3-CANCEL, 26 of 26. Cancel from CLAIMED, LOADED and AT_BAY returns OPEN, slot null, tote and case cleared, both slot LEDs off (engine and simulator), guide null, and logs `task_cancelled accepted:true state:<left>`. A full rerun after each cancel reaches VERIFIED. Cancel at OPEN, PLACED, PARTIAL and VERIFIED is rejected, the state is unchanged, and it logs `accepted:false` with a reason. At PLACED and PARTIAL the check still finishes to VERIFIED afterwards. Cancel at AT_BAY, then at LOADED, then a full rerun: VERIFIED |
| F4 non-accepted scans logged `accepted:true` | Partly fixed | The two run 1 repros are fixed. The lookalike scan at LOADED and `ST:BAY:B3` at CLAIMED are now `accepted:false` with "Ignored: ... not valid at ...". Wrong SKU and bay QRs during the shelf check are still `accepted:true` (N1). Repeat scans are still `accepted:true` (N2) |
| F5 no in-app endcap move | Unchanged, Info | Move is still baked into the seed. Matches the card |
| F6 guide on through AT_BAY | Resolved by spec | SPEC `b4f4d7c`: on from LOADED through AT_BAY. ST-M1 now checks guide B3 at AT_BAY and null at PLACED. Both pass |

## Card table

| Card | Expected | Actual | Result |
| --- | --- | --- | --- |
| ST-M1 1 | Endcap A2 to B3, mapRev bumped, A2 STALE, B3 current, only B3 valid | as expected (A2 stale by map, not age) | PASS |
| ST-M1 2 | T02 gives "Wrong tote", CLAIMED | Wrong tote / CLAIMED | PASS |
| ST-M1 3 | T01 + DEMO-CEREAL on S1 gives LOADED on S1, cart LEDs off, guide B3 | as expected, no shelf LED | PASS |
| ST-M1 4a | `ST:BAY:A2` gives "Wrong bay", LOADED, LEDs off, guide cleared | as expected | PASS |
| ST-M1 4b | `ST:BAY:B3` gives AT_BAY, S1 on, guide B3 again | as expected | PASS |
| ST-M1 5 | Lift S1, stable about 1 s, gives PLACED, S1 off, guide off | as expected | PASS |
| ST-M1 6 | Fresh check +30 s, both QRs, qty 2, gives VERIFIED | VERIFIED | PASS |
| ST-M1 tare, log, shelf | ±15 g before and after, all steps in log with timestamps, 0 shelf breaches, every `accepted:false` has a reason | 0 g / 0 g, none missing, 0 breaches, 0 without reason | PASS |
| ST-R1-STALE-MAP, EXACT-30, OVER-30 | Pre-move trusted, post-move stale. 1800.000 s trusted. 1800.001 s and 1801 s stale | as expected | PASS |
| ST-R6-BEFORE, EXACT-120, OVER-120 | -1 s and +0: Old image. +120.000 s: VERIFIED. +120.001 s and +121 s: Old image | as expected | PASS |
| ST-R5-EXACT-60, OVER-60, UNDER-60 | 60% and 61%: PLACED. 59% and 59.96%: AT_BAY, S1 on | as expected | PASS |
| ST-R5 stability | 9 samples: no PLACED. 10th: PLACED. Noisy: no PLACED | as expected | PASS |
| ST-SCALE-EXACT-15, OVER-15 | ±15 g accepted. 15.1, ±16 g, or 16 g after: Recalibrate, run invalid. Simulator zero_report agrees | as expected | PASS |
| ST-R4 prop bays | A1, A3, B1, B2, A2 at LOADED: Wrong bay, LOADED, LEDs off. None is validTarget | as expected | PASS |
| ST-LOC-NOT-BAY | ST:LOC never gives AT_BAY | as expected | PASS |
| ST-FOREIGN-QR | "Not a StockTrace code", state unchanged | 6 payloads as expected | PASS |
| ST-R5-WRONG-CART-SLOT | S2 lift: Wrong slot, AT_BAY, S1 on | as expected | PASS |
| ST-R8-PARTIAL, ZERO | qty 1 PARTIAL then 2 VERIFIED. qty 0 not placed | as expected | PASS |
| ST-R7-MISSING | Unreadable, retake | as expected | PASS |
| ST-R3-WRONG-CASE | Lookalike: Wrong case, not LOADED. Lookalike or A2 in the check: no close | as expected | PASS |
| ST-R2-SKIP | Not LOADED | CLAIMED | PASS |
| ST-GUIDE-NOT-EVIDENCE | B3 in guide, no bay scan, stays LOADED. S1 lift and fresh check do not advance | as expected | PASS |
| ST-PICK-R1 | Picker sent to B3, found before deadline | as expected | PASS |
| F1-GUIDE-CLEAR | see run 1 findings table | 29 of 29 | PASS |
| F2-FORGE-BAR | see run 1 findings table | 4 of 4 | PASS |
| F3-CANCEL | see run 1 findings table | 26 of 26 | PASS |
| F4-SCAN-LOG | 10 states x 9 payloads. Advancing scans `accepted:true`. All others `accepted:false` with a reason | 77 consistent, 13 not (N1, N2) | FAIL |
| Pass bar | 10 full runs, 3 deliberate wrong-tote runs continue to VERIFIED, 0 false closes, 0 shelf `led` lines | 10 of 10 PASS, runs 3, 6, 9 wrong-tote, 0 false closes, 0 shelf lines | PASS |
| Server | Page serves, SIMULATED labels, guide label | HTTP 200, labels present | PASS |

## Pass bar (trials.csv)

Every run walks the full ST-M1 sequence, with a simulator tare check before and after. Runs 3, 6 and 9 also push the wrong tote: T02, the lookalike case, T02 on S1, `ST:BAY:B3`, a lift of T02 from the unlit S1, and a fresh check. None closed the task. Each then went on with T01 to VERIFIED.

`stocker_s` is wall-clock driver time. The sim clock time in `notes` (36.0 s, or 42.9 s for wrong-tote runs) comes from waits I scripted, not human timings. The observer fields are NA because no observer took part.

## Server

`npm start` in the worktree, then curl, then the server was stopped (server_check.txt).
- `GET /`: HTTP 200, 1463 bytes, "SIMULATED" 2 times.
- `GET /app/ui.js`: HTTP 200, "SIMULATED" 10 times, "guide (on screen only, not a light, not evidence)" 1 time, "shelf lights off (SPEC c4b521a)" 1 time.
- `/api/rules`: shelfGuide false.
- API walk: LOADED gives guide B3 and no shelf LED. `/api/cancel` gives OPEN, guide null, cart LEDs off, and last event `task_cancelled accepted:true state:LOADED`. There are no `led` events.

## New findings

### N1. Wrong SKU or wrong bay QR during the shelf check is logged `accepted:true`. Severity: Medium. Causes the FAIL.

Repro (F4-SCAN-LOG, probe_output.txt):
1. Reset. Claim, scan T01, scan DEMO-CEREAL, place T01 on S1, scan `ST:BAY:B3`, lift S1. State is PLACED.
2. Scan `ST:BAY:A2`. The log reads `rule R7, accepted:true, "bay QR in check"`. The pending check now holds bay A2.
3. Same with `ST:BAY:B2`, and with `ST:SKU:DEMO-LOOKALIKE` ("item QR in check"). The same happens at PARTIAL.
4. A shelf check with qty 2 then gives "Wrong bay" and stays PLACED. No false close.

Cause: app/lib/engine.mjs lines 451 and 490 log every SKU or bay QR at PLACED or PARTIAL as accepted, whichever QR it is.

Fix: at PLACED or PARTIAL, log a SKU other than the task SKU, or a bay other than the target bay, as `accepted:false` with "Wrong case" or "Wrong bay". Don't overwrite a pending correct value with it.

### N2. Repeat scans of an already recorded step are logged `accepted:true`. Severity: Low. Needs Scout's ruling.

Repro (F4-SCAN-LOG):
- Claim and scan T01. Scan `ST:TOTE:T01` again. The log reads `accepted:true, "tote recorded"` and nothing changes. Same after the case scan, for `ST:SKU:DEMO-CEREAL` again ("case recorded").
- At PLACED, after `ST:SKU:DEMO-CEREAL`, scan it again. The log reads `accepted:true, "item QR in check"`.

The SPEC says only a scan that causes a transition is `accepted:true`. A repeat scan causes none. I count the first tote, case and check QR scans as moving the task forward, so they should be `accepted:true`. Scout should say whether repeats should be `accepted:false` ("already recorded") or are fine as they are. This doesn't decide the verdict on its own.

## Not tested

- No live QR scanner. Payloads were injected as strings.
- No webcam or camera shelf check. Checks were injected with decoded flags and a confirmed quantity.
- No real ESP32 and no real load cells. All cradle and LED events came from Pulse's CradleSimulator.
- No independent observer shelf record. observer_match is NA, so the plan's observer condition is not met by this run.
- No props checklist. No person-timed runs.
- The page wasn't drawn in a browser. Labels were checked in the served source only.
- shelfGuide:true was only probed in memory (probe_guide_mode.mjs). It was not tested as a mode.
- ST-COMPARE not run.

## Files

- driver.mjs: run with `ST_ROOT=<checkout at d6ef2a7> ST_COMMIT=d6ef2a7 node qa/run2/driver.mjs qa/run2`. It exits 1 while N1 and N2 stand.
- driver_output.txt, results.json: summary and every check.
- trials.csv: pass bar, in the qa/trial_sheet.csv columns.
- transitions.jsonl, engine_events.jsonl, host_led.jsonl: full logs.
- npm_test.txt, run_milestone.txt, forge_bar_output.csv: Forge's checks, rerun.
- server_check.txt: server check.
- probe_guide_mode.mjs, probe_output.txt: in-memory shelfGuide:true probe and the N1 follow-up.
