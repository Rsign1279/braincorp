# StockTrace restock pipeline: adversarial stress test (Sentinel)

**0394c00: FAIL.** 352 directed and HTTP cases: 298 pass and 54 fail. Fuzz ran 8,500 runs (750,000 ops) and found 24,953 illegal-transition violations (all VERIFIED→PARTIAL) and 2 unlogged-LED violations. There were 0 false closes, 0 exceptions and 0 shelf lights on. Bugs: 2 major, 5 minor. There are also 1 spec conflict and 8 spec ambiguities.

**1cc3c7d: FAIL.** 352 directed and HTTP cases: 311 pass and 41 fail. Fuzz ran 8,500 runs (750,000 ops) and found 2 violations (both unlogged-LED). There were 0 illegal transitions, 0 false closes, 0 exceptions and 0 shelf lights on. Bugs: 1 major and 5 minor are still open. Of Forge's three claimed fixes, fix 1 works in full, while fixes 2 and 3 each leave one gap open.

Baseline (both commits, clean worktrees, Nov 24 2026, 5:42 to 6:00 PM CT):

| Commit | `npm test` | 10-run bar |
|---|---|---|
| 0394c00 | 138/138 pass | passed (10/10 VERIFIED) |
| 1cc3c7d | 143/143 pass | passed (10/10 VERIFIED) |

Scope and honesty: everything here ran against the laptop-only engine. The hardware is the SIMULATED `CradleSimulator`, and "LIVE" means `SwitchableCradle` fed with hand-written protocol events. No real ESP32, load cell or store data was used. Quantity is the value the associate confirms; no camera counting is claimed.

## How to reproduce

```
node qa/stress/stress.mjs qa/stress/results-<commit>.json      # from the worktree root; QA_PORT defaults to 48410
```

- `lib.mjs`: engine factory (frozen clock at 2026-11-24 18:00Z, `SwitchableCradle`, the real `createScanInput` debouncer wired to `onTaskStateChange` exactly as `http-api.mjs` wires it), `simTo` and `liveTo` path drivers, and a seeded PRNG.
- `directed.mjs`: rule boundaries, the 10-state × 19-payload scan matrix, debounce, cancel, guide, log, disconnect, mode and lights cases.
- `http.mjs`: runs the real `handleApi` on 127.0.0.1:48410 (48420 for the 1cc3c7d run). It covers the happy path, debounce, malformed bodies, and scripted runs during a LIVE run.
- `fuzz.mjs`: invariants are checked after every op. The task must be in one of the 7 states and only move along §5 edges. VERIFIED may only be entered with R2, R3, R4 and R5 evidence in the log plus an independently computed R6, R7 and R8 pass. No shelf light may turn on (shelfGuide false). Every cart or shelf LED change must have a `led` event. `accepted:true` scans may only be T01, DEMO-CEREAL or B3. No exceptions.
- Fuzz seeds (mulberry32): sim 1000–3999 (80 steps); sim with shelfGuide 50000–50999 (80); LIVE 90000–90999 (80); sim guided 200000–201999 (100 steps, 60% "next correct step"); sim guided with shelfGuide 300000–300499 (100); LIVE guided 400000–400999 (100). The unguided runs are scan, weight, check, cancel and disconnect noise. The guided runs actually reach PLACED, PARTIAL and VERIFIED many times.
- Raw results: `results-0394c00.json` and `results-1cc3c7d.json` (every case, the full scan matrix, fuzz counts, and sample violations with traces).

## Cases run

