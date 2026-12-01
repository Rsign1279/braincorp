import { test } from "node:test";
import assert from "node:assert/strict";
import { runComparison, DEFAULT_ASSUMPTIONS } from "../app/lib/sim-lab.mjs";

test("the same seed and assumptions replay the same rates", () => {
  const a = runComparison(DEFAULT_ASSUMPTIONS);
  const b = runComparison(DEFAULT_ASSUMPTIONS);
  assert.equal(a.trials, 4000);
  assert.equal(a.seed, 20261204);
  assert.equal(a.label, "SIMULATED");
  assert.equal(a.scanOnly.falseClosed, b.scanOnly.falseClosed);
  assert.equal(a.threeCheck.falseClosed, b.threeCheck.falseClosed);
  assert.equal(a.scanOnly.falseClosed / a.trials, a.scanOnly.falseCloseRate);
});

test("scan-only false-closes more often than the three checks under the default assumptions", () => {
  const result = runComparison();
  assert.ok(result.scanOnly.falseCloseRate > result.threeCheck.falseCloseRate);
  assert.ok(result.scanOnly.falseClosed > 0);
  assert.equal(result.scanOnly.closed, result.trials);
});

test("raising the shelf false-pass assumption raises three-check false closes", () => {
  const low = runComparison({ ...DEFAULT_ASSUMPTIONS, pShelfFalsePass: 0, seed: 7, trials: 2000 });
  const high = runComparison({ ...DEFAULT_ASSUMPTIONS, pShelfFalsePass: 1, seed: 7, trials: 2000 });
  assert.ok(high.threeCheck.falseClosed > low.threeCheck.falseClosed);
});

test("trial count and probabilities stay inside the published bounds", () => {
  const result = runComparison({ trials: 10, pWrongTote: 4, seed: -3 });
  assert.equal(result.trials, 200);
  assert.equal(result.assumptions.pWrongTote, 1);
  assert.equal(result.assumptions.seed, 0);
});
