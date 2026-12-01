const BAYS = ["A1", "A2", "A3", "B1", "B2", "B3"];
const POSES = {
  idle: { pos: [4.3, 2.3, 5.2], look: [-0.1, 0.95, 0.7] },
  moved: { pos: [2.4, 1.9, 3.3], look: [0.35, 0.75, 0.35] },
  scan: { pos: [1.4, 2.15, 5.4], look: [0.25, 0.95, 0.35] },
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
  renderer.setClearColor(0xe7e5e0, 1);
  if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  const phone = window.matchMedia("(max-width: 800px)").matches;
  const shadows = !phone && !reducedMotion();
  renderer.shadowMap.enabled = shadows;
  if (shadows && THREE.PCFSoftShadowMap) renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion();
  controls.maxPolarAngle = Math.PI / 2.05;
  controls.minDistance = 1.4;
  controls.maxDistance = 9;
  controls.target.set(0, 0.85, 0.2);

  scene.add(new THREE.HemisphereLight(0xf7f6f3, 0xd9d6d0, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(4.5, 8, 3.5);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 3;
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.near = 0.4;
    sun.shadow.camera.far = 16;
    sun.shadow.camera.left = -6;
    sun.shadow.camera.right = 6;
    sun.shadow.camera.top = 6;
    sun.shadow.camera.bottom = -6;
  }
  scene.add(sun);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshStandardMaterial({ color: 0xe7e5e0, roughness: 0.96, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = shadows;
  scene.add(floor);
  const grid = new THREE.GridHelper(10, 20, 0xd2cfc8, 0xddd9d3);
  grid.position.y = 0.002;
  scene.add(grid);

  const wood = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
  const wall = new THREE.MeshStandardMaterial({ color: 0xf4f3f0, roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.7 });
  const cerealMat = new THREE.MeshStandardMaterial({ color: 0xc4b8a8, roughness: 0.7 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.68 });
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xb7b4ae, roughness: 0.72 });
  const lilacMat = new THREE.MeshStandardMaterial({ color: 0xa39bb8, roughness: 0.68 });
  const robotMat = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.55, metalness: 0.04 });
  const cartMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f3, roughness: 0.62 });
  const staleMat = new THREE.MeshStandardMaterial({ color: 0xc8c4bc, roughness: 0.8 });
  const freshMat = new THREE.MeshStandardMaterial({ color: 0x8b7cf6, roughness: 0.58 });

  const back = new THREE.Mesh(new THREE.BoxGeometry(3.52, 1.72, 0.015), wall);
  back.position.set(0, 1.16, -0.2);
  scene.add(back);
  for (const x of [-1.76, -0.587, 0.587, 1.76]) {
    for (const z of [-0.2, 0.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.016, 2.12, 0.016), dark);
      post.position.set(x, 1.06, z);
      post.castShadow = shadows;
      scene.add(post);
    }
  }

  const bayMeshes = {};
  BAYS.forEach((id, index) => {
    const col = index % 3;
    const row = index < 3 ? 1 : 0;
    const x = (col - 1) * 1.173;
    const y = row === 1 ? 1.55 : 0.72;
    const group = new THREE.Group();
    group.position.set(x, y, 0);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.028, 0.4), wood);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.012, 0.012), dark);
    lip.position.set(0, 0.012, 0.2);
    const goods = [];
    for (let n = 0; n < 4; n++) {
      const mat = id === "A2" ? freshMat : [cerealMat, blueMat, sandMat, lilacMat][n % 4];
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.12), mat);
      box.position.set(-0.32 + n * 0.21, 0.16, 0.04);
      box.castShadow = shadows;
      box.receiveShadow = shadows;
      group.add(box);
      goods.push(box);
    }
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.07),
      new THREE.MeshBasicMaterial({ map: labelTexture(THREE, id) }),
    );
    label.position.set(0, 0.07, 0.21);
    shelf.receiveShadow = shadows;
    shelf.castShadow = shadows;
    group.add(shelf, lip, label);
    scene.add(group);
    bayMeshes[id] = { group, goods };
  });

  const display = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.12), freshMat);
    box.position.set((i - 0.5) * 0.28, 0.17, 0);
    display.add(box);
  }
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.28), wood);
  stand.position.y = 0.02;
  display.add(stand);
  scene.add(display);

  const robot = new THREE.Group();
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.62), robotMat);
  skirt.position.y = 0.1;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.42), robotMat);
  body.position.y = 0.2;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.22, 12), robotMat);
  tower.position.set(0, 0.32, -0.16);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.1), robotMat);
  head.position.set(0, 0.45, -0.16);
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, 0.008, 0.7),
    new THREE.MeshBasicMaterial({ color: 0x8b7cf6, transparent: true, opacity: 0.0 }),
  );
  beam.position.set(0, 0.45, -0.55);
  robot.add(skirt, body, tower, head, beam);
  scene.add(robot);

  const cart = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.08, 0.5), cartMat);
  deck.position.y = 0.16;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), dark);
  handle.position.set(0, 0.46, 0.22);
  const toteA = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.32), freshMat);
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
  const shirt = new THREE.MeshStandardMaterial({ color: 0x8d8880, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xe6c2a2, roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.8 });
  for (const x of [-0.07, 0.07]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.08), pants);
    leg.position.set(x, 0.36, 0);
    picker.add(leg);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.16), shirt);
  torso.position.y = 0.9;
  const headP = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), skin);
  headP.position.y = 1.24;
  picker.add(torso, headP);
  picker.position.set(-2.2, 0, 2.45);
  scene.add(picker);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.02, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xb7791f, roughness: 0.6 }),
  );
  flag.position.set(0, 0.04, 0.2);
  flag.visible = false;
  bayMeshes.A2.group.add(flag);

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
    goal.beam = name === "scan" ? 0.28 : 0;
    goal.robotX = name === "idle" || name === "moved" ? -1.85 : name === "scan" ? 1.7 : 1.15;
    goal.robotZ = name === "scan" ? 1.35 : 2.05;
    goal.grams = name === "lift" || name === "shelf" || name === "verified" ? 180 : 2500;
    goal.picker.set(
      name === "lift" || name === "shelf" || name === "verified" ? 1.55 : name === "pick" || name === "reject" ? 0.55 : 0.95,
      0,
      name === "idle" || name === "moved" || name === "scan" ? 2.55 : 1.9,
    );
    const flash = document.getElementById("qr-flash");
    if (flash) flash.hidden = !(name === "pick" || name === "reject" || name === "lift");
    if (name === "idle") {
      goal.display.set(0, 1.55, 0.06);
      goal.a2 = "home";
    } else {
      goal.display.set(1.173, 0.72, 0.06);
      goal.a2 = name === "moved" ? "home" : "stale";
    }
    if (name === "reject") goal.cart.set(-1.7, 0, 2.45);
    else if (name === "pick") goal.cart.set(0.2, 0, 2.15);
    else if (name === "lift" || name === "shelf" || name === "verified") goal.cart.set(1.15, 0, 1.75);
    else goal.cart.set(-0.35, 0, 2.25);
    const bay = bayMeshes.A2;
    for (const box of bay.goods) {
      box.material = staleMat;
      box.visible = goal.a2 === "stale";
    }
    flag.visible = goal.a2 === "stale";
  }

  let shownGrams = 2500;
  function setChecks() {}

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
    camera.fov = camera.aspect < 1.3 ? 42 + (1.3 - camera.aspect) * 30 : 42;
    camera.updateProjectionMatrix();
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas.parentElement ?? canvas);
  resize();
  setPhase("idle");
  camera.position.copy(goal.cam);
  controls.target.copy(goal.look);
  display.position.copy(goal.display);
  displayPos.copy(goal.display);
  cart.position.copy(goal.cart);
  cartPos.copy(goal.cart);
  robot.position.set(goal.robotX, 0, goal.robotZ);
  picker.position.copy(goal.picker);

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
  c.width = 256;
  c.height = 96;
  const g = c.getContext("2d");
  g.fillStyle = "#f4f3f0";
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = "#2c2e33";
  g.lineWidth = 4;
  g.strokeRect(2, 2, 252, 92);
  g.fillStyle = "#16181d";
  g.font = "600 56px Inter, ui-sans-serif, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
