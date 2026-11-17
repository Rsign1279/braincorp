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
    return JSON.parse(raw);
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
      try {
        const state = runMilestone(engine, body);
        return json(res, 200, state);
      } catch (err) {
        return json(res, 200, { ...engine.getState(), error: String(err.message ?? err) });
      }
    }
    if (pathname === "/api/milestone-bar" && method === "POST") {
      const body = await readBody(req);
      const result = runMilestoneBar(engine, body);
      return json(res, 200, result);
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
      const evs = body.events ?? (body.event ? [body.event] : []);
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
