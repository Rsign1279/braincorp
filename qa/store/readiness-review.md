# StockTrace readiness review

51 independent reviewers exercised the Store Operations pilot through code inspection, targeted test suites, direct mission runs, and a local browser. Their checks overlap with the automated suite and other reviews. The simulator score counts assertions once per executed case in the recorded run.

| Test | Result | Environment |
| --- | --- | --- |
| Store Operations pressure run | 1,601 of 1,601 passed across 72 registered operations | Local parser and simulator with seeded evidence and injected faults |
| Continuous cart session | 37 missions over 3 h 06 min 49 s of simulated time in 7.755 s elapsed | One cart and ledger, chaining sweeps, floor searches, path patrols, reserve checks, and associate runs |
| Release candidate browser checks | Nine workflows passed in two independent contexts, with zero page errors | Chromium, local built app with WebGL |
| Independent browser custody review | Six checkpoints passed | Chromium, local built app, including duplicate receipts, tab isolation, reload, and cancellation |
| Managed provider saturation | Of 40 simultaneous sessions, 24 were served and 16 received the expected busy response. All 16 succeeded on retry. Eight upstream calls were active at peak. | Actual application handler with a mock Groq upstream |
| Production Groq smoke check | One request using the managed key returned HTTP 200 and a help intent in 0.641 s | Existing production deployment |

The pressure run took 29.338 s and exercised 12 h 02 min 51 s of aggregate simulated time. Run `node qa/store/readiness-pressure.mjs` to repeat it. Run `node --test tests/store-provider-agent.test.mjs` for provider admission, cancellation, rotation, and client isolation. The browser driver is `qa/store/readiness-browser.mjs`. [Recorded pressure results](readiness-pressure-results.json)

## Regressions found and corrected

| Reproduction | Verified behavior |
| --- | --- |
| Ask “Could you see if any whole milk is on the shelf or in reserve?” or ask for puzzle stock in the aisle, endcap, and reserve. | The scope includes all requested location types and preserves the exact product. A reserve-only request stays scoped to the stockroom. |
| Ask “Could you reroute it to Toys?” or “I need to take over the robot now.” Ask to restock `1e2 units`, `3 dozen units`, `3 kg`, or `2 cases`. | Ordinary control speech routes to its mapped action. Unsupported quantities require clarification before a restock can dispatch. |
| Interrupt a two-unit replenishment after the cart has picked up or placed the first unit. Ask to resume with a new quantity. | The original quantity and checkpoint stay in the ledger. The original job can resume, verify both exact slots, and debit reserve once per unit. |
| Post a canceled, empty, or duplicate-line manifest. Substitute a wrong or unreadable receiving label. | Receiving remains in review with no new custody posting. A valid retry receives the expected cases once. |
| Drop a carton, mark it leaking or otherwise unfit, then request a direct return and a storewide recovery. | Both paths leave the item at its observed location for associate review. A safe, readable item can return to its verified origin and slot. |
| Report an Aisle 8 obstruction and supply a fresh clearance with the same ID in Produce. | The Aisle 8 report stays open until a fresh clearance matches both its ID and checkpoint. |
| Open an associate request, export task-board evidence, and close the request. | The older task-board evidence continues to show the status at capture. New reports reflect the closure. |
| Rate-limit a primary credential while another request is queued, or reject the primary credential. | Managed requests skip cooling credentials and try an eligible backup. Personal-key requests use the specified credential. |

## Pilot boundaries

- Stock, checkout states, routes, cameras, conditions, and associate acknowledgments use simulated data. A browser tab retains custody across successive tasks and cancellation. Reloads and new tabs create independent ledgers.
- Provider fairness and concurrency limits apply per warm instance. Upstream quotas and available keys still govern sustained paid usage. The production smoke check measures one response. Microphone capture from a person, voice quality, sustained live provider load, physical cart behavior, and a live store are outside these results.
- The legacy desk-cart shelf reader projects the first decoded SKU in a frame. Mixed-SKU diagnostics there depend on detection order. Store Operations reports SKU- and location-specific scans and per-facing evidence.
- Checkout evidence includes mission elapsed time and persistent session ledger timestamps. Compare timestamps within their respective time bases. Opening and closing checks cover sampled store conditions with a checklist. The shelf and reserve shortage workflows report item quantities separately.
- An older desk-cart QA driver passed six of six wrong-bay checks and 650 of its 653 total checks. Its other failures involved legacy source-tag expectations and an unavailable comparison revision. The pilot pressure score is from the current Store Operations runner.
