// Regression tests for Sentinel's stress report (qa/stress/REPORT.md, ca2e8b9):
// C1 (SPEC §1 e9971df) and bugs B2–B7.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { createClock } from "../app/lib/clock.mjs";
import {
  createEngine,
  TARE_BOTH_REQUIRED,
  NO_CART_TO_DISCONNECT,
  SERIAL_IGNORED_NO_CART,
  MALFORMED_SERIAL_EVENT,
} from "../app/lib/engine.mjs";
import { SwitchableCradle } from "../app/lib/hardware.mjs";
import { createScanInput } from "../app/lib/scan-input.mjs";
import { reachLoaded } from "../app/lib/scenarios.mjs";
import { SIM_WEIGHT_REJECTED, VALIDITY_PENDING } from "../app/lib/serial-resume.mjs";
import { MESSAGES } from "../app/lib/qr.mjs";

const rules = JSON.parse(readFileSync(new URL("../config/rules.json", import.meta.url), "utf8"));

function mk() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock, rules: { ...rules }, hardware: new SwitchableCradle() });
}

const st = (e) => e.getState().restockTask.status;
const lastOf = (e, type) => e.getState().events.filter((ev) => ev.type === type).at(-1);
const zr = (bay, g) => ({ t: "zero_report", bay, g, limit_g: 15, ok: Math.abs(g) <= 15 });

function liveTo(e, status) {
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
  return e;
}

function simTo(e, status) {
  reachLoaded(e);
  if (status === "LOADED") return e;
  e.scan("ST:BAY:B3");
  return e;
}

function finishLive(e) {
  e.scan("ST:TOTE:T01");
  e.scan("ST:SKU:DEMO-CEREAL");
  e.ingestSerialEvents([{ t: "load", bay: 1, g: 2500 }]);
  e.scan("ST:BAY:B3");
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  e.scan("ST:SKU:DEMO-CEREAL");
  e.scan("ST:BAY:B3");
  return e.shelfCheck({ visibleQty: 2 });
}

for (const at of ["LOADED", "AT_BAY"]) {
  test(`C1 (SPEC §1 e9971df): cancel after a LIVE disconnect at ${at} keeps the mode; sim weights never close the task`, () => {
    const e = mk();
    liveTo(e, at);
    e.disconnectSerial({ reason: "qa" });
    e.cancelTask();
    assert.equal(st(e), "OPEN");
    assert.equal(e.getState().hardware.mode, "HARDWARE LOST", "cancel must not change the mode");
    assert.equal(e.getState().message, TARE_BOTH_REQUIRED);
    // Sentinel's exact repro: simulated weights must never satisfy R5 for this task.
    e.claim(); e.scan("ST:TOTE:T01"); e.scan("ST:SKU:DEMO-CEREAL"); e.placeTote("S1", "T01"); e.scan("ST:BAY:B3");
    e.simulateRemoval("S1");
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    assert.equal(st(e), "CLAIMED", "cannot go past CLAIMED before reconnect + both-slot tare");
    assert.equal(e.getState().events.some((ev) => ev.type === "removed" && ev.accepted === true && ev.source === "sim"), false);
    assert.equal(lastOf(e, "removed").message, SIM_WEIGHT_REJECTED);
    assert.equal(e.getRunMeta().runValid, false);
  });

  test(`C1: after cancel at ${at}, reconnect + hello + passing tare on BOTH S1 and S2 is required before the task continues`, () => {
    const e = mk();
    liveTo(e, at);
    e.disconnectSerial({ reason: "qa" });
    e.cancelTask();
    e.claim();
    e.connectSerial({ fw: "0.1.0" });
    assert.ok(e.takeSerialOutbound().some((l) => l.includes("zero_report")), "reconnect asks the cart for a zero_report");
    e.ingestSerialEvents([zr(1, 0)]);
    assert.equal(e.getState().hardware.held, true, "S1 alone is not enough after this cancel");
    e.scan("ST:TOTE:T01");
    assert.equal(e.getState().restockTask.scannedTote, null);
    e.ingestSerialEvents([zr(2, 3)]);
    assert.equal(e.getState().hardware.held, false);
    assert.equal(e.getState().hardware.mode, "LIVE");
    e.placeTote("S1", "T01");
    assert.equal(lastOf(e, "load").message, SIM_WEIGHT_REJECTED, "sim weights stay rejected after the resume");
    const done = finishLive(e);
    assert.equal(done.restockTask.status, "VERIFIED");
    assert.equal(lastOf(e, "removed").source, "serial");
    assert.equal(e.getRunMeta().runValid, false, "the run stays invalid for scoring");
  });

  test(`C1: after cancel at ${at}, a failing S2 tare keeps the task held; readings before cancel do not count`, () => {
    const e = mk();
    liveTo(e, at);
    e.disconnectSerial({ reason: "qa" });
    e.connectSerial({ fw: "0.1.0" });
    e.ingestSerialEvents([zr(1, 0), zr(2, 0)]); // tote may still be on a slot: does not count
    e.cancelTask();
    e.claim();
    assert.equal(e.getState().hardware.held, true);
    e.ingestSerialEvents([zr(1, 0), zr(2, 40)]);
    assert.equal(e.getState().hardware.held, true);
    assert.equal(e.getState().message, MESSAGES.recalibrate);
    e.ingestSerialEvents([zr(2, -2)]);
    assert.equal(e.getState().hardware.held, false);
  });
}

