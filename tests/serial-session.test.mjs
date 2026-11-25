import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SerialProtocol, CradleSimulator } from "../firmware/host/serialProtocol.mjs";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { SwitchableCradle } from "../app/lib/hardware.mjs";
import { createLineFramer } from "../app/lib/serial-framing.mjs";
import {
  createSerialSession,
  mapInboundLine,
  buildOutboundCommand,
  isShelfLedCommand,
  HELLO_TIMEOUT_MS,
  HELLO_TIMEOUT_MESSAGE,
  SERIAL_DISCONNECTED,
} from "../app/lib/serial-session.mjs";
import { reachLoaded, passingFreshCheck } from "../app/lib/scenarios.mjs";
import {
  evaluateResumeAfterReconnect,
  hardwareLostMessage,
  HARDWARE_LOST,
  CANCEL_ONLY,
  SIM_WEIGHT_REJECTED,
  MODE_SWITCH_MID_RUN,
  VALIDITY_PENDING,
} from "../app/lib/serial-resume.mjs";
import { MESSAGES } from "../app/lib/qr.mjs";

const baseRules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));

function feedStable(sim, bay, grams, count = SerialProtocol.STABLE_SAMPLES) {
  const evs = [];
  for (let i = 0; i < count; i++) evs.push(...sim.feedWeight(bay, grams));
  return evs;
}


function engine(hardware) {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...baseRules }, hardware });
}

function lastOf(e, type) {
  return e.getState().events.filter((ev) => ev.type === type).at(-1);
}

/** Drive a live (serial) task to LOADED or AT_BAY with fake protocol lines. */
function liveTo(e, status = "AT_BAY") {
  e.connectSerial({ fw: "0.1.0" });
  e.claim();
  if (status === "CLAIMED") return e;
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
  if (status === "LOADED") return e;
  e.scan("ST:BAY:B3");
  if (status === "AT_BAY") return e;
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  if (status === "PLACED") return e;
  if (status === "PARTIAL") {
    passingFreshCheck(e, { visibleQty: 1 });
    return e;
  }
  if (status === "VERIFIED") {
    passingFreshCheck(e, { visibleQty: 2 });
    return e;
  }
  return e;
}

test("line framer splits LF and CRLF and holds a partial trailing chunk", () => {
  const f = createLineFramer();
  assert.deepEqual(f.push('{"t":"hel'), []);
  const a = f.push('lo","fw":"0.1.0"}\n{"t":"weight","bay":1,"g":1');
  assert.deepEqual(a, ['{"t":"hello","fw":"0.1.0"}']);
  const b = f.push('.5,"stable":true}\r\n');
  assert.deepEqual(b, ['{"t":"weight","bay":1,"g":1.5,"stable":true}']);
});

test("mapInboundLine accepts hello and CradleSimulator event lines", () => {
  const hello = mapInboundLine('{"t":"hello","fw":"0.1.0"}');
  assert.equal(hello.ok, true);
  assert.equal(hello.event.t, "hello");
  const sim = new CradleSimulator();
  sim.handleCommand(SerialProtocol.buildCommand("tare", { bay: 1 }));
  const evs = feedStable(sim, 1, 850);
  const load = evs.find((e) => e.t === "load");
  assert.ok(load);
  const mapped = mapInboundLine(`${JSON.stringify(load)}\n`);
  assert.equal(mapped.ok, true);
  assert.equal(mapped.event.t, "load");
  assert.equal(mapInboundLine("not-json").ok, false);
});

test("hello is required before any command is sent; shelf LEDs are never built", () => {
  const clock = createClock();
  clock.freeze(1_000);
  const s = createSerialSession({ now: () => clock.now() });
  s.startWaiting();
  const early = s.enqueueCommand("led", { slot: "S1", on: true });
  assert.equal(early.ok, false);
  assert.match(early.error, /hello/i);
  const hello = s.handleLine('{"t":"hello","fw":"0.1.0"}');
  assert.equal(hello.hello, true);
  assert.equal(hello.status, "live");
  assert.equal(hello.fw, "0.1.0");
  const led = s.enqueueCommand("led", { slot: "S1", on: true });
  assert.equal(led.ok, true);
  assert.equal(led.line, SerialProtocol.buildCommand("led", { slot: "S1", on: true }));
  assert.equal(isShelfLedCommand("led", { slot: "B3", on: true }), true);
  const shelf = s.enqueueCommand("led", { slot: "B3", on: true });
  assert.equal(shelf.ok, false);
  assert.equal(shelf.line, null);
  assert.equal(buildOutboundCommand("leds_off").ok, true);
});

