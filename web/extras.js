// Entry for the public build. It adds our tabs to Rahul's app without replacing any of it:
//  1. serves his /api/* from the in-browser engine (static-api.js), so app/ui.js runs unchanged;
//  2. registers extra public views through the small hook in ui.js;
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

const immersive = new Set(["autonomy", "store", "hardware"]);
let focusAfterNavigation;
document.addEventListener("click", event => {
  const link = event.target.closest?.("a[href^='#']");
  if (event.detail === 0 && link && !link.closest("#tabs") && immersive.has(link.hash.slice(1)) && link.hash !== location.hash) {
    focusAfterNavigation = link.hash.slice(1);
  }
});

function lazyView(name, title, load) {
  let content;
  let pending;
  function attach(main) {
    const placeholder = main.querySelector(`[data-ext="${name}"]`);
    if (!placeholder) return;
    if (content) {
      placeholder.replaceWith(content);
      content.resumeRendering?.();
      if (focusAfterNavigation === name) {
        focusAfterNavigation = undefined;
        const heading = content.querySelector("h2");
        heading?.setAttribute("tabindex", "-1");
        heading?.focus({ preventScroll: true });
      }
      return;
    }
    pending ??= load().then(build => {
      content = build();
      attach(main);
    }).catch(error => {
      pending = null;
      console.warn(`${title} failed to load:`, error.message);
      const el = main.querySelector(`[data-ext="${name}"]`);
      if (el) el.textContent = `${title} could not load. Reload the page to try again.`;
    });
  }
  return {
    render: () => `<p data-ext="${name}" role="status">Loading ${title.toLowerCase()}…</p>`,
    mount: attach,
    pause: () => content?.pauseRendering?.(),
  };
}

globalThis.StockTraceViews = {
  autonomy: lazyView("autonomy", "3D simulator", () => import("./autonomy/view.js").then(x => x.buildAutonomy)),
  store: lazyView("store", "Store operations", () => import("./store/view.js").then(x => x.buildStore)),
  hardware: lazyView("hardware", "Hardware inspector", () => import("./hardware/view.js").then(x => x.buildHardwareView)),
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
    <h2>Cart and rack</h2>
    <p class="muted twin3d-note">Concept drawn from our CAD. Nothing is built, and the dimensions are placeholders. Weights, cart LEDs and bay states come from the engine, the same as the readings below.</p>
    <div class="twin3d-stage" id="twin3d-stage">
      <canvas id="twin3d-canvas" aria-label="Three-dimensional view of the StockTrace cart: a table with two totes on weighed slots S1 and S2, and a rack with bays A1 to B3."></canvas>
      <div class="twin3d-hud" id="twin3d-hud"></div>
      <p class="twin3d-fallback" role="status">This browser could not start WebGL, so the 3D view is off. The bay and cart readings below show the same state.</p>
    </div>
    <div class="twin3d-checks" aria-label="Restock checks">
      <span>QR identity</span><span>Weight drop</span><span>Shelf check</span>
    </div>
    <div class="twin3d-controls">
      <div class="row">
        <button type="button" class="btn good" id="twin3d-play">Play the scripted restock</button>
        <button type="button" class="btn ghost" id="twin3d-reset">Reset</button>
        <button type="button" class="btn ghost" id="twin3d-cam">Reset camera</button>
      </div>
      <p class="twin3d-step" id="twin3d-step" role="status">Press play to run one restock through the engine, step by step.</p>
    </div>
    <ul class="twin3d-key" aria-label="Bay colours">
      <li><i class="k amber"></i>Stale sighting at A2, from before the endcap moved</li>
      <li><i class="k lav"></i>Case placed, not yet checked</li>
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
    setStep(`The scripted restock is simulated. A cart is connected (${mode.toLowerCase()}), so it will not run.`);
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
    setStep(`Done. Task status ${final.restockTask.status}. The scale, tote lift and shelf check were simulated.`);
  } finally {
    playing = false;
    button.disabled = false;
  }
}

async function mountTwin(main, state) {
  twin.state = state;
  const card = twinCard();
  const task = state.restockTask;
  const passed = [task.status === "AT_BAY" || task.removalAt != null, task.removalAt != null, task.status === "VERIFIED"];
  card.querySelectorAll(".twin3d-checks span").forEach((el, i) => {
    const result = passed[i] ? "Passed" : "Waiting";
    el.dataset.result = result;
    el.setAttribute("aria-label", el.textContent + " — " + result);
  });
  if (card.parentElement !== main) main.prepend(card);
  if (!twin.api && !twin.loading) {
    twin.loading = import("./twin3d.js").then((mod) => {
      twin.api = mod.createTwin(card.querySelector(".twin3d-stage"));
      twin.api.update(twin.state);
      globalThis.__twin = twin.api;
    }).catch((err) => {
      card.querySelector(".twin3d-stage").classList.add("twin3d-failed");
      console.warn("3D twin failed to start:", err.message);
    });
  }
  twin.api?.update(state);
}

const VIEW_COPY = {
  autonomy: ["3D Simulator", ""],
  store: ["Store Operations", ""],
  hardware: ["Hardware", ""],
  picker: ["Picker", "Where the case was last seen, which sighting is stale, and where to look now."],
  stocker: ["Stocker", "Claim the task, scan the tote and the bay, put the tote on the cart, then confirm the count on the shelf."],
  twin: ["Twin view", "The cart, the rack and the bays, with the weights and lights the engine reports."],
  runner: ["Scenario runner", "Run the scripted milestone, the 10-run bar, or a single test card."],
  shelf: ["Shelf check", "Test a shelf photo against the task. A box has to be found before the check can close."],
  lab: ["Simulation lab", "Seeded faults over many trials: how often each policy closes a restock it should have held open."],
  fool: ["Try to fool it", "Pick a mistake a stocker could make and see whether the checks hold."],
};

// One plain sentence per view about what is simulated. Views whose own sections already say it have none.
const VIEW_NOTE = {
  picker: "This view replays simulated observations from a seeded aisle, not live store data.",
  stocker: "This section uses simulated hardware, so the shortcut, place and lift buttons stand in for a real cart.",
  twin: "The aisle and the cart in this view are simulated.",
  runner: "Every run here is simulated, including the weights and the lights.",
  fool: "The mistakes are simulated, and the verdicts come from the real rules engine.",
};

function frame(view) {
  const previous = document.body.dataset.currentView;
  if (previous !== view) globalThis.StockTraceViews[previous]?.pause?.();
  if (immersive.has(view)) document.body.classList.remove("on-landing");
  document.body.dataset.currentView = view;
  const [title, lede] = VIEW_COPY[view] ?? VIEW_COPY.twin;
  const t = document.getElementById("view-title");
  const l = document.getElementById("view-lede");
  if (t) t.textContent = title;
  if (l) l.textContent = lede;
  document.title = `${title} - StockTrace`;
  document.getElementById("live-qr")?.toggleAttribute("hidden", view !== "stocker");
  const note = document.getElementById("honesty");
  if (note) {
    note.textContent = VIEW_NOTE[view] ?? "";
    note.hidden = !VIEW_NOTE[view];
  }
}

globalThis.StockTraceHooks = {
  afterRender(view, main, state) {
    frame(view);
    if (view === "twin") mountTwin(main, state);
  },
};

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

{
  const sync = () => {
    const c = document.getElementById("console");
    if (c) document.body.classList.toggle("on-landing", !immersive.has(document.body.dataset.currentView) && scrollY + innerHeight * 0.4 < c.offsetTop);
  };
  addEventListener("scroll", sync, { passive: true });
  addEventListener("resize", sync);
  addEventListener("load", sync);
}
