import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { AISLES, BAYS, BLOCKER, DOCK, toWorld } from "./map.js";
import { matrixFor } from "./vision.js";

const mint = 0x9df4ce;
const unit = new T.BoxGeometry(1, 1, 1);
const mat = (color, roughness = .74, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
const finish = {
  tile: mat(0xb8bdb2), wall: mat(0x626f69), back: mat(0x7a8d84), edge: mat(0x384b47, .51, .37),
  rail: mat(0xb6beb4, .55, .37), shelf: mat(0x9aa59b, .67, .23), label: mat(0xf4eee0),
  dark: mat(0x22312e, .59), carton: mat(0xa88859), tape: mat(0xc4b37e),
  wheel: mat(0x252d2d), hazard: mat(0xcc9a43), dock: mat(0x426f60),
};
function mesh(parent, geo, material, x, y, z) {
  const object = new T.Mesh(geo, material);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}
function solid(parent, material, w, h, d, x, y, z) {
  const object = mesh(parent, unit, material, x, y, z);
  object.scale.set(w, h, d);
  object.receiveShadow = true;
  return object;
}
function batch(parent) {
  const data = new Map();
  return {
    box(material, w, h, d, x, y, z) {
      if (!data.has(material)) data.set(material, []);
      data.get(material).push(new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    },
    commit() {
      for (const [material, matrices] of data) {
        const set = new T.InstancedMesh(unit, material, matrices.length);
        matrices.forEach((matrix, index) => set.setMatrixAt(index, matrix));
        set.receiveShadow = true;
        set.castShadow = material === finish.edge || material === finish.shelf;
        parent.add(set);
      }
      data.clear();
    },
  };
}
function makeTexture(w, h, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d"));
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function sign(parent, w, h, x, y, z, title, subtitle = "", colors = ["#243832", "#e4f0e9"]) {
  const map = makeTexture(512, 160, ctx => {
    ctx.fillStyle = colors[0];
    ctx.fillRect(0, 0, 512, 160);
    ctx.fillStyle = colors[1];
    ctx.font = `800 ${subtitle ? 64 : 78}px Arial`;
    ctx.fillText(title, 32, subtitle ? 75 : 109, 446);
    if (subtitle) {
      ctx.font = "25px monospace";
      ctx.fillText(subtitle, 35, 126, 440);
    }
  });
  return mesh(parent, new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map, roughness: .85, side: T.DoubleSide }), x, y, z);
}
function qrSticker(parent, payload, s, x, y, z) {
  const qr = matrixFor(payload);
  const size = qr.getModuleCount() + 8;
  const map = makeTexture(size * 5, size * 5, ctx => {
    ctx.fillStyle = "#faf8f1";
    ctx.fillRect(0, 0, size * 5, size * 5);
    ctx.fillStyle = "#14201d";
    for (let row = 4; row < size - 4; row++) for (let col = 4; col < size - 4; col++) {
      if (qr.isDark(row - 4, col - 4)) ctx.fillRect(col * 5, row * 5, 5, 5);
    }
  });
  map.magFilter = T.NearestFilter;
  return mesh(parent, new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ map }), x, y, z);
}
function floor(scene) {
  const map = makeTexture(512, 512, ctx => {
    ctx.fillStyle = "#aab1a8";
    ctx.fillRect(0, 0, 512, 512);
    let rand = 303;
    for (let i = 0; i < 11000; i++) {
      rand = (rand * 1664525 + 1013904223) >>> 0;
      const x = rand % 512;
      rand = (rand * 1664525 + 1013904223) >>> 0;
      const y = (rand >>> 10) % 512;
      ctx.fillStyle = i % 3 === 0 ? "rgba(43,62,52,.09)" : "rgba(249,248,233,.1)";
      ctx.fillRect(x, y, i % 7 ? 1 : 3, i % 3 + 1);
    }
    ctx.strokeStyle = "#8b968d";
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 512, 512);
  });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(19, 14);
  const plane = mesh(scene, new T.PlaneGeometry(19, 14), new T.MeshStandardMaterial({ map, roughness: .76 }), 0, -.016, 0);
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
}
const assortment = [
  ["FIELDS", "TOASTED OATS", "#d5ae5c", "#5d4f33"],
  ["HARBOR", "OAT CEREAL", "#48796c", "#d7e2bd"],
  ["PARK", "WHOLE GRAIN", "#aa6b54", "#f4e4c7"],
  ["GROVE", "CRUNCH", "#8b7b9e", "#ede2d0"],
  ["MORNING", "FLAKES", "#497290", "#e6eddb"],
  ["MILL", "RICE CRISPS", "#cbc2a5", "#486454"],
];
function packaging(title, type, color, ink) {
  const map = makeTexture(128, 192, ctx => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = "rgba(22,35,20,.15)";
    ctx.fillRect(0, 0, 128, 12);
    ctx.fillRect(0, 179, 128, 13);
    ctx.fillStyle = ink;
    ctx.font = "900 21px Arial";
    ctx.fillText(title, 10, 44, 108);
    ctx.font = "bold 10px monospace";
    ctx.fillText(type, 10, 60, 106);
    ctx.beginPath();
    ctx.ellipse(64, 112, 43, 25, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 3 ? "#d8b667" : "#f1cf7a";
      ctx.beginPath();
      ctx.ellipse(36 + (i * 21) % 58, 99 + (i * 13) % 25, 6, 4, i, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = ink;
    ctx.fillRect(10, 153, 73, 2);
    ctx.fillRect(10, 161, 39, 2);
    ctx.fillRect(96, 151, 18, 15);
  });
  const side = mat(color);
  const print = new T.MeshStandardMaterial({ map, roughness: .71 });
  return [side, side, side, side, print, side];
}
function racks(scene, fill) {
  const rackBatches = batch(scene);
  const productBatches = batch(scene);
  const products = assortment.map(item => packaging(...item));
  for (const [aisle, { row, first, last }] of AISLES.entries()) {
    for (let col = first; col <= last; col++) {
      const [x, z] = toWorld([col, row]);
      rackBatches.box(finish.back, 1.002, 1.62, .06, x, .86, z - .34);
      rackBatches.box(finish.edge, .034, 1.82, .061, x - .49, .91, z + .34);
      rackBatches.box(finish.edge, .034, 1.82, .061, x - .49, .91, z - .34);
      if (col === last) {
        rackBatches.box(finish.edge, .036, 1.75, .72, x + .49, .94, z);
      }
      for (let level = 0; level < 4; level++) {
        const y = .13 + level * .455;
        rackBatches.box(finish.shelf, 1, .046, .71, x, y, z);
        rackBatches.box(finish.rail, 1.005, .047, .062, x, y, z + .36);
        for (let k = 0; k < 3; k++) {
          rackBatches.box(finish.label, .073, .027, .003, x - .3 + k * .295, y, z + .392);
          if ((row === 2 && [BAYS.A2[0], BAYS.B3[0]].includes(col) && level === 1) ||
                (col + level * 7 + k * 11 + row) % 13 === 0) continue;
          const group = products[(aisle * 7 + col + level + Math.floor(k / 2)) % products.length];
          const tall = .235 + ((k + col + level) % 4) * .023;
          productBatches.box(group, .211, tall, .22, x - .294 + k * .293, y + .025 + tall / 2, z + .145);
        }
      }
      rackBatches.box(finish.edge, 1.004, .132, .73, x, 1.77, z);
    }
  }
  rackBatches.commit();
  productBatches.commit();
  const [bx, bz] = toWorld([BAYS.B3[0], 2]);
  const [ax, az] = toWorld([BAYS.A2[0], 2]);
  sign(scene, .91, .265, bx, 1.78, bz + .386, "B3", "CURRENT BAY", ["#283f36", "#c9f4dc"]);
  sign(scene, .91, .265, ax, 1.78, az + .386, "A2", "FORMER BAY", ["#604e31", "#f0d6a0"]);
  qrSticker(scene, "ST:BAY:A2", .17, ax + .32, .68, az + .397);
  const sticker = qrSticker(scene, "ST:BAY:B3", .17, bx + .32, .68, bz + .397);
  const misplaced = qrSticker(scene, "ST:BAY:A2", .17, bx + .32, .68, bz + .398);
  const cover = solid(scene, finish.carton, .19, .188, .032, bx + .32, .68, bz + .416);
  sign(scene, .6, .095, bx - .12, .57, bz + .395, "CEREAL");
  sign(scene, 1.3, .35, .2, 1.85, .42, "AISLE 06", "PANTRY / GRAINS");
  sign(scene, 1.3, .35, .9, 1.85, 3.42, "AISLE 08", "DRY GOODS");
  const target = packaging("CEREAL", "DEMO CEREAL", "#e6b45d", "#27483b");
  for (let i = 0; i < 2; i++) {
    const caseGroup = new T.Group();
    caseGroup.position.set(bx - .21 + i * .29, .766, bz + .18);
    scene.add(caseGroup);
    solid(caseGroup, target, .222, .309, .20, 0, 0, 0);
    qrSticker(caseGroup, "ST:SKU:DEMO-CEREAL", .08, .059, -.088, .101);
    fill.push(caseGroup);
  }
  return { sticker, misplaced, cover };
}

function fixtures(scene) {
  const staticParts = batch(scene);
  staticParts.box(finish.wall, 19, 3.65, .2, 0, 1.82, -5.6);
  staticParts.box(finish.wall, .2, 3.65, 11.2, -8.25, 1.82, -.18);
  staticParts.box(finish.edge, 19, .11, .24, 0, .05, -5.47);
  staticParts.box(finish.edge, .24, .11, 11.2, -8.11, .05, -.18);
  staticParts.box(finish.rail, 18.5, .055, .05, 0, 3.20, -5.44);
  for (const x of [-7.6, -3.75, .1, 3.95, 7.8]) staticParts.box(finish.edge, .13, 3.55, .24, x, 1.775, -5.45);
  const light = new T.MeshBasicMaterial({ color: 0xfefff3 });
  for (const x of [-4.8, .15, 5.1]) {
    staticParts.box(finish.edge, 2.52, .14, .24, x, 3.78, -4.6);
    staticParts.box(light, 2.44, .026, .17, x, 3.70, -4.6);
  }
  for (const z of [1.65, 2.9, 4.6]) {
    staticParts.box(finish.hazard, .028, .004, 1.1, -6.55, .003, z);
    staticParts.box(finish.hazard, .028, .004, 1.1, -4.16, .003, z);
  }
  for (const x of [-6.5, -4.2]) staticParts.box(finish.hazard, .13, .006, 3.8, x, .003, 3.25);
  const [dx, dz] = toWorld(DOCK);
  staticParts.box(finish.edge, 2.76, .26, .5, dx, .13, dz + 1.48);
  staticParts.box(finish.rail, 2.6, .08, .44, dx, .30, dz + 1.48);
  for (const [x, z, levels] of [[-6.9, 4.1, 2], [-7.28, 3.59, 3], [-6.62, 3.5, 1], [-7, -3.9, 2], [-6.3, -4.3, 2], [6.6, -4.65, 3]]) {
    staticParts.box(finish.edge, .57, .105, .53, x, .06, z);
    for (let i = 0; i < levels; i++) {
      staticParts.box(finish.carton, .489, .272, .412, x, .24 + i * .29, z);
      staticParts.box(finish.tape, .06, .006, .416, x, .38 + i * .29, z);
      staticParts.box(finish.label, .124, .068, .005, x + .097, .22 + i * .29, z + .207);
    }
  }
  staticParts.commit();
  const back = sign(scene, 2.92, .87, -4.4, 2.52, -5.42, "STOCKTRACE", "AUTONOMY TEST FLOOR", ["#324a41", "#e2ecdb"]);
  back.receiveShadow = false;
  const dock = sign(scene, 1.52, .42, dx, .049, dz + .69, "STAGING", "", ["#374f45", "#b9d8c4"]);
  dock.rotation.x = -Math.PI / 2;
}

function setupLights(scene) {
  scene.add(new T.HemisphereLight(0xf5fcf7, 0x767a62, 2.05));
  const sun = new T.DirectionalLight(0xfff5e4, 2.2);
  sun.position.set(-4, 12, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 9, bottom: -9, near: 1, far: 30 });
  sun.shadow.normalBias = .025;
  sun.shadow.bias = -.0003;
  scene.add(sun);
  const bounce = new T.DirectionalLight(0xcdffe8, .65);
  bounce.position.set(8, 4, -8);
  scene.add(bounce);
}

