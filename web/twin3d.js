import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const vector = (x, y, z) => new T.Vector3(x, y, z);
const box = new T.BoxGeometry();
const finish = (color, roughness = 0.65, metalness = 0) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });
const graphite = finish(0x323b42, 0.38, 0.92);
const porcelain = finish(0xd3d6cc, 0.5);
const alloy = finish(0xb1bbc0, 0.36, 0.95);
const rubber = finish(0x252d32, 0.94);
const plastic = finish(0x456473, 0.44);
const trim = finish(0x657e88, 0.36);
const carton = finish(0xb48451, 0.96);
const shelf = finish(0x7d8d93, 0.55);
const backPanel = finish(0x526269, 0.78);
const lipColors = { stale: 0xf2c14e, fresh: 0x5ccd8f, pending: 0xc9bcff, unknown: 0x697682 };
const slotX = { S1: -0.58, S2: -0.12 };
const rack = { left: 0.25, pitch: 0.279, depth: 0.43, lower: 0.088, upper: 0.422 };
const deckY = 0.39,
  platformY = deckY + 0.023;
const placements = new Set(["PLACED", "PARTIAL", "VERIFIED"]);

function mesh(parent, geometry, material, x, y, z) {
  const part = new T.Mesh(geometry, material);
  part.position.set(x, y, z);
  part.castShadow = part.receiveShadow = true;
  parent.add(part);
  return part;
}

function rounded(parent, mat, w, h, d, x, y, z, radius) {
  return mesh(parent, new RoundedBoxGeometry(w, h, d, 1, radius), mat, x, y, z);
}

// Each finish gets one instanced draw for all fixed rectangular parts in this assembly.
function batch(parent) {
  const batches = new Map();
  return {
    bar(mat, w, h, d, x, y, z) {
      if (!batches.has(mat)) batches.set(mat, []);
      batches.get(mat).push(new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    },
    finish() {
      for (const [mat, matrices] of batches) {
        const parts = new T.InstancedMesh(box, mat, matrices.length);
        matrices.forEach((m, i) => parts.setMatrixAt(i, m));
        parts.castShadow = parts.receiveShadow = true;
        parent.add(parts);
      }
    },
  };
}

function texture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function print(parent, w, h, x, y, z, map) {
  const face = mesh(parent, new T.PlaneGeometry(w, h), finish(0xffffff), x, y, z);
  face.material.map = map;
  face.castShadow = false;
  return face;
}

function idPlate(parent, id, w, h, x, y, z) {
  return print(
    parent,
    w,
    h,
    x,
    y,
    z,
    texture(160, 64, (c) => {
      c.fillStyle = "#28343b";
      c.fillRect(0, 0, 160, 64);
      c.fillStyle = "#e3e8e8";
      c.font = "bold 48px monospace";
      c.textAlign = "center";
      c.fillText(id, 80, 49);
    }),
  );
}

const paper = texture(256, 320, (c) => {
  c.fillStyle = "#c8a173";
  c.fillRect(0, 0, 256, 320);
  c.fillStyle = "#94744d";
  c.fillRect(0, 8, 256, 3);
  c.fillStyle = "#efebd9";
  c.fillRect(22, 108, 212, 142);
  c.fillStyle = "#324347";
  c.font = "bold 35px sans-serif";
  c.fillText("CEREAL", 34, 154);
  c.font = "18px monospace";
  c.fillText("DRY GOODS", 35, 182);
  for (let i = 0; i < 36; i++) c.fillRect(36 + 4 * i, 202, i % 3 === 0 ? 3 : 1, 29);
});
const shadow = texture(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(7,14,18,.62)");
  g.addColorStop(0.55, "rgba(7,14,18,.36)");
  g.addColorStop(1, "rgba(7,14,18,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
});
const shade = new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false });

function contact(parent, w, d, x, y, z) {
  const patch = mesh(parent, new T.PlaneGeometry(w, d), shade, x, y, z);
  patch.rotation.x = -Math.PI / 2;
  patch.castShadow = patch.receiveShadow = false;
  return patch;
}

