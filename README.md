<div align="center">

# StockTrace

**Missing product goes back to the right shelf bay, and a scan proves it.**

A QR-verified backroom-to-shelf handoff for a class pitch.<br>
Pitch: **Friday, Dec 4, 2026** · Budget $0

![StockTrace concept rig: two-slot weighing deck with totes T01 and T02, shelf bays, a small computer, and a scanner](cad/previews/concept_rig_iso.png)

<sub>CAD concept rig. Sizes are placeholders until a real build is measured. Nothing in that picture has been fabricated or flashed.</sub>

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
- **Two cradle slots.** S1 is on the left with tote T01, and S2 is on the right with T02. Each slot has its own load cell and LED.
- **No store network.** A cart controller can talk to the demo computer over USB serial (Web Serial, 115200 baud). Until that happens, the cradle is simulated.
- **Honest labels.** Anything simulated, recorded, or proposed is labeled that way on screen. There is no live store data and no partnership.

<p align="center">
  <img src="screenshots/picker.png" width="49%" alt="Picker screen">
  <img src="screenshots/twin.png" width="49%" alt="Two-bay twin view">
</p>

## Public demo

The pitch site is a static build. It runs the same rules engine in the browser, plus a shelf check, a 3D aisle, and a simulation lab.

```bash
npm install
npm run build     # writes the site to dist/
npm run preview   # http://127.0.0.1:4173
```

Deploy `dist/` as a static site. `vercel.json` sets `outputDirectory` to `dist` and `buildCommand` to `npm run build`. No server, no secrets, no API keys. Detector weights download in the browser from a public CDN the first time someone asks for the live model.

`npm start` is still the local console (loopback only) with the USB cart button:

```bash
npm start      # http://localhost:8080
npm test       # node --test
node scripts/run-milestone.mjs bar   # 10-run milestone bar
```

On a bench computer with real hardware, flash from the notes in `firmware/WIRING.md`, then calibrate. Those notes name the parts. This public page does not. Nothing has been flashed.

## What's in here

| Folder | What it holds |
| --- | --- |
| [`SPEC.md`](SPEC.md) | System spec: layout, QR payloads, evidence rules, disconnect rules |
| [`app/`](app/) | Local console: picker, stocker, twin view, scenario runner |
| [`site/`](site/) | Public demo (story, try-to-fool-it, shelf check, 3D twin, lab, inspect) |
| [`tests/`](tests/) · [`scripts/`](scripts/) | Rule and scenario tests, milestone runner, local server, static build |
| [`firmware/`](firmware/) | Cart sketch, serial protocol, wiring. Source only. |
| [`cad/`](cad/) | Parametric CAD, exports, and previews. Not a built cart. |
| [`qa/`](qa/) | Test plan, runs, and checklists |
| [`pitch/`](pitch/) · [`labels/`](labels/) | Pitch script, QR label sheet, props checklist |
| [`STATUS.md`](STATUS.md) | Status board |

## Honesty

Simulated aisle data, a simulated scale, and a simulated robot are tagged **SIMULATED**. The in-browser detector is **LIVE** only after it loads in that browser; otherwise the sample boxes are **RECORDED**. A future robot re-check and a flashed cart are **PROPOSED**. Outside statistics from an older slide deck are not repeated here. Numbers on the public site come from code that just ran, and they show the seed and the sample size.

<sub>The license is not finalized.</sub>
