# Public site build

The public site has three pages: the hero, Store operations (`#store`) and Hardware (`#hardware`). It is static. `npm run build` writes it to `dist/`, and `npm run preview` serves that folder.

## What runs where

| Piece | Where it lives | Notes |
| --- | --- | --- |
| Page and router | `web/site/index.html`, `web/site/main.js` | One entry, bundled with esbuild. Store operations and Hardware load on first visit and keep their state while you move between routes. Any other hash shows the hero. |
| Hero | `web/site/hero-stage.js`, `app/fx/shapes.js` | The original particle case. The shapes come from Rahul's `app/fx/shapes.js`. |
| Store operations | `web/store/*.js`, `web/autonomy/vision.js` | The 3D store, mission controls and the assistant. Its scenery media is in `web/public/store-media` and the greeting in `web/public/voice`. |
| Restock proof | `web/store/proof-sheet.js`, `web/autonomy/{view,scene,mission,map}.js` | Opens as a sheet over Store operations when the assistant runs the pitch restock. It is not a route. |
| Hardware | `web/hardware/*.js`, `cad/web/store_hardware.glb`, `cad/stl/mini/` | Exploded cart, parts list and STL downloads. |
| Styles | `web/site/site.css`, `web/store/style.css`, `web/store/proof.css`, `web/hardware/style.css` | Direction is in `DESIGN.md`. |
| Assistant backend | `api/store-agent.mjs`, `server/` | Unchanged. `npm run preview` serves it locally. |

## Not in the public site

Picker, Stocker, Twin view, Scenario runner, 3D Simulator, Shelf check, Simulation lab and Try to fool it are no longer built or linked. Their engine, data and tests stay (`app/lib/`, `data/`, `config/`, `web/public/*.json`, `tests/`), and `npm start` still runs Rahul's local app from `app/`. `dist/` ships no `app/`, `firmware/` or sample photos.

## Build

```
npm install
npm run build      # writes dist/ (index.html at the root)
npm run preview    # http://127.0.0.1:4173
npm test           # his tests plus ours
```

`scripts/verify-public.mjs` drives the hero, Store operations (including the restock proof sheet) and Hardware of a running build with Playwright (`npm i --no-save playwright`, or `PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs`). It is not part of `npm test`.

The build removes brand names from its output only and fails if any name in `banned-words.txt` is left. A service worker caches the shell after the first visit so the site opens offline.
