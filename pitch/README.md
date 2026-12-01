# StockTrace pitch: what the presentation must contain

**Owner:** Signal (SEO & AEO Desk). **Updated:** Tue Nov 24, 2026 (America/Chicago).
**Event:** Brain Corp IGNITE, Fri Dec 4, 2026. Scored trials Nov 27, rehearsal Nov 28, freeze Nov 29. **Talk: 5 minutes. Budget: $0.**

- Words to say: [`PITCH_SCRIPT.md`](PITCH_SCRIPT.md) (spec of record for the talk).
- Facts, competitors, judge Q&A, BrainOS fit: [`RESEARCH.md`](RESEARCH.md).
- Props and room setup: [`../PROPS_CHECKLIST.md`](../PROPS_CHECKLIST.md). Printable PDFs: [`print/`](print/).
- QA evidence behind every number: [`../qa/README.md`](../qa/README.md).

## 1. Honesty rules (read before rehearsal)

1. Every claim carries a tag, said out loud or on screen: **[LIVE]** works in the demo you are running; **[SIMULATED]** is sim hardware, a mock, or seeded aisle data; **[PROPOSED]** is future work.
2. Every rig view drawn from our CAD files is a **CAD concept**; Rahul's Nov 18 cart picture is a **concept image**. Sizes are placeholders. Never call it a photo or a built product.
3. **No logos** on any slide or screen. Walmart and Brain Corp appear only as plain text, and only to cite public sources.
4. **No partnership, endorsement, or contact** with Walmart or Brain Corp. **No BrainOS API** claim. Section 5 of `RESEARCH.md` is PROPOSED only.
5. **$0 budget.** We ask for feedback, not funding.
6. QR decides identity. Weight never tells items apart; it only confirms a lift (R5: >=60% stable drop on the lit slot).
7. Shelf lights stay off and are never evidence. The bay QR plus the fresh shelf check is the proof.
8. Vendor numbers (Simbe, Badger, Brain Corp fleet size) are said as "they report", never as fact we checked.
9. LocateAnything, if shown at all: recorded, "research evaluation, not part of the product". No "Tesla Vision".

## 2. Slide by slide

The script has **7 slides** (not 5). At 140 words per minute the spoken blocks are about 66 / 54 / 52 / 44 / 38 / 27 / 27 seconds, roughly 5:09 in total, so there is no spare time; rehearse to the script, not ad lib.

| # | Slide (from script) | Must be on screen | Tag(s) | Evidence to have ready |
| --- | --- | --- | --- | --- |
| 1 | The problem: when the location is wrong, associates hunt | One line from the script; small source footer (Walmart 2020, CMR 2001, Walmart Global Tech 2021) | none (public numbers) | `RESEARCH.md` §3 |
| 2 | The idea: evidence for one restock handoff | "QR identity + confirmed lift + fresh shelf check" | SIMULATED (aisle data), PROPOSED (robot re-check) | `SPEC.md` §4 |
| 3 | The demo: Milestone 1 | The live app (section 3 below), SIMULATED badge visible unless the cart reads LIVE | SIMULATED / LIVE | `SPEC.md` §6 |
| 4 | When things go wrong | Wrong tote, Wrong SKU, PARTIAL, HARDWARE LOST | SIMULATED (mocked serial) | `qa/run6`–`run9` |
| 5 | What we have tested | "10 of 10 laptop-only runs, 0 false closes"; 160 automated tests (`npm test` at `639171c`); 9 QA runs | SIMULATED hardware | `qa/run3/REPORT.md`, `qa/README.md` |
| 6 | What's next | Live scanner, ESP32 + load cells; robot re-check | PROPOSED | `STATUS.md` |
| 7 | The ask | "Feedback, not a partnership. Budget $0." | — | — |
| B1 | **Backup: How we fit** (show only if asked) | Competitor table, 4 rows max: Brain Corp Inventory Scan, Simbe Tally, Walmart VizPick, StockTrace. Line: "Scanners find the gap; StockTrace proves the fix." | sources in footer | `RESEARCH.md` §4 |
| B2 | **Backup: BrainOS fit — PROPOSED** (show only if asked) | The 4 PROPOSED integration ideas, each with the PROPOSED tag; "No BrainOS API, no partnership" in the title bar | PROPOSED | `RESEARCH.md` §5 |

Backup slides are not part of the 5 minutes. Use them only in Q&A.

## 3. Live demo run-of-show

