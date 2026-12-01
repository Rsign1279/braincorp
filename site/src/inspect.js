import rules from "../../config/rules.json";
import { runMilestoneBar } from "../../app/lib/scenarios.mjs";
import { emit, store, subscribe } from "./store.js";

export function mountInspect() {
  const notes = document.getElementById("inspect-notes");
  notes.append(rulesCard(), protocolCard(), flashCard(), diagram());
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
  card.innerHTML = `<h3>Rules in force</h3>
    <ul>
      <li>Location trust: ${rules.r1MaxAgeMs / 60000} minutes, and the map revision must match.</li>
      <li>Lift: at least ${Math.round(rules.r5MinDropFraction * 100)}% of the tote, ${rules.r5StableSampleCount} samples inside ±${rules.r5StableWindowG} g.</li>
      <li>Shelf check: within ${rules.r6MaxAfterRemovalMs / 1000} seconds after the lift.</li>
      <li>Quantity: ${rules.r8TargetQty} closes, ${rules.r8PartialQty} stays partial.</li>
      <li>Empty scale: within ±${rules.scaleTareToleranceG} g of tare.</li>
    </ul>
    <p class="fine">These are the proposed defaults in the rules file. They are not a measured store policy.</p>`;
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
