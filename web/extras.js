// Entry for the public build. It adds our tabs to Rahul's app without replacing any of it:
//  1. serves his /api/* from the in-browser engine (static-api.js), so app/ui.js runs unchanged;
//  2. registers three extra views (Shelf check, Simulation lab, Try to fool it) through the small hook in ui.js;
//  3. mounts the 3D twin, built from his CAD files, at the top of his Twin view.
import { installStaticApi } from "./static-api.js";
import { buildShelfRoot, wireShelf } from "./shelf.js";
import { buildLabRoot } from "./lab.js";
import { buildFoolRoot } from "./fool.js";

installStaticApi();

const roots = {};
function mountPersistent(name, main, build, wire) {
  let entry = roots[name];
  if (!entry) {
    entry = roots[name] = { el: build(), wired: false };
  }
  main.querySelector(`[data-ext="${name}"]`)?.replaceWith(entry.el);
  if (!entry.wired && wire) {
    entry.wired = true;
    wire(entry.el);
  }
}
const slot = (name) => `<div data-ext="${name}"></div>`;

globalThis.StockTraceViews = {
  shelf: { render: () => slot("shelf"), mount: (main) => mountPersistent("shelf", main, buildShelfRoot, wireShelf) },
  lab: { render: () => slot("lab"), mount: (main) => mountPersistent("lab", main, buildLabRoot) },
  fool: { render: () => slot("fool"), mount: (main) => mountPersistent("fool", main, buildFoolRoot) },
};

// ---- 3D twin card inside the Twin view ------------------------------------------------------------------

const twin = { card: null, api: null, loading: null, state: null };

function twinCard() {
  if (twin.card) return twin.card;
  const card = document.createElement("section");
  card.className = "card twin3d";
  card.innerHTML = `
    <h2>Twin view · 3D rig <span class="tag sim">SIMULATED</span> <span class="tag concept">CAD concept</span></h2>
    <p class="muted">The rig, totes and rack are the CAD export, with placeholder sizes until the real parts are measured. Weights, LEDs and bay freshness come from the same engine as the cards below.</p>
    <div class="twin3d-stage" id="twin3d-stage">
      <canvas id="twin3d-canvas" aria-label="Three-dimensional view of the StockTrace rig: a table with two totes on weighed slots S1 and S2, and a rack with bays A1 to B3."></canvas>
      <div class="twin3d-hud" id="twin3d-hud"></div>
      <p class="twin3d-fallback" role="status">The 3D view needs WebGL. The bay and cart cards below show the same state.</p>
    </div>
    <p class="twin3d-step" id="twin3d-step" role="status">Press play to run one scripted restock through the real engine.</p>
    <div class="row twin3d-controls">
      <button type="button" class="btn good" id="twin3d-play">Play the scripted restock</button>
      <button type="button" class="btn ghost" id="twin3d-reset">Reset</button>
      <button type="button" class="btn ghost" id="twin3d-cam">Reset camera</button>
    </div>
    <ul class="twin3d-key" aria-label="Legend">
      <li><i class="k amber"></i>Stale sighting (A2, before the endcap moved)</li>
      <li><i class="k lav"></i>Case in transit or placed, not yet checked</li>
      <li><i class="k green"></i>Fresh check at B3</li>
    </ul>`;
  twin.card = card;
  card.querySelector("#twin3d-play").addEventListener("click", playScript);
  card.querySelector("#twin3d-reset").addEventListener("click", async () => {
    await api("/api/reset");
    setStep("Reset to the seeded task. Nothing is on the scale.");
  });
  card.querySelector("#twin3d-cam").addEventListener("click", () => twin.api?.resetCamera());
  return card;
}

const api = async (path, body) => {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = await res.json();
  await globalThis.StockTraceUI?.refresh?.();
  return json;
};
const setStep = (text) => { const el = document.getElementById("twin3d-step"); if (el) el.textContent = text; };
const wait = (ms) => new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? Math.min(ms, 500) : ms));

let playing = false;
async function playScript() {
  if (playing) return;
  const mode = twin.state?.hardware?.mode ?? "SIMULATED";
  if (mode !== "SIMULATED") {
    setStep(`The scripted restock is simulated. A cart is connected (${mode}), so it will not run.`);
    return;
  }
  playing = true;
  const button = document.getElementById("twin3d-play");
  button.disabled = true;
  const steps = [
    ["Reset the seeded task.", () => api("/api/reset"), 900],
    ["Claim the task.", () => api("/api/claim"), 1100],
    ["Scan the wrong tote, T02.", () => api("/api/scan", { payload: "ST:TOTE:T02", source: "sim" }), 1500],
    ["Scan the right tote, T01.", () => api("/api/scan", { payload: "ST:TOTE:T01", source: "sim" }), 1100],
    ["Scan the case, DEMO-CEREAL.", () => api("/api/scan", { payload: "ST:SKU:DEMO-CEREAL", source: "sim" }), 1100],
    ["Put T01 on slot S1. The scale reads its weight.", () => api("/api/place", { slot: "S1", toteId: "T01" }), 2200],
    ["Scan bay B3. The S1 cart LED lights.", () => api("/api/scan", { payload: "ST:BAY:B3", source: "sim" }), 2000],
    ["Lift T01 off S1. The weight drops.", () => api("/api/remove", { slot: "S1", dropFraction: 1 }), 3200],
    ["Fresh shelf check at B3, quantity 2.", () => api("/api/shelf-check", { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, skuDecoded: true, bayDecoded: true }), 1500],
  ];
  try {
    for (const [i, [label, run, pause]] of steps.entries()) {
      setStep(`Step ${i + 1} of ${steps.length}. ${label}`);
      const out = await run();
      const msg = out?.message || out?.state?.message;
      if (msg) setStep(`Step ${i + 1} of ${steps.length}. ${label} Engine says: ${msg}`);
      await wait(pause);
    }
    const final = await (await fetch("/api/state")).json();
    setStep(`Done. Task status ${final.restockTask.status}. The scale, tote lift and shelf check were SIMULATED.`);
  } finally {
    playing = false;
    button.disabled = false;
  }
}

async function mountTwin(main, state) {
  twin.state = state;
  const card = twinCard();
  if (card.parentElement !== main) main.prepend(card);
  if (!twin.api && !twin.loading) {
    const canvas = card.querySelector("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) {
      card.querySelector(".twin3d-stage").classList.add("twin3d-failed");
      return;
    }
    twin.loading = import("./twin3d.js").then((mod) => {
      twin.api = mod.createTwin(card.querySelector(".twin3d-stage"));
      twin.api.update(state);
      globalThis.__twin = twin.api;
    }).catch((err) => {
      card.querySelector(".twin3d-stage").classList.add("twin3d-failed");
      console.warn("3D twin failed to start:", err.message);
    });
  }
  twin.api?.update(state);
}

globalThis.StockTraceHooks = {
  afterRender(view, main, state) {
    if (view === "twin") mountTwin(main, state);
  },
};

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