function makeCase(parent, grounded = true) {
  const group = new T.Group();
  parent.add(group);
  if (grounded) contact(group, 0.237, 0.119, 0, 0.0006, 0);
  rounded(group, carton, 0.18, 0.247, 0.07, 0, 0.1235, 0, 0.003);
  print(group, 0.178, 0.245, 0, 0.1235, 0.0352, paper);
  const seam = mesh(group, box, finish(0x98754e, 0.96), 0, 0.2472, 0);
  seam.scale.set(0.176, 0.0004, 0.006);
  group.visible = false;
  return group;
}

function makeCart(world, frame, hud) {
  const { bar } = frame;
  rounded(world, porcelain, 1.27, 0.04, 0.59, -0.45, deckY - 0.02, 0, 0.012);
  for (const x of [-1.035, 0.135])
    for (const z of [-0.236, 0.236]) {
      bar(graphite, 0.034, 0.278, 0.034, x, 0.205, z);
      bar(alloy, 0.022, 0.042, 0.022, x, 0.066, z);
      const wheel = mesh(world, new T.CylinderGeometry(0.033, 0.033, 0.026, 16), rubber, x, 0.033, z);
      wheel.rotation.z = Math.PI / 2;
    }
  for (const z of [-0.236, 0.236]) {
    bar(graphite, 1.206, 0.041, 0.034, -0.45, 0.334, z);
    bar(graphite, 1.206, 0.025, 0.025, -0.45, 0.105, z);
  }
  for (const x of [-1.035, 0.135]) bar(graphite, 0.026, 0.025, 0.474, x, 0.105, 0);
  rounded(world, rubber, 0.31, 0.096, 0.22, -0.63, 0.299, 0.015, 0.009);
  for (let i = 0; i < 9; i++) bar(alloy, 0.004, 0.038, 0.002, -0.73 + i * 0.015, 0.3, 0.126);
  // Millimetre ticks on the cart fascia at ten-millimetre intervals.
  for (let i = 0; i <= 100; i++)
    bar(graphite, 0.0013, i % 10 === 0 ? 0.014 : 0.006, 0.001, -0.99 + i * 0.01, 0.377, 0.2955);
  rounded(world, graphite, 0.184, 0.012, 0.135, -0.957, 0.396, -0.035, 0.005);
  bar(alloy, 0.024, 0.115, 0.026, -0.957, 0.457, -0.057);
  const screen = rounded(world, rubber, 0.225, 0.143, 0.016, -0.957, 0.552, -0.04, 0.007);
  screen.rotation.x = -0.13;
  const glass = print(
    screen,
    0.207,
    0.123,
    0,
    0,
    0.0085,
    texture(320, 192, (c) => {
      c.fillStyle = "#202e35";
      c.fillRect(0, 0, 320, 192);
      c.fillStyle = "#d2dadd";
      c.font = "bold 29px sans-serif";
      c.fillText("WEIGH STATION", 18, 48);
      for (let i = 0; i < 2; i++) {
        c.fillStyle = "#50636d";
        c.fillRect(17, 72 + i * 51, 286, 34);
        c.fillStyle = "#e8eeec";
        c.font = "24px monospace";
        c.fillText("S" + (i + 1), 28, 98 + i * 51);
      }
    }),
  );
  glass.material.roughness = 0.18;

  const slots = {};
  for (const [id, x] of Object.entries(slotX)) {
    rounded(world, rubber, 0.426, 0.01, 0.337, x, deckY + 0.005, 0, 0.004);
    rounded(world, alloy, 0.412, 0.013, 0.323, x, deckY + 0.0165, 0, 0.005);
    idPlate(world, id, 0.071, 0.028, x, 0.369, 0.296);
    const lamp = mesh(world, new T.SphereGeometry(0.009, 12, 8), finish(0x40524a), x + 0.056, 0.369, 0.296);
    const tote = new T.Group();
    world.add(tote);
    tote.position.set(x, platformY, 0);
    const mould = batch(tote);
    mould.bar(plastic, 0.39, 0.01, 0.29, 0, 0.005, 0);
    for (const z of [-0.145, 0.145]) {
      mould.bar(plastic, 0.4, 0.113, 0.012, 0, 0.066, z);
      for (const end of [-1, 1]) mould.bar(plastic, 0.141, 0.029, 0.012, end * 0.1295, 0.137, z);
      mould.bar(trim, 0.406, 0.015, 0.019, 0, 0.159, z);
      for (const rib of [-0.169, -0.147, 0.147, 0.169]) mould.bar(trim, 0.004, 0.096, 0.014, rib, 0.072, z);
    }
    for (const side of [-1, 1]) {
      mould.bar(plastic, 0.012, 0.155, 0.282, side * 0.194, 0.081, 0);
      mould.bar(trim, 0.019, 0.015, 0.302, side * 0.195, 0.159, 0);
    }
    mould.finish();
    tote.visible = false;
    const label = print(tote, 0.061, 0.061, -0.071, 0.074, 0.152, new T.Texture());
    const finishes = [];
    tote.traverse((part) => {
      if (part.isMesh) {
        part.material = part.material.clone();
        finishes.push(part.material);
      }
    });
    const padShadow = contact(world, 0.46, 0.36, x, platformY + 0.0005, 0);
    const load = makeCase(tote);
    load.position.set(0.034, 0.01, -0.019);
    const read = document.createElement("div");
    read.className = "twin3d-read";
    read.innerHTML = "<b>" + id + '</b><strong class="g"></strong><span class="twin3d-led"></span>';
    hud.append(read);
    slots[id] = { tote, load, lamp, label, read, finishes, padShadow, on: false, transition: 1 };
  }
  return slots;
}

