# QA run 8: R6-4 LED fix and post-hello cart LED resync on `2a643db`

## Verdict: PASS, with one Low finding vs N4 (hello resync is not logged)

`2a643db` (STATUS `33b17d3`) closes run 6/7 finding **R6-4**: cancel during HARDWARE LOST at AT_BAY now turns engine `cartLeds.S1` off, matching the `leds_off` log and hardware LEDs. The run 7 suite (pending end-of-run validity, both orderings, drop after VERIFIED, all named `R6-PULL-AT-*` checks) still passes. After reconnect hello, the app re-sends its authoritative cart LED command (`led` or `leds_off`) via `SerialProtocol.buildCommand`; the command matches engine state at CLAIMED, LOADED, AT_BAY, PLACED, PARTIAL, and VERIFIED, is not sent before hello, and never includes an A1–B3 shelf command.

**R8-1 (Low) remains:** that hello resync is written to the port but is **not** logged as a `type=led` event (N4). `resyncCartLedsAfterHello` calls `hardware.setLed` / `ledsOff` directly and does not go through `setCartLed` / `setLedsAllOff`.

Laptop-only ST-M1 and the 10-run bar pass. This does not replace a real ESP32 unplug/cancel.

- Tested commit: `2a643db7466ef4ae03c242614201f5efffbf485c` (`2a643db`). Detached worktree at `/tmp/stocktrace-2a643db`. STATUS only: `33b17d30f153889e986f732a2a912de5ad3a50ab`.
- Driver: `qa/run8/driver.mjs` and `qa/run8/serial-cards.mjs`, extended from run 7 (pending until `endRun` / `buildTrialRow` / `appendTrial` / `reset` for never-reconnects). Run 6 “immediately invalid after shelf check” expectations were not used.
- Date: Tue Nov 17, 2026, about 2:41 PM CST (America/Chicago).
- Mode: laptop-only / hardware-free. Engine + Pulse's CradleSimulator, plus a mocked `navigator.serial` port in Node.
- Artifacts: `qa/run8/REPORT.md`, `qa/run8/trials.csv`, plus npm / milestone / results in the same folder.

## Forge's checks, rerun

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 137 pass, 0 fail (matches expect 137/137) | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 14 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10/10 passed | forge_bar.txt |

## Driver totals

- Checks: **627 total, 621 pass, 6 fail** (all 6 are R8-1, the N4 log of the hello resync, once per pulled state).
- Pass bar: 10 of 10, wrong-tote runs 3, 6, 9, 0 false closes, 0 shelf `led` lines.
- Named checks: `R6-PULL-AT-CLAIMED-RESUMES` 4/4, `R6-PULL-AT-LOADED-CANCEL-ONLY` 5/5, `R6-PULL-AT-AT_BAY-CANCEL-ONLY` 5/5 (R6-4 closed), `R6-PULL-AT-PLACED` 13/13, `R6-PULL-AT-PARTIAL` 13/13, `R6-PULL-AT-VERIFIED` 10/10.
- `R8-LED-RESYNC-AFTER-HELLO` 31/37 (the 6 misses are N4 logging only). `R8-WRONG-CASE-GREP` 3/3. All other `R6-SERIAL-*` / hold / resume / pending-bar cards pass.

## Diff `5eb062d..2a643db`

The Forge commit `2a643db` itself touches only:

- `app/lib/engine.mjs` (resync after hello; `syncLedsFromHardware()` after cancel-during-lost)
- `app/lib/hardware.mjs` (apply `led` / `leds_off` to the local LED cache even while lost; outbound still only queued when live)
- `app/README.md`
- `tests/serial-session.test.mjs`
- `tests/qa-findings.test.mjs` (legacy `Wrong case` regex replaced with `Wrong SKU`)

No `firmware/`, `cad/`, `SPEC.md`, `labels/`, or new `qa/` files in `2a643db`.

