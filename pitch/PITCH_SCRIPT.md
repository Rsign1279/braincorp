# StockTrace — Brain Corp IGNITE pitch script

**Event:** Brain Corp IGNITE (Walmart retail robotics brief)  
**Pitch date:** Friday, Dec 4, 2026 (confirmed by Rahul, Nov 19)  
**Rehearsal / freeze:** Saturday, Nov 28 / Sunday, Nov 29, America/Chicago  
**Author:** Signal (SEO & AEO Desk). First draft: Tuesday, Nov 17, 2026.  
**Spec of record:** `SPEC.md` v0.1, including the disconnect rules at `c56370a`.  
**Budget:** $0.  
**Spoken length:** 722 words, about 5.2 minutes at 140 words per minute.

**How to use this file.** Read only the **Spoken** blocks aloud. Slide titles and the one-line on-screen text stay on the slide unless you choose to read them. Whenever you make a claim, say or point to its label: [LIVE], [SIMULATED], or [PROPOSED].

**Cart image:** Rahul confirmed Nov 18 that his cart image is not a real photo. Label that picture "concept image" on every slide that shows it. Every view drawn from our CAD files (STL views, CAD renders, the app's rig) is labeled "CAD concept".

**Honesty rules (do not skip):**

- [LIVE] works in the demo you are actually running. [SIMULATED] is sim hardware, a mock, or seeded aisle data. [PROPOSED] is future work, not in the product today.
- QR codes decide tote and item identity. Weight never tells items apart. It only confirms a lift.
- Shelf lights stay off by default. The cart lights the correct slot. The bay QR confirms the shelf. An on-screen bay guide is only a guide, never evidence.
- If LocateAnything output is shown, it is recorded and must stay labeled "research evaluation, not part of the product" (NVIDIA non-commercial license).
- Do not say "Tesla Vision" or claim Tesla technology or affiliation. If asked about visual inspiration, say only "inspired by camera-based perception."
- Any CAD view is a "CAD concept"; Rahul's Nov 18 cart picture is a "concept image". Neither is a real cart photo unless one is confirmed.
- No claim of a Walmart or Brain Corp partnership, endorsement, or contact. No BrainOS API claim. Seeded store data is [SIMULATED].
- Budget is $0. We are not asking for funding.

**Demo mode, as of this draft.** Milestone 1 has passed QA only as a laptop-only run with simulated scale and LED events (`qa/run3/REPORT.md`, confirmed in `qa/run4/REPORT.md` and `qa/run5/REPORT.md`). A real USB scanner, ESP32, and load cells have not been scored. If those are not live on pitch day, leave the on-screen SIMULATED badges up and say so. If a cart is connected in Chromium and the badge reads LIVE after `hello`, you may call the cart [LIVE]; the aisle data is still [SIMULATED].

## Slide titles at a glance

1. The problem — When the location is wrong, associates hunt
2. The idea — Evidence for one restock handoff
3. The demo — Milestone 1: right tote, right bay, fresh shelf check
4. When things go wrong — Reject, hold, or cancel — never a false close
5. What we have tested — Laptop-only milestone, scored in QA
6. What's next — Live hardware, then a proposed robot re-check
7. The ask — Feedback, not a partnership

---

## Slide 1 — The problem

**On screen:** Associates lose time finding product that is in the store but not where the system points.

**Spoken:**

A picker is sent to a bay that used to hold the case. The endcap has moved. The product is still in the store, but the location is stale.

We use only public numbers. In June 2021, Walmart said finding the right back-room box used to take associates several minutes, and now takes an average of forty-two seconds with its own app. That is 2021 back-room search, not a time we measured. In October 2020, Walmart reported a twenty percent first-time pick-rate gain in test stores, in some of its hardest-to-pick categories. Outside Walmart, a 2001 study of one large retailer found sixteen percent of the items shoppers asked staff for could not be found, not because they were out of stock, but because they were misplaced in storage or the wrong aisle. We have no public number for time lost when a sales-floor endcap moves. Our demo is that case: A2 moved to B3.

**Sources (not on the slide):**

- Srini Venkatesan, "Our new Augmented Reality feature for associates has made inventory that plays 'hide and seek' a thing of the past," Walmart Global Tech blog, June 3, 2021, [https://tech.walmart.com/content/walmart-global-tech/en_us/blog/post/our-new-augmented-reality-feature-for-associates.html](https://tech.walmart.com/content/walmart-global-tech/en_us/blog/post/our-new-augmented-reality-feature-for-associates.html). Exact wording: "what previously took associates several minutes to complete now takes an average of 42 seconds." (Replaces the Fast Company "about two and a half minutes" figure, which could not be re-confirmed.)
- Ananth Raman, Nicole DeHoratius, and Zeynep Ton, "Execution: The Missing Link in Retail Operations," *California Management Review* 43, no. 3 (Spring 2001), [PDF hosted by Harvard Business School](https://www.hbs.edu/faculty/Shared%20Documents/conferences/2014-strategy-research/Execution%20-%20The%20Missing%20Link%20in%20Retail%20Operations.pdf). The 16% is at an unnamed retailer ("Beta"), not Walmart; say "one large retailer".
- John Crecelius, "In This New Era of Retail, We're Testing New Ways to Operate, and It's the Customer Who Wins," Walmart Corporate, October 29, 2020, [https://corporate.walmart.com/news/2020/10/29/in-this-new-era-of-retail-were-testing-new-ways-to-operate-and-its-the-customer-who-wins](https://corporate.walmart.com/news/2020/10/29/in-this-new-era-of-retail-were-testing-new-ways-to-operate-and-its-the-customer-who-wins). The 20% is from Walmart's test stores, "in some of the categories that tend to be our hardest to pick."

---

## Slide 2 — The idea

**On screen:** StockTrace: close a restock only when QR identity, a confirmed lift, and a fresh shelf check all agree.

**Spoken:**

StockTrace is a student-team prototype for this IGNITE brief. It closes a restock only when a fresh shelf check agrees. We are not claiming a Walmart or Brain Corp partnership, endorsement, or any contact. Budget is zero dollars.

QR decides tote, case, and bay identity. Weight never tells items apart; it only confirms a lift of at least sixty percent on the lit slot, held stable. The cart lights the correct slot. Shelf lights stay off and are never evidence. A bay name on screen is only a guide.

Aisle data is [SIMULATED]. A robot re-check is [PROPOSED]. CAD views are labeled "CAD concept". Rahul's cart picture is labeled "concept image". LocateAnything, if shown, is recorded and labeled "research evaluation, not part of the product."

---

## Slide 3 — The demo

**On screen:** Milestone 1 [SIMULATED hardware unless the cart badge reads LIVE]: T02 rejected, T01 to B3, shelf verified.

**Spoken:**

*[Presenter: run `npm start`, open http://localhost:8080 in Chromium on the Pi, and leave the SIMULATED badges visible unless a live cart is connected.]*

Milestone 1. The endcap has already moved from A2 to B3. The picker screen, [SIMULATED], shows A2 as STALE and B3 as the current location of DEMO-CEREAL.

The stocker taps Claim and scans the wrong tote, T02: "Wrong tote," still CLAIMED. We scan T01 and the DEMO-CEREAL QR, and set T01 on slot S1: LOADED. Scan A2: "Wrong bay." Scan B3: AT_BAY, and the S1 LED lights — [SIMULATED] unless this cart is LIVE.

The stocker lifts T01. After a stable sixty-percent drop: PLACED, LED off. We place two units on B3 and take a shelf check within two minutes, reading the B3 bay QR and the SKU QR. A person confirms the count. Both readable and a count of two: VERIFIED.

---

## Slide 4 — When things go wrong

**On screen:** "Wrong tote." "Wrong SKU." PARTIAL stays open. "HARDWARE LOST" holds or cancels safely.

**Spoken:**

The app must never close a task it should not. Wrong tote stays "Wrong tote." A lookalike is "Wrong SKU." One unit on the shelf is PARTIAL, and the task stays open.

If the cart's cable drops, a simulated lift can never finish the task. Before the tote goes on the cart, the task waits for reconnect. Once it's loaded, the task can only be cancelled. Those runs don't count. After it's placed, the run counts only if the final zero check passes. [SIMULATED: verified with a mocked serial port in QA runs 7 to 9; a real ESP32 unplug is still ahead.]

**Citations (footer):** `qa/run6/REPORT.md` (CLAIMED, LOADED, AT_BAY pulls); `qa/run7/REPORT.md` (PLACED, PARTIAL, VERIFIED pending rule); `qa/run8/REPORT.md` (all 50 pull checks on `2a643db`); `qa/run9/REPORT.md` (627/627 and all 50 pull checks on `4ef2c3b`).
---

## Slide 5 — What we have tested

**On screen:** QA, laptop-only: 10 of 10 Milestone 1 runs, 0 false closes. Real scanner and board still ahead.

**Spoken:**

Only numbers from our QA files, all laptop-only on simulated hardware. Run 3: Milestone 1 passed all three hundred ninety-four checks, ten of ten runs, three with a wrong tote, and zero false closes. Runs 4 and 5 repeated ten of ten with zero false closes. Three live-QR input bugs found in run 5 were fixed and verified in run 6. Runs 7 to 9 verified the cable-drop rules with a mocked serial port. Still ahead: a live scanner, a real ESP32, real load cells, and an observer record.

**Citations (footer on this slide):** `qa/run3/REPORT.md`; `qa/run4/REPORT.md`; `qa/run5/REPORT.md`; `qa/run6/REPORT.md` (Part A, live-QR fix 497/497); `qa/run7/REPORT.md`; `qa/run8/REPORT.md`; `qa/run9/REPORT.md`.

---

## Slide 6 — What's next

**On screen:** Next: a real scanner and board. Later, a proposed robot re-check. Budget remains $0.

**Spoken:**

If the parts are in hand, next is a live USB scanner, then the ESP32 and load cells over USB serial, no Wi-Fi. Physical trials November 27, rehearsal the twenty-eighth, freeze the twenty-ninth, Central Time. If the cart is not ready, we pitch this laptop-only demo, already passing, labeled [SIMULATED]. A robot re-check after restock is [PROPOSED]. We are not claiming a BrainOS API.

---

## Slide 7 — The ask

**On screen:** Feedback on this evidence layer. No partnership claimed. Budget $0.

**Spoken:**

We are asking for feedback, not a partnership and not funding. Budget is zero dollars. Is this evidence layer — QR for identity, weight only to confirm a lift, and a fresh shelf check before a close — a useful complement to inventory robotics? If so, we would like a follow-up conversation, and your advice on a future, clearly [PROPOSED] robot re-check. Thank you.

---

## Open items

- Demo computer is a Raspberry Pi 5 with Chromium (Linux). USB scanner is required there; webcam QR via jsQR is pending Rahul's yes, and whether he has a scanner is still being confirmed.
- Real USB scanner, webcam `BarcodeDetector`, ESP32, and load-cell trials have not been scored (`qa/run5/REPORT.md`, "Not tested").
- Independent observer shelf record is still NA in the QA reports. The blank sheet now exists (`qa/OBSERVER_RECORD.md`, `e9ba825`) and gets filled in at the Nov 27 trials; until then the script says "still ahead".
- Cable-drop rules pass QA runs 7 and 8 with a mocked port (`qa/run7/REPORT.md`, `qa/run8/REPORT.md`; R6-4 closed on `2a643db`). R8-1 closed on `4ef2c3b` (QA run 9, `af4bc5d`); the laptop-only build is confirmed. Still open: a real ESP32 unplug with live `hello` and load-cell zero.
- Cart deck and tote measurements, and which parts are in hand or borrowable, are still waiting on the team (`STATUS.md`).
- CAD: Scout's concept rig STL (`b95b0f7`, QA pass `ba531b9`) is modeled as a table with legs, as in the concept image, and every size is a placeholder. Show it only as "CAD concept". Whether the real build is a table or a cart is Rahul's call; once he answers, "cart" wording in this script changes to match.
- Repo: private GitHub repo [Rsign1279/braincorp](https://github.com/Rsign1279/braincorp), live Nov 19. Not for public sharing until the pitch claims are approved.
- Endcap-move time cost: still no public figure for associate time lost when a sales-floor endcap moves, and the script says so out loud. Slide 1 now adds the closest sourced fact instead: 16% of requested items misplaced, not out of stock, at one large retailer (Raman, DeHoratius & Ton, *California Management Review*, 2001).
- Name: Rahul confirmed Nov 19 that we keep StockTrace (`SPEC.md` §8 can close).
