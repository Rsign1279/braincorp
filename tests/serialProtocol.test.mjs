import { test } from "node:test";
import assert from "node:assert/strict";
import { SerialProtocol, CradleSimulator } from "../firmware/host/serialProtocol.mjs";

function parseOk(line) {
  const parsed = SerialProtocol.parseLine(line);
  assert.equal(parsed.ok, true, parsed.error);
  return parsed.value;
}

function parseFail(line, want) {
  const parsed = SerialProtocol.parseLine(line);
  assert.equal(parsed.ok, false);
  if (want) assert.match(parsed.error, want);
  return parsed;
}

function eventOk(obj) {
  const result = SerialProtocol.validateEvent(obj);
  assert.equal(result.ok, true, result.error);
}

function eventFail(obj, want) {
  const result = SerialProtocol.validateEvent(obj);
  assert.equal(result.ok, false);
  if (want) assert.match(result.error, want);
}

function commandOk(obj) {
  const result = SerialProtocol.validateCommand(obj);
  assert.equal(result.ok, true, result.error);
}

function commandFail(obj, want) {
  const result = SerialProtocol.validateCommand(obj);
  assert.equal(result.ok, false);
  if (want) assert.match(result.error, want);
}

test("parseLine accepts newline-delimited JSON objects, including CRLF and spaces", () => {
  assert.deepEqual(parseOk('{"t":"hello","fw":"0.1.0"}'), { t: "hello", fw: "0.1.0" });
  assert.deepEqual(parseOk('{"t":"hello","fw":"0.1.0"}\n'), { t: "hello", fw: "0.1.0" });
  assert.deepEqual(parseOk('{"t":"hello","fw":"0.1.0"}\r\n'), { t: "hello", fw: "0.1.0" });
  assert.deepEqual(parseOk('  {"t":"hello","fw":"0.1.0"}  \n'), { t: "hello", fw: "0.1.0" });
});

test("parseLine rejects empty, non-string, non-object, and invalid JSON", () => {
  parseFail("", /empty/);
  parseFail("   \n", /empty/);
  parseFail("\r\n", /empty/);
  parseFail(null, /string/);
  parseFail(undefined, /string/);
  parseFail(42, /string/);
  parseFail("{", /invalid JSON/);
  parseFail('{"t":', /invalid JSON/);
  parseFail("not json", /invalid JSON/);
  parseFail("[]", /object/);
  parseFail("null", /object/);
  parseFail('"hello"', /object/);
  parseFail("true", /object/);
  parseFail("0", /object/);
});

test("validateEvent accepts every firmware event type", () => {
  eventOk({ t: "hello", fw: "0.1.0" });
  eventOk({ t: "weight", bay: 1, g: 123.4, stable: true });
  eventOk({ t: "weight", bay: 2, g: 0, stable: false });
  eventOk({ t: "load", bay: 1, g: 850.2 });
  eventOk({ t: "unload", bay: 2, g: 12.0, tote_g: 840 });
  eventOk({ t: "wrong_slot", bay: 1, g: 8.5 });
  eventOk({ t: "zero_report", bay: 1, g: 2.1, limit_g: 15, ok: true });
  eventOk({ t: "zero_report", bay: 2, g: -20, limit_g: 15, ok: false });
  eventOk({ t: "ack", cmd: "tare", bay: 1 });
  eventOk({ t: "error", msg: "calibrate failed: zero reading" });
});