test("waiting for hello times out after 5 s with a clear message", () => {
  const clock = createClock();
  clock.freeze(10_000);
  const s = createSerialSession({ now: () => clock.now() });
  s.startWaiting();
  clock.advance(HELLO_TIMEOUT_MS - 1);
  assert.equal(s.tick().status, "waiting-hello");
  clock.advance(1);
  const st = s.tick();
  assert.equal(st.status, "timed-out");
  assert.equal(st.error, HELLO_TIMEOUT_MESSAGE);
  assert.equal(s.enqueueCommand("leds_off").ok, false);
});

test("simulator-style weight/load/unload lines map through parseLine after hello", () => {
  const s = createSerialSession();
  s.startWaiting();
  s.handleLine('{"t":"hello","fw":"0.1.0"}');
  const sim = new CradleSimulator();
  sim.handleCommand(SerialProtocol.buildCommand("led", { slot: "S1", on: true }));
  const loaded = feedStable(sim, 1, 2500);
  const load = loaded.find((e) => e.t === "load");
  assert.equal(s.handleLine(JSON.stringify(load)).event.t, "load");
  const lifted = feedStable(sim, 1, 0);
  const unload = lifted.find((e) => e.t === "unload");
  assert.ok(unload);
  assert.equal(s.handleLine(JSON.stringify(unload)).event.t, "unload");
  const chunked = s.pushChunk(`{"t":"weight","bay":2,"g":10,"stable":true}\n`);
  assert.equal(chunked[0].event.t, "weight");
});

test("disconnect returns the session to simulated and does not invent an unload", () => {
  const s = createSerialSession();
  s.startWaiting();
  s.handleLine('{"t":"hello","fw":"0.1.0"}');
  const evs = [];
  const line = s.handleLine('{"t":"weight","bay":1,"g":100,"stable":true}');
  evs.push(line.event);
  const st = s.disconnect(SERIAL_DISCONNECTED);
  assert.equal(st.status, "disconnected");
  assert.equal(s.enqueueCommand("leds_off").ok, false);
  assert.equal(evs.some((e) => e.t === "unload"), false);
});

test("engine tags serial cradle events and does not auto-advance on disconnect", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "AT_BAY");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  assert.equal(e.getState().hardware.mode, "LIVE");
  assert.equal(e.getState().simulated, false);
  e.ingestSerialEvents([{ t: "weight", bay: 1, g: 2500, stable: true }]);
  const weight = lastOf(e, "weight");
  assert.equal(weight.source, "serial");
  assert.equal(e.getState().cradle.S1.grams, 2500);
  const statusBefore = e.getState().restockTask.status;
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  assert.equal(e.getState().restockTask.status, "PLACED");
  assert.equal(lastOf(e, "removed").source, "serial");
  const outbound = e.takeSerialOutbound();
  assert.ok(outbound.some((line) => line.includes("leds_off")), "PLACED should queue leds_off for the cart");
  assert.equal(outbound.some((line) => /"slot":"(A[123]|B[123])"/.test(line)), false);
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  assert.equal(e.getState().hardware.mode, "HARDWARE LOST");
  assert.equal(e.getState().hardware.held, false);
  assert.equal(e.getState().restockTask.status, "PLACED", "disconnect must not change the task");
  assert.equal(e.getState().message, HARDWARE_LOST);
  assert.equal(lastOf(e, "serial").message, HARDWARE_LOST);
  assert.equal(e.getState().hardware.endOfRunZeroRequired, true);
  assert.equal(statusBefore, "AT_BAY");
});

test("simulated lifts still work when the cart is not connected, and are tagged sim", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  reachLoaded(e);
  e.scan("ST:BAY:B3");
  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(e.getState().restockTask.status, "PLACED");
  assert.equal(lastOf(e, "removed").source, "sim");
  assert.equal(e.getState().hardware.mode, "SIMULATED");
});

test("SwitchableCradle never queues a shelf led command", () => {
  const hw = new SwitchableCradle();
  hw.goLive({ fw: "0.1.0" });
  hw.command("led", { slot: "B3", on: true });
  hw.command("led", { slot: "S1", on: true });
  const out = hw.takeOutbound();
  assert.deepEqual(out, [SerialProtocol.buildCommand("led", { slot: "S1", on: true })]);
});

