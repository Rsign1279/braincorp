// 3D twin for the Twin view. Everything physical comes from Rahul's CAD export:
//   cad/web/concept_rig.glb            the rig mesh (table, two totes, monitor, rack of six bays)
//   cad/web/concept_rig_points.bin     surface points of the same rig (through app/fx/shapes.js rig())
//   cad/web/morph_tote.bin             8000-point tote target
//   cad/web/morph_cereal_box.bin       8000-point cereal case target
// and app/fx/shapes.js supplies the wire cage and the dust. The scene is driven by the same engine state
// ui.js renders: scale grams, cart LEDs, task status, bay freshness. Nothing here decides a rule.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { cage, dust, rig } from "../app/fx/shapes.js";

const CAD = "/cad/web";
const RIG_SCALE = 1.1383; // the point exports are the CAD divided by this
const COLOR = {
  lavender: new THREE.Color("#c9bcff"),
  amber: new THREE.Color("#f5c451"),
  green: new THREE.Color("#3dba74"),
  slate: new THREE.Color("#8b9aab"),
};

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (t) => t * t * (3 - 2 * t);

// ---- particle clouds (the landing page look: soft round points, additive) --------------------------

const POINT_VS = `
attribute vec3 aTo; attribute float aSeed;
uniform float uMix, uSize, uPx, uTime, uTwinkle;
varying float vA;
void main(){
  vec3 p = mix(position, aTo, uMix);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uPx * (0.6 + 1.0 * fract(aSeed * 7.31)) / max(0.2, -mv.z) * 2.2;
  vA = mix(1.0, 0.55 + 0.45 * sin(uTime * 2.3 + aSeed * 61.0), uTwinkle);
}`;
const POINT_FS = `
precision mediump float;
uniform vec3 uColor; uniform float uOpacity;
varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d); a *= a;
  float k = a * vA * uOpacity;
  gl_FragColor = vec4(uColor * k, k);
}`;

function cloud(from, to = from, { color = COLOR.lavender, size = 1.6, opacity = 1, twinkle = 1 } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(from, 3));
  geo.setAttribute("aTo", new THREE.BufferAttribute(to, 3));
  const n = from.length / 3;
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) seed[i] = Math.random();
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: POINT_VS,
    fragmentShader: POINT_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uMix: { value: 0 },
      uSize: { value: size },
      uPx: { value: 1 },
      uTime: { value: 0 },
      uTwinkle: { value: twinkle },
      uColor: { value: color.clone() },
      uOpacity: { value: opacity },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

async function loadBin(name) {
  const res = await fetch(`${CAD}/${name}`);
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return new Float32Array(await res.arrayBuffer());
}

function resample(src, n, scale, rotate) {
  const count = src.length / 3;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = Math.floor((i / n) * count);
    let x = src[k * 3] * scale, y = src[k * 3 + 1] * scale, z = src[k * 3 + 2] * scale;
    if (rotate === "flat") [y, z] = [z, y]; // lay the case on its back so it fits a tray
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}

// ---- the CAD mesh, split into the parts the twin has to move ----------------------------------------

const PARTS = {
  frame: { color: "#56606e", rough: 0.55, metal: 0.55 },
  deck: { color: "#7b8493", rough: 0.78, metal: 0.1 },
  enclosure: { color: "#161a20", rough: 0.6, metal: 0.3 },
  periph: { color: "#2a313b", rough: 0.5, metal: 0.4 },
  rackFrame: { color: "#56606e", rough: 0.55, metal: 0.55 },
  rackTray: { color: "#8a93a2", rough: 0.8, metal: 0.05 },
  tote1: { color: "#8c84cf", rough: 0.6, metal: 0.04 },
  tote2: { color: "#8c84cf", rough: 0.6, metal: 0.04 },
};

function classify(cx, cy) {
  if (cx > 0.58) return cy < -0.12 || cy > 0.045 ? "rackFrame" : "rackTray";
  if (cx < -0.655) return "periph";
  if (cy > 0.07) return cx < -0.085 ? "tote1" : "tote2";
  if (cy < -0.065) return "frame";
  if (cy < -0.03 && cx > -0.27 && cx < 0.09) return "enclosure";
  return "deck";
}