function makeRack(world, frame, hud) {
  const { left, pitch, depth, upper, lower } = rack;
  const width = 3 * pitch,
    mid = left + width / 2;
  for (const edge of [left, left + width])
    for (const z of [-depth / 2, depth / 2]) {
      frame.bar(graphite, 0.022, 0.75, 0.022, edge, 0.375, z);
      frame.bar(rubber, 0.034, 0.011, 0.034, edge, 0.0055, z);
    }
  frame.bar(backPanel, width, 0.68, 0.015, mid, 0.402, -depth / 2);
  frame.bar(graphite, width, 0.022, 0.032, mid, 0.738, -depth / 2);
  for (const x of [left, left + width]) frame.bar(graphite, 0.022, 0.021, depth, x, 0.738, 0);
  for (let i = 1; i < 3; i++) {
    const x = left + pitch * i;
    frame.bar(alloy, 0.014, 0.65, 0.045, x, 0.399, -depth / 2 + 0.026);
    for (const y of [upper, lower]) frame.bar(shelf, 0.012, 0.052, depth, x, y + 0.026, 0);
  }
  for (let i = 0; i < 3; i++) {
    for (const offset of [-0.095, 0.095])
      for (let j = 0; j < 12; j++)
        frame.bar(
          graphite,
          0.007,
          0.017,
          0.002,
          left + pitch * (i + 0.5) + offset,
          0.14 + j * 0.048,
          -depth / 2 + 0.009,
        );
  }
  const bays = {};
  for (const [row, y] of [
    ["A", upper],
    ["B", lower],
  ]) {
    frame.bar(shelf, width, 0.015, depth, mid, y - 0.0075, 0);
    for (let i = 0; i < 3; i++) {
      const id = row + (i + 1),
        x = left + pitch * (i + 0.5);
      const strip = rounded(
        world,
        finish(lipColors.unknown),
        pitch - 0.012,
        0.043,
        0.015,
        x,
        y - 0.009,
        depth / 2,
        0.003,
      );
      idPlate(world, id, 0.081, 0.034, x, y - 0.009, depth / 2 + 0.008);
      const item = makeCase(world);
      item.position.set(x + 0.045, y, 0.09);
      const rear = makeCase(world);
      rear.position.set(x - 0.045, y, -0.09);
      const label = document.createElement("div");
      label.className = "twin3d-bay";
      label.dataset.id = id;
      label.innerHTML = "<b>" + id + "</b><span></span>";
      hud.append(label);
      bays[id] = { strip, item, rear, label, occupied: false };
    }
  }
  return bays;
}

