import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { passingFreshCheck, reachLoaded, reachPlaced, runMilestone } from "../app/lib/scenarios.mjs";

const baseRules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));

function engine(overrides = {}) {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...baseRules, ...overrides } });
}

function lastOfType(e, type) {
  const evs = e.getState().events.filter((ev) => ev.type === type);
  return evs.at(-1);
}

function lastAcceptedFlag(e, type = "scan") {
  return lastOfType(e, type);
}

test("F3: cancel is allowed only from CLAIMED, LOADED, and AT_BAY and returns OPEN", () => {
  for (const start of ["CLAIMED", "LOADED", "AT_BAY"]) {
    const e = engine();
    if (start === "CLAIMED") e.claim();
    else if (start === "LOADED") reachLoaded(e);
    else {
      reachLoaded(e);
      e.scan("ST:BAY:B3");
    }
    assert.equal(e.getState().restockTask.status, start);
    const beforeSlot = e.getState().restockTask.slot;
    e.cancelTask();
    const s = e.getState();
    assert.equal(s.restockTask.status, "OPEN", `${start} should return to OPEN`);
    assert.equal(s.restockTask.slot, null, `${start}: slot assignment cleared`);
    assert.equal(s.cartLeds.S1, false, `${start}: S1 off`);
    assert.equal(s.cartLeds.S2, false, `${start}: S2 off`);
    assert.equal(s.screenGuide, null, `${start}: guide off`);
    const ev = lastOfType(e, "task_cancelled");
    assert.ok(ev, `${start}: task_cancelled logged`);
    assert.equal(ev.accepted, true);
    assert.equal(ev.state, start, `${start}: log records the state left`);
    if (beforeSlot) {
      assert.equal(s.totes.find((t) => t.id === s.restockTask.toteId)?.slot ?? null, null);
    }
    // Can claim again and restart.
    e.claim();
    assert.equal(e.getState().restockTask.status, "CLAIMED");
  }
});

test("F3: cancel is rejected at OPEN and at PLACED or later; stocker can still finish the check", () => {
  const open = engine();
  open.cancelTask();
  assert.equal(open.getState().restockTask.status, "OPEN");
  const openEv = lastOfType(open, "task_cancelled");
  assert.equal(openEv.accepted, false);
  assert.match(openEv.message, /not allowed at OPEN/);

  const placed = engine();
  reachPlaced(placed);
  placed.cancelTask();
  assert.equal(placed.getState().restockTask.status, "PLACED");
  const placedEv = lastOfType(placed, "task_cancelled");
  assert.equal(placedEv.accepted, false);
  assert.match(placedEv.message, /not allowed at PLACED; finish the shelf check/);
  const after = passingFreshCheck(placed, { visibleQty: 2 });
  assert.equal(after.restockTask.status, "VERIFIED", "rejected cancel at PLACED does not block the shelf check");

  const partial = engine();
  reachPlaced(partial);
  passingFreshCheck(partial, { visibleQty: 1 });
  assert.equal(partial.getState().restockTask.status, "PARTIAL");
  partial.cancelTask();
  assert.equal(partial.getState().restockTask.status, "PARTIAL");
  const partialEv = lastOfType(partial, "task_cancelled");
  assert.equal(partialEv.accepted, false);
  assert.match(partialEv.message, /not allowed at PARTIAL; finish the shelf check/);

  const verified = engine();
  runMilestone(verified, { includeWrongTote: true });
  assert.equal(verified.getState().restockTask.status, "VERIFIED");
  verified.cancelTask();
  assert.equal(verified.getState().restockTask.status, "VERIFIED");
  const verifiedEv = lastOfType(verified, "task_cancelled");
  assert.equal(verifiedEv.accepted, false);
  assert.match(verifiedEv.message, /not allowed at VERIFIED; finish the shelf check/);
});

