# StockTrace mini demo cart — PROTOTYPE

A printable, parametric **mini demo cart — PROTOTYPE** that carries the real StockTrace electronics: Raspberry Pi 5 with
Active Cooler, ESP32-DevKitC V4, two SparkFun HX711 boards (SEN-13879), two TAL220B bar load cells (TAL220 also builds),
two plain 5 mm LEDs with 330 Ω resistors, two mini totes (T01, T02) and a bay QR stand. It's a desk demo, not a product.
No logos and no retailer or Brain Corp marks. Every part is labelled PROTOTYPE.

```
./cad/build_mini.sh              # STLs -> cad/stl/mini/ (+ TAL220/ variant), PNGs -> cad/previews/mini/, manifest.json
./cad/build_mini.sh --pressure   # + clearance sweep (FIT_CLEAR 0.2/0.4/0.6, both cells) and mutation tests -> stl/mini/pressure.json
cad/.venv/bin/python cad/mini.py --check-only   # checks only, JSON on stdout (about 2 s)
```

Free tools only (Python with trimesh, manifold3d, numpy, scipy, matplotlib in `cad/.venv`). No accounts, $0.

## Files

| File | What |
|---|---|
| `cad/params_mini.py` | every dimension, tagged VERIFIED (with a source URL), ASSUMPTION, MEASURE or DESIGN. Change a value here and rebuild |
| `cad/mini.py` | geometry, fit checks, STL export, previews, plate layout, manifest |
| `cad/mini_pressure.py` | clearance sweep plus mutation tests (deliberately broken params must FAIL) |
| `cad/zrender.py` | numpy z-buffer renderer for the PNGs (no GPU needed) |
| `cad/electronics_fit.json` | **Pulse's file, read only.** Board outlines, holes, ports and layout A positions all come from here |
| `cad/stl/mini/manifest.json` | per-part bbox, volume, watertight, bed fit, grams, hours, the full check table |

Cart overall: **203.2 x 127.6 mm footprint, 110 mm to the top of the handle** (60 mm totes sit on top).

## Parts (TAL220B build, FIT_CLEAR 0.40 mm, PLA)

Grams and hours are **ESTIMATES**: PLA 1.24 g/cm³, 0.9 mm solid shell plus 20 % infill, 8 mm³/s average flow. Your slicer will differ.

| STL | Qty | Bbox mm (print orientation) | Vol cm³ | Watertight | Fits bed | g each | h each | Print orientation |
|---|---|---|---|---|---|---|---|---|
| `stl/mini/mini_tub.stl` | 1 | 203.2 x 137.6 x 40 | 128.92 | yes | yes | ~128.7 | ~3.6 | floor down, open top up; port windows have 45 deg shoulders |
| `stl/mini/mini_deck.stl` | 1 | 203.2 x 127.6 x 21.7 | 105.58 | yes | yes | ~81.0 | ~2.27 | flat bottom down (pedestals, stop posts, LED bezels up) |
| `stl/mini/mini_platform.stl` | 2 | 91.6 x 83.6 x 12 | 54.46 | yes | yes | ~30.6 | ~0.86 | flat bottom down, corner lips up |
| `stl/mini/mini_platform_spacer.stl` | 2 | 12.5 x 22 x 4 | 0.8 | yes | yes | ~1.0 | ~0.03 | channel UP (flat face on the bed) |
| `stl/mini/mini_tote_T01.stl` | 1 | 93 x 85 x 60 | 82.94 | yes | yes | ~67.3 | ~1.89 | base down, open top up |
| `stl/mini/mini_tote_T02.stl` | 1 | 93 x 85 x 60 | 82.97 | yes | yes | ~67.4 | ~1.89 | base down, open top up |
| `stl/mini/mini_tote_ballast_cover.stl` | 2 | 80.53 x 72.53 x 1.6 | 9.3 | yes | yes | ~11.5 | ~0.32 | flat |
| `stl/mini/mini_wheel.stl` | 4 | 30 x 30 x 9 | 5.62 | yes | yes | ~3.4 | ~0.1 | flat, hub up |
| `stl/mini/mini_handle.stl` | 1 | 101 x 119.6 x 6 | 27.1 | yes | yes | ~20.0 | ~0.56 | lying flat (6 mm thick) |
| `stl/mini/mini_bay_qr_stand_41mm.stl` | 1 | 49.8 x 35.56 x 49 | 41.71 | yes | yes | ~18.3 | ~0.51 | on its side (triangle face down) |
| `stl/mini/mini_bay_qr_stand_62mm.stl` | 1 | 69.54 x 49.65 x 70 | 116.99 | yes | yes | ~44.6 | ~1.25 | on its side (triangle face down) |