| Group | What | 0394c00 pass/total | 1cc3c7d pass/total |
|---|---|---|---|
| R1 | age 29:59 / 30:00 / 30:01 (rule and engine twin), mapRev mismatch, unreadable, A2 stale / B3 current | 9/9 | 9/9 |
| R5 | drop 59/60/61%, 9 vs 10 samples, band spread 20/21 g and ±20 around mean, unlit-slot lift, lift at LOADED, T02 similar weight | 10/11 | 10/11 |
| R6 | check at removal +0 / −1 s / +119 / +120 / +121 s; checks at OPEN, CLAIMED, LOADED and AT_BAY | 9/9 | 9/9 |
| R7 | SKU or bay not decoded or missing, lookalike, oats, wrong bay, prop bay, QR path, wrong scans not stored as pending | 10/10 | 10/10 |
| R8 | qty 0/1/2/3, junk qty (−1, 1.5, "abc", null), PARTIAL→VERIFIED, PARTIAL→late, PARTIAL→0, VERIFIED→qty 1, VERIFIED→qty 2 | 12/13 | 13/13 |
| SCALE | tare 14/15/16/−14/−15/−16/15.0001 g, after-tare fail invalidates the run | 8/8 | 8/8 |
| SCAN | 10 states × 19 payloads through the USB input layer (accepted / duplicate / unknown / rejection, state, guide, wording), plus engine-direct foreign | 159/191 | 159/191 |
| DEBOUNCE | 1499 / 1500 / 1501 ms, keyed by source and code, unknown codes, reset on transition and on cancel, no reset without a transition | 11/11 | 11/11 |
| CANCEL | from all 7 states × shelfGuide on/off, tote-on-slot at CLAIMED, full run after cancel | 16/16 | 16/16 |
| GUIDE | lifecycle with shelfGuide off and on, duplicate keeps the guide, AT_BAY after a rejection, every shelf-LED change logged | 5/5 | 5/5 |
| LOG | §6 sequence fully logged with monotonic timestamps; CSV row count | 2/2 | 2/2 |
| DISCONNECT | LIVE disconnect at CLAIMED / CLAIMED+on-slot / LOADED / AT_BAY / PLACED / PARTIAL; resume tare 14/15/16/−16; no hello; S2 bad tare; cancel→sim; SIMULATED-mode disconnect; serial events with no cart | 21/27 | 21/27 |
| MODE | SIM→LIVE refused at CLAIMED / LOADED / AT_BAY / PLACED / PARTIAL; LIVE→lost | 6/6 | 6/6 |
| LIGHTS | every scan-matrix case plus cancel, shelfGuide false: no shelf light or shelf `led` command | 1/1 | 1/1 |
| HTTP | API happy path, debounce, unknown keeps the guide, 18 malformed bodies, health, scripted runs and cards during a LIVE run | 19/33 | 31/33 |
| **Total** | | **298/352** | **311/352** |

Fuzz (the same seeds on both commits):

| Set | runs / ops | reached VERIFIED | 0394c00 violations | 1cc3c7d violations |
|---|---|---|---|---|
| sim | 3000 / 240k | 0 (noise only; reaches AT_BAY→PLACED 5×) | 0 | 0 |
| sim, shelfGuide on | 1000 / 80k | 0 | 0 | 0 |
| LIVE | 1000 / 80k | 0 | 1 unlogged LED (seed 90244) | 1 (same) |
| sim guided | 2000 / 200k | 1477 first closes | 14,111 VERIFIED→PARTIAL | 0 |
| sim guided, shelfGuide on | 500 / 50k | 364 | 3,787 VERIFIED→PARTIAL | 0 |
| LIVE guided | 1000 / 100k | 721 | 7,055 VERIFIED→PARTIAL, 1 unlogged LED (seed 400550) | 1 unlogged LED (same) |

There were 0 false closes on either commit, including about 3,400 legitimate closes on 1cc3c7d.

---

## Bugs

### B1 (major) VERIFIED is demoted to PARTIAL by a later shelf check. Open in 0394c00, FIXED in 1cc3c7d.
- Repro: `claim; scan T01; scan DEMO-CEREAL; placeTote(S1,T01); scan B3; simulateRemoval(S1); shelfCheck({bayId:B3, sku:DEMO-CEREAL, visibleQty:2})` gives VERIFIED. Then `shelfCheck({bayId:B3, sku:DEMO-CEREAL, visibleQty:1})`.
- Expected, from SPEC §5: "`OPEN → CLAIMED → LOADED → AT_BAY → PLACED → VERIFIED`" and "PLACED→PARTIAL: R6, R7 pass, R8 = 1". No edge leaves VERIFIED.
- Actual at 0394c00: the status becomes PARTIAL. The same happens over HTTP (`http-verified-final`). The fuzz hit it 24,953 times. A second passing check also logs a second accepted VERIFIED event.
- 1cc3c7d: the status stays VERIFIED, and the check is logged `accepted:false` with "Ignored: shelf check is not valid at VERIFIED". The fuzz found 0 illegal transitions.

