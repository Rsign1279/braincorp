# Sentinel final verification — verdict on d5ec0f2: **PASS**

Branch `qa/final-e2d6a1a` (local only, never pushed). App and fit checks ran on e2d6a1a (Pulse's commit).
They carry over to d5ec0f2 because `git diff --stat e2d6a1a d5ec0f2` touches only pitch files:
`pitch/README.md`, `pitch/deck/StockTrace_pitch.pdf`, `pitch/deck/index.html` and `pitch/deck/previews/slide-09.png` (4 files, +5/−5).
Pitch checks ran on d5ec0f2.
Every run used ports 48400–48499 (app on 48450). Headless Chrome ran on 48339/48341, launched by the ref scripts.
Port 8080 was never touched, and no process I didn't start was stopped.

**Blockers: none.**

## 1. Tests and milestones (e2d6a1a)
- `npm test`: **160/160 pass**.
- `node scripts/run-milestone.mjs m1`: VERIFIED in 14 events.
- `bar`: the 10-run bar passed.

## 2. Full harness: `qa/stress/stress.mjs` → `results-harness.json`
- **349/352 pass.** This confirms Forge's 349/352. The 3 fails are exactly ambiguities 1 and 2:
  - `R5-band-pm20-around-mean(spread40)` (ambiguity 1).
  - `scan-OPEN-ST:SKU:DEMO-LOOKALIKE` and `scan-OPEN-ST:SKU:DEMO-OATS`: the message is "Claim the task first" (engine.mjs:568/593), so neither is wording-specific (ambiguity 2).
- Fuzz: 8,500 seeds, 750k ops. **0 violations, 0 illegal transitions, 0 false closes, 0 exceptions.**
  - Seeds 90244 and 400550 are clean.
  - Guided runs reaching VERIFIED: sim 1964, shelfGuide 489, live 882.
- B1–B7 all pass:
  - **B1** stays fixed.
  - **B2**: a bad S2 holds the task or invalidates the run, in either order.
  - **B3**: unseeded codes are logged as unknown.
  - **B4**: `events:[null]` returns 400 `MALFORMED_EVENTS`.
  - **B5**: cards return 409 while a LIVE cart is connected, and the run stays intact.
  - **B6**: disconnect logs "No cart connected; SIMULATED run unchanged", the LED stays in sync, and the run completes to PLACED.
  - **B7**: a serial unload is ignored and the task stays AT_BAY.

## 3. C1 per SPEC §1 (e9971df): `c1_f4.mjs` → `results-c1-f4.json`, 54/54 pass
SPEC.md:23: "Cancel returns the task to OPEN but does not change the mode: the run stays LIVE (HARDWARE LOST until reconnect), simulated weight events stay rejected for that task, and it cannot be re-claimed past CLAIMED until reconnect + `hello` + a passing empty-slot tare check (±15 g) on both S1 and S2."
- After a disconnect and cancel, the mode stays HARDWARE LOST and never becomes SIMULATED. Sim removal is rejected and scans past CLAIMED are held.
- These all stay held: S1 only; S1 or S2 at ±16 g; no `hello`; readings taken before the cancel.
- S1 = +15 and S2 = −15 (either order, or batched) resumes. The task finishes LIVE to VERIFIED with runValid false.
- The F3 test in `tests/serial-session.test.mjs` is flipped. It now asserts HARDWARE LOST, a rejected sim removal, and a refused `placeTote`.

## 4. F4 (57155ef)
SPEC.md:56: "lit slot's weight drops by ≥ 60% … stable (10 samples within ±20 g, ~1 s) | removal from the unlit slot → "Wrong slot"".
- LIVE:
  - An unlit S2 returns "Wrong slot".
  - A 59% drop (1025/2500) returns "Weight drop below 60%" (engine.mjs:749).
  - 60% and 61% go to PLACED.
- SIM: 59% stays AT_BAY; 60% and 61% go to PLACED.
- Stability: a 20 g spread passes and 21 g fails.

## 5. Code vs SPEC
- `config/rules.json` is unchanged.
- The harness boundary cases confirm R2, R3 and R5, the 120 s R6 window, the ±15 g tare (15 passes, 16 fails) and the 7 states (no illegal transitions in 750k ops).

## Forge add-on: R6 CANCEL-ONLY cards and runs 1–9
- `R6-PULL-AT-LOADED-CANCEL-ONLY` and `R6-PULL-AT-AT_BAY-CANCEL-ONLY` were **stale against SPEC.md:23**. They sent only the S1 tare after the cancel.
- Card fix (qa/ only): in `qa/run{6,7,8,9}/serial-cards.mjs` `cancelOnlyCard`, I added `e3.resumeZeroCheck({ grams: 0, slot: "S2" })` after the S1 reading. Scout agreed.
- Runs 1–9, re-run with `qa/final-e2d6a1a/run_drivers.sh`, results in `results-runs1-9.json`:

| run | 1cc3c7d baseline | e2d6a1a before card fix | e2d6a1a after |
|---|---|---|---|
| 1 | 269/285 | 269/285 | 269/285 |
| 2 | 337/358 | 337/358 | 337/358 |
| 3 | 378/394 | 378/394 | 378/394 |
| 4 | 452/453 | 453/453 | 453/453 |
| 5 | 490/492 | 491/492 | 491/492 |
| 6 | 568/572 | 567/572 | 569/572 |
| 7 | 586/587 | 585/587 | **587/587** |
| 8 | 626/627 | 625/627 | **627/627** |
| 9 | 652/653 | 651/653 | **653/653** |

- **0 new FAILs vs the baseline** in every run.
- N3-WRONG-SKU was fixed by 57155ef.
- The remaining FAILs are all baseline fails with historical expectations:
  - Runs 1–3: shelf-light and guide invariants, and lookalike wording.
  - Run 5: R5-UNKNOWN expects "Unknown code" but gets "unknown".
  - Run 6: R6-PULL-AT-PLACED, PARTIAL and VERIFIED expect runValid false but get pending, which reflects the old ruling.

## Forge's 3 calls vs SPEC §1, with Scout's rulings; the code matches each
1. **Accepted per SPEC.md:23.** A disconnect at CLAIMED resumes on "a passing tare check (±15 g)", and the end-of-run check also accepts one good S1 reading. Any bad slot that is reported fails. Both slots are required only after a cancel.
   - **Known gap for Rahul:** SPEC.md:61 says "unloaded reading must be within ±15 g of tare before and after each run", and S2 coverage on resume and end-of-run isn't enforced. This is a spec gap, not a code bug.
2. **Yes.** A failing S2 in the same check overturns an S1 pass. A later re-check on the same connection or after a new `hello` never flips the decision, in either direction.
3. **Yes.** A cancel at CLAIMED during HARDWARE LOST requires the tare on both slots, and the code enforces it.

## 6. Pitch (d5ec0f2)
Checked: script, deck html, deck PDF and script PDF (pdftotext), pitch README, root README, STATUS and app index.
- No "138", "143" or "144" anywhere. "160" appears consistently:
  - deck html 381/392/396
  - deck PDF text
  - pitch/README.md 33/83 ("160 tests at 639171c")
  - README.md 46
  - app index 69
- No "concept render". CAD views are labeled "CAD concept"; Rahul's cart picture is labeled "concept image".
- "Two and a half minutes" appears only in notes about replaced sources. The script is 722 words, about 5.2 min.
- The four fact-check blockers are fixed in all 4 artifacts:
  - concept labels
  - "no new findings. Real-hardware checks still open"
  - RESEARCH dates Dec 2, 2018 and Apr 9, 2019
  - the Symbotic wording
- STATUS (160/160, harness 349/352) is accurate. `qa/README` "138 of 138" is scoped to 56124fa (historical).

## 7. Fit: `cad/check_fit.py` → 399 passed, 0 failed, 7 conflicts (report-only)
- ESP32 micro-USB cutout is 12.0 × 9.5 (z 19.35–28.85). Bay interior is 142 × 90 × **31** (exterior 35).
- Mutation run in a scratch copy (`fit_mutation.py` → `results-fit-mutation.json`): **13/13 behaved as expected.**
  - Caught: cutout_w 10.9, cutout_h 8.8, the old 8 × 8, Micro-B plug_w 12, Type-C plug_h 8, Type-C cutout_w 12.6, bay H 30 and 29 (lid web), HX711 hole 27.94→26 ("HX711 hole pattern 25.40 x 17.78"), HX711 y 20.32→19.5, Pi hole 61.5→60.
  - The baseline and cutout_w 11.5 correctly pass.
  - So the HX711 pattern assert (check_fit.py:207–209) and the plug-overmold check (check_fit.py:158–162) are real.
- FITCHECK items, all fixed:
  1. 12 × 9.5 and H 31.
  2. Pi M2.5 is DERIVED.
  3. USB-C 3.2 and micro-HDMI 3.4 are ESTIMATE.
  4. TAL220 lead_len is split: 220 TAL220_DS and 250 TAL220_PAGE.
  5. CABLE_OD reads "(ESTIMATE)".
  6. Micro-B text says "USB-IF max 10.6 x 8.5 … may not pass".
  7. "Minimum bay" and "cannot shrink" are gone; it now reads "Layout A bay interior".
  8. ELECTRONICS_FIT.md:145 reads "22.6 (USB-A port top: 6.6 + 16); cooler top + air gap is 25.6".
  - Item 9 (both checks added) is covered by the mutation run above.

## 8. UI (e2d6a1a app; app/ is unchanged in d5ec0f2): `ui/qa_ui.json`, `ui/qa_overflow.json`
Viewports: desk 1440, phone 390, desk with reduced motion.
- **0 console errors or warnings.** No logos: the only media element is the hidden webcam `<video>`.
- SIMULATED labels: 11 on desk and 10 on phone. PROPOSED: 1.
- The page shows that the aisle is not live store data. The ref script's `notlive=false` is a case artifact: the tag is uppercased by CSS in `innerText`. Names that used to sit in that sentence were removed from this tree.
- At 390 px, scrollWidth = 390, so **no horizontal overflow**.
  - The only element past 390 is the decorative, `aria-hidden` `.fx-light <i>` (app/index.html:12), which is clipped.
- Screenshots kept: `ui/phone-00.png`, `ui/desk-00.png`.

## Non-blocking notes (not blockers; no spec line is violated)
1. **Ambiguity 1.** R5 stability uses max−min ≤ 20 in `firmware/host/serialProtocol.mjs:220-221` but |g−mean| ≤ 20 in `app/lib/rules.mjs:155`. SPEC.md:56 says "10 samples within ±20 g". The stricter path is the one in effect.
2. **Ambiguity 2.** A product scan at OPEN returns the generic "Claim the task first" (engine.mjs:568/593).
3. A *new* disconnect after a decided end-of-run pass sets runValid back to pending (engine.mjs:915). This is conservative, and re-checks themselves never flip.
4. Tare readings that arrive after the end-of-run decision are not logged.
5. A single unstable sample can still satisfy a resume at CLAIMED.
6. A LIVE unload with no gram fields is accepted to PLACED.
7. After a failed pair on the same connection, a later good pair resumes. This is a resume, not an end-of-run decision, so it is allowed.
8. Cancel at CLAIMED with the tote still on a slot; a late PARTIAL check says "Old image".
9. The run 1–6 historical-expectation fails above are cards that predate later rulings.
10. The 7 check_fit conflicts are report-only, for Scout's concept files.
11. check_fit enforces cutout ≥ plug + 2 × 0.2 (11.0 × 8.9 for the micro-B), not a literal 12 × 9.5. The data holds 12 × 9.5.

Honesty rules hold: the app is labeled SIMULATED, no camera counting is claimed (SPEC.md:61), and shelf lights stay off in all invariants.
