# StockTrace (private, IGNITE Brain Corp demo)

Run: `npm start`, then open http://localhost:8080. Tests: `npm test`. Node 20+, no dependencies, works offline.

Layout
- `app/` picker screen, stocker screen, two-bay twin (owner: Forge)
- `data/seed/` simulated aisle, SKUs, totes, observations (all simulated; no Walmart or BrainOS data)
- `firmware/` ESP32 + 2x HX711 + slot LEDs, USB serial to the laptop, no Wi-Fi
- `tests/` evidence-rule and scenario tests (thresholds from Scout's spec)
- `scripts/run.mjs` one-command local server, loopback only

Labels: anything simulated, recorded, or proposed is labeled as such on screen.
LocateAnything appears only as recorded output marked "research evaluation, not part of the product" (non-commercial license).
