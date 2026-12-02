# Store operations

Open [Store operations](https://stocktrace-mu.vercel.app/#store) for the playable floor and [Hardware](https://stocktrace-mu.vercel.app/#hardware) for the exploded cart.

The 1280 × 787 reference diagram defines the perimeter, both entrances, 14 numbered grocery aisles and 54 public departments and services. The simulation uses schematic distances, representative fixtures and one scan point per area. The reserve room is an inferred addition attached through a simulated staff doorway. Its inventory, along with the customers, associates and sensor readings, is seeded for the demo.

The cart uses the repository mini-cart mesh at an enlarged display scale. Its in-store camera mast, animated tilt and propulsion are virtual extensions. The inspector keeps the parts at CAD scale and separates the passive desk cart from proposed components.

## Missions

| Mission | What you can watch |
| --- | --- |
| Full-store sweep | Run 68 checkpoints across all 14 aisles and 54 public areas. Grocery checkpoints read sample product labels and service checkpoints read location labels. |
| Find reserve stock | Read two marked empty oat facings in aisle 8, follow the staff doorway to the reserve bin, scan two matching units, and notify an associate in the simulated inbox. |
| Pathway patrol | Read forward occupancy, stop before a pallet, update the route map, replan while preserving clearance, and return to dock. |
| Customer assistance | Read a shopper’s question, check the Electronics shelf, ask a simulated associate for help, and give the shopper an update after the reply. The speech switch reads scripted robot replies through the browser. |

The driving panel exposes the perception, conflict-check, planning and control stages using the app's occupancy sensor model and A* router. These stages are an illustration of a driving stack. Tesla's public Fleet API is a service for Tesla vehicles. [Tesla Fleet API](https://developer.tesla.com/docs/fleet-api/)

## Ask StockTrace

Open the command console beside the 3D store. Type a request and select **Send**, or use **Mic**, speak, and review the editable transcript before sending it. Dictation uses the browser’s speech support and may require a browser speech service. Typing works without microphone permission. Enable **Speak robot replies** for optional playback.

- **Scan aisle eight** dispatches a scan at a mapped checkpoint.
- **Drop off oats** asks for the destination. **Customer Service** sends the simulated cart from its dock with the sample and waits for an associate acknowledgment.
- **Find rechargeable AA batteries** routes to the matching sample shelf.
- **Run the pitch restock demo** opens the mini-cart proof sequence. Watch T02 and A2 get refused, then confirm the visible count at B3. The fresh-evidence window is two minutes on the simulation clock. **What happened?** summarizes the run when you return to Store Operations.

The console interprets supported requests locally. It asks for missing or ambiguous details and runs one task at a time. Pitch answers use the supplied presentation. Its Nov 30 QA figures describe that checkpoint.

## Evidence and integrations

The QR panel decodes pixels from purpose-built virtual frames. The 3D display shows the same scenario and representative bay. It is a separate render. Virtual out-of-stock decisions require matching empty-facing markers as well as the correct location marker, so an unreadable frame cannot be interpreted as an empty shelf.

Use **Save QR frame** for an OpenCV or GPU grounding replay. Use **Download log** for observations, the obstacle and map revision, stock counts, and the associate handoff. The optional CLI can send an evidence summary to Grok or a frame to a configured LocateAnything GPU host. Those outputs are advisory. The browser has no live staff messaging connection.

The documented desk cart uses two load-cell and HX711 pairs, an ESP32 cradle controller and a Raspberry Pi 5. A Pi camera and compatible Hailo NPU can run supported detections using the Pi camera stack. The proposed ESP32 tilt bench runs its own USB serial sketch and bounded 50 Hz PWM on GPIO18. Neither bench device is needed to play the browser simulation. [Assembly and wiring](store-hardware.md) · [ESP32 servo bench and Pi inference instructions](../firmware/servo-bench/) · [Optional evidence CLI](../qa/autonomy/README.md)

## Verify

```sh
npm ci
npm test
npm run build
node qa/store/pressure.mjs
```

For the Chromium check, install Playwright and its Chromium binary, start the static preview, then run `node qa/store/browser.mjs`. Run `node qa/store/commands-browser.mjs` for the text, dictation stub, and associate confirmation flow. Set `STOCKTRACE_URL` to test an existing deployment. Set `STOCKTRACE_BROWSER_OUTPUT` to keep still frames.

[Pressure results](../qa/store/pressure-results.json) · [Store render](../qa/store/store-preview.png) · [Exploded hardware render](../qa/store/hardware-preview.png)
