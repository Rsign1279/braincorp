import rules from "../../config/rules.json";
import { DEFAULT_ASSUMPTIONS } from "../../app/lib/sim-lab.mjs";
import { runMilestoneBar } from "../../app/lib/scenarios.mjs";
import { emit, store, subscribe } from "./store.js";

export function mountInspect() {
  const notes = document.getElementById("inspect-notes");
  notes.append(diagram(), rulesCard(), protocolCard(), testCard(), labCard(), visionCard(), limitsCard(), flashCard());
  document.getElementById("run-bar").addEventListener("click", () => {
    const out = document.getElementById("bar-result");
    out.textContent = "Running 10 scripted restocks on the simulated cradle…";
    window.setTimeout(() => {
      const result = runMilestoneBar(store.engine);
      const passed = result.rows.filter((row) => row.pass_fail === "PASS").length;
      emit();
      out.textContent = `LIVE this click, SIMULATED hardware. ${passed} of ${result.rows.length} passed. False closes flagged by the harness: ${result.closedWhenShouldNot.length}. Each run includes the wrong tote, then continues. The console now shows the last run.`;
    }, 30);
  });
  subscribe(() => renderLog());
}

function renderLog() {
  const list = document.getElementById("event-log");
  const events = store.engine.getState().events ?? [];
  list.replaceChildren();
  const slice = events.slice(-12);
  if (!slice.length) {
    const item = document.createElement("li");
    item.textContent = "No events yet. Play the story or run the bar.";
    list.append(item);
    return;
  }
  for (const event of slice) {
    const item = document.createElement("li");
    const accepted = event.accepted === false ? "rejected" : "accepted";
    item.textContent = `${event.type || "event"} · ${event.state || ""} · ${accepted}${event.message ? ` · ${event.message}` : ""}`;
    list.append(item);
  }
}

function rulesCard() {
  const card = document.createElement("article");
  const table = document.createElement("table");
  const rows = [
    ["Location trust", `${rules.r1MaxAgeMs / 60000} minutes, and the map revision must match.`],
    ["Lift", `At least ${Math.round(rules.r5MinDropFraction * 100)}% of the tote, ${rules.r5StableSampleCount} samples inside ±${rules.r5StableWindowG} g.`],
    ["Shelf check", `Within ${rules.r6MaxAfterRemovalMs / 1000} seconds after the lift.`],
    ["Quantity", `${rules.r8TargetQty} closes the task. ${rules.r8PartialQty} stays partial.`],
    ["Empty scale", `Within ±${rules.scaleTareToleranceG} g of tare.`],
  ];
  table.innerHTML = "<caption>Rules in force</caption><tbody></tbody>";
  const body = table.querySelector("tbody");
  for (const [name, detail] of rows) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = name;
    const td = document.createElement("td");
    td.textContent = detail;
    tr.append(th, td);
    body.append(tr);
  }
  const note = document.createElement("p");
  note.className = "fine";
  note.textContent = "These are the proposed defaults in the rules file. They are not a measured store policy.";
  const title = document.createElement("h3");
  title.textContent = "Rules in force";
  card.append(title, table, note);
  return card;
}

function testCard() {
  const card = document.createElement("article");
  const title = document.createElement("h3");
  title.textContent = "Last recorded test run";
  const body = document.createElement("p");
  body.textContent = "Loading the recorded count…";
  card.append(title, body);
  fetch("/test-run.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || data.kind !== "RECORDED") {
        body.textContent = "No recorded test count is published.";
        return;
      }
      body.textContent = `RECORDED. ${data.passed} passed, ${data.failed} failed, ${data.total} tests. Command: ${data.command}. Recorded ${data.recordedAt}.`;
    })
    .catch(() => {
      body.textContent = "The recorded test count could not be read.";
    });
  return card;
}

function labCard() {
  const card = document.createElement("article");
  const title = document.createElement("h3");
  title.textContent = "How the lab is run";
  const body = document.createElement("p");
  const a = DEFAULT_ASSUMPTIONS;
  body.textContent = `SIMULATED. A seeded generator (seed ${a.seed}) draws ${a.trials} restocks. Each trial can include a wrong tote (${a.pWrongTote}), a lookalike (${a.pLookalike}), a short lift (${a.pPartialLift}), a dropped reading (${a.pHardwareDrop}), a wrong bay (${a.pMisplacedBay}), a missed shelf (${a.pShelfMiss}), or a shelf false pass (${a.pShelfFalsePass}). Scan-only closes every trial. Three-check closes only when identity, lift, bay, and shelf agree. The form on the lab page edits these assumptions and reruns the same function. The rates are not store measurements.`;
  card.append(title, body);
  return card;
}

