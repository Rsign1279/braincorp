import { evidenceFromDetections } from "../../app/lib/shelf-vision.mjs";
import { emit, store } from "./store.js";
import { evidenceForImage, loadSamples } from "./samples.js";
import { checksFromState, renderLamps } from "./checks.js";

const STEPS = [
  {
    phase: "idle",
    title: "The display is still in A2",
    body: "The display is still in A2, and the last sighting matches the map.",
  },
  {
    phase: "moved",
    title: "The display moves to B3",
    body: "The map moves the display to B3, and nobody has restocked it.",
  },
  {
    phase: "scan",
    title: "The pass marks A2 stale",
    body: "The simulated scrubber marks A2 stale and does not close the restock.",
  },
  {
    phase: "pick",
    title: "The task points at B3",
    body: "The picker is sent to B3, the bay the map trusts now.",
  },
  {
    phase: "reject",
    title: "The wrong tote is refused",
    body: "Tote T02 is refused, and tote T01 matches the task.",
  },
  {
    phase: "lift",
    title: "The lift has to show up on the scale",
    body: "The simulated scale has to drop by the full tote.",
  },
  {
    phase: "shelf",
    title: "A fresh look at bay B3",
    body: "Two recorded cereal boxes are checked at bay B3.",
  },
  {
    phase: "verified",
    title: "Three checks, then it closes",
    body: "The code, the weight, and the shelf agree, so the task closes.",
  },
];

const STEP_MS = 7500;
let index = 0;
let timer = 0;
let playing = false;
let startedAt = 0;
let pack = null;

const PLAY_LABEL = "Play the 60-second story";

export function mountStory(twin) {
  const play = document.getElementById("story-play");
  play.addEventListener("click", () => (playing ? stop() : start(twin)));
  document.getElementById("story-prev").addEventListener("click", () => go(twin, index - 1));
  document.getElementById("story-next").addEventListener("click", () => go(twin, index + 1));
  loadSamples().then((data) => { pack = data; }).catch(() => { pack = null; });
  twin.setPhase("idle");
}

export function storyKey(twin, key) {
  if (key === "s") {
    playing ? stop() : start(twin);
    return true;
  }
  if (key === "arrowright") {
    go(twin, index + 1);
    return true;
  }
  if (key === "arrowleft") {
    go(twin, index - 1);
    return true;
  }
  return false;
}

export function resetStory(twin) {
  stop();
  index = 0;
  document.getElementById("story-step").textContent = "";
  document.getElementById("story-body").textContent = "";
  document.getElementById("story-progress").value = 0;
  document.getElementById("story-play").textContent = PLAY_LABEL;
  twin.setPhase("idle");
  twin.follow();
  renderLamps(document.getElementById("story-lamps"), checksFromState(store.engine.getState()));
}

function start(twin) {
  playing = true;
  startedAt = performance.now() - index * STEP_MS;
  document.getElementById("story-play").textContent = "Pause";
  twin.follow();
  show(twin, index, true);
  tick(twin);
}

function stop() {
  playing = false;
  clearTimeout(timer);
  const button = document.getElementById("story-play");
  const mid = document.getElementById("story-step").textContent && index < STEPS.length - 1;
  button.textContent = mid ? "Resume the story" : PLAY_LABEL;
}

function go(twin, next) {
  const unseen = !document.getElementById("story-step").textContent;
  stop();
  const target = unseen ? 0 : next;
  show(twin, Math.max(0, Math.min(STEPS.length - 1, target)), true);
}

function tick(twin) {
  if (!playing) return;
  const elapsed = performance.now() - startedAt;
  const next = Math.min(STEPS.length - 1, Math.floor(elapsed / STEP_MS));
  if (next !== index) show(twin, next, true);
  const progress = document.getElementById("story-progress");
  progress.value = Math.min(60, elapsed / 1000);
  if (elapsed >= STEPS.length * STEP_MS) {
    stop();
    return;
  }
  timer = window.setTimeout(() => tick(twin), 200);
}

function show(twin, next, driveEngine) {
  index = next;
  const step = STEPS[index];
  document.getElementById("story-body").textContent = step.body;
  document.getElementById("story-step").textContent = `${index + 1} / ${STEPS.length}`;
  twin.setPhase(step.phase);
  if (driveEngine) replay(index);
  renderLamps(document.getElementById("story-lamps"), checksFromState(store.engine.getState()));
}

function replay(stepIndex) {
  const engine = store.engine;
  engine.reset();
  if (stepIndex >= 3) engine.claim();
  if (stepIndex >= 4) {
    engine.scan("ST:TOTE:T02");
    engine.scan("ST:TOTE:T01");
    engine.scan("ST:SKU:DEMO-CEREAL");
    engine.placeTote("S1", "T01");
  }
  if (stepIndex >= 5) {
    engine.scan("ST:BAY:B3");
    engine.simulateRemoval("S1");
  }
  if (stepIndex >= 6 && pack) {
    const image = pack.images.find((item) => item.id === "b3-two");
    const evidence = evidenceForImage(image, "cereal box", "DEMO-CEREAL", evidenceFromDetections);
    store.lastEvidence = evidence;
    engine.shelfCheck({
      bayId: evidence.bayId,
      sku: evidence.sku,
      visibleQty: evidence.visibleQty,
      skuDecoded: evidence.skuDecoded,
      bayDecoded: evidence.bayDecoded,
      source: evidence.source,
    });
  }
  emit();
}