test("validateEvent allows extra fields but requires typed core fields", () => {
  eventOk({ t: "hello", fw: "0.1.0", calibrated: [true, false] });
  eventOk({ t: "weight", bay: 1, g: -0.5, stable: false, raw: 12345 });
  eventFail({}, /missing t/);
  eventFail({ t: "" }, /missing t/);
  eventFail({ t: 1, fw: "0.1.0" }, /missing t/);
  eventFail({ t: "hello" }, /fw/);
  eventFail({ t: "hello", fw: "" }, /fw/);
  eventFail({ t: "hello", fw: 1 }, /fw/);
  eventFail({ t: "weight", bay: 1, g: 1 }, /stable/);
  eventFail({ t: "weight", bay: 1, g: 1, stable: "true" }, /stable/);
  eventFail({ t: "weight", bay: 0, g: 1, stable: true }, /bay/);
  eventFail({ t: "weight", bay: 3, g: 1, stable: true }, /bay/);
  eventFail({ t: "weight", bay: "1", g: 1, stable: true }, /bay/);
  eventFail({ t: "weight", bay: 1.5, g: 1, stable: true }, /bay/);
  eventFail({ t: "load", bay: 1, g: NaN }, /g/);
  eventFail({ t: "load", bay: 1, g: Infinity }, /g/);
  eventFail({ t: "unload", bay: 1, g: "12" }, /g/);
  eventFail({ t: "wrong_slot", g: 1 }, /bay/);
  eventFail({ t: "zero_report", bay: 1, g: 0, limit_g: 15 }, /ok/);
  eventFail({ t: "zero_report", bay: 1, g: 0, limit_g: -1, ok: true }, /limit_g/);
  eventFail({ t: "zero_report", bay: 1, g: 0, limit_g: "15", ok: true }, /limit_g/);
  eventFail({ t: "ack" }, /cmd/);
  eventFail({ t: "ack", cmd: "" }, /cmd/);
  eventFail({ t: "error" }, /msg/);
  eventFail({ t: "error", msg: "" }, /msg/);
  eventFail({ t: "ping" }, /unknown event/);
  eventFail(null, /object/);
  eventFail([], /object/);
});

test("validateCommand accepts documented commands and rejects invalid ones", () => {
  commandOk({ cmd: "led", slot: "S2", on: true });
  // SPEC v0.1 §1: shelf LEDs are not in the MVP, so they are rejected unless explicitly enabled.
  commandFail({ cmd: "led", slot: "A1", on: true }, /shelf LEDs disabled/);
  assert.equal(SerialProtocol.validateCommand({ cmd: "led", slot: "B3", on: false }, { shelfLeds: true }).ok, true);
  commandOk({ cmd: "led", slot: "S1", on: true });
  commandOk({ cmd: "led", slot: "S2", on: false });
  commandOk({ cmd: "leds_off" });
  commandOk({ cmd: "tare", bay: 1 });
  commandOk({ cmd: "tare", bay: 2 });
  commandOk({ cmd: "calibrate", bay: 1, known_g: 500 });
  commandOk({ cmd: "calibrate", bay: 2, known_g: 500.5 });
  commandOk({ cmd: "zero_report" });

  commandFail({}, /missing cmd/);
  commandFail({ cmd: "" }, /missing cmd/);
  commandFail({ cmd: "blink" }, /unknown cmd/);
  commandFail({ cmd: "led", slot: "A4", on: true }, /slot/);
  commandFail({ cmd: "led", slot: "a1", on: true }, /slot/);
  commandFail({ cmd: "led", slot: "1", on: true }, /slot/);
  commandFail({ cmd: "led", slot: "S1" }, /on/);
  commandFail({ cmd: "led", slot: "S1", on: "true" }, /on/);
  commandFail({ cmd: "led", on: true }, /slot/);
  commandFail({ cmd: "tare" }, /bay/);
  commandFail({ cmd: "tare", bay: 0 }, /bay/);
  commandFail({ cmd: "tare", bay: "1" }, /bay/);
  commandFail({ cmd: "calibrate", bay: 1, known_g: 0 }, /known_g/);
  commandFail({ cmd: "calibrate", bay: 1, known_g: -500 }, /known_g/);
  commandFail({ cmd: "calibrate", bay: 1 }, /known_g/);
  commandFail({ cmd: "calibrate", bay: 1, known_g: Infinity }, /known_g/);
  commandFail(null, /object/);
});

test("buildCommand emits parseable, valid command lines with a trailing newline", () => {
  const cases = [
    ["led", { slot: "S2", on: true }, '{"cmd":"led","slot":"S2","on":true}\n'],
    ["led", { slot: "S1", on: false }, '{"cmd":"led","slot":"S1","on":false}\n'],
    ["leds_off", {}, '{"cmd":"leds_off"}\n'],
    ["tare", { bay: 1 }, '{"cmd":"tare","bay":1}\n'],
    ["calibrate", { bay: 2, known_g: 500 }, '{"cmd":"calibrate","bay":2,"known_g":500}\n'],
    ["zero_report", {}, '{"cmd":"zero_report"}\n'],
  ];
  for (const [cmd, fields, expected] of cases) {
    const line = SerialProtocol.buildCommand(cmd, fields);
    assert.equal(line, expected);
    assert.equal(line.endsWith("\n"), true);
    const parsed = parseOk(line);
    commandOk(parsed);
  }
});

