# QA run 7: pending end-of-run validity on `5eb062d`

## Verdict: PASS vs SPEC `c56370a` + Scout's ruling, with R6-4 still open

`5eb062d` (STATUS `0a4b670`) decides post-placement run validity once, at the end-of-run zero check, and the decision is order-independent. A drop after VERIFIED changes nothing about the task. Named checks `R6-PULL-AT-PLACED`, `R6-PULL-AT-PARTIAL`, and `R6-PULL-AT-VERIFIED` all pass, including both orderings, finality, pending reads, and never-reconnect close paths. Run 6 findings **R6-6** and **R6-7** are **closed**.

**R6-4 remains open** (expected): after cancel during HARDWARE LOST at AT_BAY, engine `cartLeds.S1` stays on even though `leds_off` is logged and hardware LEDs are off after `goSim()`. That is the only driver fail (1 of 587). Pre-PLACED `c5955cf` behavior is otherwise unchanged and passing.

Laptop-only ST-M1 and the 10-run bar pass. This does not replace a real ESP32 unplug after removal or VERIFIED.

- Tested commit: `5eb062d398791c9ff9815dafd3f47106317c8eb4` (`5eb062d`). Detached worktree at `/tmp/stocktrace-5eb062d`. STATUS only: `0a4b670b0a5a293850b9da5ad824c696a7e005a3`.
- Spec of record: SPEC.md at `c56370a1702a74e320e55e1f711484ca33560172`, plus Scout's ruling (no further SPEC change; validity decided once at the end-of-run zero check, regardless of order vs the shelf check; a drop after VERIFIED does not hold the task).
- Date: Tue Nov 17, 2026, about 2:38 PM CST (America/Chicago).
- Mode: laptop-only / hardware-free. Engine + Pulse's CradleSimulator, plus a mocked `navigator.serial` port in Node.
- Driver: `qa/run7/driver.mjs` and `qa/run7/serial-cards.mjs`, extended from run 6. Named checks rerun: `R6-PULL-AT-{CLAIMED,LOADED,AT_BAY,PLACED,PARTIAL,VERIFIED}`.
- Artifacts: `qa/run7/REPORT.md`, `qa/run7/trials.csv`, plus npm / milestone / results in the same folder.

## Forge's checks, rerun

| Command | Result | File |
| --- | --- | --- |
| `npm test` | 135 pass, 0 fail (matches expect 135/135) | npm_test.txt |
| `node scripts/run-milestone.mjs` | exit 0, VERIFIED, 14 events | run_milestone.txt |
| `node scripts/run-milestone.mjs bar` | exit 0, 10/10 passed | forge_bar.txt |

## Driver totals

- Checks: **587 total, 586 pass, 1 fail** (R6-4 only).
- Pass bar: 10 of 10, wrong-tote runs 3, 6, 9, 0 false closes, 0 shelf `led` lines.
- Named post-placement cards: `R6-PULL-AT-PLACED` 13/13, `R6-PULL-AT-PARTIAL` 13/13, `R6-PULL-AT-VERIFIED` 10/10, `R6-PENDING-BAR-EXCLUSION` 1/1.
- Pre-PLACED: `R6-PULL-AT-CLAIMED-RESUMES` 4/4, `R6-PULL-AT-LOADED-CANCEL-ONLY` 5/5, `R6-PULL-AT-AT_BAY-CANCEL-ONLY` 4/5 (the miss is R6-4).
- `R6-SERIAL-*` transport, hold, and resume-gate cards: all pass. `R6-SPEC-R4-1` 3/3.

## Diff `64e010f..5eb062d`

The Forge commit `5eb062d` itself touches only:

- `app/lib/engine.mjs`
- `app/lib/serial-resume.mjs` (`isPostPlacementStatus` now includes `VERIFIED`; `runValid: "pending"` until the end-of-run tare; decision is applied once)
- `app/ui.js` (Validity: pending copy)
- `app/README.md`
- `tests/serial-session.test.mjs`

No `qa/`, `firmware/`, `cad/`, `SPEC.md`, or `labels/` in `5eb062d`. The two-dot range `64e010f..5eb062d` also includes `STATUS.md` from the intervening STATUS commit `e4ee70d` (for `64e010f`), not from this Forge change. STATUS for `5eb062d` is the follow-up `0a4b670`.

## R6-6 and R6-7: closed

Run 6 failed these against Scout's ruling on `64e010f`. They pass on `5eb062d`.

