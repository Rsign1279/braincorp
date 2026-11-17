import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseQr, MESSAGES } from "../app/lib/qr.mjs";
import {
  evaluateLocationTrust,
  evaluateToteScan,
  evaluateCaseScan,
  evaluateBayScan,
  evaluateRemoval,
  evaluateShelfCheck,
  evaluateScaleHealth,
  canCloseTask,
} from "../app/lib/rules.mjs";

const rules = JSON.parse(await readFile(new URL("../config/rules.json", import.meta.url), "utf8"));

const task = { id: "RST-001", sku: "DEMO-CEREAL", targetBay: "B3", targetQty: 2, toteId: "T01" };
const fixtures = [
  { bayId: "A2", mapRev: 2 },
  { bayId: "B3", mapRev: 2 },
  { bayId: "B2", mapRev: 2 },
];

test("QR payloads match Signal's label sheet", () => {
  assert.equal(parseQr("ST:TOTE:T01").toteId, "T01");
  assert.equal(parseQr("ST:TOTE:T02").toteId, "T02");
  assert.equal(parseQr("ST:SKU:DEMO-CEREAL").sku, "DEMO-CEREAL");
  assert.equal(parseQr("ST:SKU:DEMO-LOOKALIKE").sku, "DEMO-LOOKALIKE");
  assert.equal(parseQr("ST:BAY:B3").bayId, "B3");
  assert.equal(parseQr("ST:LOC:BACKROOM-01").kind, "loc");
  assert.equal(parseQr("ST:LOC:ENDCAP-01").kind, "loc");
  assert.equal(parseQr("not-a-code").kind, "foreign");
  assert.equal(parseQr("not-a-code").message, MESSAGES.foreign);
});

test("R1: exactly 30 min 0 s is trusted; 30 min 1 s is stale", () => {
  const now = 1_000_000_000;
  const fx = { bayId: "B3", mapRev: 2 };
  const exact = evaluateLocationTrust(
    { bayId: "B3", mapRev: 2, readable: true, capturedAt: now - rules.r1MaxAgeMs },
    fx,
    now,
    rules,
  );
  assert.equal(exact.trusted, true);
  assert.equal(exact.stale, false);
  const over = evaluateLocationTrust(
    { bayId: "B3", mapRev: 2, readable: true, capturedAt: now - (rules.r1MaxAgeMs + 1000) },
    fx,
    now,
    rules,
  );
  assert.equal(over.trusted, false);
  assert.equal(over.stale, true);
  assert.equal(over.staleByAge, true);
});

test("R1: mapRev mismatch is stale even if the photo is fresh", () => {
  const now = 1_000_000_000;
  const ev = evaluateLocationTrust(
    { bayId: "A2", mapRev: 1, readable: true, capturedAt: now - 60_000 },
    { bayId: "A2", mapRev: 2 },
    now,
    rules,
  );
  assert.equal(ev.stale, true);
  assert.equal(ev.staleByMap, true);
  assert.equal(ev.trusted, false);
});

test("R2: T01 accepted, T02 rejected as Wrong tote", () => {
  assert.equal(evaluateToteScan("ST:TOTE:T01", task).accepted, true);
  const ev = evaluateToteScan("ST:TOTE:T02", task);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "Wrong tote");
});

test("R3: DEMO-CEREAL accepted, DEMO-LOOKALIKE rejected as Wrong case", () => {
  assert.equal(evaluateCaseScan("ST:SKU:DEMO-CEREAL", task).accepted, true);
  const ev = evaluateCaseScan("ST:SKU:DEMO-LOOKALIKE", task);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "Wrong case");
});

test("R4: B3 accepted; A2, neighbor B2, other-row A3, and ST:LOC rejected", () => {
  assert.equal(evaluateBayScan("ST:BAY:B3", task, fixtures).accepted, true);
  assert.equal(evaluateBayScan("ST:BAY:A2", task, fixtures).message, "Wrong bay");
  assert.equal(evaluateBayScan("ST:BAY:B2", task, fixtures).message, "Wrong bay");
  assert.equal(evaluateBayScan("ST:BAY:A3", task, fixtures).message, "Wrong bay");
  const loc = evaluateBayScan("ST:LOC:ENDCAP-01", task, fixtures);
  assert.equal(loc.accepted, false);
  assert.match(loc.message, /does not confirm the bay/);
});

function samplesAt(mean, start, rules, jitter = 0) {
  const n = rules.r5StableSampleCount;
  const dt = rules.r5StableDurationMs / (n - 1);
  return Array.from({ length: n }, (_, i) => ({
    grams: mean + (i % 2 === 0 ? jitter : -jitter),
    at: start + i * dt,
  }));
}