test("F4: valid-but-wrong-step scans are logged accepted:false with a reason", () => {
  const loaded = engine();
  reachLoaded(loaded);
  loaded.scan("ST:SKU:DEMO-LOOKALIKE");
  assert.equal(loaded.getState().restockTask.status, "LOADED");
  const lookalike = lastAcceptedFlag(loaded);
  assert.equal(lookalike.accepted, false);
  assert.match(String(lookalike.message), /not valid at LOADED|Wrong case/);

  loaded.scan("ST:TOTE:T01");
  const toteAtLoaded = lastAcceptedFlag(loaded);
  assert.equal(toteAtLoaded.accepted, false);
  assert.match(String(toteAtLoaded.message), /not valid at LOADED|Wrong tote/);

  const claimed = engine();
  claimed.claim();
  claimed.scan("ST:BAY:B3");
  assert.equal(claimed.getState().restockTask.status, "CLAIMED");
  const bayAtClaimed = lastAcceptedFlag(claimed);
  assert.equal(bayAtClaimed.accepted, false);
  assert.match(String(bayAtClaimed.message), /not valid at CLAIMED/);

  claimed.scan("ST:BAY:A2");
  assert.equal(lastAcceptedFlag(claimed).accepted, false);

  claimed.scan("ST:TOTE:T02");
  assert.equal(claimed.getState().message, "Wrong tote");
  assert.equal(lastAcceptedFlag(claimed).accepted, false);
  assert.equal(lastAcceptedFlag(claimed).message, "Wrong tote");

  claimed.scan("ST:SKU:DEMO-LOOKALIKE");
  assert.equal(claimed.getState().message, "Wrong case");
  assert.equal(lastAcceptedFlag(claimed).accepted, false);

  const bay = engine();
  reachLoaded(bay);
  bay.scan("ST:BAY:A2");
  assert.equal(bay.getState().message, "Wrong bay");
  assert.equal(lastAcceptedFlag(bay).accepted, false);

  const slot = engine();
  reachLoaded(slot);
  slot.placeTote("S2", "T02");
  slot.scan("ST:BAY:B3");
  assert.equal(lastAcceptedFlag(slot).accepted, true, "accepted B3 at LOADED advances to AT_BAY");
  slot.simulateRemoval("S2", { dropFraction: 1 });
  const wrongSlot = lastOfType(slot, "load");
  assert.equal(slot.getState().message, "Wrong slot");
  assert.equal(wrongSlot.accepted, false);
  assert.equal(wrongSlot.message, "Wrong slot");
});

test("F4: only in-order advancing or progress scans are accepted:true", () => {
  const e = engine();
  e.claim();
  e.scan("ST:TOTE:T01");
  assert.equal(lastAcceptedFlag(e).accepted, true);
  e.scan("ST:SKU:DEMO-CEREAL");
  // may still be CLAIMED until place, but the case scan itself is in-order progress
  assert.equal(lastAcceptedFlag(e).accepted, true);
  e.placeTote("S1", "T01");
  assert.equal(e.getState().restockTask.status, "LOADED");
  e.scan("ST:BAY:B3");
  assert.equal(lastAcceptedFlag(e).accepted, true);
  assert.equal(e.getState().restockTask.status, "AT_BAY");
});


function lastScan(e) {
  const evs = e.getState().events.filter((ev) => ev.type === "scan");
  return evs.at(-1);
}

function assertGuideOff(e, label) {
  const s = e.getState();
  assert.equal(s.screenGuide, null, `${label}: screenGuide off`);
  for (const bay of ["A1", "A2", "A3", "B1", "B2", "B3"]) {
    assert.equal(s.shelfLeds[bay], false, `${label}: ${bay} off`);
  }
}