### B2 (major) The reconnect tare check reads only the first slot, so a bad S2 is ignored. Open in BOTH.
- Repro (LIVE): `liveTo PLACED; disconnectSerial(); shelfCheck(qty 2) → VERIFIED; connectSerial()`. The app sends `{"cmd":"zero_report"}`. The firmware answers per bay. Feed `{t:"zero_report",bay:1,g:0,ok:true}` and then `{t:"zero_report",bay:2,g:500,ok:false}`, either one line at a time or in one batch.
- Expected, from SPEC §4 Scale health: "unloaded reading must be within ±15 g of tare before and after each run; else 'Recalibrate' and run is invalid for scoring". SPEC §1 says "the run stays valid only if the end-of-run tare check passes after reconnect".
- Actual: `runValid` is `true` and the log shows "end-of-run tare check passed". The 500 g S2 reading is never logged. At CLAIMED the same sequence resumes the task (`held false`). The cause is that `ingestSerialEvents` takes `list.find(...)` (only the first reading, default S1), and once that has decided the outcome, later readings go to `applyCradleEvents`, which ignores `zero_report`. If S2 is listed first (bad), the run is correctly invalid.

### B3 (minor) `ST:` codes that are not in the seed are treated as wrong items, not `unknown`, and they clear the guide. Open in BOTH (30 matrix cases).
- Repro: at LOADED (guide B3), call `ingest("ST:TOTE:T99","usb")`. The same happens with `ST:SKU:NOT-IN-SEED` and `ST:BAY:Z9`.
- Expected, from SPEC §5: "An unknown code (no `ST:` prefix or not in seed data) is logged `accepted:false`, reason `unknown`, changes nothing and, like `duplicate`, does NOT clear the guide".
- Actual: the codes are logged as "Wrong tote", "Wrong SKU" or "Wrong bay", and the guide goes from B3 to null at LOADED and AT_BAY. (At OPEN they give "Claim the task first" or "Wrong bay".) `isKnownScanPayload` checks only the prefix and kind, not the seed. Codes with no `ST:` prefix and malformed `ST:` codes are handled correctly.

### B4 (minor) Malformed HTTP bodies return 500. 0394c00 has 10 cases; 1cc3c7d still has 1.
- 0394c00: 500 from a `null` body on `/api/scan`, `/api/place`, `/api/remove`, `/api/shelf-check`, `/api/tare`, `/api/hardware/events`, `/api/hardware/zero` and `/api/pick`. Also 500 from `/api/tare {"grams":0,"slot":"S9"}` and `/api/hardware/events {"events":[null]}`.
- 1cc3c7d: all of those are fixed except `POST /api/hardware/events {"events":[null]}`, which still returns 500 "Cannot read properties of null (reading 't')". The server stays healthy afterwards. Tare to slot S9 is now logged as "Unknown slot", and run validity is unchanged.
- Expected: Forge's fix claim, "malformed HTTP bodies ... are now logged rejections, not 500s". SPEC itself has no line on HTTP.

### B5 (minor) A scripted run started during a LIVE run wipes that run. 0394c00 has it on 3 endpoints; 1cc3c7d still has it on 1.
- Repro (HTTP): connect the cart, claim, scan T01 and DEMO-CEREAL, send the `load` event, scan B3 (AT_BAY, LIVE). Then POST `/api/milestone`, `/api/milestone-bar` or `/api/cards/ST-R8-TWO/run`.
- Expected, from SPEC §1: "SIMULATED mode is chosen per run before it starts, never switched to mid-run".
- Actual at 0394c00: `engine.reset()` runs, so the task drops from AT_BAY to CLAIMED and the log shrinks from 10 events to 6. The milestone endpoint returns 200, the bar returns 500 and the card returns 200, each with an error.
- 1cc3c7d: milestone and bar now return 409 "Scripted runs are SIMULATED. Disconnect the cart first, then run them." and the LIVE run is left intact (AT_BAY, 10 events). **`/api/cards/:id/run` is not guarded.** It still resets the LIVE run (AT_BAY to CLAIMED, events 10 to 5) and returns 200 with an error.

