# QA run 5: live QR input on d4dc8c8

## Verdict: PASS on ST-M1 regression (laptop-only, simulated hardware), with live-QR findings

The run 4 suite still passes on `d4dc8c8`: ST-M1, the 10-run bar (10 of 10, 0 false closes, 0 A1–B3 `led` lines in default mode), N3, N4, and all earlier cards. `npm test` is 102/102. `run-milestone` is VERIFIED with 14 events.

Live QR input (USB wedge, webcam, ingest adapter) works for the hardware-free cases I could run in Node, but it has two findings against the brief / SPEC `40a23af`:

- R5-1 (Medium): the 1.5 s filter is shared across `usb` and `webcam`, not per source.
- R5-2 (Low): an `Unknown code` ingest is logged `accepted:false` and leaves the task state unchanged, but it clears the on-screen guide.

PASS on the milestone still covers laptop-only simulated hardware only (see "Not tested").

- Tested commit: `d4dc8c8d917fab338181d048bb13ab8495aa9263` (`d4dc8c8`). Detached worktree at `/tmp/stocktrace-d4dc8c8`. `7a5c2f8` only changes STATUS.md.
- Spec of record for this run: SPEC.md at `40a23af` (pulled; present on main). The 1.5 s rule is: "identical reads of the same code from the same source within 1.5 s are one physical scan; extra reads are dropped at the input layer and not logged. A read after 1.5 s reaches the engine and follows the `duplicate` rule." Webcam QR uses `BarcodeDetector` where available; if missing, "a USB scanner is required or a vendored single-file decoder is used." `d4dc8c8` itself predates this SPEC sentence; the app was checked against `40a23af`.
- QA plan: qa/TEST_PLAN.md, plus SPEC `be67f23`, `862386b`, and `40a23af` §5.
- Date: Tue Nov 17, 2026, about 2:10 PM CST (America/Chicago).
- Mode: laptop-only, hardware-free. Engine + Pulse's CradleSimulator. Live input tested through `app/lib/scan-input.mjs` and `app/lib/wedge.mjs` in Node, plus a source read of `app/ui.js`.
- Driver: qa/run5/driver.mjs, extended from qa/run4/driver.mjs.

## Forge's checks, rerun (inputs only)

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 102 pass, 0 fail | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 14 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10 ST-M1 rows, all VERIFIED and PASS, observer fields blank | forge_bar_output.csv |

## Totals

- Driver checks: 492 total, 489 pass, 3 fail.
- Run 4 regression (prior cards, including N3/N4 and the 10-run bar): 453 of 453 pass.
- F4 matrix: 135 of 135 (12 advance, 26 duplicate, 97 reject).
- N2-DUPLICATE: 18 of 18. F1-GUIDE-CLEAR: 29 of 29. F3-CANCEL: 26 of 26. N3-WRONG-SKU: 11 of 11. N4-LED-LOG: 48 of 48.
- New cards: R5-WEDGE 11/11, R5-DEBOUNCE 8/10, R5-UNKNOWN 4/5, R5-SOURCE-TAGS 8/8, R5-WEBCAM-FALLBACK 5/5.
- Pass bar: 10 of 10, wrong-tote runs 3, 6, 9, 0 false closes, 0 shelf `led` lines.
- Invariant breaches in default mode: 0. Host LED commands: only `leds_off` and S1 on.
- config/rules.json: `shelfGuide: false`.

## Run 4 regression

No run 4 expectation was changed. The same 862386b wording and `leds_off` logging still hold on `d4dc8c8`. ST-M1 still has the extra `leds_off` event-log line.

## Live QR input (hardware-free)

### (a) USB burst detection — PASS

`createWedgeParser` in `app/lib/wedge.mjs`: a fast key burst ending in Enter, with no text field focused, is one scan. A completed burst ingested through `createScanInput` is tagged `source:usb`. Keys into a focused text box are ignored (`reason: text-field`) and clear the buffer; they are not scans. Slow typing (200 ms gaps, above the 75 ms burst window) is not a scan. A partial burst without Enter stays in the buffer and does not emit a scan.

### (b) 1.5 s repeat suppression — FAIL on cross-source (R5-1); same-source behavior matches 40a23af

Same code from the same live source within 1.5 s is dropped at ingest (`skipped: true`, `reason: debounce`) and is not logged. At or after 1.5 s the read reaches the engine and is logged `accepted:false`, reason `duplicate`, guide unchanged, per be67f23. `sim` is not debounced: a second sim T01 is logged as `duplicate`.

