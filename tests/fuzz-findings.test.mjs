import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../app/lib/clock.mjs";
import { createEngine } from "../app/lib/engine.mjs";
import { reachPlaced, passingFreshCheck } from "../app/lib/scenarios.mjs";

function engine() {
  const clock = createClock();
  clock.freeze(1_700_000_000_000);
  return createEngine({ clock });
}

test("fuzz F1: VERIFIED is final; a later qty=1 check cannot demote it to PARTIAL", () => {
  const e = engine();
  reachPlaced(e);
  passingFreshCheck(e, { visibleQty: 2 });
  assert.equal(e.getState().restockTask.status, "VERIFIED");
  passingFreshCheck(e, { visibleQty: 1 });
  assert.equal(e.getState().restockTask.status, "VERIFIED");
  const last = e.events.at(-1);
  assert.equal(last.type, "shelf-check");
  assert.equal(last.accepted, false);
});

test("fuzz F1: a shelf check before PLACED is rejected and changes nothing", () => {
  for (const setup of [(e) => {}, (e) => e.claim()]) {
    const e = engine();
    setup(e);
    const before = e.getState().restockTask.status;
    e.shelfCheck({ bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2, skuDecoded: true, bayDecoded: true });
    assert.equal(e.getState().restockTask.status, before);
  }
});

test("fuzz F2: tare with an unknown slot is rejected, not thrown", () => {
  const e = engine();
  const ev = e.recordTare("before", 0, { a: 1 });
  assert.equal(ev.accepted, false);
  assert.equal(e.recordTare("before", 0, "S9").accepted, false);
});

test("fuzz F2: API bodies that are null, arrays or bare values never return 500", async () => {
  const { handleApi, createSession } = await import("../app/lib/http-api.mjs");
  const { Readable } = await import("node:stream");
  const session = createSession();
  for (const path of ["/api/scan", "/api/pick", "/api/hardware/disconnect", "/api/tare", "/api/place", "/api/shelf-check"]) {
    for (const body of ["null", "[]", "5", '"x"', '{"slot":{"a":1}}']) {
      const req = Readable.from([Buffer.from(body)]);
      req.url = path; req.method = "POST"; req.headers = {};
      let status = 0;
      const res = { writeHead(s) { status = s; }, setHeader() {}, end() {}, statusCode: 0 };
      await handleApi(req, res, session);
      assert.notEqual(status || res.statusCode, 500, `${path} ${body}`);
    }
  }
});

test("fuzz F3: milestone runs with a live cart return a clear 409, never a 500", async () => {
  const { handleApi, createSession, SCRIPTED_NEEDS_SIM } = await import("../app/lib/http-api.mjs");
  const { Readable } = await import("node:stream");
  const session = createSession();
  const call = async (path, body = "{}") => {
    const req = Readable.from([Buffer.from(body)]);
    req.url = path; req.method = "POST"; req.headers = {};
    let status = 0, out = "";
    await handleApi(req, { writeHead(s) { status = s; }, setHeader() {}, end(d) { out = d; } }, session);
    return { status, body: JSON.parse(out) };
  };
  await call("/api/hardware/connect", '{"fw":"0.1.0"}');
  for (const p of ["/api/milestone", "/api/milestone-bar"]) {
    const r = await call(p);
    assert.equal(r.status, 409, p);
    assert.equal(r.body.error, SCRIPTED_NEEDS_SIM);
  }
  await call("/api/hardware/disconnect", "{}");
  const ok = await call("/api/milestone");
  assert.equal(ok.status, 200);
  assert.equal(ok.body.restockTask.status, "VERIFIED");
});
