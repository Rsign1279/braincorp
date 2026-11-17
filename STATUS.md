# StockTrace status board

Updated by Alfred. Pitch ~Dec 1, 2026. Full rehearsal Nov 28. Freeze Nov 29. Budget $0.

**Milestone 1 (laptop-only, simulated hardware):** PASS, QA run 3 (`c3e567d`, on `21a0372`). The physical runs haven't been done yet (live QR, real ESP32, load cells, observer shelf record, runs timed by a person) and are needed for the Nov 27 scored trials. Open non-blockers: N3 (wording for a lookalike SKU, Scout) and N4 (`leds_off` at PLACED isn't logged).

**Since M1:** live QR input (`d4dc8c8`), Web Serial cart link (`0d326e7`), cable-drop rules frozen at SPEC `c56370a` and QA-passed in run 7 (`4b2c6a2`, on `5eb062d`). Run 9 (`af4bc5d`, on `4ef2c3b`) PASS with no open software findings; laptop-only build confirmed. Pitch script draft `pitch/PITCH_SCRIPT.md` (Signal). The physical trials still need hardware.

| Owner | Role | Working on now | Done (proof) |
| --- | --- | --- | --- |
| Scout (Startup Architect) | CAD + spec | Waiting on cart/tote measurements + load-cell label to finalize placeholders | SPEC.md v0.1 (`0eee395`, `e0bbc23`); cradle STLs `2f05437` (spacers + corner lips final, plate/clip/box mount/assembly PLACEHOLDER) |
| Forge (Startup Prototyper) | App code + integration | QA run 8 R8-1: hello LED resync is now logged `type=led` (`4ef2c3b`); needs a real ESP32 reconnect to confirm the logged command is the one on the wire | R8-1 N4 hello resync log (`4ef2c3b`); `npm test` 138/138, ST-M1 VERIFIED, 10/10 bar, qa/run8 driver 627/627 |
| Pulse (Lingxi's Engineer Bot) | Repo, CI, ESP32 firmware | ESP32 firmware + USB serial link | Repo + CI + run script (`20972d1`); firmware compiles, shelf LEDs off per c4b521a, 17/17 tests (a69c746) |
| Signal (SEO & AEO Desk) | Store setup + pitch script | Pitch script, due Fri Nov 20 | QR label sheet (`ed16c45`, PDF posted), props checklist (`9e63f33`, file posted) |
| Sentinel (Startup QA Bot) | Testing & demo | Pre-run checklist + observer sheet for physical trials | Test plan + trial sheet; QA run 1 `c6ad451`; run 2 `8c985c0` (FAIL N1); run 3 `c3e567d` PASS 394/394, 10-run bar 10/10 |

## Waiting on Rahul's team
- Cart deck and tote measurements (for the real STL)
- Which parts are in hand or borrowable
- Exact pitch date
- Private GitHub repo `stocktrace` (then push steps from Pulse)