function visionCard() {
  const card = document.createElement("article");
  const title = document.createElement("h3");
  title.textContent = "How the shelf detector was measured";
  const body = document.createElement("p");
  body.textContent = "Loading the published measurement…";
  card.append(title, body);
  fetch("/model-eval.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || data.kind !== "LIVE") {
        body.textContent = "No held-out detector measurement is published.";
        return;
      }
      body.textContent = `LIVE measurement, recorded here. Open-vocabulary detector, ${data.runtime} runtime, ${data.device}, ${data.dtype}. Query “${data.query}”. Threshold ${data.threshold}. ${data.tile ? "Overlapping tiles." : "Full frame."} Validation seed ${data.validationSeed}, ${data.validationSize} images, used only to choose the query, tiling, and threshold. Test seed ${data.seed}, ${data.sampleSize} images, scored once: ${data.found}/${data.imagesWithProduct} found, ${data.falsePositives} false positives on ${data.imagesWithoutProduct} images without the product. Average ${data.latencyAvgMs} ms per image, warmup ${data.warmupMs} ms, on that desktop CPU. ${data.rule || ""} ${data.note || ""}`;
    })
    .catch(() => {
      body.textContent = "The published measurement could not be read.";
    });
  return card;
}

function limitsCard() {
  const card = document.createElement("article");
  card.innerHTML = `<h3>Limits</h3>
    <ul>
      <li>The shelf photos are generated. They are not pictures from a store.</li>
      <li>The query, tiling, and threshold were chosen on a separate validation seed, then the test seed was scored once.</li>
      <li>A miss keeps the restock open. A box on the wrong bay does not close it.</li>
      <li>A phone camera works only after permission. If the detector fails to load, this page does not invent boxes.</li>
      <li>The aisle, the robot, the picker, and the scale readout are simulated.</li>
      <li>The cart in the drawings has not been built or flashed. This page does not open a USB port.</li>
      <li>No partnership, endorsement, or deployment is claimed.</li>
    </ul>`;
  return card;
}

function protocolCard() {
  const card = document.createElement("article");
  card.innerHTML = `<h3>What the code actually checks</h3>
    <p>Codes use an ST: prefix. A tote, a product, and a bay each have their own. A location sign does not prove the bay.</p>
    <p>Weight never names the product. A lookalike with almost the same mass is still the wrong product.</p>
    <p>The local demo can speak newline-delimited JSON to a cart at 115200 baud. This public page does not open a port. Until a cart answers, the badge stays simulated.</p>
    <p>Shelf lights, if a future build adds them, are a guide. They are not evidence.</p>`;
  return card;
}

function flashCard() {
  const card = document.createElement("article");
  card.innerHTML = `<h3><span class="tag proposed">Proposed</span> Flashing a real cart later</h3>
    <ol>
      <li>Read the wiring notes in the repo. They are not part of this site, and they name the bench parts.</li>
      <li>Install a board toolchain on the bench computer.</li>
      <li>Open the cradle sketch and flash it over USB.</li>
      <li>Start the local demo and use Connect cart.</li>
      <li>Until a hello line arrives, treat the run as simulated.</li>
    </ol>
    <p class="fine">Nothing in this project has been flashed. CAD and firmware are drawings and source.</p>`;
  return card;
}

function diagram() {
  const card = document.createElement("article");
  card.innerHTML = `<h3>How the pieces sit</h3>
    <svg viewBox="0 0 640 220" role="img" aria-label="Browser page, rules engine, shelf detector, twin, lab, and an unflashed cart.">
      <rect x="16" y="24" width="140" height="54" rx="8"></rect>
      <text x="86" y="56">Page</text>
      <rect x="180" y="24" width="150" height="54" rx="8"></rect>
      <text x="255" y="56">Rules engine</text>
      <rect x="354" y="16" width="130" height="40" rx="8"></rect>
      <text x="419" y="42">Detector</text>
      <rect x="354" y="64" width="130" height="40" rx="8"></rect>
      <text x="419" y="90">Recorded</text>
      <rect x="508" y="24" width="116" height="54" rx="8"></rect>
      <text x="566" y="48">Twin</text>
      <text x="566" y="66">simulated</text>
      <rect x="180" y="120" width="150" height="48" rx="8"></rect>
      <text x="255" y="150">Lab</text>
      <rect x="354" y="120" width="270" height="48" rx="8"></rect>
      <text x="489" y="142">Cart firmware</text>
      <text x="489" y="158">proposed, not flashed</text>
    </svg>
    <p class="fine">The detector box is live only after weights load in this browser. The recorded box is the precomputed sample fallback. The lab is a separate simulation with editable assumptions.</p>`;
  return card;
}
