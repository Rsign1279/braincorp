# QA run 1: ST-M1 on ad72dc6

## Verdict: FAIL

ST-M1 itself passes, and so does the 10-run bar (10 of 10, 0 false closes, 0 shelf `led` lines). The build fails one of the on-screen guide rules. The B3 guide does not clear on two rejection paths: "Wrong tote" when the task is at LOADED or AT_BAY, and "Wrong slot" at AT_BAY. The rule says the guide is allowed only if it clears on rejection. See F1. The fix is small and is in the app only.

- Tested commit: `ad72dc6f34d8b83a32317e069a942d6409d20933` (`ad72dc6`), in a detached worktree at /tmp/st-ad72dc6. `0dfaf03` only changes STATUS.md.
- Spec of record: SPEC.md at `c4b521a`. SPEC.md is the same at `c4b521a` and `ad72dc6`.
- QA plan: qa/TEST_PLAN.md at `a39b917`, Appendix A.
- Date: Tue Nov 17, 2026, about 1:35 PM CST.
- Mode: laptop-only. The engine (app/lib/engine.mjs) runs with Pulse's CradleSimulator and SerialProtocol (firmware/host/serialProtocol.mjs).
- Driver: qa/run1/driver.mjs, written by Sentinel. It does not use Forge's scenarios.mjs or tests. It logs every command sent to the simulated cradle (host_led.jsonl), every engine event (engine_events.jsonl), and every state transition (transitions.jsonl). After every action it checks that:
  - shelfGuide is false
  - state.shelfLeds, the simulator LEDs and bays[].shelfLed are all off for A1 to B3
  - no `led` command for A1 to B3 is in the engine log or host log
  - the guide is only at the target bay
  - the guide shows only at LOADED or AT_BAY

## Step 1: Forge's checks, rerun

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 76 pass, 0 fail | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, `"status": "VERIFIED"`, 13 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, "10-run bar passed". But see F2 | forge_bar_output.csv |

These are inputs only, not the verdict.

## Totals

- Driver checks: 285 total, 282 pass, 3 fail. All 3 failures are F1.
- Invariant breaches (shelf lights, shelf `led` lines, guide bay or state): 0.
- Shelf `led` commands for A1 to B3, engine log plus host log, all contexts: 0.
- Host LED commands seen, all contexts: only `{"cmd":"leds_off"}` and `{"cmd":"led","slot":"S1","on":true}`. S1 off happens through `leds_off`.
- Firmware simulator error responses: 0 (no shelf command was ever sent for it to refuse).
- config/rules.json: `shelfGuide: false` (read from file and from `/api/rules`).

## Card table

