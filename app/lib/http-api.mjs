import { createEngine } from "./engine.mjs";
import { SwitchableCradle } from "./hardware.mjs";
import { createScanInput } from "./scan-input.mjs";
import { runCard, runMilestone, runMilestoneBar } from "./scenarios.mjs";

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    // Fuzz F2: null, arrays and bare values used to crash handlers with a 500.
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return { raw };
    return parsed;
  } catch {
    return { raw };
  }
}

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(data);
}

function text(res, status, body, type) {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(body);
}

export function createSession() {
  let scanInput;
  const engine = createEngine({
    hardware: new SwitchableCradle(),
    onTaskStateChange: () => scanInput?.reset(),
  });
  scanInput = createScanInput({
    now: () => engine.now(),
    scan: (payload, meta) => engine.scan(payload, meta),
    recordUnknown: (payload, meta) => engine.recordRejectedInput(payload, meta),
    getState: () => engine.getState(),
  });
  return { engine, scanInput };
}

// Fuzz F3: scripted runs are SIMULATED (SPEC: mode is chosen before a run, never
// switched mid-run). With a live cart they used to fail with a raw 500.
export const SCRIPTED_NEEDS_SIM = "Scripted runs are SIMULATED. Disconnect the cart first, then run them.";
function liveCart(engine) {
  const hw = engine.hardware;
  return hw?.live === true || hw?.mode === "LIVE" || hw?.mode === "HARDWARE LOST";
}

export const MALFORMED_EVENTS = "Malformed serial events: each event must be an object with a string `t`. Nothing was applied.";
function isWellFormedEvent(ev) {
  return ev != null && typeof ev === "object" && !Array.isArray(ev) && typeof ev.t === "string" && ev.t.length > 0;
}

export async function handleApi(req, res, session) {
  const url = new URL(req.url, "http://127.0.0.1");
  const { pathname } = url;
  const { engine, scanInput } = session;
  const method = req.method || "GET";

  try {
    if (pathname === "/api/health" && method === "GET") {
      return json(res, 200, { ok: true, mode: "laptop-only" });
    }
    if (pathname === "/api/state" && method === "GET") {
      return json(res, 200, engine.getState());
    }
    if (pathname === "/api/rules" && method === "GET") {
      return json(res, 200, engine.rules);
    }
    if (pathname === "/api/events" && method === "GET") {
      return json(res, 200, engine.getState().events);
    }
    if (pathname === "/api/trials.csv" && method === "GET") {
      return text(res, 200, engine.exportTrialsCsv(), "text/csv; charset=utf-8");
    }
    if (pathname === "/api/events.csv" && method === "GET") {
      return text(res, 200, engine.exportEventsCsv(), "text/csv; charset=utf-8");
    }
    if (pathname === "/api/reset" && method === "POST") {
      scanInput?.reset();
      engine.reset();
      return json(res, 200, engine.getState());
    }
    if (pathname === "/api/claim" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.claim(body.taskId));
    }
    if (pathname === "/api/scan" && method === "POST") {
      const body = await readBody(req);
      const payload = body.payload ?? body.raw ?? "";
      if (scanInput) return json(res, 200, scanInput.ingest(payload, body.source));
      return json(res, 200, engine.scan(payload, { source: body.source ?? "sim" }));
    }
    if (pathname === "/api/place" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.placeTote(body.slot, body.toteId));
    }
    if (pathname === "/api/remove" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.simulateRemoval(body.slot ?? "S1", body));
    }
    if (pathname === "/api/shelf-check" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.shelfCheck(body));
    }
    if (pathname === "/api/tare" && method === "POST") {
      const body = await readBody(req);
      const ev = engine.recordTare(body.phase ?? "before", Number(body.grams), body.slot ?? "S1");
      return json(res, 200, { ...engine.getState(), tare: ev });
    }
    if (pathname === "/api/pick" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.recordPick(body.outcome ?? "found"));
    }
    if (pathname === "/api/cancel" && method === "POST") {
      return json(res, 200, engine.cancelTask());
    }
    if (pathname === "/api/milestone" && method === "POST") {
      const body = await readBody(req);
      if (liveCart(engine)) return json(res, 409, { ...engine.getState(), error: SCRIPTED_NEEDS_SIM });
      try {
        const state = runMilestone(engine, body);
        return json(res, 200, state);
      } catch (err) {
        return json(res, 200, { ...engine.getState(), error: String(err.message ?? err) });
      }
    }
    if (pathname === "/api/milestone-bar" && method === "POST") {
      const body = await readBody(req);
      if (liveCart(engine)) return json(res, 409, { ...engine.getState(), error: SCRIPTED_NEEDS_SIM });
      try {
        return json(res, 200, runMilestoneBar(engine, body));
      } catch (err) {
        return json(res, 200, { ...engine.getState(), error: String(err.message ?? err) });
      }
    }
    if (pathname === "/api/hardware/connect" && method === "POST") {
      const body = await readBody(req);
      const state = engine.connectSerial({ fw: body.fw });
      return json(res, 200, { ...state, pendingCommands: engine.takeSerialOutbound() });
    }
    if (pathname === "/api/hardware/disconnect" && method === "POST") {
      const body = await readBody(req);
      return json(res, 200, engine.disconnectSerial({ reason: body.reason }));
    }
    if (pathname === "/api/hardware/events" && method === "POST") {
      const body = await readBody(req);
      const evs = body.events !== undefined ? body.events : (body.event !== undefined ? [body.event] : []);
      // Sentinel stress B4: malformed events (null, non-objects, missing `t`)
      // are a 400 with a clear error. The engine logs each one and applies none
      // of the batch, so a half-valid batch cannot move the task.
      const bad = !Array.isArray(evs) ? [evs] : evs.filter((ev) => !isWellFormedEvent(ev));
      if (bad.length) {
        engine.ingestSerialEvents(bad);
        return json(res, 400, { ...engine.getState(), error: MALFORMED_EVENTS, pendingCommands: [] });
      }
      const state = engine.ingestSerialEvents(evs);
      return json(res, 200, { ...state, pendingCommands: engine.takeSerialOutbound() });
    }
    if (pathname === "/api/hardware/zero" && method === "POST") {
      const body = await readBody(req);
      const state = engine.resumeZeroCheck({ grams: body.grams ?? body.g, slot: body.slot ?? "S1" });
      return json(res, 200, { ...state, pendingCommands: engine.takeSerialOutbound() });
    }
    if (pathname === "/api/hardware/outbound" && (method === "GET" || method === "POST")) {
      return json(res, 200, { ...engine.getState(), pendingCommands: engine.takeSerialOutbound() });
    }
    if (pathname.startsWith("/api/cards/") && pathname.endsWith("/run") && method === "POST") {
      const id = decodeURIComponent(pathname.slice("/api/cards/".length, -"/run".length));
      const body = await readBody(req);
      // Sentinel stress B5: cards are scripted SIMULATED runs too; with a live
      // (or lost) cart they would reset the LIVE run, so refuse like the milestone.
      if (liveCart(engine)) return json(res, 409, { error: SCRIPTED_NEEDS_SIM, state: engine.getState(), row: null });
      try {
        const result = runCard(engine, id, body);
        return json(res, 200, result);
      } catch (err) {
        return json(res, 200, { error: String(err.message ?? err), state: engine.getState(), row: err.row ?? null });
      }
    }
    return json(res, 404, { error: "not found" });
  } catch (err) {
    return json(res, 500, { error: String(err.message ?? err) });
  }
}
