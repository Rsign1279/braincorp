import { createWedgeParser, isTextEntryTarget } from "./lib/wedge.mjs";
import { WEBCAM_UNSUPPORTED } from "./lib/scan-input.mjs";
import {
  selectWebcamDecoder,
  cameraAvailable,
  drawVideoToImageData,
  decodeJsQRFromImageData,
  detectBarcodeFromVideo,
  ingestWebcamPayload,
  createFrameScheduler,
  DECODE_INTERVAL_MS,
  DECODE_MAX_WIDTH,
} from "./lib/webcam-decode.mjs";
import {
  createCartSerialClient,
  webSerialAvailable,
  SERIAL_UNSUPPORTED,
  SERIAL_DISCONNECTED,
} from "./lib/web-serial.mjs";
import { HARDWARE_LOST, SIM_WEIGHT_REJECTED, CANCEL_ONLY, END_OF_RUN_TARE, VALIDITY_PENDING } from "./lib/serial-resume.mjs";

const views = ["picker", "stocker", "twin", "runner"];
const STATES = ["OPEN", "CLAIMED", "LOADED", "AT_BAY", "PLACED", "PARTIAL", "VERIFIED"];
let state = null;

const $ = (s, el = document) => el.querySelector(s);

function view() {
  const h = (location.hash || "#twin").slice(1);
  return views.includes(h) ? h : "twin";
}

async function api(path, opts) {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...opts,
  });
  return res.json();
}

function fmtTime(ms) {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("en-US", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " CT";
  } catch {
    return String(ms);
  }
}

function tag(text, cls) {
  return `<span class="tag ${cls ?? ""}">${text}</span>`;
}

function honesty() {
  const bits = (state?.honesty ?? []).map((h) => `<span>${h}</span>`).join("");
  $("#honesty").innerHTML = bits;
}

function nav() {
  document.querySelectorAll("#tabs a").forEach((a) => {
    a.classList.toggle("active", a.dataset.view === view());
  });
}

function bayCard(b) {
  const hardwareLit = state.shelfGuide && b.shelfLed;
  const cls = [
    "slot",
    b.stale ? "stale" : b.trusted ? "fresh" : "",
    b.pendingTask ? "target" : "",
    hardwareLit ? "lit" : "",
  ].filter(Boolean).join(" ");
  const fresh = b.stale ? tag("STALE", "stale") : b.trusted ? tag("FRESH", "fresh") : tag("no sighting");
  const guide = hardwareLit
    ? `<p class="sim-caption">Shelf guide ON (guide only, not evidence).</p>`
    : (b.screenGuide
      ? `<p class="muted">guide (on screen only, not a light, not evidence)</p>`
      : "");
  // Default MVP: do not render a lit shelf LED. Keep the bay label.
  const led = state.shelfGuide
    ? `<span class="led ${hardwareLit ? "on" : ""}" title="shelf guide"></span>`
    : "";
  return `<div class="${cls}" data-bay="${b.bayId}">
    <h3>${b.bayId} ${led}</h3>
    ${fresh}
    <p>Last seen: ${b.lastSku ?? "—"} · qty ${b.lastQty ?? "—"}</p>
    <p>${fmtTime(b.lastSeenAt)}</p>
    <p>Pending task: ${b.pendingTask ?? "—"}</p>
    ${guide}
  </div>`;
}


function hardwareMode() {
  return state?.hardware?.mode ?? "SIMULATED";
}

function isLiveTask() {
  const mode = hardwareMode();
  return mode === "LIVE" || mode === "HARDWARE LOST" || state?.hardware?.usedLive === true;
}

function cradle() {
  const c = state.cradle;
  const led = (slot) => `<span class="led ${c[slot].led ? "on" : ""}"></span>`;
  return `<div class="cradle">
    ${["S1", "S2"].map((slot) => `<div class="bay">
      <p class="sim-caption">${hardwareMode()} load cell · ${slot} ${slot === "S1" ? "(left)" : "(right)"}</p>
      <div>${led(slot)} cart LED</div>
      <div class="mass">${Number(c[slot].grams).toFixed(1)} g</div>
      <p>occupancy: ${c[slot].occupancy ?? "empty"}</p>
    </div>`).join("")}
  </div>`;
}