function cartDetails(cart) {
  // These camera fittings, labels and movement are conceptual additions to the CAD mesh.
  solid(cart, finish.dark, .12, .034, .097, -.035, .047, -.007);
  solid(cart, finish.rail, .025, .036, .025, -.034, .068, -.007);
  const lens = mesh(cart, new T.CylinderGeometry(.010, .010, .014, 24), mat(0x1b2925, .13, .38), -.035, .071, .007);
  lens.rotation.x = Math.PI / 2;
  const brand = sign(cart, .072, .021, .034, .035, .074, "S T / 0 1", "", ["#31463f", "#e4f4e5"]);
  brand.rotation.y = 0;
}

const CAD_GROUPS = [
  ["Totes and ballast covers", /^tote_|^cover_/, .187],
  ["Weigh platforms and spacers", /^platform_|^spacer_/, .123],
  ["TAL220B load cells and LEDs", /^bar_|^led_/, .083],
  ["Deck and push handle", /^deck$|^handle$/, .054],
  ["Pi 5, Active Cooler, ESP32, 2 × HX711", /^pi_|^cooler_|^fan$|^esp32_|^hx711_|^jack/, .027],
  ["Chassis and wheels", /^tub$|^wheel_/, 0],
];

export async function createScene(canvas) {
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new T.Scene();
  scene.background = new T.Color(0x45574f);
  scene.fog = new T.FogExp2(0x62746a, .033);
  setupLights(scene);
  floor(scene);
  fixtures(scene);
  const stock = [];
  const bayLabel = racks(scene, stock);
  const [ox, oz] = toWorld(BLOCKER);
  const obstacle = new T.Group();
  obstacle.position.set(ox, 0, oz);
  scene.add(obstacle);
  for (let i = 0; i < 2; i++) solid(obstacle, finish.carton, .66, .31, .55, 0, .22 + i * .33, 0);
  solid(obstacle, finish.edge, .75, .074, .64, 0, .043, 0);
  sign(obstacle, .48, .12, 0, .26, .278, "PALLET", "", ["#8d6740", "#f4e4bc"]);
  const navMaterial = new T.MeshBasicMaterial({ color: 0x329274, transparent: true, opacity: .9, depthWrite: false });
  const breadcrumb = new T.InstancedMesh(new T.CircleGeometry(.061, 12).rotateX(-Math.PI / 2), navMaterial, 160);
  breadcrumb.frustumCulled = false;
  scene.add(breadcrumb);
  const marker = mesh(scene, new T.RingGeometry(.40, .423, 48).rotateX(-Math.PI/2), navMaterial, 0, .018, 0);
  const cartRing = mesh(scene, new T.RingGeometry(.48, .495, 48).rotateX(-Math.PI/2), navMaterial, 0, .019, 0);
  const cart = new T.Group();
  cart.scale.setScalar(4);
  scene.add(cart);
  const shadow = makeTexture(96, 96, ctx => {
    const g = ctx.createRadialGradient(48, 48, 1, 48, 48, 47);
    g.addColorStop(0, "rgba(19,30,25,.58)");
    g.addColorStop(1, "rgba(19,30,25,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
  });
  const patch = mesh(cart, new T.PlaneGeometry(.31, .28).rotateX(-Math.PI/2), new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }), 0, .002, 0);
  patch.renderOrder = 1;
  const cad = new T.Scene();
  cad.background = new T.Color(0x1d2927);
  setupLights(cad);
  const bench = mesh(cad, new T.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), mat(0x34403e), 0, -.008, 0);
  bench.receiveShadow = true;
  let asset;
  try {
    asset = await new GLTFLoader().loadAsync("/cad/web/mini_cart.glb");
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  const inStore = asset.scene;
  const detail = inStore.clone(true);
  cad.add(detail);
  cart.add(inStore);
  cartDetails(cart);
  const wheelPivots = [];
  inStore.traverse(node => {
    if (!node.isMesh) return;
    node.receiveShadow = true;
    if (/^wheel_/.test(node.name)) wheelPivots.push(node);
  });
  // glTF stores each wheel at its CAD coordinates. Center the geometry around the
  // axle in the store instance so rolling leaves its mounting point stationary.
  for (const wheel of wheelPivots) {
    wheel.geometry = wheel.geometry.clone();
    wheel.geometry.computeBoundingBox();
    const center = wheel.geometry.boundingBox.getCenter(new T.Vector3());
    wheel.geometry.translate(-center.x, -center.y, -center.z);
    wheel.position.add(center);
  }
  const explodedParts = [];
  detail.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = node.receiveShadow = true;
    const group = CAD_GROUPS.findIndex(([, pattern]) => pattern.test(node.name));
    explodedParts.push({ node, from: node.position.y, group });
  });
  const cartLed = inStore.getObjectByName("led_S1");
  if (cartLed) {
    cartLed.material = cartLed.material.clone();
    cartLed.material.emissive = new T.Color(mint);
  }
  const tote = inStore.getObjectByName("tote_T01");
  const cover = inStore.getObjectByName("cover_T01");
  const tote2 = inStore.getObjectByName("tote_T02");
  const cover2 = inStore.getObjectByName("cover_T02");
  const load = new T.Group();
  inStore.add(load);
  for (const part of [tote, cover]) if (part) load.add(part);
  const carton = packaging("CEREAL", "DEMO CEREAL", "#e6b45d", "#27483b");
  const cargo = [-.069, -.041].map(x => {
    const item = new T.Group();
    load.add(item);
    solid(item, carton, .023, .041, .037, x, .121, .016);
    qrSticker(item, "ST:SKU:DEMO-CEREAL", .009, x, .112, .035);
    return item;
  });
  qrSticker(load, "ST:TOTE:T01", .026, -.048, .099, .057);
  const staged = new T.Group();
  const [dx, dz] = toWorld(DOCK);
  staged.position.set(dx - 1.06, .28, dz + .23);
  staged.scale.setScalar(4);
  staged.rotation.y = .14;
  for (const part of [tote2, cover2]) if (part) {
    staged.add(part);
    part.position.y = -.066;
  }
  scene.add(staged);
  const camera = new T.PerspectiveCamera(41, 1, .025, 70);
  const control = new OrbitControls(camera, canvas);
  control.enableDamping = true;
  control.minDistance = .19;
  control.maxDistance = 26;
  control.maxPolarAngle = Math.PI / 2.02;
  let view = "store";
  let exploded = true;
  let focused = -1;
  let lastTrail = null;
  let lastRoute = null;
  let lastFrame = null;
  let tracked = false;
  const matrix = new T.Matrix4();
  const desired = new T.Vector3();
  const target = new T.Vector3();
  const direction = new T.Vector3();

  function setView(next) {
    view = next;
    tracked = false;
    control.enabled = next === "store" || next === "cad";
    if (next === "cad") {
      camera.position.set(.385, .315, .42);
      control.target.set(0, .14, 0);
    } else if (next === "store") {
      camera.position.set(8.5, 12, 13.8);
      control.target.set(.05, .24, -.50);
    }
    control.update();
    renderer.shadowMap.needsUpdate = true;
  }
  setView("store");

  let width = 0;
  let height = 0;
  function draw(state, fraction, dt) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    }
    if (view === "cad") {
      for (const { node, from, group } of explodedParts) {
        const offset = exploded ? CAD_GROUPS[group]?.[2] ?? 0 : 0;
        node.position.y = T.MathUtils.lerp(node.position.y, from + offset, Math.min(dt * 8, 1));
        node.visible = focused < 0 || focused === group;
      }
      control.update();
      renderer.shadowMap.needsUpdate = true;
      renderer.render(cad, camera);
      return;
    }
    const [x, z] = toWorld(state.from);
    const [tx, tz] = toWorld(state.to);
    cart.position.set(T.MathUtils.lerp(x, tx, fraction), 0, T.MathUtils.lerp(z, tz, fraction));
    cartRing.position.set(cart.position.x, .019, cart.position.z);
    cartRing.visible = view === "store";
    cart.rotation.y += Math.atan2(Math.sin(state.heading - cart.rotation.y), Math.cos(state.heading - cart.rotation.y)) * Math.min(dt * 10, 1);
    const roll = (state.travelled + (x !== tx || z !== tz ? fraction : 0)) * 8.6;
    for (const wheel of wheelPivots) wheel.rotation.z = roll;
    if (cartLed) cartLed.material.emissiveIntensity = state.engine.cartLeds.S1 ? 1.7 : .04;
    const loading = state.phase === "Weigh loaded tote" ? T.MathUtils.smoothstep(fraction, 0, 1) : 0;
    const handoff = state.phase === "Simulate shelf handoff" ? T.MathUtils.smoothstep(fraction, 0, 1) : 0;
    const lifting = state.phase === "Simulate tote lift" ? T.MathUtils.smoothstep(fraction, 0, 1) : 0;
    load.visible = state.tote !== "on shelf";
    if (state.tote === "staged") {
      load.position.set(.21 * (1 - loading), -.055 * (1 - loading), -.04 * (1 - loading));
    } else {
      load.position.set(0, .07 * lifting + .07 * (state.tote === "lifted" ? 1 - handoff * .62 : 0), .15 * handoff);
    }
    stock.forEach((item, i) => { item.visible = state.stock > i; });
    cargo.forEach((item, i) => { item.visible = state.cargoQty > i; });
    obstacle.visible = Boolean(state.obstacle);
    bayLabel.misplaced.visible = state.scenario === "wrong";
    bayLabel.cover.visible = state.scenario === "occluded" && state.stock > 0;
    bayLabel.sticker.visible = !bayLabel.cover.visible && !bayLabel.misplaced.visible;
    if (state.trail !== lastTrail || state.route !== lastRoute || state.frame !== lastFrame) {
      lastTrail = state.trail;
      lastRoute = state.route;
      lastFrame = state.frame;
      let i = 0;
      const points = [state.to, ...state.route];
      for (const [j, point] of points.entries()) {
        if (!points[j + 1]) break;
        const [a, b] = toWorld(point);
        const [c, d] = toWorld(points[j + 1]);
        for (const f of [0, .25, .5, .75]) breadcrumb.setMatrixAt(i++, matrix.makeTranslation(a + (c-a)*f, .012, b + (d-b)*f));
      }
      breadcrumb.count = i;
      breadcrumb.instanceMatrix.needsUpdate = true;
    }
    const [gx, gz] = toWorld(BAYS.B3);
    marker.position.set(gx, .015, gz);
    marker.visible = !state.done;
    if (view === "cart" || view === "camera") {
      direction.set(Math.sin(cart.rotation.y), 0, Math.cos(cart.rotation.y));
      if (view === "cart") {
        desired.copy(cart.position).addScaledVector(direction, -2.35);
        desired.y = 1.84;
        target.copy(cart.position).addScaledVector(direction, 1.1);
        target.y = .49;
      } else {
        desired.copy(cart.position).addScaledVector(direction, .29);
        desired.y = .47;
        target.copy(cart.position).addScaledVector(direction, 3.5);
        target.y = .61;
      }
      camera.position.lerp(desired, tracked ? Math.min(1, dt * 7) : 1);
      camera.lookAt(target);
      tracked = true;
    } else control.update();
    renderer.render(scene, camera);
  }
  return {
    setView, draw,
    setExploded(value) { exploded = value; },
    setFocus(value) { focused = value; },
    groups: CAD_GROUPS.map(([label]) => label),
  };
}
