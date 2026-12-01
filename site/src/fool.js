import seed from "../../data/seed/seed.json";
import rules from "../../config/rules.json";
import { runFoolGame } from "../../app/lib/fool.mjs";

export function mountFool() {
  const board = runFoolGame({ seed, rules });
  const score = document.getElementById("fool-score");
  score.replaceChildren();
  const tag = document.createElement("span");
  tag.className = "tag sim";
  tag.textContent = "Simulated";
  score.append(tag, document.createTextNode(` Caught ${board.caught} of ${board.attempts}.`));
  const picks = document.getElementById("fool-picks");
  const result = document.getElementById("fool-result");
  for (const trick of board.tricks) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = trick.title;
    button.title = trick.plain;
    button.addEventListener("click", () => {
      for (const el of picks.children) el.classList.remove("on");
      button.classList.add("on");
      show(trick);
    });
    picks.append(button);
  }

  function show(trick) {
    result.replaceChildren();
    const intro = document.createElement("p");
    intro.textContent = trick.plain;
    const grid = document.createElement("div");
    grid.className = "versus";
    grid.append(
      card("Scan-only", "Would close", "A scan-only policy marks the restock done on the code alone.", false),
      card(
        "Three checks",
        trick.caught ? "Stays open" : "Closed",
        `Rules engine status ${trick.status}. ${trick.message}`,
        trick.caught,
      ),
    );
    result.append(intro, grid);
  }

  function card(title, headline, body, caught) {
    const article = document.createElement("article");
    article.className = caught ? "caught" : "closed";
    const h = document.createElement("h3");
    h.textContent = title;
    const strong = document.createElement("p");
    strong.className = "result";
    strong.textContent = headline;
    const p = document.createElement("p");
    p.textContent = body;
    article.append(h, strong, p);
    return article;
  }

  if (board.tricks[0]) {
    picks.children[0]?.classList.add("on");
    show(board.tricks[0]);
  }
}
