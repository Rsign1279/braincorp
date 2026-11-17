import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { reachLoaded } from "../app/lib/scenarios.mjs";
import { SerialProtocol } from "../firmware/host/serialProtocol.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

const PROP_BAYS = ["A1", "A2", "A3", "B1", "B2"];

function assertOnlyTargetLit(s, target = "B3") {
  assert.equal(s.shelfLeds[target], true, `${target} guide should be on`);
  for (const bay of PROP_BAYS) {
    assert.equal(s.shelfLeds[bay], false, `${bay} must never light`);
  }
}

function assertShelfAllOff(s, label) {
  for (const bay of ["A1", "A2", "A3", "B1", "B2", "B3"]) {
    assert.equal(s.shelfLeds[bay], false, `${label}: ${bay} off`);
  }
}

test("shelf guide turns on at LOADED for only the target bay (guide, never evidence)", () => {
  const e = engine();
  e.claim();
  assertShelfAllOff(e.getState(), "after claim");
  e.scan("ST:TOTE:T02");
  assertShelfAllOff(e.getState(), "after wrong tote");
  reachLoaded(e);
  const s = e.getState();
  assert.equal(s.restockTask.status, "LOADED");
  assertOnlyTargetLit(s, "B3");
  assert.equal(s.cartLeds.S1, false);
  assert.equal(s.cartLeds.S2, false);
  const ledEvents = s.events.filter((ev) => ev.type === "led" && String(ev.payload).includes("B3"));
  assert.ok(ledEvents.some((ev) => ev.payload === SerialProtocol.buildCommand("led", { slot: "B3", on: true }, { shelfLeds: true }).trim()));
});

test("shelf guide turns off on a rejected scan, and cart LED stays off until R4", () => {
  const e = engine();
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:BAY:A2");
  const s = e.getState();
  assert.equal(s.message, "Wrong bay");
  assert.equal(s.restockTask.status, "LOADED");
  assertShelfAllOff(s, "after wrong bay");
  assert.equal(s.cartLeds.S1, false);
});

test("shelf guide turns off when the tote is lifted, and only the target bay ever lit", () => {
  const e = engine();
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:BAY:B3");
  const atBay = e.getState();
  assert.equal(atBay.restockTask.status, "AT_BAY");
  assert.equal(atBay.cartLeds.S1, true);
  assert.equal(atBay.cartLeds.S2, false);
  assertOnlyTargetLit(atBay, "B3");
  e.simulateRemoval("S1", { dropFraction: 1 });
  const placed = e.getState();
  assert.equal(placed.restockTask.status, "PLACED");
  assert.equal(placed.cartLeds.S1, false);
  assertShelfAllOff(placed, "after lift");
});

test("task cancel turns the shelf guide and cart LEDs off", () => {
  const e = engine();
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:BAY:B3");
  assert.equal(e.getState().cartLeds.S1, true);
  e.cancelTask();
  const s = e.getState();
  assert.equal(s.cartLeds.S1, false);
  assertShelfAllOff(s, "after cancel");
});

test("a lit shelf is never treated as proof of the right bay", () => {
  const e = engine();
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  // Guide is on, but the task cannot skip R4: still LOADED until the bay QR is scanned.
  assert.equal(e.getState().restockTask.status, "LOADED");
  e.simulateRemoval("S1", { dropFraction: 1 });
  // Cart LED is not on, so a lift is wrong_slot / not a valid R5; still not VERIFIED.
  assert.notEqual(e.getState().restockTask.status, "VERIFIED");
  assert.notEqual(e.getState().restockTask.status, "PLACED");
});
