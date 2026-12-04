import { AISLES, DEPARTMENTS, FIXTURES, FLOOR } from "./layout.js";
import { createStoreInventory, createStoreMission, STORE_COMMAND_ZONES, STORE_MISSIONS } from "./mission.js";
import { STORE_DEMO_PROMPT, STORE_QUICK_TASKS } from "./quick-tasks.js";
import { createStoreScene } from "./scene.js";
import { createCommandDesk } from "./command-desk.js";
import { createAssistantOrb } from "./assistant-orb.js";
import { describeAssistantIntent, interpretAssociateAction, validateAssistantIntent } from "./assistant-actions.js";
import { createProviderAgent, AssistantProviderError } from "./provider-agent.js";
import { createAssistantVoice } from "./assistant-voice.js";
import { interpretStoreCommand, isReadOnlyStoreRequest, STORE_COMMAND_ITEMS, storeCommandHelp } from "./commands.js";
import { matchPitchQuestion } from "./pitch-guide.js";
import { controlPitchRun, getPitchRun, requestPitchRun } from "./pitch-run.js";
import { summarizeWorldPlan, validateWorldPlan } from "./world-executor.js";
import { searchStoreDirectory } from "./world-directory.js";
import { interpretWorldRequest, isWorldLocationQuestion, respectsWorldRequest } from "./world-language.js";

