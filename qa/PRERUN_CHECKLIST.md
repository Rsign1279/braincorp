# StockTrace pre-run checklist (scored physical trials)

**Author:** Sentinel (QA) · **Date:** Wed Nov 18, 2026 (America/Chicago)
**Sources:** `qa/TEST_PLAN.md` §10 to §12, `PROPS_CHECKLIST.md`, SPEC.md §1 and §6. This page adds no new rules. If it disagrees with those files, they win.

Do every box before starting the clock. One unticked box for the mode you are running = do not start the run. Record the result on `qa/trial_sheet.csv` (`props_checklist_ok`, `props_reset`).

## A. Once per session (before run 1)

- [ ] Commit under test written down: `git rev-parse --short HEAD` = ________
- [ ] Mode chosen: laptop-only / QR / QR + cradle (circle one)
- [ ] `npm test` passes on this commit (all tests green)
- [ ] App starts from a clean seed with `npm start` and opens at http://localhost:8080
- [ ] Offline on localhost. No venue Wi-Fi. The ESP32 talks over USB serial, not Wi-Fi
- [ ] Pass bar: 10 consecutive runs, 3 with the wrong-tote step, zero false closes, observer match every run (5 only if Rahul picks 5)
- [ ] Roles named: picker ________ stocker ________ observer ________ timer ________
- [ ] Observer cannot see either app screen from their spot
- [ ] Honesty labels visible where shown: simulated data, proposed robot re-check, powered cart = CAD concept only, recorded video or shelf fallback = recorded, not a live detector

### Labels and aisle
- [ ] `labels/stocktrace_labels.pdf` printed at 100% scale
- [ ] Bay labels A1 to B3 taped flat on the front edge under each slot
- [ ] T01 and T02 labels on the short side of each tote, facing the scanner
- [ ] DEMO-CEREAL and DEMO-LOOKALIKE labels on every visible unit
- [ ] Every label decodes from about 30 cm with the actual scanner or webcam
- [ ] Moveable endcap carries B3. The A2 label stays put after the move
- [ ] BACKROOM-01 staging spot marked
- [ ] 2 units of DEMO-CEREAL ready for B3

### Wrong-tote kit
- [ ] T01 holds DEMO-CEREAL, T02 holds DEMO-LOOKALIKE
- [ ] Both totes weighed: T01 ______ g, T02 ______ g, difference within about 100 g
- [ ] One plain item with no `ST:` code for the foreign-code card

### QR mode and up (Pi 5 + Chromium)
- [ ] USB QR scanner plugged into the Pi and set to send Enter after each code (required on the Pi, SPEC `40a23af`)
- [ ] Scanner tested on the page background, not inside a text box
- [ ] If the webcam is the backup: camera already allowed in Chromium

### QR + cradle mode only
- [ ] `groups` on the Pi shows `dialout`. If not: `sudo usermod -aG dialout $USER`, then log out and in
- [ ] Snap Chromium only: `sudo snap connect chromium:raw-usb`
- [ ] ESP32 port shows up (usually `/dev/ttyUSB0`). Data cable plus a spare, not a power-only cable
- [ ] Clicked Connect and picked the ESP32 port. The app does NOT say SIMULATED
- [ ] Both load cells calibrated at the venue, not only on the bench
- [ ] Strain relief on the load-cell wires
- [ ] Slots S1 and S2 labeled, each with its own LED

## B. Before every run (reset)

- [ ] Software seed reset (`npm start` from a clean seed)
- [ ] B3 empty (0 units)
- [ ] T01 and T02 back at BACKROOM-01
- [ ] Endcap in its B3 position
- [ ] All 6 shelf lights A1 to B3 off
- [ ] Hardware only: empty scale within ±15 g of tare. Reading ______ g. Outside ±15 g = run invalid
- [ ] Observer has a fresh row on `qa/OBSERVER_RECORD.md`
- [ ] Timer ready: stocker clock starts at Claim, picker clock starts when the task shows on the picker screen
- [ ] No coaching once the run starts

## C. Right after every run

- [ ] Final screen photographed or screenshotted, honesty labels included
- [ ] Observer filled their row BEFORE looking at the app
- [ ] Hardware only: empty scale after the run within ±15 g. Reading ______ g
- [ ] Event log exported to CSV if the export exists, else the sheet filled by hand
- [ ] Any shelf light on, or any `led` command for A1 to B3 in the logs = FAIL
- [ ] Defects logged against the card id