function states() {
  const cur = state.restockTask.status;
  const idx = STATES.indexOf(cur);
  return `<div class="states">${STATES.map((s, i) =>
    `<span class="${s === cur ? "now" : i < idx && cur !== "PARTIAL" ? "done" : ""}">${s}</span>`
  ).join("")}</div>`;
}

function msg() {
  const m = state.message;
  const bad = ["Wrong", "Old", "Unreadable", "Not a", "Recalibrate", "not placed", "cancelled"].some((p) => (m || "").startsWith(p)) || m === "PARTIAL";
  const ok = !m && state.restockTask.status === "VERIFIED";
  return `<div class="msg ${bad ? "bad" : ok ? "ok" : ""}">${m || (ok ? "VERIFIED" : "No message")}</div>`;
}

function picker() {
  const loc = state.locate;
  const t = state.restockTask;
  const p = state.pickTask;
  return `<div class="grid cols-2">
    <section class="card">
      <h2>Picker <span class="tag sim">SIMULATED</span></h2>
      <p class="muted">Last trusted shelf sighting for ${t.sku}. A2 is stale after the endcap move (map revision). Current home bay is B3.</p>
      <div class="kv">
        <b>SKU</b><span>${t.sku}</span>
        <b>Go to</b><span>${loc.currentBay ?? "—"} ${loc.b3Current ? tag("current", "ok") : ""}</span>
        <b>A2</b><span>${loc.a2Stale ? tag("STALE", "stale") : "live"} — do not pick from the old endcap</span>
        <b>Tote</b><span>T01 holds DEMO-CEREAL · custody: ${state.toteCustody.T01.holder}</span>
        <b>Pick task</b><span>${p.id} · ${p.status} · deadline ${fmtTime(p.deadline)}</span>
      </div>
      <div class="row" style="margin-top:12px">
        <button class="btn good" data-act="pick" data-outcome="found">Record found</button>
        <button class="btn danger" data-act="pick" data-outcome="not_found">Record not found</button>
      </div>
    </section>
    <section class="card">
      <h2>Observations <span class="tag sim">SIMULATED replay</span></h2>
      ${state.observations.map((o) => {
        const fx = state.fixtures.find((f) => f.bayId === o.bayId);
        const stale = o.bayId === "A2" && loc.a2Stale;
        return `<p>${o.bayId} · ${o.sku ?? "—"} · qty ${o.visibleQty ?? "—"} · mapRev ${o.mapRev} · ${fmtTime(o.capturedAt)} ${stale ? tag("STALE", "stale") : ""} <span class="muted">(${o.source})</span></p>`;
      }).join("")}
    </section>
  </div>`;
}