const cameras = { overview: "Overview", follow: "Follow", onboard: "Onboard", map: "Map" };
const worldZones = new Map(STORE_COMMAND_ZONES.map(zone => [zone.id, zone]));
const hardwareStages = {
  ready: "Virtual standby",
  inference: "Running virtual inference",
  complete: "Virtual result ready",
  idle: "Virtual standby",
  request: "Virtual request queued",
};
const checks = [
  ["sense", "Perception", "Read shelf labels, measure corridor occupancy, and locate the cart."],
  ["predict", "Prediction", "Identify where sensed occupancy intersects the planned route."],
  ["plan", "Planning", "Choose a walkable route through the occupancy map."],
  ["control", "Control", "Follow path and speed limits. A virtual ESP32 signal tilts the scanner head."],
];
const time = ms => {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

function statusText(value, fallback = "Waiting for mission") {
  if (typeof value === "string" && value && value !== "waiting") return value.charAt(0).toUpperCase() + value.slice(1);
  if (typeof value === "boolean") return value ? "Complete" : fallback;
  return fallback;
}

function drawPlan(canvas, state) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const outline = FLOOR.outline;
  const rooms = [outline, FLOOR.stockroom].filter(x => Array.isArray(x) && Array.isArray(x[0]));
  const all = rooms.flat();
  if (!all.length) return;
  const [minX, maxX, minZ, maxZ] = all.reduce(([a, b, c, d], [x,z]) =>
    [Math.min(a,x), Math.max(b,x), Math.min(c,z), Math.max(d,z)], [Infinity, -Infinity, Infinity, -Infinity]);
  const scale = Math.min((width - 26) / (maxX - minX), (height - 22) / (maxZ - minZ));
  const point = ([x,z]) => [width / 2 + (x - (maxX + minX) / 2) * scale, height / 2 + (z - (maxZ + minZ) / 2) * scale];
  function drawLine(points, color, thickness, fill) {
    if (!points.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    for (const [i, xy] of points.entries()) i ? ctx.lineTo(...point(xy)) : ctx.moveTo(...point(xy));
    if (fill) {
      ctx.fillStyle = fill;
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#101b1a";
  ctx.fillRect(0, 0, width, height);
  rooms.forEach((polygon, i) => drawLine(polygon, i ? "#a28c66" : "#3d5c50", 1.3, i ? "#282823" : "#182823"));
  function fillRects(list, color) {
    ctx.fillStyle = color;
    for (const { rect } of list) {
      const [x, z, w, d] = rect;
      ctx.fillRect(...point([x, z]), w * scale, d * scale);
    }
  }
  fillRects(DEPARTMENTS, "#2e433a");
  fillRects(FIXTURES, "#3a5548");
  fillRects(AISLES, "#577569");
  drawLine(state.trail, "#719b87", 1.4);
  ctx.setLineDash([3, 3]);
  drawLine([state.position, ...state.route], "#a3f3cb", 1.9);
  ctx.setLineDash([]);
  if (state.obstacle) {
    const [x, z] = point(state.obstacle);
    ctx.fillStyle = "#e5b06c";
    ctx.fillRect(x - 3, z - 3, 6, 6);
  }
  if (state.focus?.position) {
    const [x, z] = point(state.focus.position);
    ctx.strokeStyle = "#a4d4c2";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, z, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#a2ddf6";
  for (const item of state.floorItems) {
    const [x, z] = point(item.position);
    ctx.fillRect(x - 2, z - 2, 4, 4);
  }
  const [x, z] = point(state.position);
  ctx.fillStyle = "#a2f5c9";
  ctx.beginPath();
  ctx.arc(x, z, 3.7, 0, Math.PI * 2);
  ctx.fill();
}

function drawFrame(canvas, frame) {
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
  ctx.strokeStyle = "#177655";
  ctx.lineWidth = 2;
  for (const hit of frame.detections) {
    ctx.beginPath();
    hit.outline.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.closePath();
    ctx.stroke();
  }
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function saveReport(state, wasCancelled = false) {
  const { scenario, task, result, elapsed, visited, counters, checks, dialogue, payload, log, evidence, pathEvidence, mapRevision, inventory, inventoryReport, floorItems, floorAudit, cargo, pilotEvidence } = state;
  const data = { mode: "simulation", scenario, task, result: wasCancelled ? "cancelled" : result, simulatedMs: Math.round(elapsed), visited, counters, checks, evidence, pathEvidence, mapRevision, inventory, inventoryReport, floorItems, floorAudit, cargo, dialogue, payload, log, pilotEvidence };
  download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `stocktrace-store-${scenario}.json`);
}

export function buildStore() {
  const root = document.createElement("section");
  root.className = "store-ops";
  root.innerHTML = `
    <div class="ops-stage" data-camera-view="follow" aria-label="Full-store 3D simulation">
      <canvas class="ops-world" tabindex="0" aria-label="Three-dimensional store. Drag to orbit, scroll to zoom, or use arrow keys to pan in Overview and Map."></canvas>
      <canvas class="ops-fallback-map" width="720" height="440" hidden aria-label="Route map with departments, cart, and planned route"></canvas>
      <div class="ops-shade" aria-hidden="true"></div>
      <div class="ops-target" aria-hidden="true"></div>
      <p class="ops-graphics-unavailable" hidden>3D graphics unavailable. The route map and commands are still active.</p>
      <div class="ops-hud">
        <div class="ops-headline">
        <header class="ops-title">
          <span class="ops-kicker">ST-01 <i></i> Big-box store simulation</span>
          <h2>Store operations</h2>
          <div class="ops-tabs" role="group" aria-label="Camera view">
            ${Object.entries(cameras).map(([key, name]) => `<button type="button" data-camera="${key}" aria-pressed="${key === "follow"}">${name}</button>`).join("")}
          </div>
        </header>
        <div class="ops-heads-up">
          <div class="ops-unit"><b data-field="clock">00:00</b><span data-field="phase">Awaiting dispatch</span></div>
          <div class="ops-focus"><span>Destination</span><b data-field="focus">Dispatch</b></div>
        </div>
        </div>
        <div class="ops-tools">
          <button class="ops-primary ops-desktop-demo" type="button" data-demo title="Check the sugar shelf and back room">Run demo</button>
          <button class="ops-secondary" type="button" data-action="telemetry" aria-expanded="false" aria-controls="ops-telemetry">Mission controls</button>
          <button class="ops-secondary" type="button" data-action="fullscreen" aria-label="Enter fullscreen" title="Enter fullscreen"><i class="ops-fullscreen-icon" aria-hidden="true"></i></button>
        </div>
        <section class="ops-live" aria-labelledby="ops-live-title">
          <div class="ops-readouts">
          <header class="ops-live-head"><h3 id="ops-live-title">Mission activity</h3><span data-field="mission-status">Ready</span></header>
          <dl class="ops-live-counts">
            <div><dt title="Aisle and zone scans">Scans</dt><dd data-count="shelves">0</dd></div>
            <div><dt title="Pathway occupancy scans">Path</dt><dd data-count="path">0</dd></div>
            <div><dt>Reserve</dt><dd data-count="stock">0</dd></div>
            <div><dt>Handoffs</dt><dd data-count="handoffs">0</dd></div>
            <div><dt>Replans</dt><dd data-count="replans">0</dd></div>
          </dl>
          <dl class="ops-live-counts ops-floor-counts" data-floor-count hidden>
            <div><dt>Floor stops</dt><dd data-count="floorZones">0</dd></div>
            <div><dt>Items found</dt><dd data-count="floorFound">0</dd></div>
            <div><dt>Returns</dt><dd data-count="floorReturned">0</dd></div>
          </dl>
          </div>
          <div class="ops-task-sheet" id="ops-task-sheet">
            <div class="ops-task-head"><h4 id="ops-quick-tasks-title">Quick tasks</h4><span>${STORE_QUICK_TASKS.length} tasks · Scroll</span></div>
            <div class="ops-task-body">
              <div class="ops-task-list" id="ops-task-list" role="toolbar" aria-labelledby="ops-quick-tasks-title" aria-orientation="vertical"></div>
              <input class="ops-task-scroll" type="range" min="0" max="100" value="0" aria-label="Scroll quick tasks" aria-controls="ops-task-list">
            </div>
          </div>
        </section>
        <div class="ops-orb" data-assistant-state="idle">
          <canvas aria-hidden="true"></canvas>
          <strong>StockTrace</strong>
          <span data-field="assistant-state" role="status">Ready</span>
        </div>
        <div class="ops-viewport-foot">
          <span data-field="camera-hint">Chase view · ST-01</span>
          <span data-field="model-source" hidden>Illustrated cart · CAD unavailable</span>
        </div>
        <output class="ops-store-receipt" data-field="store-receipt" hidden></output>
      </div>
      <section class="ops-command" aria-label="StockTrace command console"></section>
      <div class="ops-mobile-dock" role="group" aria-label="Demo controls">
        <button class="ops-primary" type="button" data-demo title="Check the sugar shelf and back room">Run demo</button>
        <button class="ops-secondary" type="button" data-action="tasks" aria-controls="ops-task-sheet" aria-expanded="false">Tasks</button>
        <button class="ops-secondary" type="button" data-action="ask" aria-controls="ops-command-content" aria-expanded="false">Ask</button>
      </div>
    </div>
    <aside class="ops-telemetry" id="ops-telemetry" aria-label="Mission controls and telemetry" hidden>
      <header class="ops-drawer-head">
        <div><h3>Mission controls</h3><p data-field="map-version">14 aisles · Rev 1</p></div>
        <button class="ops-secondary" type="button" data-action="close-telemetry">Close</button>
      </header>
      <section class="ops-card ops-dispatch" aria-label="Mission dispatch">
        <div class="ops-controls">
          <button class="ops-primary" type="button" data-action="play"><i aria-hidden="true"></i><span data-field="play">Start mission</span></button>
          <button class="ops-secondary" type="button" data-action="reset">Reset</button>
          <label class="ops-field">Mission <select data-option="mission">${Object.entries(STORE_MISSIONS).map(([key, { label }]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
          <label class="ops-field">Speed <select data-option="speed"><option value="1">1×</option><option value="3">3×</option><option value="6" selected>6×</option><option value="12">12×</option></select></label>
          <label class="ops-field">Inspect zone <select data-option="zone"><option value="">Whole store</option>${[...AISLES, ...DEPARTMENTS].map(x => `<option value="${x.id}">${x.inferred ? x.name + " (simulated)" : x.name}</option>`).join("")}</select></label>
        </div>
        <p class="ops-mission-copy" data-field="summary"></p>
      </section>

      <section class="ops-card ops-inventory-report" id="ops-stock-report" aria-labelledby="ops-stock-title" hidden>
        <div class="ops-panel-title"><div><h3 id="ops-stock-title" tabindex="-1">Inventory report</h3><p>Simulated inventory snapshot</p></div></div>
        <table>
          <caption>Aisle totals include shelves and tracked floor drops at mapped stops. Back-room counts are shown where modeled.</caption>
          <thead><tr><th scope="col">Item</th><th scope="col">Shelf</th><th scope="col">Aisle total</th><th scope="col">Back room</th></tr></thead>
          <tbody></tbody>
        </table>
      </section>

      <details class="ops-card ops-fold ops-driving">
        <summary><span>Driving stack</span><span data-field="drive-status" class="ops-chip">Standing by</span></summary>
        <p class="ops-fold-note">Virtual sensors and local route planning</p>
        <div class="ops-stages">
          ${checks.map(([id, label, detail]) => `<div data-drive-stage="${id}"><b>${label}</b><p>${detail}</p></div>`).join("")}
        </div>
      </details>
      <details class="ops-card ops-fold ops-evidence">
        <summary><span>Scan evidence</span><span class="ops-chip" data-field="vision-status">Standby</span></summary>
        <p class="ops-fold-note">Generated QR test frame with decoded labels</p>
        <div class="ops-evidence-frame">
          <canvas width="132" height="132" hidden aria-label="Latest camera frame and decoded label outlines"></canvas>
          <p data-field="observation">Waiting for the first scan.</p>
          <button type="button" class="ops-frame-export" data-action="frame" hidden>Save QR frame</button>
        </div>
        <dl class="ops-hardware">
          <div><dt>Pathway sensor</dt><dd data-field="path-sensor">Standby</dd></div>
          <div><dt>Pi NPU</dt><dd data-field="npu">Virtual standby</dd></div>
          <div><dt>GPU grounding</dt><dd data-field="grounding">Virtual standby</dd></div>
          <div><dt>ESP32 scanner PWM</dt><dd data-field="servo">Virtual neutral</dd></div>
        </dl>
        <div class="ops-inventory" hidden>
          <b data-field="item"></b>
          <span data-field="inventory"></span>
        </div>
      </details>

      <details class="ops-card ops-fold ops-notifications">
        <summary><span>Associate inbox</span><span class="ops-chip" data-field="notification-status">Quiet</span></summary>
        <p class="ops-fold-note">Simulated messages and acknowledgments</p>
        <div class="ops-message" data-field="notification">No messages yet.</div>
      </details>
      <details class="ops-card ops-fold ops-activity">
        <summary><span>Mission log</span></summary>
        <div class="ops-panel-title"><p data-field="outcome">Run a mission to see its evidence here.</p><button type="button" class="ops-secondary" data-action="report">Download log <span aria-hidden="true">↓</span></button></div>
        <div class="ops-feed">
          <div><h4>Event log</h4><ol class="ops-events"></ol></div>
          <div><h4>Customer and associate dialogue</h4><ol class="ops-dialogue"></ol></div>
        </div>
      </details>
      <section class="ops-card ops-pilot-evidence" id="ops-pilot-evidence" aria-labelledby="ops-pilot-result-title" hidden>
        <div class="ops-panel-title"><div><h3 id="ops-pilot-result-title" tabindex="-1">Workflow evidence</h3><p data-field="pilot-summary"></p></div></div>
        <div class="ops-world-evidence" hidden>
          <table aria-label="Stock observations by fixture">
            <thead><tr><th scope="col">Product</th><th scope="col">Fixture</th><th scope="col">Observed</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <pre data-field="pilot-evidence"></pre>
      </section>
      <details class="ops-card ops-fold ops-directory">
        <summary>Store directory</summary>
        <div class="ops-directory-tools">
          <label>Search the store <input type="search" placeholder="Sugar, checkout lane 7, cycle count"></label>
          <label>Show <select><option value="products">Products</option><option value="places">Map and fixtures</option><option value="workflows">Agent functions</option></select></label>
        </div>
        <p class="ops-fold-note" aria-live="polite"></p>
        <ul aria-label="Directory results"></ul>
        <div class="ops-directory-downloads">
          <a href="/store-directory.md" download>Download full directory</a>
          <a href="/store-directory.json" download>Download map and slot data</a>
        </div>
      </details>
      <p class="ops-drawer-note">Reference floor plan. Distances, inventory, sensors, and associate messages are simulated.</p>
    </aside>
    <span class="ops-sr" role="status" data-field="announce"></span>`;

  const find = selector => root.querySelector(selector);
  const fields = Object.fromEntries([...root.querySelectorAll("[data-field]")].map(el => [el.dataset.field, el]));
  const field = name => fields[name];
  const opt = name => find(`[data-option="${name}"]`);
  const action = name => find(`[data-action="${name}"]`);
  const put = (name, value) => { if (field(name).textContent !== String(value)) field(name).textContent = value; };
  const canvas = find(".ops-world");
  const map = find(".ops-fallback-map");
  const orbElement = find(".ops-orb");
  const orb = createAssistantOrb(find(".ops-orb canvas"));
  const agent = createProviderAgent();
  let assistantState = "idle";
  let voiceState = false;
  let voiceActivity = .25;
  let assistantActivity = 0;
  function renderAssistant() {
    const state = voiceState ? "speaking" : assistantState;
    orbElement.dataset.assistantState = state;
    orb.update({ state, activity: voiceState ? voiceActivity : assistantActivity });
    put("assistant-state", { idle: "Ready", listening: "Listening", hearing: "Hearing you", thinking: "Thinking", speaking: "Speaking", muted: "Mic muted" }[state]);
  }
  const voice = createAssistantVoice(agent, active => {
    voiceState = active;
    renderAssistant();
  }, globalThis, preparing => desk.setVoicePreparing(preparing), level => {
    voiceActivity = level;
    if (voiceState) renderAssistant();
  });
  const qr = find(".ops-evidence canvas");
  const stage = find(".ops-stage");
  const events = find(".ops-events");
  const dialogue = find(".ops-dialogue");
  const stockReport = find(".ops-inventory-report");
  const stockReportRows = stockReport.querySelector("tbody");
  const camButtons = [...root.querySelectorAll("[data-camera]")];
  const livePanel = find(".ops-live");
  const counterReadouts = [...livePanel.querySelectorAll("[data-count]")];
  const floorReadouts = find("[data-floor-count]");
  const taskList = find(".ops-task-list");
  const taskScroll = find(".ops-task-scroll");
  const demoButtons = [...root.querySelectorAll("[data-demo]")];
  const taskButtons = STORE_QUICK_TASKS.map(({ label, prompt }, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = index === 0 ? 0 : -1;
    button.textContent = label;
    button.title = prompt;
    return button;
  });
  taskList.append(...taskButtons);
  const taskScrollDistance = () => taskList.scrollHeight - taskList.clientHeight;
  taskScroll.addEventListener("input", () => {
    taskList.scrollTop = taskScroll.valueAsNumber / 100 * taskScrollDistance();
  });
  taskList.addEventListener("scroll", () => {
    const distance = taskScrollDistance();
    taskScroll.valueAsNumber = distance > 0 ? Math.round(100 * taskList.scrollTop / distance) : 0;
  }, { passive: true });
  let storeInventory = createStoreInventory();
  let mission = createStoreMission({ scenario: opt("mission").value, storeInventory });
  let lastItemId = null;
  let lastWorldItemId = null;
  let lastScannedZoneId = null;
  let lastVerifiedTote = null;
  let lastVerifiedShipment = null;
  let missionOptions = { scenario: opt("mission").value };
  let pending = null;
  let proposedCommand = null;
  let started = false;
  let cancelled = false;
  let fromChat = false;
  let lastPitchNotice = 0;
  let pitchIsLast = false;
  let scene;
  let animation = null;
  let running = false;
  let lastTick = 0;
  let lastUi = 0;
  let lastRender = 0;
  let lastFrame;
  let lastEvent;
  let lastDialogue;
  let lastPhase;
  let mapState;
  let shownInventoryReport;
  let camera = "follow";
  let cameraChosen = false;
  let tasksBusy = false;
  const spoken = new Set();

  function renderInventoryReport(report) {
    if (report === shownInventoryReport) return;
    shownInventoryReport = report;
    stockReport.hidden = !report?.rows.length;
    const rows = (report?.rows ?? []).map(({ label, zoneLabel, shelf, aisle, reserve }) => {
      const row = document.createElement("tr");
      const item = document.createElement("th");
      item.scope = "row";
      item.textContent = label;
      const zone = document.createElement("small");
      zone.textContent = zoneLabel;
      item.append(zone);
      row.append(item);
      for (const count of [shelf, aisle, reserve]) {
        const cell = document.createElement("td");
        cell.textContent = count ?? "Unverified";
        row.append(cell);
      }
      return row;
    });
    stockReportRows.replaceChildren(...rows);
  }

  function list(container, entries, makeRow, empty) {
    const rows = entries.slice(0, 8).map(entry => {
      const li = document.createElement("li");
      const timestamp = document.createElement("time");
      timestamp.textContent = time(entry.at);
      const desc = document.createElement("span");
      desc.textContent = makeRow(entry);
      li.dataset.kind = entry.tone ?? entry.channel ?? "";
      li.append(timestamp, desc);
      return li;
    });
    if (!rows.length) {
      const li = document.createElement("li");
      li.className = "ops-empty";
      li.textContent = empty;
      rows.push(li);
    }
    container.replaceChildren(...rows);
  }

  function refresh() {
    const { state } = mission;
    put("phase", cancelled ? "Mission cancelled" : started || state.done ? state.phase : "Ready for a task");
    put("focus", state.focus?.label ?? "Dispatch");
    put("map-version", `14 aisles · Rev ${state.mapRevision}`);
    put("clock", time(state.elapsed));
    put("summary", state.summary ?? STORE_MISSIONS[state.scenario]?.summary ?? "Requested store task");
    opt("mission").disabled = started && !cancelled && !state.done;
    put("play", running ? "Pause" : state.done || cancelled ? "Run again" : started ? "Resume" : "Start mission");
    desk.setStatus(running ? state.phase : cancelled ? "Cancelled" : state.done ? state.result === "complete" ? "Task complete" : "Review required" : started ? "Paused" : "Ready for a task");
    const active = started && !state.done && !cancelled;
    const missionStatus = active ? running ? "Running" : "Paused" : cancelled ? "Cancelled"
      : state.done ? state.result === "complete" ? "Complete" : "Review" : "Ready";
    put("mission-status", missionStatus);
    if (livePanel.dataset.status !== missionStatus) livePanel.dataset.status = missionStatus;
    if (active !== tasksBusy) {
      tasksBusy = active;
      for (const button of taskButtons) button.setAttribute("aria-disabled", String(active));
      for (const button of demoButtons) button.setAttribute("aria-disabled", String(active));
    }
    action("play").dataset.running = String(running);
    root.dataset.phase = state.phaseKind;
    root.dataset.done = String(state.done || cancelled);
    root.dataset.result = cancelled ? "cancelled" : state.result;
    if (state.phase !== lastPhase) {
      put("announce", state.phase);
      lastPhase = state.phase;
    }
    const finished = typeof state.result === "string" ? state.result : state.result?.summary ?? state.result?.status;
    put("outcome", cancelled ? "Mission cancelled. The cart is holding position." : state.done ? (state.resultSummary || (finished === "complete" ? "Mission complete" : finished === "needs-review" ? "Review required" : finished)) : started ? state.phase : "Run a mission to see its evidence here.");
    put("drive-status", statusText(state.checks?.navigation, state.phaseKind === "hold" ? "Holding position" : state.elapsed ? "Simulating" : "Standing by"));
    const activeStage = ({ briefing: "plan", travel: "control", shelf: "sense", path: "sense", floor: "sense", hold: "predict", stock: "sense", dock: "control", pickup: "control", drop: "control", restore: "control" })[state.phaseKind];
    for (const el of root.querySelectorAll("[data-drive-stage]")) el.dataset.active = String(el.dataset.driveStage === activeStage);
    for (const el of counterReadouts) {
      const count = state.counters[el.dataset.count] ?? 0;
      const text = el.dataset.count === "floorZones" && state.floorAudit ? `${count}/${state.coverageTotal}` : String(count);
      if (el.textContent !== text) el.textContent = text;
    }
    floorReadouts.hidden = !state.floorAudit;
    const sensed = state.pathEvidence;
    put("path-sensor", sensed && state.counters.path ? (sensed.status === "occupied" ? `Occupied · ${sensed.rangeM} m` : statusText(sensed.status)) : "Standby");
    const inventory = state.inventory;
    const receipt = field("store-receipt");
    const completedTransfer = !cancelled && state.done && state.result === "complete" && state.cargo;
    const confirmation = completedTransfer && {
      placed: "Floor drop recorded",
      restored: inventory ? "Original shelf slot verified" : "",
      shelved: "Placed · verification pending",
      transferred: "Destination slot verified",
      delivered: state.payload?.status === "acknowledged" ? "Associate handoff acknowledged" : "Destination verified",
    }[state.cargo.status];
    receipt.hidden = !confirmation;
    if (confirmation) put("store-receipt", `${state.cargo.label} · ${confirmation}`);
    find(".ops-inventory").hidden = !inventory && !state.cargo;
    if (state.cargo) {
      put("item", state.cargo.label);
      put("inventory", { staged: "Awaiting pickup at the service dock", carrying: "On the simulated cart", delivered: state.payload?.status === "acknowledged" ? "Simulated delivery acknowledged" : "Verified at the destination", placed: "Placed on the floor", restored: inventory ? "Verified on its original shelf" : "On its original shelf · verification incomplete", shelved: "Placed on shelf · verification pending", transferred: "Destination slot verified" }[state.cargo.status]);
    } else if (inventory) {
      put("item", inventory.item);
      const counts = [];
      if (Number.isFinite(inventory.shelf)) counts.push(`Shelf ${inventory.shelf} of ${inventory.expectedShelf} expected`);
      if (Number.isFinite(inventory.reserve)) counts.push(`Reserve ${inventory.reserve}`);
      put("inventory", counts.join(" · ") || "Awaiting a count");
    }
    put("npu", hardwareStages[state.hardware.npu] ?? statusText(state.hardware.npu));
    put("grounding", hardwareStages[state.hardware.grounding] ?? statusText(state.hardware.grounding));
    put("servo", typeof state.hardware.servoUs === "number" ? `${state.hardware.servoUs.toLocaleString("en-US")} µs · virtual` : "Virtual standby");
    put("vision-status", state.frame ? `${state.frame.detections.length} decoded` : "Standby");
    put("observation", state.observation || "Waiting for the first scan.");
    if (state.frame !== lastFrame) {
      lastFrame = state.frame;
      qr.hidden = !lastFrame;
      action("frame").hidden = !lastFrame;
      if (lastFrame) drawFrame(qr, lastFrame);
    }
    const msg = state.payload;
    put("notification-status", msg ? (msg.status === "acknowledged" ? "Acknowledged" : "Sent") : "Quiet");
    put("notification", msg ? `${msg.item} · ${msg.recipient} · ${msg.channel} · ${msg.status === "acknowledged" ? "Received and acknowledged" : "Awaiting acknowledgement"}` : "No messages yet.");
    if (lastEvent !== state.log[0]) {
      lastEvent = state.log[0];
      list(events, state.log, e => e.text, "Ready for dispatch.");
    }
    if (lastDialogue !== state.dialogue[0]) {
      lastDialogue = state.dialogue[0];
      list(dialogue, state.dialogue, e => `${e.from} → ${e.to} · ${e.text}`, "Dialogue appears during missions involving an associate.");
      for (const item of [...state.dialogue].reverse()) {
        if (spoken.has(item.id) || item.channel !== "voice") continue;
        spoken.add(item.id);
        speakReply(item.text);
      }
    }
    const nextMap = [state.position, state.route, state.trail.length, state.obstacle, state.focus, state.floorItems];
    if (!map.hidden && (!mapState || nextMap.some((part, i) => part !== mapState[i]))) {
      mapState = nextMap;
      drawPlan(map, state);
    }
  }

  function setCamera(mode) {
    camera = mode;
    stage.dataset.cameraView = mode;
    scene?.setCamera(mode);
    for (const button of camButtons) button.setAttribute("aria-pressed", String(button.dataset.camera === mode));
    put("camera-hint", { overview: "Drag to orbit · Scroll to zoom", follow: "Chase view · ST-01", onboard: "First person · Scanner lens", map: map.hidden ? "Plan view · Drag to pan" : "Route preview" }[mode]);
  }

  function speakReply(text) {
    if (desk.voiceEnabled && !desk.listening) voice.speak(text);
  }

  function safePose() {
    const { from, to, heading } = mission.state;
    const phase = mission.fraction;
    return {
      initialPosition: [from[0] + (to[0] - from[0]) * phase, from[1] + (to[1] - from[1]) * phase],
      initialHeading: heading,
    };
  }

  function prepare(options, autostart = false, requested = false) {
    const nextMission = createStoreMission({ ...options, storeInventory });
    voice.stop();
    spoken.clear();
    mission = nextMission;
    missionOptions = options;
    running = started = autostart;
    cancelled = false;
    fromChat = requested;
    action("ask").textContent = "Ask";
    pitchIsLast = false;
    lastTick = 0;
    lastEvent = lastDialogue = null;
    find(".ops-pilot-evidence").hidden = true;
    if (options.scenario) opt("mission").value = options.scenario;
    refresh();
  }

  function reset() {
    pending = null;
    proposedCommand = null;
    lastItemId = null;
    lastWorldItemId = null;
    lastScannedZoneId = null;
    lastVerifiedTote = null;
    lastVerifiedShipment = null;
    storeInventory = createStoreInventory();
    renderInventoryReport(null);
    desk.cancelRequest();
    prepare({ scenario: opt("mission").value });
  }

  function currentStatus() {
    const { state } = mission;
    if (cancelled) return "I’m holding position after the cancellation. Give me another task when you’re ready.";
    if (!started) return "I’m ready. Give me a task or ask about StockTrace.";
    if (state.done) return state.resultSummary ?? state.log[0]?.text ?? "The mission is finished.";
    return running ? `${state.phase}. You can say “pause” or “cancel.”` : `I’m paused during “${state.phase}.” Say “resume” to continue.`;
  }

  function pitchStatus(report) {
    const refused = report.rejections.length ? ` Rejections recorded: ${report.rejections.map(text => text.toLowerCase()).join(" and ")}.` : "";
    const ending = report.done
      ? report.status === "VERIFIED" ? "The pitch run verified the restock at B3 after the associate confirmed the count." : `The pitch run ended at ${report.status}.`
      : `The pitch run is at ${report.status}. ${report.phase}.`;
    return ending + refused;
  }

  function assistantContext(lastItem, world = false) {
    const { state } = mission;
    const worldSlotReads = state.pilotEvidence?.kind === "world-plan"
      ? state.pilotEvidence.rows.flatMap(row => row.slots ?? []).filter(slot => typeof slot.occupied === "boolean").slice(-24)
        .map(({ id, occupied }) => ({ id, occupied })) : [];
    return {
      mission: state.scenario, phase: state.phase, zoneId: state.focus?.id, lastItemId: lastItem,
      floorItems: storeInventory.floorItems.slice(world ? -10 : -16), carrying: storeInventory.carrying, lastPlacedId: storeInventory.lastPlacedId,
      status: currentStatus(), result: state.resultSummary || state.result, ...state.counters,
      ...(world && { worldSlotReads, worldTransfer: storeInventory.worldTransfer }),
    };
  }

  function askForWorldProduct(productRequest, prompt) {
    pending = { action: "world-product", productRequest, prompt };
    return prompt;
  }

  function assistantFailure(error) {
    const code = error instanceof AssistantProviderError ? error.code : null;
    if (["rate_limited", "providers_busy", "server_busy", "session_busy"].includes(code)) {
      return "The assistant is busy. Try again shortly.";
    }
    if (code === "timed_out") return "I ran out of time on that request. Try it again or break it into smaller steps.";
    if (code === "invalid_intent") return "I couldn’t turn that into a supported store task. Try giving me the product or destination.";
    return "The assistant is currently unavailable.";
  }

  async function planWorldRequest(text, local, { signal, history, referencedItem, readOnly }) {
    if (local?.outcome === "clarify") return askForWorldProduct(local.productRequest, local.message);
    const fallback = local?.outcome === "plan" ? validateWorldPlan(local.plan, { zones: worldZones }) : null;
    const run = (plan, message, provider) => {
      if ((readOnly || isWorldLocationQuestion(text)) && plan.steps.some(step => !["lookup", "report"].includes(step.action))) return null;
      const result = { action: "world", plan, message };
      const needsApproval = plan.steps.filter(step => ["return", "associate", "transfer"].includes(step.action));
      if (needsApproval.length) {
        proposedCommand = result;
        const changes = needsApproval.map(step => step.action === "associate" ? `Tell a virtual associate “${step.message}”` :
          step.action === "return" ? `Return tracked item ${step.placementId} to its recorded shelf` : summarizeWorldPlan({ steps: [step] }));
        const question = `${changes.join(". ")}. Say “yes” to run the simulated plan.`;
        return provider ? { text: question, provider } : question;
      }
      const resultText = dispatch(result);
      return provider ? { text: resultText, provider } : resultText;
    };
    if (fallback) return run(fallback, local.label);
    if (!agent.configured) await agent.connectManaged().then(desk.providerReady);
    if (signal?.aborted) return;
    if (agent.configured) {
      try {
        const proposal = await agent.planWorld(text, { signal, history, context: assistantContext(referencedItem, true) });
        if (signal?.aborted) return;
        if (proposal.outcome === "plan") {
          const plan = validateWorldPlan(proposal.plan, { zones: worldZones });
          if (plan && respectsWorldRequest(plan, local)) return run(plan, `${summarizeWorldPlan(plan)}.`, proposal.provider);
        }
        if (proposal.outcome === "clarify") {
          if (local?.productRequest) askForWorldProduct(local.productRequest, proposal.message);
          return { text: proposal.message, provider: proposal.provider };
        }
        if (proposal.outcome === "answer") return proposal.message;
        if (proposal.outcome === "legacy") return null;
      } catch (error) {
        if (signal?.aborted) return;
        if (local?.outcome === "complex") return assistantFailure(error);
      }
    }
    if (local?.outcome === "complex") return "I need the AI connection to plan that sequence. You can also give me the first part as a separate request.";
    return null;
  }

  async function command(text, { signal, history } = {}) {
    if (signal?.aborted) return;
    const previousProposal = proposedCommand;
    proposedCommand = null;
    if (/^(?:yes(?:[, ]+please|[, ]+go ahead)?|confirm|go ahead|do it)[.!?]*$/i.test(text.trim())) {
      if (previousProposal) return dispatch(previousProposal);
      return pending?.prompt ?? "Tell me which store task to run.";
    }
    if (previousProposal && /^(?:no(?:[, ]+thanks)?|nope|not now)[.!?]*$/i.test(text.trim())) {
      return "I’ll keep the cart where it is.";
    }
    const report = getPitchRun();
    const referredItem = storeInventory.carrying?.itemId ?? lastItemId;
    const associate = interpretAssociateAction(text, pending, { lastItemId: referredItem, stockContext: storeInventory });
    if (associate?.confirm) {
      proposedCommand = associate;
      return `Do you want me to ${describeAssistantIntent(associate)}? Say “yes” to confirm.`;
    }
    const readOnly = !associate?.explicit && isReadOnlyStoreRequest(text);
    if (!associate && /\b(?:what (?:just )?happened|last (?:run|result)|pitch (?:result|status)|why did (?:the )?(?:last )?(?:run|demo) (?:hold|pass|fail))\b/i.test(text)) {
      return report && (pitchIsLast || /\bpitch\b/i.test(text)) ? pitchStatus(report) : currentStatus();
    }
    let scopedText = lastScannedZoneId ? text.replace(/\b(?:the )?(?:aisle|department|zone|shelf|spot) you (?:just|last) (?:checked|scanned|inspected)\b/gi, lastScannedZoneId) : text;
    if (lastVerifiedTote) scopedText = scopedText.replace(/\b(?:that|this|the same) tote\b/gi, `tote ${lastVerifiedTote}`);
    if (lastVerifiedShipment) scopedText = scopedText.replace(/\b(?:that|this|the same) shipment\b/gi, `shipment ${lastVerifiedShipment}`);
    const result = associate ?? interpretStoreCommand(scopedText, pending, referredItem, storeInventory);
    const pitch = matchPitchQuestion(text);
    if (!associate && pitch && (readOnly || result.action === "unsupported"
        || (result.action === "clarify" && /^(?:what|why|when|where|how|can|is|does|would|did)\b/i.test(text)))) {
      return pitch.answer + (report && ["stale", "wrong-tote", "verification", "fresh-shelf", "partial"].includes(pitch.id) ? " " + pitchStatus(report) : "");
    }
    if (!readOnly && result.action === "help") {
      return {
        text: dispatch(result),
        speech: "I can check a shelf, return an item, or ask Jordan for help. What should I do first?",
      };
    }
    const canPlan = !associate && (!readOnly || isWorldLocationQuestion(text));
    const statusOrControl = ["status", "explain", "pause", "resume", "cancel", "reroute", "takeover"].includes(result.action);
    if (canPlan && !statusOrControl) {
      const worldItem = storeInventory.carrying?.itemId ?? lastWorldItemId ?? lastItemId;
      const pendingProduct = pending?.action === "world-product" ? pending.productRequest : null;
      const local = interpretWorldRequest(scopedText, {
        lastItemId: worldItem, pendingProduct, allowBareProduct: !pending || Boolean(pendingProduct),
      });
      const sequence = local?.outcome === "complex";
      const dedicated = !sequence && (["place", "return", "handoff", "associate", "mission"].includes(result.action) ||
        result.action === "pilot" && !["find-stock", "catalog-product"].includes(result.operation));
      const openRequest = (result.action === "clarify" || result.action === "unsupported" && !result.handled) &&
        /\b(?:check|look|looking|locate|find|show|scan|inspect|count|see|inventory|stock|move|bring|put|return|store|aisle|visit|drive|escort)\b/i.test(text);
      const wantsWorld = !dedicated && (local?.outcome === "plan" || local?.outcome === "clarify" ||
        local?.outcome === "unknown" && ["clarify", "unsupported"].includes(result.action) || sequence || openRequest);
      if (wantsWorld) {
        const outcome = await planWorldRequest(text, sequence ? { outcome: "complex" } : local, { signal, history, referencedItem: worldItem, readOnly });
        if (signal?.aborted || outcome) return outcome;
        if (local?.outcome === "unknown" && !sequence) {
          return askForWorldProduct(local.productRequest, "I couldn’t match that to a product in this store. What label or variant should I look for?");
        }
      }
      if (pendingProduct && result.action === "unsupported" && !result.handled) return pending.prompt;
    }
    if (associate?.action === "clarify" || result.action === "explain" || (!readOnly && (result.action !== "unsupported" || result.handled))) return dispatch(result);

    const idleReply = "No new task started. Tell me when you want me to run it.";
    const taskContext = pending;
    const localReply = taskContext?.prompt ?? result.message;
    if (!agent.configured) await agent.connectManaged().then(desk.providerReady);
    if (signal?.aborted) return;
    if (!agent.configured) return readOnly ? idleReply : localReply;

    try {
      const reply = await agent.ask(text, {
        signal, history, pending: taskContext,
        context: assistantContext(referredItem),
      });
      if (signal?.aborted) return;
      const intent = validateAssistantIntent(reply.intent, taskContext, storeInventory);
      if (!intent) return readOnly ? idleReply : localReply;
      if (taskContext?.prompt && intent.action === "clarify") return taskContext.prompt;
      if (["help", "clarify"].includes(intent.action)) return { text: reply.message || intent.message, provider: reply.provider ?? true };
      if (intent.action === "unsupported") return intent.message;
      if (readOnly) return intent.action === "status" ? currentStatus() : idleReply;
      if (intent.action === "status") return dispatch(intent);
      if (taskContext?.prompt) return taskContext.prompt;
      proposedCommand = intent;
      return { text: `Do you want me to ${describeAssistantIntent(intent)}? Say “yes” to confirm.`, provider: reply.provider ?? true };
    } catch (error) {
      if (signal?.aborted) return;
      const reason = assistantFailure(error);
      return `${reason} ${readOnly ? idleReply : localReply}`;
    }
  }

  const dispatchable = ["scan", "navigate", "handoff", "place", "return", "inventory", "mission", "associate", "pilot", "world"];
  function dispatch(result) {
    const report = getPitchRun();
    if (!dispatchable.includes(result.action)) pending = result.pending ?? null;
    if (result.action === "clarify" && pending) pending = { ...pending, prompt: result.message };
    switch (result.action) {
      case "help":
        return "I can run mapped store tasks and answer questions about the pitch. Try: " + storeCommandHelp.join(" · ");
      case "status":
        return pitchIsLast && report ? pitchStatus(report) : currentStatus();
      case "explain": {
        const { state } = mission;
        if (pitchIsLast && report) return pitchStatus(report);
        const frame = state.evidence.findLast(row => row.identified && row.targetId);
        const zone = STORE_COMMAND_ZONES.find(row => row.id === frame?.targetId);
        const evidence = frame ? ` Last verified read: ${zone?.label ?? frame.targetId}${frame.item ? ` with ${frame.visibleQty} visible units of ${frame.item}` : ""}.` : "";
        const stop = state.log.find(row => row.tone === "warn")?.text;
        return (state.resultSummary || stop || currentStatus()) + evidence;
      }
      case "takeover":
        if (pitchIsLast && report && !report.done && controlPitchRun("pause")) return "Pitch proof paused. Say “resume” when you want the simulation to continue.";
        running = false;
        voice.stop();
        refresh();
        return "I’m holding position. Say “resume” to continue the current task.";
      case "reroute": {
        if (pitchIsLast && report && !report.done) return "Pause or cancel the pitch proof first.";
        if (storeInventory.carrying || storeInventory.worldTransfer || storeInventory.pilot?.pendingRestockVerification) return "I’m holding a load or an unverified placement. Complete the existing handoff or verification before rerouting.";
        const pose = safePose();
        if (started && !cancelled) mission.stop("Operator changed the destination.");
        prepare({ task: { type: "navigate", zoneId: result.zoneId }, ...pose }, true, true);
        return result.message;
      }
      case "pause":
        if (pitchIsLast && report && !report.done && controlPitchRun("pause")) return "Pitch proof paused. Say “resume” to reopen it.";
        if (!running) return "There’s no moving mission to pause.";
        running = false;
        voice.stop();
        refresh();
        return "Paused. Say “resume” to continue.";
      case "resume":
        if (pitchIsLast && report && !report.done && controlPitchRun("resume")) {
          openProof();
          return "Resuming the pitch proof.";
        }
        if (running || !started || mission.state.done || cancelled) return currentStatus();
        running = true;
        lastTick = 0;
        refresh();
        return "Resuming. " + mission.state.phase + ".";
      case "cancel":
        if (pitchIsLast && report && !report.done && controlPitchRun("cancel")) {
          lastPitchNotice = report.id;
          return "Pitch proof cancelled. Give me another task when you’re ready.";
        }
        if (!started || mission.state.done || cancelled) return "Request cleared. I’m ready for a new task.";
        running = false;
        cancelled = true;
        mission.stop("Operator cancelled the task. Custody and the last scan remain in the session.");
        voice.stop();
        refresh();
        return "Mission cancelled. I’m holding position.";
      case "scan":
      case "navigate":
      case "handoff":
      case "place":
      case "return":
      case "inventory":
      case "mission":
      case "associate":
      case "pilot":
      case "world":
        if (pitchIsLast && report && !report.done) return "The pitch proof is paused. Say “resume” to reopen it or “cancel” to start another task.";
        if (started && !mission.state.done && !cancelled) return `I’m already on a task. ${currentStatus()} Cancel it before starting another.`;
        if (result.mission === "restock") {
          pending = null;
          pitchIsLast = true;
          requestPitchRun();
          openProof();
          return "Opening the pitch proof. Watch T02 and A2 get refused, then confirm the fresh shelf count at B3.";
        }
        try {
          const options = result.action === "mission"
            ? { scenario: result.mission, ...safePose() }
            : { task: {
                type: result.action, zoneId: result.zoneId, itemId: result.itemId, placementId: result.placementId,
                channel: result.channel, text: result.text,
                operation: result.operation, ref: result.ref, qty: result.qty,
                plan: result.plan,
              }, ...safePose() };
          prepare(options, true, true);
          pending = null;
          if (!cameraChosen && map.hidden && !["associate", "inventory"].includes(result.action)) setCamera("follow");
          return result.message;
        } catch (error) {
          return "I couldn’t dispatch that request. " + error.message;
        }
      default:
        return result.message;
    }
  }

  const mobile = matchMedia("(max-width: 560px)");
  const tasksToggle = action("tasks");
  function showTasks(open) {
    root.classList.toggle("ops-tasks-open", open);
    tasksToggle.setAttribute("aria-expanded", String(open));
  }
  const desk = createCommandDesk(find(".ops-command"), {
    agent,
    mobileToggle: action("ask"),
    onOpen: () => showTasks(false),
    onCommand: command,
    primeVoice: voice.prime,
    stopVoice: voice.stop,
    onActivity(state, activity = 0) {
      assistantState = state;
      assistantActivity = activity;
      renderAssistant();
    },
    speak: speakReply,
  });

  let taskTabStop = taskButtons[0];
  function runShortcut(prompt) {
    if (tasksBusy) return;
    if (mobile.matches && taskList.contains(document.activeElement)) tasksToggle.focus();
    showTasks(false);
    pending = null;
    desk.runTask(prompt, { openChat: !mobile.matches });
  }
  for (const button of demoButtons) button.addEventListener("click", () => runShortcut(STORE_DEMO_PROMPT));
  tasksToggle.addEventListener("click", () => {
    const open = tasksToggle.getAttribute("aria-expanded") !== "true";
    if (open) desk.close();
    showTasks(open);
    if (open && tasksToggle.matches(":focus-visible")) taskTabStop.focus();
  });
  mobile.addEventListener("change", () => showTasks(false));
  function setTaskTabStop(button) {
    taskTabStop.tabIndex = -1;
    button.tabIndex = 0;
    taskTabStop = button;
  }
  taskList.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || tasksBusy) return;
    setTaskTabStop(button);
    runShortcut(STORE_QUICK_TASKS[taskButtons.indexOf(button)].prompt);
  });
  taskList.addEventListener("keydown", event => {
    const index = taskButtons.indexOf(event.target);
    if (index < 0) return;
    const last = taskButtons.length - 1;
    const next = { ArrowDown: Math.min(last, index + 1), ArrowUp: Math.max(0, index - 1), Home: 0, End: last }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    setTaskTabStop(taskButtons[next]);
    taskTabStop.focus({ preventScroll: true });
    taskTabStop.scrollIntoView({ block: "nearest" });
  });

  function updatePitchNotice() {
    const report = getPitchRun();
    if (!report || !report.done) return;
    const message = pitchStatus(report);
    if (report.id === lastPitchNotice) return;
    lastPitchNotice = report.id;
    desk.outcome(message, false);
  }

  function showCommandOutcome(state) {
    const row = desk.outcome(currentStatus());
    action("ask").textContent = "View result";
    if (!state.pilotEvidence && !state.inventoryReport?.rows.length) return;
    const links = document.createElement("div");
    links.className = "ops-result-actions";
    if (state.pilotEvidence) {
      const panel = find(".ops-pilot-evidence");
      const evidenceButton = document.createElement("button");
      evidenceButton.type = "button";
      evidenceButton.className = "ops-result-link";
      evidenceButton.textContent = "View evidence";
      evidenceButton.setAttribute("aria-controls", panel.id);
      evidenceButton.addEventListener("click", () => {
        put("pilot-summary", state.resultSummary);
        const overview = panel.querySelector(".ops-world-evidence");
        const observations = state.pilotEvidence.kind === "world-plan" ? state.pilotEvidence.rows : [];
        overview.hidden = !observations.length;
        const raw = panel.querySelector("pre");
        raw.hidden = observations.length > 0;
        if (observations.length) {
          const table = overview.querySelector("tbody");
          table.replaceChildren();
          for (const observation of observations) {
            const row = table.insertRow();
            const product = document.createElement("th");
            product.scope = "row";
            product.textContent = observation.label ?? "Mapped fixture";
            row.append(product);
            row.insertCell().textContent = observation.name;
            const status = row.insertCell();
            status.dataset.observation = observation.status;
            status.textContent = observation.status === "verified" ? `${observation.quantity} ${observation.quantity === 1 ? "unit" : "units"}` :
              observation.status === "mapped" ? "Mapped" : observation.status === "blocked" ? "Route blocked" : "Unverified";
          }
        } else {
          put("pilot-evidence", JSON.stringify(state.pilotEvidence, null, 2));
        }
        panel.hidden = false;
        showTelemetry(true);
        panel.scrollIntoView({ block: "start" });
        panel.querySelector("h3").focus({ preventScroll: true });
      });
      links.append(evidenceButton);
    }
    if (state.inventoryReport?.rows.length) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ops-result-link";
      button.textContent = "View inventory";
      button.setAttribute("aria-controls", stockReport.id);
      button.addEventListener("click", () => {
        renderInventoryReport(state.inventoryReport);
        showTelemetry(true);
        stockReport.scrollIntoView({ block: "start" });
        stockReport.querySelector("h3").focus({ preventScroll: true });
      });
      links.append(button);
    }
    row.append(links);
    const log = row.parentElement;
    log.scrollTop += row.getBoundingClientRect().top - log.getBoundingClientRect().top;
  }

  let proof;
  async function openProof() {
    try {
      const { createProofSheet } = await import("./proof-sheet.js");
      proof ??= createProofSheet(root, () => find(".ops-command-form input")?.focus({ preventScroll: true }));
      proof.open();
    } catch (error) {
      console.warn("Restock proof unavailable:", error.message);
    }
  }

  function tick(now) {
    animation = null;
    if (!root.isConnected) {
      lastTick = 0;
      voice.stop();
      return;
    }
    const dt = lastTick ? Math.min(now - lastTick, 650) : 0;
    lastTick = now;
    if (running && dt && !document.hidden) {
      mission.advance(dt * Number(opt("speed").value));
      if (mission.state.done) {
        running = false;
        const { state } = mission;
        const { task, evidence, result } = state;
        const lastFrame = evidence.findLast(frame => frame.identified && STORE_COMMAND_ZONES.some(zone => zone.id === frame.targetId));
        if (lastFrame) lastScannedZoneId = lastFrame.targetId;
        if (task?.type === "world") {
          const requested = new Set(task.plan.steps.map(step => step.itemId).filter(Boolean));
          lastWorldItemId = requested.size === 1 && (result === "complete" || evidence.some(frame => frame.identified)) ? [...requested][0] : null;
        }
        if (result === "complete" && state.pilotEvidence?.lastScan?.identified) {
          if (/^TOTE-/.test(task?.ref ?? "")) lastVerifiedTote = task.ref;
          if (/^SHIP-/.test(task?.ref ?? "")) lastVerifiedShipment = task.ref;
        }
        if (result === "complete" && ["place", "handoff", "return", "inventory", "pilot"].includes(task?.type) && task.itemId) {
          lastItemId = task.itemId;
          lastWorldItemId = null;
        } else if (result === "complete" && task?.type === "scan") {
          const verified = evidence.findLast(frame => frame.identified && frame.sku)?.sku.toLowerCase();
          if (STORE_COMMAND_ITEMS[verified]?.zoneId && (!task.itemId || task.itemId === verified)) {
            lastItemId = verified;
            lastWorldItemId = null;
          }
        }
        if (state.inventoryReport) renderInventoryReport(state.inventoryReport);
        refresh();
        if (fromChat) showCommandOutcome(state);
      }
    }
    if (!document.hidden && now - lastRender >= 33) {
      const seconds = Math.min(130, now - lastRender) / 1_000;
      lastRender = now;
      scene?.render(mission.state, mission.fraction, seconds);
    }
    if (running && now - lastUi >= 140) {
      lastUi = now;
      refresh();
    }
    animation = requestAnimationFrame(tick);
  }

  function graphicsUnavailable() {
    find(".ops-graphics-unavailable").hidden = false;
    canvas.hidden = true;
    map.hidden = false;
    for (const button of camButtons) button.disabled = button.dataset.camera !== "map";
    setCamera("map");
    refresh();
    opt("zone").disabled = true;
  }

  action("play").addEventListener("click", () => {
    pending = null;
    proposedCommand = null;
    desk.cancelRequest();
    if (mission.state.done || cancelled) {
      const options = missionOptions.task ? { task: missionOptions.task, ...safePose() } : missionOptions;
      prepare(options, true, fromChat);
      return;
    }
    running = !running;
    if (running) {
      started = true;
      lastTick = 0;
    }
    if (!running) voice.stop();
    refresh();
  });
  action("reset").addEventListener("click", reset);
  action("report").addEventListener("click", () => saveReport(mission.state, cancelled));
  action("frame").addEventListener("click", () => {
    const { frame, scenario } = mission.state;
    if (!frame) return;
    const raw = document.createElement("canvas");
    raw.width = frame.width;
    raw.height = frame.height;
    raw.getContext("2d").putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    raw.toBlob(blob => { if (blob) download(blob, `stocktrace-store-${scenario}-qr.png`); });
  });
  opt("mission").addEventListener("change", () => {
    pending = proposedCommand = null;
    desk.cancelRequest();
    prepare({ scenario: opt("mission").value, ...safePose() });
  });
  opt("zone").addEventListener("change", () => {
    if (!scene) return;
    cameraChosen = true;
    setCamera("overview");
    scene.focus(opt("zone").value);
  });
  camButtons.forEach(button => button.addEventListener("click", () => {
    cameraChosen = true;
    opt("zone").value = "";
    setCamera(button.dataset.camera);
    if (button.dataset.camera === "overview") scene?.focus("");
  }));

  const telemetry = find(".ops-telemetry");
  const directory = find(".ops-directory");
  const directorySearch = directory.querySelector("input");
  const directoryCategory = directory.querySelector("select");
  function renderDirectory() {
    if (!directory.open) return;
    const { entries, total } = searchStoreDirectory(directorySearch.value, directoryCategory.value);
    directory.querySelector("p").textContent = total > entries.length
      ? `Showing ${entries.length} of ${total}. Search to narrow the list.` : `${total} ${total === 1 ? "match" : "matches"}.`;
    directory.querySelector("ul").replaceChildren(...entries.map(entry => {
      const row = document.createElement("li");
      const text = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = entry.label;
      const note = document.createElement("small");
      const zones = [...new Set(entry.locations?.map(location => location.name) ?? [])];
      note.textContent = zones.length ? zones.join(", ") : entry.zone ?? entry.detail ?? entry.kind;
      text.append(name, note);
      row.append(text);
      const instruction = entry.kind === "product" ? `Check for ${entry.label}`
        : directoryCategory.value === "places" ? `${entry.approach ? "Inspect" : "Look up"} ${entry.id}` : entry.examples?.[0];
      if (instruction) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ops-secondary";
        button.textContent = "Ask";
        button.setAttribute("aria-label", `Ask about ${entry.label}`);
        button.addEventListener("click", () => {
          showTelemetry(false);
          desk.setDraft(instruction);
        });
        row.append(button);
      }
      return row;
    }));
  }
  directory.addEventListener("toggle", renderDirectory);
  directorySearch.addEventListener("input", renderDirectory);
  directoryCategory.addEventListener("change", renderDirectory);
  const narrowTelemetry = mobile;
  const updateTelemetryFocus = () => { stage.inert = narrowTelemetry.matches && !telemetry.hidden; };
  narrowTelemetry.addEventListener("change", updateTelemetryFocus);
  function showTelemetry(show, focus = false) {
    telemetry.hidden = !show;
    action("telemetry").setAttribute("aria-expanded", String(show));
    updateTelemetryFocus();
    if (focus) action(show ? "close-telemetry" : "telemetry").focus();
  }
  action("telemetry").addEventListener("click", () => showTelemetry(telemetry.hidden, true));
  action("close-telemetry").addEventListener("click", () => showTelemetry(false, true));
  function fullscreenLabel() {
    const expanded = document.fullscreenElement === root || root.classList.contains("ops-expanded");
    const label = expanded ? "Exit fullscreen" : "Enter fullscreen";
    action("fullscreen").setAttribute("aria-label", label);
    action("fullscreen").title = label;
  }
  action("fullscreen").addEventListener("click", async () => {
    if (document.fullscreenElement === root) {
      try { await document.exitFullscreen(); } catch { /* Native fullscreen remains active. */ }
    } else if (root.classList.contains("ops-expanded")) {
      root.classList.remove("ops-expanded");
    } else {
      try { await root.requestFullscreen(); } catch { root.classList.add("ops-expanded"); }
    }
    fullscreenLabel();
  });
  root.addEventListener("fullscreenchange", fullscreenLabel);
  root.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented || find(".ops-settings[open]")) return;
    if (!telemetry.hidden) {
      event.preventDefault();
      showTelemetry(false, true);
    } else if (root.classList.contains("ops-tasks-open")) {
      showTasks(false);
      tasksToggle.focus();
    } else if (root.classList.contains("ops-expanded")) {
      root.classList.remove("ops-expanded");
      fullscreenLabel();
    }
  });
  const providerStatus = agent.connectManaged().then(desk.providerReady);
  let showProviderSettings = new URLSearchParams(location.search).get("assistant") === "settings";
  root.resumeRendering = () => {
    orb.resume();
    if (showProviderSettings) {
      showProviderSettings = false;
      providerStatus.then(() => { if (root.isConnected) desk.openSettings(); });
    }
    fullscreenLabel();
    updatePitchNotice();
    if (animation === null) animation = requestAnimationFrame(tick);
  };
  root.pauseRendering = () => {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    lastTick = 0;
    desk.pause();
    proposedCommand = null;
    orb.pause();
    voice.stop();
    root.classList.remove("ops-expanded");
    fullscreenLabel();
  };
  list(events, [], e => e.text, "Ready for dispatch.");
  list(dialogue, [], e => e.text, "Dialogue appears during missions involving an associate.");
  refresh();
  function startScene() {
    createStoreScene(canvas).then(renderer => {
      scene = renderer;
      if (scene) {
        setCamera(camera);
        field("model-source").hidden = scene.modelSource !== "Procedural fallback";
        if (opt("zone").value) scene.focus(opt("zone").value);
      } else graphicsUnavailable();
    }).catch(error => {
      console.warn("Store rendering unavailable:", error.message);
      graphicsUnavailable();
    });
  }
  // Let the opening splash finish before building the 3D scene on a direct store visit.
  if (document.documentElement.hasAttribute("data-app-loading")) {
    addEventListener("stocktrace:splash-end", startScene, { once: true });
  } else startScene();
  return root;
}
