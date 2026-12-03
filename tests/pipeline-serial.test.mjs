// Pulse: hardware-pipeline regression tests (qa/pipeline/REPORT.md).
// Pure JS, no hardware: the pty fault-injection harness lives in qa/pipeline/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as settleEvents } from "node:timers/promises";
import { SerialProtocol, CradleSimulator } from "../firmware/host/serialProtocol.mjs";
import { createLineFramer } from "../app/lib/serial-framing.mjs";
import { createSerialSession } from "../app/lib/serial-session.mjs";
import { createCartSerialClient } from "../app/lib/web-serial.mjs";

const ino = readFileSync(new URL("../firmware/stocktrace_cradle/stocktrace_cradle.ino", import.meta.url), "utf8");
const enc = new TextEncoder();

test("pipeline: an old port disconnect cannot close its replacement", async t => {
  class Port extends EventTarget {
    closeCount = 0;
    async open() {
      this.readable = new ReadableStream({
        start: controller => controller.enqueue(enc.encode('{"t":"hello","fw":"0.1.0"}\n')),
      });
    }
    async close() { this.closeCount++; }
  }
  const oldPort = new Port();
  const newPort = new Port();
  const available = [oldPort, newPort];
  const navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { serial: { requestPort: async () => available.shift() } },
  });
  t.after(() => {
    if (navigator) Object.defineProperty(globalThis, "navigator", navigator);
    else delete globalThis.navigator;
  });
  const client = createCartSerialClient();
  try {
    await client.connect();
    await settleEvents();
    assert.equal(client.session.getState().status, "live");
    await client.disconnect();
    await client.connect();
    await settleEvents();
    oldPort.dispatchEvent(new Event("disconnect"));
    await settleEvents();
    assert.equal(client.session.getState().status, "live");
    assert.equal(newPort.closeCount, 0);
    newPort.dispatchEvent(new Event("disconnect"));
    await settleEvents();
    assert.equal(client.session.getState().status, "disconnected");
    assert.equal(newPort.closeCount, 1);
  } finally {
    await client.disconnect();
  }
});

function settle(sim, bay, g, n = SerialProtocol.STABLE_SAMPLES) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...sim.feedWeight(bay, g));
  return out;
}

/** Feed bytes the way web-serial.mjs readLoop does: TextDecoder(stream) -> pushChunk. */
function feed(session, chunks) {
  const dec = new TextDecoder();
  const out = [];
  for (const c of chunks) out.push(...session.pushChunk(dec.decode(c, { stream: true })));
  return out;
}

test("pipeline: {cmd:hello} is a valid command and the simulator re-announces", () => {
  assert.equal(SerialProtocol.buildCommand("hello"), '{"cmd":"hello"}\n');
  const sim = new CradleSimulator();
  const [ev] = sim.handleCommand('{"cmd":"hello"}\n');
  assert.equal(ev.t, "hello");
  assert.equal(SerialProtocol.validateEvent(ev).ok, true);
  assert.deepEqual(ev.calibrated, [false, false]);
});

test("pipeline: calibrate known_g above 100 kg is rejected like the firmware", () => {
  assert.equal(SerialProtocol.validateCommand({ cmd: "calibrate", bay: 1, known_g: 100000 }).ok, true);
  assert.match(SerialProtocol.validateCommand({ cmd: "calibrate", bay: 1, known_g: 1e39 }).error, /known_g/);
});

test("pipeline: simulator tare with a tote on the bay does not fire a false unload (firmware parity)", () => {
  const sim = new CradleSimulator();
  sim.handleCommand({ cmd: "led", slot: "S1", on: true });
  const loaded = settle(sim, 1, 800);
  assert.ok(loaded.some((e) => e.t === "load"));
  sim.handleCommand({ cmd: "tare", bay: 1 });
  const after = settle(sim, 1, 800, 20);
  assert.equal(after.some((e) => e.t === "unload" || e.t === "wrong_slot"), false);
});

test("pipeline: simulator calibrate forgets tote_g in old units (firmware parity)", () => {
  const sim = new CradleSimulator();
  settle(sim, 1, 0);
  sim.handleCommand({ cmd: "tare", bay: 1 });
  settle(sim, 1, 1000); // load at 1000 raw
  sim.handleCommand({ cmd: "calibrate", bay: 1, known_g: 500 });
  const after = settle(sim, 1, 1000, 12); // same mass, now reads 500 g
  assert.equal(after.some((e) => e.t === "unload" || e.t === "wrong_slot"), false);
  const reload = after.find((e) => e.t === "load");
  assert.ok(reload && Math.abs(reload.g - 500) < 0.5);
});

