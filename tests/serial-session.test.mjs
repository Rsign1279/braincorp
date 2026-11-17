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
import { reachLoaded } from "../app/lib/scenarios.mjs";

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
  reachLoaded(e);
  e.scan("ST:BAY:B3");
  assert.equal(e.getState().restockTask.status, "AT_BAY");
  const statusBefore = e.getState().restockTask.status;
  e.connectSerial({ fw: "0.1.0" });
  assert.equal(e.getState().hardware.mode, "LIVE");
  assert.equal(e.getState().simulated, false);
  e.ingestSerialEvents([{ t: "weight", bay: 1, g: 2500, stable: true }]);
  const weight = lastOf(e, "weight");
  assert.equal(weight.source, "serial");
  assert.equal(e.getState().cradle.S1.grams, 2500);
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  assert.equal(e.getState().restockTask.status, "PLACED");
  assert.equal(lastOf(e, "removed").source, "serial");
  const outbound = e.takeSerialOutbound();
  assert.ok(outbound.some((line) => line.includes("leds_off")), "PLACED should queue leds_off for the cart");
  assert.equal(outbound.some((line) => /"slot":"(A[123]|B[123])"/.test(line)), false);
  e.disconnectSerial({ reason: SERIAL_DISCONNECTED });
  assert.equal(e.getState().hardware.mode, "SIMULATED");
  assert.equal(e.getState().restockTask.status, "PLACED", "disconnect must not change the task");
  assert.equal(lastOf(e, "serial").message, "cart disconnected");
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
