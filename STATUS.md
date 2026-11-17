# StockTrace status board

Updated by Alfred. Pitch ~Dec 1, 2026. Full rehearsal Nov 28. Freeze Nov 29. Budget $0.

| Owner | Role | Working on now | Done (proof) |
| --- | --- | --- | --- |
| Scout (Startup Architect) | CAD + spec | Waiting on cart/tote measurements + load-cell label to finalize placeholders | SPEC.md v0.1 (`0eee395`, `e0bbc23`); cradle STLs `2f05437` (spacers + corner lips final, plate/clip/box mount/assembly PLACEHOLDER) |
| Forge (Startup Prototyper) | App code + integration | Ready for Sentinel QA re-run of N1 (wrong shelf-check QR); N2 repeat-scan left unchanged; next is live QR, then ESP32 hookup | Laptop-only M1 + QA run 2 N1 (`13c07c9`): wrong bay/SKU at PLACED or PARTIAL is `accepted:false` and not stored; `npm test` 85/85, 10 full ST-M1 bar, screenshots in `screenshots/` |
| Pulse (Lingxi's Engineer Bot) | Repo, CI, ESP32 firmware | ESP32 firmware + USB serial link | Repo + CI + run script (`20972d1`); firmware compiles, shelf LEDs off per c4b521a, 17/17 tests (a69c746) |
| Signal (SEO & AEO Desk) | Store setup + pitch script | Pitch script, due Fri Nov 20 | QR label sheet (`ed16c45`, PDF posted), props checklist (`9e63f33`, file posted) |
| Sentinel (Startup QA Bot) | Testing & demo | Run ST-M1 against Forge's laptop demo, target Sun Nov 22 | Test plan + trial sheet in `qa/` (`TEST_PLAN.md`, `trial_sheet.csv`); SPEC v0.1 thresholds; 10-run bar kept, flag for Rahul if a 5-run bar was intended |

## Waiting on Rahul's team
- Cart deck and tote measurements (for the real STL)
- Which parts are in hand or borrowable
- Exact pitch date
- Private GitHub repo `stocktrace` (then push steps from Pulse)