### B6 (minor) A disconnect during a SIMULATED run desyncs the cart LED, and the task gets stuck. Open in BOTH (fuzz seeds 90244 and 400550).
- Repro: with no cart ever connected, `simTo AT_BAY` (S1 LED on), then `disconnectSerial()` (also reachable as `POST /api/hardware/disconnect`), then `simulateRemoval(S1)`.
- Expected, from SPEC §5: "Every LED change, including `leds_off` ..., is written to the event log". The run should also either continue or be refused with a log entry.
- Actual: `hardware.goSim()` replaces the simulator, which forgets the LED and the loaded tote. The engine still shows S1 on and the simulator shows it off; the only log entry is "cart disconnected". The lift then never produces an `unload` (the task stays AT_BAY), and the engine's LED view silently goes off with no `led` event. The UI only calls disconnect from a real serial session, so this is reachable through the API or a stray disconnect.

### B7 (minor) Serial events are accepted while no cart is connected. Open in BOTH.
- Repro: with no cart (SIMULATED), `simTo AT_BAY`, then `ingestSerialEvents([{t:"unload",bay:1,g:0}])` (or `POST /api/hardware/events`).
- Expected, from SPEC §1: "if no port is connected the app stays on `CradleSimulator` and labels hardware SIMULATED".
- Actual: the task goes to PLACED, and the `removed` event is logged with `source:"serial"` while the mode is SIMULATED. This lets R5 be satisfied by an event that claims to be from hardware in a simulated run.

## Spec conflict (the code deliberately differs from the SPEC text; Scout needs to rule)

### C1 Cancel after a LIVE disconnect at LOADED or AT_BAY drops to SIMULATED, and simulated weights then close the same task. BOTH.
- Repro: `liveTo AT_BAY` (or LOADED), then `disconnectSerial(); cancelTask(); claim; scan T01; scan DEMO-CEREAL; placeTote(S1,T01); scan B3; simulateRemoval(S1); shelfCheck(qty 2)`.
- SPEC §1: "once a task has used LIVE hardware, simulated weight events can never satisfy R5 for that task ... the only allowed action is cancel — the stocker removes the tote, the tare check runs on empty slots after reconnect, and the task restarts from CLAIMED."
- Actual: after cancel the task is OPEN and the mode is SIMULATED. The same task `RST-001` reaches VERIFIED with a `removed` event from `source:"sim"`. No reconnect or empty-slot tare is required. `runValid` stays `false`, so it is not scored.
- The existing test `serial-session.test.mjs` "cancel during HARDWARE LOST works per F3" asserts the SIMULATED switch. So this is intended code against literal spec text, not an accident.

## Spec ambiguities (observed behaviour; not counted as bugs)

1. **R5 "±20 g".** The simulator, which is the path the engine uses, treats a window as stable when max − min ≤ 20 g. `rules.mjs evaluateRemoval` (not called by the engine) uses |g − mean| ≤ 20. Post-lift samples alternating 480 and 520 g would pass under the literal reading but leave the engine at AT_BAY (`R5-band-pm20-around-mean`).
2. **"Wrong SKU" always.** DEMO-LOOKALIKE or DEMO-OATS scanned at OPEN gives "Claim the task first". SPEC §5 says "a lookalike/wrong SKU is always 'Wrong SKU' ... no other wording".
3. **SKU scan at LOADED.** SPEC §5 gives "a SKU scan at LOADED" as an out-of-order rejection, but DEMO-CEREAL is also already-recorded evidence, so the duplicate rule applies. The engine logs `duplicate` and keeps the guide. I scored it as a duplicate.
4. **PARTIAL followed by a late check.** A check at removal + 121 s after PARTIAL gives "Old image". §5 says "a later check can still verify", but R6 caps the window at 120 s after removal.
5. **Debounce boundary.** A read exactly 1500 ms later reaches the engine (the implementation uses `< 1500`), and the window is measured from the last accepted read. Reads at 0, 1000 and 2000 ms behave as reached, dropped, reached.
6. **What counts as a "passing tare check".** One `weight` sample with `stable:false` at 5 g resumes a CLAIMED task after reconnect.
7. **Guide at AT_BAY after a rejection.** Once a wrong bay clears it, no accepted step remains before PLACED (a repeat B3 is a `duplicate`), so the guide never comes back. A shelf check sent at LOADED or AT_BAY is rejected ("Old image" at 0394c00, "Ignored: ..." at 1cc3c7d) but does not clear the guide.
8. **Cancel at CLAIMED with the tote already on a slot.** T01 keeps `slot:S1, status:loaded` (physically true). Re-scanning goes straight to LOADED. §5 says cancel "clears the slot assignment".

