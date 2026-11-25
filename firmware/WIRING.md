# StockTrace cradle wiring

Hardware for the hand-pushed two-bay tote cradle, USB serial only. Budget stays $0: use parts on hand or borrowed. Nothing here is a purchase list.

Verified against official docs (retrieved 2026-11-17):

- ESP32-DevKitC V4 / ESP32-DevKitC-32E (module ESP32-WROOM-32E): [Espressif user guide](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html)
- SparkFun Load Cell Amplifier HX711, SEN-13879: [Hookup Guide](https://learn.sparkfun.com/tutorials/load-cell-amplifier-hx711-breakout-hookup-guide), [product page](https://www.sparkfun.com/sparkfun-load-cell-amplifier-hx711.html)
- SparkFun TAL220B 5 kg load cell, SEN-14729: [product page](https://www.sparkfun.com/load-cell-5kg-straight-bar-tal220b.html), [datasheet](https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf)
- SparkFun TAL220 10 kg load cell, SEN-13329: [product page](https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html), [datasheet](https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf)
  The part on the cart may be either cell; read the label before calibrating (see below).
- Strapping pins (GPIO0, GPIO2, GPIO5, MTDI/GPIO12, MTDO/GPIO15): [ESP32 Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/schematic-checklist.html)
- Flash pins GPIO6–11 are reserved on this board (user-guide footnote). GPIO34–39 are input-only. UART0 GPIO1 / GPIO3 is already used by the USB-UART bridge.

## Pin table (ESP32-DevKitC V4, USB at the bottom)

J2 is the left header, J3 the right header, per the official user guide.

| Function | GPIO | Header | Direction | Notes |
|---|---|---|---|---|
| HX711 S1 (bay 1) DAT / DOUT | 32 | J2-7 IO32 | Input | Separate DOUT from bay 2 |
| HX711 S1 (bay 1) CLK / SCK | 33 | J2-8 IO33 | Output | |
| HX711 S2 (bay 2) DAT / DOUT | 25 | J2-9 IO25 | Input | |
| HX711 S2 (bay 2) CLK / SCK | 26 | J2-10 IO26 | Output | |
| Cradle LED S1 (left) | 27 | J2-11 IO27 | Output | Through a series resistor |
| Cradle LED S2 (right) | 14 | J2-12 IO14 | Output | Do not land this wire on IO12 (strapping) |
| Shelf LED A1 | 13 | J2-15 IO13 | Output | Optional; leave unwired if unused |
| Shelf LED A2 | 23 | J3-2 IO23 | Output | Optional |
| Shelf LED A3 | 22 | J3-3 IO22 | Output | Optional |
| Shelf LED B1 | 21 | J3-6 IO21 | Output | Optional |
| Shelf LED B2 | 19 | J3-8 IO19 | Output | Optional |
| Shelf LED B3 | 18 | J3-9 IO18 | Output | Optional |
| USB serial TX | 1 | J3-4 TX | — | Already routed to the USB-UART chip; do not reuse |
| USB serial RX | 3 | J3-5 RX | — | Already routed; do not reuse |
| HX711 VCC (both) | — | J2-19 5V | Power | Analog supply for the cell (see below) |
| HX711 VDD (both) | — | J2-1 3V3 | Power | Logic level for a 3.3 V MCU |
| Common ground | — | GND (J2-14, J3-1, J3-7, …) | Power | Tie every board and LED cathode here |

All eight LED pins plus four HX711 pins fit on this board. None of the avoided GPIOs are used. SPEC v0.1 keeps shelf-bay lights out of the MVP; the firmware still drives A1–B3 so they can be added later without a pin change. Unused shelf LED pins can stay unconnected (they idle low).

## HX711 (SEN-13879) to ESP32

Each bay has its **own** HX711, with its own DAT and CLK. Do not share SCK or DOUT between the two amplifiers.

For a 3.3 V microcontroller, SparkFun's hookup guide says: connect **VCC to 5 V** (load-cell excitation) and **VDD to 3.3 V** (logic), and GND to GND. Shorting VCC and VDD is only for same-voltage systems.

Leave the on-board **RATE jumper closed** (default 10 samples/s). Open is 80 SPS and noisier; the 10-sample / ~1 s stability window in the firmware assumes 10 SPS.

## Load cell wire colors to HX711 (E+ / E− / A+ / A−)

The part on the cart may be a **TAL220B 5 kg (SEN-14729)** or a **TAL220 10 kg (SEN-13329)**. Read the label on the bar before you mount or calibrate. Wire colors are the same on both SparkFun cells.

| Wire | Function | HX711 pad |
|---|---|---|
| Red | Excitation + (`Exc+` / `E+`) | `E+` (labelled RED) |
| Black | Excitation − (`Exc−` / `E−`) | `E−` (labelled BLK) |
| Green | Signal + (`Sig+` / `O+` / `A+`) | `A+` (labelled GRN) |
| White | Signal − (`Sig−` / `O−` / `A−`) | `A−` (labelled WHT) |

Sources:

- [TAL220B datasheet](https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf): "excitation(+):Red signal(+):Green excitation(-):Black signal(-):White"
- [TAL220B 5 kg product page, SEN-14729](https://www.sparkfun.com/load-cell-5kg-straight-bar-tal220b.html): "red = Exc+, green = Sig+, black = Exc-, and white = Sig-"
- [TAL220 10 kg product page, SEN-13329](https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html): "red = E+, green = O+, black = E-, and white = O-"
- [TAL220 datasheet](https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf): "exc.+(red) sig.+(green) exc.-(black) sig.-(white)"
- [HX711 Hookup Guide](https://learn.sparkfun.com/tutorials/load-cell-amplifier-hx711-breakout-hookup-guide): typical bridge is E+ red, E− black, A− white, A+ green or blue

If the grams reading goes **down** when you add weight, swap A+ and A− (the hookup guide's stated fix). Do not follow the color swap on some third-party READMEs; the datasheets above are the authority for these cells.

Mount the bar so it can flex (one end on the base, the other on the platform, arrow in the load direction). See SparkFun's [Getting Started with Load Cells](https://learn.sparkfun.com/tutorials/getting-started-with-load-cells). The two models differ in length and hole sizes (TAL220B is 55 mm with M5 holes; TAL220 is 80 mm with M4 and M5). Stay under 120 % of the rated load in the matching datasheet (6 kg for the 5 kg cell, 12 kg for the 10 kg cell). Prefer to keep calibration and demo loads well below the rating, as in the procedure below.

## LEDs

Each LED: GPIO → **series resistor** → LED anode, cathode → GND. A **330 Ω** (or 220–330 Ω) quarter-watt resistor is appropriate for a typical 3.3 V GPIO and a red/green indicator (a few milliamps, well under the ESP32 GPIO current recommendation). Only one LED per group is on at a time, so total LED current stays low.

If an LED is common-anode or a 5 V strip, do not drive it directly; this wiring is for ordinary single LEDs. Label each LED with its slot name (`S1`, `S2`, `A2`, `B3`, …).

## Power

Power the DevKitC from the **laptop USB cable only** (Micro-USB on DevKitC V4). That one cable is both power and serial, so no power bank and no Wi-Fi are required. Espressif warns not to also feed 5V or 3V3 from a second supply at the same time.

Typical draw (ESP32 + two HX711 + one or two LEDs) is well under a USB 2.0 port's 500 mA. If the board browns out when both cells and the UART are busy, try another port or a short data-capable cable. Do not add a powered hub or a purchase unless Rahul says yes.

## Strain relief and labeling

- Zip-tie or clamp each load-cell cable to the cradle so a tug cannot stress the solder joints or the bar's potting.
- Strain-relieve the four HX711 jumpers and the USB cable at the cart.
- Label both ends of every jumper: `S1-DAT`, `S1-CLK`, `S2-DAT`, `S2-CLK`, `LED-S1`, … and mark the two HX711 boards `S1` / `S2`.
- Keep GPIO12 clearly unused and covered so it cannot be jumpered by mistake (strapping; a high level at boot can set flash voltage wrong).

## Calibration procedure (do this at the venue)

The scale factor and tare offset are stored in NVS, but temperature and mounting change the zero. SPEC scale health: an empty reading must be within **±15 g** of zero before and after each scored run, or the run is invalid and the scale needs a recalibration.

`known_g` is a **runtime** parameter in `{"cmd":"calibrate","bay":n,"known_g":...}`. It is not compiled in. Send the actual mass you placed on that bay, in grams.

**Confirm which cell you have before calibrating.** Read the model and capacity printed on the bar (and the SparkFun bag or SKU if the bar is unclear). The firmware does not need to be changed; the recommended known mass does, so you stay well under the rated load:

| Cell (confirm from the label) | Rated load | Recommended known mass | Example household object (weigh it first) |
|---|---|---|---|
| TAL220B, SEN-14729 | 5 kg | **500 g** (~10 % of capacity) | A 500 ml bottle of water, after you weigh it |
| TAL220, SEN-13329 | 10 kg | **1 kg** (~10 % of capacity) | A 1 kg bag of rice or sugar, or two weighed 500 ml bottles |

500 g also works on the 10 kg cell. A 1 kg mass is still fine on the 5 kg cell (20 % of capacity) if that is what you have. Do not use a mass near the rating, and do not exceed it. If you do not have a stamped calibration weight, weigh a household object on a kitchen scale and use that exact gram value as `known_g`. Use the same object on both bays, one at a time.

1. Read the label on each bar and write down TAL220 vs TAL220B (and the capacity) in the trial log.
2. Warm the electronics for two to three minutes on laptop USB, cradle empty.
3. Send `{"cmd":"tare","bay":1}` and the same for bay 2.
4. Place the known mass on S1 only. Send `{"cmd":"calibrate","bay":1,"known_g":500}` — replace `500` with the real mass in grams (for example `1000` if you used 1 kg).
5. Move the same mass to S2, calibrate bay 2 the same way, with the same `known_g`.
6. Remove the mass. Send `{"cmd":"zero_report"}`. Both bays should report `ok: true`. If not, remount, re-tare, and calibrate again.
7. **Before each scored run:** cradle empty, `zero_report`, log both `g` values. If either `ok` is false, recalibrate; do not score the run.
8. **After each run:** same `zero_report` and log. This is the pre/post drift record Sentinel needs.

`MIN_LOAD_G` (50 g) is a firmware default so an empty, slightly noisy cell does not look like a tote. It is not a SPEC threshold. The 60 % drop, 20 g / 10-sample window, and 15 g zero limit are from SPEC v0.1.

## Flash and run

Dependency: Arduino-ESP32 core, plus [bogde/HX711](https://github.com/bogde/HX711). In Library Manager this is **"HX711 Arduino Library"** by Bogdan Necula (0.7.5 used for the compile check). Do not install the similarly named "HX711" package by Rob Tillaart; both ship an `HX711.h`.

```
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/stocktrace_cradle
arduino-cli upload -p /dev/ttyUSB0 --fqbn esp32:esp32:esp32 firmware/stocktrace_cradle
```

Serial is 115200 8N1. You should see `{"t":"hello","fw":"0.1.0"}` on connect or reset. The laptop talks to this port; the firmware does not open a network socket.

### Flash from the Raspberry Pi 5 (no Arduino toolchain needed)

`firmware/dist/` holds the prebuilt image of this sketch (fw 0.1.0 with the pipeline-QA hardening below, same source as the compile above), with `SHA256SUMS`. The script writes bootloader `0x1000`, partition table `0x8000`, otadata `0xe000` and app `0x10000` only. It does **not** touch NVS at `0x9000`, so tare and calibration survive a reflash.

```
python3 -m venv ~/esptool-venv && ~/esptool-venv/bin/pip install esptool   # once, needs internet
groups | grep -q dialout || { sudo usermod -aG dialout $USER; echo "log out and back in"; }
firmware/dist/flash-pi.sh /dev/ttyUSB0
```

Close Chromium's serial connection first. If esptool cannot connect, hold **BOOT**, tap **EN**, release BOOT, and run the script again. Press EN after flashing.

### Calibrate from the Pi without the app

`firmware/tools/stserial.py` waits for `hello`, sends JSON commands, and prints the replies. It needs pyserial (`sudo apt install python3-serial`) and the app's serial connection closed.

```
python3 firmware/tools/stserial.py '{"cmd":"tare","bay":1}' '{"cmd":"tare","bay":2}'
python3 firmware/tools/stserial.py '{"cmd":"calibrate","bay":1,"known_g":500}'
python3 firmware/tools/stserial.py '{"cmd":"zero_report"}'
```

Use the real mass in grams for `known_g`, as in the calibration procedure above.

## Firmware changes from pipeline QA (Pulse, `qa/pipeline/REPORT.md`)

Same pins, same protocol version string (`0.1.0`), same partition layout and flash offsets. NVS keys (`stcradle`: `s1 o1 c1 s2 o2 c2`) are unchanged, so a board calibrated on the old image keeps its calibration after `flash-pi.sh`.

- A dead or unplugged HX711 no longer freezes the board. Before, `tare`, `calibrate` and `zero_report` waited forever for that amplifier. Now each sample times out after 400 ms and the board reports `bay N HX711 not ready`.
- A reading pinned at the 24-bit rail (loose wire, overload) is reported as `bay N HX711 saturated` and never becomes a stable "load".
- If a calibrate fails, the live scale stays as it was. Before, a failed calibrate left the scale at 1.0 until reboot, so 500 g read as about 138,500. Calibrate also refuses a mass that moves the reading by less than 1000 counts (the mass isn't on the bay). It also refuses a `known_g` that isn't finite or is over 100,000. Before, `1e39` produced a scale of 0 and `inf` weights.
- A command line over 240 characters is rejected whole. Before, it was cut short and could still run (for example, a padded `tare`).
- The receive buffer is now 4 KB, up from 256 B. Before, about 30 of 40 commands sent during a 1 s tare were lost.
- `calibrate` clears the loaded tote, as `tare` already did. `hello` carries `calibrated:[bay1,bay2]` from NVS, and `{"cmd":"hello"}` asks for it again.
- `firmware/tools/stserial.py` sends `{"cmd":"hello"}` if it misses the boot hello. On a cable pull it exits 3 with one line instead of a traceback.

All of this was checked against simulated hardware only (the real sketch built natively behind a pty). Run the bench checklist in `qa/pipeline/REPORT.md` when the cart hardware arrives.

