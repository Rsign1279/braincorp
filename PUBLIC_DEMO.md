# Public demo build

The public demo is Rahul's app (`app/`), served as static files, with three extra tabs and a 3D view added next to his four. It is one product with one look. His files are not forked or restyled.

## What runs where

| Piece | Where it lives | Notes |
| --- | --- | --- |
| Picker, Stocker, Twin view, Scenario runner, landing | `app/index.html`, `app/ui.js`, `app/styles.css`, `app/fx/*` | His files. `ui.js` has one small additive hook (see below). |
| Engine, rules, scenarios | `app/lib/*.mjs` | His modules, unchanged. In the static build they run in the browser. |
| `/api/*` in the static build | `web/static-api.js` | Replaces `fetch` for same-origin `/api/*` and calls his `handleApi` with the same engine. `npm start` still uses his Node server. |
| Shelf check (samples, your own photo, the recorded model result) | `web/shelf.js`, `app/lib/shelf-vision.mjs`, `app/lib/shelf-samples.mjs` | Our code, his section styles. |
| Simulation lab | `web/lab.js`, `app/lib/sim-lab.mjs` | |
| Try to fool it | `web/fool.js`, `app/lib/fool.mjs` | |
| 3D twin | `web/twin3d.js` | Built from his `cad/web/*` and the helpers in `app/fx/shapes.js`. |
| Theme layer | `web/theme.css` | Loaded after `app/styles.css`. Adds the two typefaces and sets the final type, spacing and layout. All rules are scoped `body.fx`. Direction is in `DESIGN.md`. |
| Our styles | `web/extras.css` | Styles for our tabs and the chrome around the 3D card. |

## The hook in `app/ui.js`

`ui.js` looks for `globalThis.StockTraceViews[name] = { render(state), mount(el, state) }` when it picks a view, for `StockTraceHooks.afterRender(view, main, state)` after each render, and exposes `StockTraceUI.refresh()`. Without `web/extras.js` loaded, his app behaves exactly as before.

## Build

```
npm install
npm run build      # writes dist/ (index.html at the root)
npm run preview    # http://127.0.0.1:4173
npm test           # his tests plus ours
```

`scripts/build-public.mjs` copies `app/` as it is, bundles `web/extras.js` with esbuild, copies `cad/web` and `firmware/host` (his app imports the serial protocol), and writes a service worker so the demo opens offline after the first visit. `pitch/`, `qa/`, `firmware/` (except `host`), the rest of `cad/` and all tests are not shipped.

## Theme and copy

The site-cleanup pass edited the presentation of `app/index.html`, `app/styles.css` and `app/ui.js` directly (no tags, pills, eyebrow labels, uppercase micro-labels, gradients or glows; sentence case; the aisle bays are a table). Engine and rules code in `app/lib` is untouched. The build loads `web/theme.css` after his stylesheet and applies a few small, exact-match copy edits to the copies in `dist/` (`INDEX_COPY` in `scripts/build-public.mjs`). The 3D card in `web/extras.js` carries its plain-sentence copy in the source. If one of those strings is missing the build fails, so a change cannot slip through silently. Fonts are self-hosted from `dist/web/fonts/` (Archivo and Atkinson Hyperlegible Next; both SIL OFL 1.1, licenses shipped next to the files).

## Brand names

The repo source keeps the original wording. The build replaces the brand names in the output only (`SCRUB` in `scripts/build-public.mjs`), then scans every output file against `banned-words.txt` and fails if any remain. `tests/banned-words.test.mjs` builds a fresh `dist` in a temp folder and scans that, text files and PNG pixels. It does not scan the source.

The store sandbox uses Walmart wayfinding to match the requested setting. Its floor plan, inventory, people, and actions represent a simulation.

## Honesty

What is simulated, live, recorded, proposed or only a concept is stated in plain sentences, at most one per section (see `DESIGN.md`). The recorded model result (12/12 found, 4/12 false positives, about 28 s per image on a CPU) is replayed from `web/public/model-eval.json`. It was measured on generated shelf images, not store photos. The live detector runs in the visitor's browser and downloads its weights from a public CDN when asked.

## Optional browser check

`scripts/verify-public.mjs` drives every tab of a running build with Playwright (`npm i --no-save playwright`, then `npm run build && npm run preview` in another terminal). It is not part of `npm test`.
