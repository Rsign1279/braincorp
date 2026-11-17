# QA run 4: ST-M1 regression on 0b1a9cc

## Verdict: PASS (laptop-only, simulated hardware)

ST-M1 passes on Forge's N3/N4 fix. The 10-run bar passes: 10 of 10, 0 false closes, 0 shelf `led` lines in default mode (`shelfGuide:false`). All prior run 3 checks still pass. N3 and N4, which were open after run 3, are fixed on `0b1a9cc` per SPEC `862386b`.

PASS covers the laptop-only run only. It does not cover the hardware or observer parts of the plan (see "Not tested").

- Tested commit: `0b1a9cc75e4effcc72f2cb46a71dd4ae825ba11c` (`0b1a9cc`). Detached worktree at `/tmp/stocktrace-0b1a9cc`. `e07745b` only changes STATUS.md.
- Spec of record: SPEC.md at `862386b`, unchanged at `0b1a9cc`. Section 5 includes both 862386b rules: a lookalike/wrong SKU is always "Wrong SKU" (scan path and shelf check alike; no "Wrong case"); every LED change, including `leds_off` and a shelf light turning off when `shelfGuide` is on, is written to the event log.
- QA plan: qa/TEST_PLAN.md, plus SPEC `b4f4d7c`, `be67f23`, and `862386b` §5.
- Date: Tue Nov 17, 2026, about 2:04 PM CST (America/Chicago).
- Mode: laptop-only. The engine runs with Pulse's CradleSimulator and SerialProtocol.
- Driver: qa/run4/driver.mjs. It extends qa/run3/driver.mjs and keeps all earlier cards (394 checks). New cards: N3-WRONG-SKU (11) and N4-LED-LOG (48).

## Run 3 expectations changed to follow 862386b

| Check | Run 3 expectation (be67f23 / earlier wording) | Run 4 expectation (862386b §5) | Justifying spec line |
| --- | --- | --- | --- |
| Deliberate wrong-tote lookalike scan (`ST:SKU:DEMO-LOOKALIKE` at CLAIMED) | reason "Wrong case" | reason "Wrong SKU" | "a lookalike/wrong SKU is always "Wrong SKU" (scan path and shelf check alike; no "Wrong case")." |
| ST-R3-WRONG-CASE, case scan | `lastRejection` "Wrong case" | "Wrong SKU" | same line |
| ST-R3-WRONG-CASE, lookalike in `shelfCheck` | message "Wrong case" | "Wrong SKU" | same line |
| F4 matrix, `ST:SKU:DEMO-LOOKALIKE` reason | "Wrong SKU" only at PLACED/PARTIAL; other states were a generic reject | "Wrong SKU" at every state except OPEN (OPEN has no claimed task). 135 pairs unchanged: 12 advance, 26 duplicate, 97 reject | same line |
| ST-M1 event log required steps | claim, T02 rejected, T01 accepted, case accepted, loaded, A2 rejected, B3 R4 accepted, S1 led on, removed, verified | same list plus a `leds_off` line at PLACED | "Every LED change, including `leds_off` and any shelf light turning off when `shelfGuide` is on, is written to the event log." |
| Default-mode engine invariant on `type:"led"` events | payload must contain `"slot":"S1"` or `"slot":"S2"`; a `leds_off` log line was counted as a shelf-light violation | a `type:"led"` `leds_off` line is allowed; A1–B3 `led` lines are still forbidden in default mode | same `leds_off` sentence. This is why ST-M1 now has 14 events in `run-milestone` (the extra line is `leds_off`) |

No other run 3 expectations were changed.

## Forge's checks, rerun (inputs only)

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 88 pass, 0 fail | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 14 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10 ST-M1 rows, all VERIFIED and PASS, observer fields blank | forge_bar_output.csv |

## Totals

