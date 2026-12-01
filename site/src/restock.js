import { subscribe } from "./store.js";
import { emit, store } from "./store.js";
import { checksFromState, renderLamps } from "./checks.js";

const ACTIONS = [
  ["Claim", (engine) => engine.claim()],
  ["Wrong tote", (engine) => engine.scan("ST:TOTE:T02")],
  ["Tote T01", (engine) => engine.scan("ST:TOTE:T01")],
  ["Cereal", (engine) => engine.scan("ST:SKU:DEMO-CEREAL")],
  ["Place on S1", (engine) => engine.placeTote("S1", "T01")],
  ["Bay A2", (engine) => engine.scan("ST:BAY:A2")],
  ["Bay B3", (engine) => engine.scan("ST:BAY:B3")],
  ["Lift S1", (engine) => engine.simulateRemoval("S1")],
  ["Simulated shelf, qty 2", (engine) => engine.shelfCheck({
    bayId: "B3",
    sku: "DEMO-CEREAL",
    visibleQty: 2,
    skuDecoded: true,
    bayDecoded: true,
    source: "sim",
  })],
];

export function mountRestock() {
  const row = document.getElementById("scan-row");
  for (const [label, run] of ACTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => {
      run(store.engine);
      emit();
    });
    row.append(button);
  }
  const apply = document.createElement("button");
  apply.type = "button";
  apply.className = "primary";
  apply.textContent = "Apply last shelf check";
  apply.addEventListener("click", () => {
    document.getElementById("apply-check")?.click();
  });
  row.append(apply);
  subscribe(render);
}

function render(state) {
  renderLamps(document.getElementById("restock-lamps"), checksFromState(state));
  const task = state.restockTask;
  document.getElementById("task-status").textContent = `${task.id} · ${task.sku} · bay ${task.targetBay} · ${task.status}`;
  const message = state.message || "No rejection.";
  document.getElementById("task-message").textContent = `SIMULATED cradle. ${message}`;
}
