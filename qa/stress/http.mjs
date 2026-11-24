// Drive the engine through the real HTTP API (in-process server on a QA port).
import { createServer } from "node:http";
import { createSession, handleApi } from "../../app/lib/http-api.mjs";

export async function runHttp(R, port = 48410) {
  const session = createSession();
  const server = createServer((req, res) => handleApi(req, res, session));
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${port}`;
  const post = async (p, body) => { const res = await fetch(base + p, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }); return { status: res.status, json: await res.json().catch(() => null) }; };
  const get = async (p) => { const res = await fetch(base + p); return { status: res.status, json: await res.json().catch(() => null) }; };
  const out = [];
  try {
    const clock = session.engine.clock; clock.freeze(Date.UTC(2026, 10, 24, 18, 0, 0));
    await post("/api/reset");
    await post("/api/tare", { phase: "before", grams: 0 });
    await post("/api/claim");
    let x = await post("/api/scan", { payload: "ST:TOTE:T02", source: "usb" });
    R.check("HTTP", "http-wrong-tote", "POST /api/scan T02 at CLAIMED → Wrong tote", x.json.message === "Wrong tote" && x.json.restockTask.status === "CLAIMED", { expected: "Wrong tote / CLAIMED", actual: `${x.json.message} / ${x.json.restockTask.status}`, spec: "§6 step 2" });
    await post("/api/scan", { payload: "ST:TOTE:T01", source: "usb" });
    x = await post("/api/scan", { payload: "ST:TOTE:T01", source: "usb" });
    R.check("HTTP", "http-debounce", "repeat T01 (usb) within 1.5 s → skipped by debounce", x.json.skipped === true, { expected: "skipped", actual: JSON.stringify({ skipped: x.json.skipped, reason: x.json.reason }), spec: "§5 debounce" });
    await post("/api/scan", { payload: "ST:SKU:DEMO-CEREAL", source: "usb" });
    x = await post("/api/place", { slot: "S1", toteId: "T01" });
    R.check("HTTP", "http-loaded", "place T01 on S1 → LOADED", x.json.restockTask.status === "LOADED", { expected: "LOADED", actual: x.json.restockTask.status });
    x = await post("/api/scan", { payload: "4006381333931", source: "usb" });
    R.check("HTTP", "http-unknown-keeps-guide", "product barcode at LOADED → unknown, guide stays B3", x.json.message === "unknown" && x.json.screenGuide === "B3", { expected: "unknown, guide B3", actual: `${x.json.message}, guide ${x.json.screenGuide}`, spec: "§5 unknown ... does NOT clear the guide" });
    x = await post("/api/scan", { payload: "ST:BAY:A2", source: "usb" });
    R.check("HTTP", "http-wrong-bay", "A2 at LOADED → Wrong bay, LED off", x.json.message === "Wrong bay" && !x.json.cartLeds.S1, { expected: "Wrong bay, S1 off", actual: `${x.json.message}, S1 ${x.json.cartLeds.S1}`, spec: "R4" });
    x = await post("/api/scan", { payload: "ST:BAY:B3", source: "usb" });
    R.check("HTTP", "http-at-bay", "B3 → AT_BAY, S1 LED on", x.json.restockTask.status === "AT_BAY" && x.json.cartLeds.S1, { expected: "AT_BAY S1 on", actual: `${x.json.restockTask.status} ${x.json.cartLeds.S1}` });
    x = await post("/api/cancel");
    R.check("HTTP", "http-cancel", "cancel at AT_BAY → OPEN", x.json.restockTask.status === "OPEN", { expected: "OPEN", actual: x.json.restockTask.status });
    await post("/api/claim"); await post("/api/scan", { payload: "ST:TOTE:T01", source: "usb" }); await post("/api/scan", { payload: "ST:SKU:DEMO-CEREAL", source: "usb" });
    await post("/api/place", { slot: "S1", toteId: "T01" }); await post("/api/scan", { payload: "ST:BAY:B3", source: "usb" });
    x = await post("/api/remove", { slot: "S1", dropFraction: 1 });
    R.check("HTTP", "http-placed", "remove → PLACED", x.json.restockTask.status === "PLACED", { expected: "PLACED", actual: x.json.restockTask.status });
    x = await post("/api/shelf-check", { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 2 });
    R.check("HTTP", "http-verified", "shelf check qty 2 → VERIFIED", x.json.restockTask.status === "VERIFIED", { expected: "VERIFIED", actual: x.json.restockTask.status });
    x = await post("/api/shelf-check", { bayId: "B3", sku: "DEMO-CEREAL", visibleQty: 1 });
    R.check("HTTP", "http-verified-final", "second shelf check qty 1 after VERIFIED → stays VERIFIED", x.json.restockTask.status === "VERIFIED", { expected: "VERIFIED", actual: x.json.restockTask.status, spec: "§5" });
    // Malformed inputs: must never 500 / throw
    const junk = [["/api/scan", "null"], ["/api/scan", "[]"], ["/api/scan", "{bad json"], ["/api/place", { slot: "S9", toteId: "T01" }], ["/api/place", "null"],
      ["/api/remove", { slot: "S9" }], ["/api/remove", "null"], ["/api/shelf-check", "null"], ["/api/shelf-check", "[]"], ["/api/tare", { grams: "abc" }],
      ["/api/tare", { grams: 0, slot: "S9" }], ["/api/tare", "null"], ["/api/hardware/events", { events: [null] }], ["/api/hardware/events", "null"], ["/api/hardware/zero", "null"],
      ["/api/cards/NOPE/run", {}], ["/api/claim", { taskId: "NOPE" }], ["/api/pick", "null"]];
    for (const [p, b] of junk) {
      await post("/api/reset");
      const y = await post(p, b);
      out.push({ p, b, status: y.status, err: y.json?.error ?? null });
      R.check("HTTP", `http-junk-${p}-${typeof b === "string" ? b : JSON.stringify(b)}`, `malformed POST ${p} ${typeof b === "string" ? b : JSON.stringify(b)} → no 5xx`, y.status < 500, { expected: "status < 500", actual: `${y.status} ${y.json?.error ?? ""}` });
    }
    const h = await get("/api/health");
    R.check("HTTP", "http-health-after-junk", "server still healthy after junk", h.status === 200, { expected: "200", actual: String(h.status) });
    // Scripted runs / cards while a LIVE run is in progress must not wipe it
    for (const path of ["/api/milestone", "/api/milestone-bar", "/api/cards/ST-R8-TWO/run"]) {
      await post("/api/hardware/disconnect", {}); await post("/api/reset");
      await post("/api/hardware/connect", { fw: "qa" });
      await post("/api/claim"); await post("/api/scan", { payload: "ST:TOTE:T01", source: "usb" }); await post("/api/scan", { payload: "ST:SKU:DEMO-CEREAL", source: "usb" });
      await post("/api/hardware/events", { events: [{ t: "load", bay: 1, g: 2500 }] }); await post("/api/scan", { payload: "ST:BAY:B3", source: "usb" });
      const before = (await get("/api/state")).json;
      const y = await post(path, {});
      const after = (await get("/api/state")).json;
      R.check("HTTP", `http-live-run-${path}`, `LIVE run at AT_BAY, POST ${path} → refused, LIVE run left intact`,
        y.status < 500 && after.restockTask.status === before.restockTask.status && after.hardware.mode === "LIVE",
        { expected: `<500, still ${before.restockTask.status} LIVE`, actual: `${y.status} ${String(y.json?.error ?? "")}; now ${after.restockTask.status} ${after.hardware.mode}, events ${before.events.length}→${after.events.length}`, spec: "§1 SIMULATED mode is chosen per run before it starts, never switched to mid-run" });
    }
    await post("/api/hardware/disconnect", {});
    // Scripted runs while LIVE
    await post("/api/reset");
    await post("/api/hardware/connect", { fw: "qa" });
    const m = await post("/api/milestone-bar", {});
    out.push({ p: "milestone-bar while LIVE", status: m.status, body: JSON.stringify(m.json).slice(0, 300) });
    R.check("HTTP", "http-bar-while-live", "POST /api/milestone-bar with LIVE cart connected (observation)", true, { expected: "observation", actual: `${m.status} ${JSON.stringify(m.json).slice(0, 200)}` });
    await post("/api/hardware/disconnect", {});
  } finally {
    server.close();
  }
  return out;
}
