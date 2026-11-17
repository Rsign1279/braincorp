import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { reachLoaded, reachPlaced, passingFreshCheck } from "../app/lib/scenarios.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

test("state machine: OPEN → CLAIMED → LOADED → AT_BAY → PLACED → VERIFIED", () => {
  const e = engine();
  assert.equal(e.getState().restockTask.status, "OPEN");
  e.claim();
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  assert.equal(e.getState().restockTask.status, "CLAIMED", "no load yet");
  e.placeTote("S1", "T01");
  assert.equal(e.getState().restockTask.status, "LOADED");
  e.scan("ST:BAY:B3");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(e.getState().restockTask.status, "PLACED");
  passingFreshCheck(e, { visibleQty: 2 });
  assert.equal(e.getState().restockTask.status, "VERIFIED");
});

test("rejections leave the state unchanged", () => {
  const e = engine();
  e.claim();
  e.scan("ST:TOTE:T02");
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  assert.equal(e.getState().message, "Wrong tote");
  reachLoaded(e);
  e.scan("ST:BAY:A2");
  assert.equal(e.getState().restockTask.status, "LOADED");
  assert.equal(e.getState().message, "Wrong bay");
});

test("PARTIAL stays open and a later qty=2 check can still verify", () => {
  const e = engine();
  reachPlaced(e);
  passingFreshCheck(e, { visibleQty: 1 });
  assert.equal(e.getState().restockTask.status, "PARTIAL");
  passingFreshCheck(e, { visibleQty: 2 });
  assert.equal(e.getState().restockTask.status, "VERIFIED");
});

test("task does not close on skipped tote scan", () => {
  const e = engine();
  e.claim();
  e.scan("ST:SKU:DEMO-CEREAL");
  e.placeTote("S1", "T01");
  assert.equal(e.getState().restockTask.status, "CLAIMED");
});

test("wrong-item product scan at the slot is rejected and the task stays open", () => {
  const e = engine();
  reachPlaced(e);
  e.shelfCheck({
    bayId: "B3",
    sku: "DEMO-LOOKALIKE",
    visibleQty: 2,
    skuDecoded: true,
    bayDecoded: true,
  });
  assert.equal(e.getState().message, "Wrong case");
  assert.notEqual(e.getState().restockTask.status, "VERIFIED");
});

test("wrong-slot product/bay scan at close is rejected and the task stays open", () => {
  const e = engine();
  reachPlaced(e);
  e.shelfCheck({
    bayId: "A2",
    sku: "DEMO-CEREAL",
    visibleQty: 2,
    skuDecoded: true,
    bayDecoded: true,
  });
  assert.equal(e.getState().message, "Wrong bay");
  assert.notEqual(e.getState().restockTask.status, "VERIFIED");
});

test("AT_BAY lights only cart S1; all six shelfLeds stay off in default mode (SPEC c4b521a)", () => {
  const e = engine();
  reachLoaded(e);
  e.scan("ST:BAY:B3");
  const s = e.getState();
  assert.equal(s.cartLeds.S1, true);
  assert.equal(s.cartLeds.S2, false);
  for (const bay of ["A1", "A2", "A3", "B1", "B2", "B3"]) {
    assert.equal(s.shelfLeds[bay], false, `${bay} must stay off`);
  }
  e.simulateRemoval("S1");
  const after = e.getState();
  assert.equal(after.cartLeds.S1, false);
  for (const bay of ["A1", "A2", "A3", "B1", "B2", "B3"]) {
    assert.equal(after.shelfLeds[bay], false, `${bay} must stay off`);
  }
});

test("CSV export columns match qa/trial_sheet.csv", async () => {
  const { TRIAL_COLUMNS } = await import("../app/lib/csv.mjs");
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile(new URL("../qa/trial_sheet.csv", import.meta.url), "utf8");
  const header = raw.split(/\r?\n/)[0].trim();
  assert.equal(TRIAL_COLUMNS.join(","), header);
});
