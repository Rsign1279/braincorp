import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { reachPlaced } from "../app/lib/scenarios.mjs";
import { evidenceFromDetections, CONFIDENCE_MIN } from "../app/lib/shelf-vision.mjs";
import { buildShelfPack, recordedEvidence, TEST_SEED } from "../app/lib/shelf-samples.mjs";

function placedEngine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  const engine = createEngine({ clock });
  reachPlaced(engine);
  return engine;
}

test("live boxes at the right bay with enough confidence close the task", () => {
  const engine = placedEngine();
  const evidence = evidenceFromDetections({
    detections: [
      { score: 0.42, label: "cereal box", box: { xmin: 10, ymin: 10, xmax: 40, ymax: 80 } },
      { score: 0.2, label: "cereal box", box: { xmin: 50, ymin: 10, xmax: 90, ymax: 80 } },
      { score: 0.04, label: "cereal box", box: { xmin: 100, ymin: 10, xmax: 120, ymax: 40 } },
    ],
    query: "cereal box",
    bayId: "B3",
    taskSku: "DEMO-CEREAL",
    threshold: CONFIDENCE_MIN,
    source: "live-detector",
  });
  assert.equal(evidence.visibleQty, 2);
  assert.equal(evidence.skuDecoded, true);
  assert.equal(evidence.confidence, 0.42);
  const state = engine.shelfCheck(evidence);
  assert.equal(state.restockTask.status, "VERIFIED");
});

test("low confidence or a miss keeps the task open", () => {
  const engine = placedEngine();
  const evidence = evidenceFromDetections({
    detections: [{ score: 0.04, label: "cereal box", box: { xmin: 1, ymin: 1, xmax: 8, ymax: 8 } }],
    query: "cereal box",
    bayId: "B3",
    taskSku: "DEMO-CEREAL",
    source: "live-detector",
  });
  assert.equal(evidence.found, false);
  assert.equal(evidence.skuDecoded, false);
  const state = engine.shelfCheck(evidence);
  assert.equal(state.restockTask.status, "PLACED");
  assert.notEqual(state.restockTask.status, "VERIFIED");
});

test("the right product in the wrong bay does not close", () => {
  const engine = placedEngine();
  const evidence = evidenceFromDetections({
    detections: [
      { score: 0.5, box: { xmin: 0, ymin: 0, xmax: 10, ymax: 10 } },
      { score: 0.5, box: { xmin: 20, ymin: 0, xmax: 30, ymax: 10 } },
    ],
    query: "cereal box",
    bayId: "A2",
    taskSku: "DEMO-CEREAL",
    source: "live-detector",
  });
  const state = engine.shelfCheck(evidence);
  assert.equal(state.restockTask.status, "PLACED");
  assert.match(state.message, /Wrong bay/);
});

test("a lookalike detection is the wrong SKU and stays open", () => {
  const engine = placedEngine();
  const evidence = evidenceFromDetections({
    detections: [{ score: 0.8, box: { xmin: 0, ymin: 0, xmax: 10, ymax: 20 } }, { score: 0.7, box: { xmin: 12, ymin: 0, xmax: 20, ymax: 20 } }],
    query: "lookalike box",
    bayId: "B3",
    taskSku: "DEMO-CEREAL",
    source: "live-detector",
  });
  const state = engine.shelfCheck(evidence);
  assert.equal(state.restockTask.status, "PLACED");
  assert.equal(state.message, "Wrong SKU");
});

test("recorded sample images use the generator rectangles, not a detector score", () => {
  const pack = buildShelfPack();
  const { evaluation } = pack;
  assert.equal(evaluation.detector, "generator-ground-truth");
  assert.equal(evaluation.sampleSize, 24);
  assert.equal(evaluation.seed, TEST_SEED);
  assert.equal(evaluation.imagesWithProduct, 12);
  assert.equal(evaluation.found, 12);
  assert.equal(evaluation.falsePositives, 0);
  const two = evaluation.images.find((img) => img.id === "b3-two");
  assert.equal(two.boxes.length, 2);
  const evidence = recordedEvidence(two, "cereal box", "DEMO-CEREAL");
  const engine = placedEngine();
  const state = engine.shelfCheck(evidence);
  assert.equal(state.restockTask.status, "VERIFIED");
  assert.equal(evidence.source, "recorded-fallback");
  assert.equal(evidence.confidence, null);
});

test("the published detector measurement matches its own per-image rows", () => {
  const model = JSON.parse(readFileSync(new URL("../site/public/model-eval.json", import.meta.url), "utf8"));
  assert.equal(model.kind, "LIVE");
  assert.equal(model.seed, TEST_SEED);
  assert.ok(model.sampleSize >= 24);
  assert.equal(model.threshold, model.images ? model.threshold : CONFIDENCE_MIN);
  assert.equal(typeof model.threshold, "number");
  assert.notEqual(model.detector, "generator-ground-truth");
  let found = 0;
  let falsePositives = 0;
  let withProduct = 0;
  let without = 0;
  for (const image of model.images) {
    assert.equal(typeof image.latencyMs, "number");
    assert.ok(image.latencyMs >= 0);
    if (image.cereal > 0) {
      withProduct += 1;
      if (image.found) found += 1;
    } else {
      without += 1;
      if (image.found) falsePositives += 1;
    }
  }
  assert.equal(model.found, found);
  assert.equal(model.falsePositives, falsePositives);
  assert.equal(model.imagesWithProduct, withProduct);
  assert.equal(model.imagesWithoutProduct, without);
  const lats = model.images.map((image) => image.latencyMs);
  assert.equal(model.latencyAvgMs, Math.round(lats.reduce((sum, n) => sum + n, 0) / lats.length));
  assert.equal(model.validationSeed, 20261211);
  assert.equal(model.validationSize, 16);
});

test("the shelf page does not present the drawing script as the model score", () => {
  const source = readFileSync(new URL("../site/src/vision.js", import.meta.url), "utf8");
  assert.match(source, /not the model's accuracy/);
  assert.match(source, /measured detector result/);
});

test("the published shelf score matches a fresh run of the drawing script", () => {
  const published = JSON.parse(readFileSync(new URL("../site/public/shelf-eval.json", import.meta.url), "utf8"));
  const fresh = buildShelfPack().evaluation;
  for (const key of [
    "kind", "detector", "seed", "sampleSize", "query",
    "imagesWithProduct", "found", "falsePositives", "imagesWithoutProduct", "note",
  ]) {
    assert.equal(published[key], fresh[key], key);
  }
  assert.equal(published.images.length, fresh.images.length);
});