function stocker() {
  const t = state.restockTask;
  const scans = [
    ["ST:TOTE:T01", "T01 (correct)"],
    ["ST:TOTE:T02", "T02 (wrong tote)"],
    ["ST:SKU:DEMO-CEREAL", "DEMO-CEREAL"],
    ["ST:SKU:DEMO-LOOKALIKE", "lookalike (wrong case)"],
    ["ST:BAY:A2", "bay A2 (old)"],
    ["ST:BAY:B3", "bay B3 (target)"],
    ["ST:BAY:B2", "bay B2 (neighbor)"],
    ["ST:LOC:ENDCAP-01", "LOC endcap (not a bay)"],
  ];
  return `<div class="grid cols-2">
    <section class="card">
      <h2>Stocker · ${t.id} <span class="tag sim">SIMULATED</span></h2>
      ${states()}
      <div class="kv">
        <b>SKU</b><span>${t.sku}</span>
        <b>Target bay</b><span>${t.targetBay} · qty ${t.targetQty}</span>
        <b>Assigned tote</b><span>${t.toteId} on ${t.slot ?? "—"}</span>
        <b>Status</b><span>${t.status}</span>
      </div>
      ${msg()}
      <div class="row" style="margin-top:12px">
        <button class="btn good" data-act="claim">Claim task</button>
        <button class="btn ghost" data-act="cancel">Cancel (lights off)</button>
      </div>
      ${hardwareMode() === "HARDWARE LOST" && state.hardware?.cancelOnly ? `<p class="muted">${HARDWARE_LOST} — ${CANCEL_ONLY}. Remove the tote, then a tare check on empty slots after reconnect, and restart from CLAIMED.</p>` : ""}
      ${state.hardware?.endOfRunZeroRequired && state.hardware?.runValid === VALIDITY_PENDING ? `<p class="muted">${HARDWARE_LOST}. The shelf check (R6–R8, QR + person) may finish normally. Validity: ${VALIDITY_PENDING}. ${END_OF_RUN_TARE}.</p>` : ""}
      <h2 style="margin-top:18px">QR input <span class="tag">manual / SIMULATED</span></h2>
      <form id="qr-form" class="row">
        <input type="text" id="qr" name="qr" autocomplete="off" placeholder="ST:TOTE:T01" aria-label="QR payload">
        <button class="btn" type="submit">Scan</button>
      </form>
      <p class="sim-caption">SIMULATED shortcut chips — type a payload here only for manual entry. USB wedge scans when this field is not focused.</p>
      <div class="chips">${scans.map(([p, l]) => `<button class="btn ghost" data-act="scan" data-payload="${p}">${l}</button>`).join("")}</div>
    </section>
    <section class="card">
      <h2>Cradle &amp; shelf check</h2>
      ${cradle()}
      <div class="row" style="margin-top:12px">
        <button class="btn" data-act="place" data-slot="S1" data-tote="T01"${isLiveTask() ? " disabled" : ""}>Place T01 on S1</button>
        <button class="btn" data-act="place" data-slot="S2" data-tote="T02"${isLiveTask() ? " disabled" : ""}>Place T02 on S2</button>
        <button class="btn warn" data-act="remove" data-slot="S1"${isLiveTask() ? " disabled" : ""}>Lift S1 (SIMULATED)</button>
        <button class="btn warn" data-act="remove" data-slot="S2"${isLiveTask() ? " disabled" : ""}>Lift S2 (SIMULATED)</button>
      </div>
      ${isLiveTask() ? `<p class="muted">${SIM_WEIGHT_REJECTED}. Simulated place/lift are disabled for this run (SPEC 139cec8).</p>` : ""}
      <h2 style="margin-top:18px">Fresh shelf check <span class="tag">associate confirms qty</span></h2>
      <p class="muted">Proof is the bay QR + a fresh check (R6–R8). The shelf guide is not evidence.</p>
      <form id="check-form" class="row">
        <select name="bayId"><option>B3</option><option>A2</option><option>B2</option><option>A3</option></select>
        <select name="sku"><option>DEMO-CEREAL</option><option>DEMO-LOOKALIKE</option></select>
        <input type="number" name="visibleQty" min="0" max="6" value="2" style="min-width:80px">
        <label class="muted"><input type="checkbox" name="skuDecoded" checked> item QR</label>
        <label class="muted"><input type="checkbox" name="bayDecoded" checked> bay QR</label>
        <button class="btn good" type="submit">Submit check</button>
      </form>
    </section>
  </div>`;
}

function twin() {
  const a = state.bays.filter((b) => b.bayId.startsWith("A"));
  const b = state.bays.filter((b) => b.bayId.startsWith("B"));
  return `<div class="grid cols-shelf">
    <section class="card">
      <h2>Twin view · two-bay aisle <span class="tag sim">SIMULATED aisle</span></h2>
      <p class="muted">Endcap moved A2 → B3 (mapRev ${state.mapRev}). A2 is STALE. B3 is the current location of DEMO-CEREAL. A1, A3, B1, B2 are never valid targets.</p>
      ${state.shelfGuide ? "" : `<p class="muted">shelf lights off (SPEC c4b521a)</p>`}
      <div class="shelf">
        <div class="shelf-row">${a.map(bayCard).join("")}</div>
        <div class="shelf-row">${b.map(bayCard).join("")}</div>
      </div>
    </section>
    <div class="grid">
      <section class="card">
        <h2>Cart <span class="tag ${hardwareMode() === "LIVE" ? "live" : hardwareMode() === "HARDWARE LOST" ? "lost" : "sim"}">${hardwareMode()}</span></h2>
        ${cradle()}
        <p class="muted" style="margin-top:8px">Cart LEDs (S1/S2) tell the stocker which tote to lift after the bay QR. Shelf-bay lights stay off for the MVP (SPEC c4b521a). A shelf light is never evidence.</p>
      </section>
      <section class="card">
        <h2>Locations</h2>
        <div class="kv">
          <b>Backroom</b><span>ST:LOC:BACKROOM-01 — staging, not a bay scan</span>
          <b>Endcap sign</b><span>ST:LOC:ENDCAP-01 — informational only</span>
          <b>Task</b><span>${state.restockTask.status} → ${state.restockTask.targetBay}</span>
          <b>Tote T01</b><span>${state.toteCustody.T01.sku} · ${state.toteCustody.T01.holder}</span>
        </div>
      </section>
    </div>
  </div>`;
}

