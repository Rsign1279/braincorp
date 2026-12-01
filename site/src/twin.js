const BAYS = ["A1", "A2", "A3", "B1", "B2", "B3"];
const POSES = {
  idle: { pos: [4.4, 2.7, 5.1], look: [0.1, 0.9, 0.2] },
  moved: { pos: [2.4, 1.9, 3.3], look: [0.35, 0.75, 0.35] },
  scan: { pos: [0.1, 2.5, 4.8], look: [0, 0.9, 0] },
  pick: { pos: [2.5, 1.7, 2.8], look: [0.9, 0.55, 0.5] },
  reject: { pos: [-2.4, 1.55, 3.5], look: [-1.5, 0.4, 1.8] },
  lift: { pos: [2.5, 1.45, 2.9], look: [1.15, 0.4, 1.15] },
  shelf: { pos: [1.9, 1.2, 2.15], look: [1.15, 0.85, 0.25] },
  verified: { pos: [3.7, 2.55, 4.5], look: [0.15, 0.85, 0.3] },
};

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function damp(current, target, delta, speed) {
  if (reducedMotion()) return target;
  const k = 1 - Math.exp(-delta * speed);
  return current + (target - current) * k;
}

export function mountTwin(canvas, fallback) {
  let live = null;
  let phase = "idle";
  const api = {
    setPhase(name) {
      phase = name || "idle";
      live?.setPhase(phase);
      paintFallback(fallback, phase);
      const read = document.getElementById("scale-read");
      const lifted = phase === "lift" || phase === "shelf" || phase === "verified";
      if (read && !live?.setChecks) read.textContent = `Scale ${lifted ? 180 : 2500} g · simulated`;
      const flash = document.getElementById("qr-flash");
      if (flash && !live?.setChecks) flash.hidden = !(phase === "pick" || phase === "reject" || phase === "lift");
    },
    follow() { live?.follow(); },
    resize() { live?.resize(); },
    wake() { live?.wake(); },
    dispose() { live?.dispose(); },
    setChecks(checks) { live?.setChecks(checks); },
  };
  paintFallback(fallback, phase);
  import("three")
    .then(async (THREE) => {
      const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
      live = createScene(THREE, OrbitControls, canvas, fallback);
      live.setPhase(phase);
      live.wake();
    })
    .catch(() => {
      fallback.hidden = false;
      canvas.hidden = true;
    });
  return api;
}

function paintFallback(fallback, phase) {
  if (!fallback) return;
  if (!fallback.childElementCount) {
    for (const id of BAYS) {
      const cell = document.createElement("div");
      cell.dataset.bay = id;
      cell.textContent = id;
      fallback.append(cell);
    }
  }
  const stale = !["idle", "moved"].includes(phase) ? "A2" : "";
  const target = phase === "idle" ? "A2" : "B3";
  for (const cell of fallback.children) {
    cell.classList.toggle("stale", cell.dataset.bay === stale);
    cell.classList.toggle("target", cell.dataset.bay === target);
  }
}