test("buildCommand rejects invalid commands instead of emitting them", () => {
  assert.throws(() => SerialProtocol.buildCommand(), /cmd/);
  assert.throws(() => SerialProtocol.buildCommand(""), /cmd/);
  assert.throws(() => SerialProtocol.buildCommand("led", { slot: "Z9", on: true }), /slot/);
  assert.throws(() => SerialProtocol.buildCommand("tare", { bay: 3 }), /bay/);
  assert.throws(() => SerialProtocol.buildCommand("calibrate", { bay: 1, known_g: 0 }), /known_g/);
  assert.throws(() => SerialProtocol.buildCommand("nope"), /unknown cmd/);
  assert.throws(() => SerialProtocol.buildCommand("leds_off", null), /fields/);
});

test("constants and slot/bay maps match the two-bay cradle and A1–B3 shelves", () => {
  assert.equal(SerialProtocol.BAUD, 115200);
  assert.equal(SerialProtocol.FW_VERSION, "0.1.0");
  assert.equal(SerialProtocol.UNLOAD_DROP_FRAC, 0.6);
  assert.equal(SerialProtocol.STABLE_SAMPLES, 10);
  assert.equal(SerialProtocol.STABLE_BAND_G, 20);
  assert.equal(SerialProtocol.ZERO_LIMIT_G, 15);
  assert.deepEqual([...SerialProtocol.BAYS], [1, 2]);
  assert.equal(SerialProtocol.slotForBay(1), "S1");
  assert.equal(SerialProtocol.slotForBay(2), "S2");
  assert.equal(SerialProtocol.slotForBay(3), null);
  assert.equal(SerialProtocol.bayForSlot("S1"), 1);
  assert.equal(SerialProtocol.bayForSlot("S2"), 2);
  assert.equal(SerialProtocol.bayForSlot("A2"), null);
  assert.equal(SerialProtocol.isSlot("B3"), true);
  assert.equal(SerialProtocol.isSlot("C1"), false);
  assert.equal(SerialProtocol.isCradleSlot("S1"), true);
  assert.equal(SerialProtocol.isCradleSlot("A1"), false);
});

test("isStableWindow requires 10 samples inside a 20 g band", () => {
  assert.equal(SerialProtocol.isStableWindow([]), false);
  assert.equal(SerialProtocol.isStableWindow(Array(9).fill(100)), false);
  assert.equal(SerialProtocol.isStableWindow(Array(10).fill(100)), true);
  const within = [100, 105, 110, 108, 102, 100, 115, 119, 101, 110];
  // max 119, min 100, span 19 <= 20
  assert.equal(SerialProtocol.isStableWindow(within), true);
  const justOver = [100, 105, 110, 108, 102, 100, 115, 120.1, 101, 110];
  // span 20.1
  assert.equal(SerialProtocol.isStableWindow(justOver), false);
  assert.equal(SerialProtocol.isStableWindow([1, 2, NaN, 4, 5, 6, 7, 8, 9, 10]), false);
});

function settle(sim, bay, grams, n = SerialProtocol.STABLE_SAMPLES) {
  let last = [];
  for (let i = 0; i < n; i += 1) {
    last = sim.feedWeight(bay, grams);
  }
  return last;
}

test("simulator: stable load, then unload only on the lit cradle slot", () => {
  const sim = new CradleSimulator();
  const loading = settle(sim, 1, 800);
  const load = loading.find((e) => e.t === "load");
  assert.ok(load, "expected a load event after a stable 800 g");
  eventOk(load);
  assert.equal(load.bay, 1);
  assert.equal(load.g, 800);

  // Unlit lift is a wrong-slot event, not unload (SPEC R5).
  const wrongEvents = settle(sim, 1, 0);
  const wrong = wrongEvents.find((e) => e.t === "wrong_slot" || e.t === "unload");
  assert.ok(wrong);
  assert.equal(wrong.t, "wrong_slot");
  eventOk(wrong);
  assert.equal(wrong.bay, 1);

  const reload = settle(sim, 1, 800);
  assert.ok(reload.find((e) => e.t === "load"));
  const acks = sim.handleCommand(SerialProtocol.buildCommand("led", { slot: "S1", on: true }));
  eventOk(acks[0]);
  assert.equal(sim.leds.S1, true);
  const unloadEvents = settle(sim, 1, 10);
  const unload = unloadEvents.find((e) => e.t === "unload" || e.t === "wrong_slot");
  assert.ok(unload);
  assert.equal(unload.t, "unload");
  eventOk(unload);
});

