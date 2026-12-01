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
  chart.append(bar("Scan only", result.scanOnly, result.trials, "bad"));
  chart.append(bar("Three-check", result.threeCheck, result.trials, "ok"));
  const note = document.createElement("p");
  note.className = "fine";
  note.textContent = `SIMULATED. Seed ${result.seed}. Trials ${result.trials}. Correct restocks in this run: ${result.correct}. Three-check false opens (good restock left open): ${result.threeCheck.falseOpen} (${pct(result.threeCheck.falseOpenRate)}). Scan-only closes every trial, including every fault.`;
  chart.append(note);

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

function bar(label, stats, trials, kind) {
  const row = document.createElement("div");
  row.className = "bar-row";
  const name = document.createElement("span");
  name.textContent = label;
  const track = document.createElement("div");
  track.className = "track";
  const fill = document.createElement("div");
  fill.className = `fill ${kind}`;
  fill.style.width = `${Math.max(0, Math.min(100, stats.falseCloseRate * 100))}%`;
  track.append(fill);
  const text = document.createElement("span");
  text.textContent = `${pct(stats.falseCloseRate)} false close · ${stats.falseClosed} / ${trials}`;
  row.append(name, track, text);
  return row;
}
