import { DEFAULT_ASSUMPTIONS, runComparison } from "../../app/lib/sim-lab.mjs";

const FIELDS = [
  ["trials", "Trials", 200, 20000, 1],
  ["seed", "Seed", 0, 99999999, 1],
  ["pWrongTote", "Wrong tote", 0, 1, 0.01],
  ["pLookalike", "Lookalike item", 0, 1, 0.01],
  ["pPartialLift", "Partial lift", 0, 1, 0.01],
  ["pHardwareDrop", "Hardware drop", 0, 1, 0.01],
  ["pMisplacedBay", "Misplaced bay", 0, 1, 0.01],
  ["pShelfMiss", "Shelf miss on a good restock", 0, 1, 0.01],
  ["pShelfFalsePass", "Shelf accepts a wrong bay", 0, 1, 0.01],
];

export function mountLab() {
  const form = document.getElementById("lab-form");
  for (const [key, label, min, max, step] of FIELDS) {
    const wrap = document.createElement("label");
    wrap.textContent = label;
    const input = document.createElement("input");
    input.type = "number";
    input.name = key;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(DEFAULT_ASSUMPTIONS[key]);
    wrap.append(input);
    form.append(wrap);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "primary";
  button.textContent = "Run the simulation";
  button.addEventListener("click", () => draw(readForm(form)));
  form.append(button);
  form.addEventListener("change", () => draw(readForm(form)));
  draw(DEFAULT_ASSUMPTIONS);
}

function readForm(form) {
  const data = {};
  for (const [key] of FIELDS) data[key] = form.elements[key].value;
  return data;
}

function pct(rate) {
  return `${(rate * 100).toFixed(1)}%`;
}

function draw(input) {
  const result = runComparison(input);
  const chart = document.getElementById("lab-chart");
  chart.replaceChildren();
  const summary = document.createElement("table");
  summary.innerHTML = "<caption>False closes in this run</caption><thead><tr><th>Policy</th><th>False closes</th><th>Rate</th></tr></thead>";
  const summaryBody = document.createElement("tbody");
  summaryBody.append(
    rateRow("Scan only", result.scanOnly, result.trials, "bad"),
    rateRow("Three-check", result.threeCheck, result.trials, "ok"),
  );
  summary.append(summaryBody);
  const note = document.createElement("p");
  note.className = "fine";
  note.textContent = `Simulated. Seed ${result.seed}. ${result.trials} trials. ${result.correct} had no fault. Three-check left ${result.threeCheck.falseOpen} good restocks open (${pct(result.threeCheck.falseOpenRate)}).`;
  chart.append(summary, note);

  const table = document.getElementById("lab-table");
  table.replaceChildren();
  const rows = document.createElement("table");
  rows.innerHTML = "<caption>A few trials from this same run</caption><thead><tr><th>Trial</th><th>Faults</th><th>Scan only</th><th>Three-check</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const example of result.examples) {
    const faults = Object.entries(example.fault).filter(([, on]) => on).map(([name]) => name);
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${example.trial}</td><td>${faults.length ? faults.join(", ") : "none"}</td><td>${example.scanClosed ? "closed" : "open"}</td><td>${example.threeClosed ? "closed" : "open"}</td>`;
    body.append(tr);
  }
  rows.append(body);
  table.append(rows);
}

function rateRow(label, stats, trials, kind) {
  const tr = document.createElement("tr");
  tr.className = kind;
  const name = document.createElement("th");
  name.scope = "row";
  name.textContent = label;
  const count = document.createElement("td");
  count.textContent = `${stats.falseClosed} / ${trials}`;
  const rate = document.createElement("td");
  rate.textContent = pct(stats.falseCloseRate);
  tr.append(name, count, rate);
  return tr;
}
