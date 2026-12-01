import rules from "../../config/rules.json";
import { DEFAULT_ASSUMPTIONS } from "../../app/lib/sim-lab.mjs";
import { runMilestoneBar } from "../../app/lib/scenarios.mjs";
import { emit, store, subscribe } from "./store.js";

export function mountInspect() {
  const notes = document.getElementById("inspect-notes");
  notes.append(diagram(), rulesCard(), testCard(), visionCard(), labCard(), protocolCard(), limitsCard(), flashCard());
  document.getElementById("run-bar").addEventListener("click", () => {
    const out = document.getElementById("bar-result");
    out.textContent = "Running 10 scripted restocks on the simulated cradle…";
    window.setTimeout(() => {
      const result = runMilestoneBar(store.engine);
      const passed = result.rows.filter((row) => row.pass_fail === "PASS").length;
      emit();
      out.textContent = `Live this click, simulated hardware. ${passed} of ${result.rows.length} passed. False closes: ${result.closedWhenShouldNot.length}.`;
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

function card(title, tag) {
  const el = document.createElement("article");
  const h = document.createElement("h3");
  h.textContent = title;
  if (tag) {
    const span = document.createElement("span");
    span.className = `tag ${tag.toLowerCase()}`;
    span.textContent = tag;
    h.append(span);
  }
  el.append(h);
  return el;
}

function facts(rows) {
  const dl = document.createElement("dl");
  for (const [name, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = name;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }
  return dl;
}

function note(text) {
  const p = document.createElement("p");
  p.className = "fine";
  p.textContent = text;
  return p;
}

function rulesCard() {
  const el = card("Rules in force", "Proposed");
  const table = document.createElement("table");
  const rows = [
    ["Location trust", `${rules.r1MaxAgeMs / 60000} minutes and a matching map revision`],
    ["Lift", `At least ${Math.round(rules.r5MinDropFraction * 100)}% of the tote, ${rules.r5StableSampleCount} samples within ±${rules.r5StableWindowG} g`],
    ["Shelf check", `Within ${rules.r6MaxAfterRemovalMs / 1000} seconds after the lift`],
    ["Quantity", `${rules.r8TargetQty} closes the task, ${rules.r8PartialQty} stays partial`],
    ["Empty scale", `Within ±${rules.scaleTareToleranceG} g of tare`],
  ];
  table.innerHTML = "<tbody></tbody>";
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
  el.append(table, note("Defaults from the rules file. Not a measured store policy."));
  return el;
}

function testCard() {
  const el = card("Last test run", "Recorded");
  const body = note("Loading the recorded count…");
  el.append(body);
  fetch("/test-run.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || data.kind !== "RECORDED") {
        body.textContent = "No recorded test count is published.";
        return;
      }
      body.replaceWith(facts([
        ["Passed", `${data.passed} of ${data.total}`],
        ["Failed", String(data.failed)],
        ["Command", data.command],
        ["Recorded", data.recordedAt],
      ]));
    })
    .catch(() => {
      body.textContent = "The recorded test count could not be read.";
    });
  return el;
}

function visionCard() {
  const el = card("Shelf detector, held-out test", "Live");
  const body = note("Loading the published measurement…");
  el.append(body);
  fetch("/model-eval.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || data.kind !== "LIVE") {
        body.textContent = "No held-out detector measurement is published.";
        return;
      }
      const parts = [
        facts([
          ["Found", `${data.found}/${data.imagesWithProduct} images with the product`],
          ["False positives", `${data.falsePositives}/${data.imagesWithoutProduct} images without it`],
          ["Time per image", `${data.latencyAvgMs} ms average, ${data.warmupMs} ms warmup`],
          ["Run on", `${data.runtime} runtime, ${data.device}, ${data.dtype}`],
          ["Setting", `“${data.query}”, threshold ${data.threshold}, ${data.tile ? "overlapping tiles" : "full frame"}`],
          ["Chosen on", `seed ${data.validationSeed}, ${data.validationSize} images`],
          ["Scored once on", `seed ${data.seed}, ${data.sampleSize} images`],
        ]),
        note(`${data.rule || ""} ${data.note || ""}`.trim()),
      ];
      body.replaceWith(...parts);
    })
    .catch(() => {
      body.textContent = "The published measurement could not be read.";
    });
  return el;
}

function labCard() {
  const el = card("Lab assumptions", "Simulated");
  const a = DEFAULT_ASSUMPTIONS;
  el.append(
    facts([
      ["Seed, trials", `${a.seed}, ${a.trials}`],
      ["Wrong tote", String(a.pWrongTote)],
      ["Lookalike", String(a.pLookalike)],
      ["Short lift", String(a.pPartialLift)],
      ["Dropped reading", String(a.pHardwareDrop)],
      ["Wrong bay", String(a.pMisplacedBay)],
      ["Shelf miss", String(a.pShelfMiss)],
      ["Shelf false pass", String(a.pShelfFalsePass)],
    ]),
    note("Scan-only closes every trial. Three-check closes only when code, lift, bay, and shelf agree. These rates are assumptions, not store measurements."),
  );
  return el;
}

function protocolCard() {
  const el = card("What the code checks");
  el.insertAdjacentHTML("beforeend", `<ul>
    <li>Codes start with ST:. A tote, a product, and a bay each have their own.</li>
    <li>Weight never names the product. A lookalike with the same mass is still the wrong product.</li>
    <li>The local demo can talk to a cart over USB serial. This page does not open a port, so the badge stays simulated.</li>
  </ul>`);
  return el;
}

function limitsCard() {
  const el = card("Limits");
  el.insertAdjacentHTML("beforeend", `<ul>
    <li>The shelf photos are generated, not pictures from a store.</li>
    <li>A miss keeps the restock open. A box in the wrong bay does not close it.</li>
    <li>If the detector fails to load, this page does not invent boxes.</li>
    <li>The aisle, robot, picker, and scale readout are simulated.</li>
    <li>The cart has not been built or flashed.</li>
    <li>No partnership, endorsement, or deployment is claimed.</li>
  </ul>`);
  return el;
}

function flashCard() {
  const el = card("Flashing a real cart later", "Proposed");
  el.insertAdjacentHTML("beforeend", `<ol>
    <li>Read the wiring notes in the repo. They are not part of this site.</li>
    <li>Flash the cradle sketch over USB, then start the local demo and use Connect cart.</li>
    <li>Until a hello line arrives, treat the run as simulated.</li>
  </ol>
  <p class="fine">Nothing in this project has been flashed.</p>`);
  return el;
}

function diagram() {
  const el = card("How the pieces sit");
  el.insertAdjacentHTML("beforeend", `
    <svg viewBox="0 0 640 220" role="img" aria-label="Browser page, rules engine, shelf detector, twin, lab, and an unflashed cart.">
      <rect x="16" y="24" width="140" height="54" rx="6"></rect>
      <text x="86" y="56">Page</text>
      <rect x="180" y="24" width="150" height="54" rx="6"></rect>
      <text x="255" y="56">Rules engine</text>
      <rect x="354" y="16" width="130" height="40" rx="6"></rect>
      <text x="419" y="42">Detector</text>
      <rect x="354" y="64" width="130" height="40" rx="6"></rect>
      <text x="419" y="90">Recorded</text>
      <rect x="508" y="24" width="116" height="54" rx="6"></rect>
      <text x="566" y="48">Twin</text>
      <text x="566" y="66">simulated</text>
      <rect x="180" y="120" width="150" height="48" rx="6"></rect>
      <text x="255" y="150">Lab</text>
      <rect x="354" y="120" width="270" height="48" rx="6"></rect>
      <text x="489" y="142">Cart firmware</text>
      <text x="489" y="158">proposed, not flashed</text>
    </svg>
    <p class="fine">The detector is live only after weights load in this browser. Recorded is the precomputed sample fallback.</p>`);
  return el;
}
