import { DEFAULT_ASSUMPTIONS, runComparison } from "../app/lib/sim-lab.mjs";

const GROUPS = [
  ["Run", [
    ["trials", "Trials", 200, 20000, 1],
    ["seed", "Seed", 0, 99999999, 1],
  ]],
  ["Mistakes a stocker makes, chance per restock", [
    ["pWrongTote", "Wrong tote", 0, 1, 0.01],
    ["pLookalike", "Lookalike item", 0, 1, 0.01],
    ["pPartialLift", "Partial lift", 0, 1, 0.01],
    ["pMisplacedBay", "Misplaced bay", 0, 1, 0.01],
  ]],
  ["Faults in the checks themselves", [
    ["pHardwareDrop", "Hardware drop", 0, 1, 0.01],
    ["pShelfMiss", "Shelf miss on a good restock", 0, 1, 0.01],
    ["pShelfFalsePass", "Shelf accepts a wrong bay", 0, 1, 0.01],
  ]],
];
const FIELDS = GROUPS.flatMap(([, fields]) => fields);

const pct = (rate) => `${(rate * 100).toFixed(1)}%`;

export function buildLabRoot() {
  const root = document.createElement("div");
  root.className = "grid ext-view";
  root.innerHTML = `
    <section class="card">
      <h2>Assumptions <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">Each trial is one restock with a seeded set of faults. The rates are assumptions, not a store measurement. Change one and the run repeats.</p>
      <form id="lab-form" class="lab-form"></form>
      <div class="row" style="margin-top:20px"><button type="button" class="btn good" id="lab-run">Run again</button></div>
    </section>
    <div class="grid cols-2">
      <section class="card"><h2>False closes</h2><div id="lab-chart"></div></section>
      <section class="card"><h2>First trials of this run</h2><div id="lab-table"></div></section>
    </div>
    <section class="card"><h2>Build record <span class="tag recorded">RECORDED</span></h2><p class="muted" id="lab-record">Loading the recorded test run…</p></section>`;

  const form = root.querySelector("#lab-form");
  for (const [legend, fields] of GROUPS) {
    const set = document.createElement("fieldset");
    const title = document.createElement("legend");
    title.textContent = legend;
    set.append(title);
    for (const [key, label, min, max, step] of fields) {
      const wrap = document.createElement("label");
      wrap.className = "field";
      wrap.textContent = label;
      const input = document.createElement("input");
      input.type = "number";
      input.name = key;
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(DEFAULT_ASSUMPTIONS[key]);
      wrap.append(input);
      set.append(wrap);
    }
    form.append(set);
  }
  const read = () => Object.fromEntries(FIELDS.map(([key]) => [key, form.elements[key].value]));
  root.querySelector("#lab-run").addEventListener("click", () => draw(root, read()));
  form.addEventListener("change", () => draw(root, read()));
  form.addEventListener("submit", (ev) => ev.preventDefault());
  draw(root, DEFAULT_ASSUMPTIONS);

  fetch("/web/test-run.json").then((res) => res.json()).then((run) => {
    root.querySelector("#lab-record").textContent =
      `${run.passed} of ${run.total} automated tests passed (${run.failed} failed) on ${run.recordedAt.slice(0, 10)}. Command: ${run.command}. This is a recorded run from the build machine. It is not re-run in your browser.`;
  }).catch(() => {
    root.querySelector("#lab-record").textContent = "No recorded test run is published with this build.";
  });
  return root;
}

function draw(root, input) {
  const result = runComparison(input);
  const chart = root.querySelector("#lab-chart");
  chart.innerHTML = `
    <table class="data">
      <thead><tr><th>Policy</th><th class="num">False closes</th><th class="num">Rate</th></tr></thead>
      <tbody>
        <tr class="bad"><th scope="row">Scan only</th><td class="num">${result.scanOnly.falseClosed} / ${result.trials}</td><td class="num">${pct(result.scanOnly.falseCloseRate)}</td></tr>
        <tr class="ok"><th scope="row">Three-check</th><td class="num">${result.threeCheck.falseClosed} / ${result.trials}</td><td class="num">${pct(result.threeCheck.falseCloseRate)}</td></tr>
      </tbody>
    </table>
    <p class="muted" style="margin-top:12px"><span class="tag sim">SIMULATED</span> Seed ${result.seed}. ${result.trials} trials, ${result.correct} with no fault. Three-check left ${result.threeCheck.falseOpen} good restocks open (${pct(result.threeCheck.falseOpenRate)}).</p>`;
  const rows = result.examples.map((example) => {
    const faults = Object.entries(example.fault).filter(([, on]) => on).map(([name]) => name);
    return `<tr><td>${example.trial}</td><td>${faults.length ? faults.join(", ") : "none"}</td><td>${example.scanClosed ? "closed" : "open"}</td><td>${example.threeClosed ? "closed" : "open"}</td></tr>`;
  }).join("");
  root.querySelector("#lab-table").innerHTML = `
    <table class="data">
      <thead><tr><th>Trial</th><th>Faults</th><th>Scan only</th><th>Three-check</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}