test("C1: pulling the cable again at OPEN after a LIVE cancel stays HARDWARE LOST, never SIMULATED", () => {
  const e = mk();
  liveTo(e, "AT_BAY");
  e.disconnectSerial({ reason: "qa" });
  e.connectSerial({ fw: "0.1.0" });
  e.cancelTask();
  e.disconnectSerial({ reason: "qa" });
  assert.equal(e.getState().hardware.mode, "HARDWARE LOST");
  e.claim();
  e.placeTote("S1", "T01");
  assert.equal(lastOf(e, "load").message, SIM_WEIGHT_REJECTED);
});

test("B2: CLAIMED reconnect with S1 ok and S2 500 g in one batch stays held and logs S2", () => {
  for (const batch of [[zr(1, 0), zr(2, 500)], [zr(2, 500), zr(1, 0)]]) {
    const e = mk();
    liveTo(e, "CLAIMED");
    e.disconnectSerial({ reason: "qa" });
    e.connectSerial({ fw: "0.1.0" });
    e.ingestSerialEvents(batch);
    assert.equal(e.getState().hardware.held, true);
    assert.ok(e.getState().events.some((ev) => ev.type === "tare" && ev.accepted === false && ev.payload === "S2 500 g"), "S2 reading logged");
    e.scan("ST:TOTE:T01");
    assert.equal(e.getState().restockTask.scannedTote, null);
  }
});

test("B2: CLAIMED reconnect, S1 ok then S2 500 g on separate lines re-holds the task", () => {
  const e = mk();
  liveTo(e, "CLAIMED");
  e.disconnectSerial({ reason: "qa" });
  e.connectSerial({ fw: "0.1.0" });
  e.ingestSerialEvents([zr(1, 0)]);
  e.ingestSerialEvents([zr(2, 500)]);
  assert.equal(e.getState().hardware.held, true);
  assert.equal(st(e), "CLAIMED");
  e.ingestSerialEvents([zr(2, 0)]);
  assert.equal(e.getState().hardware.held, false);
});

test("B2: end-of-run tare with a bad S2 makes the run invalid, batched or line by line, either order", () => {
  for (const feed of [
    (e) => e.ingestSerialEvents([zr(1, 0), zr(2, 500)]),
    (e) => e.ingestSerialEvents([zr(2, 500), zr(1, 0)]),
    (e) => { e.ingestSerialEvents([zr(1, 0)]); e.ingestSerialEvents([zr(2, 500)]); },
  ]) {
    const e = mk();
    liveTo(e, "PLACED");
    e.disconnectSerial({ reason: "qa" });
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    assert.equal(st(e), "VERIFIED");
    assert.equal(e.getRunMeta().runValid, VALIDITY_PENDING);
    e.connectSerial({ fw: "0.1.0" });
    feed(e);
    assert.equal(e.getRunMeta().runValid, false);
    assert.ok(e.getState().events.some((ev) => ev.type === "tare" && ev.payload === "S2 500 g" && ev.accepted === false));
    assert.equal(st(e), "VERIFIED", "tare never changes the task");
  }
});

test("B2: both slots in band make the run valid; a later re-check after a new connection does not flip it", () => {
  const e = mk();
  liveTo(e, "PLACED");
  e.disconnectSerial({ reason: "qa" });
  e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
  e.connectSerial({ fw: "0.1.0" });
  e.ingestSerialEvents([zr(1, 2), zr(2, -4)]);
  assert.equal(e.getRunMeta().runValid, true);
  e.connectSerial({ fw: "0.1.0" });
  e.ingestSerialEvents([zr(2, 500)]);
  assert.equal(e.getRunMeta().runValid, true, "Scout ruling: the end-of-run decision is final");
});

test("B3: ST: codes not in the seed are `unknown`, change nothing and keep the guide", () => {
  for (const at of ["LOADED", "AT_BAY"]) {
    for (const code of ["ST:TOTE:T99", "ST:SKU:NOT-IN-SEED", "ST:BAY:Z9", "ST:LOC:NOWHERE"]) {
      const e = mk();
      simTo(e, at);
      assert.equal(e.getState().screenGuide, "B3");
      const si = createScanInput({
        now: () => e.now(),
        scan: (p, m) => e.scan(p, m),
        recordUnknown: (p, m) => e.recordRejectedInput(p, m),
        getState: () => e.getState(),
      });
      si.ingest(code, "usb");
      e.scan(code); // engine-direct path too
      const last = e.getState().events.at(-1);
      assert.equal(last.accepted, false);
      assert.equal(last.message, "unknown", code);
      assert.equal(st(e), at);
      assert.equal(e.getState().screenGuide, "B3", `${code} must not clear the guide`);
    }
  }
  const e = mk();
  e.claim();
  e.scan("ST:TOTE:T02");
  assert.equal(lastOf(e, "scan").message, "Wrong tote", "seeded wrong tote is still a rejection");
});