The filter is shared, not per source. `createScanDebouncer` stores only `lastPayload` and `lastAt`. After a USB T01, a webcam T01 within 1.5 s is dropped and not logged (and the other way around). SPEC `40a23af` says "from the same source"; this is finding R5-1.

Cancel then the same USB tote within 1.5 s is also dropped. After cancel + claim, the engine is CLAIMED with no scanned tote, so it still needs T01, but ingest hides the rescan. That follows the 40a23af same-source rule (one physical scan), but it can hide a real second presentation. See R5-3 (Info).

### (c) Unknown code — message and log PASS; guide FAIL (R5-2)

`ingest("NOT-A-CODE", "usb")` shows "Unknown code", logs a scan with `accepted:false`, payload `NOT-A-CODE`, source `usb`, and leaves LOADED / tote / case / slot unchanged. It clears `screenGuide` (B3 → null) because `recordRejectedInput` calls `rejectScan`, which always turns the guide off.

### (d) Source tags and SIMULATED labels — PASS

Scan events from ingest are tagged `sim`, `usb`, or `webcam`. `engine.scan` with no source tags `sim`. Shortcut chips and the typed field are labeled SIMULATED in `app/index.html` and `app/ui.js`.

### (e) Webcam fallback when BarcodeDetector is absent — PASS

`WEBCAM_UNSUPPORTED` is "Webcam scanning not supported in this browser, use the USB scanner". `app/ui.js` imports it and uses it on init, on Start webcam, and on stop when `typeof window.BarcodeDetector !== "function"`. In Node, with BarcodeDetector stubbed absent, `webcamSupported` is false, the start path returns without constructing a detector, and the fallback message is shown. Nothing throws.

This matches the 40a23af policy branch "a USB scanner is required". No vendored single-file decoder is bundled (the page says no QR library is bundled). I did not run a real browser, so I did not paint the status element on a page.

### (f) All live and sim UI scans go through ingest() — PASS

`createSession` in `app/lib/http-api.mjs` builds `createScanInput` and `/api/scan` calls `scanInput.ingest(payload, body.source)`. `ui.js` posts chips and the typed field with `source: "sim"`, wedge bursts with `postScan(..., "usb")`, and webcam detects with `postScan(..., "webcam")`. The run 4 / ST-M1 driver still calls `engine.scan` directly (source defaults to `sim`, not debounced).

## Findings

### R5-1. The 1.5 s debounce is shared across usb and webcam, not per source. Severity: Medium.

SPEC `40a23af` §5: "identical reads of the same code from the same source within 1.5 s are one physical scan; extra reads are dropped at the input layer and not logged."

Repro (R5-DEBOUNCE in driver.mjs):
1. `createScanInput` on a claimed task.
2. `ingest("ST:TOTE:T01", "usb")` — accepted, tote recorded, source usb.
3. Immediately `ingest("ST:TOTE:T01", "webcam")`.

Actual: the webcam read is `skipped: true`, `reason: debounce`, and no new event is logged. The same happens webcam then usb.

Root: `app/lib/scan-input.mjs:31-40` (`createScanDebouncer` compares only `lastPayload` / `lastAt`; `source` is used only to skip debounce for `sim`). Called from `ingest` at line 56.

A USB scan of T01 would also drop a webcam scan of the same tote within 1.5 s, even though that is a different source under 40a23af.

### R5-2. `Unknown code` clears the on-screen guide. Severity: Low.

Expected for this run: show "Unknown code", log `accepted:false`, change no state, and do not clear the guide.

Repro (R5-UNKNOWN):
1. Reach LOADED so `screenGuide` is B3.
2. `ingest("NOT-A-CODE", "usb")`.

Actual: message "Unknown code", log `accepted:false` source usb, status stays LOADED, tote/case/slot unchanged, but `screenGuide` is null. Confirmed again on `/api/scan` in server_check.txt.

Root: `app/lib/engine.mjs:433-435` (`recordRejectedInput` → `rejectScan`) and `app/lib/engine.mjs:274-276` (`rejectScan` always calls `turnOffShelfGuide()`).

Note: be67f23 / F1 already treat a foreign code (`Not a StockTrace code` via `engine.scan`) as a rejection that clears the guide. The new ingest path uses a different message but the same `rejectScan` helper. Scout should say whether "Unknown code" is meant to keep the guide, unlike other rejections.

