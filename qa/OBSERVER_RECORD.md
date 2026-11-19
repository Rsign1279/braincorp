# StockTrace observer shelf record

**Author:** Sentinel (QA) · **Date:** Wed Nov 18, 2026 (America/Chicago)
**Source:** `qa/TEST_PLAN.md` §10 Recording and §11 (observer match every scored run).

## Rules for the observer
1. Stand where you cannot see the picker or stocker screen.
2. At the end of each run, go to the target bay (B3 for ST-M1) and write what is physically there: which SKU and how many units you can see.
3. Write it BEFORE anyone tells you or shows you what the app says. Do not change it afterward.
4. Read the SKU from the printed label text on the unit, not from the box colour. The lookalike is meant to look the same.
5. Also check A2 (the old bay). It should hold no new units.
6. Note whether any shelf light A1 to B3 was on at any point. Any light on = tell the scorer.

The scorer fills the last three columns after the observer hands the sheet over. Copy every row into `qa/trial_sheet.csv` (`observer`, `observer_sku`, `observer_qty`, `observer_match`).

## Session
Date ________ Commit ________ Mode: laptop-only / QR / QR + cradle Observer ________

## Observer columns (fill before seeing the app)

| Run | Card id | End time (CT) | Bay checked | SKU on bay (label text) | Units visible | Any unit unreadable or label hidden? | New units at A2? | Any shelf light on? | Observer initials |
|---|---|---|---|---|---|---|---|---|---|
| 1 | | | B3 | | | Y / N | Y / N | Y / N | |
| 2 | | | B3 | | | Y / N | Y / N | Y / N | |
| 3 | | | B3 | | | Y / N | Y / N | Y / N | |
| 4 | | | B3 | | | Y / N | Y / N | Y / N | |
| 5 | | | B3 | | | Y / N | Y / N | Y / N | |
| 6 | | | B3 | | | Y / N | Y / N | Y / N | |
| 7 | | | B3 | | | Y / N | Y / N | Y / N | |
| 8 | | | B3 | | | Y / N | Y / N | Y / N | |
| 9 | | | B3 | | | Y / N | Y / N | Y / N | |
| 10 | | | B3 | | | Y / N | Y / N | Y / N | |

## Scorer columns (fill after the observer hands over)

| Run | App final state | App SKU and visibleQty | Match? (SKU and count both agree) |
|---|---|---|---|
| 1 | | | Y / N |
| 2 | | | Y / N |
| 3 | | | Y / N |
| 4 | | | Y / N |
| 5 | | | Y / N |
| 6 | | | Y / N |
| 7 | | | Y / N |
| 8 | | | Y / N |
| 9 | | | Y / N |
| 10 | | | Y / N |

## How to score a match
- ST-M1 expects DEMO-CEREAL, 2 units at B3, state VERIFIED. The observer must also see DEMO-CEREAL and 2.
- Partial-fill card expects 1 unit and the task stays partial. The observer must see 1.
- Any mismatch between the observer and the app = the run FAILS (ST-M1 fail rule), even if the app looks right.
- A run where the app says VERIFIED but the observer saw the wrong SKU, the wrong count, or units at A2 is a **false close**. Tick `false_close` on the trial sheet.