Total for one cart (all quantities): **~527 g PLA, ~14.8 h** (ESTIMATE). Three plates on a 220 x 220 bed
(`previews/mini/mini_plate_layout.png`): (1) tub, 2 ballast covers, QR 41, a spacer; (2) deck, T01, T02, a spacer;
(3) handle, 2 platforms, QR 62, 4 wheels. The tallest part is the QR 62 stand at 70 mm, so a 250 mm Z is plenty.

Print notes: the tub's port windows have 45° "roof" tops, so they print without bridges or supports. The hanging deck
boss over the Pi corner ends in a 45° cone, so no support is needed there. The platform spacers print at **100 % infill**.
The tote hand-holes have peaked tops (no bridge). Supports: none expected in the listed orientations.

`stl/mini/TAL220/` holds only the parts that change for the 80 mm TAL220 bar (tub, deck, platform, spacer). Everything
else is the same as the default set. `mini_assembly_VIEW_ONLY.stl` is the assembled cart for viewing; **do not print it**.

## Load-cell mount (cantilever, per slot)

- **Fixed (cable) end:** the bar sits 1.5 mm deep in a locating channel on a 5 mm deck pedestal (stops it rotating).
  M5 screws go **up from under the deck** into the bar (TAL220B 1 x M5x16; TAL220 2 x M5x16).
- **Free end:** a separate printed spacer (4 mm, 100 % infill), then the platform. Screws go **down from the top**
  through the counterbored platform (TAL220B 1 x M5x12; TAL220 2 x M4x10). Engagement is 8–8.5 mm, so ≥ 1.5 d and shorter than the 12.7 mm bar (checked).
- **Flex gaps:** 3.5 mm under the bar, 2.5 mm over it (≥ 2 mm per electronics_fit.json). The gauge zone is checked clear.
- **Overload stop:** four 6 mm posts on the deck under the platform corners. The platform lands on them after **1.0 mm**
  of travel (checked: no contact at 0.9 mm, contact at 1.1 mm), and at the stop it's still clear of the bar.
  The TAL220B safe overload is 120 % FS (datasheet). Full-scale deflection isn't in either datasheet, so **MEASURE**:
  put your heaviest tote on and confirm the reading is still linear before the stop engages.
- **Strain relief:** the bar lead loops through a zip-tie bridge beside each 6 mm deck lead hole, then gets a second tie at a
  floor anchor in the tub. A tug on the harness pulls on the plastic, not on the gauge or the HX711 pads.

## Totes and ballast (target ≥ 150 g each)

Each tote has 6 wells for US nickels (21.21 mm, 1.95 mm, **5.000 g**, US Mint spec), 5 coins deep = 30 coins = 150 g,
under a 1.6 mm drop-in cover.

| | printed tote | cover | ballast | total |
|---|---|---|---|---|
| T01 | ~67 g (ESTIMATE) | ~12 g (ESTIMATE) | 30 x 5.000 g = 150 g | **~229 g ESTIMATE** |
| T02 | ~67 g (ESTIMATE) | ~12 g (ESTIMATE) | 150 g | **~229 g ESTIMATE** |