test("simulator: a drop under 60% of tote mass is not an unload", () => {
  const sim = new CradleSimulator();
  settle(sim, 2, 1000);
  sim.handleCommand({ cmd: "led", slot: "S2", on: true });
  // 50% drop, still loaded
  const events = settle(sim, 2, 500);
  assert.equal(events.some((e) => e.t === "unload" || e.t === "wrong_slot"), false);
  // 60% drop exactly should unload
  const unloadEvents = settle(sim, 2, 400);
  const unload = unloadEvents.find((e) => e.t === "unload");
  assert.ok(unload, "a 60% drop on the lit slot should unload");
});

test("simulator: shelf LEDs are off by default and a shelf led command errors", () => {
  const sim = new CradleSimulator();
  const out = sim.handleCommand({ cmd: "led", slot: "A2", on: true });
  assert.equal(out[0].t, "error");
  assert.match(out[0].msg, /shelf LEDs disabled/);
  assert.equal(sim.leds.A2, false);
});

test("simulator (shelf LEDs enabled): at most one cradle LED and one shelf LED are on", () => {
  const sim = new CradleSimulator({ shelfLeds: true });
  sim.handleCommand({ cmd: "led", slot: "S1", on: true });
  sim.handleCommand({ cmd: "led", slot: "A2", on: true });
  assert.equal(sim.leds.S1, true);
  assert.equal(sim.leds.A2, true);
  sim.handleCommand({ cmd: "led", slot: "S2", on: true });
  assert.equal(sim.leds.S1, false);
  assert.equal(sim.leds.S2, true);
  assert.equal(sim.leds.A2, true);
  sim.handleCommand({ cmd: "led", slot: "B3", on: true });
  assert.equal(sim.leds.A2, false);
  assert.equal(sim.leds.B3, true);
  assert.equal(sim.leds.S2, true);
  sim.handleCommand({ cmd: "leds_off" });
  for (const slot of SerialProtocol.SLOTS) {
    assert.equal(sim.leds[slot], false);
  }
});

test("simulator: tare, calibrate, and zero_report follow the scale-health rule", () => {
  const sim = new CradleSimulator();
  // Raw counts look like 2x grams until calibrated.
  settle(sim, 1, 0);
  sim.handleCommand({ cmd: "tare", bay: 1 });
  settle(sim, 1, 1000);
  const cal = sim.handleCommand({ cmd: "calibrate", bay: 1, known_g: 500 });
  assert.equal(cal[0].t, "ack");
  assert.equal(cal[0].g, 500);
  settle(sim, 1, 0);
  const reports = sim.handleCommand("{\"cmd\":\"zero_report\"}\n");
  assert.equal(reports.length, 2);
  for (const ev of reports) {
    eventOk(ev);
    assert.equal(ev.t, "zero_report");
    assert.equal(ev.limit_g, 15);
  }
  const bay1 = reports.find((e) => e.bay === 1);
  assert.equal(bay1.ok, true);
  assert.ok(Math.abs(bay1.g) <= 15);

  // Drift past 15 g fails scale health.
  settle(sim, 1, 40); // (40-0)*0.5 = 20 g
  const drifted = sim.handleCommand({ cmd: "zero_report" }).find((e) => e.bay === 1);
  assert.equal(drifted.ok, false);
  assert.equal(drifted.g, 20);
});

test("simulator: invalid commands yield error events, not throws", () => {
  const sim = new CradleSimulator();
  const badJson = sim.handleCommand("not-json");
  assert.equal(badJson[0].t, "error");
  eventOk(badJson[0]);
  const badCmd = sim.handleCommand({ cmd: "led", slot: "Z1", on: true });
  assert.equal(badCmd[0].t, "error");
  const badBay = sim.feedWeight(9, 10);
  assert.equal(badBay[0].t, "error");
  const zeroCal = sim.handleCommand({ cmd: "calibrate", bay: 1, known_g: 500 });
  assert.equal(zeroCal[0].t, "error");
  assert.match(zeroCal[0].msg, /zero/);
});

test("unstable samples do not fire load or unload", () => {
  const sim = new CradleSimulator();
  // Alternate widely so the 10-sample window never stays within 20 g.
  for (let i = 0; i < 20; i += 1) {
    const events = sim.feedWeight(1, i % 2 === 0 ? 0 : 800);
    assert.equal(events[0].stable, false);
    assert.equal(events.some((e) => e.t === "load"), false);
  }
});