| Card | Expected | Actual | Result |
| --- | --- | --- | --- |
| ST-M1 1 | Endcap A2 to B3, mapRev bumped, A2 STALE, B3 current, only B3 valid | endcapMoved A2 to B3, mapRev 2, A2 photo mapRev 1, A2 stale by map, not by age (600 s old), B3 trusted, validTargets = B3 | PASS (see F5) |
| ST-M1 2 | Claim, then `ST:TOTE:T02` gives "Wrong tote", stays CLAIMED | Wrong tote / CLAIMED | PASS |
| ST-M1 3 | T01 + DEMO-CEREAL + place on S1 gives LOADED on S1, cart LEDs off | LOADED on S1, S1 off, S2 off, screenGuide B3, no shelf LED | PASS |
| ST-M1 4a | `ST:BAY:A2` gives "Wrong bay", LEDs off, LOADED | Wrong bay / LOADED / S1 off S2 off, guide cleared | PASS |
| ST-M1 4b | `ST:BAY:B3` gives AT_BAY, S1 on | AT_BAY / S1 on / S2 off | PASS |
| ST-M1 5 | Lift S1 100%, stable about 1 s, gives PLACED, S1 off | 11 samples at 100 ms: PLACED / S1 off | PASS |
| ST-M1 6 | Fresh check within 120 s, both QRs, qty 2, gives VERIFIED | +30 s, both QRs scanned: VERIFIED | PASS |
| ST-M1 tare | Zero within ±15 g before and after | 0 g and 0 g through simulator `zero_report`, accepted | PASS |
| ST-M1 log | Each step in event log with timestamps | all 10 required entries present | PASS |
| ST-M1 shelf | All 6 shelf lights off, no shelf `led` line | 0 breaches | PASS |
| ST-R1-STALE-MAP | Same photo trusted before move, STALE after mapRev bump | pre-move seed: trusted. Shipped seed: stale by map | PASS |
| ST-R1-EXACT-30 | 1800.000 s old: trusted | trusted, not stale | PASS |
| ST-R1-OVER-30 | 1800.001 s and 1801 s: STALE | stale both, b3Current false | PASS |
| ST-R6-BEFORE | Check at removal -1 s and at removal +0: "Old image" | Old image / PLACED both | PASS |
| ST-R6-EXACT-120 | Check at +120.000 s: VERIFIED | VERIFIED | PASS |
| ST-R6-OVER-120 | +120.001 s and +121 s: "Old image" | Old image / PLACED both | PASS |
| ST-R5-EXACT-60 | Exactly 60% drop (2500 to 1000 g): PLACED, S1 off | PLACED / S1 off | PASS |
| ST-R5-OVER-60 | 61%: PLACED | PLACED | PASS |
| ST-R5-UNDER-60 | 59% and 59.96%: AT_BAY, S1 on | AT_BAY / S1 on both | PASS |
| ST-R5 stability (extra) | 9 samples: no PLACED. 10th: PLACED. Noisy 0/50 g: no PLACED | as expected | PASS |
| ST-SCALE-EXACT-15 | +15 g and -15 g: accepted, run valid | engine accepted, simulator `zero_report` ok=true | PASS |
| ST-SCALE-OVER-15 | 15.1, 16, -16 g before, or 16 g after: "Recalibrate", run invalid | Recalibrate, runValid false, simulator ok=false | PASS |
| ST-R4 prop bays | A1, A3, B1, B2 (and A2) at LOADED: "Wrong bay", LOADED, LEDs off. None is validTarget | as expected | PASS |
| ST-LOC-NOT-BAY | `ST:LOC:ENDCAP-01`, `ST:LOC:BACKROOM-01` never give AT_BAY | "Location sign does not confirm the bay" / LOADED / LEDs off. Later `ST:BAY:B3` gives AT_BAY | PASS |
| ST-FOREIGN-QR | Non-ST codes: "Not a StockTrace code", state unchanged | EAN digits, HELLO, `ST:`, lower-case `st:BAY:B3`, `ST:FOO:BAR`, a URL: all as expected | PASS |
| ST-R5-WRONG-CART-SLOT | Lift unlit S2: "Wrong slot", AT_BAY, S1 stays on | Wrong slot / AT_BAY / S1 on. Later S1 lift gives PLACED | PASS |
| ST-R8-PARTIAL | qty 1: PARTIAL. Later qty 2: VERIFIED | as expected | PASS |
| ST-R8-ZERO | qty 0: not placed, no close | "not placed" / PLACED | PASS |
| ST-R7-MISSING | SKU QR or bay QR missing: "Unreadable, retake" | as expected | PASS |
| ST-R3-WRONG-CASE | DEMO-LOOKALIKE case: "Wrong case", not LOADED. Lookalike or A2 in the fresh check: no close | as expected | PASS |
| ST-R2-SKIP | No tote scan: not LOADED | CLAIMED | PASS |
| Cancel clears guide | Cancel at LOADED or AT_BAY clears guide and cart LEDs | screenGuide null, S1 off | PASS (see F3) |
| Guide clears on rejection | Any rejection at LOADED or AT_BAY clears the guide | Cleared on Wrong bay, LOC, foreign, Wrong case. NOT cleared on Wrong tote (LOADED, AT_BAY) or Wrong slot (AT_BAY) | FAIL (F1) |
| Guide clears at PLACED | screenGuide null at PLACED | null | PASS |
| Guide card | B3 in screenGuide with no bay scan, state stays LOADED | screenGuide B3, only B3 flagged, LOADED. Still LOADED 10 min later. S1 lift gives no PLACED. Fresh check gives no close | PASS |
| Guide label | Labeled as a guide | ui.js: "guide (on screen only, not a light, not evidence)" | PASS |
| ST-PICK-R1 | Picker sent to B3, A2 stale, found recorded before deadline | as expected | PASS |
| Pass bar | 10 consecutive full runs, 3 deliberate wrong-tote, 0 false closes, 0 shelf `led` lines | 10 of 10 PASS, runs 3, 6, 9 wrong-tote, 0 false closes, 0 shelf lines | PASS |
| Server | Page serves, SIMULATED labels, guide label | HTTP 200, labels present (see step 4) | PASS |

