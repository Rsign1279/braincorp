import seed from "../data/seed/seed.json";
import rules from "../config/rules.json";
import { runFoolGame } from "../app/lib/fool.mjs";

export function buildFoolRoot() {
  const board = runFoolGame({ seed, rules });
  const root = document.createElement("div");
  root.className = "grid ext-view";
  root.innerHTML = `
    <section class="card">
      <h2>Try to fool it <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">Pick a mistake a stocker could make. A scan alone would close each one. The rules engine decides whether the three checks do.</p>
      <p class="score" id="fool-score"><span class="tag sim">SIMULATED</span> Caught ${board.caught} of ${board.attempts}.</p>
      <div class="chips" id="fool-picks"></div>
      <p class="muted" id="fool-plain" style="margin-top:12px"></p>
      <div class="grid cols-2" id="fool-result"></div>
    </section>`;
  const picks = root.querySelector("#fool-picks");
  const plain = root.querySelector("#fool-plain");
  const result = root.querySelector("#fool-result");
  const show = (trick) => {
    plain.textContent = trick.plain;
    result.innerHTML = `
      <article class="versus-card closed">
        <h3>Scan-only</h3><p class="result">Would close</p>
        <p class="muted">A scan-only policy marks the restock done on the code alone.</p>
      </article>
      <article class="versus-card ${trick.caught ? "caught" : "closed"}">
        <h3>Three checks</h3><p class="result">${trick.caught ? "Stays open" : "Closed"}</p>
        <p class="muted"></p>
      </article>`;
    result.querySelector(".versus-card:last-child .muted").textContent = `Rules engine status ${trick.status}. ${trick.message}`;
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
