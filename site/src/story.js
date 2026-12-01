import { evidenceFromDetections } from "../../app/lib/shelf-vision.mjs";
import { emit, store } from "./store.js";
import { evidenceForImage, loadSamples } from "./samples.js";
import { checksFromState, renderLamps } from "./checks.js";

const STEPS = [
  {
    phase: "idle",
    title: "The display is still in A2",
    body: "A floor-scrubber-style robot has not passed. The last sighting still matches the map. This aisle is simulated.",
  },
  {
    phase: "moved",
    title: "The display moves to B3",
    body: "The map revision changes. A2 is no longer the home of this product. Nobody has restocked it.",
  },
  {
    phase: "scan",
    title: "The pass marks A2 stale",
    body: "The scrubber-style robot is simulated. It flags the old bay. It does not close a restock, and no robot is connected.",
  },
  {
    phase: "pick",
    title: "The task points at B3",
    body: "The picker is sent to the bay the map trusts now, not the bay on the old sighting.",
  },
  {
    phase: "reject",
    title: "The wrong tote is refused",
    body: "Tote T02 is scanned and rejected. Tote T01 matches. Identity is the code, not the weight. Both scans are simulated.",
  },
  {
    phase: "lift",
    title: "The lift has to show up on the scale",
    body: "Slot S1's simulated scale drops by the full tote. A scan alone does not count as the lift.",
  },
  {
    phase: "shelf",
    title: "A fresh look at bay B3",
    body: "Two drawn cereal boxes are the recorded sample for this step. The rules engine is the thing that closes, and the tag stays recorded.",
  },
  {
    phase: "verified",
    title: "Three checks, then it closes",
    body: "Code, weight, and shelf agree. A scan-only policy would have closed on the wrong tote. The lab shows that gap as a simulation.",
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
  document.getElementById("story-step").textContent = `${index + 1} of ${STEPS.length} · ${step.title}`;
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
