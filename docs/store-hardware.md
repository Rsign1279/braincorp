# StockTrace exploded hardware

The assembly viewer shows the desk-prototype cart and staged accessories. Its default build uses the 55 mm TAL220B version, with the 80 mm TAL220 alternative staged on the bench. The measured fit of physical parts depends on the actual PCB, load-cell label, printed clearances, plugs, and assembly.

The solid geometry of every printable entry comes from the same drawing code that produces the corresponding STL. Board outlines and mounting datums come from the checked electronics fit file. Screw bodies, socket details, component packages, wire routes, and accessories are visual approximations. Each part record links to its STL or source document.

[Mini CAD and physical BOM](../cad/mini/README.md) · [TAL220B print manifest](../cad/stl/mini/manifest.json) · [Electronics fit](../cad/electronics_fit.json) · [Assembly geometry](../cad/mini.py)

## Assembly order

| Station | Mounting and alignment |
| --- | --- |
| Tub | Press the six lid inserts vertically and the four wheel and two handle inserts along their horizontal axes. The tub has built-in Pi and HX711 standoffs, ESP32 mount, vents, and ties. |
| Pi 5 | Align the four nominal M2.5 self-tapping screws to the 58 × 49 mm mounting pattern. Insert the microSD with the lid off. Fit the Active Cooler with the design’s 5 mm air space above its intake. Use the front opening for USB-C and micro-HDMI. |
| ESP32 and HX711 | Attach the DevKitC to the central pedestal with thin foam tape and its USB connector toward the right wall. Put the four matching screws into each amplifier's standoffs. |
| Deck | Route both bar leads through the deck pass-throughs. Insert the two LEDs from below. Secure the deck with six nominal M3 × 8 screws and the handle with two nominal M3 × 10 screws. |
| Axles | Install one M3 × 16 fastener per wheel. Locate the hub against the axle boss and confirm each wheel turns freely. The nominal screw protrudes 7.0 mm beyond the 9 mm wheel into a 6.7 mm modeled blind hole. Check actual engagement and clearance at assembly. The inspector follows the intended hub orientation. The older assembly overview placed the hub outward. |
| Scales | Run M5 × 16 fasteners upward at the fixed ends. The free end carries the channel-down spacer and the platform with an M5 × 12 fastener from above. Preserve the flex gap and keep the platform clear of the stop at rest. |
| Totes | Place the ballast in the six wells of each tote, drop in the cover, weigh the finished tote, and place T01 in S1 and T02 in S2. |
| Bench | Fit a trimmed bay card to either stand. Connect the display or QR scanner as needed, tare both empty slots, and use the measured calibration reference one slot at a time. |

## Signals and power

- TAL220B bridge red E+, black E−, green A+, and white A− leads run separately to each slot's HX711. The deck bridges and floor ties relieve strain.
- HX711 S1 DOUT and SCK use GPIO32 and GPIO33. S2 DOUT and SCK use GPIO25 and GPIO26. The documented SparkFun boards use 5 V for VCC and 3.3 V for VDD, with common ground.
- The S1 LED uses GPIO27 and the S2 LED uses GPIO14. Each anode lead has a 330 Ω series resistor and each cathode goes to common ground.
- The front USB-C port supplies the Pi. A short micro-USB-to-USB-A data cable through the right wall supplies the DevKitC and carries 115200 baud serial. Optional scanner, display and input devices are bench peripherals.

[Wiring reference](../firmware/WIRING.md) · [Cradle firmware](../firmware/stocktrace_cradle/stocktrace_cradle.ino) · [Serial protocol](../firmware/PROTOCOL.md)

## Proposed camera, NPU, and servo

The store simulator demonstrates the behaviors and data handoffs. The cart CAD has passive wheels and a push handle. The proposed camera, Hailo accelerator, and limited tilt servo appear off-cart. Their mounting, power budget, clearances, and camera field of view need hardware validation. The AI HAT+ runs supported Hailo-compiled models carried by the Pi, while NVIDIA LocateAnything is implemented as a separate remote GPU adapter. A physical tilt servo requires its own regulated supply sized for stall current and a common signal ground. The existing scale and indicator sketch remains the current cart firmware. The separate servo-bench sketch covers a standalone, limited-angle test. It uses GPIO18 on the dedicated board. The cradle sketch reserves GPIO18 for the optional B3 LED.

[Raspberry Pi AI HAT documentation](https://www.raspberrypi.com/documentation/accessories/ai-hat-plus.html) · [LocateAnything model card](https://huggingface.co/nvidia/LocateAnything-3B) · [ESP32 servo bench](../firmware/servo-bench/)

## Regenerate

Install the CAD requirements, then run the exporter from the repository root.

```sh
python -m pip install -r cad/requirements.txt
python cad/export_store_hardware.py
```

The script emits the glTF and corresponding browser catalog. Mesh coordinates are meters, with Y up and positive Z facing the cart front. Part anchors are in the same coordinate frame. The catalog carries each assembled anchor and exploded displacement. The rig's independent fit checks are in the print manifest.

[Part catalog](../web/hardware/parts.js) · [Download glTF binary](../cad/web/store_hardware.glb)