**Roles** (who fills each role is Rahul's call):

- **Speaker**: says every Spoken block; never touches the laptop.
- **Driver**: runs the Pi/laptop and the scanner; reads the screen state out loud only when the Speaker pauses.
- **Stocker**: moves totes T01/T02 and the two DEMO-CEREAL units; does the lift off S1.

**Before the session (T−15 min)**

1. `npm start` (or `PORT=8080 node scripts/run.mjs`), open `http://localhost:8080` in Chromium. Leave the particle landing at the top (the floating DEMO-CEREAL case, tagged SIMULATED SKU).
2. Day-of reset from `PROPS_CHECKLIST.md`: B3 empty, T01 and T02 at BACKROOM-01, endcap at B3, empty slots within ±15 g.
3. If a real cart is connected: click Connect, pick the ESP32 port, wait for `hello`, and check the badge reads LIVE. Otherwise leave SIMULATED up and say so.
4. Have a backup: Forge's 16 s scroll recording and the screenshots in `screenshots/`, on the same machine, offline. The recording is not in the repo (it was shared as a chat attachment), so copy it onto the demo machine before the session.

**During the talk**

| Clock | Slide | Screen | Speaker | Driver / Stocker |
| --- | --- | --- | --- | --- |
| 0:00 | 1 | Slide 1, or the particle landing hero | Slide 1 Spoken | — |
| 1:06 | 2 | Slide 2; may scroll the landing to the "Weight confirms" cards (SIMULATED tags visible) | Slide 2 Spoken | Driver scrolls slowly |
| 2:00 | 3 | Click "Open the demo" → Picker (A2 STALE, B3 current) → Stocker view | Slide 3 Spoken, pausing at each result | Driver: Claim, scan T02 ("Wrong tote"), scan T01 + DEMO-CEREAL (LOADED on S1), scan A2 ("Wrong bay"), scan B3 (AT_BAY, S1 LED). Stocker: lift T01 (PLACED), place 2 units; Driver: shelf check, B3 QR + SKU QR, confirm count 2 → VERIFIED |
| 2:52 | 4 | Stay in the app, or the slide's four messages | Slide 4 Spoken | Driver may show "Wrong SKU" with DEMO-LOOKALIKE only if time allows |
| 3:36 | 5 | Slide 5; optionally scroll to "BUILT TO BE CHECKED." with the rig (CAD concept tag visible) | Slide 5 Spoken | — |
| 4:15 | 6 | Slide 6 | Slide 6 Spoken | — |
| 4:42 | 7 | Slide 7 | Slide 7 Spoken | — |
| ~5:09 | end | Leave the VERIFIED event log on screen | "Thank you" | — |

**The demo is the risk.** Slide 3's spoken block is ~52 s, but the physical steps take longer. Rehearse until Driver and Stocker finish inside the Speaker's words; if a scan misses twice, the Speaker says "we'll show the recorded run" and the Driver switches to the recording. Never fake a step.

## 4. Likely judge questions

Short honest answers with sources are in [`RESEARCH.md` §6](RESEARCH.md#6-questions-judges-are-likely-to-ask-with-honest-answers). The three most likely:

1. **"Brain Corp's towers already find misplaced product. Why you?"** They find it on the robot's pass; we prove the fix at the moment of restock. We complement them.
2. **"Walmart has VizPick."** It finds the box in the backroom (avg 42 s, Walmart Global Tech 2021). We pick up from there to a verified shelf.
3. **"Walmart dropped shelf robots in 2020."** True, as reported by WSJ via TechCrunch (Bossa Nova, ~500 stores). We add no robot; we use the associate who is already restocking.

## 5. Repo facts checked for this file (Nov 24, 2026)

| Fact | Value | Checked against |
| --- | --- | --- |
| Automated tests | 160 pass of 160 | npm test at `639171c` (160 of 160 pass), Nov 24 |
| QA runs | 9 (`qa/run1` … `qa/run9`) | folder listing, `qa/README.md` |
| Cart slots | 2 (S1, S2) | `SPEC.md` §1 |
| Bays | 6 (A1–A3, B1–B3); demo uses A2 and B3 | `SPEC.md` §1, `config/rules.json` |
| Task states | 7 (OPEN, CLAIMED, LOADED, AT_BAY, PLACED, PARTIAL, VERIFIED) | `app/ui.js` `STATES` |
| R5 drop | >=60%, stable (10 samples within ±20 g) | `config/rules.json`, `SPEC.md` §4 |
| Milestone | 10 of 10 runs, 3 wrong-tote, 0 false closes, 394/394 checks | `qa/run3/REPORT.md` |

## 6. Suggested script edits

These are suggestions for Rahul. Items 1, 2 and 4 were applied to `PITCH_SCRIPT.md` and the deck on Nov 24; the rest are unchanged.

1. **(Applied Nov 24.) Slide 1, Fast Company "about two and a half minutes".** On Nov 24 our fetch of the Fast Company page was blocked, so that number is not re-confirmed. The same-day primary source, [Walmart Global Tech (Jun 3, 2021)](https://tech.walmart.com/content/walmart-global-tech/en_us/blog/post/our-new-augmented-reality-feature-for-associates.html), says "what previously took associates several minutes ... now takes an average of 42 seconds." Suggested line: "In June 2021, Walmart said finding the right back-room box used to take several minutes, and about forty-two seconds with its AR app." Keep Fast Company only if someone re-opens it and sees the 2.5-minute figure.
2. **(Applied Nov 24.) Slide 1, the 20% figure.** The source says it was in Walmart's **test stores**, "in some of the categories that tend to be our hardest to pick." Add "in test stores": "...a twenty percent gain in first-try finds in some hard-to-pick categories, in test stores."
3. **Slide 2 or 7, one positioning line (optional, keep the word count).** "Shelf-scanning robots find the gap. StockTrace proves the fix." Supported by Sam's Club's Inventory Scan description ([Oct 2022](https://corporate.walmart.com/about/samsclub/news/2022/10/20/sams-club-finalizes-national-deployment-of-inventory-scan-brain-corp-becomes-the-worlds-largest-supplier-of-robotic-inventory-scanners)). If added, cut the same number of words elsewhere; the talk is already ~5:09.
4. **(Applied Nov 24.) Rig label.** CAD views are labeled "CAD concept" everywhere, matching the app and `SPEC.md` §7; Rahul's own cart picture stays "concept image".
5. **Slide count.** The team has been calling it a 5-slide pitch, but the script has 7. Either keep 7 (fits ~5:09) or merge 6 into 7; don't add slides.

Nothing found in research contradicts the script's honesty rules, the 16% CMR figure (re-checked in the HBS-hosted PDF), the Walmart Oct 2020 source, or the "no public number for endcap-move time" statement.