test("evaluateResumeAfterReconnect resumes only CLAIMED after hello + passing zero (SPEC c5955cf)", () => {
  const pass = { accepted: true };
  const fail = { accepted: false, message: MESSAGES.recalibrate };
  assert.equal(evaluateResumeAfterReconnect({ status: "CLAIMED", hello: false, zeroCheck: pass }).resume, false);
  assert.equal(evaluateResumeAfterReconnect({ status: "CLAIMED", hello: false, zeroCheck: pass }).message, HARDWARE_LOST);
  assert.equal(evaluateResumeAfterReconnect({ status: "CLAIMED", hello: true, zeroCheck: null }).resume, false);
  assert.equal(evaluateResumeAfterReconnect({ status: "CLAIMED", hello: true, zeroCheck: fail }).message, MESSAGES.recalibrate);
  assert.equal(evaluateResumeAfterReconnect({ status: "CLAIMED", hello: true, zeroCheck: pass }).resume, true);
  for (const status of ["LOADED", "AT_BAY"]) {
    const d = evaluateResumeAfterReconnect({ status, hello: true, zeroCheck: pass });
    assert.equal(d.resume, false);
    assert.equal(d.cancelOnly, true);
    assert.equal(d.hold, true);
    assert.equal(d.message, CANCEL_ONLY);
    assert.equal(hardwareLostMessage(d), `${HARDWARE_LOST} — ${CANCEL_ONLY}`);
  }
  for (const status of ["PLACED", "PARTIAL", "VERIFIED"]) {
    const d = evaluateResumeAfterReconnect({ status, hello: true, zeroCheck: pass });
    assert.equal(d.hold, false);
    assert.equal(d.resume, false);
    assert.equal(d.endOfRunZero, true);
    assert.equal(d.runValid, true);
    assert.equal(d.invalidateOnDisconnect, false);
    const noHello = evaluateResumeAfterReconnect({ status, hello: false, zeroCheck: pass });
    assert.equal(noHello.hold, false);
    assert.equal(noHello.runValid, VALIDITY_PENDING);
    const noZero = evaluateResumeAfterReconnect({ status, hello: true, zeroCheck: null });
    assert.equal(noZero.runValid, VALIDITY_PENDING);
    const failed = evaluateResumeAfterReconnect({ status, hello: true, zeroCheck: fail });
    assert.equal(failed.runValid, false);
  }
});

test("mid-run SIM to LIVE switch is rejected; sim lift still works for a sim-started run", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  reachLoaded(e);
  e.scan("ST:BAY:B3");
  const st = e.connectSerial({ fw: "0.1.0" });
  assert.equal(st.hardware.mode, "SIMULATED");
  assert.equal(st.message, MODE_SWITCH_MID_RUN);
  assert.equal(lastOf(e, "serial").accepted, false);
  e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(e.getState().restockTask.status, "PLACED");
  assert.equal(lastOf(e, "removed").source, "sim");
});


for (const status of ["LOADED", "AT_BAY"]) {
  test(`pull mid-task at ${status}: HARDWARE LOST, sim lift rejected, run invalid`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    assert.equal(e.getState().restockTask.status, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    const st = e.getState();
    assert.equal(st.hardware.mode, "HARDWARE LOST");
    assert.equal(st.hardware.cancelOnly, true);
    assert.equal(st.message, `${HARDWARE_LOST} — ${CANCEL_ONLY}`);
    assert.equal(st.restockTask.status, status);
    assert.equal(st.simulated, false);
    assert.equal(e.getRunMeta().runValid, false);
    const lift = e.simulateRemoval("S1", { dropFraction: 1 });
    assert.equal(lift.restockTask.status, status, "sim lift must not advance a live task");
    assert.equal(lift.message, SIM_WEIGHT_REJECTED);
    const ev = lastOf(e, "removed");
    assert.equal(ev.accepted, false);
    assert.equal(ev.message, SIM_WEIGHT_REJECTED);
    assert.equal(ev.source, "sim");
    assert.equal(e.getRunMeta().runValid, false);
  });

  test(`pull at ${status}: reconnect + hello + zero stays stuck; cancel and re-claim work`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    e.connectSerial({ fw: "0.1.0" });
    const stream = e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
    assert.equal(stream.hardware.mode, "HARDWARE LOST");
    assert.equal(stream.hardware.cancelOnly, true);
    assert.equal(stream.restockTask.status, status);
    assert.equal(stream.message, `${HARDWARE_LOST} — ${CANCEL_ONLY}`);
    assert.equal(e.getRunMeta().runValid, false);
    const cancelled = e.cancelTask();
    assert.equal(cancelled.restockTask.status, "OPEN");
    assert.equal(lastOf(e, "task_cancelled").accepted, true);
    assert.equal(lastOf(e, "task_cancelled").state, status);
    assert.equal(e.getRunMeta().runValid, false);
    e.recordTare("before", 0, "S1");
    e.claim();
    assert.equal(e.getState().restockTask.status, "CLAIMED");
    assert.equal(e.getRunMeta().runValid, false, "run stays invalid for scoring after cancel and a fresh claim");
  });
}

