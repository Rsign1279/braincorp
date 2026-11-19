# StockTrace: Store setup and props checklist (role 4, Signal)

Matches SPEC.md v0.1 section 2 (QR IDs) and section 6 (milestone 1). Budget is $0: use what the team has or can borrow. Nothing gets bought without Rahul's yes.

## Print
- [ ] `labels/stocktrace_labels.pdf`, 2 letter pages, printed at 100% scale (no "fit to page").
- [ ] Bay labels A1, A2, A3, B1, B2, B3. Tape each one flat on the front shelf edge, directly under its slot.
- [ ] Tote labels T01 and T02. Put one on the short side of each tote, facing the scanner.
- [ ] SKU labels DEMO-CEREAL (right) and DEMO-LOOKALIKE (wrong). Put one on each demo case. Print extra copies so each visible unit has one, because R7 needs the item QR readable in the shelf check.
- [ ] Location signs BACKROOM-01 and ENDCAP-01. These are for information only and never confirm a bay.
- [ ] Test each label with the actual scanner or webcam before taping it. It has to decode from about 30 cm away.

## Mock aisle
- [ ] 2 shelf units or tables. Bay row A: A1 to A3. Bay row B: B1 to B3.
- [ ] A moveable endcap that carries bay label B3, for the A2 to B3 move.
- [ ] A backroom staging spot: a table or the floor, marked with the BACKROOM-01 sign.
- [ ] Shelf B3 starts empty (0 units). Have 2 units ready so it can be filled to the target.

## Wrong-tote kit (SPEC R2, R3, R5)
- [ ] Tote T01 holds DEMO-CEREAL.
- [ ] Tote T02 holds DEMO-LOOKALIKE. Both totes look alike and weigh about the same, within about 100 g. Record both weights.
- [ ] The DEMO-LOOKALIKE packaging looks similar to DEMO-CEREAL, so only the QR code tells them apart.
- [ ] An extra plain item with no `ST:` code, to show "Not a StockTrace code".

## Failure-case props (Sentinel's cards)
- [ ] Partial fill: only 1 unit on the shelf. The task has to stay partial.
- [ ] Unreadable: one unit with its QR label covered or turned away.
- [ ] Old photo: a printed or saved shelf photo older than 30 minutes, labeled "recorded".
- [ ] Wrong bay: the A2 label stays where it is after the endcap moves.

## Cart (confirm with Scout and Pulse)
- Note: the CAD concept rig (`b95b0f7`) is a table with legs; table or cart is waiting on Rahul, so items below say "cart" until then. Sizes are placeholders until the real tote and deck heights are measured.
- [ ] Stick the printed T01 and T02 labels on the side of each tote, facing the audience, as in the concept image (the CAD totes have no marking).
- [ ] Cradle slots S1 and S2 labeled on the cart, each with its own LED (required).
- [ ] Shelf lights A1 to B3, one LED per bay, mounted next to its bay QR label. These are a guide only: the bay QR scan and the fresh shelf check are the proof, never a lit shelf. Add them only if the parts are in hand by Nov 22.
- [ ] Laptop and a USB webcam on a stand.
- [ ] Demo computer: Raspberry Pi 5 running Linux with Chromium (confirmed by Rahul via Alfred, Nov 17).
- [ ] USB QR scanner: required on the Pi (SPEC `40a23af`), because Chromium on Linux has no built-in QR detection. Webcam scanning works only if Rahul approves adding jsQR (pending). Alfred is checking whether Rahul has a scanner.
- [ ] Chromium on the Pi opens the localhost page (Web Serial does not work in Firefox or Safari; SPEC `a6d9db9`). Before each run, click Connect and pick the ESP32's port (usually `/dev/ttyUSB0`). If no port is connected, the app stays on simulated hardware and labels it SIMULATED.
- [ ] Short USB data cable from the ESP32 to the laptop, plus a spare. Some cables carry power only.
- [ ] CP210x driver: built into Linux, nothing to install. Plug in the DevKitC and check the port shows up before the venue. Run `groups` on the Pi and look for `dialout` (the port is `root:dialout`). If it's missing, run `sudo usermod -aG dialout $USER`, then log out and back in. If the Pi runs Ubuntu with snap Chromium, also run `sudo snap connect chromium:raw-usb`.
- [ ] USB QR scanner set to send Enter after each code. While scanning, click on the page background, not a text box, or the scan types into the box instead.
- [ ] Webcam scanning (backup): allow camera access in Chromium ahead of time, so the permission prompt doesn't come up mid-demo.
- [ ] The ESP32 powered from the laptop's USB cable, with strain relief on the load-cell wires.

## Day-of reset (before every run)
- [ ] B3 empty, T01 and T02 back at BACKROOM-01, endcap moved to its B3 position, and the empty scale reads within 15 g of zero.
