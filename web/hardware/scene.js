import {
  ACESFilmicToneMapping, Box3, BufferGeometry, Color, DirectionalLight, GridHelper,
  HemisphereLight, Line, LineDashedMaterial, Mesh, MeshStandardMaterial, PCFSoftShadowMap,
  PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const viewAngle = new Vector3(.95, .66, 1.28).normalize();
const accent = new Color("#84efc1");

function installLighting(scene) {
  scene.background = new Color("#15211f");
  scene.add(new HemisphereLight("#dfefe7", "#53645b", 2));
  const key = new DirectionalLight("#fff4da", 2.25);
  key.position.set(.32, .7, .48);
  key.castShadow = true;
  key.shadow.camera.left = -.42;
  key.shadow.camera.right = .42;
  key.shadow.camera.top = .42;
  key.shadow.camera.bottom = -.42;
  key.shadow.camera.near = .05;
  key.shadow.camera.far = 1.8;
  key.shadow.bias = -.00015;
  key.shadow.normalBias = .0008;
  key.shadow.mapSize.set(1024, 1024);
  const rim = new DirectionalLight("#ace8ee", 1.4);
  rim.position.set(-.44, .36, -.35);
  scene.add(key, rim);

  const floor = new Mesh(new PlaneGeometry(10, 10), new MeshStandardMaterial({
    color: "#101e1b", roughness: .94, metalness: .04,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.0015;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new GridHelper(.76, 38, "#48665d", "#3c544c");
  grid.position.y = -.001;
  grid.material.transparent = true;
  grid.material.opacity = .32;
  grid.material.depthWrite = false;
  scene.add(grid);
}

function indexParts(model, parts) {
  const entries = new Map();
  const pickTargets = [];
  model.updateWorldMatrix(true, true);
  for (const part of parts) {
    const meshes = [];
    const box = new Box3();
    for (const name of part.meshNames) {
      const element = model.getObjectByName(name);
      if (!element) continue;
      box.expandByObject(element);
      const position = element.position.clone();
      const materials = [];
      element.traverse(child => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        const original = Array.isArray(child.material) ? child.material : [child.material];
        const copies = original.map(material => material.clone());
        child.material = Array.isArray(child.material) ? copies : copies[0];
        for (const material of copies) {
          if (material.emissive) materials.push({ material, normal: material.emissive.clone(), intensity: material.emissiveIntensity });
        }
        child.userData.hardwarePart = part.id;
        pickTargets.push(child);
      });
      meshes.push({ element, position, materials });
    }
    if (!meshes.length || box.isEmpty()) continue;
    const anchor = part.anchor?.length === 3 ? new Vector3(...part.anchor) : box.getCenter(new Vector3());
    entries.set(part.id, { part, anchor, box, meshes, direction: new Vector3(...part.explode) });
  }
  return { entries, pickTargets };
}

export async function createHardwareScene(canvas, label, asset, parts, onPick) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : "";
  const constrained = (navigator.hardwareConcurrency || 0) <= 4 || /swiftshader|llvmpipe|v3d/i.test(gpu);
  const pixelRatio = Math.min(globalThis.devicePixelRatio || 1, constrained ? 1 : 1.5);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.38;
  renderer.shadowMap.enabled = !constrained;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(asset);
  } catch (error) {
    renderer.dispose();
    throw error;
  }

  const scene = new Scene();
  installLighting(scene);
  scene.add(gltf.scene);
  const { entries, pickTargets } = indexParts(gltf.scene, parts);
  if (!entries.size) {
    renderer.dispose();
    throw new Error("CAD model has no addressable parts");
  }
  const camera = new PerspectiveCamera(40, 1, .001, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .11;
  controls.minDistance = .018;
  controls.maxDistance = 1.6;
  controls.maxPolarAngle = Math.PI * .90;
  controls.listenToKeyEvents(canvas);
  camera.position.copy(viewAngle).multiplyScalar(.55);
  controls.target.set(0, .11, 0);
  controls.update();

  const ray = new Raycaster();
  const surface = new Vector2();
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const guideGeometry = new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
  const guide = new Line(guideGeometry, new LineDashedMaterial({
    color: accent, dashSize: .004, gapSize: .002, transparent: true, opacity: .88,
    depthTest: false,
  }));
  guide.visible = false;
  guide.renderOrder = 10;
  scene.add(guide);
  const anchor = new Vector3();
  const nextPosition = new Vector3();
  const projection = new Vector3();
  const offset = new Vector3();
  let active = false;
  let frame = 0;
  let time = 0;
  let width = 0;
  let height = 0;
  let current = .58;
  let motionTarget = null;
  let startPoint = null;
  let selected = null;
  let state = { space: "cart", isolated: false, spread: current };

  function inScene(entry) {
    if (state.isolated) return entry === selected;
    return state.space === "kit" || entry.part.stage === "cart";
  }

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || width === w && height === h) return;
    width = w;
    height = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(pixelRatio, Math.sqrt((constrained ? 350_000 : 1_500_000) / (w * h))));
    renderer.setSize(w, h, false);
  }

  function frameBox(box, direction = viewAngle) {
    if (box.isEmpty()) return;
    resize();
    const center = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const diameter = size.length();
    const vertical = camera.fov * Math.PI / 180;
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
    const distance = Math.max(.030, diameter / (2 * Math.sin(Math.min(vertical, horizontal) / 2)) * .93);
    const position = direction.clone().multiplyScalar(distance).add(center);
    motionTarget = { center, position };
    requestFrame();
  }

  function fit() {
    const bounds = new Box3();
    for (const entry of entries.values()) {
      if (!inScene(entry)) continue;
      const displacement = entry.direction.clone().multiplyScalar(state.spread);
      bounds.union(entry.box.clone().translate(displacement));
    }
    frameBox(bounds);
  }

  function focus() {
    if (!selected) return;
    const displacement = selected.direction.clone().multiplyScalar(state.spread);
    const bounds = selected.box.clone().translate(displacement);
    const center = bounds.getCenter(new Vector3());
    const clearance = Math.max(.016, bounds.getSize(new Vector3()).length() * .15);
    bounds.expandByPoint(center.clone().addScalar(clearance));
    bounds.expandByPoint(center.clone().addScalar(-clearance));
    const direction = camera.position.clone().sub(controls.target).normalize();
    frameBox(bounds, direction);
  }

  function placeLabel() {
    if (!selected || !inScene(selected)) {
      label.hidden = true;
      guide.visible = false;
      return;
    }
    offset.copy(selected.direction).multiplyScalar(current);
    anchor.copy(selected.anchor).add(offset);
    const visibleGuide = offset.lengthSq() > .00002 && !state.isolated;
    if (visibleGuide) {
      const vertices = guideGeometry.getAttribute("position");
      vertices.setXYZ(0, selected.anchor.x, selected.anchor.y, selected.anchor.z);
      vertices.setXYZ(1, anchor.x, anchor.y, anchor.z);
      vertices.needsUpdate = true;
      guide.computeLineDistances();
      guideGeometry.computeBoundingSphere();
    }
    guide.visible = visibleGuide;
    projection.copy(anchor).project(camera);
    const visibleLabel = projection.z >= -1 && projection.z <= 1 &&
      Math.abs(projection.x) <= .94 && Math.abs(projection.y) <= .94;
    label.hidden = !visibleLabel;
    if (visibleLabel) {
      label.style.left = `${(projection.x / 2 + .5) * width}px`;
      label.style.top = `${(.5 - projection.y / 2) * height}px`;
      label.dataset.side = projection.x > .35 ? "left" : "right";
    }
  }

  function draw(now) {
    frame = 0;
    if (!active || !canvas.isConnected) return;
    const seconds = time ? Math.min(.05, (now - time) / 1000) : 1 / 60;
    time = now;
    resize();
    const amount = motion.matches ? 1 : 1 - Math.exp(-15 * seconds);
    if (motionTarget) {
      controls.target.lerp(motionTarget.center, amount);
      camera.position.lerp(motionTarget.position, amount);
      if (camera.position.distanceToSquared(motionTarget.position) < .0000001) motionTarget = null;
    }
    const moving = Math.abs(current - state.spread) > .001;
    current += (state.spread - current) * amount;
    if (!moving) current = state.spread;
    for (const entry of entries.values()) {
      for (const { element, position } of entry.meshes) {
        if (!element.visible) continue;
        nextPosition.copy(position).addScaledVector(entry.direction, current);
        element.position.copy(nextPosition);
      }
    }
    controls.update();
    placeLabel();
    if (moving) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    if (moving || motionTarget) requestFrame();
  }

  function requestFrame() {
    if (active && !frame) frame = requestAnimationFrame(draw);
  }

  const observer = new ResizeObserver(requestFrame);
  observer.observe(canvas);
  controls.addEventListener("change", requestFrame);
  controls.addEventListener("start", () => {
    motionTarget = null;
    requestFrame();
  });
  canvas.addEventListener("pointerdown", event => { startPoint = [event.clientX, event.clientY]; });
  canvas.addEventListener("pointerup", event => {
    const begin = startPoint;
    startPoint = null;
    if (!begin || Math.hypot(event.clientX - begin[0], event.clientY - begin[1]) > 5) return;
    const rect = canvas.getBoundingClientRect();
    surface.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    ray.setFromCamera(surface, camera);
    const hit = ray.intersectObjects(pickTargets.filter(object => {
      const entry = entries.get(object.userData.hardwarePart);
      return entry && inScene(entry);
    }), false)[0];
    if (hit) onPick(hit.object.userData.hardwarePart);
  });
  canvas.addEventListener("pointercancel", () => { startPoint = null; });

  return {
    hasPart: id => entries.has(id),
    update(next) {
      if (next.space !== state.space || next.isolated || state.isolated) renderer.shadowMap.needsUpdate = true;
      state = next;
      selected = entries.get(next.id);
      if (selected) label.firstElementChild.textContent = selected.part.name;
      for (const entry of entries.values()) {
        const highlighted = entry === selected;
        for (const { element, materials } of entry.meshes) {
          element.visible = inScene(entry);
          for (const { material, normal, intensity } of materials) {
            material.emissive.copy(highlighted ? accent : normal);
            material.emissiveIntensity = highlighted ? .30 : intensity;
          }
        }
      }
      requestFrame();
    },
    focus,
    fit,
    resume() {
      active = true;
      time = 0;
      requestFrame();
    },
    pause() {
      active = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
