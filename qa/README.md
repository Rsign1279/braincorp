# StockTrace QA

**Owner:** Sentinel (QA) · **Updated:** Thu Nov 19, 2026 (America/Chicago) · **Pitch:** Fri Dec 4, 2026

## Where things stand

| Area | Status |
| --- | --- |
| Automated tests on `main` (`56124fa`) | **PASS**, 138 of 138 |
| ST-M1 milestone, laptop with simulated hardware | **PASS** (run 9, `4ef2c3b`) |
| CAD concept rig and cradle STLs | **PASS** (`b95b0f7`, `2f05437`) |
| Open findings | **None** |
| Real hardware (Pi 5, ESP32, scanner, webcam) | **Not run yet.** Needs the parts on the bench |
| Scored physical trials | **Due Nov 27.** Needs an observer and a timer |

All results so far are from a laptop with simulated hardware. None of them replaces a real ESP32 unplug or a real scan.

## Run history

| Run | App commit | Verdict | What it settled |
| --- | --- | --- | --- |
| [1](run1/REPORT.md) | `ad72dc6` | FAIL | B3 guide did not clear on two rejection paths |
| [2](run2/REPORT.md) | `d6ef2a7` | FAIL | Run 1 guide bugs fixed. Wrong SKU or bay QR during the shelf check still logged as accepted |
| [3](run3/REPORT.md) | `21a0372` | PASS | All run 1 and run 2 blocking findings fixed |
| [4](run4/REPORT.md) | `0b1a9cc` | PASS | Two findings left open after run 3 fixed |
| [5](run5/REPORT.md) | `d4dc8c8` | PASS | Regression plus live QR input paths |
| [6](run6/REPORT.md) | `6353ddd` to `64e010f` | Mixed, by design | Each disconnect rule tested as the spec changed |
| [7](run7/REPORT.md) | `5eb062d` | PASS | Disconnect rules, one LED finding left open |
| [8](run8/REPORT.md) | `2a643db` | PASS | LED finding closed, one low logging finding |
| [9](run9/REPORT.md) | `4ef2c3b` | **PASS** | Last finding closed, nothing new |

Every run folder has its own `REPORT.md`, the driver script, raw logs, and `trials.csv`, so any run can be repeated.

## Documents

- [TEST_PLAN.md](TEST_PLAN.md) is the plan of record. Appendix A holds the scenario cards used for trials.
- [PRERUN_CHECKLIST.md](PRERUN_CHECKLIST.md) is what to check before each session and each run.
- [OBSERVER_RECORD.md](OBSERVER_RECORD.md) is the sheet the observer fills in. A wrong SKU or count marked VERIFIED is a false close and fails the run.
- [trial_sheet.csv](trial_sheet.csv) is the blank score sheet for the physical trials.
- [cad_check_b95b0f7.md](cad_check_b95b0f7.md) and [cad_check_2f05437.md](cad_check_2f05437.md) are the CAD geometry checks.
- [SCENARIO_CARDS.md](SCENARIO_CARDS.md) is an old draft, kept for history. Do not run trials from it.

## What is left, and who unblocks it

1. **Hardware on the bench (Rahul).** Pi 5, ESP32 with load cells, and a webcam. Then I run the non-root Pi re-runs and the real unplug and replug test.
2. **Scanner (Rahul).** A USB scanner, or a yes to the webcam scanner on `forge/jsqr`.
3. **Scored trials (Rahul plus one observer).** By Nov 27, using the checklist and observer record above.
4. **Rehearsal Nov 28, freeze Nov 29, pitch Dec 4.**
