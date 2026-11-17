import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { assertShelfLedsOff, reachLoaded, runMilestone } from "../app/lib/scenarios.mjs";
import { SerialProtocol } from "../firmware/host/serialProtocol.mjs";

const baseRules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));

function engine(overrides = {}) {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...baseRules, ...overrides } });
}

const PROP_BAYS = ["A1", "A2", "A3", "B1", "B2"];
const SHELF = ["A1", "A2", "A3", "B1", "B2", "B3"];

function assertOnlyTargetLit(s, target = "B3") {
  assert.equal(s.shelfGuide, true);
  assert.equal(s.shelfLeds[target], true, `${target} guide should be on`);
  for (const bay of PROP_BAYS) {
    assert.equal(s.shelfLeds[bay], false, `${bay} must never light`);
  }
}

function assertShelfAllOff(s, label) {
  for (const bay of SHELF) {
    assert.equal(s.shelfLeds[bay], false, `${label}: ${bay} off`);
  }
}

function noShelfLedCommands(s, label) {
  const cmd = (s.events ?? []).find((e) =>
    e.type === "led" && /"slot":"(A[123]|B[123])"/.test(String(e.payload ?? "")),
  );
  assert.equal(cmd, undefined, `${label}: unexpected shelf led command ${cmd?.payload ?? ""}`);
}

test("default mode (shelfGuide:false): all six shelfLeds stay off and no shelf led commands are logged", () => {
  const e = engine({ shelfGuide: false });
  assert.equal(e.rules.shelfGuide, false);
  assertShelfLedsOff(e, "seed");
  e.claim();
  e.scan("ST:TOTE:T02");
  assertShelfLedsOff(e, "wrong tote");
  reachLoaded(e);
  const loaded = e.getState();
  assert.equal(loaded.restockTask.status, "LOADED");
  assert.equal(loaded.screenGuide, "B3");
  assertShelfAllOff(loaded, "LOADED");
  noShelfLedCommands(loaded, "LOADED");
  e.scan("ST:BAY:A2");
  assert.equal(e.getState().screenGuide, null);
  assertShelfLedsOff(e, "after reject");
});

test("default mode: ST-M1 keeps all six shelf lights off at every step", () => {
  const e = engine();
  const state = runMilestone(e, { includeWrongTote: true });
  assert.equal(state.restockTask.status, "VERIFIED");
  assertShelfLedsOff(e, "ST-M1 end");
  noShelfLedCommands(state, "ST-M1 end");
});