**R6-6 (closed) — shelf-then-zero (pass ±15 g) now counts.** After a drop at PLACED or PARTIAL, the shelf check can finish to VERIFIED with `runValid === "pending"` (it does not void the run). Reconnect + hello + zero within ±15 g then sets `runValid` true. A failed zero leaves `runValid` false. `isPostPlacementStatus` includes the post-close `VERIFIED` state, so the end-of-run branch still runs after the shelf check (`app/lib/serial-resume.mjs:39-58`; `engine.mjs` `applyEndOfRunZero` / `resumeZeroCheck`).

**R6-7 (closed) — a drop after VERIFIED does not hold the task.** Status stays VERIFIED, `held` is false, `runValid` is `"pending"`, the badge may return to LIVE after hello, a passing end zero counts, and a failing zero or never-reconnect close does not. Same `isPostPlacementStatus` path.

### Pending reads, both orders, finality, never-reconnect

Confirmed on PLACED, PARTIAL, and after VERIFIED:

- After disconnect, `getRunMeta().runValid` and `hardware.runValid` are `"pending"`. A `type=tare` log is written with `accepted: "pending"` and `message: "pending"`. `app/ui.js` shows `Validity: pending` (and the end-of-run tare sentence) while pending.
- Shelf check finishing leaves validity pending (never voids on its own).
- **Zero then shelf** and **shelf then zero**: pass within ±15 g → `runValid` true; fail (>15 g, Recalibrate) → `runValid` false.
- **The decision is final:** a later failing zero does not flip a pass; a later passing zero does not flip a fail (`applyEndOfRunZero` returns once `runValid` is already `true` or `false`, `engine.mjs:714-716`).
- **Never reconnects:** validity stays pending until the run is closed. `endRun()`, `buildTrialRow` (which calls `endRun`), `appendTrial` (same), and `reset()` (starts with `endRun()`) close pending as `runValid` false. The official 10-run bar and the driver's BAR-1..10 are clean ST-M1 runs only; no still-pending disconnect trial is counted toward that bar.

Note (Info, not a fail of the ruling): `buildTrialRow` correctly closes pending to `runValid` false, but it still fills `pass_fail=PASS` when the caller passes `expected_state: "VERIFIED"` and does not itself key off `runValid`. The official `runMilestoneBar` harness never inserts a disconnect/pending run, so those 10 scored rows are unaffected.

## Open finding

**R6-4 (Low) vs F3 — still open.** Cancel during HARDWARE LOST at AT_BAY follows F3 for OPEN, cleared slot, cleared guide, accepted `task_cancelled`, and an `leds_off` event (N4), but engine state `cartLeds.S1` / `cradle.S1.led` stays `true`. Hardware LEDs are off after the subsequent `goSim()`.

- Repro: live serial to AT_BAY (S1 lit), `disconnectSerial`, `cancelTask()`, read `getState().cartLeds`.
- Cause unchanged: while lost, `SwitchableCradle.command` returns immediately without applying `leds_off` (`app/lib/hardware.mjs:197`). `setLedsAllOff` then syncs the still-on hardware LEDs into engine state. `cancelTask` calls `goSim()`, which clears hardware LEDs but does not resync (`app/lib/engine.mjs` `setLedsAllOff` / cancel). `5eb062d` does not touch this path.

## "Wrong case" leftovers

On **`5eb062d`** (this run's app commit): no `Wrong case` string in `app/` implementation. Leftovers outside app/, unchanged in kind from run 6, at slightly shifted SPEC line numbers:

- `SPEC.md:57` — the prohibition: a lookalike is always "Wrong SKU" (never "Wrong case").
- `tests/qa-findings.test.mjs:101` — legacy regex `/not valid at LOADED|Wrong case|Wrong SKU/`.

Run 6 cited `SPEC.md:56`; the disconnect paragraph added after that shifted the wording line to 57 on this tree.

On later main commit `57b5ecd` ("SPEC: drop literal old wording from N3 line (QA run6 leftover)"), the literal "Wrong case" is **gone from SPEC.md**. The test regex at `tests/qa-findings.test.mjs:101` is still present on main.

## What still needs a real ESP32

- Unplug at CLAIMED vs LOADED/AT_BAY vs PLACED/PARTIAL vs after VERIFIED, with a real firmware `hello` after reset and a real load-cell zero (±15 g).
- Confirm pending / Validity: pending in Chrome, and that a person-ended run without reconnect is not scored.
- Cart slot LED after cancel-during-unplug (R6-4 is an engine-state bug).
- The scored 10-run bar with a person and an independent observer.