### R5-3. Same-source debounce after cancel can hide a tote the engine still needs. Severity: Info. Not a miss against 40a23af.

Repro: claim, `ingest("ST:TOTE:T01", "usb")`, cancel, claim again, `ingest("ST:TOTE:T01", "usb")` within 1.5 s.

Actual: `skipped: true`, status CLAIMED, `scannedTote` null, no new event. The engine needed T01; the input layer hid it.

This is what 40a23af specifies for same-source repeats (one physical scan). It is still worth knowing for the demo: if a stocker cancels and immediately rescans the same tote with the USB scanner, the second presentation is silent until 1.5 s have passed. Sim chips are not affected (not debounced).

## Card table (new)

| Card | Expected | Actual | Result |
| --- | --- | --- | --- |
| R5-WEDGE | Fast burst + Enter is one scan; text field, slow typing, and partial burst are not | 11 of 11 | PASS |
| R5-DEBOUNCE | Same source within 1.5 s dropped and not logged; after 1.5 s, engine `duplicate`; cross-source not dropped; sim not debounced | 8 of 10; both cross-source checks fail (R5-1) | FAIL |
| R5-UNKNOWN | "Unknown code", accepted:false, no state change, guide stays | guide cleared (R5-2) | FAIL |
| R5-SOURCE-TAGS | Events tagged usb/webcam/sim; SIMULATED labels; /api/scan uses ingest | 8 of 8 | PASS |
| R5-WEBCAM-FALLBACK | Fallback message when BarcodeDetector is absent; no throw; USB-scanner wording | 5 of 5 | PASS |
| ST-M1 and run 4 cards | Same as run 4 | 453 of 453; bar 10/10 | PASS |

## Server

`npm start` in the worktree on 127.0.0.1:18081, then curl, then the server was stopped (server_check.txt).
- `GET /`: HTTP 200, live-QR section present, shortcut chips labeled SIMULATED.
- `GET /app/ui.js`: HTTP 200, WEBCAM_UNSUPPORTED imported, SIMULATED 11 times, guide label present.
- `/api/rules`: shelfGuide false.
- API walk: LOADED guide B3; unknown usb → "Unknown code", guide null (R5-2); usb then webcam T01 logs only the usb read (R5-1); led events S1 on and `leds_off`.

## What still needs a real scanner, webcam, or person

- A real USB HID keyboard-wedge scanner pointed at Signal's labels, with no text field focused, on the demo laptop (Windows/Linux).
- Confirm whether the demo laptop's Chrome/Edge actually has `BarcodeDetector` (40a23af: likely missing on Windows/Linux Chrome). If it is missing, only the USB scanner path is available; no decoder is bundled.
- A real webcam, camera permission, and a live `BarcodeDetector.detect` loop in the browser. I stubbed the missing-API path in Node; I did not draw the page or open a camera.
- Person-timed physical ST-M1 runs, the observer shelf record, the pre-run checklist, live ESP32 serial, and real load cells. Those were already out of scope for runs 1–4 and stay open.
- Cross-source debounce (R5-1) and cancel-then-immediate-rescan (R5-3) should be rechecked with both devices in a person's hands after any fix.

## Not tested

- No live USB scanner and no live webcam (see above).
- No real ESP32 and no real load cells.
- No independent observer shelf record. observer_match is NA.
- The page was not drawn in a browser. Labels and the fallback constant were checked in source and via a Node stub of `webcamSupported` / `startWebcam`.
- shelfGuide:true remains in-memory only (N4), not a served mode.
- ST-COMPARE not run.
- Web Serial (SPEC `a6d9db9`) is still a hook only; `scan-input.mjs` does not open a port.

## Files

- driver.mjs: run with `ST_ROOT=<checkout at d4dc8c8> ST_COMMIT=d4dc8c8 node qa/run5/driver.mjs qa/run5`. It exits 1 because of R5-1 and R5-2.
- driver_output.txt, results.json: summary and every check.
- trials.csv: pass bar, same columns as qa/trial_sheet.csv.
- transitions.jsonl, engine_events.jsonl, host_led.jsonl: full logs.
- npm_test.txt, run_milestone.txt, forge_bar_output.csv: Forge's checks, rerun.
- server_check.txt: server check.