**MEASURE:** weigh each finished tote (with cover and coins) on a kitchen scale and on the cart. Replace the app seed
`calibratedMassG` with those measured values (this repo's CAD doesn't edit app/ or seed data). Any coins, washers or nuts you
already have work as ballast: you're weighing the result anyway. Even without ballast a tote is about 79 g (> 50 g).

Tote seating: corner lips on the platform with FIT_CLEAR per side. The seat check includes the wall taper
(0.225 mm/side at the top of the straight lip at 0.40). Neighbouring tote rims are 6.6 mm apart.

## Electronics bay (Pulse's layout A, from electronics_fit.json)

The tub interior is 199.2 x 123.6 x 37.6 mm and contains layout A's 142 x 90 x 31 bay. Origin: the bay's inner front-left
floor sits at cart (-42.8, -61.8, 8.4). Placements come from the JSON: Pi 5 front-right (X 56–141, Y 1–57, PCB z 5),
ESP32 rotated 90° on a **central 34 x 16 x 21 mm pedestal** between the pin rows (DevKitC has no mounting holes; use
double-sided foam tape), and HX711 S1/S2 at the left on 3 mm standoffs at the SparkFun holes (25.40 x 17.78, checked).

- **Front wall:** one merged window for USB-C power and both micro-HDMI (separate windows would leave webs under 1.2 mm).
  It passes a USB-C overmold of 12.35 x 6.5 (USB Type-C spec Fig 3-11) with ≥ 0.4 mm per side.
- **Right wall:** Ethernet and both USB-A stacks (jack + 0.5 mm per side, flush with the 2 mm wall), plus the ESP32 micro-USB
  window at **12.4 x 10.0** (≥ 12 x 9.5 per Sentinel; passes a 10.6 x 8.5 micro-B body). Keep **40 mm clear** outside the front and right walls for plugs.
- **Deck = lid:** a vent grille over the Pi and cooler (layout A lid_vent). The Pi plus cooler plus 5 mm air (25.6) sits under the deck underside at 37.6.
  The floor also has vents under the Pi. The microSD is lid-off access (zone kept clear).

### Wiring route
1. **Load cells:** bar lead (4 x Ø0.8 wires, ~2 mm bundle, ESTIMATE) → deck zip-tie bridge → 6 mm deck lead hole → floor
   zip-tie anchor → HX711 E+/E−/A+/A− (red/black/green/white per firmware/WIRING.md). The TAL220B lead is 200 mm (datasheet). Plan for it.
2. **HX711 → ESP32:** jumpers to S1 DAT 32 / CLK 33 and S2 DAT 25 / CLK 26, VCC 5V, VDD 3V3, GND (firmware/WIRING.md).
   The jumper envelopes above both ESP32 pin rows are kept free (checked).
3. **LEDs:** 5 mm LEDs push into the deck bezels from below (legs bent flat in a 10 mm keep-out). The harness runs along
   the tub floor (third floor zip-tie anchor) to GPIO27 (S1) and GPIO14 (S2), each through a 330 Ω resistor inline in the harness, cathodes to GND.
4. **ESP32 → Pi:** a short micro-USB to USB-A data cable leaves the right wall through the ESP32 window and plugs into one of the Pi's
   USB-A ports in the same wall (USB serial only).
5. **Power:** the Pi's USB-C supply enters through the front window.

## Hardware (no purchases; use parts on hand; prices not known)

