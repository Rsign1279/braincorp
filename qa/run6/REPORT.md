# QA run 6: Web Serial, disconnect policy, and Scout's end-of-run zero ruling

## Verdicts (newest last)

| Part | App commit | Spec of record | Verdict |
| --- | --- | --- | --- |
| A | `6353ddd` | `2fe5eca` | **PASS** |
| B | `0d326e7` | `a6d9db9` transport; disconnect vs `139cec8` | **FAIL** vs `139cec8` (expected: the app predates that rule). Transport vs `a6d9db9` is PASS. |
| C | `5c12a81` | `c5955cf` (LOADED/AT_BAY cancel-only) | **FAIL** vs `c5955cf` (expected / superseded by `667efbf`). `139cec8` HARDWARE LOST hold is PASS. |
| D | `667efbf` | `c5955cf` pre-PLACED; post-PLACED vs `c56370a` | **FAIL** vs `c56370a` (expected / superseded by `64e010f`). Pre-PLACED `c5955cf` is PASS except R6-4 (F3 LED state). |
| E | `64e010f` | `c56370a` + Scout ruling (no spec change; SPEC frozen at `c56370a` for disconnects) | **FAIL** vs Scout's ruling on both-orderings and a drop after VERIFIED (graded pass/fail, not Info). Pre-PLACED `c5955cf` still PASS except R6-4. |

Laptop-only ST-M1 and the 10-run bar pass on every commit in this run. None of this replaces a real ESP32 unplug.

- Date: Tue Nov 17, 2026, about 2:32 PM CST (America/Chicago).
- Mode: laptop-only / hardware-free. Engine + Pulse's CradleSimulator, plus a mocked `navigator.serial` port in Node. No real cart, load cell, or Chrome Web Serial session.
- Driver: `qa/run6/driver.mjs` and `qa/run6/serial-cards.mjs`. Independent of Forge's `scenarios.mjs` except for rerunning `scripts/run-milestone.mjs`.
- Worktrees: `/tmp/stocktrace-6353ddd`, `/tmp/stocktrace-0d326e7`, `/tmp/stocktrace-5c12a81`, `/tmp/stocktrace-667efbf`, `/tmp/stocktrace-64e010f`. Main was not checked out.
- Artifacts: `qa/run6/part-{a,b,c,d,e}/` for each commit; `qa/run6/trials.csv` is the Part E laptop bar.

### Full hashes

| Ref | SHA |
| --- | --- |
| App A `6353ddd` | `6353dddd9bb0f5ba280099fd68292d9eea7248dd` |
| SPEC A `2fe5eca` | `2fe5eca63346c9fc8fc7cbebfd9a2f961020796c` |
| App B `0d326e7` | `0d326e7e7c2675cf5ce0c963bda105c08d30f719` |
| STATUS B `29c0183` | `29c0183afdffd51c1e2e6e67cbce8a9511c4653c` |
| SPEC transport `a6d9db9` | `a6d9db9be2aaa5c2e3d21073693c0eaf3f321592` |
| SPEC disconnect `139cec8` | `139cec89df7cbdd85cd1947b39b10c313f284e26` |
| App C `5c12a81` | `5c12a8176da14ff11fc6ae23ecd86e42ef129d52` |
| STATUS C `00981b4` | `00981b43d93df75ed29055405715b839a5449923` |
| SPEC Pulse rule `c5955cf` | `c5955cfbfa75626cd2e3f6214b9b3eef3c9ba6e7` |
| App D `667efbf` | `667efbff8a3819c3bc81ab3c47f5d1f74b2f1a2e` |
| STATUS D `5ee31f1` | `5ee31f1bf6ca97e63df57ee0331f9eb89095a4a8` |
| SPEC post-PLACED `c56370a` | `c56370a1702a74e320e55e1f711484ca33560172` |
| App E `64e010f` | `64e010f151dfb67a99473f2f0b1ae741b610af6b` |
| STATUS E `e4ee70d` | `e4ee70d26c6555001621a09ab7feaf14b70925a1` |
| Pulse protocol `a69c746` | `a69c746f43772a9ac2fbbebb687b72cb316a3708` |

## Forge's checks, rerun

