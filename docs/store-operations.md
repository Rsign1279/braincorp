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
| Customer assistance | Read a shopper’s question, check the Electronics shelf, ask a simulated associate for help, and give the shopper an update after the reply. The spoken replies switch reads the simulated conversation aloud. |

The driving panel exposes the perception, conflict-check, planning and control stages using the app's occupancy sensor model and A* router. These stages are an illustration of a driving stack. Tesla's public Fleet API is a service for Tesla vehicles. [Tesla Fleet API](https://developer.tesla.com/docs/fleet-api/)

## Ask StockTrace

The store fills the viewport. Use the button at top right for fullscreen. **Overview** shows the whole store, **Follow** tracks the cart from behind, **Onboard** looks through the simulated scanner, and **Map** shows the overhead floor plan. Open **Mission controls** for scenario presets, scan evidence, the associate inbox, and the downloadable log.

**Mission controls → Store directory** lists the products, fixtures, and agent functions. The two downloads are generated from the same floor plan and stock slots used by the 3D scene and cart. The JSON includes fixture coordinates and individual shelf positions. [Full directory](https://stocktrace-mu.vercel.app/store-directory.md) · [Map and product slot data](https://stocktrace-mu.vercel.app/store-directory.json)

Type a request and select **Send**. Select **Mic** and speak a request. The browser sends the final transcript when you finish. Voice requests enable **Spoken replies** until you choose an audio preference. **Mute microphone** ends dictation and blocks new recording. The particle avatar shows listening, hearing, thinking, speaking, and muted states.

- **Get the milk from the aisle and check if it’s there** sends the cart to the milk cooler and reports the quantity read from simulated shelf evidence.
- After checking milk, **Go get some and put it on the floor** keeps milk in the conversation and asks where to set it down. **Right here** uses the cart’s position at the time of the request. The cart verifies the shelf, picks up one carton, and leaves it in clear floor space beside that spot. Follow-up shelf scans reflect the pickup. Stock and placed items stay in the simulation session until reset.
- **Scan aisle eight** dispatches a scan at a mapped checkpoint.
- **Drop off oats** asks for a destination. **Customer Service** sends the cart with the sample and waits for a virtual acknowledgment.
- **Ask Jordan to check the reserve shelf** starts an in-store voice exchange. **Message Jordan that the sample is ready** sends a simulated phone message. Jordan’s acknowledgment appears in the mission log.
- **Run the pitch restock demo** opens the mini-cart proof sequence. Watch T02 and A2 get refused, then confirm the visible count at B3. The fresh-evidence window is two minutes on the simulation clock. **What happened?** summarizes the run when you return to Store Operations.

Mapped commands run locally, including short requests such as “try rolled oats” or “check for building toys.” With OpenAI connected, GPT-6 Luna can search the full store directory and assemble validated multi-step plans. Stock checks, location inspections, and navigation in those plans run automatically. Plans that move stock or message a virtual associate ask for confirmation. StockTrace asks which product or location you mean when several match.

**Provider settings** accepts a personal OpenAI key (`sk-…`) when the deployment offers that option. StockTrace sends the question, up to six recent messages, and a bounded snapshot of the simulated mission. A personal key lives in memory until disconnect, navigation away from Store Operations, or reload. Recognized requests continue locally during a provider outage. [Pilot workflows and provider capacity](STOCKTRACE_PILOT.md)

The simulation runs one mission at a time. It can navigate, scan, check seeded stock, deliver samples, and contact virtual associates. All actions stay in the simulation. Pitch answers use the supplied presentation. Its Nov 30 QA figures describe that checkpoint.

Luna uses low reasoning effort for conversational replies, medium for single-action proposals, and high for world plans that may include multiple steps or conditions. Locally recognized commands don’t call Luna.

## Shared OpenAI key on Vercel

In StockTrace’s project settings, add `OPENAI_API_KEY` as a **Sensitive** environment variable for the environment you want to test and redeploy it. Visitors can then use GPT-6 Luna without entering a key. The key stays on the server. [Vercel environment variables](https://vercel.com/rsign1279/stocktrace/settings/environment-variables)

## Private OpenAI key for local preview

Create `.env.local` in the repo root and set `OPENAI_API_KEY` to your OpenAI API key. Git ignores the file. On macOS or Linux, run `chmod 600 .env.local` so only your user has read and write access. Start or restart `npm run preview` with Node 20.12 or later, and open `http://127.0.0.1:4173/#store` after building. The preview reads the key server-side. Edit `.env.local` and restart the preview to replace it.

The file-backed key is available through the same machine’s loopback preview. The Vercel deployment reads its own project secret.

Spoken replies are separate from GPT-6 Luna. A server may still provide speech through a Groq or xAI audio key. Without one, StockTrace uses its local speech engine or the browser’s built-in voice.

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

For the Chromium check, install Playwright and its Chromium binary, start the static preview, then run `node qa/store/browser.mjs`. Run `node qa/store/commands-browser.mjs` for typed and dictated commands and pitch confirmation. Run `node qa/store/immersive-browser.mjs` for fullscreen, camera views, mic mute, mocked Grok, and associate messaging. Set `STOCKTRACE_URL` to test an existing deployment. Set `STOCKTRACE_BROWSER_OUTPUT` to keep still frames.

[Pressure results](../qa/store/pressure-results.json) · [Store render](../qa/store/store-preview.png) · [Exploded hardware render](../qa/store/hardware-preview.png)