const CARDS = [
  "ST-M1", "ST-R2-WRONG-TOTE", "ST-R3-WRONG-CASE", "ST-R2-SKIP", "ST-FOREIGN-QR",
  "ST-LOC-NOT-BAY", "ST-R4-OLD-BAY", "ST-R4-NEIGHBOR", "ST-R4-OTHER-ROW",
  "ST-R1-STALE-MAP", "ST-R1-EXACT-30", "ST-R1-OVER-30", "ST-R6-BEFORE",
  "ST-R6-EXACT-120", "ST-R6-OVER-120", "ST-R7-MISSING-SKU", "ST-R7-MISSING-BAY",
  "ST-R8-TWO", "ST-R8-PARTIAL", "ST-R8-ZERO", "ST-PICK-R1", "ST-LABELS",
  "ST-R5-EXACT-60", "ST-R5-OVER-60", "ST-R5-UNDER-60", "ST-R5-WRONG-CART-SLOT",
  "ST-SCALE-EXACT-15", "ST-SCALE-OVER-15",
];

function runner() {
  const log = (state.events ?? []).slice(-20).reverse();
  return `<div class="grid cols-2">
    <section class="card">
      <h2>Scenario runner <span class="tag sim">SIMULATED</span></h2>
      <div class="row">
        <button class="btn good" data-act="milestone">Run ST-M1</button>
        <button class="btn" data-act="bar">Run 10-run bar (3 wrong-tote)</button>
        <button class="btn ghost" data-act="reset">Reset seed</button>
        <a class="btn ghost" href="/api/trials.csv">Download trials.csv</a>
        <a class="btn ghost" href="/api/events.csv">Download events.csv</a>
      </div>
      <p class="muted" style="margin-top:8px">Cards from Sentinel's qa/SCENARIO_CARDS.md. Thresholds from SPEC.md v0.1.</p>
      <div class="chips">${CARDS.map((id) => `<button class="btn ghost" data-act="card" data-card="${id}">${id}</button>`).join("")}</div>
      ${msg()}
      ${states()}
    </section>
    <section class="card">
      <h2>Event log</h2>
      <div class="log">${log.map((e) => `<div>${fmtTime(e.at)} · ${e.type} · ${e.state} · ${e.rule} · ${e.message} ${e.payload ? "· " + e.payload : ""}${e.source ? " · " + e.source : ""}</div>`).join("") || "<div class='muted'>No events</div>"}</div>
    </section>
  </div>`;
}

function hardwareBadge() {
  const mode = hardwareMode();
  const live = mode === "LIVE";
  const lost = mode === "HARDWARE LOST";
  const badge = $("#hw-badge");
  if (badge) {
    badge.textContent = mode;
    badge.classList.toggle("sim", mode === "SIMULATED");
    badge.classList.toggle("live", live);
    badge.classList.toggle("lost", lost);
  }
  const disconnect = $("#cart-disconnect");
  const connect = $("#cart-connect");
  if (disconnect) disconnect.classList.toggle("hidden", !live);
  if (connect) connect.classList.toggle("hidden", live);
  if (lost) {
    const statusEl = $("#cart-status");
    if (statusEl) {
      statusEl.textContent = state.hardware?.cancelOnly
        ? `${HARDWARE_LOST} — ${CANCEL_ONLY}`
        : state.hardware?.endOfRunZeroRequired && state.hardware?.runValid === VALIDITY_PENDING
          ? `${HARDWARE_LOST}. Validity: ${VALIDITY_PENDING}. The shelf check (R6–R8, QR + person) may finish normally. ${END_OF_RUN_TARE}.`
          : state.hardware?.endOfRunZeroRequired && state.hardware?.runValid === false
            ? `${HARDWARE_LOST}. Validity: invalid. ${END_OF_RUN_TARE}.`
          : HARDWARE_LOST;
    }
  }
}

function render() {
  if (!state) return;
  honesty();
  nav();
  hardwareBadge();
  const v = view();
  const fn = { picker, stocker, twin, runner }[v] ?? twin;
  $("#main").innerHTML = fn();
}

