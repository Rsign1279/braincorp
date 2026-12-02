<div align="center">

# StockTrace

**Missing product goes back to the right shelf bay, and a scan proves it.**

A QR-verified backroom-to-shelf handoff for the Brain Corp IGNITE challenge.<br>
Pitch: **Friday, Dec 4, 2026** · Scored trials Nov 27 · Freeze Nov 29 · Budget $0

![StockTrace concept rig: two-slot weighing deck with totes T01 and T02, shelf bays, Pi display and scanner](cad/previews/concept_rig_iso.png)

<sub>CAD concept rig. Sizes are placeholders until the real build is measured.</sub>

</div>

---

## How it works

When an endcap moves, the shelf map changes and the last trusted sighting goes stale. StockTrace sends a picker to the bay where the product actually lives now. It loads the product into a weighed tote on the cart, and it only marks the restock done after QR scans and a fresh shelf check.

```mermaid
flowchart LR
    A[Stale sighting<br/>endcap moved] --> B[Picker claims task]
    B --> C[Scan tote QR<br/>load on S1 / S2]
    C --> D[Load cell confirms<br/>tote lifted]
    D --> E[Scan bay QR<br/>ST:BAY:B3]
    E --> F[Fresh shelf check]
    F --> G((VERIFIED))
```

- **QR identity decides, and weight only confirms.** Totes, SKUs and bays carry `ST:` prefixed codes, and anything else is rejected.
- **Two cradle slots.** S1 is on the left with tote T01, and S2 is on the right with T02. Each slot has its own TAL220 load cell and LED.
- **No network.** The ESP32 talks to a Raspberry Pi 5 running Chromium over USB serial (Web Serial, 115200 baud).
- **Honest labels.** Anything simulated, recorded or proposed is labeled that way on screen. There is no Walmart or BrainOS data.

<p align="center">
  <img src="screenshots/picker.png" width="49%" alt="Picker screen">
  <img src="screenshots/twin.png" width="49%" alt="Two-bay twin view">
</p>

## Store operations and hardware

Watch a sweep of the supplied store layout, a reserve-stock check, a blocked-path detour, or a customer-to-associate handoff. Then explore the cart assembly down to the fasteners, boards and wiring. [Full-store simulation](https://stocktrace-mu.vercel.app/#store) · [Exploded hardware](https://stocktrace-mu.vercel.app/#hardware) · [Mission and integration details](docs/store-operations.md) · [Assembly sources](docs/store-hardware.md)

## 3D simulator

Run an autonomous restock through a synthetic store, watch the simulated cart and cradle evidence, and inspect the printable cart in an exploded CAD view. [Simulator](https://stocktrace-mu.vercel.app/#autonomy) · [Run instructions and test evidence](qa/autonomy/README.md)

## Quick start

```bash
npm start      # http://localhost:8080, Node 20+, no dependencies, works offline
npm test       # 160 tests
node scripts/run-milestone.mjs bar   # 10-run milestone bar
```

On the Pi with real hardware, flash the cradle without the Arduino toolchain, then calibrate:

```bash
firmware/dist/flash-pi.sh /dev/ttyUSB0                       # keeps saved calibration
python3 firmware/tools/stserial.py '{"cmd":"zero_report"}'  # both bays within ±15 g
```

The full steps are in [`firmware/WIRING.md`](firmware/WIRING.md).

## What's in here

| Folder | What it holds | Owner |
| --- | --- | --- |
| [`SPEC.md`](SPEC.md) | System spec: layout, QR payloads, evidence rules, disconnect rules | Scout |
| [`app/`](app/) | Picker, stocker, twin view and scenario runner (plain HTML and JS) | Forge |
| [`tests/`](tests/) · [`scripts/`](scripts/) | Rule and scenario tests, milestone runner, local server | Forge · Pulse |
| [`firmware/`](firmware/) | ESP32 + 2× HX711 sketch, serial protocol, wiring, Pi flash bundle | Pulse |
| [`cad/`](cad/) | Parametric CAD, STL exports and previews | Scout |
| [`qa/`](qa/) | Test plan, runs 1–9, CAD checks, pre-run checklist, observer record | Sentinel |
| [`pitch/`](pitch/) · [`labels/`](labels/) | Pitch script, QR label sheet, props checklist ([printable PDFs](pitch/print/)) | Signal |
| [`STATUS.md`](STATUS.md) | Live status board and open decisions | Alfred |

## Status

Everything that can be done without hardware is finished and verified. The laptop milestone passes, QA runs 7–9 pass, and the firmware compiles. Next is bench bring-up with the real ESP32 and load cells, then the scored trials. The open decisions are listed in [`STATUS.md`](STATUS.md).

The `forge/jsqr` branch adds webcam QR scanning. It stays unmerged until we decide between it and a USB scanner.

<sub>Private repository. The license is not finalized, and pitch claims aren't approved for publication.</sub>