function illuminate(scene, renderer) {
  const room = new RoomEnvironment(),
    gen = new T.PMREMGenerator(renderer);
  const env = gen.fromScene(room, 0.04);
  scene.environment = env.texture;
  room.dispose();
  gen.dispose();
  return env;
}
function studio(scene) {
  scene.environmentIntensity = 0.85;
  scene.background = new T.Color(0x606c72);
  scene.fog = new T.FogExp2(0x606c72, 0.22);
  const key = new T.DirectionalLight(0xfff4e6, 1.0);
  key.position.set(-1.7, 3.6, 2.3);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -1.55, right: 1.55, top: 1.22, bottom: -1.22, near: 0.1, far: 7 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.0009;
  scene.add(key);
  const floor = mesh(scene, new T.PlaneGeometry(100, 100), finish(0x495860, 0.94), 0, -0.001, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const tile = texture(256, 256, (c) => {
    c.fillStyle = "#bcc1c3";
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#a6afb4";
    c.fillRect(0, 0, 2, 256);
    c.fillRect(0, 0, 256, 2);
  });
  tile.wrapS = tile.wrapT = T.RepeatWrapping;
  tile.repeat.set(125, 125);
  floor.material.map = tile;
  const ruler = print(
    scene,
    0.55,
    0.07,
    -0.43,
    0.001,
    0.41,
    texture(512, 64, (c) => {
      c.fillStyle = "#a9b3b8";
      c.fillRect(6, 8, 500, 2);
      for (let i = 0; i <= 10; i++) c.fillRect(6 + i * 50, 8, 2, i % 5 === 0 ? 18 : 9);
      c.font = "bold 24px monospace";
      c.fillText("500 mm", 213, 48);
    }),
  );
  ruler.rotation.x = -Math.PI / 2;
  ruler.material.transparent = true;
  ruler.material.depthWrite = false;
  for (const [x, w, d] of [
    [-0.45, 1.73, 0.89],
    [0.67, 1.23, 0.79],
  ]) {
    contact(scene, w, d, x, 0.0002, 0);
  }
  return key;
}

export function createTwin(host) {
  const canvas = host.querySelector("canvas"),
    hud = host.querySelector(".twin3d-hud");
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  let shadowDirty = true;
  const scene = new T.Scene(),
    key = studio(scene);
  let env = illuminate(scene, renderer);
  const world = new T.Group();
  scene.add(world);
  const frame = batch(world);
  const slots = makeCart(world, frame, hud),
    bays = makeRack(world, frame, hud);
  frame.finish();
  const qr = {};
  const invalidate = () => {
    dirty = true;
  };
  for (const id of ["T01", "T02"]) {
    qr[id] = new T.TextureLoader().load("/cad/web/tote-" + id + ".png", invalidate);
    qr[id].colorSpace = T.SRGBColorSpace;
  }
  const camera = new T.PerspectiveCamera(32, 1, 0.03, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.enableDamping = true;
  controls.minPolarAngle = 0.48;
  controls.maxPolarAngle = 1.33;
  controls.minAzimuthAngle = -0.64;
  controls.maxAzimuthAngle = 0.72;
  controls.minDistance = 0.96;
  controls.maxDistance = 6;
  controls.touches.ONE = null;
  controls.touches.TWO = T.TOUCH.DOLLY_ROTATE;
  canvas.style.touchAction = "pan-y";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const metrics = { triangles: 0, drawCalls: 0, cpuMs: 0, intervalMs: 0, frames: 0, shadowMap: 1024 };
  const flight = { active: false, t: 1, item: makeCase(world, false), from: vector(), to: vector(), bay: null };
  const goal = vector(),
    eye = vector(),
    direction = vector();
  let dirty = true,
    visible = false,
    lost = false,
    raf = 0,
    last = 0,
    hold = 0,
    dragging = false;
  let status = "",
    source = null,
    target = "B3",
    first = true,
    slow = 0,
    fast = 0,
    tier = 0;
  controls.addEventListener("change", invalidate);
  controls.addEventListener("start", () => {
    dragging = true;
  });
  controls.addEventListener("end", () => {
    dragging = false;
    hold = performance.now() + 6000;
  });
  function pose(snap = false) {
    const narrow = canvas.clientWidth < 520;
    let center = narrow ? 0.39 : 0,
      span = narrow ? 1.85 : 2.9,
      y = 0.37;
    if (status === "LOADED") {
      center = -0.48;
      span = narrow ? 1.2 : 1.7;
      y = 0.4;
    }
    if (status === "AT_BAY" || placements.has(status)) {
      center = 0.66;
      span = narrow ? 1.22 : 1.52;
      y = 0.38;
    }
    if (flight.active) {
      center = narrow ? flight.item.position.x : 0.15;
      y = narrow ? flight.item.position.y + 0.05 : 0.43;
      span = narrow ? 1.23 : 2.4;
    }
    goal.set(center, y, 0);
    direction.set(narrow ? 0.35 : 0.28, narrow ? 0.48 : 0.46, 1).normalize();
    const half = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(span / camera.aspect, status === "LOADED" ? 1.04 : 1.24) / (2 * half);
    eye.copy(goal).addScaledVector(direction, distance);
    if (snap) {
      controls.target.copy(goal);
      camera.position.copy(eye);
      controls.update();
      dirty = true;
    }
  }

  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, w < 760 ? 1.5 : 2, tier ? 1 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pose(true);
    shadowDirty = dirty = true;
  }
  function update(state) {
    const task = state.restockTask,
      prev = status;
    status = task.status;
    target = task.targetBay;
    for (const [id, slot] of Object.entries(slots)) {
      const cell = state.cradle[id],
        on = Boolean(cell.occupancy);
      if (on && cell.occupancy === task.toteId) source = id;
      if (on !== slot.on) {
        slot.transition = motion.matches ? 1 : 0;
        slot.on = on;
      }
      slot.label.visible = Boolean(qr[cell.occupancy]) || (!on && slot.tote.visible);
      if (on && qr[cell.occupancy]) slot.label.material.map = qr[cell.occupancy];
      slot.load.visible = on && cell.occupancy === task.toteId && ["LOADED", "AT_BAY"].includes(status);
      const grams = cell.grams + " g",
        led = cell.led ? "LED on" : "LED off";
      if (slot.read.children[1].textContent !== grams) slot.read.children[1].textContent = grams;
      if (slot.read.lastChild.textContent !== led) slot.read.lastChild.textContent = led;
      slot.read.classList.toggle("on", Boolean(cell.led));
      slot.lamp.material.emissive.setHex(cell.led ? 0x5ccd8f : 0);
    }
    if (!placements.has(status) || status === "VERIFIED") {
      flight.active = false;
      flight.item.visible = false;
    }
    if (prev === "AT_BAY" && status === "PLACED" && source && bays[target] && !motion.matches) {
      flight.active = flight.item.visible = true;
      flight.t = 0;
      flight.bay = target;
      flight.from.set(slotX[source] + 0.034, platformY + 0.01, -0.019);
      flight.to.copy(bays[target].item.position);
      flight.item.position.copy(flight.from);
    }
    if (status === "OPEN") source = null;
    for (const bay of state.bays) {
      const entry = bays[bay.bayId];
      if (!entry) continue;
      const placed = bay.bayId === target && status === "PLACED";
      const kind = placed
        ? "pending"
        : bay.stale
          ? "stale"
          : bay.trusted
            ? "fresh"
            : bay.pendingTask
              ? "pending"
              : "unknown";
      const qty = bay.lastQty === 0 ? "empty" : bay.lastQty > 0 ? String(bay.lastQty) + " seen" : "";
      const note =
        kind === "unknown" ? "No sighting" : kind[0].toUpperCase() + kind.slice(1) + (placed ? "" : qty ? " · " + qty : "");
      entry.label.dataset.kind = kind;
      if (entry.label.lastChild.textContent !== note) entry.label.lastChild.textContent = note;
      entry.strip.material.color.setHex(lipColors[kind]);
      entry.occupied = placed || bay.lastQty > 0;
      entry.rear.visible = bay.lastQty > 1;
      entry.item.visible = entry.occupied && !(flight.active && flight.bay === bay.bayId);
    }
    pose(first || motion.matches);
    first = false;
    shadowDirty = dirty = true;
  }

  function animate(dt) {
    for (const slot of Object.values(slots)) {
      if (slot.transition < 1) {
        slot.transition = motion.matches ? 1 : Math.min(1, slot.transition + dt / 0.42);
        shadowDirty = true;
      }
      const t = slot.transition;
      slot.tote.visible = slot.on || t < 1;
      slot.tote.position.y = platformY + (slot.on ? (1 - t) ** 2 * 0.115 : t * 0.15);
      slot.padShadow.visible = slot.on;
      if (slot.tote.visible) {
        const opacity = slot.on ? 1 : 1 - t * t;
        for (const mat of slot.finishes) {
          mat.transparent = opacity < 1;
          mat.opacity = opacity;
        }
      }
    }
    if (!flight.active) return;
    flight.t = motion.matches ? 1 : Math.min(1, flight.t + dt / 2.4);
    const t = flight.t,
      slide = T.MathUtils.smoothstep(t, 0.08, 0.78);
    flight.item.position.lerpVectors(flight.from, flight.to, slide);
    flight.item.position.z += 0.39 * Math.sin(Math.PI * T.MathUtils.smoothstep(t, 0, 1));
    flight.item.position.y += 0.28 * Math.sin(Math.PI * T.MathUtils.smoothstep(t, 0, 0.86));
    flight.item.rotation.z = -0.065 * Math.sin(2 * Math.PI * t);
    if (t === 1) {
      flight.active = flight.item.visible = false;
      bays[flight.bay].item.visible = bays[flight.bay].occupied;
    }
    shadowDirty = true;
    pose();
  }

  function render(now) {
    raf = 0;
    const start = performance.now();
    const interval = now - last;
    const dt = Math.min(interval / 1000, 0.15);
    last = now;
    animate(interval / 1000);
    let moving = false;
    if (!dragging && now >= hold) {
      moving = camera.position.distanceToSquared(eye) + controls.target.distanceToSquared(goal) > 1e-8;
      if (moving) {
        const k = motion.matches ? 1 : 1 - Math.exp(-dt * (flight.active ? 10 : 5));
        camera.position.lerp(eye, k);
        controls.target.lerp(goal, k);
      }
    }
    controls.enableDamping = !motion.matches;
    const orbited = controls.update();
    if (dirty || shadowDirty || moving || orbited) {
      renderer.shadowMap.needsUpdate = shadowDirty;
      renderer.render(scene, camera);
      metrics.triangles = renderer.info.render.triangles;
      metrics.drawCalls = renderer.info.render.calls;
      metrics.cpuMs = performance.now() - start;
      metrics.intervalMs = interval;
      metrics.frames++;
      slow = dt > 0.03 ? slow + 1 : 0;
      fast = dt < 0.021 ? fast + 1 : 0;
      if ((slow >= 40 && tier < 2) || (fast >= 110 && tier > 0)) {
        tier += slow >= 40 ? 1 : -1;
        key.castShadow = tier < 2;
        fast = slow = 0;
        resize();
      } else shadowDirty = dirty = false;
    }
    raf = requestAnimationFrame(safeRender);
  }
  function safeRender(now) {
    try {
      render(now);
    } catch (error) {
      lost = true;
      host.classList.add("twin3d-failed");
      console.warn("Twin rendering stopped", error);
    }
  }
  function run() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (visible && !lost && !document.hidden) {
      last = performance.now();
      dirty = true;
      raf = requestAnimationFrame(safeRender);
    }
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  }).observe(host);
  document.addEventListener("visibilitychange", run);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    run();
    host.classList.add("twin3d-failed");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    env.dispose();
    env = illuminate(scene, renderer);
    host.classList.remove("twin3d-failed");
    lost = false;
    resize();
    run();
  });
  motion.addEventListener("change", () => {
    if (motion.matches) {
      pose(true);
      dirty = true;
    }
  });
  resize();
  return {
    ready: Promise.resolve(),
    update,
    resize,
    resetCamera() {
      hold = 0;
      pose(true);
    },
    debug: { scene, camera, controls, slots, bays, metrics, renderer, flight },
  };
}