async function flushSerial() {
  if (!cartSerial || cartSerial.session?.getState?.().status !== "live") return;
  const res = await api("/api/hardware/outbound", { method: "POST", body: "{}" });
  await cartSerial.writeLines(res.pendingCommands);
}

async function refresh() {
  state = await api("/api/state");
  render();
  await flushSerial();
}

async function onClick(ev) {
  const btn = ev.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "claim") await api("/api/claim", { method: "POST", body: "{}" });
  if (act === "cancel") await api("/api/cancel", { method: "POST", body: "{}" });
  if (act === "scan") await api("/api/scan", { method: "POST", body: JSON.stringify({ payload: btn.dataset.payload, source: "sim" }) });
  if (act === "place") await api("/api/place", { method: "POST", body: JSON.stringify({ slot: btn.dataset.slot, toteId: btn.dataset.tote }) });
  if (act === "remove") await api("/api/remove", { method: "POST", body: JSON.stringify({ slot: btn.dataset.slot, dropFraction: 1 }) });
  if (act === "reset") await api("/api/reset", { method: "POST", body: "{}" });
  if (act === "milestone") await api("/api/milestone", { method: "POST", body: "{}" });
  if (act === "bar") await api("/api/milestone-bar", { method: "POST", body: "{}" });
  if (act === "card") await api(`/api/cards/${btn.dataset.card}/run`, { method: "POST", body: "{}" });
  if (act === "pick") await api("/api/pick", { method: "POST", body: JSON.stringify({ outcome: btn.dataset.outcome }) });
  await refresh();
}

async function onSubmit(ev) {
  ev.preventDefault();
  if (ev.target.id === "qr-form") {
    const input = $("#qr");
    await api("/api/scan", { method: "POST", body: JSON.stringify({ payload: input.value, source: "sim" }) });
    input.value = "";
  }
  if (ev.target.id === "check-form") {
    const fd = new FormData(ev.target);
    await api("/api/shelf-check", {
      method: "POST",
      body: JSON.stringify({
        bayId: fd.get("bayId"),
        sku: fd.get("sku"),
        visibleQty: Number(fd.get("visibleQty")),
        skuDecoded: fd.get("skuDecoded") === "on",
        bayDecoded: fd.get("bayDecoded") === "on",
      }),
    });
  }
  await refresh();
}

async function postScan(payload, source) {
  await api("/api/scan", { method: "POST", body: JSON.stringify({ payload, source }) });
}

const wedge = createWedgeParser();
let wedgeBusy = false;
document.addEventListener("keydown", async (ev) => {
  if (ev.isComposing) return;
  const result = wedge.pushKey({
    key: ev.key,
    at: typeof performance !== "undefined" ? performance.now() : Date.now(),
    isTextFieldFocused: isTextEntryTarget(document.activeElement),
  });
  if (result.action === "collect" || result.action === "scan") {
    ev.preventDefault();
  }
  if (result.action !== "scan" || wedgeBusy) return;
  wedgeBusy = true;
  try {
    await postScan(result.payload, "usb");
    await refresh();
  } finally {
    wedgeBusy = false;
  }
});

const webcam = { stream: null, loop: null, kind: null, detector: null, canvas: null, jsQR: null };

function setWebcamStatus(text) {
  const el = $("#webcam-status");
  if (el) el.textContent = text ?? "";
}

function setDecoderLabel(kind) {
  const el = $("#webcam-decoder");
  if (el) el.textContent = kind ? `Decoder: ${kind}` : "Decoder: —";
}

async function refreshDecoderLabel() {
  const sel = await selectWebcamDecoder();
  setDecoderLabel(sel.kind);
  return sel;
}