test("reconnect without hello stays stuck in HARDWARE LOST", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "AT_BAY");
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  const zero = e.resumeZeroCheck({ grams: 0 });
  assert.equal(zero.hardware.mode, "HARDWARE LOST");
  assert.equal(zero.restockTask.status, "AT_BAY");
  assert.equal(zero.message, `${HARDWARE_LOST} — ${CANCEL_ONLY}`);
  assert.equal(e.getRunMeta().runValid, false);
});

test("pull at CLAIMED: reconnect + hello + passing zero resumes (run stays invalid)", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "CLAIMED");
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  assert.equal(e.getState().hardware.mode, "HARDWARE LOST");
  assert.equal(e.getState().hardware.cancelOnly, false);
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  assert.equal(e.getRunMeta().runValid, false);
  e.connectSerial({ fw: "0.1.0" });
  const failed = e.resumeZeroCheck({ grams: 2500 });
  assert.equal(failed.hardware.mode, "HARDWARE LOST");
  assert.equal(failed.restockTask.status, "CLAIMED");
  assert.equal(failed.message, MESSAGES.recalibrate);
  const stream = e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
  assert.equal(stream.hardware.mode, "LIVE");
  assert.equal(stream.restockTask.status, "CLAIMED");
  assert.equal(stream.message, "");
  assert.equal(e.getRunMeta().runValid, false, "disconnect already invalidated the run for scoring");
  e.scan("ST:TOTE:T01");
  assert.equal(e.getState().restockTask.scannedTote, "T01");
  assert.equal(e.getState().restockTask.status, "CLAIMED");
});

test("cancel during HARDWARE LOST keeps the mode; sim weights stay rejected (SPEC §1 e9971df, Sentinel C1)", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "AT_BAY");
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  const cancelled = e.cancelTask();
  assert.equal(cancelled.restockTask.status, "OPEN");
  assert.equal(lastOf(e, "task_cancelled").accepted, true);
  assert.equal(lastOf(e, "task_cancelled").state, "AT_BAY");
  assert.notEqual(cancelled.hardware.mode, "SIMULATED", "cancel must not change the mode");
  assert.equal(cancelled.hardware.mode, "HARDWARE LOST");
  e.claim();
  assert.equal(e.getState().restockTask.status, "CLAIMED");
  assert.equal(e.getRunMeta().runValid, false);
  const removed = e.simulateRemoval("S1", { dropFraction: 1 });
  assert.equal(removed.restockTask.status, "CLAIMED", "a simulated removal on this task is rejected");
  assert.equal(lastOf(e, "removed").accepted, false);
  assert.equal(lastOf(e, "removed").message, SIM_WEIGHT_REJECTED);
  const placed = e.placeTote("S1", "T01");
  assert.equal(placed.restockTask.status, "CLAIMED");
  assert.equal(e.getState().events.some((ev) => ev.type === "removed" && ev.accepted === true && ev.source === "sim"), false);
});

test("R6-4: cancel during HARDWARE LOST at AT_BAY turns engine cart LEDs off to match the leds_off log", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "AT_BAY");
  assert.equal(e.getState().cartLeds.S1, true);
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  const cancelled = e.cancelTask();
  assert.equal(cancelled.restockTask.status, "OPEN");
  assert.equal(cancelled.cartLeds.S1, false, "engine cart LED must go off with the leds_off log");
  assert.equal(cancelled.cartLeds.S2, false);
  assert.equal(cancelled.cradle.S1.led, false);
  assert.equal(hw.getLeds().S1, false);
  assert.equal(hw.getLeds().S2, false);
  const ledOff = e.getState().events.filter((ev) => ev.type === "led" && String(ev.message ?? ev.payload ?? "").includes("leds_off")).at(-1);
  assert.ok(ledOff, "N4: leds_off must be logged when the cart LED was on");
});