## What held up (both commits)

- R1, R6, R7 and R8 boundaries; tare at 14/15/16 g; drop at 59/60/61%; 10-sample stability.
- Wrong tote, SKU, bay and slot. LOC signs never satisfy R4. Wrong items during the shelf check are never stored as pending evidence.
- Debounce keyed by source and code, cleared on every transition including cancel.
- Cancel is allowed only from CLAIMED, LOADED and AT_BAY, with LEDs off, guide cleared and the correct `task_cancelled` log.
- LIVE-disconnect hold and cancel-only rules at every state. PLACED and PARTIAL finish normally, with end-of-run validity correct when S1 is the deciding reading. A SIM→LIVE switch mid-run is refused.
- With shelfGuide false, no shelf light turns on in 190 matrix cases or across 8,500 fuzz runs. With shelfGuide on, the lifecycle and LED logging are correct.
- The event log is complete for the §6 sequence. There were no exceptions and no false closes in any fuzz run.

---

## 1cc3c7d: fix verification and regression review

Worktree: `/tmp/qa-1cc3c7d` (branch `qa/stress-1cc3c7d`). The same harness was copied in, and its results are in `results-1cc3c7d.json`.

Diff reviewed line by line (`git diff 0394c00..1cc3c7d`). Outside `pitch/` and `qa/`, only these changed: `app/lib/engine.mjs` (2 hunks), `app/lib/http-api.mjs` (3 hunks), `app/ui.js` (1 hunk) and the new `tests/fuzz-findings.test.mjs` (5 tests). There are no changes to SPEC, config, seed, firmware, scripts or existing tests. The commits in between (81b2a53, b26a321) only touch `pitch/`.

| Claimed fix | Verdict | Evidence |
|---|---|---|
| 1. VERIFIED is final; a shelf check is accepted only at PLACED or PARTIAL | **VERIFIED** | `R8-verified-then-qty1` and `http-verified-final` now pass. The fuzz found 0 illegal transitions (was 24,953). Checks at OPEN, CLAIMED, LOADED and AT_BAY are refused with "Ignored: shelf check is not valid at <state>" and `accepted:false`, with state unchanged. PARTIAL→VERIFIED still works (858 in guided fuzz). This matches SPEC §5. Side note: the refusal does not clear the guide (ambiguity 7). |
| 2. Malformed HTTP bodies (null, arrays, unknown tare slot) are logged rejections, not 500s | **PARTIAL** | 9 of 10 previous 500s are gone, and the tare slot S9 gives a logged "Unknown slot". `POST /api/hardware/events {"events":[null]}` still returns 500 (B4). |
| 3. Scripted runs and the bar with a live cart refuse with "Scripted runs are SIMULATED. Disconnect the cart first, then run them." | **PARTIAL** | `/api/milestone` and `/api/milestone-bar` return 409 with that exact text, also while HARDWARE LOST, and leave the LIVE run intact. `/api/cards/:id/run` is not guarded and still wipes a LIVE run (B5). `ui.js` shows the error through `setCartStatus`, which exists, and `api()` parses the 409 JSON. |

Regressions: none found. Every directed case outside B1, B4 and B5 has an identical result on both commits. The unguided fuzz transition counts are identical seed for seed. The guided fuzz differs only by the removed VERIFIED→PARTIAL edges. `npm test` passes 143/143 and the bar passes.