test("guide mode (shelfGuide:true): target bay lights at LOADED for only the target bay (never evidence)", () => {
  const e = engine({ shelfGuide: true });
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

test("guide mode: shelf guide turns off on a rejected scan, and cart LED stays off until R4", () => {
  const e = engine({ shelfGuide: true });
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:BAY:A2");
  const s = e.getState();
  assert.equal(s.message, "Wrong bay");
  assert.equal(s.restockTask.status, "LOADED");
  assertShelfAllOff(s, "after wrong bay");
  assert.equal(s.cartLeds.S1, false);
});

test("guide mode: shelf guide turns off at PLACED (R5), and only the target bay ever lit", () => {
  const e = engine({ shelfGuide: true });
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
  assertShelfAllOff(placed, "at PLACED");
  const b3Off = SerialProtocol.buildCommand("led", { slot: "B3", on: false }, { shelfLeds: true }).trim();
  const ledsOff = SerialProtocol.buildCommand("leds_off", {}).trim();
  assert.ok(placed.events.some((ev) => ev.type === "led" && ev.payload === b3Off), "PLACED must log B3 shelf guide off");
  assert.ok(placed.events.some((ev) => ev.type === "led" && ev.payload === ledsOff), "PLACED must log leds_off");
});

test("guide mode: task cancel turns the shelf guide and cart LEDs off", () => {
  const e = engine({ shelfGuide: true });
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:BAY:B3");
  assert.equal(e.getState().cartLeds.S1, true);
  e.cancelTask();
  const s = e.getState();
  assert.equal(s.restockTask.status, "OPEN");
  assert.equal(s.restockTask.slot, null);
  assert.equal(s.cartLeds.S1, false);
  assert.equal(s.cartLeds.S2, false);
  assert.equal(s.screenGuide, null);
  assertShelfAllOff(s, "after cancel");
});

test("guide mode: a lit shelf is never treated as proof of the right bay", () => {
  const e = engine({ shelfGuide: true });
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  assert.equal(e.getState().restockTask.status, "LOADED");
  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.notEqual(e.getState().restockTask.status, "VERIFIED");
  assert.notEqual(e.getState().restockTask.status, "PLACED");
});

test("default mode on-screen cue is not a light and is cleared at PLACED, reject, or cancel", () => {
  const e = engine({ shelfGuide: false });
  reachLoaded(e);
  assert.equal(e.getState().screenGuide, "B3");
  assertShelfAllOff(e.getState(), "cue at LOADED");
  noShelfLedCommands(e.getState(), "cue at LOADED");
  e.scan("ST:BAY:B3");
  assert.equal(e.getState().screenGuide, "B3");
  assert.equal(e.getState().cartLeds.S1, true);
  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(e.getState().restockTask.status, "PLACED");
  assert.equal(e.getState().screenGuide, null);
  assertShelfLedsOff(e, "cleared at PLACED");

  const e2 = engine({ shelfGuide: false });
  reachLoaded(e2);
  e2.scan("ST:BAY:A2");
  assert.equal(e2.getState().screenGuide, null);

  const e3 = engine({ shelfGuide: false });
  reachLoaded(e3);
  e3.cancelTask();
  assert.equal(e3.getState().screenGuide, null);
  assertShelfLedsOff(e3, "cleared on cancel");
});

test("guide mode: guide clears on wrong tote or wrong slot, then returns on the next accepted AT_BAY step", () => {
  const e = engine({ shelfGuide: true });
  reachLoaded(e);
  assertOnlyTargetLit(e.getState(), "B3");
  e.scan("ST:TOTE:T02");
  assert.equal(e.getState().message, "Wrong tote");
  assert.equal(e.getState().restockTask.status, "LOADED");
  assertShelfAllOff(e.getState(), "wrong tote at LOADED");
  e.scan("ST:BAY:B3");
  const atBay = e.getState();
  assert.equal(atBay.restockTask.status, "AT_BAY");
  assertOnlyTargetLit(atBay, "B3");
  assert.equal(atBay.cartLeds.S1, true);

  e.scan("ST:TOTE:T02");
  assert.equal(e.getState().message, "Wrong tote");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  assertShelfAllOff(e.getState(), "wrong tote at AT_BAY");
  assert.equal(e.getState().cartLeds.S1, true);

  e.placeTote("S2", "T02");
  e.simulateRemoval("S2", { dropFraction: 1 });
  assert.equal(e.getState().message, "Wrong slot");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  assertShelfAllOff(e.getState(), "wrong slot");
  assert.equal(e.getState().cartLeds.S1, true, "correct slot stays lit after wrong-slot reject");

  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(e.getState().restockTask.status, "PLACED");
  assertShelfAllOff(e.getState(), "PLACED after recovery");
  assert.equal(e.getState().cartLeds.S1, false);
});

test("default mode: screen guide clears on wrong tote (LOADED and AT_BAY) and on wrong slot", () => {
  const e = engine({ shelfGuide: false });
  reachLoaded(e);
  assert.equal(e.getState().screenGuide, "B3");
  e.scan("ST:TOTE:T02");
  assert.equal(e.getState().message, "Wrong tote");
  assert.equal(e.getState().screenGuide, null);
  assertShelfLedsOff(e, "wrong tote at LOADED");

  e.scan("ST:BAY:B3");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  assert.equal(e.getState().screenGuide, "B3", "guide reappears on accepted B3");
  e.scan("ST:TOTE:T02");
  assert.equal(e.getState().message, "Wrong tote");
  assert.equal(e.getState().screenGuide, null);

  const e2 = engine({ shelfGuide: false });
  reachLoaded(e2);
  e2.placeTote("S2", "T02");
  e2.scan("ST:BAY:B3");
  e2.simulateRemoval("S2", { dropFraction: 1 });
  assert.equal(e2.getState().message, "Wrong slot");
  assert.equal(e2.getState().restockTask.status, "AT_BAY");
  assert.equal(e2.getState().screenGuide, null);
  assert.equal(e2.getState().cartLeds.S1, true);
  assertShelfLedsOff(e2, "wrong slot default");
});

test("N4: guide mode logs every shelf-light off and leds_off; default mode has no A1–B3 led lines", () => {
  const b3On = SerialProtocol.buildCommand("led", { slot: "B3", on: true }, { shelfLeds: true }).trim();
  const b3Off = SerialProtocol.buildCommand("led", { slot: "B3", on: false }, { shelfLeds: true }).trim();
  const ledsOff = SerialProtocol.buildCommand("leds_off", {}).trim();
  const s1On = SerialProtocol.buildCommand("led", { slot: "S1", on: true }).trim();

  const placed = engine({ shelfGuide: true });
  reachLoaded(placed);
  assert.ok(placed.getState().events.some((ev) => ev.type === "led" && ev.payload === b3On));
  placed.scan("ST:BAY:B3");
  assert.ok(placed.getState().events.some((ev) => ev.type === "led" && ev.payload === s1On));
  placed.simulateRemoval("S1", { dropFraction: 1 });
  const afterPlace = placed.getState();
  assert.equal(afterPlace.restockTask.status, "PLACED");
  assert.ok(afterPlace.events.some((ev) => ev.type === "led" && ev.payload === b3Off), "shelf light off at PLACED is in the log");
  assert.ok(afterPlace.events.some((ev) => ev.type === "led" && ev.payload === ledsOff), "leds_off at PLACED is in the log");

  const rejected = engine({ shelfGuide: true });
  reachLoaded(rejected);
  rejected.scan("ST:BAY:A2");
  const afterReject = rejected.getState();
  assert.equal(afterReject.message, "Wrong bay");
  assert.ok(afterReject.events.some((ev) => ev.type === "led" && ev.payload === b3Off), "shelf light off on rejection is in the log");

  const cancelled = engine({ shelfGuide: true });
  reachLoaded(cancelled);
  cancelled.scan("ST:BAY:B3");
  cancelled.cancelTask();
  const afterCancel = cancelled.getState();
  assert.equal(afterCancel.restockTask.status, "OPEN");
  assert.ok(afterCancel.events.some((ev) => ev.type === "led" && ev.payload === b3Off), "shelf light off on cancel is in the log");
  assert.ok(afterCancel.events.some((ev) => ev.type === "led" && ev.payload === ledsOff), "leds_off on cancel is in the log");

  const def = engine({ shelfGuide: false });
  const end = runMilestone(def, { includeWrongTote: true });
  assert.equal(end.restockTask.status, "VERIFIED");
  noShelfLedCommands(end, "default ST-M1");
  const ledPayloads = end.events.filter((ev) => ev.type === "led").map((ev) => ev.payload);
  assert.ok(ledPayloads.includes(s1On), "default mode still logs cart S1 on");
  assert.ok(ledPayloads.includes(ledsOff), "default mode logs leds_off at PLACED");
  assert.equal(ledPayloads.some((p) => /"slot":"(A[123]|B[123])"/.test(p)), false);
});