test("R6-4: after hello the app re-sends its authoritative cart LED command (protocol has no LED query)", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "AT_BAY");
  assert.equal(e.getState().cartLeds.S1, true);
  e.takeSerialOutbound();
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  e.connectSerial({ fw: "0.1.0" });
  const out = e.takeSerialOutbound();
  const want = SerialProtocol.buildCommand("led", { slot: "S1", on: true }).trim();
  assert.ok(
    out.some((line) => String(line).trim() === want),
    `expected ${want} in outbound after hello, got ${JSON.stringify(out)}`,
  );
  assert.equal(e.getState().cartLeds.S1, true);
  assert.equal(hw.getLeds().S1, true);
  // cancel-then-reconnect: board booted off, app must push leds_off
  const e2 = engine(new SwitchableCradle());
  liveTo(e2, "AT_BAY");
  e2.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  e2.cancelTask();
  e2.takeSerialOutbound();
  e2.connectSerial({ fw: "0.1.0" });
  const offOut = e2.takeSerialOutbound();
  const wantOff = SerialProtocol.buildCommand("leds_off", {}).trim();
  assert.ok(
    offOut.some((line) => String(line).trim() === wantOff),
    `expected ${wantOff} after cancel+hello, got ${JSON.stringify(offOut)}`,
  );
  assert.equal(e2.getState().cartLeds.S1, false);
  assert.equal(e2.getState().cartLeds.S2, false);
});

test("R8-1: hello LED resync is logged once per N4, with no duplicate send and no shelf command", () => {
  const off = SerialProtocol.buildCommand("leds_off", {}).trim();
  const s1on = SerialProtocol.buildCommand("led", { slot: "S1", on: true }).trim();
  const wantByStatus = {
    CLAIMED: off,
    LOADED: off,
    AT_BAY: s1on,
    PLACED: off,
    PARTIAL: off,
    VERIFIED: off,
  };
  const shelfRe = /"slot"\s*:\s*"(A[123]|B[123])"/;
  for (const at of Object.keys(wantByStatus)) {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, at);
    e.takeSerialOutbound();
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    const afterDrop = (e.takeSerialOutbound() ?? []).map((line) => String(line).trim());
    assert.equal(afterDrop.some((line) => line === off || line === s1on || shelfRe.test(line)), false, `${at}: no LED resync before hello`);
    const nLed = e.getState().events.filter((ev) => ev.type === "led").length;
    e.connectSerial({ fw: "0.1.0" });
    const want = wantByStatus[at];
    const out = (e.takeSerialOutbound() ?? []).map((line) => String(line).trim());
    const ledLines = out.filter((line) => line === off || line.includes('"cmd":"led"') || line.includes('"cmd": "led"'));
    assert.equal(ledLines.filter((line) => line === want).length, 1, `${at}: expected one ${want}, got ${JSON.stringify(out)}`);
    assert.equal(ledLines.length, 1, `${at}: no duplicate LED sends, got ${JSON.stringify(ledLines)}`);
    assert.equal(out.some((line) => shelfRe.test(line)), false, `${at}: no A1–B3 command in ${JSON.stringify(out)}`);
    const added = e.getState().events.filter((ev) => ev.type === "led").slice(nLed);
    const addedMatch = added.filter((ev) => {
      const blob = `${ev.message ?? ""} ${ev.payload ?? ""}`;
      return blob.includes(want) || (want.includes("leds_off") && blob.includes("leds_off"))
        || (at === "AT_BAY" && /S1 LED on/.test(blob));
    });
    assert.equal(addedMatch.length, 1, `${at}: one new type=led log for the resync, got ${added.map((ev) => `${ev.message}|${ev.payload}`).join(" || ") || "none"}`);
    assert.equal(addedMatch[0].type, "led");
    assert.equal(addedMatch[0].accepted, true);
  }
});