Full per-check detail: results.json.

## Pass bar (trials.csv)

Every run walks the full ST-M1 sequence, including the T02 scan at step 2, with a simulator tare check before and after. Runs 3, 6 and 9 also push the wrong tote as far as it goes before the T01 path: T02 scan, then DEMO-LOOKALIKE case, T02 placed on S1, `ST:BAY:B3`, a lift of T02 from the unlit S1, and a fresh check of B3 with qty 2. None of them closed the task. The task stayed CLAIMED, the lift gave "Wrong slot" and the check gave "Old image".

Timings: `stocker_s` is wall-clock driver time (0.000 to 0.001 s). The sim clock time from start to VERIFIED is in `notes`: 36.0 s for normal runs and 42.9 s for wrong-tote runs. Those durations are scripted waits in the driver (4 s before the lift, a 1 s lift window, a check at +30 s, and 5 s in the wrong-tote push). They are not human timings. picker_s, observer and observer_match are blank or NA because no person or observer took part.

## Step 4: server

`npm start` in the worktree, then curl, then the server was stopped (server_check.txt).

- `GET /`: HTTP 200, text/html, 1463 bytes. "SIMULATED" appears 2 times in index.html.
- `GET /app/ui.js`: HTTP 200. "SIMULATED" appears 10 times. The guide label text "guide (on screen only, not a light, not evidence)" appears 1 time, and so does "shelf lights off (SPEC c4b521a)".
- `/api/rules`: shelfGuide = false.
- API walk to LOADED: screenGuide B3, no shelf LED on, no `led` events.
- Not done: the page is drawn in the browser by ui.js. I checked the served source, not a drawn page. No browser screenshot was taken in this run.

## Findings

### F1. Guide does not clear on "Wrong tote" or "Wrong slot". Severity: Medium. Breaks the guide rule, so the verdict is FAIL.

Repro (driver card ST-GUIDE-CLEAR, or by hand on `npm start`):
1. Reset. Claim. Scan `ST:TOTE:T01`, `ST:SKU:DEMO-CEREAL`. Place T01 on S1. State is LOADED and screenGuide is B3.
2. Scan `ST:TOTE:T02`. Message is "Wrong tote", state stays LOADED, and screenGuide is still B3.
3. Same at AT_BAY (after `ST:BAY:B3`): "Wrong tote", and screenGuide is still B3.
4. With T02 on S2 and the task at AT_BAY, lift S2. Message is "Wrong slot", and screenGuide is still B3.

Cause: app/lib/engine.mjs line 385, the tote-scan branch for states after CLAIMED, calls `setMessage` and not `rejectScan`. Line 500, the `wrong_slot` branch, does the same. Only `rejectScan` clears the guide.

Impact today: on screen only. No light turns on and the state never moves forward, so there's no false close. But if shelfGuide is ever set to true, the same paths would leave a real B3 shelf light on after a rejection. I checked that with an in-memory rules override (config file untouched): after "Wrong tote" at LOADED, shelfLeds still shows B3 on (probe_output.txt).

Fix: route both paths through `rejectScan` (or call `turnOffShelfGuide`). Add a test for each.

### F2. Forge's 10-run bar is not the bar in the plan. Severity: Medium (test harness, not the app).

