# StockTrace pilot workflow and verification guide

StockTrace accepts typed and dictated requests in Store Operations. Grok or Groq can compose a store plan from the request, recent context, and the catalog behind the 3D store. The mission engine supports looking up an address, driving there, scanning, branching on observed stock, transferring a unit between verified slots, returning a tracked item, and contacting a virtual associate. Lookups, scans and drives run automatically. Plans that move merchandise or message an associate ask for confirmation. Clear stock and location questions also work through the same catalog when the provider is unavailable.

## Operator walkthrough

Open **Store operations → Mission controls → Try a store workflow**. Choose an example to load it into Ask StockTrace. Edit or send it. During development and demonstrations, the simulation speed can be raised to 12×.

| Say or type | What to watch for |
| --- | --- |
| Could you check for chocolate ice cream? Try the back room if the shelf is empty. | StockTrace checks both mapped Aisle 3 freezer facings, verifies zero, and heads to Freezer reserve B. The seeded reserve has four tubs. |
| Check for chocolate ice cream, then head to Electronics. | With a provider connected, StockTrace composes a check, a conditional reserve scan, and a route to Electronics. The cart reports each executed step from simulator evidence. |
| Count every product in Aisle 3. | The cart stays in the requested scope and shows fixture-level observations. Shelf placement and quantities come from the same recorded slots used in the 3D view. |
| Find stock across the store for whole grain oats | Shelf, endcap, and reserve results appear as separate observations. An unverified location stays unverified. |
| Receive shipment SHIP-102 | The cart checks the manifest and holds the shipment for review because its observed cases differ. SHIP-101 demonstrates a matching receipt. |
| Pick order ORDER-101 | The cart verifies the individual order lines and records the quantity in TOTE-201. |
| Stage order ORDER-101 at Customer Service | The tote moves to its assigned destination and receives a staging record. |
| Restock oats in Aisle 8 | After the pick has opened a facing, the cart verifies the reserve source, moves a unit, and checks the exact empty slot and its new contents. |
| Check the milk cooler temperature | The seeded reading and door condition produce an exception. StockTrace leaves disposition with the associate. |
| Search the whole store for items on the ground and put them back where they belong | After an item is placed on the floor in this session, the cart searches mapped locations, checks the item identity, and verifies the original shelf slot. |
| Look up barcode 0291042600031 | The catalog identifies the 1 L 2% milk sample, shows the observed shelf count, and marks reserve availability unverified when there is no modeled bin. |
| Search reserve bins for oats | The cart visits both mapped oats reserve bins and reports units and full-case conversion. |
| Run the go back route | The cart groups tracked items by destination. It verifies intact returns and leaves damaged, cold-chain, or unidentified items for an associate. |
| Trace shipment SHIP-101 | After receipt, the custody trail links each observed case to its latest verified status and location. |
| Approve handoff of SUPPLY-101 to Electronics | The simulated operator authorizes one destination. “Deliver supplies SUPPLY-101 to Electronics” drives to that destination and requests the assigned team’s virtual receipt. |
| Show the manager task board | Recent outcomes, owners, last verified action, outstanding requests, and held cargo appear in the evidence. |
| Replay exception REPLAY-WRONG-BAY | A separate test cart reads the wrong bay marker and holds the restock before pickup. REPLAY-UNREADABLE and REPLAY-SHORT-PICK cover two other exceptions. |

Click **View evidence** under a completed or blocked workflow to inspect the records. **Download log** exports the operation, outcome, observations, custody records, and any unresolved exceptions. **Stop**, **pause**, **resume**, **cancel**, **take over**, and **reroute to [location]** are handled locally. Rerouting requires the existing load or an unverified restock placement to be reconciled first. “Why did you stop?” uses the actual mission log. Dictation supports US and UK English where available, with transcripts and text input in the same interface.

## Capability coverage

All rows in the **Simulator** column use authored or simulated evidence. Some operations intentionally end in review when the fixture has a fault or a required source is unavailable.

