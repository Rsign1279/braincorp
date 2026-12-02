# StockTrace 3D simulator

Open **3D Simulator** and choose **Start mission**. Use **Floor** to see the route, **Follow** to watch the cart, and **Onboard** to see its forward view. The default mission delivers two cereal cases to B3 in about 32 simulated seconds. **Blocked aisle** replans around a pallet. **Wrong bay label**, **Occluded shelf label**, and **Short shipment** exercise the verification gates. Loop repeats the selected scenario.

The simulation resolves the destination from StockTrace's seeded shelf observations, plans a route through a synthetic occupancy grid, and decodes real QR symbols from generated camera pixels. The same application engine processes QR identity, simulated HX711/ESP32 weights, and fresh shelf evidence. The 3D forward camera shows the drive. The separate QR panel shows the generated evidence frame that the detector received. The cart and scale are virtual and the prototype STL design has passive wheels and a push handle.

**Cart CAD** opens the exact printable geometry as an exploded assembly with separately selectable components. Raspberry Pi, ESP32, HX711, load-cell and connector envelopes show approximate component fit. The camera attachment shown during the mission is a concept fitting. The model export retains real dimensions in meters. The store scene enlarges the cart for visibility. [Parametric CAD](../../cad/mini.py) · [Print files](../../cad/stl/mini/) · [GLB](../../cad/web/mini_cart.glb)

## Run from a Raspberry Pi 5

Install Node.js 20.19 or newer and open the preview in Chromium with WebGL 2 enabled.

```sh
npm ci
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/#autonomy`. The browser mission uses local assets and requires no scanner, serial port, model key or motor controller. The production build caches assets after the first successful visit.

## Optional evidence tools

Use **Save frame** for the raw QR image and **Download log** for the rules engine audit. All tools below work on those files. Their results are advisory and cannot alter the mission or issue motion commands.

- **OpenCV.** Install `opencv-python-headless` into a Python environment and run `python tools/autonomy-opencv.py FRAME.png --virtual-frame`. Drop `--virtual-frame` to try a regular camera photo. [OpenCV QRCodeDetector](https://docs.opencv.org/4.x/de/dc3/classcv_1_1QRCodeDetector.html)
- **Grok.** Set `XAI_API_KEY` and `XAI_MODEL` in your local environment and run `node tools/autonomy-advisory.mjs grok LOG.json`. This sends a compact simulated mission summary to the provider. [xAI text generation](https://docs.grok.com/developers/model-capabilities/text/generate-text)
- **LocateAnything.** On a GPU host, serve the model using the vLLM instructions in the model card. Set `STOCKTRACE_GROUNDING_URL` to its full chat-completions URL, `STOCKTRACE_GROUNDING_KEY` if needed, and run `node tools/autonomy-advisory.mjs grounding FRAME.png`. The tool sends the image to the configured host and returns the model's reported locations. [NVIDIA model card](https://huggingface.co/nvidia/LocateAnything-3B)

The public Tesla developer platform documents data and commands for Tesla vehicles. Virtual cart routing uses A* on the synthetic grid. A real deployment would require a surveyed layout, motorized base, localization and obstacle sensors, and hardware validation. [Tesla Fleet API](https://developer.tesla.com/docs/fleet-api/)

## Verification

```sh
npm test
node qa/autonomy/soak.mjs
node qa/autonomy/soak.mjs --realtime --out=soak-results.json
```

The accelerated command runs three hours of simulation time. The wall-clock command runs for three real hours and prints five-minute progress checkpoints. Both check each finished mission's verification outcome, route, replan count, scale and LED state. The **StockTrace three-hour soak** GitHub workflow can run the engine test and the Chromium loop in parallel and publishes JSON reports. The Chromium test loops the blocked-aisle mission, checks for completed verifications, page errors and WebGL context loss, and samples JS heap use.

For a desktop and phone browser check, run the preview and install Playwright locally using `npm i --no-save playwright` and `npx playwright install chromium`. Then run `node qa/autonomy/browser.mjs`. Optionally set `STOCKTRACE_URL` to the deployed simulator, `STOCKTRACE_CHROMIUM` to a system browser, and `STOCKTRACE_BROWSER_OUTPUT` to save screenshots and the downloaded frame.

[Three-hour accelerated test data](three-hours-accelerated.json)

[Pitched restock view](restock-preview.png) · [Exploded cart render](exploded-cart.png) · [Browser loop smoke test](browser-smoke.json)