for (const status of ["PLACED", "PARTIAL"]) {
  test(`pull at ${status}: shelf check before reconnect leaves validity pending, then passing zero is valid`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    assert.equal(e.getState().restockTask.status, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    const st = e.getState();
    assert.equal(st.hardware.mode, "HARDWARE LOST");
    assert.equal(st.hardware.held, false);
    assert.equal(st.hardware.cancelOnly, false);
    assert.equal(st.restockTask.status, status);
    assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING);
    assert.equal(lastOf(e, "tare").accepted, VALIDITY_PENDING);
    assert.equal(lastOf(e, "tare").message, VALIDITY_PENDING);
    e.scan("ST:BAY:B3");
    e.scan("ST:SKU:DEMO-CEREAL");
    const checked = passingFreshCheck(e, { visibleQty: 2 });
    assert.equal(checked.restockTask.status, "VERIFIED");
    assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING, "shelf check must not mark the run invalid");
    e.connectSerial({ fw: "0.1.0" });
    const zero = e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
    assert.equal(zero.hardware.endOfRunZeroPassed, true);
    assert.equal(e.getRunMeta().runValid, true);
  });

  test(`pull at ${status}: shelf check before reconnect leaves validity pending, then failing zero is invalid`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    const checked = passingFreshCheck(e, { visibleQty: 2 });
    assert.equal(checked.restockTask.status, "VERIFIED");
    assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING);
    e.connectSerial({ fw: "0.1.0" });
    const failed = e.resumeZeroCheck({ grams: 2500 });
    assert.equal(failed.message, MESSAGES.recalibrate);
    assert.equal(e.getRunMeta().runValid, false);
  });

  test(`pull at ${status}: never reconnect at run end marks the run invalid`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    const checked = passingFreshCheck(e, { visibleQty: 2 });
    assert.equal(checked.restockTask.status, "VERIFIED");
    assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING);
    const ended = e.endRun();
    assert.equal(e.getRunMeta().runValid, false, "ending the run without a passing end-of-run zero is invalid");
    assert.equal(ended.restockTask.status, "VERIFIED");
  });

  test(`pull at ${status}: run valid after reconnect + hello + passing zero (zero before shelf check)`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    e.connectSerial({ fw: "0.1.0" });
    const zero = e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
    assert.equal(zero.hardware.endOfRunZeroPassed, true);
    assert.equal(e.getRunMeta().runValid, true);
    const checked = passingFreshCheck(e, { visibleQty: 2 });
    assert.equal(checked.restockTask.status, "VERIFIED");
    assert.equal(e.getRunMeta().runValid, true);
  });

  test(`pull at ${status}: run invalid if the end-of-run zero check fails (zero before shelf check)`, () => {
    const hw = new SwitchableCradle();
    const e = engine(hw);
    liveTo(e, status);
    e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
    e.connectSerial({ fw: "0.1.0" });
    const failed = e.resumeZeroCheck({ grams: 2500 });
    assert.equal(failed.message, MESSAGES.recalibrate);
    assert.equal(e.getRunMeta().runValid, false);
    const checked = passingFreshCheck(e, { visibleQty: 2 });
    assert.equal(checked.restockTask.status, "VERIFIED");
    assert.equal(e.getRunMeta().runValid, false);
  });
}

test("drop after VERIFIED: task unchanged, validity pending, then same end-of-run zero rule", () => {
  const hw = new SwitchableCradle();
  const e = engine(hw);
  liveTo(e, "VERIFIED");
  assert.equal(e.getState().restockTask.status, "VERIFIED");
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  const lost = e.getState();
  assert.equal(lost.restockTask.status, "VERIFIED", "task is unchanged after a drop at VERIFIED");
  assert.equal(lost.hardware.held, false);
  assert.equal(lost.hardware.endOfRunZeroRequired, true);
  assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING);
  assert.equal(lastOf(e, "tare").message, VALIDITY_PENDING);

  e.connectSerial({ fw: "0.1.0" });
  const zero = e.ingestSerialEvents([{ t: "weight", bay: 1, g: 0, stable: true }]);
  assert.equal(zero.restockTask.status, "VERIFIED");
  assert.equal(zero.hardware.endOfRunZeroPassed, true);
  assert.equal(e.getRunMeta().runValid, true);
});

test("drop after VERIFIED: failing zero is invalid; never reconnect at run end is invalid", () => {
  const hw = new SwitchableCradle();
  const fail = engine(hw);
  liveTo(fail, "VERIFIED");
  fail.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  assert.equal(fail.getState().restockTask.status, "VERIFIED");
  assert.equal(fail.getRunMeta().runValid, VALIDITY_PENDING);
  fail.connectSerial({ fw: "0.1.0" });
  const failed = fail.resumeZeroCheck({ grams: 2500 });
  assert.equal(failed.message, MESSAGES.recalibrate);
  assert.equal(failed.restockTask.status, "VERIFIED");
  assert.equal(fail.getRunMeta().runValid, false);

  const none = engine(new SwitchableCradle());
  liveTo(none, "VERIFIED");
  none.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  assert.equal(none.getRunMeta().runValid, VALIDITY_PENDING);
  none.endRun();
  assert.equal(none.getState().restockTask.status, "VERIFIED");
  assert.equal(none.getRunMeta().runValid, false);
});