| Item | Qty | Notes |
|---|---|---|
| M3 x 5.7 heat-set insert (CNC Kitchen size) | 12 | 6 deck bosses, 4 wheel axles, 2 handle. Hole 4.0 + 0.2 comp, depth 6.7 |
| M3 screw, ~8 mm | 6 | deck to tub (ASSUMPTION on length: 4 mm deck + ≥ 4 mm into the insert) |
| M3 screw, ~10 mm | 2 | handle to left end wall (6 mm handle; ASSUMPTION) |
| M3 x 16 (shoulder screw better) | 4 | wheel axles |
| M5 x 16 | 2 (TAL220: 4) | bar fixed ends, from under the deck |
| M5 x 12 | 2 | TAL220B free ends (TAL220: 4 x M4 x 10) |
| M2.5 self-tapping screw, ~6 mm | 4 | Pi 5 to standoffs (M2.5 is the usual convention for the drawing's Ø2.7 holes; length ASSUMPTION) |
| M3 self-tapping screw, ~6 mm | 8 | HX711 to standoffs (2.6 mm pilot; ASSUMPTION) |
| Double-sided foam tape | 1 strip | ESP32 on its pedestal |
| Small zip ties (≤ 2.5 mm wide) | 5 | 2 deck bridges, 3 floor anchors |
| US nickels (or any coins/washers) | 60 | ballast, 30 per tote |
| 5 mm LED + 330 Ω resistor | 2 + 2 | per firmware/WIRING.md |
| Dupont jumpers, micro-USB data cable, Pi 5 USB-C supply | — | on hand |

## Assembly
1. Press the 12 inserts (soldering iron, CNC Kitchen method). Fit the wheels on M3 x 16 axles.
2. Screw the Pi 5 (with Active Cooler) to its standoffs. Screw the HX711s to theirs. Tape the ESP32 onto its pedestal with its USB facing the right-wall window.
3. Fit the bars: put each bar in its deck channel and screw the fixed end from below with M5 x 16. Route the lead through the tie bridge and the lead hole.
4. Push the LEDs into the deck bezels and bend the legs flat. Wire everything per the route above and tie it to the floor anchors.
5. Screw the deck onto the tub (6 x M3). Fit the handle on the left end.
6. Free end: spacer (channel down onto the bar), then the platform, then M5 x 12 from the top. Check the platform rocks freely and lands on the stop posts when pressed.
7. Load the coins into each tote's wells, drop in the cover, and **weigh it (MEASURE)**. Set each tote on its platform (T01 → S1 left, T02 → S2 right).
8. Print a bay QR label to fit the 41 or 62 mm pocket and slide it into the stand.

## Fit checks (latest run: 91 PASS / 0 FAIL for TAL220B, 93 / 0 for TAL220)

The full table is in `stl/mini/manifest.json` (`checks`). In summary:
- Datasheet values in params_mini.py match electronics_fit.json (10 checks).
- No pairwise interference between printed parts.
- Every board, jack, plug body, envelope (cooler + air, jumpers, HX711 bends, microSD) and hardware item (screw heads, LEDs and legs, bars) is clear of the printed parts.
- Every board fits with 0.40 mm clearance.
- Plug bodies pass every window (≥ 0.4 mm/side).
- Platforms float at rest, have ≥ 1 mm lateral play, the stop engages at 1.0 mm, and the bar is clear at the stop.
- Tote seat clearance holds with the taper included. T01/T02 rims are apart and don't interfere.
- Pi top 25.6 sits under the deck. The bay is ≥ 142 x 90 x 31. Hole patterns: HX711 25.40 x 17.78, Pi 58 x 49. ESP32 overall is 54.30. The pedestal is ≤ 18 wide.
- Flex gaps are ≥ 2 mm. Screw engagement is OK.
- Walls are ≥ 1.6 and insert boss walls ≥ 1.6.
- Every STL is watertight, one body, and fits the bed.
- Tote mass (with ballast) is ≥ 150 g (ESTIMATE).

**Pressure test** (`--pressure`): every check passes at FIT_CLEAR 0.2, 0.4 and 0.6 for both TAL220B and TAL220. Twelve
deliberate breakages are all caught. These include platforms touching, the deck too low for the cooler, undersized USB windows, the
pedestal on the pin rows, a stop gap larger than the bar air gap, the bar touching the deck, a jammed tote, colliding totes, no ballast,
a datasheet mismatch, and a bed that's too small.

## Sources
- Raspberry Pi 5 mechanical drawing: https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-mechanical-drawing.pdf
- Raspberry Pi Active Cooler brief: https://datasheets.raspberrypi.com/cooling/raspberry-pi-active-cooler-product-brief.pdf
- ESP32-DevKitC V4 dimensions: https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf ; user guide https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html
- SparkFun HX711 (SEN-13879) Eagle files: https://cdn.sparkfun.com/assets/e/d/3/9/e/SparkFun_HX711_Load_Cell_v11.zip
- TAL220B: https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf ; TAL220: https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf
- CNC Kitchen heat-set insert guidelines: https://www.cnckitchen.com/s/CNCKitchen_Heat-Set-Insert-Dimensions-and-Design-Guidelines.pdf
- Kingbright WP7113 5 mm LED: https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf
- USB Type-C plug overmold 12.35 x 6.5: USB Type-C spec Fig 3-11 (via https://electronics.stackexchange.com/questions/475901)
- Micro-B plug body 10.6 x 8.5: https://xemstudio.com/objects/cable-and-plug-sizes/ (ASSUMPTION: spec figure not read directly)
- US nickel: https://www.usmint.gov/learn/coin-and-medal-programs/coin-specifications
- ISO 4762 screw heads, ISO 273 clearance holes. Wiring: `firmware/WIRING.md`. Layout and boards: `cad/electronics_fit.json` (Pulse).

## ASSUMPTION / MEASURE list
| Item | Status | What to do |
|---|---|---|
| Printer bed 220 x 220 x 250 | ASSUMPTION | set `BED_XYZ` to your printer and rebuild (the bed check follows it) |
| HX711 board = SparkFun SEN-13879 | MEASURE | a generic green HX711 has a different size and holes: set `HX_PCB`/holes |
| ESP32 = 38-pin DevKitC V4 (not a 30-pin DOIT board) | MEASURE | the pedestal and window only suit the DevKitC V4 |
| LED = plain single 5 mm + 330 Ω (WIRING.md), Kingbright WP7113 dims | ASSUMPTION | other 5 mm LEDs with a ≤ 5.9 flange fit |
| Pi 5 port heights (USB-C 3.2, micro-HDMI 3.4 ESTIMATE; USB/Ethernet heights) | MEASURE | not on the Pi drawing; windows have ≥ 0.4 mm margin |
| PCB thickness 1.6 (all boards) | ASSUMPTION | not dimensioned on the drawings |
| Micro-B 10.6 x 8.5 and micro-HDMI 11.5 x 7 plug bodies | ASSUMPTION | measure your cables |
| Bar lead bundle 2 mm | ESTIMATE | 4 x Ø0.8 wires (TAL220B datasheet) |
| Load-cell deflection at full scale | MEASURE | not in either datasheet; stop gap is 1.0 mm |
| Insert hole +0.2 compensation | ASSUMPTION | print a test hole |
| Screw lengths (M3 deck/handle, M2.5/M3 self-tap) | ASSUMPTION | check against what's on hand |
| Tote mass ~229 g each → app `calibratedMassG` | MEASURE | weigh T01 and T02 when finished |
| Grams, hours | ESTIMATE | slicer gives the real numbers |

## Deviations from Pulse's layout A (report, not silent picks)
- Load-cell leads and the LED harness enter through the **deck** (6 mm lead holes plus LED holes in the deck/lid), not through the
  passthroughs on the bay's left and back walls that layout A lists. On the cart the bars sit on the deck right above the bay, so a straight drop is shorter and hidden.
- The bay sits inside a larger tub (199.2 x 123.6 x 37.6 interior vs 142 x 90 x 31). The extra room is the deck footprint
  needed by two 91.6 mm platforms. Layout A board positions are kept exactly (same origin and rotation convention as check_fit.py).
- Front and right windows are sized for plug **bodies** (params_mini CUT_*), not the bare connectors. The front USB-C and HDMI share one window.

## About the concept enclosure note (Sentinel f)
The mini cart doesn't reuse the concept rig's enclosure. In `cad/concept.py` the concept tray is 320 x 120 x 75 with 3 mm walls
(interior 314 x **114**). The STL bbox is **152** wide because of the four 16 mm screw ears on the long sides (120 + 2 x 16).
Both numbers are right; they measure different things.