| Commit | `npm test` | `run-milestone` | `run-milestone bar` |
| --- | --- | --- | --- |
| `6353ddd` | 105/105 | VERIFIED, 14 events | 10/10 passed |
| `0d326e7` | 114/114 | VERIFIED, 14 events | 10/10 passed |
| `5c12a81` | 122/122 | VERIFIED, 14 events | 10/10 passed |
| `667efbf` | 123/123 | VERIFIED, 14 events | 10/10 passed |
| `64e010f` | 129/129 | VERIFIED, 14 events | 10/10 passed |

Parent had expected 114/114 on Part A; that count is `0d326e7` (serial-session tests). `6353ddd` is 105/105 (run 5's 102 plus 3 scan-input tests). That is not a product fail.

The official 10-run bar is 10 clean laptop-only ST-M1 runs (deliberate T02 at step 2, then VERIFIED). Pulled / invalid disconnect trials are a separate driver card and are not mixed into that bar.

## Driver totals

| Part | Checks | Notes |
| --- | --- | --- |
| A | 497 pass / 497, 0 fail | Includes updated R5-1/2/3 and R6-SPEC-R4-1. Bar 10/10, 0 false closes, 0 A1–B3 `led` lines. |
| B | 546 pass / 572, 26 fail | Failures are vs later disconnect specs (`139cec8`, `c5955cf`, `c56370a`). Transport cards all pass. Bar 10/10. |
| C | 555 pass / 572, 17 fail | `139cec8` hold + CLAIMED resume pass. LOADED/AT_BAY resume fails vs `c5955cf`. Post-PLACED still held. R6-4 F3 LED. Bar 10/10. |
| D | 557 pass / 572, 15 fail | Pre-PLACED `c5955cf` pass except R6-4. Post-PLACED still held vs `c56370a`. Bar 10/10. |
| E | 566 pass / 572, 6 fail | R6-4 F3 LED; R6-6 shelf-then-zero; R6-7 drop after VERIFIED. Zero-then-shelf and "never reconnects" at PLACED/PARTIAL pass. Bar 10/10. |

Named checks kept for rerun on Forge's next commit: `R6-PULL-AT-CLAIMED-RESUMES`, `R6-PULL-AT-LOADED-CANCEL-ONLY`, `R6-PULL-AT-AT_BAY-CANCEL-ONLY`, `R6-PULL-AT-PLACED`, `R6-PULL-AT-PARTIAL`, `R6-PULL-AT-VERIFIED`.

## Part A — `6353ddd` vs SPEC `2fe5eca`: PASS

Rerun of the run 5 suite with expectations updated only where `2fe5eca` changed them. `newLiveEngine` mirrors `app/lib/http-api.mjs` (`onTaskStateChange` → `scanInput.reset()`).

### Expectation changes vs run 5 (`40a23af`)

| Check | Old (run 5 / `40a23af`) | New (`2fe5eca`) | Spec anchor |
| --- | --- | --- | --- |
| R5-1 debounce key | Shared filter across sources was a finding; same-source 1.5 s drop | Keyed by `(source, code)`. USB T01 then webcam T01 within 1.5 s both reach the engine; same source within 1.5 s is dropped unlogged; after the window a repeat is logged `duplicate` | SPEC.md §5 debounce sentence at `2fe5eca` |
| R5-2 unknown code | Reason `Unknown code`; guide was cleared (finding) | Reason `unknown`, no state change, screen and shelf-light guides stay | SPEC.md §5: logged `accepted:false`, reason `unknown`, does NOT clear the guide |
| R5-3 cancel | Observational (then-current same-source rule could hide a rescan) | Filter resets on every task state change including cancel; cancel then same USB T01 within 1.5 s reaches the engine | SPEC.md §5: cleared whenever the task state changes (any transition, including cancel) |
| R4-1 R3 table | Table said "Wrong case" while §5 said "Wrong SKU" | §4 R3 table now says `"Wrong SKU"` | SPEC.md §4 R3 row; §5 "never 'Wrong case'" |

All of the above pass on `6353ddd`. Grep: no `Wrong case` string in `app/lib`, `app/ui.js`, or `app/index.html`. Leftover mentions (not an implementation fail): `SPEC.md:56` ("never 'Wrong case'") and `tests/qa-findings.test.mjs:101` (legacy regex).

## Part B — `0d326e7` vs `a6d9db9` / `139cec8`

### Transport (SPEC `a6d9db9`): PASS

Mocked `navigator.serial` / port in Node, no hardware.

1. No `navigator.serial`: `webSerialAvailable()` is false, `createCartSerialClient.connect()` returns the unsupported message, the engine stays SIMULATED, no crash.
2. Port opened at 115200 (`SERIAL_BAUD` / `SerialProtocol.BAUD`).
3. Nothing written before `hello`. Hello within 5 s (session clock) → LIVE, then commands may be sent. No hello in 5 s (`session.tick()` after `HELLO_TIMEOUT_MS`) → not live, timeout message, no commands.
4. Spy: every inbound line through `SerialProtocol.parseLine`, every outbound through `buildCommand`. `firmware/host/serialProtocol.mjs` is byte-identical to Pulse `a69c746` (`git show a69c746:firmware/host/serialProtocol.mjs`; `git diff` empty).
5. Weight events tagged `serial` or `sim` as required. QR decides identity: a serial `load` without a tote QR leaves the task CLAIMED with `scannedTote` null.
6. Zero A1–B3 `led` commands on the mock port across a serial-driven ST-M1 and a 10-run serial bar; S1/S2 and `leds_off` are used.
7. Malformed / partial / garbage lines do not throw or advance the task.
8. Firmware-faithful lift: 60% drop on a lit slot unloads and goes PLACED; 59% does not. Tare ±15 g still enforced (`0` ok, `16` invalidates).

### Disconnect (SPEC `139cec8`): FAIL (expected)

`0d326e7` predates `139cec8`. Findings are labeled vs `139cec8`.

**R6-1 (High) vs `139cec8` — mid-run disconnect falls back to SIMULATED and does not void the run.**

- Repro: `connectSerial`, drive the task to CLAIMED / LOADED / AT_BAY, `disconnectSerial`. Then (at AT_BAY) turn S1 on and `simulateRemoval`.
- Actual: mode becomes `SIMULATED`, log is `cart disconnected` (not `HARDWARE LOST`), `runValid` stays true, the task is not held, and a simulated lift can satisfy R5 and reach PLACED.
- `app/lib/engine.mjs:678-680` (`disconnectSerial` calls `hardware.goSim()` and logs `"cart disconnected"`). `app/lib/hardware.mjs` `SwitchableCradle.goSim` installs a fresh simulator.

**R6-2 (Medium) vs `139cec8` — SIMULATED can be switched to LIVE mid-run.**

- Repro: start a SIM run, load and reach LOADED, then `connectSerial({ fw: "0.1.0" })`.
- Actual: mode becomes LIVE, the connect is logged `accepted:true`.
- `app/lib/engine.mjs:672-675` (`connectSerial` always `goLive`; no mid-run guard).

Resume gates (no hello / zero off by >15 g / hello+zero at CLAIMED with `runValid` false) are also absent: there is no `resumeZeroCheck` and no `HARDWARE LOST` hold. Cancel after disconnect still returns the task to OPEN (F3). Those mismatches are the same root gap as R6-1.

LOADED/AT_BAY cancel-only (`c5955cf`) and post-PLACED (`c56370a`) checks also fail here; they are out of scope for this commit and are covered under Parts C–E.

## Part C — `5c12a81` vs SPEC `c5955cf`

`139cec8` hold is implemented: disconnect at CLAIMED/LOADED/AT_BAY logs and shows `HARDWARE LOST`, holds the task, sets `runValid` false, rejects sim lift/weight, and does not switch the run to SIMULATED. Reconnect without hello does not resume. Hello + zero off by >15 g stays held and shows Recalibrate. Hello + zero within ±15 g resumes a CLAIMED task (`R6-PULL-AT-CLAIMED-RESUMES` pass). Mid-run SIM→LIVE is refused.

**R6-3 (Medium) vs `c5955cf` (pending Forge fix; superseded by `667efbf`) — hello+zero still resumes at LOADED and AT_BAY.**

- Repro (named checks `R6-PULL-AT-LOADED-CANCEL-ONLY`, `R6-PULL-AT-AT_BAY-CANCEL-ONLY`): live serial to LOADED or AT_BAY, `disconnectSerial`, `connectSerial`, `resumeZeroCheck({ grams: 0 })`.
- Expected (`c5955cf`): stay held, screen says cancel is the only allowed action and to remove the tote.
- Actual: mode LIVE, status unchanged (LOADED / AT_BAY), message cleared. `evaluateResumeAfterReconnect` only looks at `hello` and `zeroCheck`.
- `app/lib/serial-resume.mjs:21-34` on `5c12a81` (comment even notes Pulse's check "would land here").

Cancel during HARDWARE LOST does return OPEN, clear the slot, clear the guide, and log `task_cancelled`. After cancel, a zero on an empty slot and a fresh claim can complete ST-M1, and `runValid` stays false. See also R6-4 for the LED-state miss on cancel at AT_BAY.

Post-PLACED shelf check is still held (R6-5; superseded by `64e010f`).

## Part D — `667efbf` vs `c5955cf` / `c56370a`

### Diff `5c12a81..667efbf`

The two-dot range includes `00981b4` (STATUS) and `c5955cf` (SPEC.md) as well as `667efbf` itself. The Forge commit `667efbf` alone touches only:

- `app/lib/serial-resume.mjs` (`evaluateResumeAfterReconnect` now refuses resume at LOADED/AT_BAY)
- `app/lib/engine.mjs`
- `app/ui.js` (cancel-only copy: "the only allowed action is cancel" / "Remove the tote")
- `app/README.md`
- `tests/serial-session.test.mjs`

No `qa/`, `firmware/`, `cad/`, `SPEC.md`, or `labels/` in `667efbf` itself. STATUS for this commit is the follow-up `5ee31f1`.

### Pre-PLACED (`c5955cf`): PASS except R6-4

`R6-PULL-AT-CLAIMED-RESUMES` and `R6-PULL-AT-LOADED-CANCEL-ONLY` / `R6-PULL-AT-AT_BAY-CANCEL-ONLY` (resume refused even with hello+zero; cancel-only copy; F3 cancel + fresh claim end-to-end; `runValid` stays false) all pass, except the LED-state assertion in R6-4.

Post-PLACED is still held and immediately voided (R6-5; superseded by `64e010f`).

## Part E — `64e010f` vs SPEC `c56370a` + Scout ruling: FAIL

Scout's ruling (no spec change; SPEC frozen at `c56370a` for disconnects): run validity is decided once at the end-of-run zero check, regardless of order vs the shelf check. Pass within ±15 g → the run counts; fail or never reconnect → it does not. Finishing the shelf check must never void the run on its own. A drop after VERIFIED changes nothing about the task, but the end zero check still applies. The badge may return to LIVE after hello. Both-orderings and VERIFIED checks are graded pass/fail, not Info.

### What passes on `64e010f`

- Pre-PLACED `c5955cf` named checks, except R6-4.
- At PLACED or PARTIAL: disconnect is logged / shown as HARDWARE LOST, the task is **not** held, QR + person shelf check can finish, badge returns to LIVE after hello.
- **Zero-then-shelf:** passing ±15 g then shelf check → VERIFIED, `runValid` true (shelf check does not void a run whose zero already passed). Failed zero then shelf check → VERIFIED, `runValid` false.
- Never reconnects after a PLACED/PARTIAL drop → shelf check can still VERIFIED, `runValid` false.

### R6-6 (High) vs `c56370a` / Scout ruling — shelf-then-zero (pass ±15 g) does not count

Named checks `R6-PULL-AT-PLACED` and `R6-PULL-AT-PARTIAL`, ordering B.

- Repro: live serial to PLACED (or PARTIAL), `disconnectSerial`, complete the shelf check (SKU + bay QR, qty 2) → VERIFIED, then `connectSerial` + `resumeZeroCheck({ grams: 0 })`.
- Expected: VERIFIED, `runValid` true (validity decided at the zero check, order must not matter).
- Actual: after the shelf check, `runValid` is already false (`finalizeEndOfRunValidity`). The later passing zero does **not** restore it. Message stays `HARDWARE LOST`. After the close, `restockTask.status` is `VERIFIED`, and `isPostPlacementStatus` is only `PLACED` or `PARTIAL`, so `evaluateResumeAfterReconnect` no longer takes the `endOfRunZero` branch. `connectSerial` / `resumeZeroCheck` therefore do not call `applyEndOfRunZero`.
- `app/lib/serial-resume.mjs:37-39` (`isPostPlacementStatus`), `:41-56` and the `status !== "CLAIMED"` fallback; `app/lib/engine.mjs:723-725` (`finalizeEndOfRunValidity`), `:746-766` (`connectSerial`), `:789-819` (`resumeZeroCheck`).

Zero-then-shelf (the order Forge's own tests cover) passes. Scout asked for both orderings.

### R6-7 (High) vs `c56370a` / Scout ruling — drop after VERIFIED holds, immediately voids, and a passing end zero does not count

Named check `R6-PULL-AT-VERIFIED`.

- Repro: complete a live ST-M1 to VERIFIED (no prior disconnect), then `disconnectSerial`. Then `connectSerial` and `resumeZeroCheck({ grams: 0 })`.
- Expected: task stays VERIFIED and is not held; badge may return to LIVE after hello; passing end zero ±15 g → `runValid` true; failed zero or never reconnect → `runValid` false.
- Actual: status stays VERIFIED, but `held=true`, `runValid` flips to false on disconnect (`invalidateOnDisconnect` via the non-CLAIMED / non-post-placement branch), badge stays `HARDWARE LOST` after hello, and a passing zero does not count. "Never reconnects → invalid" and "failed zero → invalid" happen to pass, but only because the run was already voided on disconnect — not because the end zero was applied.
- Same `isPostPlacementStatus` / `evaluateResumeAfterReconnect` path as R6-6; `disconnectSerial` in `app/lib/engine.mjs:768-780`.

## Findings that span later commits

**R6-4 (Low) vs F3 — cancel during HARDWARE LOST at AT_BAY leaves the engine cart LED on.**

Present on `5c12a81`, `667efbf`, and `64e010f`. Cancel otherwise follows F3: OPEN, slot cleared, guide off, `task_cancelled` logged, and an `leds_off` event is logged (N4) because the cart LED was on.

- Repro: live serial to AT_BAY (S1 lit), `disconnectSerial`, `cancelTask`. Read `getState().cradle.S1.led` / `cartLeds`.
- Actual: `stateLeds.S1 === true` (and `cartLeds.S1 === true`). Hardware LEDs are off after the subsequent `goSim()`.
- Cause: while lost, `SwitchableCradle.command` returns immediately without applying `leds_off` (`app/lib/hardware.mjs:195-197` on `64e010f`). `setLedsAllOff` then `syncLedsFromHardware()` copies the still-on hardware LEDs back into engine state. `cancelTask` then calls `goSim()`, which clears hardware LEDs but does not resync engine state (`app/lib/engine.mjs:220-241`, `:348-354`).
- This can show a lit cart LED in the UI after a cancel-during-unplug even though the simulator was reset.

**R6-5 (Medium) vs `c56370a` (pending Forge fix; superseded by `64e010f`) — PLACED/PARTIAL disconnect holds the shelf check and voids the run.**

On `5c12a81` and `667efbf`: disconnect at PLACED or PARTIAL sets `HARDWARE LOST`, holds scans / `shelfCheck`, and sets `runValid` false immediately. Named checks `R6-PULL-AT-PLACED` and `R6-PULL-AT-PARTIAL`. Fixed for the hold / shelf-check path in `64e010f`; the remaining Scout-ruling gaps are R6-6 and R6-7.

## What still needs a real ESP32

None of the serial results above used a physical cart.

- Unplug at CLAIMED vs LOADED/AT_BAY vs PLACED/PARTIAL vs after VERIFIED, with a real firmware `hello` after the ESP32 resets, and a real load-cell zero check (±15 g) after reconnect.
- 5 s hello timeout and "nothing written before hello" on a real port (the session logic was tested with a frozen clock; `createCartSerialClient` uses a 200 ms real `setInterval`).
- Chrome/Edge Web Serial: user gesture to pick the port, CP210x / USB data cable, 115200 8N1.
- Confirm the cart slot LEDs actually go dark after cancel-during-unplug (R6-4 is an engine-state bug; the physical LED depends on whether `leds_off` was written before the cable dropped).
- The scored 10-run bar with a person and an independent observer, including any run that lost the cable.

## Not a product fail

- `npm test` count 105 at `6353ddd` vs 114 at `0d326e7` (serial-session tests added later).
- Leftover "Wrong case" only in SPEC.md:56 (prohibition) and a historical test regex.
- Raw `unload` lines are still trusted by `applyCradleEvents` without re-checking 60% in the engine. The firmware-faithful sample path (59% vs 60%) is enforced. Documented as observation; QR still decides identity.