test("N1: wrong bay or SKU QR at PLACED and PARTIAL is rejected and not stored as pending evidence", () => {
  const wrong = [
    { payload: "ST:BAY:A2", message: "Wrong bay", field: "bayId", value: "A2" },
    { payload: "ST:BAY:B2", message: "Wrong bay", field: "bayId", value: "B2" },
    { payload: "ST:SKU:DEMO-LOOKALIKE", message: "Wrong SKU", field: "sku", value: "DEMO-LOOKALIKE" },
  ];

  for (const start of ["PLACED", "PARTIAL"]) {
    for (const w of wrong) {
      const e = engine();
      reachPlaced(e);
      if (start === "PARTIAL") passingFreshCheck(e, { visibleQty: 1 });
      assert.equal(e.getState().restockTask.status, start);

      // A correct QR first must not be overwritten by a later wrong one.
      e.scan("ST:SKU:DEMO-CEREAL");
      e.scan("ST:BAY:B3");
      const pendingBefore = { ...(e.getState().restockTask.pendingCheck ?? {}) };

      e.scan(w.payload);
      const s = e.getState();
      assert.equal(s.restockTask.status, start, `${w.payload} at ${start}: state unchanged`);
      assert.equal(s.message, w.message);
      const ev = lastScan(e);
      assert.equal(ev.accepted, false, `${w.payload} at ${start}: accepted:false`);
      assert.equal(ev.message, w.message);
      assert.equal(ev.rule, "R7");
      const pending = s.restockTask.pendingCheck ?? {};
      assert.notEqual(pending[w.field], w.value, `${w.payload} at ${start}: wrong value not stored`);
      assert.equal(pending.sku, pendingBefore.sku ?? "DEMO-CEREAL");
      assert.equal(pending.bayId, pendingBefore.bayId ?? "B3");
      assertGuideOff(e, `${w.payload} at ${start}`);
    }
  }
});

test("N1: after a rejected shelf-check scan, a correct bay+SKU check still reaches VERIFIED or PARTIAL", () => {
  for (const start of ["PLACED", "PARTIAL"]) {
    const verified = engine();
    reachPlaced(verified);
    if (start === "PARTIAL") passingFreshCheck(verified, { visibleQty: 1 });
    verified.scan("ST:BAY:A2");
    verified.scan("ST:BAY:B2");
    verified.scan("ST:SKU:DEMO-LOOKALIKE");
    assert.equal(verified.getState().restockTask.status, start);
    assert.notEqual(verified.getState().restockTask.status, "VERIFIED");
    passingFreshCheck(verified, { visibleQty: 2 });
    assert.equal(verified.getState().restockTask.status, "VERIFIED", `${start} then qty 2 must still verify`);

    const partial = engine();
    reachPlaced(partial);
    if (start === "PARTIAL") passingFreshCheck(partial, { visibleQty: 1 });
    partial.scan("ST:BAY:A2");
    partial.scan("ST:BAY:B2");
    partial.scan("ST:SKU:DEMO-LOOKALIKE");
    passingFreshCheck(partial, { visibleQty: 1 });
    assert.equal(partial.getState().restockTask.status, "PARTIAL", `${start} then qty 1 must still be PARTIAL`);
  }
});

test("N1: a first correct shelf-check QR is still recorded accepted:true (N2 repeat behavior unchanged)", () => {
  const e = engine();
  reachPlaced(e);
  e.scan("ST:SKU:DEMO-CEREAL");
  const sku = lastScan(e);
  assert.equal(sku.accepted, true);
  assert.equal(sku.message, "item QR in check");
  assert.equal(e.getState().restockTask.pendingCheck.sku, "DEMO-CEREAL");
  e.scan("ST:SKU:DEMO-CEREAL");
  const repeat = lastScan(e);
  assert.equal(repeat.accepted, true, "N2: repeat of a recorded check QR is left as accepted:true");
  e.scan("ST:BAY:B3");
  const bay = lastScan(e);
  assert.equal(bay.accepted, true);
  assert.equal(bay.message, "bay QR in check");
  assert.equal(e.getState().restockTask.pendingCheck.bayId, "B3");
});