function splitRig(gltf) {
  let mesh = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const src = mesh.geometry;
  const pos = src.attributes.position.array;
  const index = src.index ? src.index.array : null;
  const buckets = Object.fromEntries(Object.keys(PARTS).map((k) => [k, []]));
  const triCount = index ? index.length / 3 : pos.length / 9;
  for (let t = 0; t < triCount; t++) {
    const a = index ? index[t * 3] : t * 3, b = index ? index[t * 3 + 1] : t * 3 + 1, c = index ? index[t * 3 + 2] : t * 3 + 2;
    const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
    const cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
    const bucket = buckets[classify(cx, cy)];
    for (const v of [a, b, c]) bucket.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
  }
  const out = {};
  for (const [key, verts] of Object.entries(buckets)) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    const spec = PARTS[key];
    const mat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.rough, metalness: spec.metal });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    out[key] = m;
  }
  return out;
}

// ---- scene --------------------------------------------------------------------------------------------

// Bays A1..B3 on the CAD rack: top tray is row A, bottom tray is row B, left to right.
const RACK = { x0: 0.64, x1: 1.07, z0: -0.13, z1: 0.12, rows: { A: { floor: -0.02, top: 0.04 }, B: { floor: -0.22, top: -0.16 } } };
function bayBox(id) {
  const row = RACK.rows[id[0]];
  const col = Number(id[1]) - 1;
  const w = (RACK.x1 - RACK.x0) / 3;
  return { x0: RACK.x0 + col * w, x1: RACK.x0 + (col + 1) * w, z0: RACK.z0, z1: RACK.z1, floor: row.floor, top: row.top };
}
const BAYS = ["A1", "A2", "A3", "B1", "B2", "B3"];

// Camera shots: where to look, how much of the scene must fit (metres), and from which direction.
// The distance is solved from the stage aspect, so the same shot works on a wide card and on a phone.
const DIR = new THREE.Vector3(0.26, 0.34, 0.9).normalize();
const POSES = {
  overview: { look: [0.1, -0.02, 0], w: 2.4, h: 1.05 },
  cart: { look: [-0.16, 0.04, 0], w: 1.55, h: 1.0 },
  rack: { look: [0.62, -0.04, 0], w: 1.45, h: 0.84 },
};
function poseFor(status) {
  if (status === "LOADED") return "cart";
  if (status === "AT_BAY" || status === "PLACED" || status === "PARTIAL" || status === "VERIFIED") return "rack";
  return "overview";
}

const kindFresh = (bay) => Boolean(bay?.trusted && bay.lastQty > 0);

