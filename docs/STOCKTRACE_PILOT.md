# StockTrace pilot workflow and verification guide

StockTrace accepts typed and dictated requests in Store Operations. The local interpreter dispatches recognized requests to the store simulator. Grok or Groq can interpret unfamiliar wording into a structured operation. StockTrace shows the proposed action for confirmation and validates it against the operation registry before dispatch. The mission engine controls movement, evidence collection, transfers, and task completion.

## Operator walkthrough

Open **Store operations → Mission controls → Try a store workflow**. Choose an example to load it into Ask StockTrace. Edit or send it. During development and demonstrations, the simulation speed can be raised to 12×.

| Say or type | What to watch for |
| --- | --- |
| Find stock across the store for whole grain oats | Shelf, endcap, and reserve results appear as separate observations. An unverified location stays unverified. |
| Receive shipment SHIP-102 | The cart checks the manifest and holds the shipment for review because its observed cases differ. SHIP-101 demonstrates a matching receipt. |
| Pick order ORDER-101 | The cart verifies the individual order lines and records the quantity in TOTE-201. |
| Stage order ORDER-101 at Customer Service | The tote moves to its assigned destination and receives a staging record. |
| Restock oats in Aisle 8 | After the pick has opened a facing, the cart verifies the reserve source, moves a unit, and checks the exact empty slot and its new contents. |
| Check the milk cooler temperature | The seeded reading and door condition produce an exception. StockTrace leaves disposition with the associate. |
| Search the whole store for items on the ground and put them back where they belong | After an item is placed on the floor in this session, the cart searches mapped locations, checks the item identity, and verifies the original shelf slot. |

Click **View evidence** under a completed or blocked workflow to inspect the records. **Download log** exports the operation, outcome, observations, custody records, and any unresolved exceptions. **Stop**, **pause**, **resume**, and **cancel** are handled locally. Some open workflows retain a load or an unverified placement so the same job can be resumed safely.

## Capability coverage

All rows in the **Simulator** column use authored or simulated evidence. Some operations intentionally end in review when the fixture has a fault or a required source is unavailable.

| Store work | Simulator | Live pilot gaps |
| --- | --- | --- |
| Find and verify sales-floor stock | Exact catalog variants, multi-location shelf and endcap search, visible counts, counts with unreadable or absent evidence, planogram, shelf label and promotion audits, and fresh restock verification | Store item and planogram feeds, readable images from the pilot camera, physical stock count accuracy, and shelf-label/price integration |
| Reconcile reserve stock | Exact shelf, seeded endcap and reserve-bin checks, cycle counts, actual versus expected counts, case conversion where provided, container and equipment lookup | Real bin and shipment data, inventory states and reservations across systems, access to physical alternate locations, and validation of unseen versus empty across the store |
| Restock and prove placement | Replenishment priorities, known reserve transfer in the seeded oats workflow, source and SKU checks, carry and resume, slot confirmation, and fresh verification. The pitch path demonstrates wrong tote, wrong bay, and incomplete count handling. | Real load-cell and barcode readings, validated cart actuation, physical picking/placement, and restocking for other products and load formats |
| Floor recovery and go-backs | Search-only, verified original-slot recovery, known item versus unknown provenance, review of go-back destinations and condition | Floor perception and grasping on physical merchandise, hygiene and cold-chain handling, the real returns ledger, and approved review destinations |
| Receiving, staging, equipment, and custody | Expected/observed case reconciliation, receipt hold, duplicate receipt prevention, tote moves and inbox acknowledgments, equipment lookup, staging audit, and empty-tote return | Real manifests and equipment tags, load ratings, pallet or material handling, integration with delivery staff and store custody records |
| Associate workflows | Voice/text interface, in-session context, status and controls, virtual requests/acknowledgments/escalation/closure, and shift summaries | Physical microphone field test, multilingual and accessibility validation with associates, real accounts, notifications, authorization, and persistent shift handoff |
| Customer and fulfillment | Mapped customer guidance, shelf and reserve search, order-line verification, short picks, approved substitution choices, verified pickup staging, and virtual checkout assistance | Real customer interactions, accessible route validation, order feed and reservation integration, customer substitution consent, checkout system integration |
| Store conditions | Seeded hazard, blockage, fixture, route and exit observations, evidence-backed recheck, review notifications, and navigation yielding/replanning in the simulator | Actual people and obstacle sensors, maneuver and stop testing, egress validation, safe hazard response, and confirmation that other equipment yields appropriately |
| Time-sensitive exceptions | Seeded expiry and rotation, temperature readings, lot/recall matches, hold custody checks, damages and claims, seasonal and shift checks, and review of interrupted work | Live date/lot reads, calibrated temperature sensors, authority over recall and disposition records, failover and retention on physical hardware, and ongoing sensor validation |
| Manager evidence | Mission and custody logs, open tasks and shift status, before/after evidence, downloadable JSON, and a repeatable evaluation harness | Multi-shift retention, staff authentication, site reporting, agreed targets, and validation of longitudinal measures such as shelf-outage duration |

## Provider availability

Use `XAI_API_KEY` for Grok or `GROQ_API_KEY` for Groq in Vercel’s server environment. Keep them in Vercel Sensitive environment variables and redeploy the chosen environment. An optional Sensitive `STOCKTRACE_FALLBACK_API_KEYS` can contain comma- or whitespace-separated credentials with independently available capacity. These names are server-only. A personal key entered inside the app is isolated from the server pool and stays with its original provider.

The server can try up to three eligible credentials within a single request budget. It backs off after quota or upstream failures and reports which provider answered. Each warm server instance limits concurrent managed requests to eight. Backoff and concurrency limits are per instance. Capacity still depends on provider plan limits, credits, and billing. A second key under the same exhausted allowance may not add capacity. Validated local commands remain usable during an outage and do not consume model quota.

## Repeat the verification

```sh
npm test
npm run build
STOCKTRACE_PRESSURE_REPORT=/tmp/stocktrace-pilot-pressure.json node qa/store/pilot-pressure.mjs
```

The pressure runner reports each registered operation separately. It tests example wording and phrasing variations, structured-intent validation, and repeat execution under three timing profiles. Workflow-specific tests also cover manifest mismatch, custody and conservation, short picks, wrong tote, blocked routes, incomplete scans, and stale sensor evidence. A case passes when its expected result matches the observed result. Correctly holding an unsafe or unverified action is a pass.

Serve the built app with `npm run preview`, then run `qa/store/pilot-browser.mjs` with Playwright available. Set `STOCKTRACE_URL` if the preview uses a different port. That browser run exercises the actual app, not the physical cart. Browser speech events are scripted in automated tests. The provider tests use controlled responses to verify quota failover without consuming live credits.

The simulation assertion score is passing assertions divided by executed assertions. A score of 100% applies to the executed assertions in that run. Hardware and live store readiness require a separate assessment with the actual cart, operators, site, connected store systems, and live provider account. Leave those fields unscored until measured.

The [recorded simulation scorecard](../qa/store/pilot-pressure-results.json) contains the totals, per-operation scores, timing profiles, and scope of measurement. In this run, the team corrected failures in destination clarification, spoken-style quantity parsing, and browser rendering of a carried tote and replayed the affected paths. The browser also verified a held shipment, order pick and staging, reserve restock, and a cold-chain exception.
