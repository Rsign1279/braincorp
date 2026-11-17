# QA run 9: R8-1 hello LED resync log closed on `4ef2c3b`

## Verdict: PASS (R8-1 closed; no new findings)

`4ef2c3b` (STATUS `cf6a477`) closes run 8 finding **R8-1**. After reconnect + `hello`, the app re-sends its authoritative cart LED command (`led` or `leds_off`, including `leds_off` when the cart is already dark) via `setCartLed` / `setLedsAllOff`. That re-send is logged exactly once as `type=led` (N4) and written to the port exactly once. Nothing is written before `hello`. No A1–B3 shelf command is ever sent. `resyncCartLedsAfterHello` no longer calls `hardware.setLed` / `ledsOff` / `command` directly.

The unchanged run 8 driver, run against this tree, is now **627/627** (the 6 previously-expected R8-1 N4 gaps pass). All 50 named `R6-PULL-AT-*` checks pass. R6-4 stays closed. Laptop-only ST-M1 and the 10-run bar pass. This still does not replace a real ESP32 unplug/reconnect, a USB scanner, a webcam, or a scored bar with an independent observer and timing.

- Tested commit: `4ef2c3b910ec68726480db564dd5fe143d20a169` (`4ef2c3b`). Worktree at `/tmp/stocktrace-cf6a477` on STATUS `cf6a47702e9496437453db42d4c407d77ffd1d86` (descendant of `4ef2c3b`; STATUS.md only vs the app commit).
- Driver: `qa/run9/driver.mjs` and `qa/run9/serial-cards.mjs`, extended from run 8 (same pending-validity expectations). The run 8 driver was also rerun **unchanged** (`qa/run8/driver.mjs` → `qa/run9/run8_regression.txt`).
- Date: Tue Nov 17, 2026, about 2:46 PM CST (America/Chicago).
- Mode: laptop-only / hardware-free. Engine + Pulse's CradleSimulator, plus a mocked `navigator.serial` port in Node.
- Artifacts: `qa/run9/REPORT.md`, `qa/run9/trials.csv`, plus npm / milestone / results in the same folder.

## Forge's checks, rerun

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 138 pass, 0 fail (matches Forge's 138/138; one new test for the R8-1 log) | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 14 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10/10 passed | forge_bar.txt |

## Driver totals

- Unchanged run 8 driver vs this tree: **627 total, 627 pass, 0 fail**. `R8-LED-RESYNC-AFTER-HELLO` is now 37/37 (was 31/37 on `2a643db`).
- Run 9 driver (run 8 suite + targeted R8-1 checks): **653 total, 653 pass, 0 fail**.
- Pass bar: 10 of 10, wrong-tote runs 3, 6, 9, 0 false closes, 0 shelf `led` lines.
- Named pull checks (50/50): `R6-PULL-AT-CLAIMED-RESUMES` 4/4, `R6-PULL-AT-LOADED-CANCEL-ONLY` 5/5, `R6-PULL-AT-AT_BAY-CANCEL-ONLY` 5/5, `R6-PULL-AT-PLACED` 13/13, `R6-PULL-AT-PARTIAL` 13/13, `R6-PULL-AT-VERIFIED` 10/10.
- `R9-R8-1-EXACTLY-ONCE` 26/26. `R8-WRONG-CASE-GREP` 3/3. All other `R6-SERIAL-*` / hold / resume / pending-bar cards pass.

## Diff since `2a643db`

The Forge app commit `4ef2c3b` itself touches only:

- `app/lib/engine.mjs` (`resyncCartLedsAfterHello` now routes through `setCartLed` / `setLedsAllOff({ alwaysLog: true, shelf: false })`; `setLedsAllOff` can log even when already dark and can skip shelf guide)
- `app/README.md` (one-line note)
- `tests/serial-session.test.mjs` (new "R8-1: hello LED resync is logged once…" test)

No `firmware/`, `cad/`, `SPEC.md`, `labels/`, or `qa/` files in `4ef2c3b`. `cf6a477` is STATUS.md only.

The two-dot range `2a643db..cf6a477` is wider because other commits landed in between (STATUS `33b17d3`, QA run 7 / run 8, pitch notes). Those are not this Forge change.

## R8-1: closed

Repro: live serial to each of CLAIMED, LOADED, AT_BAY, PLACED, PARTIAL, VERIFIED; flush outbound; `disconnectSerial`; confirm no LED write before hello; `connectSerial({ fw: "0.1.0" })`.

Actual at each state:

| State | Port write after hello | New `type=led` log | Notes |
| --- | --- | --- | --- |
| CLAIMED | exactly one `leds_off` | exactly one, `accepted:true` | already dark; `alwaysLog` still records it |
| LOADED | exactly one `leds_off` | exactly one, `accepted:true` | already dark |
| AT_BAY | exactly one `led` S1 on | exactly one, `accepted:true` | matches engine S1 on / S2 off |
| PLACED | exactly one `leds_off` | exactly one, `accepted:true` | already dark |
| PARTIAL | exactly one `leds_off` | exactly one, `accepted:true` | already dark |
| VERIFIED | exactly one `leds_off` | exactly one, `accepted:true` | already dark |

Also verified: `createSerialSession` blocks `enqueueCommand` for `led` / `leds_off` before hello; no LED / shelf line is written after disconnect and before `connectSerial`; no A1–B3 command appears in the resync outbound.

Source check: `resyncCartLedsAfterHello` (`app/lib/engine.mjs:772-780`) calls `setCartLed` / `setLedsAllOff` only. After stripping comments, there is no `hardware.setLed` / `hardware.ledsOff` / `hardware.command` call in that function (a comment still mentions not to call `hardware.setLed`, which is documentation, not a call).

## Findings

None new. Previously open items now closed in engine/simulator:

- **R8-1 (Low, Forge)** — closed in `4ef2c3b`. Hello resync is logged once and written once.
- **R6-4 (Low, Forge)** — remains closed since `2a643db`.

## "Wrong case" grep

Unchanged from run 8, on `4ef2c3b` / `cf6a477`:

- **None** in `app/lib`, `app/ui.js`, `app/index.html`, `tests/`, `SPEC.md`, `firmware/`, `config/`, `labels/`, or `cad/`.
- Outside `qa/` history, two **prose** mentions remain (both say the app must not use that wording): `app/README.md:65` and `pitch/PITCH_SCRIPT.md:91`.
- `qa/` history still has many hits. That is recorded, not a product fail.

## What is still open (not a fail of this commit)

- Real ESP32 hardware and a real unplug/reconnect (Forge also notes a real reconnect is needed to confirm the logged command is the one on the wire).
- USB scanner and webcam input (these laptop runs use mocked / simulated input).
- The scored 10-run bar with a person and an independent observer, including observer timing.
- Physical confirmation that after an AT_BAY unplug + later hello, the cart LED matches the resync (`led` S1 on or `leds_off`).