| Store work | Simulator | Live pilot gaps |
| --- | --- | --- |
| Find and verify sales-floor stock | Exact catalog variants and demo barcodes, secondary displays, visible units and facings, virtual marker images, inconclusive reads, wrong-slot detection and safe correction, planogram, label and promotion audits | Store item and planogram feeds, readable images from the pilot camera, physical stock count accuracy, and shelf-label/price integration |
| Reconcile reserve stock | Alternate reserve bins, cases and sellable units, count history and discrepancy recounts, waiting stock, custody and hold states, last verified container and equipment location | Real bin and shipment data, inventory states and reservations across systems, access to physical alternate locations, and validation of unseen versus empty across the store |
| Restock and prove placement | Priorities and route grouping, source and tote checks, exact slots with fresh verification, endcap and promotional restocks, overstock and leftover returns, retained load after interruption. The pitch path exercises wrong tote, wrong bay, and incomplete counts. | Real load-cell and barcode readings, validated cart actuation, physical picking/placement, and broader SKU and load coverage |
| Floor recovery and go-backs | Search-only and recovery, scanned identity and original slots, destination batching, condition review, interrupted recovery, and verified returns | Floor perception and grasping on physical merchandise, hygiene and cold-chain handling, the real returns ledger, and approved review destinations |
| Receiving, staging, equipment, and custody | Expected and observed cases, invalid manifest holds, case and shipment tracing, tote and approved supply delivery, tagged equipment, staging audits, empty-tote returns, and recipient verification | Real manifests and equipment tags, load ratings, pallet or material handling, integration with delivery staff and store custody records |
| Associate workflows | Voice/text interface, in-session context, status and controls, virtual requests/acknowledgments/escalation/closure, and shift summaries | Physical microphone field test, multilingual and accessibility validation with associates, real accounts, notifications, authorization, and persistent shift handoff |
| Customer and fulfillment | Public-route customer guidance, shelf and reserve search, correct variants, secondary stock on short picks, approved substitutions, pickup-staging receipts, and virtual checkout assistance | Real customer interactions, accessible route validation, order feed and reservation integration, customer substitution consent, checkout system integration |
| Store conditions | Seeded blocked aisles, abandoned carts, spills, fixtures, signs, accessible routes and exits, same-location clearance, time and source tracking, route yielding, and virtual escalation | Actual people and obstacle sensors, maneuver and stop testing, egress validation, safe hazard response, and confirmation that other equipment yields appropriately |
| Time-sensitive exceptions | Dates and rotation, probe readings, lot-level recall search, explicit approval and verified claims or hold receipt, seasonal move lists, opening and closing rounds, virtual shift handoff, recovery checkpoints | Live date/lot reads, calibrated temperature sensors, authority over recall and disposition records, failover and retention on physical hardware, and ongoing sensor validation |
| Manager evidence | Task ownership and status, verified shelf outages, recurring exceptions and unreadable scans, gap-to-verified-shelf times, observed cohort comparisons, audit exports, and isolated exception replays | Multi-shift retention, staff authentication, live staffing or layout comparisons, and longitudinal validation |

## Provider availability

Set `OPENAI_API_KEY` as a Sensitive variable in Vercel’s server environment and redeploy to enable GPT-6 Luna. Separate `XAI_API_KEY` and `GROQ_API_KEY` credentials are optional and used for speech synthesis only. An optional Sensitive `STOCKTRACE_FALLBACK_API_KEYS` can contain comma- or whitespace-separated credentials with independently available capacity; failed model requests can only rotate to other OpenAI keys. A personal OpenAI key entered inside the app is isolated from the server pool and is never sent to speech providers.

The server can try up to three eligible credentials within a request budget. It backs off after quota or upstream failures and reports which provider answered. Each warm instance admits eight active managed requests, with a FIFO queue of 16 and a two-second wait limit. Each browser-tab hint is allowed two outstanding requests. The hint is used for fair scheduling and can be changed by clients. Backoff and admission work per instance. A shared production deployment needs authenticated access and fleet-wide usage controls when a shared spend limit is required. Capacity depends on provider plan limits, credits, and billing. Additional credentials add capacity when they have independently available quota. Local commands remain available during a provider outage and use zero model calls.

## Repeat the verification

```sh
npm test
npm run build
STOCKTRACE_PRESSURE_REPORT=/tmp/stocktrace-readiness.json node qa/store/readiness-pressure.mjs
```

The pressure runner reports each registered operation separately. It tests example wording and phrasing variations, structured-intent validation, and repeat execution under three timing profiles. Workflow-specific tests also cover manifest mismatch, custody and conservation, short picks, wrong tote, blocked routes, incomplete scans, and stale sensor evidence. A case passes when its expected result matches the observed result. Correctly holding an unsafe or unverified action is a pass.

Serve the built app with `npm run preview`, then run `qa/store/pilot-browser.mjs` and `qa/store/readiness-browser.mjs` with Playwright available. Set `STOCKTRACE_URL` if the preview uses a different port. The second run opens two independent Chromium sessions and tests parallel workflows against the actual app. Browser speech events are scripted in automated tests. The provider tests use controlled responses to verify saturation and quota failover without consuming live credits.

The simulation assertion score is passing assertions divided by executed assertions. A score of 100% applies to the executed assertions in that run. Hardware and live store readiness require a separate assessment with the actual cart, operators, site, connected store systems, and live provider account. Leave those fields unscored until measured.

The [recorded readiness scorecard](../qa/store/readiness-pressure-results.json) records the tested operation registry, timing profiles, scenario counts and measurement scope.