function createScene(THREE, OrbitControls, canvas, fallback) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: window.innerWidth >= 700,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    fallback.hidden = false;
    canvas.hidden = true;
    return { setPhase() {}, resize() {}, wake() {}, dispose() {} };
  }
  renderer.setClearColor(0x0c1412, 1);
  if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  const phone = window.matchMedia("(max-width: 800px)").matches;
  const shadows = !phone && !reducedMotion();
  renderer.shadowMap.enabled = shadows;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0c1412, 7, 16);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion();
  controls.maxPolarAngle = Math.PI / 2.05;
  controls.minDistance = 1.4;
  controls.maxDistance = 9;
  controls.target.set(0, 0.85, 0.2);

  scene.add(new THREE.HemisphereLight(0xc5ddd4, 0x1a1410, 1.15));
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.55);
  sun.position.set(4, 7, 3);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 0.4;
    sun.shadow.camera.far = 16;
    sun.shadow.camera.left = -6;
    sun.shadow.camera.right = 6;
    sun.shadow.camera.top = 6;
    sun.shadow.camera.bottom = -6;
  }
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8fd0c6, 0.35);
  fill.position.set(-4, 3, -2);
  scene.add(fill);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshStandardMaterial({ color: 0x17211e, roughness: 0.92, metalness: 0.02 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = shadows;
  scene.add(floor);
  const grid = new THREE.GridHelper(10, 20, 0x2c403a, 0x20302c);
  grid.position.y = 0.002;
  scene.add(grid);

  const wood = new THREE.MeshStandardMaterial({ color: 0xc4aa84, roughness: 0.72 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.8 });
  const cerealMat = new THREE.MeshStandardMaterial({ color: 0xe28b2a, roughness: 0.55 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x3a66a8, roughness: 0.5 });
  const robotMat = new THREE.MeshStandardMaterial({ color: 0x1f8f84, roughness: 0.35, metalness: 0.2 });
  const cartMat = new THREE.MeshStandardMaterial({ color: 0xd5ddd6, roughness: 0.45, metalness: 0.08 });
  const staleMat = new THREE.MeshStandardMaterial({ color: 0x5c6568, roughness: 0.8, emissive: 0x222628 });
  const freshMat = new THREE.MeshStandardMaterial({ color: 0xd7c3a4, roughness: 0.6, emissive: 0x10221c });
  const plainMat = new THREE.MeshStandardMaterial({ color: 0xd9c7aa, roughness: 0.7 });

  const back = new THREE.Mesh(new THREE.BoxGeometry(3.7, 2.15, 0.08), dark);
  back.position.set(0, 1.2, -0.42);
  scene.add(back);

  const bayMeshes = {};
  BAYS.forEach((id, index) => {
    const col = index % 3;
    const row = index < 3 ? 1 : 0;
    const x = (col - 1) * 1.18;
    const y = row === 1 ? 1.55 : 0.72;
    const group = new THREE.Group();
    group.position.set(x, y, 0);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.42), wood);
    const uprightL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.7, 0.42), dark);
    uprightL.position.set(-0.5, 0.34, 0);
    const uprightR = uprightL.clone();
    uprightR.position.x = 0.5;
    const face = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.5, 0.02),
      id === "A2" ? freshMat : plainMat,
    );
    face.position.set(0, 0.32, -0.16);
    const goods = [];
    for (let n = 0; n < 4; n++) {
      const mat = id === "A2" ? freshMat : n % 3 === 0 ? blueMat : cerealMat;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.12), mat);
      box.position.set(-0.3 + n * 0.2, 0.19, 0.08);
      box.castShadow = shadows;
      box.receiveShadow = shadows;
      group.add(box);
      goods.push(box);
    }
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.16),
      new THREE.MeshBasicMaterial({ map: labelTexture(THREE, id) }),
    );
    label.position.set(0, 0.08, 0.22);
    shelf.receiveShadow = shadows;
    group.add(shelf, uprightL, uprightR, face, label);
    scene.add(group);
    bayMeshes[id] = { group, face, goods };
  });

  const display = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.16), cerealMat);
    box.position.set((i - 0.5) * 0.26, 0.2, 0);
    display.add(box);
  }
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.28), wood);
  stand.position.y = 0.02;
  display.add(stand);
  scene.add(display);

  const robot = new THREE.Group();
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.1, 0.54), robotMat);
  skirt.position.y = 0.05;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.46), robotMat);
  body.position.y = 0.16;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.85, 12), robotMat);
  tower.position.y = 0.62;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.18), robotMat);
  head.position.set(0, 1.12, -0.02);
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.02, 1.1),
    new THREE.MeshBasicMaterial({ color: 0x9ff3e4, transparent: true, opacity: 0.0 }),
  );
  beam.position.set(0, 1.12, -0.7);
  robot.add(skirt, body, tower, head, beam);
  scene.add(robot);

  const cart = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.08, 0.5), cartMat);
  deck.position.y = 0.16;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), dark);
  handle.position.set(0, 0.46, 0.22);
  const toteA = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.32), cerealMat);
  toteA.position.set(-0.18, 0.3, 0);
  const toteB = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.32), blueMat);
  toteB.position.set(0.18, 0.3, 0);
  for (const side of [-0.28, 0.28]) {
    for (const z of [-0.16, 0.16]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 12), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side, 0.07, z);
      cart.add(wheel);
    }
  }
  cart.add(deck, handle, toteA, toteB);
  scene.add(cart);

  const picker = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: 0x245c86, roughness: 0.6 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe6c2a2, roughness: 0.7 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 0.16), shirt);
  torso.position.y = 0.86;
  const headP = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin);
  headP.position.y = 1.22;
  picker.add(torso, headP);
  picker.position.set(-1.6, 0, 2.2);
  scene.add(picker);

  const flag = new THREE.Mesh(
    new THREE.ConeGeometry(0.07, 0.18, 8),
    new THREE.MeshStandardMaterial({ color: 0xd4554a, emissive: 0x5a2018, emissiveIntensity: 0.6 }),
  );
  flag.position.set(bayMeshes.A2.group.position.x, 2.2, 0.15);
  flag.visible = false;
  scene.add(flag);

  const bulbMat = {
    qr: new THREE.MeshStandardMaterial({ color: 0x163028, emissive: 0x3ee0c2, emissiveIntensity: 0.05 }),
    weight: new THREE.MeshStandardMaterial({ color: 0x163028, emissive: 0x8ee7b4, emissiveIntensity: 0.05 }),
    shelf: new THREE.MeshStandardMaterial({ color: 0x163028, emissive: 0xf6d98a, emissiveIntensity: 0.05 }),
  };
  const bulbs = {};
  ["qr", "weight", "shelf"].forEach((key, index) => {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), bulbMat[key]);
    bulb.position.set(-0.3 + index * 0.3, 2.05, -0.3);
    scene.add(bulb);
    bulbs[key] = bulb;
  });

  const goal = {
    robotX: -2.2,
    display: new THREE.Vector3(0, 0.72, 0.72),
    cart: new THREE.Vector3(-1.7, 0, 2.45),
    cam: new THREE.Vector3(...POSES.idle.pos),
    look: new THREE.Vector3(...POSES.idle.look),
    beam: 0,
    a2: "home",
    robotZ: 1.55,
    picker: new THREE.Vector3(-1.6, 0, 2.2),
    grams: 2500,
  };
  const displayPos = goal.display.clone();
  const cartPos = goal.cart.clone();
  let userMoved = false;
  controls.addEventListener("start", () => { userMoved = true; });

  function setPhase(name) {
    const pose = POSES[name] ?? POSES.idle;
    goal.cam.set(...pose.pos);
    goal.look.set(...pose.look);
    goal.beam = name === "scan" ? 0.85 : 0;
    goal.robotX = name === "idle" || name === "moved" ? -2.2 : name === "scan" ? 2.05 : 1.35;
    goal.robotZ = name === "scan" ? 0.9 : 1.55;
    goal.grams = name === "lift" || name === "shelf" || name === "verified" ? 180 : 2500;
    goal.picker.set(
      name === "lift" || name === "shelf" || name === "verified" ? 1.55 : name === "pick" || name === "reject" ? 0.55 : -1.6,
      0,
      name === "idle" || name === "moved" || name === "scan" ? 2.35 : 1.9,
    );
    const flash = document.getElementById("qr-flash");
    if (flash) flash.hidden = !(name === "pick" || name === "reject" || name === "lift");
    if (name === "idle") {
      goal.display.set(0, 1.55, 0.62);
      goal.a2 = "home";
    } else {
      goal.display.set(1.18, 0.72, 0.78);
      goal.a2 = name === "moved" ? "home" : "stale";
    }
    if (name === "reject") goal.cart.set(-1.7, 0, 2.45);
    else if (name === "pick") goal.cart.set(0.2, 0, 2.15);
    else if (name === "lift" || name === "shelf" || name === "verified") goal.cart.set(1.15, 0, 1.75);
    else goal.cart.set(-1.25, 0, 1.65);
    const bay = bayMeshes.A2;
    bay.face.material = goal.a2 === "stale" ? staleMat : freshMat;
    for (const box of bay.goods) box.material = goal.a2 === "stale" ? staleMat : freshMat;
    flag.visible = goal.a2 === "stale";
  }

  let shownGrams = 2500;
  function setChecks(checks) {
    for (const key of ["qr", "weight", "shelf"]) {
      bulbs[key].material.emissiveIntensity = checks?.[key] ? 1.5 : 0.05;
    }
  }

  let running = false;
  let frame = 0;
  const clock = new THREE.Clock();
  function loop() {
    if (!running) return;
    frame = requestAnimationFrame(loop);
    const delta = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    robot.position.x = damp(robot.position.x, goal.robotX, delta, 1.6);
    robot.position.y = Math.sin(t * 2.2) * 0.012;
    robot.position.z = damp(robot.position.z, goal.robotZ, delta, 1.4);
    picker.position.x = damp(picker.position.x, goal.picker.x, delta, 1.5);
    picker.position.z = damp(picker.position.z, goal.picker.z, delta, 1.5);
    shownGrams = damp(shownGrams, goal.grams, delta, 1.2);
    const read = document.getElementById("scale-read");
    if (read) read.textContent = `Scale ${Math.round(shownGrams)} g · simulated`;
    displayPos.lerp(goal.display, reducedMotion() ? 1 : 1 - Math.exp(-delta * 1.8));
    display.position.copy(displayPos);
    cartPos.lerp(goal.cart, reducedMotion() ? 1 : 1 - Math.exp(-delta * 1.5));
    cart.position.copy(cartPos);
    toteA.position.y = 0.3 + (1 - shownGrams / 2500) * 0.42;
    beam.material.opacity = damp(beam.material.opacity, goal.beam, delta, 3);
    beam.rotation.y = Math.sin(t * 1.4) * 0.25;
    if (!userMoved) {
      camera.position.x = damp(camera.position.x, goal.cam.x, delta, 1.3);
      camera.position.y = damp(camera.position.y, goal.cam.y, delta, 1.3);
      camera.position.z = damp(camera.position.z, goal.cam.z, delta, 1.3);
      controls.target.lerp(goal.look, reducedMotion() ? 1 : 1 - Math.exp(-delta * 1.3));
    }
    controls.update();
    renderer.render(scene, camera);
  }

  function resize() {
    const width = canvas.clientWidth || canvas.parentElement?.clientWidth || 640;
    const height = canvas.clientHeight || 480;
    const ratio = Math.min(window.devicePixelRatio || 1, width < 700 ? 1.25 : 1.6);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas.parentElement ?? canvas);
  resize();
  setPhase("idle");

  return {
    setPhase,
    setChecks,
    follow() { userMoved = false; },
    resize,
    wake() {
      if (running) return;
      running = true;
      clock.start();
      loop();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
    },
  };
}

function labelTexture(THREE, text) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#1b140e";
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = "#f6f1e6";
  g.font = "700 36px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
