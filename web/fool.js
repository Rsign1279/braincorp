import seed from "../data/seed/seed.json";
import rules from "../config/rules.json";
import { runFoolGame } from "../app/lib/fool.mjs";

export function buildFoolRoot() {
  const board = runFoolGame({ seed, rules });
  const root = document.createElement("div");
  root.className = "grid ext-view";
  root.innerHTML = `
    <section class="card">
      <h2>Pick a mistake <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">A scan alone would close each one. The rules engine decides whether the three checks do.</p>
      <p class="score" id="fool-score">Held open ${board.caught} of ${board.attempts}.</p>
      <div class="chips" id="fool-picks"></div>
      <p id="fool-plain" class="fool-plain"></p>
      <div class="versus" id="fool-result"></div>
    </section>`;
  const picks = root.querySelector("#fool-picks");
  const plain = root.querySelector("#fool-plain");
  const result = root.querySelector("#fool-result");
  const show = (trick) => {
    plain.textContent = trick.plain;
    result.innerHTML = `
      <div class="side">
        <h3>A scan alone</h3>
        <p class="verdict bad">Closes the restock</p>
        <p class="muted">A scan-only policy marks the restock done on the code alone.</p>
      </div>
      <div class="side">
        <h3>The three checks</h3>
        <p class="verdict ${trick.caught ? "ok" : "bad"}">${trick.caught ? "Holds it open" : "Closes the restock"}</p>
        <p class="muted"></p>
      </div>`;
    result.querySelector(".side:last-child .muted").textContent = `Rules engine status ${trick.status}. ${trick.message}`;
  };
  for (const [i, trick] of board.tricks.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn ghost";
    button.textContent = trick.title;
    button.title = trick.plain;
    button.addEventListener("click", () => {
      for (const el of picks.children) el.classList.remove("on");
      button.classList.add("on");
      show(trick);
    });
    if (i === 0) button.classList.add("on");
    picks.append(button);
  }
  if (board.tricks[0]) show(board.tricks[0]);
  return root;
}