test("R5: exactly 60% drop accepted; 59% rejected; 61% accepted", () => {
  const cal = 2500;
  const start = 0;
  const exact = evaluateRemoval({
    litSlot: "S1",
    slot: "S1",
    samples: samplesAt(cal * 0.4, start, rules),
    calibratedMassG: cal,
    rules,
  });
  assert.equal(exact.accepted, true);
  const over = evaluateRemoval({
    litSlot: "S1",
    slot: "S1",
    samples: samplesAt(cal * 0.39, start, rules),
    calibratedMassG: cal,
    rules,
  });
  assert.equal(over.accepted, true);
  const under = evaluateRemoval({
    litSlot: "S1",
    slot: "S1",
    samples: samplesAt(cal * 0.41, start, rules),
    calibratedMassG: cal,
    rules,
  });
  assert.equal(under.accepted, false);
});

test("R5: lift from an unlit slot is Wrong slot; weight never identifies a tote", () => {
  const ev = evaluateRemoval({
    litSlot: "S1",
    slot: "S2",
    samples: samplesAt(0, 0, rules),
    calibratedMassG: 2490,
    rules,
  });
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "Wrong slot");
  assert.equal(ev.identityInferred, false);
});

test("R6: check at exactly 120 s accepted; 121 s is Old image; before removal is Old image", () => {
  const removalAt = 5_000;
  const base = {
    check: {
      bayId: "B3",
      sku: "DEMO-CEREAL",
      visibleQty: 2,
      skuDecoded: true,
      bayDecoded: true,
    },
    removalAt,
    task,
    rules,
  };
  const exact = evaluateShelfCheck({
    ...base,
    check: { ...base.check, capturedAt: removalAt + rules.r6MaxAfterRemovalMs },
  });
  assert.equal(exact.r6.accepted, true);
  assert.equal(exact.close, true);
  const over = evaluateShelfCheck({
    ...base,
    check: { ...base.check, capturedAt: removalAt + rules.r6MaxAfterRemovalMs + 1000 },
  });
  assert.equal(over.message, "Old image");
  assert.equal(over.close, false);
  const early = evaluateShelfCheck({
    ...base,
    check: { ...base.check, capturedAt: removalAt - 1 },
  });
  assert.equal(early.message, "Old image");
  assert.equal(canCloseTask(early), false);
});

test("R7: missing item QR or missing bay QR is Unreadable, retake; wrong product or wrong bay rejected", () => {
  const base = {
    removalAt: 1,
    task,
    rules,
    check: { capturedAt: 2_000, visibleQty: 2, skuDecoded: true, bayDecoded: true, bayId: "B3", sku: "DEMO-CEREAL" },
  };
  const missSku = evaluateShelfCheck({ ...base, check: { ...base.check, skuDecoded: false, sku: null } });
  assert.equal(missSku.message, "Unreadable, retake");
  const missBay = evaluateShelfCheck({ ...base, check: { ...base.check, bayDecoded: false, bayId: null } });
  assert.equal(missBay.message, "Unreadable, retake");
  const wrongSku = evaluateShelfCheck({ ...base, check: { ...base.check, sku: "DEMO-LOOKALIKE" } });
  assert.equal(wrongSku.message, "Wrong case");
  assert.equal(wrongSku.close, false);
  const wrongBay = evaluateShelfCheck({ ...base, check: { ...base.check, bayId: "A2" } });
  assert.equal(wrongBay.message, "Wrong bay");
  assert.equal(wrongBay.close, false);
});

test("R8: qty 2 closes; qty 1 is PARTIAL; qty 0 is not placed; close requires product QR + fresh check", () => {
  const base = {
    removalAt: 1,
    task,
    rules,
    check: { capturedAt: 2_000, skuDecoded: true, bayDecoded: true, bayId: "B3", sku: "DEMO-CEREAL" },
  };
  const two = evaluateShelfCheck({ ...base, check: { ...base.check, visibleQty: 2 } });
  assert.equal(two.close, true);
  assert.equal(canCloseTask(two), true);
  const one = evaluateShelfCheck({ ...base, check: { ...base.check, visibleQty: 1 } });
  assert.equal(one.partial, true);
  assert.equal(one.close, false);
  const zero = evaluateShelfCheck({ ...base, check: { ...base.check, visibleQty: 0 } });
  assert.equal(zero.notPlaced, true);
  assert.equal(zero.message, "not placed");
  assert.equal(canCloseTask(zero), false);
});

test("SCALE: exactly ±15 g is valid; 16 g is Recalibrate and invalid", () => {
  assert.equal(evaluateScaleHealth(15, 0, rules).accepted, true);
  assert.equal(evaluateScaleHealth(-15, 0, rules).accepted, true);
  const ev = evaluateScaleHealth(16, 0, rules);
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, "Recalibrate");
  assert.equal(ev.runValid, false);
});
