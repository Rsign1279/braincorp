# StockTrace 3D twin

The twin now builds its cart, totes, cases and shelf rack procedurally. The assembly is about 2.19 m wide, with a 0.59 m deep cart deck. The rack height and tray openings were sized around the cartons. All dimensions are placeholders. The retained CAD exports still ship for existing consumers. The twin imports none of them.

The cart presents two empty weighing platforms at reset. During the scripted restock, S1 receives an open tote and shows the engine's 2,500 g. The bay scan lights its indicator. Removal returns the reading to 0 g and sends one carton to the front of B3. A checked quantity of two shows two staggered cartons. The rack represents up to two cartons per bay, and the HUD gives the full observed count. The three check indicators read the engine's task status and recorded removal time.

## Handoff issues

| # | Issue | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Surface and empty-slot speckle | Fixed | Satin platforms, solid crates and cartons. The twin has no particle system. |
| 2 | Phone composition | Fixed | The 390 px overview favours the rack. LOADED frames the cart, and the camera follows the case during transfer. All six bay readouts stay in the stage. |
| 3 | Flat lighting | Fixed | Studio environment reflections, ACES tone mapping and one shadow-casting directional light distinguish polymer, cardboard, sheet metal and rubber. |
| 4 | Scale | Fixed | A floor reference marked 500 mm, 10 mm deck ticks and approximately 40 × 30 cm totes set the scale. |
| 5 | Contact | Fixed | Casters and rack feet meet the tiled floor. The shadow map and soft contact patches seat the equipment, totes and cartons. |
| 6 | Hollow tote slab | Fixed | Each tote has a base, thick side walls, hand openings, ribs, a rim and an identity plate. The weighing platform stays on the cart. |
| 7 | Bay readability | Fixed | Raised tray lips and printed bay IDs correspond to fixed HUD cells. Status and count remain readable while orbiting. |
| 8 | Fresh empty B3 | Fixed | The seed shows a green B3 lip, an empty shelf and “FRESH · empty”. Missing observations read “No sighting”. |
| 9 | Particle flight | Fixed | The case leaves the occupied task slot, passes in front of the rack and seats on the target tray. Verification immediately settles it, including on a slow frame. |
| 10 | Peripheral silhouette | Fixed | The monitor has a separate stand, bezel, glossy face and two labelled weighing channels. Visible in the desktop overview and cart composition. |
| 11 | Triangle classification | Fixed | Part constructors and a common rack pitch determine tray, label and landing positions. |
| 12 | Input and resilience | Fixed | Wheel zoom is disabled, orbit is bounded, and one-finger vertical scrolling is enabled. Quality can recover. Context restoration rebuilds the environment. The HUD updates with engine state. |
| 13 | Regression coverage | Fixed | The browser verifier samples rendered canvas pixels, checks both scale readouts during the script, checks mobile B3 bounds and inspects the offline canvas. Failed assertions set a failing exit code. |

## Visual review

The before and after folders each contain 22 viewport captures. Each has seed, LOADED, AT_BAY and VERIFIED at 390, 768, 1024 and 1440 CSS pixels, plus three flight frames at each extreme width. Captures replay the script's engine routes with pauses for inspection. The browser regression separately drives the public Play button.

The first four-width review exposed a wrapping LED label and a cropped rack upright. The next pass added a darker perforated rack back and a clearer floor scale. Reviewing it led to separate carton positions for a quantity of two and soft contact patches. On the third pass, verification could arrive during an unfinished flight under software rendering. The transfer now follows elapsed time and seats the carton when verification arrives.

## Payload and rendering

The lazy twin chunk is 525,072 bytes uncompressed, down from 599,666 bytes at the starting commit. The two new QR textures total 1,421 bytes. The complete static build is 4,857,848 bytes, a reduction of 72,462 bytes. These totals exclude the QA screenshots, which stay outside the public build. The renderer uses one 1024 × 1024 shadow map, shares repeated frame parts through instancing and skips scene draws when the visible view is settled. The debug handle exposes renderer counters and CPU submission time under `__twin.debug.metrics`.

Headless Chromium reported an Apple M1 Pro through ANGLE Metal. With a device pixel ratio of 1, the probe moved the camera slightly on each animation frame at the seed and collected 90 rendered frames per width. CPU times cover the twin's JavaScript and render submission. Frame intervals measure wall-clock time between sampled browser frames. GPU execution time was not instrumented.

| Viewport | Draw calls, median | Triangles, median | CPU median / p95 | Frame interval median / p95 |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900 | 46 | 4,982 | 0.6 / 1.0 ms | 8.3 / 9.2 ms |
| 390 × 844 on the same laptop | 40 | 4,530 | 0.4 / 0.6 ms | 8.3 / 9.2 ms |

At VERIFIED, the final 1440 px capture reported 54 draws and 5,230 triangles. The narrow 390 px capture reported 45 draws and 4,604 triangles. Counts come from `renderer.info.render` and vary with camera culling and the visible stock. The screenshot frame clock was held at approximately 13%, 50% and 84% for the final flight stills. Performance sampling used the ordinary browser clock.

## Verification

Install and build passed. The full suite passed 191/191. The 171 original tests from a67a5fb also passed in a separate invocation and their files are unchanged. The six public-build tests, including the banned-name scan, passed.

A separate browser probe removed the WebGL context, observed the fallback and six 2D bay cards, restored the context and observed drawing resume. Starting without WebGL also kept all six 2D cards. With reduced motion enabled, the full script passed all three checks without starting a flight. A wheel event over the canvas moved the page by 280 CSS pixels. A single emulated touch drag moved it by 97 CSS pixels. A controlled frame-clock test reduced the desktop pixel ratio from 2 to 1 and disabled directional shadows under sustained slow frames, then restored ratio 2 and shadows under fast frames. An offline 390 px run at device scale factor 2 used the 1.5 pixel-ratio cap, completed the whole script and recorded zero additional draws while scrolled offscreen.

The public browser verifier passed all 34 assertions and exited 0 against the static preview. This included a nonblank canvas, the loaded and verified HUD weights, the mobile B3 bounds and a rendered offline reload. The separate uploaded-photo detector stayed at its CDN loading step through the verifier’s four-minute wait. Its asynchronous error handler later tried to update the shelf status after navigation and logged a page error. Uploaded-photo inference remains unverified. That code is outside the twin change.

## Pitch-device review

Check the lower shelf lip, QR plate and floor ticks on the actual projector. Inspect the first lift and the approach to B3 on a physical phone, particularly the change of camera direction after the bay scan. Confirm scrolling and orbit feel comfortable in the target mobile browser. Measure frame pacing and thermal behaviour on the presentation laptop and phone. The short laptop measurements do not establish sustained frame rates on a physical phone, at higher pixel densities, or on the pitch projector.

The cart-focused phone pose intentionally crops the rack to give the tote enough pixels. The six bay readouts stay visible. The smallest printed part IDs are secondary to those readouts. The rig remains an unbuilt concept.
