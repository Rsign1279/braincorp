import { AISLES, BAYS, DOCK, HEIGHT, WIDTH } from "./map.js";
import { createMission, SCENARIOS } from "./mission.js";
import { createScene } from "./scene.js";
import { beginPitchRun, registerPitchController, reportPitchRun, takePitchRun } from "../store/pitch-run.js";

const stamp = ms => {
  const secs = Math.floor(ms / 1000);
  return [Math.floor(secs / 60), secs % 60].map(x => String(x).padStart(2, "0")).join(":");
};
const checkNames = ["Tote + item QR", "Destination QR", "Load cell drop", "Fresh shelf scan"];
const cameraModes = { store: "Floor", cart: "Follow", camera: "Onboard", cad: "Cart CAD" };

function minimap(canvas, state) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  const scale = Math.min(w / WIDTH, h / HEIGHT);
  const p = ([x, y]) => [w / 2 + (x - (WIDTH-1)/2) * scale, h / 2 + (y - (HEIGHT-1)/2) * scale];
  const line = (cells, style, dash = []) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = 2.25;
    ctx.setLineDash(dash);
    ctx.beginPath();
    cells.forEach((cell, i) => i ? ctx.lineTo(...p(cell)) : ctx.moveTo(...p(cell)));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#101b1a";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#30453e";
  for (let y = 1; y < HEIGHT - 1; y++) for (let x = 1; x < WIDTH - 1; x++) ctx.fillRect(...p([x, y]), 1, 1);
  for (const { row, first, last } of AISLES) {
    const [x, y] = p([first, row]);
    ctx.fillStyle = "#344b43";
    ctx.fillRect(x - scale * .46, y - scale * .31, scale * (last-first+.92), scale * .62);
  }
  line(state.trail, "#608377");
  line([state.position, ...state.route], "#9af0c9", [4, 4]);
  for (const [label, cell, c] of [["A2", BAYS.A2, "#e2ad63"], ["B3", BAYS.B3, "#aee9cf"], ["Dock", DOCK, "#9ab5ab"]]) {
    const [x, y] = p(cell);
    ctx.fillStyle = c;
    ctx.font = "bold 13px monospace";
    ctx.fillText(label, x - (label === "Dock" ? 12 : 8), y + 19);
  }
  if (state.obstacle) {
    const [x, y] = p(state.obstacle);
    ctx.fillStyle = "#e3aa62";
    ctx.fillRect(x - 5, y - 5, 10, 10);
  }
  const [x, y] = p(state.position);
  ctx.fillStyle = "#a6f6d3";
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
}

function saveFile(blob, name) {
  const file = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = file;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(file), 1000);
}

function drawEvidence(canvas, frame) {
  const ctx = canvas.getContext("2d");
  canvas.width = frame.width;
  canvas.height = frame.height;
  ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
  ctx.strokeStyle = "#1c896c";
  ctx.lineWidth = 2;
  for (const { outline } of frame.detections) {
    ctx.beginPath();
    outline.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.stroke();
  }
}