export function createTwin(host) {
  const canvas = host.querySelector("canvas");
  const hud = host.querySelector(".twin3d-hud");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 0.8;
  controls.maxDistance = 4.2;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.46;
  controls.minAzimuthAngle = -0.85;
  controls.maxAzimuthAngle = 1.2;

  // Lights: soft sky, one key with soft shadow, a lavender rim from behind (matches --accent).
  scene.add(new THREE.HemisphereLight(0xb7c1ff, 0x151b24, 0.55));
  const key = new THREE.DirectionalLight(0xfff3e6, 2.2);
  key.position.set(-1.3, 2.2, 1.7);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.camera.left = -1.6; key.shadow.camera.right = 1.6;
  key.shadow.camera.top = 1.0; key.shadow.camera.bottom = -1.0;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 6;
  key.shadow.radius = 5;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xc9bcff, 1.6);
  rim.position.set(1.8, 1.1, -1.6);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0x9db0ff, 0.45);
  fill.position.set(1.6, 0.4, 1.6);
  scene.add(fill);

  // Floor: a soft lavender pool of light that fades to the card, plus his wire cage.
  const floorY = -0.3;
  const poolCanvas = document.createElement("canvas");
  poolCanvas.width = poolCanvas.height = 256;
  const pctx = poolCanvas.getContext("2d");
  const grad = pctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, "rgba(201,188,255,0.30)");
  grad.addColorStop(0.55, "rgba(201,188,255,0.07)");
  grad.addColorStop(1, "rgba(201,188,255,0)");
  pctx.fillStyle = grad;
  pctx.fillRect(0, 0, 256, 256);
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 3.0),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(poolCanvas), transparent: true, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0.05, floorY - 0.002, 0);
  scene.add(pool);
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), new THREE.ShadowMaterial({ opacity: 0.38 }));
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.set(0.05, floorY, 0);
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  const cageGeo = new THREE.BufferGeometry();
  cageGeo.setAttribute("position", new THREE.BufferAttribute(cage(1.0, 1.0, 36, 5), 3));
  const cageLines = new THREE.LineSegments(cageGeo, new THREE.LineBasicMaterial({ color: 0xc9bcff, transparent: true, opacity: 0.08, depthWrite: false }));
  cageLines.scale.set(2.2, 1.5, 1.35);
  cageLines.position.set(0.1, 0.12, 0);
  scene.add(cageLines);

  const dustPts = cloud(dust(260).map((v, i) => (i % 3 === 0 ? v * 0.5 : i % 3 === 1 ? v * 0.32 + 0.05 : v * 0.5 - 0.6)), undefined, { size: 1.0, opacity: 0.5 });
  scene.add(dustPts);

  const world = new THREE.Group();
  scene.add(world);

  // Slot geometry is filled in when the CAD mesh is parsed.
  const slots = {
    S1: { part: "tote1", present: 0, lift: 0, grams: 0, shown: 0, center: new THREE.Vector3(), led: null, ghost: null, readout: null },
    S2: { part: "tote2", present: 0, lift: 0, grams: 0, shown: 0, center: new THREE.Vector3(), led: null, ghost: null, readout: null },
  };
  const bays = {};
  let ready = false;
  let failed = null;

  const readout = (slot) => {
    const el = document.createElement("div");
    el.className = "twin3d-read";
    el.innerHTML = `<span class="led"></span><span class="who">${slot}</span><span class="g">0.0 g</span>`;
    hud.append(el);
    return el;
  };
  slots.S1.readout = readout("S1");
  slots.S2.readout = readout("S2");

  const flight = { t: 1, active: false, cloud: null, from: new THREE.Vector3(), to: new THREE.Vector3(), color: COLOR.lavender };
  let status = "OPEN";
  let message = "";
  let poseName = "overview";
  let lastInteract = -99;
  controls.addEventListener("start", () => { lastInteract = performance.now(); });

  async function build() {
    const [gltf, ridPts, toteBin, boxBin] = await Promise.all([
      new GLTFLoader().loadAsync(`${CAD}/concept_rig.glb`),
      rig(5200, `${CAD}/concept_rig_points.bin`),
      loadBin("morph_tote.bin"),
      loadBin("morph_cereal_box.bin"),
    ]);
    const parts = splitRig(gltf);
    for (const m of Object.values(parts)) world.add(m);
    slots.S1.mesh = parts.tote1;
    slots.S2.mesh = parts.tote2;

    // shimmering surface points straight from concept_rig_points.bin
    const surface = cloud(ridPts.map((v) => v * RIG_SCALE), undefined, { size: 0.7, opacity: 0.28 });
    world.add(surface);

    // tote ghosts (morph_tote.bin) where a tote is not on its slot
    for (const key of ["S1", "S2"]) {
      const slot = slots[key];
      const bb = slot.mesh.geometry.boundingBox;
      slot.center.set((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2);
      slot.size = bb.getSize(new THREE.Vector3());
      const s = slot.size.x / (0.741 * 2);
      const ghost = cloud(resample(toteBin, 8000, s), undefined, { color: COLOR.lavender, size: 0.95, opacity: 0.6 });
      ghost.position.copy(slot.center);
      world.add(ghost);
      slot.ghost = ghost;
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(slot.size.x, slot.size.y, slot.size.z)),
        new THREE.LineBasicMaterial({ color: COLOR.lavender, transparent: true, opacity: 0.0, depthWrite: false }),
      );
      frame.position.copy(slot.center);
      world.add(frame);
      slot.frame = frame;
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(0.014, 16, 12),
        new THREE.MeshStandardMaterial({ color: "#1a2a22", emissive: new THREE.Color("#39e07a"), emissiveIntensity: 0 }),
      );
      led.position.set(slot.center.x, 0.066, bb.max.z + 0.045);
      world.add(led);
      slot.led = led;
    }

    // bays on the CAD rack
    for (const id of BAYS) {
      const b = bayBox(id);
      const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(b.x1 - b.x0 - 0.008, b.top - b.floor + 0.05, b.z1 - b.z0 - 0.008)),
        new THREE.LineBasicMaterial({ color: COLOR.slate, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      outline.position.set(cx, (b.top + b.floor) / 2 + 0.02, cz);
      world.add(outline);
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(b.x1 - b.x0 - 0.01, b.z1 - b.z0 - 0.01),
        new THREE.MeshBasicMaterial({ color: COLOR.slate, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(cx, b.floor + 0.012, cz);
      world.add(glow);
      const label = document.createElement("div");
      label.className = "twin3d-bay";
      label.innerHTML = `<b>${id}</b><span></span>`;
      hud.append(label);
      const anchor = new THREE.Vector3(cx, id[0] === "A" ? b.top + 0.045 : b.floor - 0.035, b.z1 + 0.02);
      const sw = (b.x1 - b.x0) * 0.8;
      const s = sw / (0.549 * 2);
      const box = cloud(resample(boxBin, 1700, s, "flat"), undefined, { color: COLOR.amber, size: 0.85, opacity: 0 });
      box.position.set(cx, b.floor + 0.045, cz);
      world.add(box);
      bays[id] = { outline, glow, label, anchor, below: id[0] === "B", box, cx, cz, floor: b.floor, target: { op: 0 }, color: COLOR.slate.clone() };
    }

    // the case in flight: tote target -> cereal case target, along an arc from S1 to B3
    const toteN = resample(toteBin, 1700, slots.S1.size.x / (0.741 * 2));
    const caseN = resample(boxBin, 1700, (bayBox("B3").x1 - bayBox("B3").x0) * 0.8 / (0.549 * 2), "flat");
    flight.cloud = cloud(toteN, caseN, { color: COLOR.lavender, size: 1.9, opacity: 0 });
    world.add(flight.cloud);

    setPose("overview", true);
    ready = true;
    applyState(lastState);
    resize();
  }

  // ---- engine state -> targets -------------------------------------------------------------------------

  let lastState = null;
  function applyState(state) {
    if (!state) return;
    lastState = state;
    if (!ready) return;
    const prev = status;
    status = state.restockTask.status;
    message = state.message || "";
    for (const key of ["S1", "S2"]) {
      const cell = state.cradle[key];
      const slot = slots[key];
      const on = Boolean(cell.occupancy);
      slot.grams = Number(cell.grams) || 0;
      slot.led.material.emissiveIntensity = cell.led ? 3.2 : 0;
      if (on && !slot.on) { slot.lift = 0.45; slot.dropping = true; }
      if (!on && slot.on) { slot.rising = true; }
      slot.on = on;
    }
    for (const id of BAYS) {
      const bay = state.bays.find((b) => b.bayId === id);
      const entry = bays[id];
      let color = COLOR.slate, line = 0.3, glow = 0, boxOp = 0, boxColor = COLOR.amber;
      if (bay?.stale) { color = COLOR.amber; line = 0.9; glow = 0.12; boxOp = bay.lastQty > 0 ? 0.42 : 0; }
      else if (bay?.trusted && bay.lastQty > 0) { color = COLOR.green; line = 0.95; glow = 0.16; boxOp = 1; boxColor = COLOR.green; }
      else if (bay?.pendingTask) { color = COLOR.lavender; line = 0.95; glow = 0.12; }
      if (id === "B3" && ["PLACED", "PARTIAL", "VERIFIED"].includes(status) && !(bay?.trusted && bay.lastQty > 0)) {
        color = COLOR.lavender; boxOp = 0.7; boxColor = COLOR.lavender;
      }
      entry.color.copy(color);
      entry.target = { line, glow, boxOp, boxColor };
      let note = "", kind = "";
      if (bay?.trusted && bay.lastQty > 0) { note = `fresh · ${bay.lastQty} seen`; kind = "fresh"; }
      else if (bay?.stale) { note = "stale"; kind = "stale"; }
      else if (id === "B3" && ["PLACED", "PARTIAL"].includes(status)) { note = "placed, unchecked"; kind = "pending"; }
      else if (bay?.pendingTask) { note = "target"; kind = "pending"; }
      entry.box.material.uniforms.uSize.value = kindFresh(bay) ? 1.3 : 0.85;
      entry.label.className = `twin3d-bay ${kind}`;
      entry.label.lastChild.textContent = note;
    }
    const landed = ["PLACED", "PARTIAL", "VERIFIED"].includes(status);
    if (landed && !["PLACED", "PARTIAL", "VERIFIED"].includes(prev)) startFlight();
    if (!landed) { flight.active = false; flight.t = 1; flight.cloud.material.uniforms.uOpacity.value = 0; }
    setPose(poseFor(status));
  }

  function startFlight() {
    if (reduceMotion()) return;
    flight.active = true;
    flight.t = 0;
    flight.from.copy(slots.S1.center).setY(slots.S1.center.y + 0.12);
    const b = bayBox("B3");
    flight.to.set((b.x0 + b.x1) / 2, b.floor + 0.045, (b.z0 + b.z1) / 2);
  }

  const goal = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  function solvePose() {
    const p = POSES[poseName];
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(p.w * 1.18 / (2 * half * Math.max(0.4, camera.aspect)), p.h / (2 * half), 0.95);
    goal.look.set(...p.look);
    goal.pos.copy(goal.look).addScaledVector(DIR, dist);
  }
  function setPose(name, snap = false) {
    poseName = name;
    solvePose();
    if (snap) { camera.position.copy(goal.pos); controls.target.copy(goal.look); }
  }

  // ---- frame loop -----------------------------------------------------------------------------------------

  let running = false, raf = 0, last = performance.now(), clock = 0, slow = 0, dprCap = Math.min(devicePixelRatio || 1, innerWidth < 760 ? 1.5 : 2);
  const tmp = new THREE.Vector3();

  function frame(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    // adaptive quality: if frames stay slow, drop the pixel ratio once, then the shadow
    slow = dt > 0.026 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && dprCap > 1) { dprCap = 1; resize(); slow = 0; }
    else if (slow > 60 && renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; key.castShadow = false; slow = 0; }

    if (!ready) { renderer.render(scene, camera); raf = requestAnimationFrame(frame); return; }
    const k = reduceMotion() ? 1 : 1 - Math.exp(-dt * 2.2);
    for (const key of ["S1", "S2"]) {
      const slot = slots[key];
      if (!slot.mesh) continue;
      if (slot.on) { slot.lift = reduceMotion() ? 0 : Math.max(0, slot.lift - dt * 1.3); }
      else if (slot.rising) { slot.lift = reduceMotion() ? 0.7 : slot.lift + dt * 0.9; if (slot.lift >= 0.7) slot.rising = false; }
      const lift = slot.on ? ease(clamp(slot.lift / 0.45, 0, 1)) * 0.45 : slot.lift;
      const visible = Boolean(slot.on || slot.rising);
      slot.mesh.visible = visible;
      slot.mesh.position.y = lift;
      slot.curLift = visible ? lift : 0;
      slot.mesh.material.opacity = slot.on ? 1 : clamp(1 - slot.lift / 0.7, 0, 1);
      slot.mesh.material.transparent = !slot.on;
      slot.ghost.material.uniforms.uOpacity.value += ((visible ? 0 : 0.6) - slot.ghost.material.uniforms.uOpacity.value) * k;
      slot.frame.material.opacity = slot.ghost.material.uniforms.uOpacity.value * 0.45;
      slot.shown += (slot.grams - slot.shown) * (reduceMotion() ? 1 : 1 - Math.exp(-dt * 3.2));
      if (Math.abs(slot.shown - slot.grams) < 0.05) slot.shown = slot.grams;
    }
    for (const id of BAYS) {
      const e = bays[id];
      const t = e.target;
      e.outline.material.color.lerp(e.color, k);
      e.outline.material.opacity += (t.line - e.outline.material.opacity) * k;
      e.glow.material.color.lerp(e.color, k);
      const pulse = id === "B3" && status !== "VERIFIED" ? 0.6 + 0.4 * Math.sin(clock * 3) : 1;
      e.glow.material.opacity += (t.glow * pulse - e.glow.material.opacity) * k;
      const u = e.box.material.uniforms;
      u.uOpacity.value += (t.boxOp - u.uOpacity.value) * k;
      u.uColor.value.lerp(t.boxColor, k);
    }
    if (flight.active) {
      flight.t = Math.min(1, flight.t + dt / 2.1);
      const e = ease(flight.t);
      flight.cloud.position.lerpVectors(flight.from, flight.to, e);
      flight.cloud.position.y += Math.sin(Math.PI * e) * 0.22;
      flight.cloud.material.uniforms.uMix.value = ease(clamp((flight.t - 0.15) / 0.7, 0, 1));
      flight.cloud.material.uniforms.uOpacity.value = Math.sin(Math.PI * clamp(flight.t, 0, 1)) * 0.95;
      if (flight.t >= 1) flight.active = false;
    }

    // camera follows the task unless the person is orbiting
    if (performance.now() - lastInteract > 6000) {
      camera.position.lerp(goal.pos, k * 0.6);
      controls.target.lerp(goal.look, k * 0.6);
    }
    if (!reduceMotion()) world.rotation.y = Math.sin(clock * 0.25) * 0.012;
    controls.update();

    for (const p of [dustPts, ...world.children.filter((c) => c.isPoints)]) p.material.uniforms.uTime.value = clock;
    renderer.render(scene, camera);
    updateHud();
    updateBayLabels();
    raf = requestAnimationFrame(frame);
  }

  function updateHud() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const key of ["S1", "S2"]) {
      const slot = slots[key];
      if (!slot.mesh) continue;
      tmp.copy(slot.center).setY(slot.center.y + slot.size.y / 2 + 0.035 + (slot.curLift || 0)).applyMatrix4(world.matrixWorld).project(camera);
      const el = slot.readout;
      if (w < 520) {
        // narrow stage: both readouts sit in a fixed stack so they never overlap
        el.style.transform = `translate(8px, ${8 + (key === "S1" ? 0 : el.offsetHeight + 6)}px)`;
      } else {
        const px = clamp((tmp.x * 0.5 + 0.5) * w, el.offsetWidth / 2 + 6, w - el.offsetWidth / 2 - 6);
        const py = clamp((-tmp.y * 0.5 + 0.5) * h, el.offsetHeight + 6, h - 6);
        el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
      }
      el.querySelector(".g").textContent = `${slot.shown.toFixed(1)} g`;
      el.classList.toggle("on", Boolean(lastState?.cradle[key].led));
      el.classList.toggle("has", slot.grams > 0);
    }
  }

  const tmp2 = new THREE.Vector3();
  function updateBayLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const id of BAYS) {
      const e = bays[id];
      if (!e) continue;
      tmp2.copy(e.anchor).applyMatrix4(world.matrixWorld).project(camera);
      e.label.style.transform = `translate(${((tmp2.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-tmp2.y * 0.5 + 0.5) * h).toFixed(1)}px) translate(-50%, ${e.below ? "0" : "-100%"})`;
    }
  }

  function resize() {
    const w = canvas.clientWidth || host.clientWidth || 640;
    const h = canvas.clientHeight || 420;
    renderer.setPixelRatio(dprCap);
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
    solvePose();
    const px = dprCap * (h / 2) / Math.tan((camera.fov * Math.PI) / 360) / 600;
    for (const o of [dustPts, ...world.children]) if (o.isPoints) o.material.uniforms.uPx.value = px;
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(host);

  function start() {
    if (running || failed) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting && !document.hidden ? start() : stop();
  }, { threshold: 0.05 });
  io.observe(host);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  canvas.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); stop(); host.classList.add("twin3d-failed"); });

  const done = build().catch((err) => {
    failed = err;
    host.classList.add("twin3d-failed");
    console.warn("3D twin unavailable:", err.message);
  });

  return {
    ready: done,
    update: applyState,
    resetCamera() { lastInteract = -99; setPose(poseFor(status)); },
    resize,
    get fps() { return slow; },
    debug: { scene, camera, controls, slots, bays },
  };
}
