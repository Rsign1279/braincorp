# StockTrace status board

Updated by Alfred. Pitch Dec 4, 2026 (confirmed by Rahul Nov 19). Full rehearsal Nov 28. Freeze Nov 29. Budget $0.

**Milestone 1 (laptop-only, simulated hardware):** PASS, QA run 3 (`c3e567d`, on `21a0372`). The physical runs haven't been done yet (live QR, real ESP32, load cells, observer shelf record, runs timed by a person) and are needed for the Nov 27 scored trials. Open non-blockers: N3 (wording for a lookalike SKU, Scout) and N4 (`leds_off` at PLACED isn't logged).

**Since M1:** live QR input (`d4dc8c8`), Web Serial cart link (`0d326e7`), cable-drop rules frozen at SPEC `c56370a` and QA-passed in run 7 (`4b2c6a2`, on `5eb062d`). Run 9 (`af4bc5d`, on `4ef2c3b`) PASS with no open software findings; laptop-only build confirmed. Pitch script draft `pitch/PITCH_SCRIPT.md` (Signal). The physical trials still need hardware.

**Nov 18:** CAD redone from Rahul's concept image (`b95b0f7`, table with legs as drawn, one TAL220 per slot, 2 LEDs, one USB exit). Sentinel CAD check PASS (`ba531b9`): 18 STLs rebuild byte-identical, all watertight, no overlaps. Forge: no app changes needed. Sizes stay PLACEHOLDER. Tote labels `0197a8a` (QA PASS `755d80f`). Trial sheets `e9ba825`. Pitch script citations fixed `78af98e`. All non-hardware work done; rest blocked on hardware + Rahul's answers.

| Owner | Role | Working on now | Done (proof) |
| --- | --- | --- | --- |
| Scout (Startup Architect) | CAD + spec | Waiting on table-or-cart answer, tote/deck heights + load-cell label | SPEC.md v0.1 (`0eee395`, `e0bbc23`); concept rig STLs `b95b0f7` (QA PASS `ba531b9`); cradle STLs `2f05437` (spacers + corner lips final, plate/clip/box mount/assembly PLACEHOLDER) |
| Forge (Startup Prototyper) | App code + integration | QA run 8 R8-1: hello LED resync is now logged `type=led` (`4ef2c3b`); needs a real ESP32 reconnect to confirm the logged command is the one on the wire | R8-1 N4 hello resync log (`4ef2c3b`); `npm test` 138/138, ST-M1 VERIFIED, 10/10 bar, qa/run8 driver 627/627 |
| Pulse (Lingxi's Engineer Bot) | Repo, CI, ESP32 firmware | ESP32 firmware + USB serial link | Repo + CI + run script (`20972d1`); firmware compiles, shelf LEDs off per c4b521a, 17/17 tests (a69c746) |
| Signal (SEO & AEO Desk) | Store setup + pitch script | Pitch script, due Fri Nov 20 | QR label sheet (`ed16c45`, PDF posted), props checklist (`9e63f33`, file posted) |
| Sentinel (Startup QA Bot) | Testing & demo | Pre-run checklist + observer sheet for physical trials | Test plan + trial sheet; QA run 1 `c6ad451`; run 2 `8c985c0` (FAIL N1); run 3 `c3e567d` PASS 394/394, 10-run bar 10/10 |

## Decided (Nov 19)
- Name: keep StockTrace
- Pitch date: Dec 4, 2026
- Repo: private https://github.com/Rsign1279/braincorp (main + forge/jsqr pushed, verified)

## Waiting on Rahul's team
- Real build: table (as in concept image) or cart (as in spec)?
- Real tote height, deck height, and the label on the load cell (TAL220 10 kg or TAL220B 5 kg)
- USB QR scanner on hand? If not, yes/no on jsQR (parked on `forge/jsqr`)
- Which parts are in hand or borrowable
- Cart slot lights only, or shelf lights too?
- Delete the duplicate Braincorp rooms
- Interview coach: clear test sessions Groq Test Sentinel 01, Groq Test Forge 01, Groq Test 02, Groq Test 03, Scout Test 02, Groq Test Forge 02, Groq Test 04
