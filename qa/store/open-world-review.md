# StockTrace open-world verification

The world planner translates ordinary wording into a sequence of simulation tools. The mission engine executes those steps through the same route planner, card evidence, and stock state the operator sees in Store Operations. The scene and stock scanner both use the catalog's product slots.

## Repeat the checks

```sh
npm test
npm run build
node qa/store/open-world-pressure.mjs
```

Set `STOCKTRACE_OPEN_WORLD_FULL=1` to scan every modeled stock placement. Set `STOCKTRACE_OPEN_WORLD_BROWSER=1` while the built app is running to exercise the Chromium page, HTTP handler, structured model response, moving cart, and evidence panel. The browser test supplies a controlled upstream reply to make the scenario repeatable. Model endpoints are independently exercised with mock Groq and xAI replies.

## Verification results

| Check | Observed result |
| --- | --- |
| Independent reviewer passes | 51 completed across catalog consistency, routes, cameras, language, provider behavior, and custody |
| Combined open-world pressure run | 44 of 44 passed, including the whole-store scan and Chromium check |
| Application unit suite | 401 of 401 passed on the release candidate |
| Catalog | 208 product identities, 224 product locations, 785 SKU/location pairs, and 7,360 individual slots |
| Static address index | 73 zones, 156 fixtures, three openings, and 16 waypoints |
| Full-store scan | 785 verified placement results across 224 reachable locations in an accelerated simulator run |
| Chromium with WebGL | A composed plan checked both Aisle 3 freezer locations, checked reserve after verifying the sales shelf was empty, then navigated to Electronics |
| Camera screenshots | The inspected Follow and Onboard views show staff clear of the orb and cart. The camera and staff unit tests include foreground clearance and reduced motion. |

## Scope of evidence

- Catalog checks compare exact product, fixture, and slot IDs. The exhaustive address lookup covers each SKU/location pair without moving the cart or asserting availability. Dock-to-fixture approach checks cover the listed alternatives.
- The reference mission reads chocolate ice cream at the two Aisle 3 freezer sections and verifies four units in the mapped stockroom freezer. A two-product mission checks 2% milk separately and skips its reserve leg because shelf stock was verified.
- Checks distinguish a verified zero from an unreadable label, an inaccessible route, or a scope with no mapped location. A lookup may report an address without reporting a quantity.
- The source-of-truth counts and route results describe a simulated store. Rendered products and virtual barcode frames are generated from the simulator's ledger. Physical shelf observations, live Walmart inventory, and physical robot control require separate integration and testing.
- Fixtures, product slots, doors, and service waypoints are addressable. Decorative textures, individual architectural meshes, and roaming staff are scene context. Simulated stock and transfer custody live in one browser session and reset on reload.

## Review findings exercised by the suite

| Finding | Follow-up |
| --- | --- |
| The earlier command path could find a curated product such as tennis balls while rejecting chocolate ice cream and other rendered categories. | The shared world catalog now drives fixture placement, product lookup, live simulated scan counts, and AI reference retrieval. |
| A location-only question such as “Which aisle has chocolate ice cream?” could authorize a scan if the model proposed one. | The handler and the app restrict direction requests to lookup and report. |
| The default plan validator originally recognized only zones containing products. | The default validator now uses the full mapped zone list, including the dock, cross-aisle, and entrances. |
| Some basic follow-up requests lost the previously scanned SKU or broadened an explicit aisle count into a whole-store scan. | Explicit sales, reserve, and aisle constraints now compile separately. Follow-up text can refer to the last scanned item for another shelf or reserve check. |
| A nearby ambient worker and a mission actor could overlap while the chase camera rendered both at close range. | Camera foreground hiding, actor positioning, and independent ambient staff spacing cover both authored roles and roaming workers. The tests also exercise staff clearance over time. |
| The provider can return a fabricated stock number in its message. | A valid plan's arrival and stock text come from execution evidence; the browser test supplies an invented count and checks that it does not appear. |
