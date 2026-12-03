import * as T from "three";
import { floorContains } from "./layout.js";

const lampY = 5.45;
const lampLength = 5.24;

function mountCeilingPanels(parent, fixtures) {
  const enamel = new T.MeshStandardMaterial({ color: 0xc4cace, roughness: .44, metalness: .26 });
  const steel = new T.MeshStandardMaterial({ color: 0x818d92, roughness: .54, metalness: .48 });
  const luminous = new T.MeshBasicMaterial({ color: 0xfff9ec, toneMapped: false });
  const transform = new T.Object3D();
  for (const [name, surface, parts] of [
    ["Suspension rods and crossbars", steel, [-1.84, 1.84].flatMap(dx => [
      [dx, 5.80, 0, .045, .48, .045],
      [dx, 5.56, 0, .085, .065, .56],
    ])],
    ["Painted luminaire channels", enamel, [
      [0, 5.515, 0, lampLength + .12, .095, .52],
      ...[-1, 1].map(end => [end * lampLength / 2, lampY, 0, .085, .105, .52]),
    ]],
    ["Twin opal LED lenses", luminous, [-.145, .145].map(dz =>
      [0, lampY, dz, lampLength - .06, .058, .145])],
  ]) {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), surface, fixtures.length * parts.length);
    mesh.name = name;
    let index = 0;
    for (const [x, z] of fixtures) {
      for (const [dx, y, dz, w, h, d] of parts) {
        transform.position.set(x + dx, y, z + dz);
        transform.scale.set(w, h, d);
        transform.updateMatrix();
        mesh.setMatrixAt(index++, transform.matrix);
      }
    }
    parent.add(mesh);
  }
}

export function sceneLighting(scene, bounds, constrained = false) {
  const [left, top, width, depth] = bounds;
  const centerX = left + width / 2;
  const centerZ = top + depth / 2;
  const rig = new T.Group();
  rig.name = "Suspended retail lighting";
  rig.visible = false;
  scene.add(rig);

  const xStep = constrained ? 9.4 : 8.2;
  const zStep = constrained ? 7.5 : 6.5;
  const startX = left + 4.7, startZ = top + 2.75;
  const fixtures = [], grid = [];
  for (let z = startZ; z < top + depth - .5; z += zStep) {
    const row = [];
    for (let i = 0, x = startX; x < left + width - .5; i++, x += xStep) {
      if (![x - lampLength / 2, x, x + lampLength / 2].every(u => floorContains([u, z]))) continue;
      row[i] = [x, z];
      fixtures.push(row[i]);
    }
    grid.push(row);
  }
  mountCeilingPanels(rig, fixtures);

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  ctx.scale(4, 1);
  const bloom = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  bloom.addColorStop(0, "#fff6e79a");
  bloom.addColorStop(.44, "#fff6e754");
  bloom.addColorStop(1, "#fff6e700");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, 32, 32);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const reflections = new T.InstancedMesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({
    map: texture, transparent: true, opacity: .12, depthWrite: false,
    blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
  }), fixtures.length);
  reflections.name = "Soft strip-light reflections";
  reflections.instanceMatrix.setUsage(T.DynamicDrawUsage);
  reflections.frustumCulled = false;
  reflections.renderOrder = 1;
  rig.add(reflections);

  const practicals = Array.from({ length: 4 }, () => {
    const light = new T.PointLight(0xfff5e7, 0, 16, 2);
    rig.add(light);
    return light;
  });
  const transform = new T.Object3D();
  transform.rotation.x = -Math.PI / 2;
  const lastEye = new T.Vector3(Infinity, Infinity, Infinity);
  function update(camera) {
    if (!rig.visible || !camera || lastEye.distanceToSquared(camera.position) < .0004) return;
    const { x, y, z } = lastEye.copy(camera.position);
    const u = (x - startX) / xStep, v = (z - startZ) / zStep;
    const col = Math.floor(u), row = Math.floor(v);
    for (let n = 0; n < practicals.length; n++) {
      const i = col + n % 2, j = row + Math.floor(n / 2);
      const fixture = grid[j]?.[i];
      const light = practicals[n];
      light.intensity = fixture ? 34 * (1 - Math.abs(i - u)) * (1 - Math.abs(j - v)) : 0;
      if (fixture) light.position.set(fixture[0], lampY - .12, fixture[1]);
    }
    const factor = Math.max(0, y) / (Math.max(0, y) + lampY);
    transform.scale.set(lampLength * factor + .34, .21 + .70 * factor, 1);
    reflections.count = 0;
    for (const [fx, fz] of fixtures) {
      if ((fx - x) ** 2 + (fz - z) ** 2 > 32 ** 2) continue;
      const px = x + (fx - x) * factor, pz = z + (fz - z) * factor;
      if (!floorContains([px, pz])) continue;
      transform.position.set(px, .012, pz);
      transform.updateMatrix();
      reflections.setMatrixAt(reflections.count++, transform.matrix);
    }
    reflections.instanceMatrix.needsUpdate = true;
  }

  const hemi = new T.HemisphereLight(0xf5f8ff, 0xb7ac9d, 1.12);
  const key = new T.DirectionalLight(0xfff0da, constrained ? 1.35 : 1.56);
  key.position.set(centerX - 33, 68, centerZ + 24);
  key.target.position.set(centerX, 0, centerZ);
  key.castShadow = !constrained;
  if (!constrained) {
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { near: 1, far: 171, left: -77, right: 77, top: 67, bottom: -67 });
    key.shadow.bias = -.00016;
    key.shadow.normalBias = .05;
    key.shadow.radius = 2.2;
  }
  const fill = new T.DirectionalLight(0xddebf6, .55);
  fill.position.set(centerX + 26, 20, centerZ - 39);
  fill.target = key.target;
  scene.add(hemi, key, key.target, fill);

  return {
    update,
    setCamera(mode) {
      rig.visible = mode === "onboard" || mode === "follow";
      hemi.intensity = rig.visible ? 1.04 : 1.22;
      key.intensity = rig.visible ? 1.1 : (constrained ? 1.35 : 1.56);
    },
  };
}