The two-dot range `5eb062d..2a643db` is wider because other commits landed in between (STATUS `0a4b670`, QA run 6 `d75705b`, SPEC `57b5ecd`, pitch notes, and more). Those are not this Forge change.

## R6-4: closed

Repro: live serial to AT_BAY (S1 lit), `disconnectSerial`, `cancelTask()`.

Actual: status OPEN, slot cleared, guide off, `task_cancelled` accepted, `leds_off` logged (N4), engine `cartLeds.S1` / `cradle.S1.led` are **false**, and `hardware.getLeds()` is off. This failed on `5eb062d` / `667efbf` / `64e010f` / `5c12a81`.

Cause of the fix: while lost, `SwitchableCradle.command` now updates the local LED cache before returning (`app/lib/hardware.mjs:194-207`), and `cancelTask` calls `syncLedsFromHardware()` after `goSim()` (`app/lib/engine.mjs:353`).

## New behavior: resync cart LEDs after hello

PROTOCOL.md has no LED query. After a reconnect hello (engine `connectSerial`, the post-hello hook), `resyncCartLedsAfterHello` re-sends the app's own cart LED state via `buildCommand` (`engine.mjs:756-774`, called from `connectSerial`).

Verified at each pulled state:

| State | Command sent after hello (`buildCommand`, byte-identical) | Engine / hardware LEDs after resync |
| --- | --- | --- |
| CLAIMED | `leds_off` | S1 off, S2 off |
| LOADED | `leds_off` | S1 off, S2 off |
| AT_BAY | `led` S1 on | S1 on, S2 off |
| PLACED | `leds_off` | S1 off, S2 off |
| PARTIAL | `leds_off` | S1 off, S2 off |
| VERIFIED | `leds_off` | S1 off, S2 off |

Also verified: session `enqueueCommand` for `led` / `leds_off` is blocked before hello; no resync line is written after disconnect and before `connectSerial`; no A1–B3 shelf LED line appears in the resync outbound.

## Finding

**R8-1 (Low) vs N4 — hello resync is not written to the event log.**

- Repro: live serial to any of the six states, `disconnectSerial`, flush outbound, `connectSerial({ fw: "0.1.0" })`. `takeSerialOutbound()` contains the expected `led` / `leds_off` line; no new `type=led` event is appended.
- Expected (SPEC 862386b / N4, and this run's check): every LED command change, including `leds_off`, is logged.
- Actual: engine and hardware state match, the port gets the command, the log does not. `resyncCartLedsAfterHello` uses `hardware.setLed` / `hardware.ledsOff` and only `syncLedsFromHardware()`; it does not call `setCartLed` or `setLedsAllOff`, which are the functions that `log({ type: "led", ... })`.
- `app/lib/engine.mjs:767-774`.

This is a logging gap, not a wrong command on the wire.

## "Wrong case" grep

On `2a643db`:

- **None** in `app/lib`, `app/ui.js`, `app/index.html`, `tests/`, `SPEC.md`, `firmware/`, `config/`, `labels/`, or `cad/`. The leftover test regex at `tests/qa-findings.test.mjs:101` is gone (now asserts `"Wrong SKU"`).
- Outside `qa/` history, two **prose** mentions remain (both say the app must not use that wording): `app/README.md:65` ("there is no `"Wrong case"` wording") and `pitch/PITCH_SCRIPT.md:91` ("never 'Wrong case.'").
- `qa/` history still has many hits (run 1 artifacts, TEST_PLAN, later run reports). That is recorded, not a product fail.

## What still needs a real ESP32

- Unplug at AT_BAY, cancel, and confirm the physical S1 LED goes off (R6-4 is closed in engine state; the cable is already gone, so the board may only go dark after a later hello + `leds_off` resync).
- Unplug and reconnect at CLAIMED / LOADED / AT_BAY / PLACED / PARTIAL / VERIFIED, and confirm the post-hello `led` / `leds_off` resync on a real port after the ESP32 boots LEDs LOW.
- The scored 10-run bar with a person and an independent observer.