export function buildAutonomy() {
  const root = document.createElement("section");
  root.className = "auto";
  root.innerHTML = `
    <div class="auton-intro">
      <div>
        <h2>Autonomous restock</h2>
        <p>Follow a tote from staging to a verified shelf.</p>
      </div>
      <div class="auton-intro-tools"><a href="#store">Store commands</a><span class="auton-sim"><i></i> SIMULATED STORE</span></div>
    </div>
    <div class="auton-grid">
      <div class="auton-main">
        <section class="auton-panel auton-stage" aria-label="3D simulation">
          <div class="auton-stagebar">
            <span class="auton-window"><i></i> Store floor</span>
            <div class="auton-cameras" role="group" aria-label="Camera view">
              ${Object.entries(cameraModes).map(([id, title]) => `<button type="button" data-camera="${id}" aria-pressed="${id === "store"}">${title}</button>`).join("")}
            </div>
          </div>
          <form class="auton-confirm" aria-label="Associate shelf confirmation" hidden>
            <div>
              <b>Confirm the visible shelf count</b>
              <p>Fresh B3 and cereal codes decoded. Count the cases in the demo shelf and confirm to continue.</p>
            </div>
            <label>Visible cases <select name="count"><option value="">Select count</option><option value="0">0</option><option value="1">1</option><option value="2">2</option></select></label>
            <button type="submit" class="auton-start">Confirm count</button>
            <span data-field="deadline"></span>
            <span role="alert" data-field="confirm-error"></span>
          </form>
          <div class="auton-scene">
            <canvas class="auton-world" aria-label="Interactive 3D store and CAD cart. Drag to orbit and scroll to zoom in Floor and Cart CAD."></canvas>
            <div class="auton-phase"><b>ST-01</b><span></span><strong data-field="phase">Briefing</strong></div>
            <div class="auton-crosshair" aria-hidden="true"></div>
            <div class="auton-scenefoot"><span data-field="scenehelp">Drag to orbit · Scroll to zoom</span><span data-field="position">Grid 02 / 08</span></div>
            <p class="auton-error" hidden>3D is unavailable in this browser. The mission, route map, and QR evidence still run below.</p>
          </div>
          <div class="auton-controls">
            <button class="auton-start" type="button" data-action="play"><span class="auton-play-icon" aria-hidden="true"></span><span data-field="play">Start mission</span></button>
            <button class="auton-secondary auton-reset" type="button" data-action="reset">Reset</button>
            <label class="auton-config"><span>Scenario</span><select data-option="scenario">${Object.entries(SCENARIOS).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
            <label class="auton-config auton-rate"><span>Speed</span><select data-option="speed"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label>
            <label class="auton-repeat"><input type="checkbox" data-option="repeat"> Loop</label>
          </div>
        </section>
    <section class="auton-panel auton-inspector" aria-label="CAD assembly inspector" hidden>
      <div class="auton-panel-title"><h3>Mini cart assembly</h3><a class="auton-secondary" href="/cad/web/mini_cart.glb" download>Download GLB <span aria-hidden="true">↓</span></a></div>
      <p>203.2 × 127.6 × 110 mm cart envelope from the print manifest. Board and connector shapes show approximate fit.</p>
      <div class="auton-parts" role="group" aria-label="CAD parts"></div>
    </section>
        <section class="auton-panel auton-pipeline" aria-label="Evidence pipeline">
          <div class="auton-panel-title"><h3>Restock checks</h3><span data-field="verdict" class="auton-badge">OPEN</span></div>
          <ol>${checkNames.map(name => `<li><i aria-hidden="true"></i><span>${name}<small>Waiting</small></span></li>`).join("")}</ol>
        </section>
      </div>
      <aside class="auton-side" aria-label="Mission telemetry">
        <section class="auton-panel auton-map">
          <div class="auton-panel-title"><h3>Route map</h3><span class="auton-mono">MAP REV 02</span></div>
          <canvas width="304" height="193" aria-label="Synthetic floor plan showing staging, stale bay A2, current bay B3 and the cart route"></canvas>
          <div class="auton-map-footer"><span><i></i> Cart</span><span><i></i> Route</span><span><i></i> Old bay</span><b data-field="time">00:00</b></div>
        </section>
        <section class="auton-panel auton-telemetry">
          <div class="auton-panel-title"><h3>Cradle telemetry</h3><span class="auton-mono">VIRTUAL ESP32</span></div>
          <dl class="auton-slots">
            <div><dt><i data-led="S1"></i> S1 · T01</dt><dd><strong data-field="s1">0</strong> <span>g</span></dd></div>
            <div><dt><i data-led="S2"></i> S2 · T02</dt><dd><strong data-field="s2">0</strong> <span>g</span></dd></div>
          </dl>
          <div class="auton-telemetry-footer"><span data-field="tote">T01 staged</span><span data-field="replans">0 replans</span></div>
        </section>
        <section class="auton-panel auton-evidence">
          <div class="auton-panel-title"><h3>QR camera</h3><button type="button" class="auton-frame-save" data-action="frame" disabled>Save frame <span aria-hidden="true">↓</span></button></div>
          <div class="auton-evidence-area">
            <canvas width="132" height="132" hidden aria-label="Latest QR camera frame with detected code outlines"></canvas>
            <p data-field="observation">Waiting for a camera frame.</p>
          </div>
        </section>
      </aside>
      <section class="auton-panel auton-events" aria-label="Mission log">
        <div class="auton-panel-title"><h3>Mission log</h3><button class="auton-secondary" data-action="export" type="button">Download log <span aria-hidden="true">↓</span></button></div>
        <ol><li><time>00:00</time><span>Ready at staging. The latest trusted bay is B3.</span></li></ol>
      </section>
    </div>
    <div class="auton-foot"><span>Designed for Chromium on Raspberry Pi 5 · Synthetic floor plan · Simulated drive and tote handoff</span><span>Prototype CAD · TAL220B variant</span></div>
    <span class="auton-sr" role="status" data-field="announce"></span>`;

  const field = name => root.querySelector(`[data-field="${name}"]`);
  const option = name => root.querySelector(`[data-option="${name}"]`);
  const read = (name, value) => { field(name).textContent = value; };
  const play = root.querySelector('[data-action="play"]');
  const confirm = root.querySelector(".auton-confirm");
  const world = root.querySelector(".auton-world");
  const map = root.querySelector(".auton-map canvas");
  const evidence = root.querySelector(".auton-evidence canvas");
  const saveFrame = root.querySelector('[data-action="frame"]');
  const buttons = [...root.querySelectorAll("[data-camera]")];
  const events = root.querySelector(".auton-events ol");
  const indicators = [...root.querySelectorAll(".auton-pipeline ol li")];
  const panel = root.querySelector(".auton-inspector");
  const mapLegend = root.querySelector(".auton-map-footer");
  let mission = createMission();
  let scene;
  let running = false;
  let view = "store";
  let last = 0;
  let lastUpdate = 0;
  let lastDraw = 0;
  let lastFrame;
  let lastLog;
  let lastPhase;
  let shouldExplode = true;
  let isolated = -1;
  let animation = null;
  let next = 0;
  let count = 0;

  function refresh() {
    const { state } = mission;
    const task = state.engine.restockTask;
    const status = task.status;
    const led = state.engine.cartLeds;
    read("phase", state.phase);
    read("time", stamp(state.elapsed));
    read("position", "Grid " + state.position.map(x => String(x).padStart(2, "0")).join(" / "));
    read("s1", Math.round(state.engine.cradle.S1.grams).toLocaleString("en-US"));
    read("s2", Math.round(state.engine.cradle.S2.grams).toLocaleString("en-US"));
    read("tote", `T01 ${state.tote}`);
    read("replans", `${state.replans} ${state.replans === 1 ? "replan" : "replans"}`);
    read("verdict", state.cancelled ? "CANCELLED" : status === "LOADED" && state.done ? "HELD · LOADED" : status === "PLACED" && state.done ? "HELD · PLACED" : status.replaceAll("_", " "));
    field("verdict").dataset.tone = status === "VERIFIED" ? "good" : state.done ? "warn" : "";
    root.querySelectorAll("[data-led]").forEach(el => { el.dataset.on = String(Boolean(led[el.dataset.led])); });
    read("play", running ? "Pause" : state.done ? "Run again" : state.elapsed ? "Resume" : "Start mission");
    play.dataset.running = String(running);
    mapLegend.dataset.running = String(running);
    root.dataset.completed = String(count);
    if (state.phase !== lastPhase) {
      read("announce", state.phase);
      lastPhase = state.phase;
    }
    const passed = [task.slot !== null, status === "AT_BAY" || task.removalAt != null, task.removalAt != null, status === "VERIFIED"];
    indicators.forEach((el, i) => {
      const held = state.done && !passed[i] && (i === 1 && state.scenario === "wrong" || i === 3 && (["partial", "occluded"].includes(state.scenario) || state.scenario === "pitch" && ["PLACED", "PARTIAL"].includes(status)));
      el.dataset.result = passed[i] ? "pass" : held ? "held" : "waiting";
      el.querySelector("small").textContent = passed[i] ? "Passed" : held ? "Held" : "Waiting";
    });
    confirm.hidden = !state.confirmation;
    if (state.confirmation) {
      read("deadline", stamp(state.confirmation.remainingMs + 999) + " remaining · simulated clock");
    }
    if (state.scenario === "pitch") reportPitchRun(state);
    minimap(map, state);
    if (state.frame !== lastFrame) {
      lastFrame = state.frame;
      evidence.hidden = !lastFrame;
      saveFrame.disabled = !lastFrame;
      if (lastFrame) drawEvidence(evidence, lastFrame);
      read("observation", state.observation);
    }
    if (state.log[0] !== lastLog) {
      lastLog = state.log[0];
      events.replaceChildren(...(state.log.length ? state.log : [{ at: 0, text: "Ready at staging. The latest trusted bay is B3." }]).slice(0, 8).map(entry => {
        const line = document.createElement("li");
        const time = document.createElement("time");
        const text = document.createElement("span");
        time.textContent = stamp(entry.at);
        text.textContent = entry.text;
        line.dataset.tone = entry.tone ?? "";
        line.append(time, text);
        return line;
      }));
    }
  }

  function switchView(mode) {
    view = mode;
    scene?.setView(mode);
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.camera === mode)));
    panel.hidden = mode !== "cad";
    root.dataset.camera = mode;
    root.querySelector(".auton-window").lastChild.nodeValue = mode === "cad" ? " Cart assembly" : mode === "camera" ? " Forward camera" : " Store floor";
    read("scenehelp", mode === "cad" || mode === "store" ? "Drag to orbit · Scroll to zoom" : mode === "camera" ? "Cart viewpoint · simulated" : "Tracking ST-01");
    if (mode === "cad" && running) {
      running = false;
      next = 0;
      refresh();
    }
  }

  function reset() {
    mission = createMission({ scenario: option("scenario").value });
    if (mission.state.scenario === "pitch") beginPitchRun();
    next = 0;
    confirm.reset();
    read("confirm-error", "");
    refresh();
  }

  function tick(now) {
    animation = null;
    if (!root.isConnected) {
      last = 0;
      return;
    }
    const delta = last ? Math.min(125, now - last) : 0;
    last = now;
    if (running) {
      if (mission.state.done && next && now >= next) reset();
      mission.advance(delta * Number(option("speed").value));
      if (mission.state.done && !next) {
        if (mission.state.engine.restockTask.status === "VERIFIED") count++;
        if (option("repeat").checked) next = now + 1800;
        else running = false;
        refresh();
      }
    }
    if (now - lastUpdate >= 130) {
      lastUpdate = now;
      refresh();
    }
    if (now - lastDraw >= 30) {
      scene?.draw(mission.state, mission.fraction, Math.min(now - lastDraw, 125) / 1000);
      lastDraw = now;
    }
    animation = requestAnimationFrame(tick);
  }

  function resumeRendering() {
    if (takePitchRun()) {
      option("scenario").value = "pitch";
      option("speed").value = "2";
      option("repeat").checked = false;
      switchView("cart");
      reset();
      running = true;
      last = 0;
      refresh();
    }
    if (animation === null) animation = requestAnimationFrame(tick);
  }

  confirm.addEventListener("submit", event => {
    event.preventDefault();
    const count = confirm.elements.count.value;
    if (count === "" || !mission.confirmShelfCount(Number(count))) {
      read("confirm-error", "Choose a count supported by the fresh shelf frame.");
      return;
    }
    read("confirm-error", "");
    running = !mission.state.done;
    last = 0;
    refresh();
  });

  play.addEventListener("click", () => {
    if (running) {
      running = false;
      next = 0;
    } else {
      if (mission.state.done) reset();
      if (view === "cad") switchView("store");
      running = true;
      last = 0;
    }
    refresh();
  });
  root.querySelector('[data-action="reset"]').addEventListener("click", () => {
    running = false;
    count = 0;
    reset();
  });
  option("scenario").addEventListener("change", () => {
    running = false;
    count = 0;
    reset();
  });
  option("repeat").addEventListener("change", () => {
    if (!option("repeat").checked && next) {
      running = false;
      next = 0;
      refresh();
    }
  });
  buttons.forEach(button => button.addEventListener("click", () => switchView(button.dataset.camera)));
  root.querySelector('[data-action="export"]').addEventListener("click", () => {
    const { state } = mission;
    const record = {
      mode: "simulated", scenario: state.scenario, status: state.cancelled ? "CANCELLED" : state.engine.restockTask.status,
      elapsedMs: Math.floor(state.elapsed), verifiedRuns: count, replans: state.replans,
      travelled: state.travelled, route: state.trail, events: state.engine.events,
      latestQr: state.frame?.detections.map(({ value }) => value) ?? [],
    };
    saveFile(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }), `stocktrace-${state.scenario}.json`);
  });
  saveFrame.addEventListener("click", () => {
    const { frame, scenario } = mission.state;
    if (!frame) return;
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    canvas.getContext("2d").putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    canvas.toBlob(blob => { if (blob) saveFile(blob, `stocktrace-${scenario}-qr.png`); });
  });

  function graphicsUnavailable() {
    root.querySelector(".auton-error").hidden = false;
    world.hidden = true;
    buttons.forEach(button => { button.disabled = true; });
  }

  async function loadScene() {
    try {
      scene = await createScene(world);
      if (!scene) return graphicsUnavailable();
      scene.setView(view);
      const parts = root.querySelector(".auton-parts");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "auton-secondary";
      toggle.textContent = "Exploded view";
      toggle.setAttribute("aria-pressed", "true");
      toggle.addEventListener("click", () => {
        shouldExplode = !shouldExplode;
        toggle.setAttribute("aria-pressed", String(shouldExplode));
        scene.setExploded(shouldExplode);
      });
      parts.append(toggle);
      for (const [i, label] of scene.groups.entries()) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "auton-secondary";
        button.textContent = label;
        button.dataset.part = String(i);
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => {
          isolated = isolated === i ? -1 : i;
          scene.setFocus(isolated);
          parts.querySelectorAll("[data-part]").forEach(el => el.setAttribute("aria-pressed", String(Number(el.dataset.part) === isolated)));
        });
        parts.append(button);
      }
    } catch {
      graphicsUnavailable();
    }
  }
  registerPitchController(action => {
    if (mission.state.scenario !== "pitch" || mission.state.done) return false;
    if (action === "cancel") mission.cancel();
    running = action === "resume";
    next = 0;
    last = 0;
    refresh();
    return true;
  });
  root.resumeRendering = resumeRendering;
  refresh();
  loadScene();
  return root;
}
