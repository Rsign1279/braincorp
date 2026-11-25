# Electronics mechanical fit spec (for the printable miniature rig)

Owner: Pulse (electronics). Consumer: Scout (CAD). Machine-readable twin: `cad/electronics_fit.json`.
Pressure test: `python3 cad/check_fit.py` (stdlib only; exit 0 = layout passes, it also reports conflicts with Scout's current geometry without editing it).

Every number has a source or a tag. **SOURCED** = read off the cited document. **DERIVED** = arithmetic on sourced numbers. **ESTIMATE** = not in any source, or read off a drawing by interpretation, so **measure it before you print**. **DESIGN** = our choice. Units are mm.

Sources:
[PI5-DRAW](https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-mechanical-drawing.pdf) ·
[PI5-BRIEF](https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-product-brief.pdf) ·
[PI4-DRAW](https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-mechanical-drawing.pdf) (heights proxy only) ·
[COOLER](https://datasheets.raspberrypi.com/cooling/raspberry-pi-active-cooler-product-brief.pdf) ·
[DKC-GUIDE](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html) ·
[DKC-DIM](https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf) ·
[WROOM-32E](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32e_esp32-wroom-32ue_datasheet_en.pdf) ·
[HX711-BRD](https://github.com/sparkfun/HX711-Load-Cell-Amplifier/blob/master/hardware/SparkFun_HX711_Load_Cell.brd) (SparkFun's Eagle board, rev v11) ·
[TAL220-DS](https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf) ·
[TAL220-PAGE](https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html) ·
[TAL220B-DS](https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf) ·
[USB-IF Type-C](https://usb.org/sites/default/files/USB_Type-C_Compliance_Document_rev_1_2.pdf) (Fig B-1/B-2, overmold max 12.35 x 6.5) ·
USB-IF Micro-USB Cable and Connector Specification rev 1.01 Fig 4-5 (Micro-B overmold max 10.6 x 8.5) ·
[WIRING](../firmware/WIRING.md) · [SPEC](../SPEC.md)

## 0. The one rule for the miniature

**The electronics, load cells and cables are full size. Scaling the rig does not scale them.** The Pi 5 is 85 x 56, the DevKitC is 54.30 long, each HX711 is 30.5 x 22.9, and the load cell bars are 80 mm (TAL220) or 55 mm (TAL220B). However small the "card" gets, layout A needs:

| | L x W x H |
|---|---|
| **Layout A bay interior** (passes `check_fit.py`) | **142 x 90 x 31** |
| Bay exterior with 2.0 walls, 2.0 floor, 2.0 vented lid | **146 x 94 x 35** |
| Plus keep clear outside the front and right walls (plugs + cable bends) | 40 (ESTIMATE) |

It fits the 220 x 220 x 250 bed in `params.py`. For a miniature, prefer the **TAL220B (55 mm)** cell. A miniature tote must also weigh **more than 50 g empty** (firmware `MIN_LOAD_G`, WIRING); aim for at least 100 g (DESIGN), or the slot reads as empty and the R5 60 % lift-off drop never fires.

## 1. Raspberry Pi 5 + official Active Cooler

Origin: the PCB corner where the USB-C edge meets the short edge opposite the USB/Ethernet ports (bottom-left on PI5-DRAW). +x runs toward the USB/Ethernet edge, +y toward the GPIO edge.

| Item | Value | Source |
|---|---|---|
| PCB | 85 x 56 | PI5-DRAW |
| PCB thickness | 1.6 | ESTIMATE |
| Corner radius | 3.0 | ESTIMATE (stated on PI4-DRAW, not dimensioned on Pi 5) |
| Mounting holes | Ø2.7 (the Pi 5 drawing only gives the hole). **M2.5** is the usual convention for that clearance. Centres (3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5), a 58 x 49 pattern | PI5-DRAW |
| Pad around each hole (max standoff OD) | Ø6 | PI4-DRAW (also labelled 6 on PI5-DRAW) |
| Tallest part above PCB (USB-A stack) | 16.0 | ESTIMATE (PI4-DRAW USB Z=16.0; the Pi 5 drawing gives no heights) |
| Ethernet height | 13.5 | ESTIMATE (PI4-DRAW) |
| Clear space under the board | ≥3 (microSD socket and underside parts) | ESTIMATE |
| Active Cooler footprint | 63.5 x 42.5, height dimension 13.7, 30 x 30 blower | COOLER |
| Cooler top above PCB | 14 budgeted | ESTIMATE (the 13.7 spans pin tip to spring top) |
| Fan header | 4-pin "FAN" connector under the cooler footprint; no cutout needed | COOLER |
| Power | 5V/5A over USB-C with PD | PI5-BRIEF |
| Operating temperature | 0–70 °C | PI5-BRIEF |

Ports (edge, centre position along that edge):

| Port | Edge | Centre | Jack size (W x H) | Overhangs PCB | Cutout (W x H) | Wall |
|---|---|---|---|---|---|---|
| USB-C power | USB-C edge (-y) | x 11.2 | ~9 x 3.2 (height ESTIMATE) | 0 | **13 x 8**, sized for the USB-IF Type-C overmold max 12.35 x 6.5 | outer |
| micro-HDMI 0 / 1 | -y | x 25.8 / 39.2 | ~7 x 3.4 (height ESTIMATE) | 0 | merged **25.4 x 8** slot (12-wide overmolds, ESTIMATE). Optional: only if the monitor plugs straight in | outer |
| Ethernet | port edge (+x) | y 10.2 | 16.1 x 13.5 (width scaled off PI5-DRAW, height ESTIMATE) | **3.0** (PI5-DRAW) | 17.1 x 14.5 | outer |
| USB-A stack A / B | +x | y 29.1 / 47.0 | 14.0 x 16.0 (ESTIMATE) | 3.0 | 15 x 17 each | outer: ESP32, scanner, webcam (SPEC) |
| microSD | opposite short edge (-x), underside | ~y 28 (ESTIMATE) | — | card sticks out ~2.5 (ESTIMATE) | none: lid-off access, keep 5 mm clear | internal |
| Power button | -x near the USB-C corner (interpreted from the 13.3/18.4 dims) | ESTIMATE | — | 0.45 | none (Pi boots when power is applied) | internal |

The heights 3.2 (USB-C) and 3.4 (micro-HDMI) are ESTIMATES read off unlabelled numbers on the side view of PI5-DRAW (3.2 matches the Pi 4 USB-C Z). The USB-C plug overmold maximum is 12.35 x 6.5 (USB-IF Type-C). The micro-HDMI overmold (12 wide) is an ESTIMATE, so measure the cables you will actually use. The USB-C and HDMI jacks don't overhang the PCB and sit about 3 mm behind the wall face, so their cutouts must pass the plug body, not just the jack.

**Thermal:** fit the Active Cooler. It's a blower that draws air in from above. Leave at least 5 mm of air above it (DESIGN) under an open lid grille covering the whole Pi area except the ports (layout A: X 56–128, Y 1–57). Raspberry Pi's warnings say to use it only in a well-ventilated case that isn't covered (COOLER), and not to remove the cooler once it's fitted. The ESP32 and HX711s dissipate almost nothing.

## 2. ESP32-DevKitC V4 (the board the repo assumes)

WIRING.md's pin table (J2/J3, 19 pins per side, ESP32-WROOM-32E, Micro-USB) is the **DevKitC V4**. Origin: the PCB corner at the Micro-USB end, on the J2 side.

| Item | Value | Source |
|---|---|---|
| PCB | **27.94 x 48.26** | DKC-DIM |
| Antenna overhang past the PCB | **6.04**, so the overall length is **54.30** | DKC-DIM |
| Header rows | 2 x 19 at 2.54 pitch, rows 25.40 apart, end pin 1.29 from the edge | DKC-DIM |
| Module | 18.0 x 25.5 x 3.1 | WROOM-32E |
| Above the PCB | 3.3 | ESTIMATE |
| Below the PCB with pins down and female Dupont jumpers | **20.5** (pin + ~14.5 housing + tight bend) | ESTIMATE, measure your jumpers |
| **Mounting holes** | **None** on DKC-DIM. The pins run the full length of both long edges, so corner standoffs land on the pins. Support the board on a **central pedestal no wider than 18 mm** between the pin rows (22.86 is clear) and hold it with a strap or zip-tie over the module. | DKC-DIM |
| Micro-USB | Centred on the USB short edge (x 13.97), ~8 x 3 jack, ~1.0 overhang (ESTIMATE). Cutout **12 x 9.5** for the USB-IF Micro-B overmold max 10.6 x 8.5. It carries power and serial. | DKC-GUIDE |

**Variant flag:** the common 30-pin "DOIT ESP32 DEVKIT V1" has 15 pins per side, a different outline and a different pin map. I found no manufacturer drawing for it, so its size is **UNKNOWN**. If that's the board on the bench, measure it and redo WIRING.md's J2/J3 mapping.

## 3. HX711: SparkFun SEN-13879 (the board the repo assumes)

Numbers come straight from SparkFun's Eagle board file (rev v11). Origin: the PCB corner on the load-cell edge, nearest the YLW pad.

| Item | Value | Source |
|---|---|---|
| PCB | **30.48 x 22.86** (1.20 x 0.90 in) | HX711-BRD |
| Holes | 4 x **Ø3.30**, at (2.54, 2.54), (27.94, 2.54), (2.54, 20.32), (27.94, 20.32), a 25.40 x 17.78 pattern. Use **M3** (or M2.5 loose); keep-out Ø5.6 | HX711-BRD |
| Load-cell header (JP4) | Short edge x = 1.27, pins at y 6.35 / 8.89 / 11.43 / 13.97 / 16.51 = YLW, GRN A+, WHT A−, BLK E−, RED E+ | HX711-BRD silkscreen |
| MCU header (J1) | Opposite short edge x = 29.21, same y positions = GND, CLK, DAT, VCC (5 V), VDD (3V3) | HX711-BRD, WIRING |
| Height above the PCB | 23 worst case (vertical header + Dupont + bend). About 3 if you solder wires straight to the pads | ESTIMATE |
| Wire-bend zone off each short edge | 10 | DESIGN |

**Vendor flag:** generic green "HX711 modules" (Scout's `CONCEPT_HX711_BOARD` 34 x 21 is one, tagged ESTIMATE) differ in size, hole count, hole position and pin order. Measure the board you have.

## 4. Load cells

| | TAL220, SEN-13329, 10 kg (repo default) | TAL220B, SEN-14729, 5 kg (better for a miniature) |
|---|---|---|
| Bar | 80 x 12.7 x 12.7 (TAL220-DS) | 55 x 12.7 x 12.7 (TAL220B-DS) |
| Bolt pattern | 2 holes per end at 5 and 20 from the end, 15 apart (TAL220-DS) | 1 hole per end, 40 apart, 7.5 from each end (DERIVED, drawn symmetric) |
| Fixed end | **cable end, 2 x M5** | cable end, M5 |
| Free (cantilevered) end | **force-arrow end, 2 x M4** | far end, M5 |
| Clearance holes | M4 4.5, M5 5.5 (ISO 273 medium, as in params.py) | M5 5.5 |
| Gauge zone (nothing may touch it) | 20–60 from the cable end, between the inner holes | between the two holes |
| Leads | 4 wires, Ø0.8 each. Datasheet says 220 long; the SparkFun page says 250. **Route for 220** | 4 wires, Ø0.8 x 200 |
| Safe overload | 120 % FS | 120 % FS |

Mounting is a Z-stack. A base spacer goes under the fixed (cable) end **only**, and a platform spacer on top of the free end **only**. The bar spans between them, with the arrow pointing in the load direction (WIRING). Both datasheets omit full-scale deflection; my ESTIMATE is well under 1 mm for these parallel-beam bars. Leave a **flex gap of at least 2 mm** (DESIGN) under the free end and over the fixed end. Scout's `FLEX_GAP` = 10 passes. Add a printed overload stop at about 1–1.5 mm under the platform edge (DESIGN; v0.1 has none). Engage screws at least 1.5 x d (M4 ≥ 6, M5 ≥ 7.5) and never let a tip pass the far face of the bar into the gap. Thread depth isn't on the datasheets, so measure it.

## 5. Cables, strain relief, routing

- **Load-cell leads** are 4 loose Ø0.8 wires, a bundle about **2.0** across (ESTIMATE). Bring each one through its own Ø6 grommet hole in the bay's left wall (S1 at Y 15.43, S2 at Y 43.43, Z 10), and zip-tie it to a floor anchor slot just inside. That way a tug loads the tie, not the solder pads or the bar's potting (WIRING).
- **Slot LED harness** exits through a Ø6 hole in the back wall (X 30, Z 10).
- **ESP32 to Pi:** a short micro-B to USB-A jumper runs **outside** the right wall, from the ESP32 cutout (Y 68.97–80.97) to a Pi USB-A cutout. This keeps the ESP32 reflashable from outside (`firmware/dist/flash-pi.sh`). Keep USB bend radius ≥25 (ESTIMATE; no authoritative figure, ~5–10 x a 3.5–5 mm cable OD) and keep 40 mm clear outside the port walls.
- Strain-relieve the USB-C power cable at the case edge with a printed clip.
- Label both ends of every jumper (WIRING).

## 6. Proposed bay layout A (passes `check_fit.py`)

The frame is the bay interior. The origin is the inner front-left floor corner, X points right, Y points back, Z points up. The bay is **142 x 90 x 31**.

```
 Y=90 +----------------------------------------------------------------+ back (LED hole X30)
      |  free: LED/jumper routing + tie anchors   [ESP32 rot90 ......  ]=| micro-USB  Y 69-81
      |                                           [X 86.7-141, Y 61-89 ]  |
 Y=57 |  [HX711 S2 X10-40.5 Y32-54.9]  ->wires   +---------------------+ |
 lead=|  (load-cell edge left)                   | Raspberry Pi 5      |=| USB-A B  Y 40.5-55.5
  S2  |                                         sd| X 56-141, Y 1-57    |=| USB-A A  Y 22.6-37.6
 lead=|  [HX711 S1 X10-40.5 Y4-26.9 ]  ->wires   | Active Cooler, vent |=| Ethernet Y 2.7-19.8
  S1  |                                          +--USB-C--HDMI x2-----+ |
 Y=0  +----------------------------------------------------------------+ front
     X=0                                   USB-C X60.7-73.7 HDMI X75.8-101.2  X=142 (right = port wall)
```

| Part | Rotation | X | Y | PCB bottom Z | Top Z |
|---|---|---|---|---|---|
| Pi 5 (on 5 mm M2.5 standoffs) | 0 | 56.00–141.00 | 1.00–57.00 | 5.0 | 22.6 (USB-A port top: 6.6 + 16); cooler top + air gap is 25.6 |
| ESP32 DevKitC (21 mm central pedestal, USB facing +X) | 90 | 86.70–141.00 | 61.00–88.94 | 21.0 | 25.9 |
| HX711 S1 (3 mm standoffs) | 0 | 10.00–40.48 | 4.00–26.86 | 3.0 | 27.6 |
| HX711 S2 | 0 | 10.00–40.48 | 32.00–54.86 | 3.0 | 27.6 |

Cutouts (wall: along-wall range, Z range): **front**: USB-C 60.70–73.70, Z 4.2–12.2; micro-HDMI slot 75.80–101.20, Z 4.3–12.3. **Right**: Ethernet 2.65–19.75, Z 6.1–20.6; USB-A A 22.60–37.60 and USB-A B 40.50–55.50, Z 6.1–23.1; ESP32 micro-USB 68.97–80.97, Z 19.35–28.85. **Left**: Ø6 lead holes. **Back**: Ø6 LED hole. **Lid**: vent X 56–128, Y 1–57. The microSD and power button sit inside, reachable with the lid off.

What `check_fit.py` asserts (399 checks):

- Every number is sourced or tagged.
- Board-to-board gaps are ≥3. The boards are treated as floor-to-top blocks, so the check is conservative.
- Board-to-wall gaps are ≥0.5, and port edges sit ≤1.5 from their wall.
- No jack sticks out past the wall face.
- Every external port faces an outer wall, with its axis inside a cutout that is at least the jack + 2 x 0.2.
- Webs of ≥1.2 separate cutouts from corners, the lid and each other.
- The wire-bend and microSD zones are clear.
- Heights stay under the lid with 1 mm spare, and the cooler gets its air gap.
- The lid vent is at least the fan area.
- The bay fits the bed.
- The Pi 5 holes are 58 x 49, the HX711 holes are 25.40 x 17.78, DevKitC 19 x 2.54 = 48.26, and the TAL220 and TAL220B patterns add up.
- Recessed-jack cutouts clear the plug overmold (USB-C 12.35 x 6.5, Micro-B 10.6 x 8.5), not just the socket.

I also ran mutation tests: overlapping boards, a Pi pulled 6 mm off its wall, a USB connector left mid-bay, a 1.0 wall, an over-wide cutout, a lid lowered to 26, a bad source id and a grommet in a corner. Each one fails the check as it should.

## 7. FDM print guidance (miniature)

- Use a **minimum wall of 1.2** (3 perimeters at a 0.4 nozzle). Bay walls, floor and lid are **2.0**, because they carry cutouts and inserts.
- Give **0.2–0.3 per side** of fit clearance on board pockets, ledges and the ESP32 pedestal slot. Cutout sizes above already include clearance.
- **Pi 5:** M2.5 brass heat-set inserts in 6 mm OD bosses, 5 mm tall, if it will be opened often. Use the insert maker's hole size (ESTIMATE ~3.5–4.0). Otherwise use M2.5 self-tapping screws into a ~2.2 pilot (ESTIMATE), good for a few cycles. **HX711:** M3 inserts, or self-tap M3 into a ~2.7 pilot (ESTIMATE). **ESP32:** no screws; use the pedestal and a strap.
- Print the bay floor-down so the cutouts are vertical walls. Bridge the tops of the cutouts (≤26 wide) or add 45° chamfers.
- Load-cell spacers carry the load, so print them solid (≥5 walls, 100 % infill in the bolt zone).

## 8. Conflicts with Scout's current geometry (reported, not edited)

`check_fit.py` reads `cad/params.py` and the enclosure STL and reports these:

1. `CONCEPT_ESP32_BOARD` 54.4 x 27.9 counts the 6.04 antenna overhang as PCB. The PCB is 48.26 x 27.94; overall length including the antenna is 54.30.
2. `concept.py` puts 6 mm ESP32 corner standoffs 2.5 in from the long edges. They land on the full-length pin rows (pins are 1.27 in). Use a central pedestal instead.
3. The ESP32 standoff height of 6 is less than the ~20.5 needed for pins-down Dupont jumpers (ESTIMATE).
4. `CONCEPT_HX711_BOARD` is 34 x 21 (a generic module) with posts at ±(14.5, 8.0), but WIRING.md's SparkFun SEN-13879 is 30.48 x 22.86 with Ø3.3 holes at ±(12.7, 8.89). The holes won't line up.
5. `CABLE_OD` 5.0 (ESTIMATE) vs a bare 4 x Ø0.8 lead of about 2.0: the strain clip (0.5 squeeze) won't grip it.
6. The enclosure's Ø12 round USB exit may not pass a micro-B overmold (USB-IF maximum 10.6 x 8.5, diagonal ~13.6). Thread the cable before the plug, or use a slot.
7. The concept rig has the Pi 5 only as a loose PROP. The enclosure (STL bbox 320 x 152 x 75) has no Pi bay, no Pi port cutouts, no vents and no microSD access. Its interior (314 x 114 x 72) is big enough to hold layout A's contents.

Consistent with Scout's files: TAL220 and TAL220B bar sizes and bolt patterns, M4/M5 clearance holes, and `FLEX_GAP` 10 ≥ 2. Note that the TAL220 lead in params.py is 250 (SparkFun page) while the datasheet says 220, so route for 220.