test("pipeline: browser session drops garbage, non-UTF8 and bad events but stays live", () => {
  const s = createSerialSession({ now: () => 0 });
  s.startWaiting();
  const res = feed(s, [
    enc.encode("ets Jun  8 2016 00:22:57\r\nrst:0x1 (POWERON_RESET)\r\n"),
    enc.encode('{"t":"hello","fw":"0.1.0","calibrated":[true,true]}\n'),
    Uint8Array.from([0xff, 0xfe, 0x00, 0x80, 0x0a]),
    enc.encode('{"t":"weight","bay":9,"g":1,"stable":true}\n[1,2]\n{"t":"load","bay":1,"g":NaN}\n\r\n'),
    enc.encode('{"t":"weight","bay":1,"g":12.5,"stable":true}\n'),
  ]);
  assert.equal(s.getState().status, "live");
  const good = res.filter((r) => r.ok);
  assert.deepEqual(good.map((r) => r.event.t), ["hello", "weight"]);
  assert.equal(good[1].event.g, 12.5);
});

test("pipeline: a multi-byte char split across USB chunks and a line split mid-number reassemble", () => {
  const s = createSerialSession({ now: () => 0 });
  s.startWaiting();
  const bytes = enc.encode('{"t":"hello","fw":"0.1.0"}\n{"t":"error","msg":"bay 1 \u00b5 test"}\n');
  const cut = bytes.indexOf(0xc2) + 1; // inside the 2-byte UTF-8 sequence
  const res = feed(s, [bytes.slice(0, 20), bytes.slice(20, cut), bytes.slice(cut)]);
  assert.deepEqual(res.filter((r) => r.ok).map((r) => r.event.msg ?? r.event.fw), ["0.1.0", "bay 1 \u00b5 test"]);
});

test("pipeline: a 2000-line burst in one chunk is parsed in order with nothing dropped", () => {
  const s = createSerialSession({ now: () => 0 });
  s.startWaiting();
  let text = '{"t":"hello","fw":"0.1.0"}\n';
  for (let i = 0; i < 2000; i++) text += `{"t":"weight","bay":${(i % 2) + 1},"g":${i},"stable":false}\r\n`;
  const res = feed(s, [enc.encode(text)]);
  const weights = res.filter((r) => r.ok && r.event.t === "weight");
  assert.equal(weights.length, 2000);
  assert.equal(weights[1999].event.g, 1999);
});

test("pipeline: cable pull mid-line then reconnect does not glue the old partial onto the new hello", () => {
  const s = createSerialSession({ now: () => 0 });
  s.startWaiting();
  feed(s, [enc.encode('{"t":"hello","fw":"0.1.0"}\n{"t":"weight","bay":1,"g":25')]);
  s.disconnect();
  s.startWaiting();
  const res = feed(s, [enc.encode('{"t":"hello","fw":"0.1.0"}\n')]);
  assert.equal(res.length, 1);
  assert.equal(res[0].hello, true);
  assert.equal(s.getState().status, "live");
});

test("pipeline: framer handles CRLF, bare LF and empty lines", () => {
  const f = createLineFramer();
  assert.deepEqual(f.push("a\r\nb\n\r\n\n"), ["a", "b", "", ""]);
  assert.equal(f.rest(), "");
});

test("pipeline: firmware never calls blocking HX711 reads (dead amplifier must not hang the cradle)", () => {
  // bogde/HX711 tare()/get_units()/read_average() wait forever for DOUT; the
  // sketch must use ScaleIO (wait_ready_timeout) instead, and read() only after is_ready().
  assert.doesNotMatch(ino, /\.tare\(|\.get_units\(|\.get_value\(|\.read_average\(|\.wait_ready\(/);
  assert.match(ino, /wait_ready_timeout\(/);
});

test("pipeline: firmware enlarges the RX buffer before Serial.begin and rejects overlong lines whole", () => {
  const rx = ino.indexOf("Serial.setRxBufferSize(");
  const begin = ino.indexOf("Serial.begin(");
  assert.ok(rx > 0 && rx < begin, "setRxBufferSize must precede Serial.begin");
  assert.match(ino, /line too long/);
  assert.match(ino, /cmd == "hello"/);
  assert.match(ino, /isfinite\(known\)/);
});