async function call(session, path, body = "{}") {
  const { handleApi } = await import("../app/lib/http-api.mjs");
  const req = Readable.from([Buffer.from(body)]);
  req.url = path; req.method = "POST"; req.headers = {};
  let status = 0, out = "";
  await handleApi(req, { writeHead(s) { status = s; }, setHeader() {}, end(d) { out = d; } }, session);
  return { status, body: JSON.parse(out) };
}

test("B4: malformed serial events return 400 (never 500), are logged, and apply nothing", async () => {
  const { createSession, MALFORMED_EVENTS } = await import("../app/lib/http-api.mjs");
  const session = createSession();
  await call(session, "/api/hardware/connect", '{"fw":"0.1.0"}');
  session.engine.claim();
  for (const body of ['{"events":[null]}', '{"events":[5]}', '{"events":[{}]}', '{"events":["x"]}', '{"events":{"t":"load"}}',
    '{"event":null}', '{"events":[{"t":"load","bay":1,"g":2500},null]}']) {
    const before = session.engine.getState().events.length;
    const r = await call(session, "/api/hardware/events", body);
    assert.equal(r.status, 400, body);
    assert.equal(r.body.error, MALFORMED_EVENTS);
    assert.equal(r.body.restockTask.status, "CLAIMED", body);
    assert.ok(session.engine.getState().events.length > before, `${body} is logged`);
  }
  const e = mk();
  assert.doesNotThrow(() => e.ingestSerialEvents([null, 3, { g: 1 }]));
  assert.equal(lastOf(e, "serial").message, MALFORMED_SERIAL_EVENT);
});

test("B5: /api/cards/:id/run refuses with 409 during a LIVE run and leaves it intact", async () => {
  const { createSession, SCRIPTED_NEEDS_SIM } = await import("../app/lib/http-api.mjs");
  const session = createSession();
  await call(session, "/api/hardware/connect", '{"fw":"0.1.0"}');
  await call(session, "/api/claim");
  await call(session, "/api/scan", '{"payload":"ST:TOTE:T01"}');
  await call(session, "/api/scan", '{"payload":"ST:SKU:DEMO-CEREAL"}');
  await call(session, "/api/hardware/events", '{"event":{"t":"load","bay":1,"g":2500}}');
  await call(session, "/api/scan", '{"payload":"ST:BAY:B3"}');
  const n = session.engine.getState().events.length;
  assert.equal(session.engine.getState().restockTask.status, "AT_BAY");
  const r = await call(session, "/api/cards/ST-R8-TWO/run");
  assert.equal(r.status, 409);
  assert.equal(r.body.error, SCRIPTED_NEEDS_SIM);
  assert.equal(session.engine.getState().restockTask.status, "AT_BAY");
  assert.equal(session.engine.getState().events.length, n);
  assert.equal(session.engine.getState().hardware.mode, "LIVE");
  await call(session, "/api/hardware/disconnect");
  assert.equal(session.engine.getState().hardware.mode, "HARDWARE LOST", "HARDWARE LOST is refused too");
  assert.equal((await call(session, "/api/cards/ST-R8-TWO/run")).status, 409);
});

test("B6: a disconnect during a SIMULATED run is a logged no-op; LEDs match and the lift still completes R5", () => {
  const e = mk();
  simTo(e, "AT_BAY");
  assert.equal(e.getState().cartLeds.S1, true);
  e.disconnectSerial({ reason: "qa" });
  const ev = lastOf(e, "serial");
  assert.equal(ev.accepted, false);
  assert.equal(ev.message, NO_CART_TO_DISCONNECT);
  assert.equal(e.getState().cartLeds.S1, true);
  assert.equal(e.hardware.getLeds().S1, true, "engine and hardware LED views agree");
  assert.equal(e.getState().hardware.mode, "SIMULATED");
  e.simulateRemoval("S1");
  assert.equal(st(e), "PLACED");
  assert.equal(e.getState().cartLeds.S1, false);
  assert.equal(lastOf(e, "led").message, "leds_off", "the LED change is logged");
});

test("B7: serial events with no cart connected are rejected, logged, and never move the task", () => {
  const e = mk();
  simTo(e, "AT_BAY");
  e.ingestSerialEvents([{ t: "unload", bay: 1, g: 0, tote_g: 2500 }]);
  assert.equal(st(e), "AT_BAY");
  assert.equal(lastOf(e, "serial").message, SERIAL_IGNORED_NO_CART);
  assert.equal(lastOf(e, "serial").accepted, false);
  assert.equal(e.getState().events.some((ev) => ev.type === "removed" && ev.source === "serial"), false);
  e.simulateRemoval("S1");
  assert.equal(st(e), "PLACED");
  assert.equal(lastOf(e, "removed").source, "sim");
});