async function startWebcam() {
  const sel = await refreshDecoderLabel();
  if (!cameraAvailable() || !sel.kind) {
    setWebcamStatus(WEBCAM_UNSUPPORTED);
    return;
  }
  try {
    webcam.kind = sel.kind;
    webcam.jsQR = sel.jsQR;
    webcam.detector = sel.kind === "BarcodeDetector"
      ? new sel.BarcodeDetector({ formats: ["qr_code"] })
      : null;
    webcam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    const video = $("#webcam-video");
    video.srcObject = webcam.stream;
    video.classList.remove("hidden");
    $("#webcam-start")?.classList.add("hidden");
    $("#webcam-stop")?.classList.remove("hidden");
    setWebcamStatus(`Webcam on — decoder: ${sel.kind}. Point at a StockTrace QR. USB scanner stays primary.`);
    if (!webcam.canvas) webcam.canvas = document.createElement("canvas");
    const loop = createFrameScheduler({ intervalMs: DECODE_INTERVAL_MS, video });
    webcam.loop = loop;
    loop.start(async () => {
      if (!webcam.stream) return;
      if (video.readyState < 2) return;
      try {
        let raw = "";
        if (webcam.kind === "BarcodeDetector" && webcam.detector) {
          raw = await detectBarcodeFromVideo(webcam.detector, video);
        } else if (webcam.kind === "jsQR" && webcam.jsQR) {
          const imageData = drawVideoToImageData(video, { maxWidth: DECODE_MAX_WIDTH, canvas: webcam.canvas });
          raw = decodeJsQRFromImageData(webcam.jsQR, imageData);
        }
        if (raw) {
          await ingestWebcamPayload((payload, source) => postScan(payload, source), raw);
          await refresh();
        }
      } catch {
        /* blank or unsupported frame */
      }
    });
  } catch {
    setWebcamStatus("Could not start the webcam. Check the browser camera permission, or use the USB scanner.");
  }
}

function stopWebcam() {
  webcam.loop?.stop();
  webcam.loop = null;
  webcam.detector = null;
  webcam.jsQR = null;
  webcam.stream?.getTracks().forEach((t) => t.stop());
  webcam.stream = null;
  const video = $("#webcam-video");
  if (video) {
    video.srcObject = null;
    video.classList.add("hidden");
  }
  $("#webcam-start")?.classList.remove("hidden");
  $("#webcam-stop")?.classList.add("hidden");
  setWebcamStatus(cameraAvailable() && webcam.kind ? "" : (cameraAvailable() ? "" : WEBCAM_UNSUPPORTED));
  refreshDecoderLabel();
}

function initLiveQr() {
  refreshDecoderLabel().then((sel) => {
    if (!cameraAvailable() || !sel.kind) setWebcamStatus(WEBCAM_UNSUPPORTED);
  });
  $("#webcam-start")?.addEventListener("click", startWebcam);
  $("#webcam-stop")?.addEventListener("click", stopWebcam);
}

window.addEventListener("hashchange", render);
document.addEventListener("click", onClick);
document.addEventListener("submit", onSubmit);
initLiveQr();

const cartSerial = createCartSerialClient({
  async onHello(result) {
    await api("/api/hardware/connect", { method: "POST", body: JSON.stringify({ fw: result.fw ?? result.event?.fw }) });
    await refresh();
  },
  async onEvent(event) {
    if (!event || event.t === "hello") return;
    const res = await api("/api/hardware/events", { method: "POST", body: JSON.stringify({ event }) });
    await cartSerial.writeLines(res.pendingCommands ?? []);
    await refresh();
  },
  async onDisconnect(reason) {
    await api("/api/hardware/disconnect", { method: "POST", body: JSON.stringify({ reason: reason ?? SERIAL_DISCONNECTED }) });
    setCartStatus(reason ?? SERIAL_DISCONNECTED);
    await refresh();
  },
  onStatus(st) {
    if (st?.status === "unsupported") setCartStatus(SERIAL_UNSUPPORTED);
    else if (st?.status === "waiting-hello") setCartStatus("Waiting for hello from the cart…");
    else if (st?.status === "timed-out") setCartStatus(st.error);
    else if (st?.status === "live") setCartStatus(`LIVE cart connected${st.fw ? ` (fw ${st.fw})` : ""}.`);
    else if (st?.error) setCartStatus(st.error);
  },
});

function setCartStatus(text) {
  const el = $("#cart-status");
  if (el) el.textContent = text ?? "";
}

function initCartSerial() {
  if (!webSerialAvailable()) setCartStatus(SERIAL_UNSUPPORTED);
  $("#cart-connect")?.addEventListener("click", async () => {
    try {
      const ev = await cartSerial.connect();
      if (ev && ev.ok === false) setCartStatus(ev.error ?? SERIAL_UNSUPPORTED);
    } catch (err) {
      if (err?.name === "NotFoundError") setCartStatus("No port selected. Cart hardware stays SIMULATED.");
      else setCartStatus(String(err.message ?? err));
    }
  });
  $("#cart-disconnect")?.addEventListener("click", () => cartSerial.disconnect(SERIAL_DISCONNECTED));
}

initCartSerial();
refresh();
