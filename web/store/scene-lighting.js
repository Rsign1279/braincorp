import * as T from "three";
import { floorContains } from "./layout.js";

// Lighting is kept in its own small rig so the retail scene can switch between
// the exterior overview and the two interior cameras without paying for a
// large number of lights in the overview. The panels are emissive geometry;
// the practicals provide the soft, believable pools of light on tile and trim.
function mountCeilingPanels(parent, fixtures, width) {
  const trim = new T.MeshStandardMaterial({ color: 0xb9c0bf, roughness: .37, metalness: .52 });
  const diffuser = new T.MeshBasicMaterial({ color: 0xfff8e8, toneMapped: false });
  const frame = new T.InstancedMesh(new T.BoxGeometry(width + .10, .055, .76), trim, fixtures.length);
  const panel = new T.InstancedMesh(new T.BoxGeometry(width, .018, .66), diffuser, fixtures.length);
  const matrix = new T.Matrix4();
  fixtures.forEach(([x, z], index) => {
    frame.setMatrixAt(index, matrix.makeTranslation(x, 5.985, z));
    panel.setMatrixAt(index, matrix.makeTranslation(x, 5.948, z));
  });
  frame.receiveShadow = true;
  parent.add(frame, panel);
}

/** Install a bright big-box-store rig and return its camera visibility hook. */
export function sceneLighting(scene, bounds, constrained = false) {
  const [left, top, width, depth] = bounds;
  const centerX = left + width / 2;
  const centerZ = top + depth / 2;

  const rig = new T.Group();
  rig.name = "Retail fluorescent ceiling rig";
  rig.visible = false;
  scene.add(rig);

  // A deliberately sparse grid keeps the GPU cost stable on integrated GPUs.
  const xStep = constrained ? 14.2 : 10.8;
  const zStep = constrained ? 15.5 : 12.8;
  const fixtures = [];
  for (let z = top + 8.1; z < top + depth - 4; z += zStep) {
    for (let x = left + 8.4; x < left + width - 4; x += xStep) {
      if (!floorContains([x, z])) continue;
      fixtures.push([x, z]);
    }
  }
  mountCeilingPanels(rig, fixtures, constrained ? 3.1 : 3.45);

  // A single instanced, blurred overlay approximates the broad reflection of
  // each fluorescent panel on polished tile. It is deliberately very faint:
  // the actual PBR floor still supplies the sharper specular response.
  const reflectionTexture = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createRadialGradient(48, 48, 8, 48, 48, 47);
    gradient.addColorStop(0, "#fff4dc28");
    gradient.addColorStop(.52, "#fff4dc12");
    gradient.addColorStop(1, "#fff4dc00");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 96, 96);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  })();
  const reflectionMaterial = new T.MeshBasicMaterial({
    map: reflectionTexture, transparent: true, opacity: constrained ? .42 : .54,
    depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const reflectionMesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1), reflectionMaterial, fixtures.length);
  reflectionMesh.frustumCulled = false;
  const reflectionTransform = new T.Object3D();
  const reflectionCamera = new T.Vector3(centerX, 2.4, centerZ);
  const updateReflections = camera => {
    if (camera) reflectionCamera.copy(camera.position);
    const factor = Math.max(0, reflectionCamera.y) / (Math.max(0, reflectionCamera.y) + 5.948);
    // Perspective projection of each overhead source onto the floor plane.
    // This keeps the soft highlight in the right place as the chase/onboard
    // camera moves instead of leaving a static decal behind.
    fixtures.forEach(([x, z], index) => {
      const px = reflectionCamera.x + (x - reflectionCamera.x) * factor;
      const pz = reflectionCamera.z + (z - reflectionCamera.z) * factor;
      reflectionTransform.position.set(px, .012, pz);
      reflectionTransform.rotation.x = -Math.PI / 2;
      const visible = floorContains([px, pz]);
      reflectionTransform.scale.set(visible ? 1.6 + factor * 3 : 0, visible ? .6 + factor : 0, 1);
      reflectionTransform.updateMatrix();
      reflectionMesh.setMatrixAt(index, reflectionTransform.matrix);
    });
    reflectionMesh.instanceMatrix.needsUpdate = true;
  };
  updateReflections();
  reflectionMesh.renderOrder = 1;
  reflectionMesh.name = "Soft fluorescent tile reflections";
  rig.add(reflectionMesh);

  // Non-shadowing practicals produce gentle local gradients and specular
  // highlights. One light per several panels avoids a many-light shader path.
  // Keep the additive-light cost bounded (especially on mobile/SwiftShader).
  // Each practical covers several neighboring fluorescent panels.
  const stride = Math.max(1, Math.ceil(fixtures.length / (constrained ? 6 : 10)));
  for (let i = 0; i < fixtures.length; i += stride) {
    const [x, z] = fixtures[i];
    const light = new T.PointLight(0xfff4dd, constrained ? 17 : 22, constrained ? 18 : 21, 1.85);
    light.position.set(x, 5.22, z);
    light.castShadow = false;
    rig.add(light);
  }

  // Store-wide daylight balance: cool overhead ambience, warm key, restrained
  // enough to preserve the off-white / green tile value range.
  const hemi = new T.HemisphereLight(0xf4f8ff, 0xc4b8a8, constrained ? 1.13 : 1.28);
  scene.add(hemi);
  const key = new T.DirectionalLight(0xfff0da, constrained ? 1.12 : 1.38);
  key.position.set(centerX - 33, 68, centerZ + 24);
  key.target.position.set(centerX, 0, centerZ);
  key.castShadow = !constrained;
  if (!constrained) {
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { near: 1, far: 171, left: -77, right: 77, top: 67, bottom: -67 });
    key.shadow.bias = -.00016;
    key.shadow.normalBias = .085;
    key.shadow.radius = 2.2;
  }
  scene.add(key, key.target);
  const fill = new T.DirectionalLight(0xe2edf5, constrained ? .52 : .72);
  fill.position.set(centerX + 26, 18, centerZ - 39);
  scene.add(fill);

  return {
    update(camera) { if (rig.visible) updateReflections(camera); },
    setCamera(mode) {
      rig.visible = mode === "onboard" || mode === "follow";
    },
  };
}