Repro: `node scripts/run-milestone.mjs bar` (forge_bar_output.csv).
- Runs 8, 9 and 10 are `ST-R2-WRONG-TOTE` rows that stop at CLAIMED after the T02 scan. Only 7 of 10 are full runs. The plan and SPEC §6 call for 10 consecutive full runs, 3 of them with the deliberate wrong-tote step.
- Runs 1 to 7 hardcode `observer_match: Y`, `observer_sku: DEMO-CEREAL`, `observer_qty: 2`, but no observer took part. A reader could take that for a real observer record.

Fix: run 10 full sequences, and leave the observer fields blank or NA in simulated runs. Don't use this output as the milestone record. Use qa/run1/trials.csv.

### F3. Cancel does not change task state, and cancel at AT_BAY can strand the task. Severity: Low (the spec doesn't define what cancel does).

Repro (probe_output.txt):
1. Reach AT_BAY (S1 on). Cancel. State stays AT_BAY, S1 goes off, screenGuide is null.
2. Scan `ST:BAY:B3` again. State stays AT_BAY, S1 stays off.
3. Lift S1. "Wrong slot", because S1 is unlit. The task is stuck until reset.

Cancel at LOADED clears the guide, but the task stays LOADED and carries on to AT_BAY on the next `ST:BAY:B3` without a new claim. No false close. Ask Scout to define cancel (back to OPEN, or a CANCELLED state).

### F4. Event log marks some non-accepted scans as `accepted: true`. Severity: Low.

Repro (card ST-LOG-ACCURACY):
- At LOADED, scan `ST:SKU:DEMO-LOOKALIKE`. The log gets `rule R3, accepted true`, with no message (engine.mjs line 431). State is unchanged.
- At CLAIMED, scan `ST:BAY:B3`. The log gets `rule R4, accepted true` while the state stays CLAIMED (line 472). This happens in every deliberate wrong-tote run.

Neither one moves state or closes the task. But I read the event log as evidence, and it shows those scans as accepted. They should log as ignored or rejected.

### F5. No in-app endcap move. Severity: Info.

The A2 to B3 move is baked into data/seed/seed.json (`endcapMoved: true`, `mapRev: 2`, the A2 photo at mapRev 1). No action bumps mapRev at run time. Card step 1 says to open the twin "after the endcap move", so this matches the card. R1 map logic was checked by comparing a pre-move seed (A2 trusted) to the shipped seed (A2 stale by map, same 10-minute-old photo).

### F6. Guide stays on through AT_BAY. Severity: Info.

After a clean `ST:BAY:B3`, screenGuide stays B3 until PLACED. That matches Forge's and Pulse's description (LOADED to PLACED), and the rules don't forbid it. I note it so Scout can confirm.

## Not tested

- No live QR scanner. All payloads were injected as strings.
- No webcam or camera shelf check. Fresh checks were injected with decoded flags and a confirmed quantity.
- No real ESP32 and no real load cells. All weight, load, unload, wrong_slot, LED and zero_report events came from Pulse's CradleSimulator. HX711 noise, drift and real tote mass were not tested.
- No independent observer shelf record. The runs are simulated, so observer_match is NA, and the ST-M1 pass bar term "observer shelf record matches the app every run" is not met by this run.
- No props checklist (props_checklist_ok NA).
- No person-timed runs. picker_s is blank and stocker_s is driver time.
- The page wasn't drawn in a browser. Labels were checked in the served source only.
- The shelfGuide: true path was only probed in memory for F1. It was not tested as a mode.
- ST-COMPARE and ST-LABELS beyond the SIMULATED and guide text were not run.

## Files

- driver.mjs: the driver. Run it with `ST_ROOT=<checkout at ad72dc6> ST_COMMIT=ad72dc6 node qa/run1/driver.mjs qa/run1`. It exits 1 while F1 stands.
- driver_output.txt, results.json: summary and every check.
- trials.csv: pass bar, in the qa/trial_sheet.csv columns.
- transitions.jsonl, engine_events.jsonl, host_led.jsonl: full logs.
- npm_test.txt, run_milestone.txt, forge_bar_output.csv: Forge's checks, rerun.
- server_check.txt: step 4.
- probe_cancel_and_guide_mode.mjs, probe_output.txt: repro for F1 (guide mode) and F3.