- Driver checks: 453 total, 453 pass, 0 fail. Prior suite: 394 of 394. N3-WRONG-SKU: 11 of 11. N4-LED-LOG: 48 of 48.
- F4 matrix: 135 of 135 pairs match the 862386b-updated be67f23 model (12 advance, 26 duplicate, 97 reject).
- N2-DUPLICATE: 18 of 18. F1-GUIDE-CLEAR: 29 of 29. F3-CANCEL: 26 of 26. N1-RECOVERY: 18 of 18.
- Invariant breaches (shelf lights, shelf `led` lines, guide bay or state): 0.
- Shelf `led` commands for A1 to B3, engine log plus host log, in default mode: 0.
- Host LED commands seen in default mode: only `{"cmd":"leds_off"}` and `{"cmd":"led","slot":"S1","on":true}`.
- config/rules.json: `shelfGuide: false` (from file and `/api/rules`). Guide-mode N4 tests used an in-memory rules object only; the file was not written.

## Prior findings

| Finding | Status | Evidence |
| --- | --- | --- |
| Run 1 F1: guide not cleared on Wrong tote and Wrong slot | Fixed | F1-GUIDE-CLEAR, 29 of 29 |
| Run 1 F2: Forge's bar | Fixed | F2-FORGE-BAR, 4 of 4 |
| Run 1 F3: cancel | Fixed | F3-CANCEL, 26 of 26. Cancel still allowed from CLAIMED, LOADED, AT_BAY; rejected at PLACED or later |
| Run 1 F4 / run 2 N1: wrong SKU or bay QR in the shelf check logged accepted | Fixed | F1 and F4. Lookalike at PLACED/PARTIAL is "Wrong SKU", accepted:false, not stored |
| Run 2 N2: repeat scans logged accepted | Fixed, per be67f23 | N2-DUPLICATE, 18 of 18. Duplicates do not clear the guide |
| Run 3 N3: shelf-check lookalike reason "Wrong case" | Fixed, per 862386b | N3-WRONG-SKU, 11 of 11. Scan path at CLAIMED through VERIFIED, and `shelfCheck` at PLACED, PARTIAL, and VERIFIED, all return "Wrong SKU", `accepted:false`, and do not store the lookalike. No "Wrong case" string in app/lib, app/ui.js, or app/index.html |
| Run 3 N4: B3 off at PLACED not in the engine log (shelfGuide:true) | Fixed, per 862386b | N4-LED-LOG, 48 of 48. In default mode, S1 on and `leds_off` at PLACED and on cancel from AT_BAY are logged; no A1–B3 lines. In guide mode, B3 on at LOADED, B3 off and `leds_off` at PLACED, B3 off on cancel from LOADED and AT_BAY, and B3 off on every rejection (wrong tote, SKU, bay, slot, foreign) are logged. Each LED state change has exactly one matching event-log line. Duplicates still change nothing and do not clear the guide (screen in default mode, B3 shelf light in guide mode). Cancel at PLACED, PARTIAL, or VERIFIED is still rejected, with no LED change |
| Run 1 F5: no in-app endcap move | Unchanged, Info | Matches the card |
| Run 1 F6: guide through AT_BAY | Resolved by spec | Unchanged |

## Card table

| Card | Expected | Actual | Result |
| --- | --- | --- | --- |
| ST-M1 steps 1 to 6 | Same as run 3, plus `leds_off` at PLACED in the event log | as expected, VERIFIED | PASS |
| ST-M1 tare, log, shelf | ±15 g before and after, all steps logged with timestamps, 0 shelf breaches, every `accepted:false` has a reason | as expected | PASS |
| ST-R1, R6, R5, SCALE boundaries | Same as run 3 | as expected | PASS |
| ST-R4 prop bays, ST-LOC-NOT-BAY, ST-FOREIGN-QR | Same as run 3 | as expected | PASS |
| ST-R5-WRONG-CART-SLOT, ST-R8, ST-R7, ST-R3-WRONG-CASE, ST-R2-SKIP | ST-R3 now expects "Wrong SKU" | as expected | PASS |
| ST-GUIDE-NOT-EVIDENCE, ST-PICK-R1 | Same as run 3 | as expected | PASS |
| F1-GUIDE-CLEAR | 29 of 29 | 29 of 29 | PASS |
| F3-CANCEL | 26 of 26 | 26 of 26 | PASS |
| F4-SCAN-LOG matrix | 135 pairs | 135 of 135 | PASS |
| N2-DUPLICATE | 18 of 18 | 18 of 18 | PASS |
| N1-RECOVERY | 18 of 18 | 18 of 18 | PASS |
| N3-WRONG-SKU | Lookalike is "Wrong SKU" on scan and shelfCheck, never stored, no "Wrong case" in implementation | 11 of 11 | PASS |
| N4-LED-LOG | Every LED change logged once in default and guide mode; duplicates do not clear the guide; cancel at PLACED+ rejected | 48 of 48 | PASS |
| F2-FORGE-BAR | 10 full rows, observer fields blank | 4 of 4 | PASS |
| Pass bar | 10 full runs, 3 deliberate wrong-tote runs to VERIFIED, 0 false closes, 0 shelf `led` lines | 10 of 10, runs 3, 6, 9 wrong-tote | PASS |
| Server | Page serves, SIMULATED labels, guide label; API walk now also shows `leds_off` at PLACED | as expected | PASS |

## Pass bar (trials.csv)

The method is the same as runs 1–3. Every run walks the full ST-M1 sequence, with a simulator tare check before and after. Runs 3, 6 and 9 push the wrong tote (T02, the lookalike, T02 on S1, B3, a lift, a check) and then go on with T01 to VERIFIED. The lookalike step now expects "Wrong SKU".

`stocker_s` is wall-clock driver time. The sim clock time in `notes` comes from waits I scripted. The observer fields are NA.

## Server

`npm start` in the worktree on 127.0.0.1:18080, then curl, then the server was stopped (server_check.txt).
- `GET /`: HTTP 200, "SIMULATED" 2 times.
- `GET /app/ui.js`: HTTP 200, "SIMULATED" 10 times, guide label 1 time, "shelf lights off (SPEC c4b521a)" 1 time.
- `/api/rules`: shelfGuide false.
- API walk:
  - LOADED: guide B3, no shelf LED.
  - Repeat T01: `accepted:false "duplicate"`, guide stays B3.
  - `ST:BAY:A2` at PLACED: `accepted:false "Wrong bay"`, pending null.
  - Led events: S1 on, and `leds_off` at PLACED (the N4 line that was missing in run 3's walk).

## New findings

None that block the milestone. One Info note on the spec of record, not on Forge's app:

### R4-1. SPEC.md §4 R3 table still says "Wrong case". Severity: Info. Does not fail this run.

At `862386b` / `0b1a9cc`, SPEC.md line 55 (the 862386b sentence) says a lookalike is always "Wrong SKU" and there is no "Wrong case". The R3 table at SPEC.md line 35 still says mismatch → "Wrong case". The 862386b commit only added the §5 sentence; it did not edit the table.

The app follows §5: `MESSAGES.wrongSku` is "Wrong SKU" in `app/lib/qr.mjs`, and both the scan path and `evaluateShelfCheck` use it. I did not fail the app for a leftover table cell.

Two other "Wrong case" string hits, neither user-facing:
- `app/README.md:56` states that there is no "Wrong case" wording.
- `tests/qa-findings.test.mjs:101` still accepts `/not valid at LOADED|Wrong case|Wrong SKU/` as a legacy alternation. Scout can drop "Wrong case" from the regex and from the R3 table whenever convenient.

## Not tested

- No live QR scanner. Payloads were injected as strings.
- No webcam or camera shelf check. Checks were injected with decoded flags and a confirmed quantity.
- No real ESP32 and no real load cells. All cradle and LED events came from Pulse's CradleSimulator.
- No independent observer shelf record. observer_match is NA, so the plan's observer condition is not met by this run.
- No props checklist. No person-timed runs.
- The page wasn't drawn in a browser. Labels were checked in the served source only.
- shelfGuide:true was tested in memory by N4-LED-LOG. It was not tested as a served mode or by changing config/rules.json.
- ST-COMPARE not run.
- Live USB-wedge / webcam input (`d4dc8c8` and later) is out of scope for this run.

## Files

- driver.mjs: run with `ST_ROOT=<checkout at 0b1a9cc> ST_COMMIT=0b1a9cc node qa/run4/driver.mjs qa/run4`. It exits 0.
- driver_output.txt, results.json: summary and every check.
- trials.csv: pass bar, in the qa/trial_sheet.csv columns.
- transitions.jsonl, engine_events.jsonl, host_led.jsonl: full logs.
- npm_test.txt, run_milestone.txt, forge_bar_output.csv: Forge's checks, rerun.
- server_check.txt: server check.
